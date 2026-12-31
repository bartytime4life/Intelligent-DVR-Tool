"""Explicit one-camera capture, bounded local retention, and the existing Jobs queue."""
import contextlib
import itertools
import json
import math
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import subprocess
import sys
import threading
import time

from .diagnostics import Diagnostics
from .evaluation import anchor, digest, read_json, read_json_snapshot, validate_clock
from .failures import CAPTURE, exit_cause, read as read_failure
from .local_feeds import FeedError, ROOT
from .result_store import REVIEW_BYTES, VIDEO_BYTES
from .fileops import sync_directory
from .segment_worker import FPS, SEGMENT_BYTES, atomic_json

DEFAULTS = {'segment_seconds': 10, 'max_segments': 20, 'max_storage_mib': 1024,
            'retention_minutes': 60, 'reserve_mib': 512}
BOUNDS = {'segment_seconds': (5, 60), 'max_segments': (2, 100), 'max_storage_mib': (256, 8192),
          'retention_minutes': (1, 10080), 'reserve_mib': (256, 16384)}
ENTRY_FILES = {'capture.webm', 'source.webm', 'complete.json', 'complete.tmp', 'progress.json',
               'progress.tmp', 'review.json', 'review.tmp', 'failure.json', 'failure.tmp'}
STATES = {'recording', 'queued', 'analyzing', 'completed', 'failed', 'interrupted'}
# Worker failure files appear between a coded exit and the parent's cleanup.
WORK_FILES = {'source.webm', 'model.onnx', 'labels.json', 'rules.json', 'args.json', 'receipt.json',
              'review.json', 'progress.json', 'progress.tmp', 'failure.json', 'failure.tmp'}
MODEL_CACHE = 'model.onnx'  # work/model.onnx: one hash-verified copy reused by segment jobs since Start.
# expired is the total; legacy stores keep pre-split removals only in that total.
COUNTERS = ('recorded', 'analyzed', 'dropped', 'expired', 'expired_age', 'evicted_space', 'evicted_disk',
            'reconnects', 'interrupted')
REASONS = ('expired_age', 'evicted_space', 'evicted_disk')
# Account for output + result, encoder buffering, and bounded metadata per row.
RESERVATION = SEGMENT_BYTES + REVIEW_BYTES + 4 * 1024**2


def validate_config(path, sources):
    config = read_json(path, 4096)
    if not isinstance(config, dict) or set(config) - (set(DEFAULTS) | {'source'}):
        raise ValueError('Unsupported recorder configuration')
    source = config.get('source')
    if not isinstance(source, str) or source not in sources or sources[source].get('kind', 'rtsp') != 'rtsp':
        raise ValueError('Choose exactly one configured LAN RTSP source; public sources cannot be recorded')
    config = {**DEFAULTS, **config}
    for key, (low, high) in BOUNDS.items():
        if type(config[key]) is not int or not low <= config[key] <= high:
            raise ValueError('Invalid recorder bound: ' + key)
    return config


def read_completion(directory, seconds):
    """Bind a worker's receive clock and counters to one bounded marker snapshot."""
    result, fingerprint = read_json_snapshot(directory / 'complete.json', 64 * 1024)
    if not isinstance(result, dict):
        raise ValueError('Invalid completion marker')
    frames, offsets = result['frames'], result['receive_offsets_seconds']
    missed, decoded = result['missed_sample_slots'], result['decoded_frames']
    if (not re.fullmatch('[a-f0-9]{64}', result['sha256']) or
            type(result['bytes']) is not int or result['bytes'] != (directory / 'source.webm').lstat().st_size or
            result['fps'] != FPS or type(frames) is not int or not 2 <= frames <= seconds * FPS or
            type(decoded) is not int or decoded < frames or type(missed) is not int or
            not isinstance(offsets, list) or len(offsets) != frames):
        raise ValueError('Invalid segment inventory')

    # The worker uses monotonic offsets, records them to six decimals, and
    # rounds total capture time to milliseconds. Wall time can jump separately.
    start, end, duration = result['started_at'], result['ended_at'], result['capture_wall_seconds']
    if (any(type(t) not in (int, float) or not 0 <= t <= seconds for t in offsets) or
            any(type(t) not in (int, float) or not 0 <= t <= 1e12 for t in (start, end, duration)) or
            end != start + offsets[-1] or duration + .001 < offsets[-1]):
        raise ValueError('Invalid recording time')

    # Match segment_worker.record: admission compares the raw current slot
    # with the rounded previous offset. A time printed exactly on a slot
    # boundary may have rounded up from the preceding slot.
    minimum = maximum = 0
    for previous, current in zip(offsets, offsets[1:]):
        next_slot = int(previous * FPS) + 1
        earliest = max(next_slot, int((current - .0000005) * FPS))
        latest = min(seconds * FPS - 1, int((current + .0000005) * FPS))
        if current <= previous or earliest > latest:
            raise ValueError('Invalid receive offsets')
        minimum += earliest - next_slot
        maximum += latest - next_slot
    if not minimum <= missed <= maximum:
        raise ValueError('Inconsistent missed sample count')

    return result, dict(sha256=result['sha256'], timing_sha256=fingerprint, frames=frames,
                        first_frame_at=start + offsets[0], ended_at=end, capture_seconds=duration,
                        missed_sample_slots=missed)


def safe(path, directory=False):
    info = path.lstat()
    if not (stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode) and info.st_nlink == 1):
        raise ValueError('Recorder storage must contain ordinary files and directories')
    if sys.platform == 'linux' and (info.st_uid != os.getuid() or (directory and info.st_mode & 0o077)):
        raise ValueError('Recorder directory must be private to its owner')


class Store:
    """Dedicated directory and OS-released owner lock; never remove unrecognized files."""
    def __init__(self, directory):
        # OS links above the store are resolved once; the store and its contents are never links.
        self.path = anchor(directory); self.fd = None
        if self.path.is_symlink():
            raise ValueError('Recorder path cannot contain symlinks')
        self.path.mkdir(mode=0o700, exist_ok=True)
        safe(self.path, True)
        try:
            lock = self.path / 'owner.lock'
            self.fd = os.open(lock, os.O_CREAT | os.O_RDWR | getattr(os, 'O_NOFOLLOW', 0), 0o600)
            safe(lock)
            if sys.platform == 'linux':
                import fcntl
                fcntl.flock(self.fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            elif sys.platform == 'win32':
                import msvcrt
                if os.fstat(self.fd).st_size == 0:
                    os.write(self.fd, b'0')
                os.lseek(self.fd, 0, os.SEEK_SET)
                msvcrt.locking(self.fd, msvcrt.LK_NBLCK, 1)
            else:
                raise ValueError('Recorder supports Linux and Windows')
            self.inspect()
            state = self.path / 'state.json'
            self.data = read_json(state, 512 * 1024) if state.exists() else {
                'schema': 'intelligent-dvr.lan-recorder.v1', 'rows': [], 'counters': dict.fromkeys(COUNTERS, 0)}
            counters = self.data.get('counters') if isinstance(self.data, dict) else None
            if isinstance(counters, dict) and set(counters) == set(COUNTERS) - set(REASONS):
                counters.update(dict.fromkeys(REASONS, 0))
            self.validate()
        except BaseException:
            self.close()
            raise

    def inspect(self):
        entries = list(itertools.islice(self.path.iterdir(), 105))
        if len(entries) > 104:
            raise ValueError('Recorder storage has too many entries')
        for path in entries:
            if path.name in ('state.json', 'state.tmp', 'owner.lock'):
                safe(path)
                if path.stat().st_size > 512 * 1024:
                    raise ValueError('Recorder metadata exceeds its bound')
            elif path.name == 'work':
                safe(path, True)
                entries = list(itertools.islice(path.iterdir(), 3))
                jobs = [entry for entry in entries if entry.name != MODEL_CACHE]
                if len(entries) > 2 or len(jobs) > 1: raise ValueError('Too many recorder analysis workers')
                if len(jobs) < len(entries):
                    try:
                        safe(path / MODEL_CACHE)
                        if (path / MODEL_CACHE).stat().st_size > VIDEO_BYTES: raise ValueError('Oversized analysis model cache')
                    except FileNotFoundError: pass
                for job in jobs:
                    safe(job, True)
                    if not re.fullmatch('intelligent-dvr-job-[a-z0-9_]{8}', job.name):
                        raise ValueError('Unexpected recorder working directory')
                    files = list(itertools.islice(job.iterdir(), len(WORK_FILES) + 1))
                    if len(files) > len(WORK_FILES): raise ValueError('Unexpected analysis work files')
                    for file in files:
                        if file.name not in WORK_FILES: raise ValueError('Unexpected analysis work file')
                        try:
                            safe(file)
                            limit = VIDEO_BYTES if file.name == 'model.onnx' else REVIEW_BYTES
                            if file.stat().st_size > limit: raise ValueError('Oversized analysis work file')
                        except FileNotFoundError: pass
            elif re.fullmatch('[a-f0-9]{32}', path.name):
                safe(path, True)
                files = list(itertools.islice(path.iterdir(), len(ENTRY_FILES) + 1))
                if len(files) > len(ENTRY_FILES):
                    raise ValueError('Unexpected recorder contents')
                for file in files:
                    if file.name not in ENTRY_FILES:
                        raise ValueError('Unexpected recorder artifact')
                    try:
                        safe(file)
                        if file.stat().st_size > max(SEGMENT_BYTES, REVIEW_BYTES) + 2 * 1024**2:
                            raise ValueError('Oversized recorder artifact')
                    except FileNotFoundError:
                        pass  # Worker atomically replaces progress/complete artifacts.
            else:
                raise ValueError('Use a dedicated empty recorder directory')

    def validate(self):
        d = self.data
        if not isinstance(d, dict) or d.get('schema') != 'intelligent-dvr.lan-recorder.v1' or not isinstance(d.get('rows'), list) or len(d['rows']) > 100:
            raise ValueError('Invalid recorder state')
        if not isinstance(d.get('counters'), dict) or set(d['counters']) != set(COUNTERS):
            raise ValueError('Invalid recorder counters')
        if any(type(n) is not int or n < 0 for n in d['counters'].values()) or d['counters']['expired'] < sum(d['counters'][k] for k in REASONS):
            raise ValueError('Invalid recorder counter')
        ids = set()
        for row in d['rows']:
            if not isinstance(row, dict) or not re.fullmatch('[a-f0-9]{32}', row.get('id', '')) or row['id'] in ids or row.get('state') not in STATES:
                raise ValueError('Invalid recorder row')
            ids.add(row['id'])
            if type(row.get('created_at')) not in (int, float) or not math.isfinite(row['created_at']):
                raise ValueError('Invalid recording time')
            if not re.fullmatch('[a-z0-9-]{1,40}', row.get('source', '')):
                raise ValueError('Invalid recording source')
            if row.get('cause') is not None and not re.fullmatch('[A-Z][A-Z0-9_]{0,39}', str(row['cause'])):
                raise ValueError('Invalid recording failure cause')

    def save(self):
        self.validate()
        atomic_json(self.path / 'state.json', self.data)
        sync_directory(self.path)

    def usage(self, split=False):
        """Regular-file bytes; split=True returns (total, analysis scratch under work/)."""
        self.inspect()
        total = scratch = 0
        for path in self.path.rglob('*'):
            try:
                info = path.stat()
                if stat.S_ISREG(info.st_mode):
                    total += info.st_size
                    if path.relative_to(self.path).parts[0] == 'work': scratch += info.st_size
            except FileNotFoundError:
                pass
        return (total, scratch) if split else total

    def footprint(self, row):
        total = 0
        for path in (self.path / row['id']).glob('*'):
            try:
                info = path.lstat()
                if stat.S_ISREG(info.st_mode): total += info.st_size
            except FileNotFoundError:
                pass
        return total

    def remove(self, row):
        self.inspect()
        directory = self.path / row['id']
        if directory.exists():
            shutil.rmtree(directory)
        self.data['rows'].remove(row)

    def verify(self, row, result=False):
        directory = self.path / row['id']
        source = directory / 'source.webm'
        safe(directory, True); safe(source)
        if not 16 <= source.stat().st_size <= SEGMENT_BYTES or digest(source) != row.get('sha256'):
            raise ValueError('Recording fingerprint mismatch')
        timing = directory / 'complete.json'; safe(timing)
        if not 0 < timing.stat().st_size <= 64 * 1024 or digest(timing) != row.get('timing_sha256'):
            raise ValueError('Recording timing fingerprint mismatch')
        if result:
            review = directory / 'review.json'; safe(review)
            if not 0 < review.stat().st_size <= REVIEW_BYTES or digest(review) != row.get('review_sha256'):
                raise ValueError('Review fingerprint mismatch')
            events = self.bind_review(read_json(review, REVIEW_BYTES), row)
            row.setdefault('observations', events)  # Backfills rows completed before counts were recorded.
        return directory

    @staticmethod
    def bind_review(review, row):
        if (review.get('schema') != 'intelligent-dvr.recognition-review.v1' or
            any(review.get(k, {}).get('source_sha256') != row.get('sha256') for k in ('receipt', 'trace')) or
            review['receipt'].get('state') != 'completed' or review['trace'].get('state') != 'completed' or
            any(review[k].get('frames_read') != row.get('frames') or review[k].get('camera') != row['source'] or
                review[k].get('fps_metadata') != 10 for k in ('receipt', 'trace')) or
            not isinstance(review['receipt'].get('events'), list)):
            raise ValueError('Incomplete or mismatched segment analysis')
        validate_clock(review['trace'], review['receipt'])
        return len(review['receipt']['events'])

    def close(self):
        if self.fd is not None:
            os.close(self.fd); self.fd = None


class Recorder:
    def __init__(self, config, sources, jobs, directory, *, process_factory=subprocess.Popen,
                 clock=time.monotonic, wall=time.time, disk_usage=shutil.disk_usage, supervise=True, diagnostics=None):
        self.config, self.sources, self.jobs = config, sources, jobs
        self.process_factory, self.clock, self.wall, self.disk_usage = process_factory, clock, wall, disk_usage
        self.log = (diagnostics or Diagnostics()).event; self.last_tick = None
        self.lock = threading.RLock(); self.closed = threading.Event()
        self.active = False; self.state = 'stopped'; self.error = None
        self.failed = False
        self.process = self.capture = self.analysis = None
        self.analysis_budget = 0; self.reading = {}
        self.retry_at = 0; self.failures = 0; self.selection = None
        self.metrics = {}; self.last_finished = None
        self.store = Store(directory)
        self.work = self.store.path / 'work'
        self.rows = self.store.data['rows']; self.counters = self.store.data['counters']
        try:
            self.recover()
        except BaseException:
            self.store.close(); raise
        self.thread = threading.Thread(target=self._supervise, daemon=True) if supervise else None
        if self.thread:
            self.thread.start()

    def recover(self):
        # Native workers lose their parent pipe on service death. Their one
        # bounded scratch directory is owned by this store, not an orphan in /tmp.
        if self.work.exists(): shutil.rmtree(self.work)
        known = {row['id'] for row in self.rows}
        for directory in self.store.path.iterdir():
            if directory.is_dir() and directory.name not in known:
                # Only known private worker artifact names were accepted by inspect.
                shutil.rmtree(directory); self.counters['interrupted'] += 1; self.counters['dropped'] += 1
        for row in self.rows:
            if row['state'] == 'recording':
                directory = self.store.path / row['id']
                if directory.exists(): shutil.rmtree(directory)
                row.update(state='interrupted', error='SERVICE_INTERRUPTED')
                self.counters['interrupted'] += 1; self.counters['dropped'] += 1
            elif row['state'] in ('queued', 'analyzing', 'completed'):
                try:
                    directory = self.store.verify(row, row['state'] == 'completed')
                    # Older stores could commit malformed offsets with a matching
                    # hash. The operator may have shortened segments since then.
                    _, fields = read_completion(directory, BOUNDS['segment_seconds'][1])
                    if any(row.get(key) != value for key, value in fields.items()):
                        raise ValueError('Recording timing differs from journal')
                    if row['state'] == 'analyzing':
                        row.update(state='queued', error='ANALYSIS_INTERRUPTED')
                        self.counters['interrupted'] += 1
                except (OSError, ValueError, KeyError, TypeError):
                    row.update(state='failed', error='INTEGRITY_FAILED'); self.counters['dropped'] += 1
        self.store.save()  # No worker, network, deletion by age, or analysis starts here.
        self.work.mkdir(mode=0o700)

    def _error(self, code):
        self.error = code

    def start(self, body):
        with self.lock:
            if self.closed.is_set(): raise FeedError('STOPPED', 'The local service is stopping.', 503)
            if self.failed: raise FeedError('RECORDER_FAILED', 'Check local storage and restart the service before recording again.', 503)
            if self.active: raise FeedError('IN_USE', 'This camera is already recording. Refresh its status.', 409)
            if not isinstance(body, dict) or set(body) != {'model', 'rules'} or any(not isinstance(v, str) for v in body.values()):
                raise FeedError('SELECTION', 'Select a model and rules.')
            try:
                model = self.jobs.catalog['models'][body['model']]; rules = self.jobs.catalog['rules'][body['rules']]
                if not set(rules['classes']) <= set(model['classes']): raise KeyError()
            except KeyError:
                raise FeedError('SELECTION', 'Select compatible configured model and rules.') from None
            self.jobs.claim(self)  # Also invalidates the verified model copy: the next job re-verifies once.
            self.active = True; self.state = 'starting'; self.error = None; self.selection = dict(body)
            self.failures = 0; self.retry_at = 0
            self.log('RECORDER_START')
            return self.status()

    def _kill_capture(self):
        if self.process:
            if self.process.poll() is None: self.process.kill()
            self.process.wait(timeout=5)
            if self.process.stdin and not self.process.stdin.closed: self.process.stdin.close()
            self.process = None

    def _discard(self, code, cause=None):
        self._kill_capture()
        if self.capture:
            directory = self.store.path / self.capture['id']
            if directory.exists(): shutil.rmtree(directory)
            self.capture.update(state='interrupted', error=code, cause=cause)
            self.counters['dropped'] += 1; self.counters['interrupted'] += 1
            self.log('SEGMENT_INTERRUPTED', segment=self.capture['id'], code=code, cause=cause)
            self.capture = None
        self._error(code)

    def stop(self, body=None):
        with self.lock:
            if self.active: self.log('RECORDER_STOP')
            self.active = False; self.state = 'stopped'
            self._discard('OPERATOR_STOP') if self.capture else None
            if self.analysis:
                self.jobs.cancel(self.analysis['job_id'])
                # Let the supervisor observe terminal cleanup before releasing Jobs.
                self.state = 'stopping'
            else:
                self.jobs.release(self)
            self.store.save()
            return self.status()

    def _committed(self):
        # In-flight analysis scratch under work/ already counts toward its budget.
        total, scratch = self.store.usage(split=True)
        return total - scratch + max(scratch, self.analysis_budget)

    def _expire(self, room=False, reservation=RESERVATION, keep=None):
        now = self.wall(); protected = {id(r) for r in (self.capture, self.analysis, keep) if r is not None}
        rows = [r for r in self.rows if id(r) not in protected and r['id'] not in self.reading]
        # Other data can also consume the volume's reserve. Evict this store's own
        # oldest unprotected rows only when that alone can restore it.
        deficit = self.config['reserve_mib'] * 1024**2 + reservation - self.disk_usage(self.store.path).free if room else 0
        sizes = {id(r): self.store.footprint(r) for r in rows} if deficit > 0 else {}
        if sum(sizes.values()) < deficit: deficit = 0
        changed = False
        for row in rows:
            # Age first, then this store's count/byte budget, then the volume's free-space reserve.
            reason = ('expired_age' if now - row['created_at'] >= self.config['retention_minutes'] * 60 else
                      'evicted_space' if room and (len(self.rows) >= self.config['max_segments'] or
                          self._committed() + reservation > self.config['max_storage_mib'] * 1024**2) else
                      'evicted_disk' if room and deficit > 0 else None)
            if reason:
                if row['state'] in ('queued', 'analyzing'): self.counters['dropped'] += 1
                self.counters['expired'] += 1; self.counters[reason] += 1
                self.log('SEGMENT_REMOVED', segment=row['id'], reason=reason.upper(), state=row['state'].upper())
                deficit -= sizes.get(id(row), 0)
                self.store.remove(row)
                changed = True
        if changed: self.store.save()

    def _space(self):
        return (self.disk_usage(self.store.path).free >= self.config['reserve_mib'] * 1024**2 + RESERVATION and
                self._committed() + RESERVATION <= self.config['max_storage_mib'] * 1024**2 and
                len(self.rows) < self.config['max_segments'])

    def _launch(self):
        self._expire(room=True)
        if not self._space():
            self.state = 'disk_pressure'; self._error('STORAGE_PRESSURE'); return
        row = {'id': secrets.token_hex(16), 'source': self.config['source'], 'created_at': self.wall(),
               'state': 'recording', 'error': None, **self.selection}
        self.rows.append(row); self.capture = row
        directory = self.store.path / row['id']; directory.mkdir(mode=0o700)
        self.store.save()  # Intent committed before the credential pipe or camera is opened.
        self.capture_began = self.clock()
        try:
            self.process = self.process_factory([sys.executable, '-m', 'edge.segment_worker', str(directory), str(self.config['segment_seconds'])],
                cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                env={**os.environ, 'DVR_SEGMENT_PARENT_PID': str(os.getpid())})
            self.process.stdin.write(json.dumps(self.sources[self.config['source']]).encode() + b'\n')
            self.process.stdin.flush()  # Remains open as the cross-platform parent-lifetime lease.
            self.state = 'recording'
        except (OSError, ValueError):
            self._connection_failed('START_FAILED')

    def _connection_failed(self, code, cause=None):
        self._discard(code, cause); self.failures += 1; self.counters['reconnects'] += 1
        self.retry_at = self.clock() + min(60, 2 ** min(self.failures, 6))
        self.state = 'reconnecting'; self.store.save()

    def _capture_tick(self):
        if not self.capture: return
        directory = self.store.path / self.capture['id']
        try:
            self.metrics = read_json(directory / 'progress.json', 4096)
        except (OSError, ValueError): pass
        # A worker that already exited finished writing; after a supervisor stall,
        # judge its segment on integrity, not on the deadline or later free space.
        code = self.process.poll()
        if code is None:
            if self.disk_usage(self.store.path).free < self.config['reserve_mib'] * 1024**2:
                self._discard('STORAGE_PRESSURE'); self.state = 'disk_pressure'; self.store.save()
            elif self.clock() - self.capture_began > self.config['segment_seconds'] + 20:
                self._connection_failed('CAPTURE_TIMEOUT')
            return
        self._kill_capture()
        if code:
            # The worker's bounded coded failure file, or its classified signal/NTSTATUS exit.
            self._connection_failed('CONNECTION_OR_ENCODER_FAILED', read_failure(directory, CAPTURE) or exit_cause(code)); return
        try:
            result, fields = read_completion(directory, self.config['segment_seconds'])
            self.store.verify({**self.capture, **fields})
            sync_directory(directory)  # The worker's renames are durable before the row is committed.
            self.capture.update(state='queued', **fields,
                # Each skipped 0.1 s receive slot is absent from CFR clip time; rule timing still uses clip time.
                timing_drift_seconds=round(result['missed_sample_slots'] / FPS, 3),
                completion_lag_seconds=round(max(0, self.wall() - result['ended_at']), 3))
            previous = [r for r in self.rows if r is not self.capture and 'ended_at' in r]
            self.capture['gap_before_seconds'] = round(max(0, self.capture['first_frame_at'] - previous[-1]['ended_at']), 3) if previous else None
            self.counters['recorded'] += 1
            self.last_finished = self.clock(); self.metrics = {k: v for k, v in result.items() if k != 'receive_offsets_seconds'}
            self.capture = None; self.failures = 0; self.error = None
            self.store.save()
        except (OSError, ValueError, KeyError, TypeError):
            self._connection_failed('SEGMENT_INVALID')

    def _analysis_tick(self):
        if self.analysis:
            row = self.analysis; job = self.jobs.snapshot(row['job_id'])
            if job['state'] not in ('completed', 'failed', 'cancelled'): return
            # cause names the step that failed; a failed job contributes its own fixed code.
            cause = (job.get('error') or {}).get('code') or 'ANALYSIS_FAILED'
            try:
                if job['state'] != 'completed': raise ValueError('Analysis failed')
                cause = 'RESULT_PARTIAL'
                if job.get('result_state') != 'completed': raise ValueError('Incomplete analysis coverage')
                cause = 'INTEGRITY_FAILED'; directory = self.store.verify(row)
                cause = 'RESULT_STORAGE_PRESSURE'
                if (self.store.usage() + REVIEW_BYTES > self.config['max_storage_mib'] * 1024**2 or
                    self.disk_usage(self.store.path).free < self.config['reserve_mib'] * 1024**2 + REVIEW_BYTES):
                    raise OSError('No room to retain result')
                cause = 'RESULT_MISMATCH'
                path, _ = self.jobs.artifact(job['id'], 'result')
                review = read_json(path, REVIEW_BYTES); observations = self.store.bind_review(review, row)
                cause = 'RESULT_WRITE_FAILED'
                atomic_json(directory / 'review.json', review); sync_directory(directory)
                row.update(review_sha256=digest(directory / 'review.json'), observations=observations)
                cause = 'INTEGRITY_FAILED'; self.store.verify(row, True)
                row.update(state='completed', error=None, cause=None, analysis_seconds=job['elapsed_seconds'],
                    analysis_lag_seconds=round(max(0, self.wall() - row['ended_at']), 3))
                self.counters['analyzed'] += 1
            except (OSError, ValueError, KeyError, TypeError):
                row.pop('observations', None)
                if self.active:
                    row.update(state='failed', error='ANALYSIS_FAILED', cause=cause); self.counters['dropped'] += 1
                    self.log('SEGMENT_ANALYSIS_FAILED', segment=row['id'], job=job['id'], cause=cause)
                else:
                    row.update(state='queued', error='ANALYSIS_INTERRUPTED', cause=None)
                self._error(row['error'])
            self.analysis = None; self.analysis_budget = 0; self.store.save()
            self.jobs.discard_managed_result(self)
        if not self.active:
            self.jobs.release(self); self.state = 'stopped'; return
        for row in self.rows:
            if row['state'] != 'queued': continue
            cause = 'INTEGRITY_FAILED'
            try:
                directory = self.store.verify(row)
                cause = 'SELECTION'; model = self.jobs.catalog['models'][row['model']]
                cause = None
                budget = model['path'].stat().st_size + SEGMENT_BYTES + REVIEW_BYTES
                # Bytes already under work/ (the verified model copy) belong to this budget, not on top of it.
                required = RESERVATION + max(0, budget - self.store.usage(split=True)[1])
                # Keep the oldest queued source while reclaiming enough space
                # for inference, not just the smaller next-capture reservation.
                self._expire(room=True, reservation=required, keep=row)
                if (self.disk_usage(self.store.path).free < required + self.config['reserve_mib'] * 1024**2 or
                    self.store.usage() + required > self.config['max_storage_mib'] * 1024**2):
                    self._error('ANALYSIS_STORAGE_PRESSURE'); return
                row.update(state='analyzing'); self.store.save()
                job = self.jobs.start({'recording': row['id'], 'model': row['model'], 'rules': row['rules']}, owner=self,
                    source=directory / 'source.webm', expected_sha=row['sha256'], camera=row['source'], scratch_parent=self.work,
                    model_cache=self.work / MODEL_CACHE)
                row['job_id'] = job['id']; self.analysis = row; self.analysis_budget = budget; self.store.save()
                return
            except Exception as exc:
                cause = exc.code if isinstance(getattr(exc, 'code', None), str) else cause
                row.update(state='failed', error='ANALYSIS_START_FAILED', cause=cause); self.counters['dropped'] += 1
                self.log('SEGMENT_ANALYSIS_FAILED', segment=row['id'], code='ANALYSIS_START_FAILED', cause=cause)
                self._error('ANALYSIS_START_FAILED'); self.store.save()

    def tick(self):
        with self.lock:
            # Expired queued recordings must not be admitted for inference when
            # an operator starts again after a long pause.
            if self.active: self._expire()
            self._capture_tick()
            self._analysis_tick()
            if self.active:
                if not self.capture and self.clock() >= self.retry_at: self._launch()
            self.last_tick = self.clock()

    def _supervise(self):
        while not self.closed.wait(.25):
            try: self.tick()
            except Exception as exc:
                job = None
                try:
                    self.log('SUPERVISOR_FAILED', error=type(exc).__name__.upper())
                    with self.lock:
                        self.active = False; self.failed = True; self.state = 'failed'; self.error = 'STORAGE_OR_WORKER_FAILED'
                        job = self.analysis and self.analysis.get('job_id')
                        with contextlib.suppress(Exception):
                            if job: self.jobs.cancel(job)
                        self._kill_capture()
                finally:
                    # Preserve uncertain artifacts. Restart validates them without recording.
                    self._release_failed(job)
                return

    def _release_failed(self, job):
        # Jobs stays claimed until the cancelled worker is terminal, then manual
        # analysis is available again without a restart.
        while job and not self.closed.is_set():
            try:
                if self.jobs.snapshot(job)['state'] in ('completed', 'failed', 'cancelled'): break
            except Exception:
                break
            self.closed.wait(.1)
        with self.lock:
            if self.closed.is_set() and job: return  # close() finishes the analysis hand-off.
            if self.analysis:
                # In memory only, as restart recovery would; storage may be failing.
                self.analysis.update(state='queued', error='ANALYSIS_INTERRUPTED')
                self.analysis = None; self.analysis_budget = 0
            self.jobs.release(self)

    def status(self):
        with self.lock:
            now = self.wall()
            queued = [r for r in self.rows if r['state'] in ('queued', 'analyzing')]
            return {'state': self.state, 'active': self.active, 'source': self.config['source'],
                'name': self.sources[self.config['source']]['name'], 'error': self.error,
                'limits': self.config, 'counters': dict(self.counters), 'queue_depth': len(queued),
                'oldest_pending_seconds': round(max((max(0, now - r.get('ended_at', r['created_at'])) for r in queued), default=0), 1),
                'seconds_since_completed_segment': None if self.last_finished is None else round(self.clock() - self.last_finished, 1),
                'retry_seconds': round(max(0, self.retry_at - self.clock()), 1) if self.active else 0,
                'storage_bytes': self.store.usage(), 'disk_free_bytes': self.disk_usage(self.store.path).free,
                # A stopped thread or a growing tick age means nothing records, analyzes or expires.
                'supervisor': {'alive': bool(self.thread and self.thread.is_alive()),
                               'last_tick_age_seconds': None if self.last_tick is None else round(self.clock() - self.last_tick, 1)},
                'analysis_job': self.jobs.snapshot(self.analysis['job_id']) if self.analysis else None,
                'worker': dict(self.metrics), 'segments': [dict(r) for r in reversed(self.rows)]}

    def artifact(self, identifier, kind):
        with self.lock:
            row = next((r for r in self.rows if r['id'] == identifier), None)
            if row is None or row['state'] != 'completed':
                raise FeedError('NOT_READY', 'This segment has no retained completed analysis.', 404)
            try:
                directory = self.store.verify(row, True)
                name, mime = {'source': ('source.webm', 'video/webm'), 'result': ('review.json', 'application/json'),
                              'timing': ('complete.json', 'application/json')}[kind]
                return directory / name, mime
            except (OSError, ValueError, KeyError, TypeError):
                raise FeedError('INTEGRITY_FAILED', 'Recording and result verification failed. Preserve local files for inspection.', 409) from None

    @contextlib.contextmanager
    def open_artifact(self, identifier, kind):
        """Verify and open under the lock, then let the caller stream without it.
        Retention skips the row until the stream closes, on either OS."""
        with self.lock:
            path, mime = self.artifact(identifier, kind)
            stream = path.open('rb')
            self.reading[identifier] = self.reading.get(identifier, 0) + 1
        try:
            yield stream, mime
        finally:
            stream.close()
            with self.lock:
                self.reading[identifier] -= 1
                if not self.reading[identifier]: del self.reading[identifier]

    def close(self):
        self.closed.set()
        if self.thread: self.thread.join(timeout=10)
        try:
            self.stop()
            if self.analysis:
                if self.jobs.thread: self.jobs.thread.join(timeout=10)
                self._analysis_tick()
            self.jobs.release(self)
        finally:
            self.store.close()
