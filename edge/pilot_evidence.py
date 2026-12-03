"""Offline consistency checks for the five-camera pilot's four CSV worksheets.

This does not open evidence paths, verify approvals or decide field acceptance.
"""
import argparse
from collections import Counter
import csv
from datetime import datetime
from decimal import Decimal, InvalidOperation
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import sys

from .fileops import open_regular

HEADERS = {
    'Cameras.csv': 'camera_alias,source_type,owner_approval,make_model,firmware,codec,width,height,fps,bitrate_mbps,profile,oem_channel_alias,recording_mode,clock_reference,evidence_path'.split(','),
    'Measurements.csv': 'run_id,stage,os,camera_alias,window,gate,metric,unit,numerator,denominator,measured,threshold,disposition,evidence_path,notes'.split(','),
    'Faults.csv': 'run_id,drill,camera_alias,approved_operation,last_good_utc,fault_utc,loss_indicated_utc,restore_utc,explicit_reconnect_utc,first_playable_utc,verified_copy_utc,successful_analysis_utc,unaffected_gates,expected_disposition,actual_disposition,evidence_path'.split(','),
    'Opportunity-ledger.csv': 'run_id,camera_alias,sequence,generation,state_at_window_close,final_accounting_category,captured_mono_ns,submitted_mono_ns,worker_end_mono_ns,parent_return_mono_ns,journal_instance,journal_id,consumer_durable_mono_ns,ack_mono_ns,reason,evidence_path'.split(','),
}
CAMERAS = tuple(f'CAM-{i:02}' for i in range(1, 6))
DISPOSITIONS = ('PASS', 'FAIL', 'HOLD', 'N/A')
CATEGORIES = ('committed_in_window', 'drain_completed', 'replaced', 'stale',
              'budget_dropped', 'failed', 'pending', 'in_flight')
SUCCESS = CATEGORIES[:2]
TIMES = ('captured_mono_ns', 'submitted_mono_ns', 'worker_end_mono_ns',
         'parent_return_mono_ns', 'consumer_durable_mono_ns', 'ack_mono_ns')
MAX_BYTES = 256 * 1024 * 1024
MAX_ROWS = 1_000_000
MAX_CELL = 4096
MAX_ISSUES = 50


class InputError(Exception):
    pass


def signature(info):
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)


class DigestReader(io.RawIOBase):
    """Hash only the bounded byte stream being parsed; the caller owns source."""
    def __init__(self, source):
        super().__init__()
        self.source = source
        self.digest = hashlib.sha256()
        self.count = 0

    def readable(self):
        return True

    def readinto(self, buffer):
        count = self.source.readinto(buffer)
        if count:
            self.count += count
            if self.count > MAX_BYTES:
                raise InputError('BYTE_LIMIT')
            self.digest.update(memoryview(buffer)[:count])
        return count


class Packet:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.issues = []
        self.issue_count = 0
        self.invalid = False
        self.files = {}
        self.snapshots = {}
        self.cameras = set()
        self.measured_cameras = set()
        self.measurements = set()
        self.offers = set()
        self.journals = set()
        self.dispositions = Counter()
        self.categories = {camera: Counter() for camera in CAMERAS}

    def issue(self, name, row, column, code, *, incomplete=False):
        self.issue_count += 1
        self.invalid |= not incomplete
        if len(self.issues) < MAX_ISSUES:
            self.issues.append(dict(file=name, row=row, column=column, code=code))

    def required(self, name, line, row, fields):
        for field in fields:
            if not row[field]:
                self.issue(name, line, field, 'MISSING_VALUE', incomplete=True)

    def number(self, name, line, row, field, *, integer=False, positive=False, signed=False):
        raw = row[field]
        if not raw:
            return None
        try:
            if integer:
                if not re.fullmatch(r'[0-9]{1,19}', raw):
                    raise ValueError()
                value = int(raw)
                if value > 2**63 - 1:
                    raise ValueError()
            else:
                value = Decimal(raw)
                if not value.is_finite():
                    raise ValueError()
            if (value < 0 and not signed) or (positive and value == 0):
                raise ValueError()
            return value
        except (ValueError, InvalidOperation):
            self.issue(name, line, field, 'INVALID_NUMBER')
            return None

    def alias(self, name, line, row, *, host=False):
        alias = row['camera_alias']
        if alias and alias not in CAMERAS and not (host and alias == 'HOST'):
            self.issue(name, line, 'camera_alias', 'UNKNOWN_CAMERA')

    def camera(self, name, line, row):
        self.required(name, line, row, HEADERS[name])
        self.alias(name, line, row)
        alias = row['camera_alias']
        if alias in self.cameras:
            self.issue(name, line, 'camera_alias', 'DUPLICATE_CAMERA')
        if alias in CAMERAS:
            self.cameras.add(alias)
        for field in ('width', 'height'):
            self.number(name, line, row, field, integer=True, positive=True)
        for field in ('fps', 'bitrate_mbps'):
            self.number(name, line, row, field, positive=True)

    def measurement(self, name, line, row):
        identity = ('run_id', 'stage', 'os', 'camera_alias', 'window', 'gate', 'metric')
        self.required(name, line, row, (*identity, 'unit', 'disposition'))
        self.alias(name, line, row, host=True)
        key = tuple(row[field] for field in identity)
        if all(key):
            if key in self.measurements:
                self.issue(name, line, 'metric', 'DUPLICATE_MEASUREMENT')
            self.measurements.add(key)
        if row['camera_alias'] in CAMERAS:
            self.measured_cameras.add(row['camera_alias'])
        disposition = row['disposition']
        if disposition in DISPOSITIONS:
            self.dispositions[disposition] += 1
        elif disposition:
            self.issue(name, line, 'disposition', 'INVALID_DISPOSITION')
        if disposition in ('PASS', 'FAIL'):
            self.required(name, line, row, ('measured', 'threshold', 'evidence_path'))
        if disposition in ('HOLD', 'N/A'):
            self.required(name, line, row, ('notes',))
        for field in ('numerator', 'denominator', 'measured'):
            self.number(name, line, row, field, positive=field == 'denominator', signed=field == 'measured')
        if bool(row['numerator']) != bool(row['denominator']):
            self.issue(name, line, 'denominator', 'INCOMPLETE_RATIO', incomplete=True)

    def fault(self, name, line, row):
        self.required(name, line, row, ('run_id', 'drill', 'camera_alias',
                      'approved_operation', 'last_good_utc', 'fault_utc',
                      'expected_disposition', 'actual_disposition', 'evidence_path'))
        self.alias(name, line, row, host=True)
        for field in ('expected_disposition', 'actual_disposition'):
            if row[field] and row[field] not in DISPOSITIONS:
                self.issue(name, line, field, 'INVALID_DISPOSITION')
        times = {}
        for field in HEADERS[name]:
            if field.endswith('_utc') and row[field]:
                try:
                    value = datetime.fromisoformat(row[field].replace('Z', '+00:00'))
                    if value.tzinfo is None or value.utcoffset() is None:
                        raise ValueError()
                    times[field] = value
                except ValueError:
                    self.issue(name, line, field, 'INVALID_TIMESTAMP')
        pairs = (('last_good_utc', 'fault_utc'), ('last_good_utc', 'loss_indicated_utc'),
                 ('fault_utc', 'restore_utc'), ('restore_utc', 'explicit_reconnect_utc'),
                 ('restore_utc', 'first_playable_utc'), ('restore_utc', 'successful_analysis_utc'))
        for before, after in pairs:
            if before in times and after in times and times[after] < times[before]:
                self.issue(name, line, after, 'TIME_ORDER')

    def opportunity(self, name, line, row):
        required = ('run_id', 'camera_alias', 'sequence', 'generation',
                    'state_at_window_close', 'final_accounting_category', TIMES[0])
        self.required(name, line, row, required)
        self.alias(name, line, row)
        sequence = self.number(name, line, row, 'sequence', integer=True)
        generation = self.number(name, line, row, 'generation', integer=True)
        if row['run_id'] and row['camera_alias'] in CAMERAS and sequence is not None and generation is not None:
            key = (row['run_id'], row['camera_alias'], sequence, generation)
            if key in self.offers:
                self.issue(name, line, 'sequence', 'DUPLICATE_OFFER')
            self.offers.add(key)
        category = row['final_accounting_category']
        if category and category not in CATEGORIES:
            self.issue(name, line, 'final_accounting_category', 'INVALID_CATEGORY')
        if category in CATEGORIES and row['camera_alias'] in CAMERAS:
            self.categories[row['camera_alias']][category] += 1
        if category in SUCCESS:
            self.required(name, line, row, (*TIMES[:4], 'journal_instance', 'journal_id', 'evidence_path'))
        elif category:
            self.required(name, line, row, ('reason',))
        if category == 'in_flight':
            self.required(name, line, row, ('submitted_mono_ns',))
        previous = None
        for field in TIMES:
            value = self.number(name, line, row, field, integer=True)
            if value is not None:
                if previous is not None and value < previous:
                    self.issue(name, line, field, 'TIME_ORDER')
                previous = value
        for field, dependency in (('worker_end_mono_ns', 'submitted_mono_ns'),
                                  ('consumer_durable_mono_ns', 'parent_return_mono_ns'),
                                  ('ack_mono_ns', 'consumer_durable_mono_ns')):
            if row[field] and not row[dependency]:
                self.issue(name, line, dependency, 'MISSING_BOUNDARY', incomplete=True)
        if bool(row['journal_instance']) != bool(row['journal_id']):
            self.issue(name, line, 'journal_id', 'INCOMPLETE_JOURNAL', incomplete=True)
        journal_id = self.number(name, line, row, 'journal_id', integer=True, positive=True)
        if row['journal_instance'] and journal_id is not None:
            journal = (row['journal_instance'], journal_id)
            if journal in self.journals:
                self.issue(name, line, 'journal_id', 'DUPLICATE_JOURNAL')
            self.journals.add(journal)

    def read(self, name, validate):
        path = self.directory / name
        result = self.files[name] = {'rows': 0, 'sha256': None}
        line = 0
        try:
            initial = path.stat(follow_symlinks=False)
            if not stat.S_ISREG(initial.st_mode):
                raise InputError('NOT_REGULAR_FILE')
            if initial.st_size > MAX_BYTES:
                raise InputError('BYTE_LIMIT')
            with open_regular(path) as source:
                opened = signature(os.fstat(source.fileno()))
                # Windows stat/fstat can expose different identity/ctime data.
                # Compare each API with itself; retain the strict POSIX bridge.
                if (signature(path.stat(follow_symlinks=False)) != signature(initial)
                        or (os.name != 'nt' and opened != signature(initial))):
                    raise InputError('INPUT_CHANGED')
                raw = DigestReader(source)
                with io.TextIOWrapper(io.BufferedReader(raw), encoding='utf-8-sig', newline='') as text:
                    reader = csv.reader(text, strict=True)
                    if next(reader, None) != HEADERS[name]:
                        raise InputError('HEADER_MISMATCH')
                    for cells in reader:
                        line = reader.line_num
                        result['rows'] += 1
                        if result['rows'] > MAX_ROWS:
                            raise InputError('ROW_LIMIT')
                        if len(cells) != len(HEADERS[name]):
                            self.issue(name, line, '', 'COLUMN_COUNT')
                            continue
                        if any(len(cell) > MAX_CELL or '\0' in cell for cell in cells):
                            self.issue(name, line, '', 'INVALID_CELL')
                            continue
                        validate(name, line, dict(zip(HEADERS[name], (cell.strip() for cell in cells))))
                if signature(os.fstat(source.fileno())) != opened:
                    raise InputError('INPUT_CHANGED')
                self.snapshots[name] = signature(initial)
                result['sha256'] = raw.digest.hexdigest()
        except FileNotFoundError:
            self.issue(name, line, '', 'MISSING_FILE', incomplete=True)
        except InputError as error:
            self.issue(name, line, '', str(error))
        except (UnicodeError, csv.Error):
            self.issue(name, line, '', 'INVALID_CSV')
        except (OSError, ValueError):
            self.issue(name, line, '', 'UNREADABLE_FILE')

    def check(self):
        for name, validate in zip(HEADERS, (self.camera, self.measurement, self.fault, self.opportunity)):
            self.read(name, validate)
        for alias in CAMERAS:
            if alias not in self.cameras:
                self.issue('Cameras.csv', 0, 'camera_alias', 'MISSING_CAMERA', incomplete=True)
            if alias not in self.measured_cameras:
                self.issue('Measurements.csv', 0, 'camera_alias', 'MISSING_CAMERA_MEASUREMENTS', incomplete=True)
        for name, before in self.snapshots.items():
            try:
                changed = signature((self.directory / name).stat(follow_symlinks=False)) != before
            except OSError:
                changed = True
            if changed:
                self.files[name]['sha256'] = None
                self.issue(name, 0, '', 'INPUT_CHANGED')
        return {
            'schema': 'intelligent-dvr.pilot-worksheets.v1',
            'check': 'INVALID' if self.invalid else ('INCOMPLETE' if self.issue_count else 'CONSISTENT'),
            'field_acceptance': 'HOLD',
            'approval': 'NOT_VERIFIED',
            'independent_offer_reconciliation': 'NOT_VERIFIED',
            'evidence_files': 'NOT_OPENED',
            'files': self.files,
            'measurement_dispositions': {value: self.dispositions[value] for value in DISPOSITIONS},
            'opportunity_categories': {camera: {value: counts[value] for value in CATEGORIES}
                                       for camera, counts in self.categories.items()},
            'issues': self.issues,
            'suppressed_issues': self.issue_count - len(self.issues),
        }


def revision(value):
    if not re.fullmatch(r'[0-9a-f]{40}', value):
        raise argparse.ArgumentTypeError('Use the exact 40-character lowercase source commit.')
    return value


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, required=True)
    parser.add_argument('--input-kind', choices=('generated', 'field'), required=True)
    parser.add_argument('--revision', type=revision, required=True)
    parser.add_argument('--output', type=Path, help='Create a new JSON report; never overwrite.')
    args = parser.parse_args(argv)
    report = Packet(args.directory).check()
    report.update(input_kind=args.input_kind, operator_supplied_revision=args.revision)
    raw = json.dumps(report, indent=2, sort_keys=True) + '\n'
    try:
        if args.output:
            with args.output.open('x', encoding='utf-8', newline='\n') as output:
                output.write(raw)
        else:
            sys.stdout.write(raw)
    except OSError:
        print('REPORT_NOT_WRITTEN: use a new writable output file.', file=sys.stderr)
        return 2
    return 0 if report['check'] == 'CONSISTENT' else 1


if __name__ == '__main__':
    raise SystemExit(main())
