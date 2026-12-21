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


if __name__ == '__main__':
    unittest.main()
