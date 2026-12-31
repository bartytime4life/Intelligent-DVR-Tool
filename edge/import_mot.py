"""Import a reviewed, strict MOT16/17 nine-column pedestrian annotation sequence."""
import argparse
import copy
import csv
import hashlib
import io
import json
from pathlib import Path

from .evaluation import (MANIFEST_SCHEMA, box, digest, integer, local_file, number,
                         read_json_snapshot, relative_file, require, text, validate_trace, check_tracking_cadence)
from .fileops import open_regular

PLAN_SCHEMA = 'intelligent-dvr.mot-import-plan.v1'


def read_rows(path):
    with open_regular(local_file(path)) as stream:
        raw = stream.read(16*1024**2+1)
    require(len(raw) <= 16*1024**2, 'MOT input exceeds 16 MiB')
    rows, seen = [], set()
    for fields in csv.reader(io.StringIO(raw.decode('utf-8-sig')), strict=True):
        require(len(fields) == 9, 'Require exactly nine MOT ground-truth columns')
        values = [float(v) for v in fields]
        for value in values:
            number(value, 'MOT value', -1e12, 1e12)
        for index in (0, 1, 6, 7):
            require(values[index].is_integer(), 'Frame, object ID, mark and class must be integers')
        frame, object_id = int(values[0]), int(values[1])
        integer(frame, 'MOT frame', 1, 100000)
        integer(object_id, 'MOT object ID', 1, 2**53-1)
        require((frame, object_id) not in seen, 'Duplicate object ID in MOT frame')
        seen.add((frame, object_id))
        require(values[6] == 1 and values[7] == 1,
                'Only marked pedestrian rows supported; ignore/distractor preprocessing is not implemented')
        number(values[8], 'visibility', 0, 1)
        rows.append((frame, object_id, values[2:6]))
        require(len(rows) <= 100000, 'MOT input exceeds 100,000 rows')
    return rows, hashlib.sha256(raw).hexdigest()


def convert(manifest_path, annotations_path, plan_path):
    manifest_path = local_file(manifest_path)
    manifest, manifest_hash = read_json_snapshot(manifest_path, 8*1024**2)
    plan, plan_hash = read_json_snapshot(plan_path, 8*1024**2)
    rows, annotations_hash = read_rows(annotations_path)
    require(isinstance(manifest, dict) and manifest.get('schema') == MANIFEST_SCHEMA, 'Unknown manifest schema')
    require(isinstance(plan, dict) and plan.get('schema') == PLAN_SCHEMA, 'Unknown MOT plan schema')
    require(plan.get('manifest_sha256') == manifest_hash, 'Plan manifest hash mismatch')
    require(plan.get('annotations_sha256') == annotations_hash, 'Plan annotations hash mismatch')
    for key in ('dataset', 'release', 'sequence', 'source_reference', 'rights_reference',
                'allowed_use', 'reviewed_by', 'reviewed_at', 'id_policy'):
        text(plan.get(key), key)
    for key in ('independent_labels', 'exhaustive_sequence', 'frame_mapping_reviewed'):
        require(plan.get(key) is True, f'Confirm {key}')
    require(manifest.get('data_kind') in ('synthetic', 'approved-local-recordings'), 'Invalid data kind')
    approval = manifest.get('approval')
    require(isinstance(approval, dict), 'Require approval')
    for key in ('approved_by', 'source_rights', 'annotation_policy', 'annotated_by', 'split'):
        text(approval.get(key), key)
    require(manifest.get('classes') == ['person'], 'MOT import evaluates only person')
    clips = manifest.get('clips')
    require(isinstance(clips, list) and len(clips) == 1 and isinstance(clips[0], dict),
            'Import one complete sequence per manifest')
    clip = clips[0]
    require(clip.get('frames') == [], 'Template frames must be empty')
    length = integer(plan.get('sequence_length'), 'sequence length', 1, 100000)
    width = integer(plan.get('width'), 'width', 1, 100000)
    height = integer(plan.get('height'), 'height', 1, 100000)
    fps = number(plan.get('fps'), 'fps', .001, 1000)
    origin = integer(plan.get('box_origin'), 'box origin', 0, 1)
    require(length == clip.get('frame_count') and fps == clip.get('fps'),
            'Sequence length/FPS must equal the full source; trimmed or retimed inputs unsupported')
    base = manifest_path.parent
    require(digest(relative_file(base, clip['source'])) == clip.get('source_sha256'), 'Source hash mismatch')
    labels, labels_hash = read_json_snapshot(relative_file(base, manifest['labels']), 64*1024)
    require('person' in labels, 'Model labels must contain person')
    trace, trace_hash = read_json_snapshot(relative_file(base, clip['trace']))
    require(manifest['data_kind'] == 'synthetic' or trace.get('origin') == 'offline-analyzer',
            'Synthetic trace cannot represent real recordings')
    frames, _ = validate_trace(trace, labels, labels_hash, clip)
    cadence = check_tracking_cadence(trace)
    require(all(f.get('width') == width and f.get('height') == height for f in frames),
            'Trace dimensions differ from declared annotation space')
    output_frames = {f['frame_index']: {'frame_index': f['frame_index'], 'seconds': f['seconds'], 'objects': []}
                     for f in frames}
    unused = 0
    for mot_frame, object_id, coords in rows:
        require(mot_frame <= length, 'MOT frame outside sequence')
        x, y, w, h = coords
        x -= origin
        y -= origin
        require(x >= 0 and y >= 0 and w > 0 and h > 0 and x+w <= width and y+h <= height,
                'MOT box outside image; clipping is unsupported')
        normalized = box([x/width, y/height, w/width, h/height])
        index = mot_frame-1
        if index not in output_frames:
            unused += 1
            continue
        objects = output_frames[index]['objects']
        objects.append({'track_id': f'mot-{object_id}', 'label': 'person', 'box': normalized})
        require(len(objects) <= 1000, 'Too many objects per sampled frame')
    output = copy.deepcopy(manifest)
    output['clips'][0]['frames'] = list(output_frames.values())
    output['tracking'] = {'schema': 'intelligent-dvr.tracking-labels.v1', 'independent_labels': True,
                          'coverage': 'all-sampled-frames', 'timebase': 'constant-frame-rate',
                          'id_policy': plan['id_policy']}
    output['annotation_import'] = {
        'schema': 'intelligent-dvr.annotation-import.v1', 'format': 'mot16-17-strict-pedestrian',
        'manifest_sha256': manifest_hash, 'annotations_sha256': annotations_hash,
        'plan_sha256': plan_hash, 'trace_sha256': trace_hash,
        'provenance': {k: plan[k] for k in ('dataset', 'release', 'sequence', 'source_reference',
                                          'rights_reference', 'allowed_use', 'reviewed_by', 'reviewed_at')},
        'box_origin': origin, 'frame_mapping': 'source frame index = MOT frame - 1; human-reviewed correspondence',
        'rows': len(rows), 'unsampled_rows': unused, 'sampled_frames': len(frames),
        'cadence_status': cadence, 'qualification': 'unqualified'}
    return output


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('manifest', 'annotations', 'plan', 'output'):
        parser.add_argument('--'+name, type=Path, required=True)
    args = parser.parse_args(argv)
    created = False
    try:
        require(args.output.parent.resolve() == args.manifest.parent.resolve(), 'Output must be beside template')
        require(not args.output.exists() and not args.output.is_symlink(), 'Output must be a new file')
        result = convert(args.manifest, args.annotations, args.plan)
        encoded = json.dumps(result, indent=2, allow_nan=False)+'\n'
        require(len(encoded.encode('utf-8')) <= 8*1024**2, 'Output exceeds manifest bound')
        with args.output.open('x', encoding='utf-8', newline='\n') as stream:
            created = True
            stream.write(encoded)
    except (ValueError, TypeError, KeyError, OSError, csv.Error) as error:
        if created:
            args.output.unlink()
        parser.error(str(error))
    print(f'Imported {result["annotation_import"]["sampled_frames"]} sampled frames; qualification remains unqualified.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
