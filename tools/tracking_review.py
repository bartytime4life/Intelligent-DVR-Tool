"""Prepare a private offline workbook, compare blind returns, and bind human-reviewed labels."""
import argparse
import base64
from collections import Counter
import copy
import json
import math
import os
from pathlib import Path
import re

from edge.evaluation import (MANIFEST_SCHEMA, box, canonical_hash, digest, iou,
                             local_file, read_json_snapshot, relative_file, require, text,
                             validate_trace)
from edge.fileops import open_regular
from edge.media_coverage import SOURCE_CLOCK, container_format, verify
from edge.tracking_evaluation import LABEL_SCHEMA, validate_tracks

MIB = 1024 ** 2
LABELS = 'intelligent-dvr.blind-labels.v1'
COMPARISON = 'intelligent-dvr.blind-comparison.v1'
TEMPLATE = Path(__file__).with_name('tracking_review.html')


def load_task(path):
    """Keep the template and all predictions on the coordinator's computer."""
    path = local_file(path)
    data, template_hash = read_json_snapshot(path, 8 * MIB)
    require(isinstance(data, dict) and data.get('schema') == MANIFEST_SCHEMA,
            'Expected an evaluation manifest template')
    require(data.get('data_kind') in ('synthetic', 'approved-local-recordings'), 'Specify data kind')
    for key in ('source_rights', 'annotation_policy', 'split'):
        text(data['approval'].get(key), key)
    require('tracking' not in data and 'annotation_import' not in data,
            'Start from an unannotated template')
    require(isinstance(data['clips'], list) and len(data['clips']) == 1, 'Use one clip per task')
    clip = data['clips'][0]
    require(clip['frames'] == [] and clip.get('alert_review_intervals', []) == [],
            'Start with no frame labels or alert review intervals')
    text(clip['camera'], 'camera', 80)
    labels, labels_hash = read_json_snapshot(relative_file(path.parent, data['labels']), 64 * 1024)
    classes = data['classes']
    require(isinstance(classes, list) and 1 <= len(classes) <= 2 and len(set(classes)) == len(classes)
            and all(c in ('person', 'car') and c in labels for c in classes),
            'Choose person, car or both from the model labels')
    source = relative_file(path.parent, clip['source'])
    require(16 <= source.stat().st_size <= 512 * MIB, 'Source exceeds recording limits')
    trace, trace_hash = read_json_snapshot(relative_file(path.parent, clip['trace']))
    require(data['data_kind'] == 'synthetic' or trace.get('origin') == 'offline-analyzer',
            'Real clips require an offline analyzer trace')
    require(trace.get('decision_clock') == SOURCE_CLOCK, 'Use a completed source-timed analysis')
    samples, _ = validate_trace(trace, labels, labels_hash, clip)
    validate_tracks(trace)
    require(2 <= len(samples) <= 120, 'Use a short clip with 2 to 120 sampled frames')
    require(digest(source) == clip['source_sha256'], 'Recording differs from the manifest')
    timeline = {}
    coverage = verify(source, clip['source_sha256'], clip['frame_count'], timeline=timeline)
    require(coverage['status'] == 'inventory-matched' and timeline, 'Complete source timing required')
    check_cadence(timeline['frames'], clip['fps'])
    require(all(trace[k] == timeline[k] for k in ('source_time_base', 'source_start_pts')),
            'Trace source clock differs from recording')
    for sample in samples:
        timing = timeline['frames'][sample['frame_index']]
        require(all(sample.get(k) == v for k, v in timing.items())
                and all(sample.get(k) == timeline[k] for k in ('width', 'height')),
                'Trace time or dimensions differ from recording')
    bindings = {'template_sha256': template_hash, 'trace_sha256': trace_hash,
                'source_sha256': clip['source_sha256'], 'labels_sha256': labels_hash}
    task = {'task_id': canonical_hash({'schema': LABELS, **bindings}),
            'width': timeline['width'], 'height': timeline['height'],
            'frame_count': clip['frame_count'], 'stride': trace['stride'], 'classes': classes,
            'frames': [{'frame_index': s['frame_index'], 'seconds': s['seconds']} for s in samples]}
    return task, source, bindings, data


def check_cadence(frames, fps):
    """Check all decoded frames including gaps between samples and the final boundary."""
    for index, frame in enumerate(frames):
        start, end = frame['source_seconds'], frame['source_end_seconds']
        tol = .001 + 4 * math.ulp(end)
        require(abs(start - index / fps) <= tol and abs(end - (index + 1) / fps) <= tol
                and abs((end - start) - 1 / fps) <= tol,
                f'Frame {index} contradicts constant-rate timing. Variable-rate scoring is unsupported.')


def workbook(task, source, bindings):
    """Extract lossless sampled frames only. No audio, paths, metadata or model overlays."""
    import av
    import cv2

    page = TEMPLATE.read_text(encoding='utf-8')
    require(page.count('__DVR_PACKET__') == 1, 'Unexpected workbook template')
    packet = copy.deepcopy(task)
    samples = {f['frame_index']: f for f in packet['frames']}
    total = count = 0
    with open_regular(source) as stream:
        fmt = container_format(stream.read(16))
        stream.seek(0)
        with av.open(stream, format=fmt, options={'protocol_whitelist': 'file', 'enable_drefs': '0',
                     'use_absolute_path': '0', 'err_detect': 'crccheck+bitstream+buffer+explode'}) as media:
            media.streams.video[0].codec_context.thread_count = 1
            for index, image in enumerate(media.decode(video=0)):
                require(index < task['frame_count'] and not image.is_corrupt
                        and (image.width, image.height) == (task['width'], task['height']),
                        'Invalid decoded frame during export')
                count += 1
                if index not in samples:
                    continue
                ok, pixels = cv2.imencode('.png', image.to_ndarray(format='bgr24'))
                require(ok, 'Could not encode frame')
                total += pixels.nbytes
                require(total <= 48 * MIB, 'Sampled images exceed 48 MiB. Use a shorter clip.')
                samples[index]['png'] = base64.b64encode(pixels).decode('ascii')
    require(count == task['frame_count'] and digest(source) == bindings['source_sha256'],
            'Incomplete or changed source during export')
    payload = json.dumps(packet, allow_nan=False, separators=(',', ':')).replace('<', r'\u003c')
    return page.replace('__DVR_PACKET__', payload)


def alias(value):
    require(isinstance(value, str) and re.fullmatch(r'[a-zA-Z0-9_-]{1,32}', value),
            'Use a short reviewer alias with letters, numbers, dash or underscore')
    return value


def check_frames(rows, task):
    require(isinstance(rows, list) and len(rows) == len(task['frames']), 'Review every sampled frame')
    for row, frame in zip(rows, task['frames']):
        require(isinstance(row, dict) and set(row) == {'frame_index', 'state', 'objects'}
                and type(row['frame_index']) is int and row['frame_index'] == frame['frame_index'],
                'Frame coverage or order differs from task')
        objects = row['objects']
        require(isinstance(objects, list) and len(objects) <= 100
                and row['state'] == ('labeled' if objects else 'empty'),
                'Resolve uncertain or unfinished frames. Confirm empty frames explicitly.')
        ids = set()
        for obj in objects:
            require(isinstance(obj, dict) and set(obj) == {'label', 'track_id', 'box'}
                    and obj['label'] in task['classes'], 'Unsupported label or object fields')
            key = obj['track_id']
            require(isinstance(key, str) and re.fullmatch(obj['label'] + r'-[1-9][0-9]{0,2}', key)
                    and key not in ids, 'Invalid or repeated anonymous track ID')
            ids.add(key)
            box(obj['box'])


def read_review(path, task):
    review, fingerprint = read_json_snapshot(path, 4 * MIB)
    require(isinstance(review, dict) and set(review) == {'schema', 'task_id', 'reviewer', 'independent', 'frames'}
            and review['schema'] == LABELS and review['task_id'] == task['task_id'],
            'Return does not match this task')
    require(review['independent'] is True, 'Require a finished independent review, not a draft')
    alias(review['reviewer'])
    check_frames(review['frames'], task)
    return review, fingerprint


def differences(first, second):
    """Flag disagreements without treating reviewer-local ID numbers as shared labels.

    Only pair unambiguous same-class boxes at IoU >= 0.5. Remember both ID
    directions across gaps. Never break a tie or choose an annotation for the user.
    """
    issues = []
    forward, reverse = {}, {}
    for a, b in zip(first, second):
        left, right = a['objects'], b['objects']
        reasons = set()
        if len(left) != len(right):
            reasons.add('count')
        candidates = [(x, y) for x in left for y in right
                      if x['label'] == y['label'] and iou(x['box'], y['box']) >= .5]
        counts = [Counter(pair[side]['track_id'] for pair in candidates) for side in (0, 1)]
        for objects, matches in zip((left, right), counts):
            if len(matches) < len(objects):
                reasons.add('unmatched')
            if any(n > 1 for n in matches.values()):
                reasons.add('ambiguous')
        for x, y in candidates:
            key, value = x['track_id'], y['track_id']
            if counts[0][key] != 1 or counts[1][value] != 1:
                continue
            if x['box'] != y['box']:
                reasons.add('geometry')
            previous = forward.setdefault(key, value)
            inverse = reverse.setdefault(value, key)
            if previous != value or inverse != key:
                reasons.add('continuity')
        if reasons:
            issues.append({'frame_index': a['frame_index'], 'reasons': sorted(reasons)})
    return issues


def compare(task, bindings, first, second):
    a, a_hash = read_review(first, task)
    b, b_hash = read_review(second, task)
    require(a['reviewer'].casefold() != b['reviewer'].casefold(), 'Use two distinct reviewer aliases')
    report = {'schema': COMPARISON, 'status': 'HOLD', 'task_id': task['task_id'], **bindings,
              'reviewers': [a['reviewer'], b['reviewer']], 'return_sha256': [a_hash, b_hash],
              'samples': len(task['frames']), 'differences': differences(a['frames'], b['frames']),
              'decision': {'approved': False, 'approved_by': '', 'rationale': '', 'selection': '',
                           'id_policy': '', 'independence_checked': False, 'coverage_checked': False}}
    return report, a, b


def finalize(manifest, task, comparison, first, second, decision_path):
    decision, decision_hash = read_json_snapshot(decision_path, 8 * MIB)
    require(isinstance(decision, dict), 'Expected a reviewed comparison')
    choice = decision.pop('decision', None)
    # Bind this exact comparison including both return hashes, not just aliases.
    expected = {k: v for k, v in comparison.items() if k != 'decision'}
    require(canonical_hash(decision) == canonical_hash(expected), 'Comparison changed. Repeat review.')
    require(isinstance(choice, dict) and set(choice) <= set(comparison['decision']) | {'frames'}
            and all(choice.get(k) is True for k in
            ('approved', 'independence_checked', 'coverage_checked')), 'Human review required')
    reviewer = alias(choice.get('approved_by'))
    reason = text(choice.get('rationale'), 'rationale')
    policy = text(choice.get('id_policy'), 'ID policy')
    selection = choice.get('selection')
    if selection == 'reconciled':
        rows = choice.get('frames')
        check_frames(rows, task)
    else:
        require(selection in ('first', 'second') and 'frames' not in choice,
                'Choose first, second or provide reconciled frames')
        rows = (first if selection == 'first' else second)['frames']
    result = copy.deepcopy(manifest)
    result['approval'].update(approved_by=reviewer, annotated_by=', '.join(comparison['reviewers']))
    result['tracking'] = {'schema': LABEL_SCHEMA, 'independent_labels': True,
                          'coverage': 'all-sampled-frames', 'timebase': 'constant-frame-rate',
                          'id_policy': policy}
    result['clips'][0]['frames'] = [{**f, 'objects': row['objects']} for f, row in zip(task['frames'], rows)]
    result['annotation_import'] = {**expected, 'schema': 'intelligent-dvr.annotation-import.v1',
                                   'format': LABELS, 'decision_sha256': decision_hash,
                                   'approved_by': reviewer, 'selection': selection,
                                   'rationale': reason, 'qualification': 'unqualified'}
    return result


def write_new(path, contents):
    raw = contents.encode('utf-8')
    created = False
    try:
        with open(path, 'xb', opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
            created = True
            stream.write(raw)
    except OSError:
        if created:
            path.unlink()
        raise


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='step', required=True)
    for step in ('prepare', 'compare', 'finalize'):
        tool = sub.add_parser(step)
        tool.add_argument('--manifest', type=Path, required=True, help='Single-clip blank evaluation template')
        tool.add_argument('--output', type=Path, required=True, help='New private output file')
        if step == 'prepare':
            tool.add_argument('--confirm-rights', action='store_true', required=True,
                              help='Confirm permission to share these frames with the intended reviewers')
        else:
            for name in ('first', 'second'):
                tool.add_argument('--' + name, type=Path, required=True, help='Independent JSON return')
        if step == 'finalize':
            tool.add_argument('--decision', type=Path, required=True, help='Human-reviewed copy of the comparison')
    args = parser.parse_args(argv)
    try:
        require(not args.output.exists() and not args.output.is_symlink(), 'Use a new output path')
        task, source, bindings, manifest = load_task(args.manifest)
        if args.step == 'prepare':
            contents = workbook(task, source, bindings)
            message = 'Private workbook ready. Give each reviewer a separate untouched copy.'
        else:
            report, a, b = compare(task, bindings, args.first, args.second)
            message = f"{len(report['differences'])} of {report['samples']} frames flagged. Human review required."
            if args.step == 'finalize':
                require(args.output.parent.resolve() == args.manifest.parent.resolve(),
                        'Write the final manifest beside its template')
                report = finalize(manifest, task, report, a, b, args.decision)
                message = 'Reviewed manifest ready for split validation. No score has been calculated.'
            contents = json.dumps(report, indent=2, allow_nan=False) + '\n'
            require(len(contents.encode('utf-8')) <= 8 * MIB, 'Result exceeds manifest size limit')
        write_new(args.output, contents)
    except (KeyError, ValueError, OSError, OverflowError, TypeError, AttributeError, RecursionError) as exc:
        parser.error(str(exc))
    print(message, 'Field acceptance remains HOLD.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
