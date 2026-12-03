"""Generated CSV fixtures test consistency only; no physical trial receipts."""
from contextlib import redirect_stderr, redirect_stdout
import csv
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from edge.pilot_evidence import HEADERS, Packet, main


class PilotEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.rows = {name: [] for name in HEADERS}
        for i in range(1, 6):
            alias = f'CAM-{i:02}'
            self.rows['Cameras.csv'].append(dict(
                camera_alias=alias, source_type='generated', owner_approval='fixture only',
                make_model='fixture', firmware='N/A', codec='h264', width='1920', height='1080',
                fps='25', bitrate_mbps='4', profile='fixture', oem_channel_alias=alias,
                recording_mode='fixture', clock_reference='fixture', evidence_path='not-opened'))
            self.rows['Measurements.csv'].append(dict(
                run_id='private-run', stage='A', os='generated', camera_alias=alias,
                window='fixture-window', gate='verified_copy', metric='matched', unit='files',
                numerator='1', denominator='1', measured='1', threshold='one',
                disposition='PASS', evidence_path='not-opened'))
        self.flush()

    def flush(self):
        for name, rows in self.rows.items():
            with (self.root / name).open('w', encoding='utf-8', newline='') as stream:
                writer = csv.DictWriter(stream, HEADERS[name])
                writer.writeheader()
                writer.writerows(rows)

    def check(self):
        return Packet(self.root).check()

    def codes(self):
        return {issue['code'] for issue in self.check()['issues']}

    def offer(self, **changes):
        row = dict(run_id='private-run', camera_alias='CAM-01', sequence='1', generation='0',
                   state_at_window_close='completed', final_accounting_category='committed_in_window',
                   captured_mono_ns='10', submitted_mono_ns='20', worker_end_mono_ns='30',
                   parent_return_mono_ns='40', journal_instance='private-journal', journal_id='1',
                   consumer_durable_mono_ns='50', ack_mono_ns='60', evidence_path='not-opened')
        row.update(changes)
        self.rows['Opportunity-ledger.csv'].append(row)
        self.flush()

    def fault(self, **changes):
        row = dict(run_id='private-run', drill='fixture', camera_alias='CAM-01',
                   approved_operation='fixture only', last_good_utc='2026-12-03T00:00:00Z',
                   fault_utc='2026-12-03T00:00:01Z', loss_indicated_utc='2026-12-03T00:00:02Z',
                   restore_utc='2026-12-03T00:00:31Z', explicit_reconnect_utc='2026-12-03T00:00:32Z',
                   first_playable_utc='2026-12-03T00:00:33Z',
                   verified_copy_utc='2026-12-03T00:00:05Z',
                   successful_analysis_utc='2026-12-03T00:00:34Z',
                   expected_disposition='PASS', actual_disposition='FAIL', evidence_path='not-opened')
        row.update(changes)
        self.rows['Faults.csv'].append(row)
        self.flush()

    def test_consistent_hashes_and_permanent_hold(self):
        self.offer()
        self.fault()
        report = self.check()
        self.assertEqual(report['check'], 'CONSISTENT')
        self.assertEqual(report['field_acceptance'], 'HOLD')
        self.assertEqual(report['approval'], 'NOT_VERIFIED')
        self.assertEqual(report['independent_offer_reconciliation'], 'NOT_VERIFIED')
        for name in HEADERS:
            self.assertEqual(report['files'][name]['sha256'],
                             hashlib.sha256((self.root / name).read_bytes()).hexdigest())
        self.assertEqual(report['opportunity_categories']['CAM-01']['committed_in_window'], 1)

    def test_published_blank_templates_are_incomplete_and_headers_compatible(self):
        templates = Path(__file__).resolve().parents[1] / 'docs/verification/five-camera-pilot'
        for name in HEADERS:
            (self.root / name).write_bytes((templates / name).read_bytes())
        report = self.check()
        self.assertEqual(report['check'], 'INCOMPLETE')
        self.assertEqual(report['field_acceptance'], 'HOLD')
        self.assertFalse(any(issue['code'] == 'HEADER_MISMATCH' for issue in report['issues']))
        self.assertGreater(report['suppressed_issues'], 0)

    def test_missing_file_and_camera_measurements(self):
        (self.root / 'Cameras.csv').unlink()
        self.assertIn('MISSING_FILE', self.codes())
        self.rows['Measurements.csv'].pop()
        self.flush()
        self.assertIn('MISSING_CAMERA_MEASUREMENTS', self.codes())

    def test_duplicate_camera_and_unknown_alias(self):
        self.rows['Cameras.csv'].append(self.rows['Cameras.csv'][0].copy())
        self.rows['Measurements.csv'][0]['camera_alias'] = 'PRIVATE-CAMERA'
        self.flush()
        self.assertTrue({'DUPLICATE_CAMERA', 'UNKNOWN_CAMERA'} <= self.codes())

    def test_duplicate_measurements(self):
        self.rows['Measurements.csv'].append(self.rows['Measurements.csv'][0].copy())
        self.flush()
        self.assertIn('DUPLICATE_MEASUREMENT', self.codes())

    def test_numeric_failures(self):
        for value in ('NaN', 'Infinity', '-Infinity', '-1', 'garbage'):
            with self.subTest(value=value):
                self.rows['Cameras.csv'][0]['fps'] = value
                self.flush()
                self.assertIn('INVALID_NUMBER', self.codes())
        for value in ('0', '-1', '1.5', str(2**63)):
            with self.subTest(width=value):
                self.rows['Cameras.csv'][0]['fps'] = '25'
                self.rows['Cameras.csv'][0]['width'] = value
                self.flush()
                self.assertIn('INVALID_NUMBER', self.codes())

    def test_finite_signed_measurement_and_measured_failure_are_retained(self):
        self.rows['Measurements.csv'][0].update(disposition='FAIL', measured='-0.5')
        self.flush()
        report = self.check()
        self.assertEqual(report['check'], 'CONSISTENT')
        self.assertEqual(report['measurement_dispositions']['FAIL'], 1)
        self.assertEqual(report['field_acceptance'], 'HOLD')

    def test_missing_measurement_and_zero_denominator(self):
        row = self.rows['Measurements.csv'][0]
        row['measured'] = ''
        self.flush()
        self.assertEqual(self.check()['check'], 'INCOMPLETE')
        row.update(measured='NaN', denominator='0')
        self.flush()
        self.assertIn('INVALID_NUMBER', self.codes())
        row.update(measured='1', denominator='')
        self.flush()
        self.assertIn('INCOMPLETE_RATIO', self.codes())

    def test_hold_and_na_need_explanation(self):
        row = self.rows['Measurements.csv'][0]
        for disposition in ('HOLD', 'N/A'):
            row.update(disposition=disposition, measured='', threshold='', evidence_path='', notes='')
            self.flush()
            self.assertEqual(self.check()['check'], 'INCOMPLETE')
            row['notes'] = 'fixture explanation'
            self.flush()
            self.assertEqual(self.check()['check'], 'CONSISTENT')

    def test_duplicate_offer_and_journal(self):
        self.offer()
        self.offer()
        self.assertTrue({'DUPLICATE_OFFER', 'DUPLICATE_JOURNAL'} <= self.codes())

    def test_journal_id_reuse_requires_different_instance(self):
        self.offer()
        self.offer(sequence='2', journal_instance='another-instance')
        self.assertEqual(self.check()['check'], 'CONSISTENT')
        self.rows['Opportunity-ledger.csv'][1]['journal_instance'] = 'private-journal'
        self.flush()
        self.assertIn('DUPLICATE_JOURNAL', self.codes())

    def test_success_boundaries_and_ack_order(self):
        self.offer(parent_return_mono_ns='29', ack_mono_ns='49')
        self.assertIn('TIME_ORDER', self.codes())
        self.rows['Opportunity-ledger.csv'][0].update(worker_end_mono_ns='', consumer_durable_mono_ns='')
        self.flush()
        self.assertIn('MISSING_BOUNDARY', self.codes())
        self.assertIn('MISSING_VALUE', self.codes())

    def test_failure_and_pending_remain_accounted_without_success(self):
        self.offer(final_accounting_category='failed', reason='fixture error', worker_end_mono_ns='')
        self.offer(sequence='2', final_accounting_category='pending', state_at_window_close='pending',
                   reason='fixture window closed', submitted_mono_ns='', worker_end_mono_ns='',
                   parent_return_mono_ns='', journal_instance='', journal_id='',
                   consumer_durable_mono_ns='', ack_mono_ns='')
        report = self.check()
        self.assertEqual(report['check'], 'CONSISTENT')
        self.assertEqual(report['opportunity_categories']['CAM-01']['failed'], 1)
        self.assertEqual(report['opportunity_categories']['CAM-01']['pending'], 1)

    def test_unknown_category_invalid_ids_and_missing_journal_instance(self):
        self.offer(final_accounting_category='success', generation='-1', journal_id='0')
        self.assertTrue({'INVALID_CATEGORY', 'INVALID_NUMBER'} <= self.codes())
        self.rows['Opportunity-ledger.csv'][0].update(
            final_accounting_category='committed_in_window', generation='0', journal_id='1', journal_instance='')
        self.flush()
        self.assertIn('INCOMPLETE_JOURNAL', self.codes())

    def test_fault_timezones_and_order_but_no_false_copy_order(self):
        self.fault()  # Existing completed files may copy before live playback resumes.
        self.assertEqual(self.check()['check'], 'CONSISTENT')
        self.rows['Faults.csv'][0]['restore_utc'] = '2026-12-02T23:59:59Z'
        self.flush()
        self.assertIn('TIME_ORDER', self.codes())
        self.rows['Faults.csv'][0]['fault_utc'] = '2026-12-03T00:00:01'
        self.flush()
        self.assertIn('INVALID_TIMESTAMP', self.codes())

    def test_bom_and_quoted_multiline_cells(self):
        self.rows['Measurements.csv'][0]['notes'] = 'private, quoted\nmultiline "note"'
        self.flush()
        path = self.root / 'Measurements.csv'
        path.write_bytes(b'\xef\xbb\xbf' + path.read_bytes())
        self.assertEqual(self.check()['check'], 'CONSISTENT')

    def test_bad_header_row_shape_encoding_and_nul(self):
        path = self.root / 'Faults.csv'
        for payload, code in ((b'wrong\n', 'HEADER_MISMATCH'),
                              ((','.join(HEADERS['Faults.csv']) + '\nextra,column\n').encode(), 'COLUMN_COUNT'),
                              (b'\xff', 'INVALID_CSV')):
            with self.subTest(code=code):
                path.write_bytes(payload)
                self.assertIn(code, self.codes())
        self.rows['Measurements.csv'][0]['notes'] = '\0'
        self.flush()
        self.assertIn('INVALID_CELL', self.codes())

    def test_malformed_quote(self):
        with (self.root / 'Faults.csv').open('a') as stream:
            stream.write('"unterminated')
        self.assertIn('INVALID_CSV', self.codes())

    def test_file_row_cell_limits_and_issue_cap(self):
        with patch('edge.pilot_evidence.MAX_BYTES', 10):
            self.assertIn('BYTE_LIMIT', self.codes())
        with patch('edge.pilot_evidence.MAX_ROWS', 1):
            self.assertIn('ROW_LIMIT', self.codes())
        self.rows['Measurements.csv'][0]['notes'] = 'x' * 4097
        self.flush()
        self.assertIn('INVALID_CELL', self.codes())
        with patch('edge.pilot_evidence.MAX_ISSUES', 1):
            report = self.check()
            self.assertEqual(len(report['issues']), 1)
            self.assertGreater(report['suppressed_issues'], 0)

    def test_changed_earlier_input_invalidates_hash(self):
        original = Packet.opportunity
        def changed(packet, name, line, row):
            original(packet, name, line, row)
            with (self.root / 'Cameras.csv').open('ab') as stream:
                stream.write(b'\n')
        self.offer()
        with patch.object(Packet, 'opportunity', changed):
            report = self.check()
        self.assertEqual(report['check'], 'INVALID')
        self.assertIsNone(report['files']['Cameras.csv']['sha256'])
        self.assertIn('INPUT_CHANGED', {issue['code'] for issue in report['issues']})

    def test_change_during_read(self):
        original = Packet.camera
        def changed(packet, name, line, row):
            original(packet, name, line, row)
            if line == 2:
                with (self.root / name).open('ab') as stream:
                    stream.write(b'\n')
        with patch.object(Packet, 'camera', changed):
            report = self.check()
        self.assertIsNone(report['files']['Cameras.csv']['sha256'])
        self.assertIn('INPUT_CHANGED', {issue['code'] for issue in report['issues']})

    def test_path_replaced_while_opening_is_rejected(self):
        from edge.fileops import open_regular
        def replaced(path):
            if path.name == 'Cameras.csv':
                replacement = self.root / 'replacement.csv'
                replacement.write_bytes(path.read_bytes() + b'\n')
                replacement.replace(path)
            return open_regular(path)
        with patch('edge.pilot_evidence.open_regular', side_effect=replaced):
            report = self.check()
        self.assertEqual(report['check'], 'INVALID')
        self.assertIsNone(report['files']['Cameras.csv']['sha256'])
        self.assertIn('INPUT_CHANGED', {issue['code'] for issue in report['issues']})

    def test_only_four_csvs_opened_no_private_values_in_report(self):
        secret = 'rtsp://private-user:private-password@private-host/secret'
        self.rows['Measurements.csv'][0].update(run_id=secret, notes=secret, evidence_path=secret)
        self.offer(journal_instance=secret)
        self.flush()
        with patch('edge.pilot_evidence.open_regular', wraps=__import__('edge.fileops', fromlist=['open_regular']).open_regular) as opened:
            report = self.check()
        self.assertEqual({call.args[0].name for call in opened.call_args_list}, set(HEADERS))
        raw = json.dumps(report)
        self.assertNotIn(secret, raw)
        self.assertNotIn(str(self.root), raw)

    def test_cli_stdout_exit_status_and_exclusive_output(self):
        args = ['--directory', str(self.root), '--input-kind', 'generated', '--revision', 'a' * 40]
        output = io.StringIO()
        with redirect_stdout(output):
            self.assertEqual(main(args), 0)
        self.assertEqual(json.loads(output.getvalue())['field_acceptance'], 'HOLD')
        report = self.root / 'report.json'
        self.assertEqual(main(args + ['--output', str(report)]), 0)
        before = report.read_bytes()
        with redirect_stderr(io.StringIO()):
            self.assertEqual(main(args + ['--output', str(report)]), 2)
        self.assertEqual(report.read_bytes(), before)
        (self.root / 'Cameras.csv').unlink()
        with redirect_stdout(io.StringIO()):
            self.assertEqual(main(args), 1)

    def test_cli_requires_exact_revision(self):
        with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as error:
            main(['--directory', str(self.root), '--input-kind', 'generated', '--revision', 'main'])
        self.assertEqual(error.exception.code, 2)


if __name__ == '__main__':
    unittest.main()
