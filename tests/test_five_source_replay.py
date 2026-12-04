"""Five-source replay accounting with generated inputs and a fake worker."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from scripts import five_source_replay as replay


class FiveSourceReplayTests(unittest.TestCase):
    def test_manifest_requires_five_distinct_local_bound_inputs(self):
        with tempfile.TemporaryDirectory() as parent:
            root = Path(parent)
            manifest = root / "manifest.json"
            rows = {}
            for camera in replay.CAMERAS:
                payload = camera.encode()
                name = f"{camera}.mp4"
                (root / name).write_bytes(payload)
                rows[camera] = {"file": name, "sha256": replay.sha(payload)}
            manifest.write_text(json.dumps(rows), encoding="utf-8")
            payloads, digests = replay.approved_clips(manifest)
            self.assertEqual(tuple(payloads), replay.CAMERAS)
            self.assertEqual(set(digests.values()), {replay.sha(camera.encode()) for camera in replay.CAMERAS})
            for invalid in (
                {k: v for k, v in rows.items() if k != "CAM-05"},
                {**rows, "CAM-05": rows["CAM-01"]},
                {**rows, "CAM-05": {**rows["CAM-05"], "file": "../CAM-05.mp4"}},
                {**rows, "CAM-05": {**rows["CAM-05"], "sha256": "0" * 64}},
            ):
                manifest.write_text(json.dumps(invalid), encoding="utf-8")
                with self.assertRaises(ValueError):
                    replay.approved_clips(manifest)

    def test_cuda_metadata_requires_all_four_native_startup_probes(self):
        cuda = {"backend_id": "onnxruntime-cuda", "fallback": "disabled",
                "startup_execution": {"node_execution_counts": {"CUDAExecutionProvider": 203}}}
        replay.require_cuda_metadata([{"generation": 1, "processors": [cuda] * 4}])
        for processors in ([cuda] * 3, [cuda] * 3 + [{"backend_id": "opencv-cpu"}],
                           [cuda] * 3 + [{**cuda, "startup_execution": {"node_execution_counts": {}}}]):
            with self.assertRaises(ValueError):
                replay.require_cuda_metadata([{"generation": 1, "processors": processors}])

    @unittest.skipUnless(sys.platform == "linux", "Durable workers and journal require Linux")
    def test_generated_run_reconciles_five_sources_and_reaps_workers(self):
        with tempfile.TemporaryDirectory() as parent:
            output = Path(parent) / "new"
            run = subprocess.run([sys.executable, "-m", "scripts.five_source_replay", "--generated",
                                  "--output", str(output)], capture_output=True, text=True, timeout=45)
            self.assertEqual(run.returncode, 0, run.stderr)
            report = json.loads((output / "summary.json").read_text())
            intake = json.loads((output / "intake.json").read_text())
            outcomes = json.loads((output / "outcomes.json").read_text())
            self.assertEqual(report["input_kind"], "generated")
            self.assertEqual(report["physical_acceptance"], "HOLD")
            self.assertEqual(report["errors"], [])
            self.assertEqual(tuple(report["accounts"]), replay.CAMERAS)
            self.assertEqual(len(intake), 20)
            self.assertEqual(len(outcomes), report["acknowledged"])
            self.assertEqual(len({row["journal_id"] for row in outcomes}), len(outcomes))
            for camera in replay.CAMERAS:
                account = report["accounts"][camera]
                self.assertEqual(account["offered"], 4)
                self.assertGreater(account["committed_in_window"], 0)
                self.assertEqual(sum(value for key, value in account.items()
                                     if key not in {"offered", "p95_parent_return_ms"}), 4)
