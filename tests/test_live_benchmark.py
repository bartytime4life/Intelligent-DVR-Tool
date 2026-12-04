import contextlib
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from edge import live_benchmark


class LiveBenchmarkQualification(unittest.TestCase):
    def run_cli(self, cuda, agreement, *, args=(), cpu=None):
        report = {
            'cpu': cpu or {'status': 'measured', 'runtime': {'backend_id': 'opencv-cpu'},
                           'inference': {'samples': 12}},
            'cuda': cuda,
            'decoded_agreement': agreement,
        }
        with TemporaryDirectory() as directory, patch.object(live_benchmark, 'measure', return_value=report):
            path = Path(directory) / 'new-receipt.json'
            with contextlib.redirect_stdout(io.StringIO()):
                code = live_benchmark.main(['--model', 'generated-placeholder', '--output', str(path), *args])
            return code, json.loads(path.read_text(encoding='utf-8'))

    def test_default_smoke_reports_cpu_success_with_cuda_unavailable(self):
        code, saved = self.run_cli({'status': 'unavailable'}, {'status': 'not_measured'})
        self.assertEqual(code, 0)
        self.assertNotIn('qualification', saved)

    def test_strict_accepts_both_measured_backends_and_agreement(self):
        cuda = {'status': 'measured', 'runtime': {'backend_id': 'onnxruntime-cuda'}, 'inference': {'samples': 12}}
        code, saved = self.run_cli(cuda, {'passed': True}, args=['--require-cuda'])
        self.assertEqual(code, 0)
        self.assertEqual(saved['qualification'], {'mode': 'require-cuda', 'passed': True, 'reasons': []})

    def test_strict_keeps_receipt_when_gpu_execution_or_agreement_is_missing(self):
        cuda = {'status': 'measured', 'runtime': {'backend_id': 'onnxruntime-cuda'}, 'inference': {'samples': 12}}
        cases = (
            ({'status': 'unavailable'}, {'status': 'not_measured'},
             ['CUDA_NOT_MEASURED', 'DECODED_AGREEMENT_NOT_ESTABLISHED']),
            ({**cuda, 'runtime': {'backend_id': 'opencv-cpu'}}, {'passed': True}, ['CUDA_NOT_MEASURED']),
            ({**cuda, 'inference': {'samples': 11}}, {'passed': True}, ['CUDA_NOT_MEASURED']),
            (cuda, {'passed': False}, ['DECODED_AGREEMENT_NOT_ESTABLISHED']),
        )
        for runtime, agreement, reasons in cases:
            with self.subTest(reasons=reasons):
                code, saved = self.run_cli(runtime, agreement, args=['--require-cuda'])
                self.assertEqual(code, 1)
                self.assertFalse(saved['qualification']['passed'])
                self.assertEqual(saved['qualification']['reasons'], reasons)
