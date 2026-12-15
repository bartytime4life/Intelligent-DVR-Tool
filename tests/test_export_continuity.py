import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

from edge.export_continuity import main, reconcile
from edge.field_acceptance import main as verify


def utc(seconds):
    return None if seconds is None else f'2026-12-01T00:00:{seconds:02d}Z'


class ContinuityTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.path = self.root / 'private-window.json'
        self.output = self.root / 'result.json'
        self.data = dict(schema='intelligent-dvr.export-window.v1', input_kind='generated',
                         start=utc(1), end=utc(11), segments=[])
        self.add(1, 6)
        self.add(6, 11)

    def add(self, start, end):
        number = len(self.data['segments'])
        source, backup = self.root / 'source', self.root / 'copy'
        source.write_bytes(f'generated {number}'.encode())
        backup.write_bytes(source.read_bytes())
        receipt = self.root / f'private-{number}.json'
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(verify(['--source', str(source), '--backup', str(backup),
                                     '--approved-completed-recording', '--input-kind', 'generated',
                                     '--revision', 'a'*40, '--output', str(receipt)]), 0)
        self.data['segments'].append(dict(start=utc(start), end=utc(end), receipt=receipt.name,
                                          source_sha256=json.loads(receipt.read_text())['source_sha256']))

    def check(self):
        self.path.write_text(json.dumps(self.data))
        return reconcile(self.path)

    def run_cli(self):
        log = io.StringIO()
        with contextlib.redirect_stderr(log), contextlib.redirect_stdout(log):
            code = main(['--manifest', str(self.path), '--output', str(self.output)])
        self.assertNotIn('private-', log.getvalue())
        return code

    def test_adjacent_unordered_clipped(self):
        self.data['segments'][0]['start'] = utc(0)
        self.data['segments'][1]['end'] = utc(12)
        self.data['segments'].reverse()
        result = self.check()
        self.assertEqual(result['declared_timeline'], 'ALIGNED')
        self.assertEqual(result['field_acceptance'], 'NOT_ESTABLISHED')
        self.assertEqual(self.run_cli(), 0)
        raw = self.output.read_text()
        self.assertNotIn('private-', raw)
        self.assertNotIn('2026-', raw)
        self.assertEqual(self.run_cli(), 2)
        self.assertEqual(self.output.read_text(), raw)

    def test_both_edges_and_one_microsecond_gap(self):
        self.data['segments'][0]['start'] = utc(2)
        self.data['segments'][1].update(start='2026-12-01T00:00:06.000001Z', end=utc(10))
        self.assertEqual(self.check()['uncovered_us'], [[0,1000000],[5000000,5000001],[9000000,10000000]])
        self.assertEqual(self.run_cli(), 1)

    def test_nested_overlap_union(self):
        self.add(2, 9)
        self.add(3, 4)
        self.assertEqual(self.check()['overlap_us'], [[1000000,8000000]])

    def test_unknown_and_disjoint(self):
        self.data['segments'][0]['start'] = None
        self.add(12, 13)
        report = self.check()
        self.assertEqual(report['unknown_time_rows'], [1])
        self.assertEqual(report['outside_window_rows'], [3])
        self.assertEqual(report['uncovered_us'], [[0,5000000]])
        self.assertEqual(report['declared_timeline'], 'REVIEW')

    def test_reused_receipt_cannot_fill_window_cleanly(self):
        first, second = self.data['segments']
        second.update(receipt=first['receipt'], source_sha256=first['source_sha256'])
        self.assertEqual(self.check()['repeated_source_rows'], [2])
        self.assertEqual(self.run_cli(), 1)

    def test_bad_receipts(self):
        path = self.root / 'private-1.json'
        original = json.loads(path.read_text())
        for change in [dict(check='FAIL'), dict(backup_sha256='0'*64), dict(input_kind='oem'),
                       dict(bytes=True), dict(bytes=64*1024**3+1), dict(utc='tomorrow'),
                       dict(review_binding='MATCHED', review_sha256='bad'), dict(reported_coverage='completed'),
                       dict(previous_binding='MATCHED', previous_receipt_sha256='bad'),
                       dict(independent_file=False), dict(verifier_sha256='1'*64),
                       dict(operator_supplied_revision='b'*40), dict(operator_asserted_completed_and_approved=False)]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                path.write_text(json.dumps({**original, **change}))
                self.check()
        self.assertEqual(self.run_cli(), 2)
        self.assertFalse(self.output.exists())

    def test_segment_constraints(self):
        first = self.data['segments'][0]
        for change in [dict(receipt='../private-0.json'), dict(receipt='C:/private-0.json'),
                       dict(start=utc(6)), dict(start=utc(8)), dict(end='2026-12-01T00:00:05'),
                       dict(start=None, end='bad'), dict(source_sha256='2'*64)]:
            self.data['segments'][0] = {**first, **change}
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.check()

    def test_empty_and_oversized(self):
        for rows in [[self.data['segments'][0]]*257, []]:
            self.data['segments'] = rows
            with self.assertRaises(ValueError):
                self.check()

    def test_malformed_and_duplicate_keys(self):
        for raw in ['{"start":1,"start":2}', '[', 'null', ' '*262145]:
            self.path.write_text(raw)
            self.assertEqual(self.run_cli(), 2)
            self.assertFalse(self.output.exists())
