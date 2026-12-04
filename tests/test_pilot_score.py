"""Generated regression cases for the prototype and its merged checker adapter."""
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from edge import fileops, pilot_evidence, pilot_score as score
from scripts import generate_pilot_score_fixture as generate


class PilotScoring(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.checker = pilot_evidence
        cls.temp = TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root = Path(cls.temp.name)
        cls.passing = cls.run_case("pass")

    @classmethod
    def run_case(cls, case):
        path = cls.root / case
        generate.generate(path, cls.checker, case)
        return score.score(path, cls.checker)

    def scope(self, name, receipt=None):
        return (receipt or self.passing)["scopes"][name]

    def gates(self, scope, camera, receipt=None):
        return self.scope(scope, receipt)["cameras"][camera]["gates"]

    def test_positive_receipt_and_repeatability(self):
        self.assertEqual(self.passing, score.score(self.root / "pass", self.checker))
        self.assertEqual(self.passing["installed_numeric_gates"]["scope_counts"], {"PASS": 4, "FAIL": 0, "HOLD": 0})
        self.assertEqual(self.passing["optional_virtual_cuda_numeric_gates"]["status"], "PASS")
        self.assertEqual(self.passing["owner_acceptance"], "HOLD")
        self.assertEqual(self.passing["physical_acceptance"], "HOLD")
        for scope in self.passing["scopes"].values():
            self.assertEqual(scope["worksheet_consistency"]["check"], "CONSISTENT")
            self.assertEqual(scope["worksheet_consistency"]["field_acceptance"], "HOLD")

    def test_planned_outage_wall_and_steady(self):
        value = self.gates("ubuntu-load", "CAM-01")["oem_recording"]["values"]
        self.assertEqual(value["excluded_planned_ms"], 180000)
        self.assertEqual(value["steady"]["playable_ms"], 7020000)
        self.assertEqual(value["wall_clock"]["playable_ms"], 7095000)
        self.assertEqual(value["wall_clock"]["longest_gap_ms"], 35000)
        self.assertFalse(value["wall_clock_threshold_met"])

    def test_one_camera_gap_fails_even_with_good_percentage(self):
        report = self.run_case("camera-gap")
        data = self.scope("ubuntu-load", report)
        self.assertEqual(data["worksheet_consistency"]["check"], "CONSISTENT")
        self.assertEqual(data["cameras"]["CAM-02"]["status"], "PASS")
        gate = data["cameras"]["CAM-03"]["gates"]["oem_recording"]
        self.assertEqual(gate["status"], "FAIL")
        self.assertEqual(gate["values"]["steady"]["longest_gap_ms"], 4000)
        self.assertEqual(report["installed_numeric_gates"]["status"], "FAIL")
        self.assertEqual(report["optional_virtual_cuda_numeric_gates"]["status"], "PASS")

    def test_missing_windows_remains_hold(self):
        report = self.run_case("missing-os")
        self.assertEqual(report["installed_numeric_gates"]["scope_counts"], {"PASS": 2, "FAIL": 0, "HOLD": 2})
        self.assertEqual(self.scope("windows-endurance", report)["worksheet_consistency"]["check"], "INCOMPLETE")

    def test_equal_count_wrong_independent_key(self):
        report = self.run_case("offer-key-swap")
        gates = self.gates("virtual-cuda-120", "CAM-03", report)
        gate = gates["independent_offer_reconciliation"]
        self.assertEqual(gate["status"], "FAIL")
        self.assertEqual(gate["values"]["accounting_delta"], 0)
        self.assertEqual(gate["values"]["missing_keys"], 1)
        self.assertEqual(gate["values"]["extra_keys"], 1)
        self.assertEqual(gates["parent_return_latency"]["status"], "HOLD")
        self.assertEqual(report["installed_numeric_gates"]["status"], "PASS")

    def test_slow_parent_returns_and_all_offer_deadline(self):
        report = self.run_case("slow-return")
        gates = self.gates("virtual-cuda-120", "CAM-04", report)
        self.assertEqual(gates["independent_offer_reconciliation"]["status"], "PASS")
        self.assertEqual(gates["scheduling"]["status"], "FAIL")
        self.assertEqual(gates["parent_return_latency"]["values"]["p95_ns"], 1_050_000_000)
        self.assertEqual(gates["parent_return_latency"]["status"], "FAIL")
        self.assertEqual(gates["consumer_durable_latency"]["status"], "PASS")

    def test_each_outcome_stays_in_offer_denominator(self):
        gates = self.gates("virtual-cuda-120", "CAM-02")
        rec = gates["independent_offer_reconciliation"]["values"]
        schedule = gates["scheduling"]["values"]
        self.assertEqual(sum(rec["categories"].values()), 240)
        self.assertEqual(rec["categories"]["drain_completed"], 1)
        self.assertEqual(rec["categories"]["replaced"], 3)
        self.assertEqual(schedule["offers"], 240)
        self.assertEqual(schedule["deadline_hits_in_drain"], 1)
        self.assertEqual(schedule["deadline_hits"], 237)
        self.assertEqual(gates["parent_return_latency"]["values"]["samples"], 236)

    def test_missing_designated_consumer_boundary(self):
        report = self.run_case("missing-consumer")
        gates = self.gates("virtual-cuda-120", "CAM-02", report)
        self.assertEqual(gates["parent_return_latency"]["status"], "PASS")
        self.assertEqual(gates["consumer_durable_latency"]["reason"], "CONSUMER_BOUNDARY_MISSING")

    def test_too_many_live_sessions(self):
        report = self.run_case("too-many-live")
        gate = self.scope("windows-load", report)["host_gates"]["live_ai_session_limits"]
        self.assertEqual(gate["values"]["peak_sessions"], 3)
        self.assertEqual(gate["status"], "FAIL")

    def test_session_ceiling_and_exclusive_cuda(self):
        payload, _ = generate.installed_data("unit", "Ubuntu", "C", 7200, "pass")
        payload["live_sessions"][0]["interval_s"][1] = 1201
        payload["live_sessions"][1]["backend"] = "cuda"
        gate, _ = score.live_sessions(payload, 7200)
        self.assertEqual(gate["values"]["peak_cuda_sessions"], 2)
        self.assertEqual(gate["values"]["violations"]["session_over_900_s"], 1)
        self.assertEqual(gate["status"], "FAIL")
        payload["live_sessions"] = [payload["live_sessions"][0]]
        payload["live_sessions"][0]["interval_s"][1] = 1200
        self.assertEqual(score.live_sessions(payload, 7200)[0]["status"], "PASS")

    def test_bad_worksheet_suppresses_gate_calculation(self):
        report = self.run_case("bad-worksheet")
        data = self.scope("virtual-cuda-120", report)
        self.assertEqual(data["worksheet_consistency"]["check"], "INVALID")
        self.assertNotIn("cameras", data)
        self.assertEqual(data["reason"], "WORKSHEETS_INVALID")

    def test_exact_coverage_and_loss_boundaries(self):
        result, data = score.continuity(score.union([(1000, 1500000), (1499000, 2000000)]), [(0, 2000000)])
        self.assertTrue(result)
        self.assertEqual(data["playable_ms"], 1999000)
        for archive, outcome in ((199, "PASS"), (198, "FAIL")):
            with self.subTest(archive=archive):
                payload = {"source_frames": 200, "archive_frames": archive,
                           "window_ms": 1000, "independent_source_count": True}
                self.assertEqual(score.frame_loss(payload, 1000)["status"], outcome)

    def test_intersection_proves_simultaneous_scheduled_playback(self):
        gate = self.scope("ubuntu-load")["host_gates"]["simultaneous_oem_recording"]
        self.assertEqual(gate["values"]["simultaneous_playable_steady_ms"], 7020000)
        self.assertEqual(gate["values"]["simultaneous_playable_wall_ms"], 7095000)
        self.assertEqual(gate["status"], "PASS")

    def test_drain_past_cutoff_invalidates_accounting(self):
        _, offers, ledger = generate.replay_data("unit-120", 120, "pass")
        camera = "CAM-01"
        rows = [row for row in ledger if row["camera_alias"] == camera]
        rows[-1]["parent_return_mono_ns"] = offers["stop_mono_ns"] + 2 * score.NS
        result = score.intake(offers["cameras"][camera], rows, offers["start_mono_ns"], offers["stop_mono_ns"])
        self.assertEqual(result[0]["status"], "FAIL")
        self.assertEqual(result[0]["values"]["window_or_state_conflicts"], 1)

    def test_exact_percentile_ranks(self):
        self.assertEqual(score.rank(range(1, 21)), 19)
        self.assertEqual(score.rank([10, 900, 500]), 900)
        self.assertEqual(score.bp(9, 10), Fraction(9000))

    def test_recording_corruption_and_file_rotation(self):
        payload, _ = generate.installed_data("unit", "Ubuntu", "D", 86400, "pass")
        raw = payload["cameras"]["CAM-01"]["recording"]
        raw["files"][0].update(decoded=False, playable_ms=[])
        result = score.recording(raw, "CAM-01", 86400, {"CAM-01": []}, "D")
        self.assertEqual(result["values"]["corrupt_files"], 1)
        self.assertEqual(result["status"], "FAIL")

    def test_held_out_samples_and_missed_opportunities(self):
        evidence = generate.truth()
        evidence["night"]["missed_opportunity_boxes"] = 20
        self.assertEqual(score.detection(*score.quality(evidence, "detection"))["status"], "FAIL")
        evidence["day"]["negative_s"] -= 1
        self.assertEqual(score.alerts(*score.quality(evidence, "false_alerts"))["status"], "HOLD")
        evidence["day"]["id_switches"] = 2
        self.assertEqual(score.tracking(*score.quality(evidence, "tracking"))["status"], "FAIL")

    def test_headroom_strict_temperature_and_missing_tick(self):
        payload, _ = generate.installed_data("unit", "Windows", "C", 7200, "pass")
        payload["host"]["samples"][0][4] = 85000
        self.assertEqual(score.headroom(payload, 7200)["status"], "FAIL")
        payload["host"]["samples"].pop()
        self.assertEqual(score.calculate(score.headroom, payload, 7200)["status"], "HOLD")

    def test_fault_deadline_and_unaffected_frame_loss(self):
        payload, rows = generate.installed_data("unit", "Ubuntu", "C", 7200, "pass")
        row = dict(rows[0], loss_indicated_utc=generate.utc(1815))
        gate = score.link_drill(row, 1800000, 1860000, payload["cameras"], 7200000)
        self.assertEqual(gate["status"], "FAIL")
        payload["cameras"]["CAM-03"]["fault_frame_counters"]["1800000"]["archive_frames"] = 0
        gate = score.link_drill(rows[0], 1800000, 1860000, payload["cameras"], 7200000)
        self.assertEqual(gate["values"]["unaffected"]["CAM-03"]["status"], "FAIL")

    def test_private_row_text_never_appears_in_receipt(self):
        directory = self.root / "privacy"
        directory.mkdir()
        scope = directory / "ubuntu-load"
        scope.mkdir()
        target = self.root / "pass" / "ubuntu-load"
        sentinel = "PRIVATE_SENTINEL_PORT_127.0.0.1"
        for item in target.iterdir():
            data = item.read_bytes().replace(b"unused-generated-reference", sentinel.encode("ascii"))
            (scope / item.name).write_bytes(data)
        report = json.dumps(score.score(directory, self.checker))
        self.assertNotIn(sentinel, report)
        self.assertNotIn(str(directory), report)
        self.assertIn("sha256", report)

    def test_repository_checker_and_worksheet_byte_binding(self):
        for module in (fileops, pilot_evidence):
            digest = hashlib.sha256(Path(module.__file__).read_bytes()).hexdigest()
            self.assertEqual(self.passing["checker_sha256"][module.__name__.split(".")[-1]], digest)
        path = self.root / "pass" / "ubuntu-load"
        with self.assertRaisesRegex(score.EvidenceError, "WORKSHEET_BYTES_CHANGED"):
            score.worksheet_rows(path, "Faults.csv", "0" * 64, self.checker.open_regular)

    def test_cli_refuses_overwrite(self):
        prior = self.root / "receipt.json"
        prior.write_text("sentinel", encoding="utf-8")
        process = subprocess.run([sys.executable, "-m", "edge.pilot_score",
                                  "--input", str(self.root / "pass"), "--output", str(prior)],
                                 check=False, capture_output=True)
        self.assertEqual(process.returncode, 2)
        self.assertEqual(prior.read_text(encoding="utf-8"), "sentinel")


if __name__ == "__main__":
    unittest.main()
