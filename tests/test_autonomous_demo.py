"""Verify the work-plan executor with real local imports and scoring."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('autonomous_demo', ROOT/'scripts/autonomous-demo.py')
demo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(demo)


class AutonomousDemoTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.plan = json.loads((ROOT/'docs/demo-work-plan.json').read_text())
        self.plan['scenarios'] = ['temporary-occlusion']
        self.path = self.root/'plan.json'
        self.output = self.root/'output'

    def run_plan(self):
        self.path.write_text(json.dumps(self.plan))
        with contextlib.redirect_stdout(io.StringIO()):
            return demo.execute(self.path, self.output)

    def test_plan_executes_and_conflicting_packet_stops_before_scoring(self):
        self.plan['goal'] = '</script><script>alert(1)</script>'
        result = self.run_plan()
        self.assertEqual(result['status'], 'COMPLETED')
        self.assertEqual(len(result['steps']), 6)
        case = result['cases'][0]
        self.assertEqual(case['frames'], 10)
        self.assertAlmostEqual(case['metrics']['MOTA'], .7)
        self.assertEqual(result['blocked_control']['status'], 'BLOCKED')
        blocked = json.loads((self.output/'blocked-run.json').read_text())
        self.assertIsNone(blocked['evaluation'])
        self.assertEqual(result['plan_sha256'], demo.digest(self.path))
        self.assertEqual(result['saved_plan_sha256'], demo.digest(self.output/'work-plan.json'))
        for artifact in result['artifacts']:
            self.assertEqual(artifact['sha256'], demo.digest(self.output/artifact['path']))
        html = (self.output/'Autonomous-DVR-Demo.html').read_text()
        self.assertNotIn('/*RUN_DATA*/', html)
        self.assertNotIn(self.plan['goal'], html)
        self.assertIn('\\u003c/script\\u003e', html)

    def test_unknown_commands_and_scenarios_are_rejected_before_output(self):
        for field, value in [('command', 'arbitrary command'), ('scenarios', ['unknown'])]:
            with self.subTest(field=field):
                original = self.plan.copy()
                self.plan[field] = value
                with self.assertRaises(ValueError):
                    self.run_plan()
                self.assertFalse(self.output.exists())
                self.plan = original

    def test_existing_output_is_preserved(self):
        self.output.mkdir()
        sentinel = self.output/'keep.txt'
        sentinel.write_text('existing work')
        with self.assertRaises(FileExistsError):
            self.run_plan()
        self.assertEqual(sentinel.read_text(), 'existing work')
        self.assertEqual(list(self.output.iterdir()), [sentinel])

    def test_failed_import_stops_following_steps_and_keeps_failure_receipt(self):
        failure = subprocess.CompletedProcess([], 2, '', 'fixture command failure')
        with patch.object(demo.subprocess, 'run', return_value=failure) as command:
            result = self.run_plan()
        self.assertEqual(command.call_count, 1)
        self.assertEqual(result['status'], 'FAILED')
        self.assertEqual(result['steps'][-1]['exit_code'], 2)
        self.assertEqual(result['steps'][-1]['status'], 'FAILED')
        self.assertEqual(result['cases'], [])
        self.assertFalse((self.output/'temporary-occlusion/evaluated.json').exists())
        self.assertEqual(json.loads((self.output/'execution.json').read_text())['status'], 'FAILED')
        self.assertTrue((self.output/'Autonomous-DVR-Demo.html').exists())

    def test_guided_cancel_and_eof_do_not_start_work(self):
        for answer in ['q', EOFError()]:
            with self.subTest(answer=answer), patch('builtins.input', side_effect=[answer]), patch.object(demo, 'execute') as execute, contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(demo.main(['--guided']), 0)
                execute.assert_not_called()

    def test_guided_start_uses_fresh_folder_and_browser_fallback(self):
        capture = io.StringIO()
        with patch('builtins.input', side_effect=['invalid', '']), patch.object(demo, 'execute', return_value={'status': 'COMPLETED'}) as execute, patch.object(demo.webbrowser, 'open', return_value=False) as browser, contextlib.redirect_stdout(capture):
            self.assertEqual(demo.main(['--guided', '--open']), 0)
            first = execute.call_args.args[1]
            self.assertEqual(demo.main([]), 0)
            second = execute.call_args.args[1]
        self.assertNotEqual(first, second)
        self.assertEqual(first.parent, ROOT/'qa-local')
        browser.assert_called_once_with((first/'Autonomous-DVR-Demo.html').as_uri())
        self.assertIn('could not open automatically', capture.getvalue())

    def test_missing_dependency_has_actionable_message_and_no_browser_launch(self):
        capture = io.StringIO()
        with patch.object(demo, 'execute', side_effect=ModuleNotFoundError('missing', name='numpy')), patch.object(demo.webbrowser, 'open') as browser, contextlib.redirect_stderr(capture):
            self.assertEqual(demo.main(['--open']), 2)
        self.assertIn('numpy', capture.getvalue())
        self.assertIn('docs/tracking-evaluation.md', capture.getvalue())
        browser.assert_not_called()


if __name__ == '__main__':
    unittest.main()
