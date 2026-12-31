"""Recompute rule events and tracks from an approved legacy YOLOX-S review.

Supply the review digest from the original trusted manifest, the matching
local recording and a new private output path. This exercises decision timing
and creates a browser review fixture. No model is opened. Scores, boxes and
inference measurements belong to the original run. Use a separate test profile.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sys

if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from edge.analyze import replay_frames
from edge.evaluation import (digest, local_file, read_json_snapshot, require, sha,
                             validate_trace)
from edge.media_coverage import SOURCE_CLOCK, verify
from edge.model_profiles import ASSETS, YOLOX_PROFILE
from edge.rules import Rule


def replay(video, review, review_sha256, output):
    if output.exists() or output.is_symlink():
        raise FileExistsError('Use a new output path')
    original, snapshot = read_json_snapshot(review)
    require(snapshot == sha(review_sha256), 'Review differs from the expected digest')
    trace, receipt = original['trace'], original['receipt']
    require(original['schema'] == 'intelligent-dvr.recognition-review.v1'
            and receipt['schema'] == 'intelligent-dvr.receipt.v1'
            and receipt['mode'] == 'offline-model' and trace['origin'] == 'offline-analyzer'
            and trace['inference_profile'] == YOLOX_PROFILE
            and all('decision_clock' not in part for part in (receipt, trace)),
            'Use a legacy offline YOLOX-S review')
    for key in ('camera', 'source_sha256', 'model_sha256', 'labels_sha256',
                'rules_sha256', 'rules_file_sha256', 'inference_profile', 'state',
                'stride', 'frames_read', 'fps_metadata', 'events'):
        require(trace[key] == receipt[key], f'Receipt differs from trace at {key}')
    require(len(trace['events']) <= 1000 and receipt['frames_analyzed'] == len(trace['frames'])
            and receipt.get('media_coverage') == trace.get('media_coverage'),
            'Inconsistent review coverage')
    video = local_file(video)
    require(16 <= video.stat().st_size <= 512 * 1024**2, 'Invalid video size')
    clip = dict(camera=trace['camera'], source_sha256=digest(video),
                frame_count=trace['frames_read'], fps=trace['fps_metadata'])
    labels, labels_hash = read_json_snapshot(ASSETS/'labels'/'coco80.json')
    frames, _ = validate_trace(trace, labels, labels_hash, clip)
    timeline = {}
    coverage = verify(video, clip['source_sha256'], clip['frame_count'], timeline=timeline)
    require(coverage['status'] == 'inventory-matched' and timeline,
            'A complete, aligned source timeline is required for replay')
    events, tracking = replay_frames(frames, [Rule(**r) for r in trace['rules']],
                                     trace['camera'], trace['run_id'], timeline)
    require(len(events) < 1000, 'Replay reached the event limit. Split and reanalyze the recording.')
    evidence = dict(review_sha256=snapshot, detector_rerun=False)
    for part in (trace, receipt):
        part.update(events=events, media_coverage=coverage, decision_clock=SOURCE_CLOCK,
                    decision_replay=evidence)
    trace.update(source_timing='pyav-relative-pts-v1', source_time_base=timeline['source_time_base'],
                 source_start_pts=timeline['source_start_pts'], tracking=tracking)
    receipt['tracking'] = {k: tracking[k] for k in
                           ('schema', 'method', 'tracker_sha256', 'classes', 'tracks_dropped')}
    receipt['limitations'] = [
        'Source timestamp replay of stored detections. Runtime and inference timings describe the original run.',
        'Human review required. Class dwell does not establish identity, accuracy or camera performance.',
    ]
    validate_trace(trace, labels, labels_hash, clip)
    data = json.dumps(original, allow_nan=False, indent=2).encode('utf-8') + b'\n'
    require(len(data) <= 32 * 1024**2, 'Replayed review exceeds 32 MiB')
    with output.open('xb') as stream:
        stream.write(data)
    return {**evidence, 'source_sha256': clip['source_sha256'],
            'output_sha256': hashlib.sha256(data).hexdigest(),
            'samples': len(frames), 'detections': sum(len(f['detections']) for f in frames),
            'events': [{k: e[k] for k in ('frame_index', 'seconds', 'score')} for e in events]}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--video', type=Path, required=True)
    parser.add_argument('--review', type=Path, required=True)
    parser.add_argument('--review-sha256', required=True)
    parser.add_argument('--output', type=Path, required=True)
    try:
        print(json.dumps(replay(**vars(parser.parse_args())), indent=2))
    except (ValueError, OSError, KeyError, TypeError, AttributeError) as error:
        parser.error(str(error))
