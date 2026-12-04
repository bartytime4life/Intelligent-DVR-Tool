"""Write deterministic synthetic worksheets and independent evidence to a new directory."""
import argparse
import csv
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path

from edge.pilot_score import CAMERAS, INSTALLED, REPLAY, SCORE_SCHEMA, NS
from edge import pilot_evidence

BASE = datetime(2026, 1, 1, tzinfo=timezone.utc)
CASES = ("pass", "camera-gap", "missing-os", "offer-key-swap", "slow-return",
         "missing-consumer", "too-many-live", "bad-worksheet")


def utc(seconds):
    return (BASE + timedelta(seconds=seconds)).isoformat().replace("+00:00", "Z")


def write_json(path, value):
    with path.open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(value, stream, sort_keys=True, separators=(",", ":"))
        stream.write("\n")


def worksheet(directory, name, headers, rows):
    with (directory / name).open("x", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, headers[name], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def base(scope, profile):
    return {"schema": SCORE_SCHEMA, "scope": scope, "input_kind": "generated", "profile": profile}


def camera_rows(profile):
    for number, alias in enumerate(CAMERAS, 1):
        yield {"camera_alias": alias, "source_type": "generated", "owner_approval": "synthetic-only",
               "make_model": "generated", "firmware": "generated", "codec": "H264",
               "width": 1920, "height": 1080, "fps": 30, "bitrate_mbps": 4,
               "profile": profile, "oem_channel_alias": f"CH-{number:02}",
               "recording_mode": "oem-full-rate" if profile == "oem-companion" else "virtual-replay",
               "clock_reference": "generated-clock", "evidence_path": "unused-generated-reference"}


def measurements(scope, os_name, stage):
    # The scorer ignores these claimed metric values even in a CONSISTENT packet.
    return [{"run_id": scope, "stage": stage, "os": os_name, "camera_alias": alias, "window": "fixture",
             "gate": "worksheet-placeholder", "metric": "operator-disposition", "unit": "none",
             "disposition": "HOLD", "notes": "see independent generated data"} for alias in CAMERAS]


def faults(scope, stage):
    if stage == "D":
        return [], []
    alias = CAMERAS[0]
    rows = []
    windows = []
    for index, start in enumerate((1800, 2700, 3600), 1):
        windows.append({"camera": alias, "interval_ms": [start * 1000, (start + 60) * 1000]})
        rows.append({"run_id": scope, "drill": f"link-{index}", "camera_alias": alias,
                     "approved_operation": "generated-link", "last_good_utc": utc(start - 1),
                     "fault_utc": utc(start), "loss_indicated_utc": utc(start + 2),
                     "restore_utc": utc(start + 30),
                     "explicit_reconnect_utc": utc(start + 32) if index == 3 else "",
                     "first_playable_utc": utc(start + 35), "verified_copy_utc": utc(start + 40),
                     "successful_analysis_utc": utc(start + 50), "unaffected_gates": "separately-scored",
                     "expected_disposition": "HOLD", "actual_disposition": "HOLD",
                     "evidence_path": "unused-generated-reference"})
    rows.append({"run_id": scope, "drill": "companion-restart", "camera_alias": "HOST",
                 "approved_operation": "generated-restart", "last_good_utc": utc(4099),
                 "fault_utc": utc(4100), "restore_utc": utc(4120),
                 "expected_disposition": "HOLD", "actual_disposition": "HOLD",
                 "evidence_path": "unused-generated-reference"})
    return windows, rows


def intervals(start, end, holes):
    cursor = start
    result = []
    for hole_start, hole_end in sorted(holes):
        if hole_end <= cursor or end <= hole_start:
            continue
        if hole_start > cursor:
            result.append([cursor, hole_start])
        cursor = max(cursor, hole_end)
    if cursor < end:
        result.append([cursor, end])
    return result


def source_counts(duration_ms):
    count = duration_ms * 30 // 1000
    return {"source_frames": count, "archive_frames": count - count // 1000,
            "window_ms": duration_ms, "independent_source_count": True}


def truth():
    return {
        "held_out": True, "blind_labels": True, "pinned_iou_and_model": True,
        "pinned_tracking_evaluator": True, "independent_clips": True,
        "distance_motion_occlusion_covered": True, "opportunity_grid_includes_replacements": True,
        "day": {"tp": 60, "fp": 2, "fn_on_returned": 1, "missed_opportunity_boxes": 1,
                "negative_s": 1800, "false_alerts": 0, "truth_tracks": 12,
                "idtp": 110, "idfp": 4, "idfn": 4, "id_switches": 1,
                "tracking_misses": 4, "mota_bp": 9200, "hota_bp": 8500},
        "night": {"tp": 55, "fp": 4, "fn_on_returned": 3, "missed_opportunity_boxes": 2,
                  "negative_s": 1800, "false_alerts": 1, "truth_tracks": 12,
                  "idtp": 100, "idfp": 6, "idfn": 6, "id_switches": 0,
                  "tracking_misses": 6, "mota_bp": 9000, "hota_bp": 8300},
    }


def live_session(index, alias):
    start = 300 + (index // 2) * 120
    return {"camera": alias, "backend": "cuda" if index == 0 else "cpu",
            "explicit_stop": True, "interval_s": [start, start + 120],
            "normal_motion_interval_s": [start, start + 30],
            "session_counters": {"eligible_attempts": 240, "submitted": 238, "returned": 235,
                                 "busy_drops": 2, "gate_skips": 12, "errors": 0},
            "high_motion": {"interval_s": [start + 30, start + 90],
                            "eligible_attempts": 120, "submitted": 119, "returned": 118,
                            "busy_drops": 1, "gate_skips": 6, "errors": 0}}


def installed_data(scope, os_name, stage, duration, case):
    data = base(scope, "oem-companion")
    horizon = duration * 1000
    windows, fault_rows = faults(scope, stage)
    data.update(trial_start_utc=utc(0), fault_windows=windows, cameras={},
                live_off_baseline_s=[0, 60], live_sessions=[
                    live_session(index, alias) for index, alias in enumerate(CAMERAS)])
    for alias in CAMERAS:
        own_outages = [window["interval_ms"] for window in windows if window["camera"] == alias]
        holes = [[start, start + 35000] for start, _ in own_outages]
        if case == "camera-gap" and scope == "ubuntu-load" and alias == "CAM-03":
            holes.append([10000, 14000])
        recordings = []
        for index, (start, end) in enumerate(((0, horizon // 2 + 2000), (horizon // 2, horizon)), 1):
            recordings.append({"segment_id": index, "decoded": True, "hash_matches_original": True,
                               "playable_ms": intervals(start, end, holes)})
        data["cameras"][alias] = {
            "recording": {"inventory_complete": True, "expected_segments": [1, 2], "files": recordings},
            "frames": source_counts(horizon - sum(end - start for start, end in own_outages)),
            "quality": truth(),
            "fault_frame_counters": {str(start): source_counts(end - start)
                                     for start, end in (window["interval_ms"] for window in windows
                                                        if window["camera"] != alias)},
        }
    if stage == "C":
        checks = ("in_progress_work_interrupted", "backup_paused", "previous_pairs_reopened",
                  "no_partial_completion", "no_duplicate_completed_copy", "no_unintended_restart")
        checks += (("service_interrupted_recorded", "completed_analysis_recovered") if os_name == "Ubuntu"
                   else ("temporary_job_scope_observed", "oem_companion_recovered"))
        data["companion_restart"] = dict.fromkeys(checks, True)
    if case == "too-many-live" and scope == "windows-load":
        session = data["live_sessions"][2]
        session["interval_s"] = [300, 420]
        session["normal_motion_interval_s"] = [300, 330]
        session["high_motion"]["interval_s"] = [330, 390]
    data["host"] = {
        "samples": [[offset, 5900 + index % 10, 6200, 4900, 67000, 6700, 6450, 1000 + index % 12]
                    for index, offset in enumerate(range(0, duration, 5))],
        "oom": 0, "io_errors": 0, "sustained_throttle_intervals": 0, "unexplained_backlog_growth": 0,
    }
    return data, fault_rows


def replay_data(scope, duration, case):
    data = base(scope, "virtual-cuda")
    data.update(cuda_worker_sessions=4, virtual_sources=5, cpu_fallbacks=0)
    data["journal_restart"] = dict.fromkeys(("repeated_unread_ids_match", "writes_deduplicated",
                                           "no_unread_after_ack", "interrupted_terminal_recorded",
                                           "no_replayed_inference"), True)
    start, stop = 10 * NS, (10 + duration) * NS
    offers = {**base(scope, "virtual-cuda"), "start_mono_ns": start, "stop_mono_ns": stop, "cameras": {}}
    rows = []
    for index, alias in enumerate(CAMERAS):
        independent = []
        drill = []
        for sequence in range(duration * 2):
            captured = start + sequence * (NS // 2)
            independent.append([sequence, 1, captured])
            row = {"run_id": scope, "camera_alias": alias, "sequence": sequence, "generation": 1,
                   "captured_mono_ns": captured, "state_at_window_close": "committed",
                   "final_accounting_category": "committed_in_window"}
            if sequence % 100 == 32:
                row.update(state_at_window_close="terminal", final_accounting_category="replaced",
                           reason="generated-replacement")
            else:
                parent = captured + 400_000_000 + (sequence % 11) * 5_000_000
                if sequence == duration * 2 - 1:
                    parent = stop + 50_000_000
                    row.update(state_at_window_close="in_flight", final_accounting_category="drain_completed")
                elif case == "slow-return" and scope.endswith("120") and alias == "CAM-04" and sequence < 20:
                    parent = captured + 1_050_000_000
                row.update(submitted_mono_ns=captured + 10_000_000, worker_end_mono_ns=parent - 10_000_000,
                           parent_return_mono_ns=parent, journal_instance="generated-instance",
                           journal_id=index * duration * 2 + sequence + 1,
                           evidence_path="unused-generated-reference")
                if sequence < 20:
                    drill.append([sequence, 1])
                    if not (case == "missing-consumer" and scope.endswith("120") and alias == "CAM-02"
                            and sequence == 1):
                        row.update(consumer_durable_mono_ns=parent + 50_000_000,
                                   ack_mono_ns=parent + 75_000_000)
            rows.append(row)
        if case == "offer-key-swap" and scope.endswith("120") and alias == "CAM-03":
            # Same count and capture timestamp, different identity.
            independent[7][0] = duration * 2
        offers["cameras"][alias] = {
            "admitted_counter": duration * 2, "offer_keys": independent, "consumer_drill_keys": drill,
            "drain_cutoff_mono_ns": stop + NS, "rejected_before_admission": 0,
            "source_errors": 0, "worker_errors": 0, "max_backlog_age_ms": 200,
        }
    if case == "bad-worksheet" and scope.endswith("120"):
        rows.append(dict(rows[0]))
    return data, offers, rows


def generate(root, checker, case):
    root.mkdir()
    for scope, (os_name, stage, duration) in INSTALLED.items():
        if case == "missing-os" and os_name == "Windows":
            continue
        directory = root / scope
        directory.mkdir()
        data, fault_rows = installed_data(scope, os_name, stage, duration, case)
        write_json(directory / "Scoring-evidence.json", data)
        worksheets(directory, checker, scope, os_name, stage, data["profile"], fault_rows, [])
    for scope, duration in REPLAY.items():
        directory = root / scope
        directory.mkdir()
        data, independent, rows = replay_data(scope, duration, case)
        write_json(directory / "Scoring-evidence.json", data)
        write_json(directory / "Independent-offers.json", independent)
        worksheets(directory, checker, scope, "Ubuntu", "replay", data["profile"], [], rows)


def worksheets(directory, checker, scope, os_name, stage, profile, fault_rows, offers):
    tables = (camera_rows(profile), measurements(scope, os_name, stage), fault_rows, offers)
    for name, rows in zip(checker.HEADERS, tables):
        worksheet(directory, name, checker.HEADERS, rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--case", choices=CASES, default="pass")
    args = parser.parse_args()
    try:
        generate(args.output, pilot_evidence, args.case)
    except (OSError, ValueError):
        parser.exit(2, "GENERATION_ERROR: choose a new output directory.\n")
    print("Generated campaign ready.")
