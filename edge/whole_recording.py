"""Analyze a long recording in bounded parts. Explicit, local and resumable.

The recording is never re-encoded. Each part is a copy of whole groups of pictures, cut
where the file itself allows a clean start, so every picture keeps its own time. Each part
is then analyzed as an ordinary recording under the ordinary limits, and its result is kept
so that a cancelled or interrupted run continues with the parts that are still missing.
Joining the parts into one timeline happens in the browser (src/recording-parts.mjs).
"""
import contextlib
from fractions import Fraction
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time

from . import failures
from .failures import Failure, failing
from .fileops import replace, sync_directory
from .playback_copy import ROOT, run_worker, worker

SCHEMA = 'intelligent-dvr.whole-recording.v1'
SCHEMA_MOVEMENT = 'intelligent-dvr.whole-recording.v2'  # The same, and a part may say whether its movement was measured.
METHOD = 'keyframe-parts-v1'
GIB = 1024**3
# Per-part limits stay those of one ordinary analysis (6,000 frames, 512 MiB, 300 s).
LIMITS = {'recording_bytes': 8 * GIB, 'parts': 80, 'part_frames': 4500, 'part_file_frames': 6000,
          'part_bytes': 480 * 1024**2, 'lead_seconds': [2, 30], 'saved_runs': 8,
          # Movement of tracked people, when asked for, is measured part by part inside this much work for one recording.
          'movement_seconds': 3600}
PLAN_SECONDS, CUT_SECONDS, MOVEMENT_SECONDS = 1800, 600, 600
FORMATS = {'.mp4': 'mp4', '.m4v': 'mp4', '.mov': 'mov', '.mkv': 'matroska', '.webm': 'webm', '.avi': 'avi',
           '.ts': 'mpegts', '.m2ts': 'mpegts', '.mts': 'mpegts'}
REASONS = {
    'NO_CUT_POINT': 'the file has no clean place to cut within one part',
    'PART_TOO_LARGE': 'this stretch is larger than one part may be',
    'OVERALL_LIMIT': 'past the overall limit for one run',
}


def lead_wanted(rules):
    """Seconds of recording to replay before a part, so a rule or a track that began earlier is
    seen the same way at the start of the part as it would be in one pass."""
    low, high = LIMITS['lead_seconds']
    need = max((rule.get('dwell', 0) + rule.get('max_gap', 2) for rule in rules), default=0) + 1
    return float(min(high, max(low, need)))


def read_packets(av, container, video, limit, progress):
    """Video packets in file order: presentation time, whether a picture can start there, and size."""
    rows, more = [], False
    for packet in container.demux(video):
        if packet.size == 0 and packet.pts is None:
            continue  # End-of-stream marker.
        if packet.is_corrupt:
            raise Failure('WHOLE_SOURCE', 'Damaged packet')
        if type(packet.pts) is not int or type(packet.dts) is not int:
            raise Failure('WHOLE_TIMING', 'A picture has no time')
        if len(rows) == limit:
            more = True
            break
        rows.append((packet.pts, bool(packet.is_keyframe), packet.size, packet.duration or 0))
        progress(len(rows))
    return rows, more


def cut_points(rows):
    """Positions where everything before is shown earlier and everything from there on is shown
    no earlier, and a picture can start. Cutting there loses and reorders nothing."""
    count, points = len(rows), []
    after = [0] * (count + 1)
    after[count] = float('inf')
    for i in range(count - 1, -1, -1):
        after[i] = min(after[i + 1], rows[i][0])
    before = float('-inf')
    for i, (pts, key, _, _) in enumerate(rows):
        if key and before < pts and after[i] == pts:
            points.append(i)
        before = max(before, pts)
    return points


def plan(source, *, lead_seconds, progress=lambda frames: None, limits=LIMITS):
    """Read the whole file once, without decoding, and decide where its parts begin and end."""
    import av
    from .evaluation import local_file
    from .media_coverage import open_strict
    source = local_file(source)
    size = source.stat().st_size
    if not 0 < size <= limits['recording_bytes']:
        raise Failure('WHOLE_SIZE', 'Recording size bound')
    digest = hashlib.sha256()
    with source.open('rb') as data:
        for block in iter(lambda: data.read(1024 * 1024), b''):
            digest.update(block)
        data.seek(0)
        with failing(lambda error: 'WHOLE_SOURCE' if isinstance(error, av.error.FFmpegError) else None), \
                open_strict(av, data) as container:
            if len(container.streams.video) != 1:
                raise Failure('WHOLE_SOURCE', 'Expected one video track')
            video = container.streams.video[0]
            base = video.time_base
            described = {'container': container.format.name, 'codec': video.codec_context.name}
            rows, more = read_packets(av, container, video, limits['parts'] * limits['part_frames'], progress)
    if not rows:
        raise Failure('WHOLE_SOURCE', 'No pictures')
    order = sorted(row[0] for row in rows)
    if any(a == b for a, b in zip(order, order[1:])):
        raise Failure('WHOLE_TIMING', 'Two pictures share one time')
    points = cut_points(rows)
    if not points or points[0] != 0:
        raise Failure('WHOLE_SOURCE', 'The recording does not start with a whole picture')
    # At a cut point the file position equals the presentation position.
    start = rows[0][0]
    seconds = lambda position: float((order[position] - start) * base) if position < len(rows) else None
    last = max(rows, key=lambda row: row[0])
    end_seconds = float((last[0] + (last[3] or (order[-1] - order[-2] if len(order) > 1 else 0)) - start) * base)
    sizes = [0]
    for row in rows:
        sizes.append(sizes[-1] + row[2])
    stops = points + [len(rows)] if not more else points  # Never end a part inside an unread group.
    parts, first = [], 0
    while first < stops[-1] and len(parts) < limits['parts']:
        reach = [p for p in stops if first < p <= first + limits['part_frames'] and sizes[p] - sizes[first] <= limits['part_bytes']]
        if not reach:
            end = next(p for p in stops if p > first)
            reason = 'NO_CUT_POINT' if end - first > limits['part_frames'] else 'PART_TOO_LARGE'
            parts.append({'index': len(parts), 'state': 'skipped', 'reason': reason, 'first_frame': first, 'end_frame': end,
                          'lead_frame': first})
            first = end
            continue
        end = reach[-1]
        # Replay a little of what came before, from a clean start, unless nothing was measured there.
        lead = first
        if parts and parts[-1]['state'] != 'skipped':
            fits = [p for p in points if p <= first and end - p <= limits['part_file_frames']
                    and sizes[end] - sizes[p] <= limits['part_bytes']]
            enough = [p for p in fits if seconds(first) - seconds(p) >= lead_seconds]
            lead = enough[-1] if enough else fits[0] if fits else first
        parts.append({'index': len(parts), 'state': 'planned', 'first_frame': first, 'end_frame': end, 'lead_frame': lead,
                      'lead_pts': order[lead], 'end_pts': order[end] if end < len(rows) else None})
        first = end
    for part in parts:
        part['start_seconds'] = seconds(part['first_frame'])
        part['end_seconds'] = seconds(part['end_frame']) if part['end_frame'] < len(rows) else end_seconds
        part['offset_seconds'] = seconds(part['lead_frame'])
        part['lead_seconds'] = part['start_seconds'] - part['offset_seconds']
    covered = parts[-1]['end_frame']
    return {'parent': {'sha256': digest.hexdigest(), 'bytes': size, **described, 'frames_read': len(rows),
                       'time_base': [base.numerator, base.denominator], 'start_pts': start,
                       # The end of the recording is known only when every picture was read.
                       'duration_seconds': None if more else end_seconds,
                       'planned_until_seconds': parts[-1]['end_seconds'],
                       'complete': not more and covered == len(rows)},
            'lead_seconds_wanted': lead_seconds, 'parts': parts}


def cut(source, output, *, lead_pts, end_pts, frames, parent_sha=None, progress=lambda frames: None):
    """Copy the packets of one part into a new file of the same kind and prove their times are unchanged."""
    import av
    from .analyze import digest
    from .evaluation import local_file
    from .media_coverage import open_strict
    source, output = local_file(source), Path(output)
    fmt = FORMATS.get(source.suffix.lower())
    if fmt is None:
        raise Failure('WHOLE_SOURCE', 'Unsupported container')
    inside = lambda pts: pts >= lead_pts and (end_pts is None or pts < end_pts)

    def packets(container, video, seek):
        if seek:
            container.seek(lead_pts, stream=video, backward=True, any_frame=False)
        started = False
        for packet in container.demux(video):
            if packet.size == 0 and packet.pts is None:
                continue
            if packet.is_corrupt or type(packet.pts) is not int or type(packet.dts) is not int:
                raise Failure('WHOLE_SOURCE', 'Damaged packet')
            if not started:
                if packet.pts < lead_pts:
                    continue
                if packet.pts != lead_pts or not packet.is_keyframe:
                    raise LookupError('The seek landed after the start of the part')
                started = True
            if not inside(packet.pts):
                return
            yield packet

    def attempt(seek):
        kept = []
        with source.open('rb') as data, output.open('wb') as sink:
            with failing(lambda error: 'WHOLE_SOURCE' if isinstance(error, av.error.FFmpegError) else None), \
                    open_strict(av, data) as parent:
                video = parent.streams.video[0]
                with av.open(sink, 'w', format=fmt) as part:
                    stream = part.add_stream_from_template(video)
                    for packet in packets(parent, video, seek):
                        kept.append(Fraction(packet.pts - lead_pts) * video.time_base)
                        packet.pts -= lead_pts
                        packet.dts -= lead_pts
                        packet.stream = stream
                        part.mux(packet)
                        progress(len(kept))
                        if len(kept) > frames:
                            raise Failure('WHOLE_SOURCE', 'The recording changed since it was planned')
            sink.flush()
            os.fsync(sink.fileno())
        return kept

    try:
        kept = attempt(True)
        if len(kept) != frames:
            raise LookupError('The seek missed part of the recording')
    except (LookupError, av.error.FFmpegError):
        kept = attempt(False)  # Some files cannot seek exactly. Read from the start instead.
    if len(kept) != frames:
        raise Failure('WHOLE_SOURCE', 'The recording changed since it was planned')
    # Read the finished part back: every picture must sit exactly as far from the first as in the original.
    with av.open(str(output)) as check:
        track = check.streams.video[0]
        times = sorted(Fraction(p.pts) * track.time_base for p in check.demux(track) if p.size and p.pts is not None)
    kept.sort()
    if len(times) != len(kept) or any(t - times[0] != k for t, k in zip(times, kept)):
        raise Failure('WHOLE_TIMING', 'The part did not keep every frame time')
    return {'part_sha256': digest(output), 'part_bytes': output.stat().st_size, 'frames': frames,
            'timing': 'same-relative-pts', 'audio': 'not-copied', 'pictures': 'copied-not-re-encoded',
            'made_with': {'tool': 'PyAV ' + av.__version__, 'container': fmt}}


@worker(failures.WHOLE, file_bytes=64 * 1024**2)
def plan_work(directory, arguments, progress):
    return plan(arguments['source'], lead_seconds=arguments['lead_seconds'], progress=progress,
                limits={**LIMITS, **arguments.get('limits', {})})


@worker(failures.WHOLE, file_bytes=512 * 1024**2)
def cut_work(directory, arguments, progress):
    return cut(arguments['source'], arguments['output'], lead_pts=arguments['lead_pts'], end_pts=arguments['end_pts'],
               frames=arguments['frames'], progress=progress)



class Cancelled(Exception):
    pass


class Stopped(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


# Why a part has no movement although nothing went wrong: nobody was tracked in it, or nobody was seen often enough to follow.
NOTHING_TO_MEASURE = ('no-people', 'too-brief')


def movement_counts(manifest):
    """How many parts have movement, and how many were asked for and have none.
    A finished part that was asked for movement and has no answer yet (the run was cancelled or interrupted
    while measuring it) is still owed, so it counts as left out until a later run measures it."""
    asked = bool(manifest.get('movement'))
    rows = [(part, part.get('movement') or {}) for part in manifest['parts']]
    return {'movement_measured': sum(m.get('state') == 'completed' for _, m in rows),
            'movement_left_out': sum((m.get('state') in ('failed', 'skipped') and m.get('reason') not in NOTHING_TO_MEASURE)
                                     or (asked and part['state'] == 'completed' and not m) for part, m in rows)}


def nothing_to_measure(trace):
    """Why a part's movement cannot be measured at all, or None when some person track can be followed.
    Nobody to follow is not the same as nobody there: a person seen in one picture only cannot be followed,
    and the page names that track as not measured instead of leaving it out."""
    from . import movement
    if movement.choose(trace)[0]:
        return None
    people = any(d['label'] == 'person' and type(d.get('track')) is int for frame in trace['frames'] for d in frame['detections'])
    return 'too-brief' if people else 'no-people'


def now():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


def write_json(path, value):
    path = Path(path)
    fd, name = tempfile.mkstemp(prefix='.dvr-write-', suffix='.tmp', dir=path.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as stream:
            json.dump(value, stream, allow_nan=False)
            stream.flush()
            os.fsync(stream.fileno())
        replace(name, path)
        sync_directory(path.parent)
    finally:
        Path(name).unlink(missing_ok=True)


KEY = re.compile('[a-f0-9]{32}')
TEXTS = {
    'busy': 'A whole recording is already being analyzed. Wait for it or cancel it first.',
    'selection': 'Choose a listed recording, model and rule set.',
    'cancelled': 'Cancelled. Finished parts are kept, so the run can continue later.',
    'failed': 'The recording could not be divided into parts. Export it again from the DVR as MP4, then retry.',
    'time': 'Reading the recording took too long. Export a shorter part from the DVR.',
    'changed': 'The recording changed while it was being analyzed. Nothing more was accepted; start again.',
    'disk': 'There is not enough free disk space for one part of the recording (about 1.2 GiB). Free some space, then retry.',
    'missing': 'This saved run is no longer here.',
}


class WholeRuns:
    """One whole-recording run at a time, started explicitly. It borrows the single analysis slot for
    each part, so nothing else is analyzed meanwhile. Finished parts are kept in a private folder."""

    def __init__(self, jobs, directory=None, *, process_factory=subprocess.Popen, limits=None):
        self.jobs, self.process_factory = jobs, process_factory
        self.limits = {**LIMITS, **(limits or {})}
        self.temporary = None
        if directory is None:  # Kept only while the service runs.
            self.temporary = tempfile.TemporaryDirectory(prefix='intelligent-dvr-whole-', ignore_cleanup_errors=True)
            directory = self.temporary.name
        self.directory = Path(directory).absolute()
        if self.directory.is_symlink():
            raise ValueError('Whole-recording storage cannot be a symlink')
        self.directory.mkdir(mode=0o700, exist_ok=True)
        self.lock = threading.RLock()
        self.stop, self.thread, self.run, self.choices = threading.Event(), None, None, {}
        for work in self.directory.glob('run-*/work'):  # Parts left by an interrupted run; their results were never accepted.
            shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(self.directory / 'plan', ignore_errors=True)
        for cache in self.directory.glob('run-*/work-model.onnx'):
            cache.unlink(missing_ok=True)

    @property
    def running(self):
        with self.lock:
            return bool(self.run and self.run['state'] == 'running')

    def error(self, code, message, status=409):
        from .local_service import JobError
        return JobError(code, message, status)

    def list_recordings(self):
        """Recordings in the configured folder up to the overall size limit. Names and sizes only."""
        from .local_service import regular, signature
        choices = {}
        with os.scandir(self.jobs.recordings) as entries:
            for entry in sorted(entries, key=lambda e: e.name)[:1000]:
                path = self.jobs.recordings / entry.name
                if len(entry.name) > 160 or path.suffix.lower() not in FORMATS:
                    continue
                try:
                    regular(path, self.limits['recording_bytes'])
                    sig = signature(path.stat())
                except (OSError, ValueError):
                    continue
                choices[hashlib.sha256((entry.name + repr(sig)).encode()).hexdigest()[:32]] = (path, sig)
                if len(choices) == 200:
                    break
        with self.lock:
            self.choices = choices
        return [{'id': key, 'name': path.name, 'bytes': sig[2]} for key, (path, sig) in choices.items()]

    def available(self):
        return {'recordings': self.list_recordings(), 'limits': self.limits, 'run': self.snapshot(), 'saved': self.saved(),
                'retention': 'until-service-exit' if self.temporary else 'private-local-folder'}

    def snapshot(self):
        with self.lock:
            return json.loads(json.dumps(self.run)) if self.run else None

    # Saved runs -------------------------------------------------------------------------------
    def _folder(self, key):
        if not isinstance(key, str) or not KEY.fullmatch(key):
            raise self.error('NOT_FOUND', TEXTS['missing'], 404)
        return self.directory / ('run-' + key)

    def _load(self, key):
        from .evaluation import read_json
        try:
            manifest = read_json(self._folder(key) / 'manifest.json', 1024**2)
        except (OSError, ValueError):
            return None
        return manifest if isinstance(manifest, dict) and manifest.get('schema') in (SCHEMA, SCHEMA_MOVEMENT) and manifest.get('key') == key \
            and isinstance(manifest.get('parts'), list) and len(manifest['parts']) <= self.limits['parts'] else None

    def manifest(self, key):
        manifest = self._load(key)
        if manifest is None:
            raise self.error('NOT_FOUND', TEXTS['missing'], 404)
        return manifest

    def saved(self):
        rows = []
        for folder in sorted(self.directory.glob('run-*')):
            manifest = self._load(folder.name[4:]) if KEY.fullmatch(folder.name[4:]) else None
            if manifest is None:
                continue
            states = [part['state'] for part in manifest['parts']]
            rows.append({'id': manifest['key'], 'recording': manifest['parent']['name'], 'bytes': manifest['parent']['bytes'],
                         'model': manifest['analysis']['model']['name'], 'rules': manifest['analysis']['rules']['name'],
                         'model_id': manifest['analysis']['model']['id'], 'rules_id': manifest['analysis']['rules']['id'],
                         'parts': len(states), 'parts_completed': states.count('completed'), 'parts_failed': states.count('failed'),
                         'parts_skipped': states.count('skipped'), 'finished': 'planned' not in states,
                         'movement': bool(manifest.get('movement')), **movement_counts(manifest),
                         'updated_at': manifest['updated_at']})
        return sorted(rows, key=lambda row: row['updated_at'], reverse=True)

    def open_part(self, key, index):
        from .local_service import regular
        manifest = self.manifest(key)
        if not 0 <= index < len(manifest['parts']) or manifest['parts'][index]['state'] != 'completed':
            raise self.error('NOT_FOUND', 'This part has no result.', 404)
        return regular(self._folder(key) / f'part-{index:04d}.json', 32 * 1024**2).open('rb')

    def open_movement(self, key, index):
        from .local_service import regular
        manifest = self.manifest(key)
        if not 0 <= index < len(manifest['parts']) or (manifest['parts'][index].get('movement') or {}).get('state') != 'completed':
            raise self.error('NOT_FOUND', 'Movement was not measured for this part.', 404)
        return regular(self._folder(key) / f'movement-{index:04d}.json', 32 * 1024**2).open('rb')

    def source_path(self, key):
        """(path, fingerprint) of the original recording, only while it is unchanged."""
        from .local_service import regular
        parent = self.manifest(key)['parent']
        if Path(str(parent['name'])).name != parent['name']:
            raise self.error('NOT_FOUND', TEXTS['missing'], 404)
        path = self.jobs.recordings / parent['name']
        try:
            regular(path, self.limits['recording_bytes'])
            info = path.stat()
        except (OSError, ValueError):
            raise self.error('SOURCE_GONE', 'The recording is no longer in the recordings folder. Choose the original file to view it.', 404) from None
        if [info.st_size, info.st_mtime_ns] != parent['signature']:
            raise self.error('SOURCE_CHANGED', 'The recording changed since it was analyzed. Choose the original file to view it.', 409)
        return path, parent['sha256']

    def open_source(self, key):
        """The original recording, when it is also small enough to hand to the page in one piece."""
        from .local_service import VIDEO_BYTES, content_type, signature
        path, _ = self.source_path(key)
        info = path.stat()
        if info.st_size > VIDEO_BYTES:
            raise self.error('SOURCE_LARGE', 'This recording is too large to open from here. Choose the original file to view it.', 413)
        stream = path.open('rb')
        if signature(os.fstat(stream.fileno()))[2:] != (info.st_size, info.st_mtime_ns):
            stream.close()
            raise self.error('SOURCE_CHANGED', 'The recording changed since it was analyzed. Choose the original file to view it.', 409)
        return stream, content_type(path)

    def forget(self, key):
        with self.lock:
            if self.running and self.run.get('saved') == key:
                raise self.error('BUSY', 'Cancel the run before removing it.')
            self.manifest(key)
            shutil.rmtree(self._folder(key))
        return {'saved': self.saved()}

    # One run ----------------------------------------------------------------------------------
    def start(self, request):
        from .local_service import signature
        jobs = self.jobs
        if (not isinstance(request, dict) or not {'recording', 'model', 'rules'} <= set(request) <= {'recording', 'model', 'rules', 'movement'}
                or any(not isinstance(request[k], str) for k in ('recording', 'model', 'rules')) or type(request.get('movement', False)) is not bool):
            raise self.error('SELECTION', TEXTS['selection'], 400)
        with self.lock:
            if self.running:
                raise self.error('BUSY', TEXTS['busy'])
            if request['recording'] not in self.choices:
                self.list_recordings()
            try:
                path, sig = self.choices[request['recording']]
                model, rules = jobs.catalog['models'][request['model']], jobs.catalog['rules'][request['rules']]
                if not set(rules['classes']) <= set(model['classes']) or signature(path.stat()) != sig:
                    raise KeyError('incompatible')
            except (KeyError, OSError):
                raise self.error('SELECTION', 'Selection is unavailable or incompatible. Refresh the choices.', 400) from None
            if shutil.disk_usage(self.directory).free < 1280 * 1024**2:
                raise self.error('DISK', TEXTS['disk'], 507)
            jobs.claim(self)  # Refuses while anything else is analyzing, recording or copying.
            self.stop = threading.Event()
            self.run = {'state': 'running', 'phase': 'planning', 'recording': path.name, 'model': model['name'], 'rules': rules['name'],
                        'saved': None, 'parts': 0, 'parts_completed': 0, 'parts_failed': 0, 'parts_skipped': 0, 'parts_reused': 0,
                        'movement': bool(request.get('movement')), 'movement_measured': 0, 'movement_left_out': 0,
                        'part': None, 'frames': 0, 'elapsed_seconds': 0, 'error': None}
            self.thread = threading.Thread(target=self._work, args=(path, sig, request, model, rules), daemon=True)
            self.thread.start()
            return self.snapshot()

    def cancel(self):
        with self.lock:
            if not self.run:
                raise self.error('NOT_FOUND', 'No whole recording is being analyzed.', 404)
            thread = self.thread
            if self.run['state'] == 'running':
                self.stop.set()
                self.run['phase'] = 'cancelling'
        if thread:
            thread.join(timeout=15)
        return self.snapshot()

    def _set(self, **values):
        with self.lock:
            self.run.update(values)

    def _child(self, kind, folder, arguments, seconds, *, module='edge.whole_recording', codes=failures.WHOLE, failed=None):
        """Run one bounded child and return its record."""
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(mode=0o700, parents=True)
        (folder / 'args.json').write_text(json.dumps(arguments), encoding='utf-8')
        began, process = time.monotonic(), None
        try:
            process = self.process_factory([sys.executable, '-m', module, *([kind] if kind else []), str(folder)], cwd=ROOT,
                stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                env={**os.environ, 'DVR_COPY_PARENT_PID': str(os.getpid())})
            while process.poll() is None:
                if self.stop.wait(.1):
                    raise Cancelled()
                if time.monotonic() - began > seconds:
                    raise Stopped('TIME_LIMIT', TEXTS['time'])
                with contextlib.suppress(OSError, ValueError, KeyError, TypeError):
                    self._set(frames=int(json.loads((folder / 'progress.json').read_text(encoding='utf-8'))['frames']))
            if process.returncode != 0:
                code = failures.read(folder, codes) or failures.exit_cause(process.returncode)
                raise Stopped(code or 'FAILED', codes.get(code, failed or TEXTS['failed']))
            return json.loads((folder / 'record.json').read_text(encoding='utf-8'))
        finally:
            if process:
                if process.poll() is None:
                    process.kill()
                process.wait()
                if getattr(process, 'stdin', None):
                    process.stdin.close()

    def _unchanged(self, path, sig):
        from .local_service import signature
        try:
            same = signature(path.stat()) == sig
        except OSError:
            same = False
        if not same:
            raise Stopped('SOURCE_CHANGED', TEXTS['changed'])

    def _work(self, path, sig, request, model, rules):
        from .evaluation import read_json
        began, outcome, folder = time.monotonic(), {}, None
        tick = lambda: self._set(elapsed_seconds=round(time.monotonic() - began, 1))
        try:
            rule_list = read_json(rules['path'], 64 * 1024)
            lead = lead_wanted(rule_list)
            limits = {k: self.limits[k] for k in ('recording_bytes', 'parts', 'part_frames', 'part_file_frames', 'part_bytes')}
            planned = self._child('plan', self.directory / 'plan', {'source': str(path), 'lead_seconds': lead, 'limits': limits}, PLAN_SECONDS)
            shutil.rmtree(self.directory / 'plan', ignore_errors=True)
            self._unchanged(path, sig)
            settings = {'method': METHOD, 'parent': planned['parent']['sha256'], 'model': model['sha256'], 'labels': model['labels_sha256'],
                        'rules': rules['sha256'], 'limits': limits, 'lead': lead}
            key = hashlib.sha256(json.dumps(settings, sort_keys=True).encode()).hexdigest()[:32]
            folder = self._folder(key)
            manifest = self._load(key)
            fresh = {'schema': SCHEMA, 'method': METHOD, 'key': key, 'created_at': now(), 'updated_at': now(),
                     'parent': {'name': path.name, 'signature': [sig[2], sig[3]], **planned['parent']},
                     'analysis': {'model': {k: model[k] for k in ('id', 'name', 'sha256', 'labels_sha256')},
                                  'rules': {k: rules[k] for k in ('id', 'name', 'sha256')}, 'camera': 'local-recording'},
                     'limits': limits, 'lead_seconds_wanted': lead, 'parts': planned['parts'],
                     'use': 'Each part is a copy of whole groups of pictures from the recording, analyzed on its own. '
                            'Results belong to the recording named here; the parts themselves are not kept.'}
            plan_of = lambda parts: [{k: part.get(k) for k in ('index', 'first_frame', 'end_frame', 'lead_frame', 'lead_pts', 'end_pts')} for part in parts]
            if manifest is None or plan_of(manifest['parts']) != plan_of(planned['parts']):
                self._prune(key)
                shutil.rmtree(folder, ignore_errors=True)
                folder.mkdir(mode=0o700)
                manifest = fresh
            else:  # Same recording, model, rules and plan: keep what is finished, try the rest again.
                manifest['parent'].update(name=path.name, signature=[sig[2], sig[3]])
                for part in manifest['parts']:
                    if part['state'] == 'failed':
                        part.update(state='planned', error=None)
                    # Movement that failed or ran out of budget before is tried again when it is asked for again.
                    if request.get('movement') and (part.get('movement') or {}).get('state') in ('failed', 'skipped') and part['movement'].get('reason') not in NOTHING_TO_MEASURE:
                        part.pop('movement')
            wanted = bool(request.get('movement'))
            if wanted:
                # The budget is for one run. A later Continue starts it again for the parts still owed.
                manifest['movement'] = {'method': 'track-crop-pose-v1', 'budget_seconds': self.limits['movement_seconds'], 'used_seconds': 0}
                manifest['schema'] = SCHEMA_MOVEMENT  # Parts may now carry movement, which the first version does not describe.
            def save():
                manifest['updated_at'] = now()
                write_json(folder / 'manifest.json', manifest)
                states = [part['state'] for part in manifest['parts']]
                self._set(saved=key, parts=len(states), parts_completed=states.count('completed'),
                          parts_failed=states.count('failed'), parts_skipped=states.count('skipped'), **movement_counts(manifest))
            save()
            self._set(parts_reused=sum(part['state'] == 'completed' for part in manifest['parts']))
            for part in manifest['parts']:
                owed = wanted and part['state'] in ('planned', 'completed') and 'movement' not in part
                if part['state'] != 'planned' and not owed:
                    continue
                tick()
                self._set(part=part['index'], frames=0)
                before = json.dumps(part, sort_keys=True)
                try:
                    self._part(folder, path, sig, request, part, tick, manifest.get('movement') if wanted else None, save)
                finally:
                    shutil.rmtree(folder / 'work', ignore_errors=True)
                    if json.dumps(part, sort_keys=True) != before:
                        save()
            outcome = {'state': 'completed', 'phase': 'completed', 'part': None}
        except Cancelled:
            outcome = {'state': 'cancelled', 'phase': 'cancelled', 'error': {'code': 'CANCELLED', 'message': TEXTS['cancelled']}}
        except Stopped as error:
            outcome = {'state': 'failed', 'phase': 'failed', 'error': {'code': error.code, 'message': str(error)}}
        except Exception as error:
            code = getattr(error, 'code', None)
            outcome = {'state': 'failed', 'phase': 'failed', 'error': {'code': code if isinstance(code, str) else 'FAILED',
                       'message': str(error) if isinstance(code, str) else TEXTS['failed']}}
        finally:
            shutil.rmtree(self.directory / 'plan', ignore_errors=True)
            if folder:
                shutil.rmtree(folder / 'work', ignore_errors=True)
            self.jobs.discard_managed_result(self)
            self.jobs.release(self)
            self._set(**outcome, elapsed_seconds=round(time.monotonic() - began, 1))

    def _part(self, folder, path, sig, request, part, tick, budget=None, saved=lambda: None):
        """Cut one part, analyze it as an ordinary recording and keep its result. A part that fails
        is recorded as not measured and the run goes on."""
        from .evaluation import read_json
        from .local_service import JobError, TERMINAL
        work, jobs = folder / 'work', self.jobs
        output = work / f'part{path.suffix.lower()}'
        frames = part['end_frame'] - part['lead_frame']
        try:
            self._set(phase='cutting')
            record = self._child('cut', work, {'source': str(path), 'output': str(output), 'lead_pts': part['lead_pts'],
                                               'end_pts': part['end_pts'], 'frames': frames}, CUT_SECONDS)
            self._unchanged(path, sig)
            if part['state'] == 'completed':  # Analyzed in an earlier run. The copy is made again only to measure movement.
                if record['part_sha256'] != part['part_sha256']:
                    raise Stopped('INTEGRITY', 'The part no longer matches the one that was analyzed.')
                self._movement(folder, work, output, part, budget)
                return
            self._set(phase='analyzing', frames=0)
            job = jobs.start({'recording': 'part', 'model': request['model'], 'rules': request['rules']}, owner=self, source=output,
                             expected_sha=record['part_sha256'], camera='local-recording', scratch_parent=work, model_cache=folder / 'work-model.onnx')
            while True:
                state = jobs.snapshot(job['id'])
                self._set(frames=state['frames_read'])
                tick()
                if state['state'] in TERMINAL:
                    break
                if self.stop.wait(.1) and state['phase'] != 'cancelling':
                    jobs.cancel(job['id'])
            if self.stop.is_set():
                raise Cancelled()
            if state['state'] != 'completed':
                raise Stopped((state.get('error') or {}).get('code') or 'FAILED', (state.get('error') or {}).get('message') or 'This part could not be analyzed.')
            result, _ = jobs.artifact(job['id'], 'result')
            review = read_json(result, 32 * 1024**2)
            if review.get('receipt', {}).get('source_sha256') != record['part_sha256']:
                raise Stopped('INTEGRITY', 'The result does not match the part it was made from.')
            target = folder / f'part-{part["index"]:04d}.json'
            write_json(target, review)
            part.update(state='completed', error=None, part_sha256=record['part_sha256'], part_bytes=record['part_bytes'],
                        part_frames=frames, result_state=state.get('result_state'), made_with=record['made_with'],
                        review_sha256=hashlib.sha256(target.read_bytes()).hexdigest())
            if budget is not None:
                saved()  # The part's own result is kept before movement starts, so a cancel from here on loses nothing.
                self._movement(folder, work, output, part, budget)
        except Cancelled:
            raise
        except Stopped as error:
            if error.code == 'SOURCE_CHANGED':
                raise
            if part['state'] == 'completed':  # The analysis stands. Only the copy for movement could not be made.
                part['movement'] = {'state': 'failed', 'error': {'code': error.code, 'message': str(error)}}
            else:
                part.update(state='failed', error={'code': error.code, 'message': str(error)})
        except JobError as error:
            part.update(state='failed', error={'code': error.code, 'message': str(error)})
        finally:
            jobs.discard_managed_result(self)

    def _movement(self, folder, work, output, part, budget):
        """Measure movement of the people tracked in one finished part, from the copy that was just analyzed.
        A part that cannot be measured keeps its analysis and says why its movement is missing."""
        from .evaluation import read_json
        from . import movement
        index, left = part['index'], budget['budget_seconds'] - budget['used_seconds']
        review = folder / f'part-{index:04d}.json'
        nothing = nothing_to_measure(read_json(review, 32 * 1024**2)['trace'])
        if nothing:
            part['movement'] = {'state': 'skipped', 'reason': nothing}
            return
        if left < 30:  # Too little left to measure anything useful. Stated, never silently dropped.
            part['movement'] = {'state': 'skipped', 'reason': 'budget'}
            return
        self._set(phase='measuring', frames=0)
        began = time.monotonic()
        try:
            record = self._child(None, work / 'movement', {'source': str(output), 'review': str(review), 'work_seconds': min(movement.WORK_SECONDS, left)},
                                 min(MOVEMENT_SECONDS, left + 60), module='edge.movement', codes=failures.MOVEMENT, failed=movement.MovementRuns.texts['failed'])
            if record.get('schema') != movement.SCHEMA or record.get('source_sha256') != part['part_sha256']:
                raise Stopped('INTEGRITY', 'The movement record does not match the part it was measured from.')
            target = folder / f'movement-{index:04d}.json'
            write_json(target, record)
            part['movement'] = {'state': 'completed', 'sha256': hashlib.sha256(target.read_bytes()).hexdigest(), 'moments': len(record['seconds']),
                                'tracks': len(record['tracks']), 'tracks_omitted': record['tracks_omitted'], 'stopped': record['stopped']}
        except Stopped as error:
            part['movement'] = {'state': 'failed', 'error': {'code': error.code, 'message': str(error)}}
        finally:
            budget['used_seconds'] = round(budget['used_seconds'] + time.monotonic() - began, 1)
            shutil.rmtree(work / 'movement', ignore_errors=True)

    def _prune(self, keep):
        rows = [row for row in self.saved() if row['id'] != keep]
        for row in rows[self.limits['saved_runs'] - 1:]:
            shutil.rmtree(self._folder(row['id']), ignore_errors=True)

    def close(self):
        self.stop.set()
        if self.thread:
            self.thread.join(timeout=15)
        if self.temporary and not (self.thread and self.thread.is_alive()):
            self.temporary.cleanup()


if __name__ == '__main__':
    run_worker({'plan': plan_work, 'cut': cut_work}[sys.argv[1]], sys.argv[2])
