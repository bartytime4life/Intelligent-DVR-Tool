"""Reconcile one camera's declared UTC intervals against saved byte-check receipts."""
import argparse
from collections import Counter
from datetime import datetime
import json
import os
from pathlib import Path
import re
import sys

from .evaluation import read_json_snapshot, require, sha


class InvalidReceipt(ValueError):
    def __init__(self, index):
        super().__init__(f'Check the byte receipt and source hash for segment {index}.')


def timestamp(value):
    require(isinstance(value, str) and re.fullmatch(
        r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?Z', value),
        'Expected UTC timestamp')
    return datetime.fromisoformat(value[:-1] + '+00:00')


def interval(row):
    start, end = timestamp(row['start']), timestamp(row['end'])
    require(start < end, 'Invalid interval')
    return start, end


def binding(root, row, kind):
    name = row['receipt']
    require(isinstance(name, str) and re.fullmatch(r'[A-Za-z0-9_-]{1,80}\.json', name),
            'Expected a sibling receipt')
    record, digest = read_json_snapshot(root / name, 65536)
    source = sha(row['source_sha256'])
    require(record['schema'] == 'intelligent-dvr.field-byte-check.v1'
            and record['check'] == 'PASS' and 'error_code' not in record
            and record['field_acceptance'] == 'NOT_ESTABLISHED'
            and record['operator_asserted_completed_and_approved'] is True
            and record['independent_file'] is True
            and type(record['bytes']) is int and 0 < record['bytes'] <= 64 * 1024**3
            and record['source_sha256'] == record['backup_sha256'] == source
            and record['input_kind'] == kind, 'Invalid byte receipt')
    utc = record['utc']
    require(isinstance(utc, str), 'Invalid receipt time')
    timestamp(utc.removesuffix('+00:00') + 'Z' if utc.endswith('+00:00') else utc)
    require(record['review_binding'] in ('MATCHED', 'NOT_RUN'), 'Invalid review state')
    if record['review_binding'] == 'MATCHED':
        sha(record['review_sha256'])
        require(record['reported_backend'] in ('opencv-cpu', 'onnxruntime-cuda')
                and record['reported_coverage'] in ('completed', 'partial'), 'Invalid review')
    else:
        require(not {'reported_backend', 'reported_coverage', 'review_sha256'}.intersection(record),
                'Unexpected review metadata')
    require(record.get('previous_binding', 'NOT_RUN') in ('MATCHED', 'NOT_RUN'), 'Invalid prior state')
    if record.get('previous_binding') == 'MATCHED':
        sha(record['previous_receipt_sha256'])
    revision = record['operator_supplied_revision']
    require(isinstance(revision, str) and re.fullmatch('[a-f0-9]{40}', revision), 'Invalid revision')
    return digest, (revision, sha(record['verifier_sha256']))


def reconcile(path):
    data, digest = read_json_snapshot(path, 256 * 1024)
    require(set(data) == {'schema', 'input_kind', 'start', 'end', 'segments'}
            and data['schema'] == 'intelligent-dvr.export-window.v1'
            and data['input_kind'] in ('generated', 'oem'), 'Invalid window')
    left, right = interval(data)
    rows = data['segments']
    require(isinstance(rows, list) and 1 <= len(rows) <= 256, 'Invalid segment count')
    changes = Counter({left: 0, right: 0})
    receipts, scopes, sources = [], set(), set()
    unknown, repeated, outside = [], [], []
    for index, row in enumerate(rows, 1):
        require(isinstance(row, dict) and set(row) == {'start', 'end', 'source_sha256', 'receipt'},
                'Invalid segment')
        try:
            receipt, scope = binding(path.parent, row, data['input_kind'])
        except (ValueError, KeyError, TypeError, OSError, RecursionError, OverflowError):
            raise InvalidReceipt(index) from None
        receipts.append(receipt)
        scopes.add(scope)
        if row['source_sha256'] in sources:
            repeated.append(index)
        sources.add(row['source_sha256'])
        if row['start'] is None or row['end'] is None:
            for key in ('start', 'end'):
                if row[key] is not None:
                    timestamp(row[key])
            unknown.append(index)
            continue
        start, end = interval(row)
        if end <= left or start >= right:
            outside.append(index)
            continue
        changes[max(start, left)] += 1
        changes[min(end, right)] -= 1

    require(len(scopes) == 1, 'Mixed verifier or revision')
    revision, verifier = scopes.pop()
    # Sweep half-open intervals. Multiple nested overlaps count only once.
    active = 0
    last = left
    gaps, overlaps = [], []
    for instant, delta in sorted(changes.items()):
        if instant > last and active != 1:
            ranges = gaps if active == 0 else overlaps
            a, b = ((point - left) // datetime.resolution for point in (last, instant))
            if ranges and ranges[-1][1] == a:
                ranges[-1][1] = b
            else:
                ranges.append([a, b])
        active += delta
        last = instant
    review = any((unknown, repeated, outside, gaps, overlaps))
    return {'schema': 'intelligent-dvr.export-continuity.v1', 'input_kind': data['input_kind'],
            'manifest_sha256': digest, 'byte_receipt_sha256': receipts,
            'operator_supplied_revision': revision, 'byte_verifier_sha256': verifier,
            'segment_count': len(rows), 'unknown_time_rows': unknown, 'repeated_source_rows': repeated,
            'outside_window_rows': outside, 'uncovered_us': gaps, 'overlap_us': overlaps,
            'declared_window_us': (right - left) // datetime.resolution,
            'declared_timeline': 'REVIEW' if review else 'ALIGNED',
            'field_acceptance': 'NOT_ESTABLISHED',
            'limits': 'Unsigned byte receipts and operator times only. No media, clock or camera verification.'}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args(argv)
    try:
        result = reconcile(args.manifest)
    except InvalidReceipt as error:
        print(error, file=sys.stderr)
        return 2
    except (ValueError, KeyError, TypeError, OSError, RecursionError, OverflowError):
        print('Check the window, UTC times, segment hashes and matching byte receipts.', file=sys.stderr)
        return 2
    try:
        fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w', encoding='utf-8') as stream:
            json.dump(result, stream, indent=2)
            stream.write('\n')
    except OSError:
        print('Choose a new output name in an existing private folder.', file=sys.stderr)
        return 2
    print('Declared timeline', result['declared_timeline'], '— field acceptance NOT_ESTABLISHED')
    print(f"Segments {result['segment_count']}, uncovered ranges {len(result['uncovered_us'])}, "
          f"overlap ranges {len(result['overlap_us'])}")
    for key, label in (('unknown_time_rows', 'Unknown times'), ('repeated_source_rows', 'Repeated source'),
                       ('outside_window_rows', 'Outside window')):
        if result[key]:
            print(label, 'on rows', ', '.join(map(str, result[key])))
    return int(result['declared_timeline'] != 'ALIGNED')


if __name__ == '__main__':
    raise SystemExit(main())
