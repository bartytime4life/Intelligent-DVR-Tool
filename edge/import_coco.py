"""Import reviewed COCO-format frame labels into a new local evaluation manifest."""
import argparse
import copy
import json
from pathlib import Path

from .evaluation import (MANIFEST_SCHEMA, MAX_FRAMES, box, digest, integer,
                         local_file, number, read_json_snapshot, relative_file,
                         require, sha, text, validate_trace)

PLAN_SCHEMA = 'intelligent-dvr.coco-import-plan.v1'


def indexed(rows, name, limit):
    require(isinstance(rows, list) and len(rows) <= limit, f'Invalid {name} count')
    result = {}
    for row in rows:
        require(isinstance(row, dict), f'Invalid {name} row')
        key = integer(row.get('id'), f'{name} ID', 0, 2**53-1)
        require(key not in result, f'Duplicate {name} ID')
        result[key] = row
    return result


def convert(manifest_path, annotations_path, plan_path):
    manifest_path = local_file(manifest_path)
    manifest, manifest_hash = read_json_snapshot(manifest_path, 8*1024**2)
    coco, coco_hash = read_json_snapshot(annotations_path)
    plan, plan_hash = read_json_snapshot(plan_path, 8*1024**2)
    require(all(isinstance(x, dict) for x in (manifest, coco, plan)), 'Require JSON objects')
    require(manifest.get('schema') == MANIFEST_SCHEMA, 'Unknown manifest schema')
    require(plan.get('schema') == PLAN_SCHEMA, 'Unknown import plan schema')
    require(plan.get('manifest_sha256') == manifest_hash, 'Plan manifest hash mismatch')
    require(plan.get('annotations_sha256') == coco_hash, 'Plan annotations hash mismatch')
    require(plan.get('exhaustive_classes') is True and plan.get('frame_mapping_reviewed') is True,
            'Confirm exhaustive classes and reviewed frame mapping')
    for key in ('dataset', 'release', 'source_reference', 'rights_reference',
                'allowed_use', 'reviewed_by', 'reviewed_at'):
        text(plan.get(key), key)
    require(manifest.get('data_kind') in ('synthetic', 'approved-local-recordings'), 'Invalid data kind')
    approval = manifest.get('approval')
    require(isinstance(approval, dict), 'Require approval record')
    for key in ('approved_by', 'source_rights', 'annotation_policy', 'annotated_by', 'split'):
        text(approval.get(key), key)
    classes = manifest.get('classes')
    require(isinstance(classes, list) and classes and all(isinstance(c, str) for c in classes)
            and len(set(classes)) == len(classes), 'Invalid evaluated classes')
    base = manifest_path.parent
    labels, labels_hash = read_json_snapshot(relative_file(base, manifest['labels']), 64*1024)
    require(all(c in labels for c in classes), 'Class missing from model labels')
    images = indexed(coco.get('images'), 'image', 100000)
    categories = indexed(coco.get('categories'), 'category', 1000)
    annotations = indexed(coco.get('annotations'), 'annotation', 100000)
    names = [text(c.get('name'), 'category name', 80) for c in categories.values()]
    require(len(set(names)) == len(names) and all(c in names for c in classes),
            'Require unique category names matching all evaluated classes')
    for image in images.values():
        integer(image.get('width'), 'image width', 1, 100000)
        integer(image.get('height'), 'image height', 1, 100000)
    clips = manifest.get('clips')
    require(isinstance(clips, list) and 1 <= len(clips) <= 100, 'Use 1–100 clips')
    require(all(isinstance(c, dict) for c in clips), 'Invalid clip')
    cameras = [text(c.get('camera'), 'camera', 80) for c in clips]
    require(len(set(cameras)) == len(cameras), 'Duplicate camera')
    hashes = [sha(c.get('source_sha256')) for c in clips]
    require(len(set(hashes)) == len(hashes), 'Duplicate source recording')
    available = {}
    for clip in clips:
        require(clip.get('frames') == [], 'Template frames must be empty; never replace existing labels')
        require(digest(relative_file(base, clip['source'])) == clip['source_sha256'], 'Source hash mismatch')
        trace, _ = read_json_snapshot(relative_file(base, clip['trace']))
        require(manifest['data_kind'] == 'synthetic' or trace.get('origin') == 'offline-analyzer',
                'Synthetic trace cannot represent real recordings')
        frames, _ = validate_trace(trace, labels, labels_hash, clip)
        available[clip['camera']] = {f['frame_index'] for f in frames}
    mappings = plan.get('frames')
    require(isinstance(mappings, list) and 1 <= len(mappings) <= MAX_FRAMES, 'Invalid mapping count')
    selected, destinations, counts = {}, set(), {}
    for mapping in mappings:
        require(isinstance(mapping, dict), 'Invalid frame mapping')
        image_id = integer(mapping.get('image_id'), 'image ID', 0, 2**53-1)
        camera = text(mapping.get('camera'), 'camera', 80)
        index = integer(mapping.get('frame_index'), 'frame index', 0, 99999)
        require(image_id in images and image_id not in selected, 'Unknown or reused image ID')
        require(camera in available and index in available[camera], 'Unanalyzed frame mapping')
        require((camera, index) not in destinations, 'Duplicate destination frame')
        destinations.add((camera, index))
        selected[image_id] = {'frame_index': index, 'objects': []}
        counts[camera] = counts.get(camera, 0)+1
    require(set(counts) == set(cameras), 'Every clip needs at least one mapped frame')
    ignored_categories = 0
    for annotation in annotations.values():
        image_id = integer(annotation.get('image_id'), 'annotation image ID', 0, 2**53-1)
        category_id = integer(annotation.get('category_id'), 'annotation category ID', 0, 2**53-1)
        require(image_id in images and category_id in categories, 'Unknown annotation reference')
        if image_id not in selected:
            continue
        label = categories[category_id]['name']
        if label not in classes:
            ignored_categories += 1
            continue
        require(type(annotation.get('iscrowd')) is int and annotation['iscrowd'] == 0,
                'Evaluated annotations require explicit iscrowd=0')
        require(type(annotation.get('ignore', 0)) is int and annotation.get('ignore', 0) == 0,
                'Ignore regions are unsupported')
        coords = annotation.get('bbox')
        require(isinstance(coords, list) and len(coords) == 4, 'Invalid COCO bbox')
        x, y, w, h = [number(v, 'bbox coordinate') for v in coords]
        width, height = images[image_id]['width'], images[image_id]['height']
        require(w > 0 and h > 0 and x+w <= width and y+h <= height,
                'COCO bbox must fit the image; no silent clipping')
        selected[image_id]['objects'].append({'label': label, 'box': box([x/width, y/height, w/width, h/height])})
        require(len(selected[image_id]['objects']) <= 1000, 'Too many objects per frame')
    output = copy.deepcopy(manifest)
    by_camera = {c['camera']: c for c in output['clips']}
    for mapping in mappings:
        by_camera[mapping['camera']]['frames'].append(selected[mapping['image_id']])
    for clip in output['clips']:
        clip['frames'].sort(key=lambda f: f['frame_index'])
    output['annotation_import'] = {
        'schema': 'intelligent-dvr.annotation-import.v1', 'format': 'coco-boxes',
        'manifest_sha256': manifest_hash, 'annotations_sha256': coco_hash, 'plan_sha256': plan_hash,
        'provenance': {k: plan[k] for k in ('dataset', 'release', 'source_reference', 'rights_reference',
                                         'allowed_use', 'reviewed_by', 'reviewed_at')},
        'mapped_frames': len(mappings), 'unmapped_images': len(images)-len(mappings),
        'unevaluated_class_annotations': ignored_categories,
        'frame_mapping': 'human-reviewed declaration; pixels and extraction were not verified',
        'qualification': 'unqualified'}
    return output


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--annotations', type=Path, required=True)
    parser.add_argument('--plan', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args(argv)
    created = False
    try:
        require(args.output.parent.resolve() == args.manifest.parent.resolve(),
                'Output must be beside template to preserve relative input paths')
        require(not args.output.exists() and not args.output.is_symlink(), 'Output must be a new file')
        output = convert(args.manifest, args.annotations, args.plan)
        encoded = json.dumps(output, indent=2, allow_nan=False)+'\n'
        require(len(encoded.encode('utf-8')) <= 8*1024**2, 'Output exceeds evaluator manifest bound')
        with args.output.open('x', encoding='utf-8', newline='\n') as stream:
            created = True
            stream.write(encoded)
    except (ValueError, TypeError, KeyError, OSError, AttributeError) as error:
        if created:
            args.output.unlink()
        parser.error(str(error))
    print(f'Imported {output["annotation_import"]["mapped_frames"]} frames; qualification remains unqualified.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
