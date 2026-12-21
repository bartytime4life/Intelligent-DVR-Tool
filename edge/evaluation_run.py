"""Validate a declared dataset collection, then score one held-out manifest."""
import argparse
import json
from pathlib import Path

from .evaluation import (digest, evaluate, local_file, number, read_json_snapshot,
                         relative_file, require)
from .validate_splits import validate

SCHEMA = 'intelligent-dvr.evaluation-run.v1'


def run(collection_path, manifest_id, mode='detection', score_threshold=None, iou_threshold=.5):
    require(mode in ('detection', 'tracking'), 'Unknown evaluation mode')
    score_threshold = (.5 if mode == 'detection' else .1) if score_threshold is None else score_threshold
    number(score_threshold, 'score threshold', .1, 1)
    number(iou_threshold, 'IoU threshold', .01, 1)
    collection_path = local_file(collection_path)
    collection, collection_hash = read_json_snapshot(collection_path, 8*1024**2)
    split_report = validate(collection_path)
    require(collection_hash == split_report['collection_sha256'], 'Collection changed during preflight')
    entries = [e for e in collection['manifests'] if e['id'] == manifest_id]
    require(len(entries) == 1, 'Select one manifest ID from the collection')
    entry = entries[0]
    require(entry['split'] in ('validation', 'test'), 'Select a validation or test manifest, not training')
    report = {'schema': SCHEMA, 'status': 'BLOCKED', 'qualification': 'unqualified',
              'mode': mode, 'manifest_id': manifest_id, 'split': entry['split'],
              'manifest_sha256': entry['manifest_sha256'], 'collection_sha256': collection_hash,
              'parameters': {'score_threshold': score_threshold, 'iou_threshold': iou_threshold},
              'split_validation': split_report, 'evaluation': None,
              'implementation': {'runner_sha256': digest(Path(__file__)),
                                 'split_validator_sha256': digest(Path(__file__).with_name('validate_splits.py'))},
              'limits': ['Only declared files and grouping are checked; grouping truth is not independently verified.',
                         'This scores saved traces, not new inference; no model or camera is started.',
                         'No automatic qualification or deployment follows successful scoring.']}
    if split_report['status'] != 'CONSISTENT':
        return report
    manifest_path = relative_file(collection_path.parent, entry['manifest'])
    if mode == 'tracking':
        from .tracking_evaluation import evaluate_tracking
        evaluation = evaluate_tracking(manifest_path, score_threshold, iou_threshold)
    else:
        evaluation = evaluate(manifest_path, score_threshold=score_threshold, iou_threshold=iou_threshold)
    require(evaluation['manifest_sha256'] == entry['manifest_sha256'], 'Scored manifest differs from checked split')
    # Revalidate listed source bytes and declarations before publishing a result.
    # This detects lasting changes; it does not lock files against concurrent edits.
    after = validate(collection_path)
    require(after == split_report, 'Collection or inputs changed during evaluation')
    report.update(status='COMPLETED', evaluation=evaluation)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--collection', type=Path, required=True)
    parser.add_argument('--manifest-id', required=True)
    parser.add_argument('--mode', choices=('detection', 'tracking'), default='detection')
    parser.add_argument('--score-threshold', type=float)
    parser.add_argument('--iou-threshold', type=float, default=.5)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args(argv)
    created = False
    try:
        require(not args.output.exists() and not args.output.is_symlink(), 'Output must be a new file')
        report = run(args.collection, args.manifest_id, args.mode, args.score_threshold, args.iou_threshold)
        encoded = json.dumps(report, indent=2, allow_nan=False)+'\n'
        require(len(encoded.encode('utf-8')) <= 32*1024**2, 'Run report exceeds 32 MiB')
        with args.output.open('x', encoding='utf-8', newline='\n') as stream:
            created = True
            stream.write(encoded)
    except (ValueError, TypeError, KeyError, OSError) as error:
        if created:
            args.output.unlink()
        parser.error(str(error))
    print(f'{report["status"]}: {args.mode}; qualification remains unqualified.')
    return 0 if report['status'] == 'COMPLETED' else 1


if __name__ == '__main__':
    raise SystemExit(main())
