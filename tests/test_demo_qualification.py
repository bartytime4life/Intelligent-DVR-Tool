"""Check that qualification preserves failures and refuses to replace evidence."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts.qualify_demo import qualify


class QualificationTests(unittest.TestCase):
    def test_existing_evidence_is_never_replaced(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'qualification.json'
            path.write_text('original', encoding='utf-8')
            with patch('scripts.qualify_demo.run_demo') as run:
                with self.assertRaises(FileExistsError):
                    qualify(tmp)
                run.assert_not_called()
            self.assertEqual(path.read_text(), 'original')

    def test_missing_dependency_saves_failure_without_starting_work(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp)/'check'
            with patch('scripts.qualify_demo.check_setup', return_value=(False, 'NumPy unavailable')), patch('scripts.qualify_demo.run_demo') as run:
                with self.assertRaisesRegex(ValueError, 'NumPy unavailable'):
                    qualify(output)
                run.assert_not_called()
            receipt = json.loads((output/'qualification.json').read_text())
            self.assertEqual(receipt['status'], 'FAILED')
            self.assertEqual(receipt['error'], 'NumPy unavailable')

    def test_incomplete_run_keeps_execution_log_and_folder_reference(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp)/'check'
            result = {'complete':False, 'folder':output/'partial', 'log':'Import failed'}
            with patch('scripts.qualify_demo.check_setup', return_value=(True, 'Ready')), patch('scripts.qualify_demo.run_demo', return_value=result):
                with self.assertRaisesRegex(ValueError, 'completed run'):
                    qualify(output)
            receipt = json.loads((output/'qualification.json').read_text())
            self.assertEqual(receipt['status'], 'FAILED')
            self.assertEqual(receipt['run_folder'], 'partial')
            self.assertEqual((output/'execution.log').read_text(), 'Import failed')


if __name__ == '__main__':
    unittest.main()
