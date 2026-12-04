"""Replay five explicit offline sources through the durable Linux worker path."""

import argparse
from collections import Counter
import errno
import hashlib
import heapq
import importlib
import io
import json
import math
from pathlib import Path
import re
import socket
import struct
import sys
import time

from edge.fileops import open_regular
from edge.journal import OutcomeJournal
from edge.scheduler import CameraScheduler, Sample
from edge.supervision import ProcessWorkers


CAMERAS = tuple(f"CAM-{index:02d}" for index in range(1, 6))
ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT / "docs/verification/durable-return-2026-11-18"
MAX_CLIP = 16 * 1024**2
MAX_SAMPLE = 2 * 1024**2
SAMPLE_PERIOD = .5
DRAIN_TIMEOUT = 2.5
FACTORY = "docs.verification.durable-return-2026-11-18.harness.native_factory"


def read_limit(path, maximum):
    with open_regular(path) as stream:
        payload = stream.read(maximum + 1)
    if not 0 < len(payload) <= maximum:
        raise ValueError("Input size is outside the replay budget")
    return payload


def sha(data):
    return hashlib.sha256(data).hexdigest()


def file_sha(path, maximum):
    with open_regular(path) as stream:
        digest = hashlib.sha256()
        remaining = maximum
        while chunk := stream.read(min(1024**2, remaining + 1)):
            remaining -= len(chunk)
            if remaining < 0:
                raise ValueError("Input size is outside the replay budget")
            digest.update(chunk)
        return digest.hexdigest()


def approved_clips(manifest):
    """Read exactly five alias-bound, hash-verified local MP4 files."""
    data = json.loads(read_limit(manifest, 8192))
    if not isinstance(data, dict) or set(data) != set(CAMERAS):
        raise ValueError("Supply exactly CAM-01 through CAM-05 in the manifest")
    clips, fingerprints = {}, {}
    for camera in CAMERAS:
        row = data[camera]
        if not isinstance(row, dict) or set(row) != {"file", "sha256"}:
            raise ValueError("Each camera needs a local file basename and SHA-256")
        name, checksum = row["file"], row["sha256"]
        if (not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,95}\.mp4", name)
                or not isinstance(checksum, str) or not re.fullmatch(r"[0-9a-f]{64}", checksum)):
            raise ValueError("Use an MP4 basename and lowercase SHA-256")
        if checksum in fingerprints.values():
            raise ValueError("Bind a distinct clip to each alias")
        payload = read_limit(manifest.parent / name, MAX_CLIP)
        if sha(payload) != checksum:
            raise ValueError(f"Recording SHA-256 mismatch for {camera}")
        clips[camera], fingerprints[camera] = payload, checksum
    return clips, fingerprints


def require_offline():
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            with socket.socket(family):
                raise RuntimeError("Native replay requires inherited IP socket denial")
        except OSError as error:
            if error.errno not in {errno.EACCES, errno.EPERM}:
                raise


def protected_bindings():
    baseline = json.loads((REFERENCE / "source-bindings.json").read_text(encoding="utf-8"))
    core = {name: sha((ROOT / name).read_bytes()) for name in baseline["core_sha256"]}
    if core != baseline["core_sha256"]:
        raise ValueError("Protected source differs from the published replay baseline")
    return baseline, core


def native_inputs(manifest, model):
    require_offline()
    baseline, core = protected_bindings()
    if file_sha(model, 128 * 1024**2) != baseline["model_sha256"]:
        raise ValueError("Model differs from the published YOLOX-S binding")
    labels = ROOT / "edge/labels/coco80.json"
    for name in ("edge/analyze.py", "edge/model_profiles.py", "edge/labels/coco80.json"):
        if sha((ROOT / name).read_bytes()) != baseline["tested_file_sha256"][name]:
            raise ValueError(f"Replay input source differs from the baseline: {name}")
    native_factory = REFERENCE / "harness/native_factory.py"
    factory_sha = sha(native_factory.read_bytes())
    if factory_sha != baseline["harness_sha256"]["native_factory.py"]:
        raise ValueError("Worker factory differs from the published replay")
    clips, clip_hashes = approved_clips(manifest)
    factory = importlib.import_module(FACTORY).NativeFactory(str(model.absolute()), str(labels))
    bindings = {"core_sha256": core, "model_sha256": baseline["model_sha256"],
                "factory_sha256": factory_sha, "clip_sha256": clip_hashes}
    return {camera: native_frames(body) for camera, body in clips.items()}, factory, bindings


def native_frames(body):
    import av

    offset, next_sample = 0., 0.
    while True:
        with av.open(io.BytesIO(body), mode="r", format="mov") as container:
            stream = container.streams.video[0]
            stream.codec_context.thread_count = 1
            width, height = stream.width, stream.height
            if not (width > 0 and height > 0 and width * height * 3 + 12 <= MAX_SAMPLE):
                raise ValueError("Decoded dimensions exceed the replay sample budget")
            rate = float(stream.average_rate or 0)
            if not math.isfinite(rate) or rate <= 0:
                raise ValueError("Recording needs a valid video frame rate")
            zero, previous, last, interval = None, None, None, 1 / rate
            for frame in container.decode(stream):
                if frame.pts is None or frame.time_base is None:
                    raise ValueError("Missing recording PTS")
                pts = float(frame.pts * frame.time_base)
                if not math.isfinite(pts) or (previous is not None and pts <= previous):
                    raise ValueError("Nonmonotonic recording PTS")
                interval = pts - previous if previous is not None else interval
                previous = pts
                zero = pts if zero is None else zero
                last = offset + pts - zero
                if last + 1e-6 < next_sample:
                    continue
                if frame.width != width or frame.height != height:
                    raise ValueError("Recording dimensions changed")
                image = frame.reformat(format="bgr24")
                payload = struct.pack("<III", width, height, image.planes[0].line_size) + bytes(image.planes[0])
                if len(payload) > MAX_SAMPLE:
                    raise ValueError("Decoded sample exceeds the replay sample budget")
                yield last, payload
                next_sample = last + SAMPLE_PERIOD
            if last is None:
                raise ValueError("Recording has no decodable frames")
            offset = last + interval


class GeneratedFactory:
    def __call__(self, slot, generation):
        return generated_result


def generated_result(sample):
    return {"completion_age_ms": (time.monotonic() - sample.captured_at) * 1000}


def generated_frames():
    for index in range(4):
        yield index * SAMPLE_PERIOD, b"generated replay"


def nearest_rank(values, fraction):
    return sorted(values)[math.ceil(len(values) * fraction) - 1] if values else None


def reconcile(snapshot, intake, outcomes, began, stopped):
    by_camera = {}
    for camera in CAMERAS:
        stats = snapshot["per_camera"][camera]
        offered = [record for record in intake if record["camera"] == camera]
        rows = [record for record in outcomes if record["camera"] == camera]
        states = Counter(row["category"] for row in rows)
        accepted = sum(row["admission"] in {"accepted", "replaced"} for row in offered)
        counts = {
            "committed_in_window": states["committed_in_window"],
            "drain_completed": states["drain_completed"],
            "failed": states["failed"],
            "replaced": stats["replaced"],
            "stale": stats["stale"],
            "budget_dropped": stats["budget_dropped"],
            "in_flight": stats["dispatched"] - len(rows),
        }
        counts["pending"] = len(offered) - sum(counts.values())
        if (stats["received"] != len(offered) or stats["accepted"] != accepted
                or stats["completed"] != len(rows) - counts["failed"] or stats["failed"] != counts["failed"]
                or min(counts.values()) < 0):
            raise ValueError(f"Opportunity counters disagree for {camera}")
        expected_keys = {(record["sequence"], record["capture_ns"]) for record in offered}
        result_keys = {(record["sequence"], record["capture_ns"]) for record in rows}
        if len(result_keys) != len(rows) or not result_keys <= expected_keys:
            raise ValueError(f"Duplicate or unbound outcome for {camera}")
        in_window = [row["parent_return_ns"] - row["capture_ns"] for row in rows
                     if row["category"] == "committed_in_window"]
        by_camera[camera] = {"offered": len(offered), **counts,
                             "p95_parent_return_ms": (nearest_rank(in_window, .95) / 1e6) if in_window else None}
    for key in ("in_flight", "pending"):
        actual = snapshot["inflight" if key == "in_flight" else key]
        if sum(row[key] for row in by_camera.values()) != actual:
            raise ValueError(f"Global {key} count disagrees with camera accounts")
    if not all(began <= record["capture_ns"] < stopped for record in intake):
        raise ValueError("An offered capture falls outside the admitted replay window")
    return by_camera


def write_json(path, data):
    with path.open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(data, stream, indent=2, allow_nan=False)
        stream.write("\n")


def worker_resources(pid):
    available = int(next(line.split()[1] for line in Path("/proc/meminfo").read_text().splitlines()
                         if line.startswith("MemAvailable:"))) * 1024
    total = 0
    for process_id in (Path("/proc/self"), Path("/proc") / str(pid)):
        total += int(next(line.split()[1] for line in (process_id / "status").read_text().splitlines()
                          if line.startswith("VmRSS:"))) * 1024
    if available < 2 * 1024**3 or total > 4 * 1024**3:
        raise MemoryError("Sampled replay memory guard reached")


def require_cuda_metadata(metadata):
    processors = metadata[0]["processors"] if len(metadata) == 1 else []
    if len(processors) != 4 or any(
        row.get("backend_id") != "onnxruntime-cuda"
        or row.get("fallback") != "disabled"
        or set(row.get("startup_execution", {}).get("node_execution_counts", {})) != {"CUDAExecutionProvider"}
        or row["startup_execution"]["node_execution_counts"]["CUDAExecutionProvider"] <= 0
        for row in processors
    ):
        raise ValueError("CUDA execution identity is missing")


def observe(workers, close=False):
    results = workers.close(timeout=DRAIN_TIMEOUT) if close else workers.step()
    return results, time.monotonic_ns()


def run(output, streams, factory, seconds, *, native=False, bindings=None):
    output.mkdir(mode=0o700)
    scheduler = CameraScheduler(CAMERAS, workers=4, max_sample_bytes=MAX_SAMPLE,
                                max_buffer_bytes=64 * 1024**2, max_age_seconds=2)
    journal = OutcomeJournal(output / "journal", max_entries=1000)
    workers, began, stopped = None, None, None
    intake, outcomes, journal_ids, acknowledged = [], [], set(), set()
    last_ack = 0
    errors = []

    def retain(observed, *, draining=False):
        nonlocal last_ack
        batch, returned = observed
        for outcome in batch:
            sample, jid = outcome.work.sample, outcome.journal_id
            if type(jid) is not int or jid <= 0 or jid in journal_ids:
                raise ValueError("An outcome is missing a unique committed journal ID")
            journal_ids.add(jid)
            captured = round(sample.captured_at * 1e9)
            category = "failed" if outcome.error else (
                "drain_completed" if draining or returned >= stopped else "committed_in_window")
            age = None if outcome.error else outcome.result["completion_age_ms"]
            if age is not None and (not math.isfinite(age) or age < 0 or round(age * 1e6) > returned - captured):
                raise ValueError("Worker-end age exceeds durable parent-return age")
            outcomes.append({"camera": sample.camera, "sequence": sample.sequence,
                             "generation": outcome.generation, "category": category,
                             "capture_ns": captured, "parent_return_ns": returned,
                             "journal_id": jid, "worker_age_ms": age})
        if draining or returned - last_ack >= 25_000_000:
            ids = {row["id"] for row in journal.pending(1000)}
            if ids & acknowledged or not ids <= journal_ids:
                raise ValueError("Unmatched or duplicate journal delivery")
            if ids:
                journal.acknowledge(sorted(ids))
                acknowledged.update(ids)
            if journal.snapshot()["entries"] >= 500:
                journal.prune()
            last_ack = returned

    try:
        workers = ProcessWorkers(scheduler, factory, startup_timeout=30, task_timeout=2, journal=journal)
        ready_by = time.monotonic() + 35
        next_check = 0
        ready = workers.snapshot()
        while ready["state"] == "starting" and time.monotonic() < ready_by:
            workers.step()
            now = time.monotonic()
            if now >= next_check:
                ready = workers.snapshot()
                if native and ready["pid"]:
                    worker_resources(ready["pid"])
                next_check = now + .1
            time.sleep(.002)
        ready = workers.snapshot()
        if ready["state"] != "running":
            raise RuntimeError("Four worker slots did not become ready")
        if native:
            require_cuda_metadata(ready["metadata"])
        queue = []
        for camera, stream in streams.items():
            stamp, payload = next(stream)
            heapq.heappush(queue, (stamp, camera, 0, payload))
        began = time.monotonic_ns()
        stopped = began + seconds * 1_000_000_000
        next_check = 0
        while time.monotonic_ns() < stopped:
            now = time.monotonic_ns()
            if now >= next_check:
                if workers.snapshot()["state"] != "running":
                    raise RuntimeError("Worker process left the running state")
                if native:
                    worker_resources(ready["pid"])
                next_check = now + 100_000_000
            if queue and began + round(queue[0][0] * 1e9) <= now < stopped:
                offset, camera, sequence, payload = heapq.heappop(queue)
                captured_s = (began + round(offset * 1e9)) / 1e9
                captured = round(captured_s * 1e9)
                record = {"camera": camera, "sequence": sequence, "capture_ns": captured}
                intake.append(record)
                record["admission"] = scheduler.submit(Sample(camera, sequence, captured_s, payload))
                following = next(streams[camera], None)
                if following is not None:
                    stamp, payload = following
                    heapq.heappush(queue, (stamp, camera, sequence + 1, payload))
            retain(observe(workers))
            time.sleep(.0005)
    except Exception as error:
        errors.append(type(error).__name__)
    finally:
        if workers is not None:
            try:
                retain(observe(workers, close=True), draining=True)
            except Exception as error:
                errors.append(type(error).__name__)
        final = workers.snapshot() if workers else {}
        unread = journal.snapshot()["unacknowledged"]
        journal.close()
        for stream in streams.values():
            stream.close()

    summary = {}
    if began is not None:
        try:
            summary = reconcile(scheduler.snapshot(), intake, outcomes, began, stopped)
            if native and protected_bindings()[1] != bindings["core_sha256"]:
                raise ValueError("Protected source changed during replay")
        except ValueError:
            errors.append("ACCOUNTING_OR_BINDING_MISMATCH")
    if journal_ids != acknowledged or unread or final.get("journal_error") or final.get("child_alive"):
        errors.append("JOURNAL_OR_WORKER_CLEANUP_UNCONFIRMED")
    accounted = len(summary) == len(CAMERAS) and all(row["offered"] for row in summary.values())
    if not accounted or any(row["failed"] for row in summary.values()):
        errors.append("FIVE_SOURCE_COMPLETION_UNCONFIRMED")
    write_json(output / "intake.json", intake)
    write_json(output / "outcomes.json", outcomes)
    write_json(output / "summary.json", {
        "input_kind": "offline_recordings" if native else "generated",
        "scope": "five virtual sources, four worker slots",
        "seconds": seconds, "begin_monotonic_ns": began, "stop_monotonic_ns": stopped,
        "source_bindings": bindings, "runner_sha256": sha(Path(__file__).read_bytes()),
        "worker_metadata": ready["metadata"] if began is not None else [],
        "accounts": summary, "acknowledged": len(acknowledged), "errors": errors,
        "physical_acceptance": "HOLD",
    })
    return not errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--generated", action="store_true", help="Use deterministic sample payloads and fake workers")
    mode.add_argument("--execute-native", action="store_true", help="Use approved clips and pinned local CUDA inference")
    parser.add_argument("--manifest", type=Path)
    parser.add_argument("--model", type=Path)
    parser.add_argument("--seconds", type=int, choices=(120, 600))
    parser.add_argument("--output", required=True, type=Path, help="New private output directory")
    args = parser.parse_args()
    if sys.platform != "linux":
        parser.error("Use Linux for the repository’s durable worker and journal path")
    try:
        if args.generated:
            if any((args.manifest, args.model, args.seconds)):
                parser.error("The generated control accepts only --generated and --output")
            streams = {camera: generated_frames() for camera in CAMERAS}
            passed = run(args.output, streams, GeneratedFactory(), 2)
        else:
            if not all((args.manifest, args.model, args.seconds)):
                parser.error("Native replay requires --manifest, --model and --seconds")
            streams, factory, bindings = native_inputs(args.manifest, args.model)
            passed = run(args.output, streams, factory, args.seconds, native=True, bindings=bindings)
    except (OSError, RuntimeError, ValueError) as error:
        parser.exit(2, f"REPLAY_SETUP_FAILED ({type(error).__name__})\n")
    print(f"Replay accounting {'complete' if passed else 'held'}. Physical acceptance HOLD.")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
