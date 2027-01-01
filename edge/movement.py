"""Body joints for each tracked person in one analyzed recording. Explicit, local and temporary.

Uses the pose model already installed with the app's movement review. Every pose is measured
inside one track's own box, so the joints belong to that track number. Anything doubtful is a
gap with a reason: a lost track, overlapping people, a small person, an unclear or jumping pose.
"""
import json
import math
from pathlib import Path
import sys
import time

from . import failures
from .failures import Failure
from .media_coverage import display_size, open_strict
from .playback_copy import PlaybackCopies, run_worker, worker

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = 'intelligent-dvr.movement.v1'
METHOD = 'track-crop-pose-v1'
MODEL = {'name': 'MediaPipe BlazePose Full', 'package': '@mediapipe/holistic 0.5.1675471629', 'license': 'Apache-2.0',
         'bytes': 6440512, 'sha256': 'e9a5c5cb17f736fafd4c2ec1da3b3d331d6edbe8a0d32395855aeb2cdfd64b9f'}
JOINTS = (11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28)  # Same 12 joints and order as kinescope.pose.v1.
RATE, INPUT = 12, 256
WINDOW_SECONDS = 10      # Limits are checked between windows; finished windows are kept.
MAX_PEOPLE = 12          # Tracks with the most samples first.
MAX_POSES = 20000
WORK_SECONDS, WALL_SECONDS = 540, 600
RESULT_BYTES = 16 * 1024**2
VISIBLE, PRESENT = .65, .5
MIN_HEIGHT = 80          # Source pixels.
OVERLAP = .3             # Shared area over the smaller box.
JUMP = .6                # Torso lengths between consecutive measured poses.
REASONS = ('lost', 'overlap', 'small', 'unclear', 'jump')


def model_path(root=ROOT):
    """The installed pose model, accepted only with its pinned fingerprint."""
    from .analyze import digest
    for folder in (root / 'dist/client/assets', root / 'node_modules/@mediapipe/holistic'):
        for path in sorted(folder.glob('pose_landmark_full*.tflite')):
            if path.is_file() and path.stat().st_size == MODEL['bytes'] and digest(path) == MODEL['sha256']:
                return path
    raise Failure('MOVEMENT_MODEL', 'The installed pose model is missing or changed')


def steps(stride, fps):
    """Frames to measure after each analyzed sample, about RATE a second, always including the sample."""
    count = min(stride, max(1, round(stride / fps * RATE)))
    return sorted({k * stride // count for k in range(count)})


def choose(trace):
    """The person tracks to measure and how many were left out."""
    seen = {}
    for frame in trace['frames']:
        for d in frame['detections']:
            if d['label'] == 'person' and type(d.get('track')) is int:
                seen[d['track']] = seen.get(d['track'], 0) + 1
    ranked = sorted((t for t in seen if seen[t] > 1), key=lambda t: (-seen[t], t))
    return sorted(ranked[:MAX_PEOPLE]), len(ranked) - len(ranked[:MAX_PEOPLE])


def boxes(trace, index):
    """Every person box at one frame as (track or None, pixels).

    Between two samples a box is interpolated only when the track is in both and its boxes touch.
    A number that leaps across the picture has most likely moved to somebody else.
    """
    stride, frames = trace['stride'], trace['frames']
    first, part = divmod(index, stride)
    here = frames[first]
    size = (here['width'], here['height']) * 2
    def people(frame):
        return [(d.get('track'), [v * s for v, s in zip(d['box'], size)]) for d in frame['detections'] if d['label'] == 'person']
    now = people(here)
    if not part:
        return now
    later = people(frames[first + 1]) if first + 1 < len(frames) else []
    ends = {track: box for track, box in later if track is not None}
    share = part / stride
    both = [(track, [a + (b - a) * share for a, b in zip(box, ends[track])]) for track, box in now if track in ends and shared(box, ends[track]) > .1]
    # Boxes seen on only one side still count as people who may be in the way.
    known = {track for track, _ in both}
    return both + [(None, box) for track, box in now + later if track is None or track not in known]


def shared(a, b):
    width = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
    height = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
    return max(0, width) * max(0, height) / max(1e-9, min(a[2] * a[3], b[2] * b[3]))


class Pose:
    def __init__(self, path):
        import cv2
        import numpy as np
        self.cv2, self.np, self.runtime = cv2, np, 'opencv-cpu ' + cv2.__version__
        cv2.setNumThreads(2)
        try:
            self.net = cv2.dnn.readNetFromTFLite(str(path))
            self.names = self.net.getUnconnectedOutLayersNames()
        except cv2.error:
            raise Failure('MOVEMENT_MODEL', 'The installed video package cannot read the pose model') from None

    def __call__(self, image, box):
        """Twelve [x, y] source pixels or None, or None when no body is clear in this box."""
        cv2, np = self.cv2, self.np
        height, width = image.shape[:2]
        side = max(box[2], box[3]) * 1.25
        left, top = box[0] + box[2] / 2 - side / 2, box[1] + box[3] / 2 - side / 2
        scale = INPUT / side
        crop = cv2.warpAffine(image, np.float32([[scale, 0, -left * scale], [0, scale, -top * scale]]), (INPUT, INPUT),
                              flags=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
        self.net.setInput(cv2.dnn.blobFromImage(crop, 1 / 255, swapRB=True))
        outputs = self.net.forward(self.names)
        marks = next((o for o in outputs if o.size == 195), None)
        present = next((o for o in outputs if o.size == 1), None)
        if marks is None or present is None:
            raise Failure('MOVEMENT_MODEL', 'Unexpected pose model output')
        if not np.isfinite(marks).all() or not float(present.ravel()[0]) >= PRESENT:
            return None
        marks = marks.reshape(39, 5)
        points = []
        for joint in JOINTS:
            x, y = left + float(marks[joint, 0]) / scale, top + float(marks[joint, 1]) / scale
            visible = 1 / (1 + math.exp(-max(-50, min(50, float(marks[joint, 3]))))) > VISIBLE
            # A limb may leave its box a little, not far enough to be somebody else's.
            inside = (0 < x < width and 0 < y < height and box[0] - .25 * box[2] <= x <= box[0] + 1.25 * box[2]
                      and box[1] - .25 * box[3] <= y <= box[1] + 1.25 * box[3])
            points.append([min(round(x), width - 1), min(round(y), height - 1)] if visible and inside else None)
        return points if points[0] and points[1] else None


def torso(points):
    """Centre of the visible shoulders and hips, and a length to compare distances with."""
    core = [points[i] for i in (0, 1, 6, 7) if points[i]]
    centre = [sum(p[k] for p in core) / len(core) for k in (0, 1)]
    hips = [points[i] for i in (6, 7) if points[i]]
    if not hips:
        return centre, 2 * math.dist(points[0], points[1])
    return centre, max(math.dist([(points[0][k] + points[1][k]) / 2 for k in (0, 1)], [sum(p[k] for p in hips) / len(hips) for k in (0, 1)]),
                       math.dist(points[0], points[1]))


def same_body(a, b):
    both = [(p, q) for p, q in zip(a, b) if p and q]
    return len(both) >= 4 and sum(math.dist(p, q) for p, q in both) / len(both) < .2 * min(torso(a)[1], torso(b)[1])


def measure(source, review, progress=lambda frames: None, *, pose=None, max_poses=MAX_POSES, work_seconds=WORK_SECONDS):
    """Follow every chosen track through the recording and return the movement record."""
    import numpy as np
    import av
    from .analyze import digest
    from .evaluation import local_file
    source = local_file(source)
    receipt, trace = review['receipt'], review['trace']
    source_sha = digest(source)
    if source_sha != trace['source_sha256']:
        raise Failure('MOVEMENT_SOURCE', 'The recording differs from the analyzed one')
    if not trace.get('tracking'):
        raise Failure('MOVEMENT_TRACKS', 'These results hold no tracks')
    chosen, omitted = choose(trace)
    if not chosen:
        raise Failure('MOVEMENT_PEOPLE', 'No person was tracked')
    pose = pose or Pose(model_path())
    samples, stride = trace['frames'], trace['stride']
    size, offsets = (samples[0]['width'], samples[0]['height']), set(steps(stride, trace['fps_metadata']))
    final = samples[-1]['frame_index']
    rows = {track: [] for track in chosen}   # One entry per measured moment: joints, a reason, or None when out of view.
    last = {}
    seen = {track: [i for i, f in enumerate(samples) if any(d.get('track') == track for d in f['detections'])] for track in chosen}
    spans = {track: (at[0] * stride, at[-1] * stride) for track, at in seen.items()}
    seconds, poses, stopped, origin = [], 0, None, None
    window, began = 0, time.monotonic()
    with source.open('rb') as data, open_strict(av, data) as container:
        video = container.streams.video[0]
        video.codec_context.thread_count = 2
        def pictures():
            for packet in container.demux(video):
                if packet.is_corrupt:
                    raise av.error.InvalidDataError(0, 'Damaged packet')
                yield from packet.decode()
        index = -1
        try:
            for index, frame in enumerate(pictures()):
                if index > final:
                    break
                if frame.is_corrupt or frame.pts is None:
                    raise av.error.InvalidDataError(0, 'Damaged picture')
                origin = frame.pts if origin is None else origin
                if index % stride not in offsets:
                    continue
                at = float((frame.pts - origin) * frame.time_base)
                if at >= (window + 1) * WINDOW_SECONDS:
                    window = int(at // WINDOW_SECONDS)
                    if poses >= max_poses or time.monotonic() - began > work_seconds:
                        stopped = 'limit'
                        break
                sample = samples[index // stride]
                if (display_size(frame) != size or (sample['width'], sample['height']) != size or (seconds and at <= seconds[-1])
                        or (index % stride == 0 and 'source_pts' in sample and sample['source_pts'] != frame.pts)):
                    raise Failure('MOVEMENT_SOURCE', 'The recording does not match its analyzed frames')
                seconds.append(at)
                found, people, image = {}, boxes(trace, index), None
                for track in chosen:
                    if not spans[track][0] <= index <= spans[track][1]:
                        found[track] = None
                        continue
                    mine = next((i for i, (t, _) in enumerate(people) if t == track), None)
                    if mine is None:
                        found[track] = 'lost'
                        continue
                    box = people[mine][1]
                    if box[3] < MIN_HEIGHT:
                        found[track] = 'small'
                    elif any(i != mine and shared(box, other) > OVERLAP for i, (_, other) in enumerate(people)):
                        found[track] = 'overlap'
                    else:
                        if image is None:
                            image = frame.to_ndarray(format='bgr24')
                            turns = round(getattr(frame, 'rotation', 0) / 90) % 4
                            if turns:
                                image = np.ascontiguousarray(np.rot90(image, turns))
                        found[track] = pose(image, box) or 'unclear'
                        poses += 1
                bodies = [t for t in chosen if isinstance(found[t], list)]
                doubled = {t for i, a in enumerate(bodies) for b in bodies[i + 1:] if same_body(found[a], found[b]) for t in (a, b)}
                for track in chosen:
                    value = 'overlap' if track in doubled else found[track]
                    if isinstance(value, list):
                        centre, length = torso(value)
                        before = last.get(track)
                        last[track] = (centre, length, len(seconds) - 1)
                        if before and before[2] == len(seconds) - 2 and math.dist(centre, before[0]) > JUMP * max(length, before[1]):
                            value = 'jump'
                    rows[track].append(value)
                progress(index + 1)
        except av.error.FFmpegError:
            stopped = 'damaged'
    if not seconds:
        raise Failure('MOVEMENT_SOURCE', 'No pictures could be read')
    if stopped is None and index < final:
        stopped = 'ended-early'
    if digest(source) != source_sha:
        raise Failure('MOVEMENT_SOURCE', 'The recording changed while it was read')
    tracks = []
    for track in chosen:
        gaps = []
        for i, value in enumerate(rows[track]):
            if isinstance(value, str):
                if gaps and gaps[-1]['reason'] == value and gaps[-1]['last'] == i - 1:
                    gaps[-1]['last'] = i
                else:
                    gaps.append({'reason': value, 'first': i, 'last': i})
        tracks.append({'track': track, 'joints': [v if isinstance(v, list) else None for v in rows[track]], 'gaps': gaps})
    return {'schema': SCHEMA, 'method': METHOD, 'qualification': 'HOLD', 'review_required': True,
            'source_sha256': source_sha, 'run_id': trace['run_id'],
            'tracker_sha256': receipt['tracking']['tracker_sha256'],
            'model': MODEL, 'runtime': pose.runtime,
            'width': size[0], 'height': size[1], 'seconds': seconds, 'stopped': stopped,
            'poses': poses, 'tracks': tracks, 'tracks_omitted': omitted,
            'settings': {'samples_per_second': RATE, 'window_seconds': WINDOW_SECONDS, 'visibility': VISIBLE, 'minimum_height_pixels': MIN_HEIGHT,
                         'overlap_share': OVERLAP, 'jump_torso_lengths': JUMP},
            'limitations': ['Estimated joints in one camera view. Accuracy is unmeasured; each interval needs human review.',
                            'A track number follows one box. After people overlap, a number can continue on the other person.',
                            'The model card covers one person within about 4 meters and lists surveillance and identity recognition as out of scope.',
                            'Movement does not show identity, emotion, intent or health.']}


@worker(failures.MOVEMENT, file_bytes=RESULT_BYTES)
def work(directory, arguments, progress):
    review = json.loads(Path(arguments['review']).read_text(encoding='utf-8'))
    return measure(arguments['source'], review, progress, work_seconds=min(WORK_SECONDS, arguments.get('work_seconds', WORK_SECONDS)))


class MovementRuns(PlaybackCopies):
    """One measurement at a time. The record is small, so it is returned with the status."""
    module, codes = 'edge.movement', failures.MOVEMENT
    folder_prefix, disk_bytes, artifact = 'intelligent-dvr-movement-', 2 * RESULT_BYTES, None
    texts = {
        'busy': 'Movement is being measured for another recording. Wait for it or cancel it first.',
        'disk': 'Measuring movement needs about 100 MiB of free disk space. Free some space, then retry.',
        'cancelled': 'Measurement cancelled. The recording and its results are unchanged.',
        'time': 'Measuring movement took longer than ten minutes. Analyze a shorter part of the recording.',
        'failed': 'Movement could not be measured. Analyze the recording again, then retry.',
        'missing': 'Movement has not been measured for this recording.',
    }

    def __init__(self, **options):
        super().__init__(**{'wall_seconds': WALL_SECONDS, **options})
        self.version = None

    def start(self, key, source, expected_sha=None, *, review):
        with self.lock:
            if not self.running:
                # A saved backup keeps its key when it is analyzed again. Its old tracks no longer apply.
                found = Path(review).stat()
                version = (found.st_ino, found.st_mtime_ns, found.st_size)
                if version != self.version:
                    self._discard()
                self.version = version
            return super().start(key, source, expected_sha, review=review)

    def accept(self, record, expected_sha):
        if record['schema'] != SCHEMA or (expected_sha is not None and record['source_sha256'] != expected_sha):
            raise ValueError('Unexpected movement record')
        return len(record['seconds'])


if __name__ == '__main__':
    run_worker(work, sys.argv[1])
