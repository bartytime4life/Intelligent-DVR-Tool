"""Exercise the desktop starter's backend without requiring a display server."""
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from scripts import demo_desktop as desktop


class DesktopDemoTests(unittest.TestCase):
    def test_setup_check_does_not_create_results(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with patch.object(desktop.subprocess, 'run') as run:
                ready, message = desktop.check_setup(root)
            self.assertFalse(ready)
            self.assertIn('full project checkout', message)
            self.assertEqual(list(root.iterdir()), [])
            run.assert_not_called()

    def test_dependency_check_uses_current_interpreter_and_explains_failure(self):
        failure = subprocess.CompletedProcess([], 1, '', 'NumPy cannot load')
        with patch.object(desktop.subprocess, 'run', return_value=failure) as run:
            ready, message = desktop.check_setup()
        self.assertFalse(ready)
        self.assertIn('docs/tracking-evaluation.md', message)
        self.assertEqual(run.call_args.args[0][0], desktop.sys.executable)
        self.assertEqual(run.call_args.kwargs['timeout'], 15)

    def test_run_produces_real_report_and_preserves_existing_results(self):
        with tempfile.TemporaryDirectory(prefix='DVR demo with spaces ') as tmp:
            parent = Path(tmp)
            sentinel = parent/'keep.txt'
            sentinel.write_text('existing results')
            result = desktop.run_demo(parent)
            self.assertTrue(result['complete'], result['log'])
            self.assertEqual(result['exit_code'], 0)
            self.assertTrue(result['report'].is_file())
            receipt = json.loads((result['folder']/'execution.json').read_text())
            self.assertEqual(len(receipt['cases']), 4)
            self.assertEqual(receipt['blocked_control']['status'], 'BLOCKED')
            self.assertEqual(sentinel.read_text(), 'existing results')
            before = {p.name: p.read_bytes() for p in result['folder'].iterdir() if p.is_file()}
            with patch.object(desktop.subprocess, 'run') as command:
                saved = desktop.load_saved_run(result['folder'])
                command.assert_not_called()
            self.assertEqual(saved['report'], result['report'])
            self.assertEqual(saved['status'], 'COMPLETED')
            self.assertIn('4 scored examples', saved['summary'])
            self.assertEqual(before, {p.name:p.read_bytes() for p in result['folder'].iterdir() if p.is_file()})

    def test_zero_exit_without_receipt_is_not_success(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(desktop.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, 'Done', '')) as run:
            result = desktop.run_demo(tmp)
            second = desktop.run_demo(tmp)
        self.assertFalse(result['complete'])
        self.assertIsNone(result['report'])
        self.assertNotEqual(result['folder'], second['folder'])
        self.assertNotIn('shell', run.call_args.kwargs)

    def test_failed_run_retains_available_report(self):
        def failure(args, **kwargs):
            folder = Path(args[-1])
            folder.mkdir(parents=True)
            (folder/'execution.json').write_text(json.dumps({'schema':'intelligent-dvr.autonomous-demo-run.v1','status':'FAILED'}))
            (folder/'Autonomous-DVR-Demo.html').write_text('<p>Failed</p>')
            return subprocess.CompletedProcess(args, 1, 'Import stopped', 'Fixture error')
        with tempfile.TemporaryDirectory() as tmp, patch.object(desktop.subprocess, 'run', side_effect=failure):
            result = desktop.run_demo(tmp)
            self.assertFalse(result['complete'])
            self.assertTrue(result['report'].is_file())
            self.assertIn('Fixture error', result['log'])

    def test_reopen_stopped_run_explains_partial_results(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder/'execution.json').write_text(json.dumps({'schema':'intelligent-dvr.autonomous-demo-run.v1',
                'data_kind':'synthetic','status':'FAILED','cases':[], 'steps':[{'status':'FAILED'}]}))
            (folder/'Autonomous-DVR-Demo.html').write_text('<p>Stopped</p>')
            saved = desktop.load_saved_run(folder)
            self.assertIn('partial results', saved['summary'])
            self.assertIn('0 of 1', saved['summary'])
            self.assertEqual(saved['status'], 'FAILED')

    def test_unfinished_unrelated_and_malformed_receipts_are_not_loaded(self):
        base = {'schema':'intelligent-dvr.autonomous-demo-run.v1','data_kind':'synthetic',
                'status':'COMPLETED','cases':[], 'steps':[]}
        variants = ['{broken', '[]', json.dumps({**base, 'status':'RUNNING'}),
                    json.dumps({**base, 'schema':'other'}), json.dumps({**base,'steps':None})]
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for raw in variants:
                with self.subTest(raw=raw):
                    (folder/'execution.json').write_text(raw)
                    with self.assertRaises(ValueError): desktop.load_saved_run(folder)

    def test_missing_or_oversized_saved_files_have_recovery_guidance(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            with self.assertRaisesRegex(ValueError, 'individual demo folder'):
                desktop.load_saved_run(folder)
            (folder/'execution.json').write_bytes(b' '*(4*1024*1024+1))
            with self.assertRaisesRegex(ValueError, 'too large'):
                desktop.load_saved_run(folder)
            (folder/'execution.json').write_text(json.dumps({'schema':'intelligent-dvr.autonomous-demo-run.v1',
                'data_kind':'synthetic','status':'COMPLETED','cases':[], 'steps':[]}))
            with self.assertRaisesRegex(ValueError, 'report is missing'):
                desktop.load_saved_run(folder)


if __name__ == '__main__':
    unittest.main()
