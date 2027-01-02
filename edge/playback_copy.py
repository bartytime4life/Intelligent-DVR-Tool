"""Make a browser-playable viewing copy of one analyzed recording. Explicit, local and temporary.

The original stays the evidence: analysis, rules and fingerprints never use the copy.
Every picture keeps its original presentation time, so boxes still match the frame they
were measured on. VP9 in MP4 plays in current browsers and keeps the source time base.
"""
import contextlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time

from . import failures
from .failures import Failure, failing
from .fileops import replace
from .media_coverage import MAX_SAFE_INTEGER, display_size, open_strict

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = 'intelligent-dvr.playback-copy.v1'
COPY_BYTES = 512 * 1024**2
MAX_FRAMES = 6000  # The analysis never reads further either.
WALL_SECONDS = 600
ENCODER = 'libvpx-vp9'
OPTIONS = {'deadline': 'realtime', 'cpu-used': '8', 'crf': '30', 'b': '0', 'g': '30',
           'lag-in-frames': '0', 'auto-alt-ref': '0', 'row-mt': '1'}


def upright(frame, np):
    """Apply the rotation stored in the file, as players do, and give the encoder 8-bit 4:2:0."""
    turns = round(frame.rotation / 90) % 4
    if not turns:
        return frame.reformat(format='yuv420p', dst_color_range='MPEG')
    import av
    pixels = np.ascontiguousarray(np.rot90(frame.to_ndarray(format='bgr24'), turns))
    return av.VideoFrame.from_ndarray(pixels, format='bgr24').reformat(format='yuv420p')


def frames(container, video):
    for packet in container.demux(video):
        if packet.is_corrupt:  # Lost transport packets; the decoder alone would guess the picture.
            raise Failure('COPY_SOURCE', 'Damaged packet')
        yield from packet.decode()


def make(source, output, progress=lambda frames: None, *, max_frames=MAX_FRAMES, max_bytes=COPY_BYTES):
    """Write output (a new file) and return the record that ties it to its parent."""
    import av
    import numpy as np
    from .evaluation import local_file
    from .analyze import digest
    source, output = local_file(source), Path(output)
    parent_sha = digest(source)
    ticks, complete = [], True
    with source.open('rb') as data, output.open('xb') as sink:
        with failing(lambda error: 'COPY_SOURCE' if isinstance(error, av.error.FFmpegError) else None), \
                open_strict(av, data) as parent:
            if len(parent.streams.video) != 1:
                raise Failure('COPY_SOURCE', 'Expected one video track')
            video = parent.streams.video[0]
            video.codec_context.thread_count = 2
            described = {'container': parent.format.name, 'codec': video.codec_context.name,
                         'pixel_format': video.codec_context.pix_fmt}
            with av.open(sink, 'w', format='mp4') as copy:
                stream = size = base = held = None
                def encode(picture, lasts):
                    picture.duration = lasts
                    for packet in stream.encode(picture):
                        copy.mux(packet)
                for frame in frames(parent, video):
                    if len(ticks) == max_frames:
                        complete = False
                        break
                    if stream is None:
                        size, base = display_size(frame), frame.time_base
                        described['rotation'] = frame.rotation
                        try:
                            stream = copy.add_stream(ENCODER, rate=video.average_rate or 25, options=OPTIONS)
                        except Exception:
                            raise Failure('COPY_ENCODER', 'VP9 encoder unavailable') from None
                        stream.width, stream.height, stream.pix_fmt = *size, 'yuv420p'
                        stream.codec_context.time_base = base
                        stream.codec_context.thread_count = 2
                    at = frame.pts  # Kept apart: an already suitable frame is re-timed in place below.
                    if (type(at) is not int or abs(at) > MAX_SAFE_INTEGER or frame.time_base != base
                            or (ticks and at <= ticks[-1])):
                        raise Failure('COPY_TIMING', 'Frame times are missing or repeated')
                    if display_size(frame) != size or frame.is_corrupt:
                        raise Failure('COPY_SOURCE', 'Damaged or resized picture')
                    if held is not None:
                        encode(held, at - ticks[-1])  # Each picture lasts until the next one starts.
                    ticks.append(at)
                    held, lasts = upright(frame, np), frame.duration
                    held.pts, held.time_base = at - ticks[0], base
                    if sink.tell() > max_bytes:
                        raise Failure('COPY_SIZE', 'Copy size bound')
                    progress(len(ticks))
                if stream is None:
                    raise Failure('COPY_SOURCE', 'No pictures')
                encode(held, lasts or (ticks[-1] - ticks[-2] if len(ticks) > 1 else 1))
                for packet in stream.encode():
                    copy.mux(packet)
        sink.flush()
        os.fsync(sink.fileno())
    if digest(source) != parent_sha:
        raise Failure('COPY_SOURCE', 'The original changed while it was read')
    # Read the finished file back: every picture must sit at exactly its parent's time.
    with av.open(str(output)) as check:
        track = check.streams.video[0]
        times = sorted(packet.pts * track.time_base for packet in check.demux(track) if packet.size)
        length = float(track.duration * track.time_base)
    if times != [(tick - ticks[0]) * base for tick in ticks]:
        raise Failure('COPY_TIMING', 'The copy did not keep every frame time')
    return {'schema': SCHEMA, 'parent_sha256': parent_sha, 'parent': described,
            'copy_sha256': digest(output), 'copy_bytes': output.stat().st_size,
            'frames': len(ticks), 'complete': complete, 'duration_seconds': length,
            'width': size[0], 'height': size[1], 'timing': 'same-relative-pts', 'audio': 'not-copied',
            'made_with': {'tool': 'PyAV ' + av.__version__, 'encoder': ENCODER, 'container': 'mp4', 'options': OPTIONS},
            'use': 'Viewing only. Detections, rules and fingerprints belong to the parent recording.'}


def worker(codes, *, file_bytes, cpu_seconds=None):
    """Wrap one child task: args.json in, progress.json while it runs, record.json or a failure code out."""
    def wrap(task):
        def work(directory):
            from .analysis_worker import constrain, watch_parent_pipe, CPU_SECONDS
            directory = Path(directory)
            if sys.platform != 'linux':
                watch_parent_pipe()
            handle = constrain(cpu_seconds=cpu_seconds or 2 * CPU_SECONDS, file_bytes=file_bytes)
            last = 0
            def write(name, value):
                temporary = directory / (name + '.tmp')
                temporary.write_text(json.dumps(value, allow_nan=False), encoding='utf-8')
                replace(temporary, directory / name, best_effort=name == 'progress.json')
            def progress(frames):
                nonlocal last
                if time.monotonic() - last >= .25:
                    last = time.monotonic()
                    write('progress.json', {'frames': frames})
            try:
                write('record.json', task(directory, json.loads((directory / 'args.json').read_text(encoding='utf-8')), progress))
            except BaseException as error:
                failures.record(directory, error, codes)
                raise
            return handle
        return work
    return wrap


def run_worker(work, directory):
    try:
        if sys.platform == 'linux':
            from .supervision import _owned_child
            _owned_child(int(os.environ['DVR_COPY_PARENT_PID']), work, directory)
        else:
            work(directory)
    except BaseException:
        sys.exit(1)  # Codes only; never native text, paths or recording details.


@worker(failures.PLAYBACK, file_bytes=COPY_BYTES)
def work(directory, arguments, progress):
    return make(arguments['source'], directory / 'copy.mp4', progress)


class CopyError(Exception):
    def __init__(self, code, message, status=409):
        super().__init__(message)
        self.code, self.status = code, status


class PlaybackCopies:
    """One copy at a time, started explicitly and kept in a private temporary folder."""
    module, codes = 'edge.playback_copy', failures.PLAYBACK
    folder_prefix, disk_bytes, artifact = 'intelligent-dvr-copy-', COPY_BYTES, 'copy.mp4'
    texts = {
        'busy': 'Another playable copy is being made. Wait for it or cancel it first.',
        'disk': 'Making a playable copy needs about 600 MiB of free disk space. Free some space, then retry.',
        'cancelled': 'Copy cancelled. The original and its results are unchanged.',
        'time': 'Making the copy took longer than ten minutes. Use a shorter or lower-resolution recording.',
        'failed': 'The playable copy could not be made. Export the recording again from the DVR as MP4, then retry.',
        'missing': 'No playable copy has been made for this recording.',
    }

    def __init__(self, process_factory=subprocess.Popen, wall_seconds=WALL_SECONDS):
        self.process_factory, self.wall_seconds = process_factory, wall_seconds
        self.lock = threading.RLock()
        self.key = self.state = self.thread = self.folder = None
        self.stop = threading.Event()

    @property
    def running(self):
        with self.lock:
            return bool(self.state and self.state['state'] == 'running')

    def start(self, key, source, expected_sha=None, **arguments):
        with self.lock:
            if self.running:
                if self.key == key:
                    return dict(self.state)
                raise CopyError('BUSY', self.texts['busy'])
            if self.key == key and self.state['state'] == 'completed':
                return dict(self.state)
            self._discard()
            self.folder = tempfile.TemporaryDirectory(prefix=self.folder_prefix, ignore_cleanup_errors=True)
            if shutil.disk_usage(self.folder.name).free < self.disk_bytes + 64 * 1024**2:
                self._discard()
                raise CopyError('DISK', self.texts['disk'], 507)
            self.key, self.stop = key, threading.Event()
            self.state = {'state': 'running', 'frames': 0, 'error': None, 'record': None}
            self.thread = threading.Thread(target=self._run, args=(Path(self.folder.name), {'source': str(source), **arguments}, expected_sha), daemon=True)
            self.thread.start()
            return dict(self.state)

    def _run(self, directory, arguments, expected_sha):
        process, outcome = None, {}
        try:
            (directory / 'args.json').write_text(json.dumps(arguments), encoding='utf-8')
            began = time.monotonic()
            process = self.process_factory([sys.executable, '-m', self.module, str(directory)], cwd=ROOT,
                stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                env={**os.environ, 'DVR_COPY_PARENT_PID': str(os.getpid())})
            while process.poll() is None:
                if self.stop.wait(.1):
                    raise CopyError('CANCELLED', self.texts['cancelled'])
                if time.monotonic() - began > self.wall_seconds:
                    raise CopyError('TIME_LIMIT', self.texts['time'])
                with contextlib.suppress(OSError, ValueError, KeyError, TypeError):
                    frames = json.loads((directory / 'progress.json').read_text(encoding='utf-8'))['frames']
                    with self.lock:
                        self.state['frames'] = int(frames)
            if process.returncode != 0:
                code = failures.read(directory, self.codes) or failures.exit_cause(process.returncode)
                raise CopyError(code or 'FAILED', self.codes.get(code, self.texts['failed']))
            record = json.loads((directory / 'record.json').read_text(encoding='utf-8'))
            outcome = {'state': 'completed', 'frames': self.accept(record, expected_sha), 'record': record}
        except CopyError as error:
            outcome = {'state': 'cancelled' if error.code == 'CANCELLED' else 'failed', 'error': {'code': error.code, 'message': str(error)}}
        except Exception:
            outcome = {'state': 'failed', 'error': {'code': 'FAILED', 'message': self.texts['failed']}}
        finally:
            if process:
                if process.poll() is None:
                    process.kill()
                process.wait()
                if getattr(process, 'stdin', None):
                    process.stdin.close()
            if outcome.get('state') != 'completed' and self.artifact:
                with contextlib.suppress(OSError):
                    (directory / self.artifact).unlink(missing_ok=True)
            with self.lock:
                self.state = {**self.state, **outcome}

    def accept(self, record, expected_sha):
        """Check a finished record and return its frame count."""
        if expected_sha is not None and record['parent_sha256'] != expected_sha:
            raise CopyError('COPY_SOURCE', 'The saved original no longer matches its fingerprint. No copy was kept.')
        return record['frames']

    def _get(self, key):
        if self.key != key or self.state is None:
            raise CopyError('NOT_FOUND', self.texts['missing'], 404)
        return self.state

    def status(self, key):
        with self.lock:
            return dict(self._get(key))

    def cancel(self, key):
        with self.lock:
            self._get(key)
            thread = self.thread
            self.stop.set()
        thread.join(timeout=10)
        return self.status(key)

    def open(self, key):
        with self.lock:
            if self._get(key)['state'] != 'completed':
                raise CopyError('NOT_READY', 'The playable copy is not ready.')
            return (Path(self.folder.name) / self.artifact).open('rb')

    def _discard(self):
        if self.folder:
            self.folder.cleanup()
        self.folder = self.key = self.state = None

    def close(self):
        self.stop.set()
        if self.thread:
            self.thread.join(timeout=10)
        with self.lock:
            if not self.running:
                self._discard()


if __name__ == '__main__':
    run_worker(work, sys.argv[1])
