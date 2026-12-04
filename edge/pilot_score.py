"""Deterministic, generated-evidence scoring for the five-camera DVR pilot."""
import argparse
from collections import Counter, defaultdict
import csv
from datetime import datetime
from fractions import Fraction
import hashlib
import io
import json
from pathlib import Path
import stat

from . import fileops, pilot_evidence

CAMERAS = tuple(f"CAM-{i:02}" for i in range(1, 6))
INSTALLED = {
    "ubuntu-load": ("Ubuntu", "C", 7200),
    "ubuntu-endurance": ("Ubuntu", "D", 86400),
    "windows-load": ("Windows", "C", 7200),
    "windows-endurance": ("Windows", "D", 86400),
}
REPLAY = {"virtual-cuda-120": 120, "virtual-cuda-600": 600}
CATEGORIES = (
    "committed_in_window", "drain_completed", "replaced", "stale",
    "budget_dropped", "failed", "pending", "in_flight",
)
NS = 1_000_000_000
MS = 1000
SCORE_SCHEMA = "intelligent-dvr.generated-pilot-score.v1"
LIMIT = 32 * 1024 * 1024

# Policy values use integers or rational numbers so display rounding cannot affect a gate.
LIMITS = {
    "coverage_bp": 9990, "max_gap_ms": 2000, "frame_loss_bp": 50,
    "precision_bp": 9000, "recall_bp": 9000, "idf1_bp": 8500,
    "switches_per_100": 5, "truth_boxes": 100, "truth_tracks": 20,
    "detection_negative_s": 600, "alert_negative_s": 3600, "alerts_per_hour": 1,
    "replace_bp": 200, "in_window_bp": 9700, "by_deadline_bp": 9500,
    "deadline_ns": NS, "parent_p95_ns": 750_000_000, "consumer_p95_ns": 2 * NS,
    "live_return_bp": 9700, "live_busy_bp": 200, "live_max_s": 900,
    "recovery_loss_ms": 15_000, "recovery_auto_ms": 75_000, "recovery_manual_ms": 15_000,
    "headroom_util_bp": 8000, "max_gpu_temp_mc_exclusive": 85000,
    "min_available_bp": 2000, "rss_growth_bp": 1000,
}


class EvidenceError(Exception):
    pass


def need(obj, key, kind):
    if not isinstance(obj, dict) or obj.get(key) is None:
        raise EvidenceError("MISSING_EVIDENCE")
    value = obj[key]
    if type(value) is not kind:
        raise EvidenceError("INVALID_EVIDENCE")
    return value


def integer(obj, key, lo=0, hi=2**63 - 1):
    value = need(obj, key, int)
    if not lo <= value <= hi:
        raise EvidenceError("INVALID_EVIDENCE")
    return value


def require(condition, reason="INVALID_EVIDENCE"):
    if not condition:
        raise EvidenceError(reason)


def gate(passed, values=None, reason=None):
    return {
        "status": {True: "PASS", False: "FAIL", None: "HOLD"}[passed],
        "values": {} if values is None else values,
        "reason": reason or ("THRESHOLD_MISS" if passed is False else None),
    }


def calculate(function, *args):
    try:
        return function(*args)
    except EvidenceError as error:
        return gate(None, reason=str(error))


def status(results):
    states = {result["status"] for result in results}
    if "FAIL" in states:
        return "FAIL"
    if "HOLD" in states or not states:
        return "HOLD"
    return "PASS"


def rank(samples, percentile=95):
    require(bool(samples), "NO_SAMPLES")
    return sorted(samples)[(len(samples) * percentile + 99) // 100 - 1]


def bp(numerator, denominator):
    return ratio(numerator, denominator, 10000)


def ratio(numerator, denominator, scale=1):
    require(denominator > 0, "ZERO_DENOMINATOR")
    return Fraction(scale * numerator, denominator)


def measured(value):
    # A ratio is serialized exactly, even at a threshold boundary.
    return {"numerator": value.numerator, "denominator": value.denominator}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_bytes(path, opener):
    info = path.stat(follow_symlinks=False)
    require(stat.S_ISREG(info.st_mode), "UNSAFE_INPUT")
    require(info.st_size <= LIMIT, "INPUT_LIMIT")
    with opener(path) as stream:
        data = stream.read(LIMIT + 1)
    require(len(data) <= LIMIT, "INPUT_LIMIT")
    return data


def unique_json(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "DUPLICATE_JSON_KEY")
        result[key] = value
    return result


def reject_constant(_):
    raise EvidenceError("INVALID_JSON_NUMBER")


def sidecar(directory, name, opener, files):
    try:
        data = read_bytes(directory / name, opener)
        files[name] = digest(data)
        payload = json.loads(data, object_pairs_hook=unique_json, parse_constant=reject_constant)
        require(isinstance(payload, dict))
        require(payload.get("input_kind") == "generated", "GENERATED_EVIDENCE_REQUIRED")
        return payload, None
    except FileNotFoundError:
        return {}, "MISSING_EVIDENCE"
    except EvidenceError as error:
        return {}, str(error)
    except (OSError, UnicodeError, ValueError, RecursionError):
        return {}, "UNREADABLE_EVIDENCE"


def worksheet_rows(directory, name, expected, opener):
    data = read_bytes(directory / name, opener)
    require(digest(data) == expected, "WORKSHEET_BYTES_CHANGED")
    reader = csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
    return [{key: value.strip() for key, value in row.items()} for row in reader]


def packet(root, scope, os_name, stage, checker):
    directory = root / scope
    if directory.is_symlink():
        return None, {}, {}, {}, "UNSAFE_INPUT"
    report = checker.Packet(directory).check()
    if report["check"] != "CONSISTENT":
        return report, {}, {}, {}, "WORKSHEETS_" + report["check"]
    files = {}
    opener = checker.open_regular
    evidence, problem = sidecar(directory, "Scoring-evidence.json", opener, files)
    if problem:
        return report, files, {}, {}, problem
    if (evidence.get("schema"), evidence.get("scope")) != (SCORE_SCHEMA, scope):
        return report, files, {}, {}, "SCOPE_MISMATCH"
    rows = {}
    try:
        for name in checker.HEADERS:
            rows[name] = worksheet_rows(directory, name, report["files"][name]["sha256"], opener)
        require(all(row["run_id"] == scope and row["os"] == os_name and row["stage"] == stage
                    for row in rows["Measurements.csv"]), "WORKSHEET_SCOPE_MISMATCH")
        for name in ("Faults.csv", "Opportunity-ledger.csv"):
            require(all(row["run_id"] == scope for row in rows[name]), "WORKSHEET_SCOPE_MISMATCH")
    except EvidenceError as error:
        return report, files, {}, {}, str(error)
    except (OSError, ValueError, UnicodeError, csv.Error, AttributeError):
        return report, files, {}, {}, "WORKSHEETS_UNREADABLE"
    return report, files, evidence, rows, None


def interval(value, horizon):
    require(type(value) is list and len(value) == 2)
    start, end = value
    require(type(start) is int and type(end) is int and 0 <= start < end <= horizon)
    return start, end


def union(intervals):
    merged = []
    for start, end in sorted(intervals):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    return merged


def gaps(playable, scheduled):
    result = []
    for start, end in scheduled:
        cursor = start
        for left, right in playable:
            if right <= cursor:
                continue
            if left >= end:
                break
            if cursor < left:
                result.append(left - cursor)
            cursor = max(cursor, min(end, right))
        if cursor < end:
            result.append(end - cursor)
    return result


def inventory(raw, horizon):
    require(need(raw, "inventory_complete", bool), "INCOMPLETE_FILE_INVENTORY")
    expected = need(raw, "expected_segments", list)
    require(bool(expected), "EMPTY_EXPECTED_FILE_INVENTORY")
    require(all(type(key) is int and key > 0 for key in expected))
    require(len(expected) == len(set(expected)))
    files = {}
    playable = []
    corrupt = mismatched = 0
    for row in need(raw, "files", list):
        key = integer(row, "segment_id", 1)
        require(key not in files, "DUPLICATE_FINALIZED_FILE")
        decoded = need(row, "decoded", bool)
        hashes_match = need(row, "hash_matches_original", bool)
        ranges = [interval(item, horizon) for item in need(row, "playable_ms", list)]
        require(decoded == bool(ranges), "DECODER_INTERVAL_CONFLICT")
        files[key] = row
        corrupt += not decoded
        mismatched += not hashes_match
        if key in expected and hashes_match:
            playable.extend(ranges)
    counts = {
        "missing_files": len(set(expected) - files.keys()),
        "unexpected_files": len(files.keys() - set(expected)),
        "corrupt_files": corrupt,
        "hash_mismatches": mismatched,
    }
    return union(playable), counts


def continuity(playable, scheduled):
    lengths = gaps(playable, scheduled)
    total = sum(end - start for start, end in scheduled)
    missing = sum(lengths)
    coverage = bp(total - missing, total)
    longest = max(lengths, default=0)
    values = {
        "scheduled_ms": total, "playable_ms": total - missing,
        "coverage_bp": measured(coverage), "longest_gap_ms": longest,
    }
    return coverage >= LIMITS["coverage_bp"] and longest <= LIMITS["max_gap_ms"], values


def recording(raw, alias, duration, outages, stage):
    horizon = duration * MS
    playable, counts = inventory(raw, horizon)
    wall_pass, wall = continuity(playable, [(0, horizon)])
    steady_ranges = gaps_as_intervals(outages[alias], horizon)
    steady_pass, steady = continuity(playable, steady_ranges)
    file_rotation = len(raw["expected_segments"]) >= 2
    return gate(steady_pass and not any(counts.values()) and (stage != "D" or file_rotation), {
        "file_rotation_observed": file_rotation and not counts["missing_files"],
        **counts, "steady": steady, "wall_clock": wall, "wall_clock_threshold_met": wall_pass,
        "excluded_planned_ms": horizon - steady["scheduled_ms"],
    })


def gaps_as_intervals(exclusions, horizon):
    scheduled = []
    cursor = 0
    for start, end in union(exclusions):
        if cursor < start:
            scheduled.append((cursor, start))
        cursor = end
    if cursor < horizon:
        scheduled.append((cursor, horizon))
    return scheduled


def frame_loss(raw, scheduled_ms):
    require(need(raw, "independent_source_count", bool), "INDEPENDENT_SOURCE_COUNTER_REQUIRED")
    source = integer(raw, "source_frames", 1)
    archive = integer(raw, "archive_frames")
    require(integer(raw, "window_ms", 1) == scheduled_ms, "FRAME_COUNTER_WINDOW_MISMATCH")
    require(archive <= source, "ARCHIVE_COUNTER_EXCEEDS_SOURCE")
    lost = bp(source - archive, source)
    return gate(lost <= LIMITS["frame_loss_bp"],
                {"source_frames": source, "archive_frames": archive, "loss_bp": measured(lost)})


def quality(raw, metric):
    if metric != "false_alerts":
        checks = ("held_out", "blind_labels", "independent_clips", "distance_motion_occlusion_covered")
        if metric == "detection":
            checks += ("pinned_iou_and_model", "opportunity_grid_includes_replacements")
        else:
            checks += ("pinned_tracking_evaluator",)
        for key in checks:
            require(need(raw, key, bool), "TRUTH_DESIGN_UNESTABLISHED")
    fields = {
        "detection": ("tp", "fp", "fn_on_returned", "missed_opportunity_boxes", "negative_s"),
        "false_alerts": ("negative_s", "false_alerts"),
        "tracking": ("truth_tracks", "idtp", "idfp", "idfn", "id_switches", "tracking_misses"),
    }[metric]
    strata = {}
    for label in ("day", "night"):
        data = need(raw, label, dict)
        counts = {key: integer(data, key) for key in fields}
        if metric == "tracking":
            counts["mota_bp"] = integer(data, "mota_bp", -(2**63), 10000)
            counts["hota_bp"] = integer(data, "hota_bp", 0, 10000)
            require(counts["truth_tracks"] > 0 and counts["idtp"] + counts["idfn"] > 0,
                    "MISSING_DAY_OR_NIGHT_SAMPLE")
        elif metric == "detection":
            require(counts["negative_s"] > 0
                    and counts["tp"] + counts["fn_on_returned"] + counts["missed_opportunity_boxes"] > 0,
                    "MISSING_DAY_OR_NIGHT_SAMPLE")
        strata[label] = counts
    return {key: sum(row[key] for row in strata.values()) for key in fields}, strata

def detection(totals, strata):
    tp, fp = totals["tp"], totals["fp"]
    fn = totals["fn_on_returned"] + totals["missed_opportunity_boxes"]
    truth = tp + fn
    short = truth < LIMITS["truth_boxes"] or totals["negative_s"] < LIMITS["detection_negative_s"]
    if short:
        return gate(None, {"truth_boxes": truth, "negative_s": totals["negative_s"]},
                    "INSUFFICIENT_DETECTION_SAMPLE")
    precision = bp(tp, tp + fp) if tp + fp else None
    recall = bp(tp, truth)
    passed = (precision is not None and precision >= LIMITS["precision_bp"]
              and recall >= LIMITS["recall_bp"])
    by_light = {label: {key: data[key] for key in (
        "tp", "fp", "fn_on_returned", "missed_opportunity_boxes", "negative_s")}
                for label, data in strata.items()}
    return gate(passed, {"tp": tp, "fp": fp, "fn": fn, "truth_boxes": truth,
                         "precision_bp": measured(precision) if precision is not None else None,
                         "recall_bp": measured(recall), "strata": by_light})


def alerts(totals, _):
    negative_s = totals["negative_s"]
    if negative_s < LIMITS["alert_negative_s"]:
        return gate(None, {"negative_s": negative_s}, "INSUFFICIENT_ALERT_SAMPLE")
    rate = ratio(totals["false_alerts"], negative_s, 3600)
    return gate(rate <= LIMITS["alerts_per_hour"], {
        "alerts_per_hour": measured(rate), "negative_s": negative_s,
        "false_alerts": totals["false_alerts"],
    })


def tracking(totals, strata):
    tracks = totals["truth_tracks"]
    if tracks < LIMITS["truth_tracks"]:
        return gate(None, {"truth_tracks": tracks}, "INSUFFICIENT_TRACKING_SAMPLE")
    hits = 2 * totals["idtp"]
    idf1 = bp(hits, hits + totals["idfp"] + totals["idfn"])
    switches = ratio(totals["id_switches"], tracks, 100)
    by_light = {label: {key: data[key] for key in (
        "truth_tracks", "idtp", "idfp", "idfn", "id_switches", "tracking_misses",
        "mota_bp", "hota_bp")} for label, data in strata.items()}
    return gate(idf1 >= LIMITS["idf1_bp"] and switches <= LIMITS["switches_per_100"],
                {"idf1_bp": measured(idf1), "switches_per_100": measured(switches),
                 "truth_tracks": tracks, "strata": by_light})


def live_sessions(evidence, duration):
    sessions = need(evidence, "live_sessions", list)
    points = []
    by_camera = defaultdict(list)
    active_intervals = []
    violations = Counter()
    for session in sessions:
        alias = need(session, "camera", str)
        backend = need(session, "backend", str)
        require(alias in CAMERAS and backend in ("cpu", "cuda"))
        start, end = interval(need(session, "interval_s", list), duration)
        active_intervals.append((start, end))
        points.extend([(start, 1, alias, backend), (end, -1, alias, backend)])
        violations["session_over_900_s"] += end - start > LIMITS["live_max_s"]
        violations["missing_explicit_stop"] += not need(session, "explicit_stop", bool)
        by_camera[alias].append((session, start, end))
    running = Counter()
    peak = peak_cuda = active = cuda = 0
    for _, change, alias, backend in sorted(points):
        running[alias] += change
        active += change
        cuda += change if backend == "cuda" else 0
        peak = max(peak, active)
        peak_cuda = max(peak_cuda, cuda)
        violations["duplicate_active_camera"] += running[alias] > 1
    baseline = interval(need(evidence, "live_off_baseline_s", list), duration)
    baseline_clear = all(end <= baseline[0] or baseline[1] <= start
                         for start, end in active_intervals)
    values = {"peak_sessions": peak, "peak_cuda_sessions": peak_cuda,
              "sessions": len(sessions), "violations": dict(violations),
              "baseline_seconds": baseline[1] - baseline[0]}
    if not sessions:
        return gate(None, values, "NO_LIVE_SESSIONS"), by_camera
    return gate(peak <= 2 and peak_cuda <= 1 and not any(violations.values()) and baseline_clear, values), by_camera


def live_counters(raw):
    fields = ("eligible_attempts", "submitted", "returned", "busy_drops", "gate_skips", "errors")
    data = {name: integer(raw, name) for name in fields}
    require(data["eligible_attempts"] == data["submitted"] + data["busy_drops"]
            and data["returned"] <= data["submitted"], "LIVE_COUNTERS_DO_NOT_RECONCILE")
    return data


def live_camera(sessions):
    if not sessions:
        return gate(None, reason="CAMERA_NOT_ROTATED")
    totals = Counter()
    windows = []
    normal_windows = 0
    for session, start, end in sessions:
        normal = None
        if session.get("normal_motion_interval_s") is not None:
            normal = interval(need(session, "normal_motion_interval_s", list), end)
            require(normal[0] >= start, "NORMAL_MOTION_OUTSIDE_SESSION")
            normal_windows += 1
        whole = live_counters(need(session, "session_counters", dict))
        totals.update(whole)
        if session.get("high_motion") is None:
            continue
        sample = need(session, "high_motion", dict)
        begin, stop = interval(need(sample, "interval_s", list), end)
        require(start <= begin and stop - begin == 60, "INVALID_HIGH_MOTION_WINDOW")
        require(normal is None or normal[1] <= begin or stop <= normal[0], "MOTION_WINDOWS_OVERLAP")
        counts = live_counters(sample)
        require(all(counts[key] <= whole[key] for key in counts), "HIGH_MOTION_EXCEEDS_SESSION")
        returned = bp(counts["returned"], counts["submitted"])
        busy = bp(counts["busy_drops"], counts["eligible_attempts"])
        windows.append({"return_bp": measured(returned), "busy_bp": measured(busy),
                        "counts": counts,
                        "threshold_met": returned >= LIMITS["live_return_bp"]
                        and busy <= LIMITS["live_busy_bp"] and counts["errors"] == 0})
    values = {"sessions": len(sessions), "session_counts": dict(totals), "high_motion": windows,
              "normal_motion_windows": normal_windows}
    if totals["errors"]:
        return gate(False, values, "LIVE_SESSION_ERRORS")
    if not windows:
        return gate(None, values, "MISSING_HIGH_MOTION_WINDOW")
    if not all(window["threshold_met"] for window in windows):
        return gate(False, values)
    if not normal_windows:
        return gate(None, values, "MISSING_NORMAL_MOTION_WINDOW")
    return gate(True, values)


def elapsed_ms(later, earlier):
    delta = later - earlier
    return Fraction((delta.days * 86400 + delta.seconds) * 1_000_000 + delta.microseconds, 1000)


def time_value(row, field):
    value = row[field]
    require(bool(value), "FAULT_TIMESTAMP_MISSING")
    try:
        time = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as error:
        raise EvidenceError("INVALID_FAULT_TIMESTAMP") from error
    require(time.utcoffset() is not None, "INVALID_FAULT_TIMESTAMP")
    return time


def fault_plan(evidence, rows, horizon, stage):
    exclusions = {camera: [] for camera in CAMERAS}
    if stage == "D":
        require(not rows and not evidence.get("fault_windows"), "UNPLANNED_ENDURANCE_FAULT")
        return exclusions, []
    start = need(evidence, "trial_start_utc", str)
    origin = time_value({"start": start}, "start")
    windows = need(evidence, "fault_windows", list)
    require(len(windows) == 3, "THREE_FAULT_WINDOWS_REQUIRED")
    links = []
    for number, window in enumerate(windows, 1):
        name = f"link-{number}"
        hits = [row for row in rows if row["drill"] == name]
        require(len(hits) == 1, "THREE_UNIQUE_LINK_DRILLS_REQUIRED")
        row = hits[0]
        alias = need(window, "camera", str)
        require(alias in CAMERAS and row["camera_alias"] == alias, "FAULT_CAMERA_MISMATCH")
        require(row["approved_operation"] == "generated-link", "FAULT_PLAN_UNBOUND")
        first, last = interval(need(window, "interval_ms", list), horizon)
        require(30_000 <= last - first <= 105_000
                and elapsed_ms(time_value(row, "fault_utc"), origin) == first,
                "FAULT_PLAN_UNBOUND")
        exclusions[alias].append((first, last))
        links.append((row, first, last))
    require(len(union((first, last) for _, first, last in links)) == 3, "FAULT_WINDOWS_OVERLAP")
    return exclusions, links


def link_drill(row, start, end, camera_evidence, horizon):
    fault = time_value(row, "fault_utc")
    loss = elapsed_ms(time_value(row, "loss_indicated_utc"), time_value(row, "last_good_utc"))
    restore = time_value(row, "restore_utc")
    outage = elapsed_ms(restore, fault)
    first = time_value(row, "first_playable_utc")
    auto = not row["explicit_reconnect_utc"]
    baseline = restore if auto else time_value(row, "explicit_reconnect_utc")
    recovery = elapsed_ms(first, baseline)
    copy = elapsed_ms(time_value(row, "verified_copy_utc"), restore)
    analysis = elapsed_ms(time_value(row, "successful_analysis_utc"), restore)
    values = {"loss_ms": measured(loss), "outage_ms": measured(outage),
              "first_playable_ms": measured(recovery), "automatic_retry": auto,
              "verified_copy_after_restore_ms": measured(copy),
              "analysis_after_restore_ms": measured(analysis), "unaffected": {}}
    timely = (outage == 30_000 and 0 <= loss <= LIMITS["recovery_loss_ms"]
              and elapsed_ms(time_value(row, "loss_indicated_utc"), fault) >= 0
              and 0 <= recovery <= LIMITS["recovery_auto_ms" if auto else "recovery_manual_ms"]
              and elapsed_ms(first, fault) <= end - start and copy >= 0 and analysis >= 0)
    unaffected = values["unaffected"]
    for alias in CAMERAS:
        if alias == row["camera_alias"]:
            continue
        unaffected[alias] = calculate(unaffected_recording, camera_evidence.get(alias), start, end, horizon)
    outcomes = [gate(timely), *unaffected.values()]
    outcome = status(outcomes)
    return gate({"PASS": True, "FAIL": False, "HOLD": None}[outcome], values,
                "UNAFFECTED_EVIDENCE_INCOMPLETE" if outcome == "HOLD" else None)


def unaffected_recording(raw, start, end, horizon):
    playable, _ = inventory(need(raw, "recording", dict), horizon)
    passed, values = continuity(playable, [(start, end)])
    result = calculate(lambda: frame_loss(need(need(raw, "fault_frame_counters", dict),
                                               str(start), dict), end - start))
    return gate(False if not passed else {"PASS": True, "FAIL": False, "HOLD": None}[result["status"]],
                {**values, "frame_loss": result}, result["reason"] if passed else None)


def companion(evidence, rows, os_name):
    hits = [row for row in rows if row["drill"] == "companion-restart" and row["camera_alias"] == "HOST"]
    require(len(hits) == 1 and len(rows) == 4, "COMPANION_DRILL_UNBOUND")
    require(hits[0]["approved_operation"] == "generated-restart", "COMPANION_DRILL_UNBOUND")
    data = need(evidence, "companion_restart", dict)
    checks = ["in_progress_work_interrupted", "backup_paused", "previous_pairs_reopened",
              "no_partial_completion", "no_duplicate_completed_copy", "no_unintended_restart"]
    checks.extend(["service_interrupted_recorded", "completed_analysis_recovered"]
                  if os_name == "Ubuntu" else ["temporary_job_scope_observed", "oem_companion_recovered"])
    results = {name: need(data, name, bool) for name in checks}
    return gate(all(results.values()), results)


def headroom(evidence, duration):
    host = need(evidence, "host", dict)
    rows = need(host, "samples", list)
    require(len(rows) == duration // 5, "HOST_SAMPLE_CADENCE_INCOMPLETE")
    fields = ("gpu_bp", "vram_bp", "cpu_bp", "gpu_temp_mc", "ram_available_bp",
              "volume_free_bp", "app_rss_mib")
    sampled = {key: [] for key in fields}
    for index, row in enumerate(rows):
        require(type(row) is list and len(row) == len(fields) + 1)
        require(all(type(value) is int and value >= 0 for value in row))
        require(row[0] == index * 5, "HOST_SAMPLE_CADENCE_INCOMPLETE")
        require(all(row[at] <= 10000 for at in (1, 2, 3, 5, 6)))
        for key, value in zip(fields, row[1:]):
            sampled[key].append(value)
    first_hour = sorted(sampled["app_rss_mib"][:720])
    last_hour = sorted(sampled["app_rss_mib"][-720:])
    first_rss = Fraction(first_hour[359] + first_hour[360], 2)
    last_rss = Fraction(last_hour[359] + last_hour[360], 2)
    rss_growth = 10000 * (last_rss - first_rss) / first_rss if first_rss else None
    require(rss_growth is not None, "ZERO_RSS_BASELINE")
    p95 = {key: rank(sampled[key]) for key in fields[:3]}
    temperature = max(sampled["gpu_temp_mc"])
    ram, volume = (min(sampled[key]) for key in ("ram_available_bp", "volume_free_bp"))
    incidents = {key: integer(host, key) for key in (
        "oom", "io_errors", "sustained_throttle_intervals", "unexplained_backlog_growth")}
    passed = (max(p95.values()) <= LIMITS["headroom_util_bp"]
              and temperature < LIMITS["max_gpu_temp_mc_exclusive"]
              and min(ram, volume) >= LIMITS["min_available_bp"]
              and abs(rss_growth) <= LIMITS["rss_growth_bp"] and not any(incidents.values()))
    return gate(passed, {"samples": len(rows), "utilization_p95_bp": p95, "peak_gpu_temp_mc": temperature,
                         "min_available_ram_bp": ram, "min_free_volume_bp": volume,
                         "first_hour_rss_mib": measured(first_rss), "last_hour_rss_mib": measured(last_rss),
                         "rss_growth_bp": measured(rss_growth), **incidents})


def decode_ledger(ledger):
    return {(int(row["sequence"]), int(row["generation"])): row for row in ledger}


def intake(data, ledger, start, stop):
    entries = need(data, "offer_keys", list)
    admitted = integer(data, "admitted_counter")
    keys = {}
    for item in entries:
        require(type(item) is list and len(item) == 3)
        require(all(type(value) is int and 0 <= value <= 2**63 - 1 for value in item))
        sequence, generation, captured = item
        key = (sequence, generation)
        require(key not in keys, "DUPLICATE_INDEPENDENT_OFFER")
        require(start <= captured < stop, "INDEPENDENT_OFFER_OUTSIDE_WINDOW")
        keys[key] = captured
    worksheet = decode_ledger(ledger)
    buckets = Counter((clock - start) // NS for clock in keys.values())
    counts = Counter(row["final_accounting_category"] for row in worksheet.values())
    missing = keys.keys() - worksheet.keys()
    extra = worksheet.keys() - keys.keys()
    mismatched = sum(int(worksheet[key]["captured_mono_ns"]) != keys[key]
                     for key in keys.keys() & worksheet.keys())
    clock_faults = 0
    cutoff = integer(data, "drain_cutoff_mono_ns", stop + 1)
    successes, drain = [], []
    for row in worksheet.values():
        category = row["final_accounting_category"]
        capture = int(row["captured_mono_ns"])
        clock_faults += not start <= capture < stop
        actual = row.get("parent_return_mono_ns")
        state = row["state_at_window_close"]
        if category == "committed_in_window":
            clock_faults += not (int(actual) < stop and state == "committed")
        elif category == "drain_completed":
            clock_faults += not (stop <= int(actual) <= cutoff and state in ("pending", "in_flight"))
        else:
            expected_state = category if category in ("pending", "in_flight") else "terminal"
            clock_faults += state != expected_state
            if actual:
                # Failed outcomes can reach the parent; other losses cannot be successful returns.
                clock_faults += category != "failed" or int(actual) > cutoff
        if category == "committed_in_window":
            successes.append(int(actual) - capture)
        if category == "drain_completed":
            drain.append(int(actual) - capture)
    delta = admitted - sum(counts.values())
    clock_faults += sum(int(row["submitted_mono_ns"]) > cutoff
                        for row in worksheet.values() if row.get("submitted_mono_ns"))
    values = {"admitted_counter": admitted, "ledger_rows": len(worksheet), "accounting_delta": delta,
              "independent_keys": len(keys), "missing_keys": len(missing), "extra_keys": len(extra),
              "capture_timestamp_mismatches": mismatched, "window_or_state_conflicts": clock_faults,
              "categories": {name: counts[name] for name in CATEGORIES},
              "rejected_before_admission": integer(data, "rejected_before_admission"),
              "source_errors": integer(data, "source_errors"),
              "worker_errors": integer(data, "worker_errors"),
              "max_backlog_age_ms": integer(data, "max_backlog_age_ms"),
              "observed_offers_per_s": measured(ratio(admitted, (stop - start) // NS))}
    passed = not any((delta, admitted - len(keys), missing, extra, mismatched, clock_faults))
    planned_rate_met = (len(buckets) == (stop - start) // NS
                        and all(count == 2 for count in buckets.values()))
    return gate(passed, values, None if passed else "INDEPENDENT_OFFER_MISMATCH"), planned_rate_met, successes, drain, worksheet


def replay_gates(results):
    reconciled, planned_rate_met, successes, drain, _ = results
    if reconciled["status"] != "PASS":
        return gate(None, reason="OFFER_RECONCILIATION_REQUIRED")
    values = reconciled["values"]
    count = values["admitted_counter"]
    if not count:
        return gate(None, reason="NO_ADMITTED_OFFERS")
    categories = values["categories"]
    replaced = bp(categories["replaced"], count)
    in_window = bp(len(successes), count)
    timely = sum(sample <= LIMITS["deadline_ns"] for sample in successes)
    timely_drain = sum(sample <= LIMITS["deadline_ns"] for sample in drain)
    deadline = bp(timely + timely_drain, count)
    passed = (planned_rate_met and replaced <= LIMITS["replace_bp"] and in_window >= LIMITS["in_window_bp"]
              and deadline >= LIMITS["by_deadline_bp"] and not any(
                  (categories["failed"], values["source_errors"], values["worker_errors"])))
    return gate(passed, {"fixed_2_offers_per_s_met": planned_rate_met, "replaced_bp": measured(replaced),
                         "committed_in_window_bp": measured(in_window), "all_offer_deadline_bp": measured(deadline),
                         "offers": count, "deadline_hits": timely + timely_drain, "deadline_hits_in_drain": timely_drain})


def parent_latency(results):
    reconciled, _, successes, _, worksheet = results
    require(reconciled["status"] == "PASS", "OFFER_RECONCILIATION_REQUIRED")
    if not successes:
        return gate(None, {"samples": 0}, "NO_IN_WINDOW_SUCCESSES")
    successful = [row for row in worksheet.values() if row["final_accounting_category"] == "committed_in_window"]
    worker = [int(row["worker_end_mono_ns"]) - int(row["submitted_mono_ns"]) for row in successful]
    p95 = rank(successes)
    return gate(p95 <= LIMITS["parent_p95_ns"],
                {"samples": len(successes), "p50_ns": rank(successes, 50), "p95_ns": p95,
                 "p99_ns": rank(successes, 99), "worker_p95_ns": rank(worker)})


def consumer_latency(data, results):
    reconciled, _, _, _, worksheet = results
    require(reconciled["status"] == "PASS", "OFFER_RECONCILIATION_REQUIRED")
    drill = need(data, "consumer_drill_keys", list)
    require(bool(drill), "NO_CONSUMER_DRILL_SAMPLE")
    keys = []
    for item in drill:
        require(type(item) is list and len(item) == 2 and all(type(x) is int and x >= 0 for x in item))
        keys.append(tuple(item))
    require(len(keys) == len(set(keys)), "DUPLICATE_CONSUMER_DRILL_KEY")
    lags, acknowledgments = [], []
    for key in keys:
        row = worksheet.get(key)
        require(bool(row) and row["final_accounting_category"] in CATEGORIES[:2], "CONSUMER_DRILL_RESULT_MISSING")
        require(bool(row["consumer_durable_mono_ns"] and row["ack_mono_ns"]), "CONSUMER_BOUNDARY_MISSING")
        lags.append(int(row["consumer_durable_mono_ns"]) - int(row["captured_mono_ns"]))
        acknowledgments.append(int(row["ack_mono_ns"]) - int(row["consumer_durable_mono_ns"]))
    p95 = rank(lags)
    return gate(p95 <= LIMITS["consumer_p95_ns"],
                {"samples": len(lags), "p50_ns": rank(lags, 50), "p95_ns": p95,
                 "p99_ns": rank(lags, 99), "durable_to_ack_p95_ns": rank(acknowledgments)})


def oem_profile(evidence, rows):
    require(need(evidence, "profile", str) == "oem-companion", "INSTALLED_PROFILE_MISMATCH")
    channels = [row["oem_channel_alias"] for row in rows]
    counts = {"camera_aliases": len(rows), "distinct_channels": len(set(channels))}
    return gate(counts["distinct_channels"] == len(CAMERAS)
                and all(row["recording_mode"] == "oem-full-rate" for row in rows), counts)


def simultaneous_recording(cameras, horizon, exclusions):
    common = [(0, horizon)]
    for alias in CAMERAS:
        playable, _ = inventory(need(cameras.get(alias), "recording", dict), horizon)
        common = overlap(common, playable)
    whole = sum(end - start for start, end in common)
    scheduled = gaps_as_intervals([item for ranges in exclusions.values() for item in ranges], horizon)
    simultaneous = sum(end - start for start, end in overlap(common, scheduled))
    total = sum(end - start for start, end in scheduled)
    return gate(simultaneous > 0, {"simultaneous_playable_wall_ms": whole,
                                   "simultaneous_playable_steady_ms": simultaneous,
                                   "common_scheduled_steady_ms": total})


def overlap(left, right):
    merged = []
    i = j = 0
    while i < len(left) and j < len(right):
        start = max(left[i][0], right[j][0])
        end = min(left[i][1], right[j][1])
        if start < end:
            merged.append((start, end))
        if left[i][1] <= right[j][1]:
            i += 1
        else:
            j += 1
    return merged


def installed(evidence, rows, os_name, stage, duration):
    horizon = duration * MS
    cameras = evidence.get("cameras")
    cameras = cameras if isinstance(cameras, dict) else {}
    faults = rows["Faults.csv"]
    host_gates = {"oem_profile": calculate(oem_profile, evidence, rows["Cameras.csv"]),
                  "rtx_5080_headroom": calculate(headroom, evidence, duration)}
    extra = bool(rows["Opportunity-ledger.csv"])
    host_gates["scope_isolation"] = gate(not extra, {"replay_rows_in_installed_scope": len(rows["Opportunity-ledger.csv"])})
    try:
        exclusions, links = fault_plan(evidence, faults, horizon, stage)
    except EvidenceError as error:
        exclusions, links = None, []
        host_gates["fault_plan"] = gate(None, reason=str(error))
        host_gates["simultaneous_oem_recording"] = gate(None, reason="FAULT_PLAN_REQUIRED")
    else:
        host_gates["simultaneous_oem_recording"] = calculate(simultaneous_recording, cameras, horizon, exclusions)
        host_gates["fault_plan"] = gate(True, {"planned_link_drills": len(links)}) if stage == "C" else {
            "status": "N/A", "values": {}, "reason": "FAULT_DRILLS_SCOPED_TO_LOAD"
        }
    if stage == "C":
        for index, (row, start, end) in enumerate(links, 1):
            host_gates[f"link_drill_{index}"] = calculate(link_drill, row, start, end, cameras, horizon)
        host_gates["companion_restart"] = calculate(companion, evidence, faults, os_name)
    try:
        live, per_camera = live_sessions(evidence, duration)
    except EvidenceError as error:
        live, per_camera = gate(None, reason=str(error)), {}
    host_gates["live_ai_session_limits"] = live
    scored_cameras = {}
    for alias in CAMERAS:
        data = cameras.get(alias)
        camera_gates = {"rotating_live_ai": calculate(live_camera, per_camera.get(alias, []))}
        schedule_ms = (sum(end - start for start, end in gaps_as_intervals(exclusions[alias], horizon))
                       if exclusions is not None else None)
        if exclusions is None:
            camera_gates["oem_recording"] = gate(None, reason="FAULT_PLAN_REQUIRED")
            camera_gates["source_to_archive_loss"] = gate(None, reason="FAULT_PLAN_REQUIRED")
        else:
            camera_gates["oem_recording"] = calculate(
                lambda: recording(need(data, "recording", dict), alias, duration, exclusions, stage))
            camera_gates["source_to_archive_loss"] = calculate(
                lambda: frame_loss(need(data, "frames", dict), schedule_ms))
        for name, evaluator in (("detection", detection), ("false_alerts", alerts), ("tracking", tracking)):
            camera_gates[name] = calculate(lambda: evaluator(*quality(need(data, "quality", dict), name)))
        scored_cameras[alias] = {"status": status(camera_gates.values()), "gates": camera_gates}
    return host_gates, scored_cameras


def synthetic_journal_restart(evidence):
    tests = need(evidence, "journal_restart", dict)
    results = {name: need(tests, name, bool) for name in (
        "repeated_unread_ids_match", "writes_deduplicated", "no_unread_after_ack",
        "interrupted_terminal_recorded", "no_replayed_inference")}
    return gate(all(results.values()), results)


def replay_profile(evidence):
    workers = integer(evidence, "cuda_worker_sessions", 1)
    sources = integer(evidence, "virtual_sources", 1)
    fallback = integer(evidence, "cpu_fallbacks")
    return gate(workers == 4 and sources == len(CAMERAS) and fallback == 0,
                {"cuda_worker_sessions": workers, "virtual_sources": sources, "cpu_fallbacks": fallback})


def replay(directory, evidence, rows, duration, opener, fingerprints):
    offers, problem = sidecar(directory, "Independent-offers.json", opener, fingerprints)
    if not problem and (offers.get("schema"), offers.get("scope")) != (SCORE_SCHEMA, evidence["scope"]):
        problem = "INDEPENDENT_OFFER_SCOPE_MISMATCH"
    host = {"journal_restart_drill": calculate(synthetic_journal_restart, evidence),
            "virtual_replay_profile": calculate(replay_profile, evidence)}
    host["scope_isolation"] = gate(not rows["Faults.csv"] and evidence.get("profile") == "virtual-cuda",
                                   {"installed_fault_rows": len(rows["Faults.csv"])})
    grouped = defaultdict(list)
    for row in rows["Opportunity-ledger.csv"]:
        grouped[row["camera_alias"]].append(row)
    cameras = {}
    for alias in CAMERAS:
        data = None
        reason = problem
        if not reason:
            try:
                start = integer(offers, "start_mono_ns")
                stop = integer(offers, "stop_mono_ns", start + 1)
                require(stop - start == duration * NS, "REPLAY_WINDOW_DURATION_MISMATCH")
                data = need(need(offers, "cameras", dict), alias, dict)
                results = intake(data, grouped[alias], start, stop)
            except EvidenceError as error:
                reason = str(error)
        if reason:
            gates = {"independent_offer_reconciliation": gate(None, reason=reason)}
            for name in ("scheduling", "parent_return_latency", "consumer_durable_latency"):
                gates[name] = gate(None, reason="OFFER_RECONCILIATION_REQUIRED")
        else:
            gates = {"independent_offer_reconciliation": results[0],
                     "scheduling": calculate(replay_gates, results),
                     "parent_return_latency": calculate(parent_latency, results),
                     "consumer_durable_latency": calculate(consumer_latency, data, results)}
        cameras[alias] = {"status": status(gates.values()), "gates": gates}
    return host, cameras


def scope_receipt(root, scope, os_name, stage, duration, checker):
    check, fingerprints, evidence, rows, problem = packet(root, scope, os_name, stage, checker)
    result = {"classification": "virtual_cuda_replay" if stage == "replay" else "installed_oem_companion",
              "os_scope": os_name, "stage": stage, "scheduled_seconds": duration,
              "worksheet_consistency": check, "sidecar_sha256": fingerprints,
              "status": "HOLD", "reason": problem}
    if problem:
        return result
    if stage == "replay":
        host, cameras = replay(root / scope, evidence, rows, duration, checker.open_regular, fingerprints)
    else:
        host, cameras = installed(evidence, rows, os_name, stage, duration)
    statuses = [*host.values(), *cameras.values()]
    result.update(status=status(statuses), host_gates=host, cameras=cameras)
    return result


def combine(scopes, names):
    states = Counter(scopes[name]["status"] for name in names)
    return {"status": status(scopes[name] for name in names),
            "scope_counts": {name: states[name] for name in ("PASS", "FAIL", "HOLD")}}


def score(root, checker=pilot_evidence):
    scopes = {name: scope_receipt(root, name, *config, checker) for name, config in INSTALLED.items()}
    for name, seconds in REPLAY.items():
        scopes[name] = scope_receipt(root, name, "Ubuntu", "replay", seconds, checker)
    return {
        "schema": SCORE_SCHEMA, "input_kind": "generated",
        "checker_sha256": {module.__name__.rsplit(".", 1)[-1]: digest(Path(module.__file__).read_bytes())
                           for module in (fileops, checker)},
        "scorer_sha256": digest(Path(__file__).read_bytes()),
        "thresholds": LIMITS,
        "worksheet_consistency_is_structure_only": True,
        "installed_numeric_gates": combine(scopes, INSTALLED),
        "optional_virtual_cuda_numeric_gates": combine(scopes, REPLAY),
        "manual_reviews": {
            "stages_a_and_b_workflow": "HOLD",
            "source_evidence_and_truth_authentication": "HOLD",
            "installed_kit_and_hardware_identity": "HOLD",
            "operator_ui_review_and_event_persistence": "HOLD",
            "power_loss_durability": "HOLD",
        },
        "owner_acceptance": "HOLD", "physical_acceptance": "HOLD",
        "scopes": scopes,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path, help="Generated campaign directory")
    parser.add_argument("--output", required=True, type=Path, help="New receipt path")
    args = parser.parse_args()
    try:
        report = score(args.input)
        with args.output.open("x", encoding="utf-8", newline="\n") as output:
            json.dump(report, output, sort_keys=True, indent=2, allow_nan=False)
            output.write("\n")
    except (OSError, ValueError):
        parser.exit(2, "SCORING_ERROR: verify the campaign path and use a new writable output path.\n")
    installed_status = report["installed_numeric_gates"]["status"]
    replay_status = report["optional_virtual_cuda_numeric_gates"]["status"]
    print(f"Generated numeric gates: installed={installed_status}, virtual replay={replay_status}. Physical acceptance=HOLD.")
    return 0 if installed_status == replay_status == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
