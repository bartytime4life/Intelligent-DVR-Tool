"""Check explicit local evaluation collections for source and group leakage."""
import argparse
import json
from pathlib import Path

from .evaluation import (MANIFEST_SCHEMA, digest, local_file, read_json_snapshot,
                         relative_file, require, sha, text)

COLLECTION_SCHEMA = 'intelligent-dvr.split-collection.v1'
REPORT_SCHEMA = 'intelligent-dvr.split-report.v1'
SPLITS = {'train', 'validation', 'test'}


def identifier(value, name):
    text(value, name, 120)
    require(value == value.strip(), f'{name} must not have surrounding whitespace')
    return value


def validate(collection_path):
    collection_path = local_file(collection_path)
    collection, collection_hash = read_json_snapshot(collection_path, 8*1024**2)
    require(isinstance(collection, dict) and collection.get('schema') == COLLECTION_SCHEMA,
            'Unknown split collection schema')
    for key in ('reviewed_by', 'reviewed_at', 'grouping_policy'):
        text(collection.get(key), key)
    require(collection.get('grouping_reviewed') is True, 'Confirm reviewed grouping')
    entries = collection.get('manifests')
    require(isinstance(entries, list) and 2 <= len(entries) <= 100, 'Use 2–100 manifests')
    seen_manifests, seen_ids, kinds, partitions = set(), set(), set(), set()
    source_members, group_members, inventory = {}, {}, []
    total = 0
    for entry in entries:
        require(isinstance(entry, dict), 'Invalid manifest entry')
        entry_id = identifier(entry.get('id'), 'manifest ID')
        require(entry_id not in seen_ids, 'Duplicate manifest ID')
        seen_ids.add(entry_id)
        partition = entry.get('split')
        require(isinstance(partition, str) and partition in SPLITS, 'Invalid split')
        partitions.add(partition)
        path = relative_file(collection_path.parent, entry.get('manifest'))
        manifest, manifest_hash = read_json_snapshot(path, 8*1024**2)
        require(manifest_hash == sha(entry.get('manifest_sha256')), 'Manifest hash mismatch')
        require(manifest_hash not in seen_manifests, 'Repeated manifest bytes')
        seen_manifests.add(manifest_hash)
        require(isinstance(manifest, dict) and manifest.get('schema') == MANIFEST_SCHEMA,
                'Unknown evaluation manifest schema')
        kind = manifest.get('data_kind')
        require(isinstance(kind, str) and kind in ('synthetic', 'approved-local-recordings'),
                'Invalid data kind')
        kinds.add(kind)
        clips = manifest.get('clips')
        bindings = entry.get('clips')
        require(isinstance(clips, list) and 1 <= len(clips) <= 100, 'Use 1–100 clips per manifest')
        require(isinstance(bindings, list) and len(bindings) == len(clips), 'Bind every manifest clip')
        by_camera = {}
        for binding in bindings:
            require(isinstance(binding, dict), 'Invalid clip binding')
            camera = identifier(binding.get('camera'), 'camera')
            require(camera not in by_camera, 'Duplicate clip binding')
            by_camera[camera] = binding
        clip_cameras = set()
        for clip in clips:
            require(isinstance(clip, dict), 'Invalid manifest clip')
            camera = identifier(clip.get('camera'), 'camera')
            require(camera not in clip_cameras and camera in by_camera, 'Missing or duplicate camera binding')
            clip_cameras.add(camera)
            binding = by_camera[camera]
            source_hash = sha(clip.get('source_sha256'))
            require(source_hash == sha(binding.get('source_sha256')), 'Clip binding hash mismatch')
            require(digest(relative_file(path.parent, clip.get('source'))) == source_hash,
                    'Source bytes differ from manifest')
            groups = binding.get('groups')
            require(isinstance(groups, list) and 1 <= len(groups) <= 16, 'Use 1–16 groups per clip')
            member = {'manifest_id': entry_id, 'camera': camera, 'split': partition}
            group_keys = set()
            for group in groups:
                require(isinstance(group, dict), 'Invalid group')
                group_kind = group.get('kind')
                require(isinstance(group_kind, str) and group_kind in ('scene', 'session', 'participant'),
                        'Invalid group kind')
                key = (group_kind, identifier(group.get('id'), 'group ID'))
                require(key not in group_keys, 'Repeated group within clip')
                group_keys.add(key)
                group_members.setdefault(key, []).append(member)
            require(any(k[0] == 'scene' for k in group_keys), 'Every clip needs a scene group')
            source_members.setdefault(source_hash, []).append(member)
            total += 1
            require(total <= 1000, 'Collection exceeds 1,000 clips')
        inventory.append({'id': entry_id, 'sha256': manifest_hash, 'split': partition,
                          'clips': len(clips)})
    require(len(kinds) == 1, 'Do not mix synthetic and real-recording manifests')
    require('test' in partitions and len(partitions) >= 2, 'Require test and a separate development split')
    conflicts = []
    for source_hash, members in sorted(source_members.items()):
        if len(members) > 1:
            conflicts.append({'reason': 'repeated-source', 'source_sha256': source_hash, 'members': members})
    for (kind, group_id), members in sorted(group_members.items()):
        if len({m['split'] for m in members}) > 1:
            conflicts.append({'reason': 'cross-split-group', 'kind': kind, 'group_id': group_id,
                              'members': members})
    return {'schema': REPORT_SCHEMA, 'collection_sha256': collection_hash,
            'status': 'CONFLICT' if conflicts else 'CONSISTENT', 'qualification': 'unqualified',
            'data_kind': next(iter(kinds)), 'manifests': inventory, 'clips': total,
            'groups': len(group_members), 'conflicts': conflicts,
            'limits': ['Checks only listed manifests and declared groups; no perceptual duplicate detection.',
                       'Grouping, consent and rights are human declarations, not independently verified.',
                       'Does not score models, validate traces or establish statistical independence.']}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--collection', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args(argv)
    created = False
    try:
        require(not args.output.exists() and not args.output.is_symlink(), 'Output must be a new file')
        report = validate(args.collection)
        encoded = json.dumps(report, indent=2, allow_nan=False)+'\n'
        require(len(encoded.encode('utf-8')) <= 8*1024**2, 'Report exceeds 8 MiB')
        with args.output.open('x', encoding='utf-8', newline='\n') as stream:
            created = True
            stream.write(encoded)
    except (ValueError, TypeError, KeyError, OSError) as error:
        if created:
            args.output.unlink()
        parser.error(str(error))
    print(f'{report["status"]}: {report["clips"]} clips; qualification remains unqualified.')
    return 1 if report['conflicts'] else 0


if __name__ == '__main__':
    raise SystemExit(main())
