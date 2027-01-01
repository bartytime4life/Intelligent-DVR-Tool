"""Every row of docs/recording-formats.md, on generated files. Shapes only; no accuracy claim."""
import contextlib
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import tempfile
import time
import unittest

from edge import failures
from edge.evaluation import digest, read_json, validate_clock
from edge.media_coverage import container_format, transport_stream, verify
from edge.playback_copy import CopyError, PlaybackCopies, make

AVAILABLE = all(importlib.util.find_spec(x) for x in ('av', 'cv2', 'numpy', 'onnx'))
CHECKED = ('inventory-matched', 'completed')
UNCHECKED = ('unverified', 'partial')  # Transport streams carry no frame count or length to check against.
EXPECTED = {
    'h264.mp4': CHECKED, 'h264.mov': CHECKED, 'h264.mkv': CHECKED, 'h264.avi': CHECKED, 'mjpeg.avi': CHECKED,
    'mpeg4.avi': CHECKED, 'vp9.webm': CHECKED, 'h265.mp4': CHECKED, 'h265.mkv': CHECKED, 'h265-10bit.mkv': CHECKED,
    'variable.mp4': CHECKED, 'variable-h265.mkv': CHECKED, 'rotated.mp4': CHECKED, 'rotated-h265.mp4': CHECKED,
    'h264.ts': UNCHECKED, 'h265.ts': UNCHECKED, 'h265-audio.ts': UNCHECKED, 'mpeg2.ts': UNCHECKED, 'h264.m2ts': UNCHECKED,
    'av1.mp4': 'NO_FRAMES', 'raw.h264': 'MEDIA_UNSUPPORTED', 'lost-packets.ts': 'MEDIA_CORRUPT',
}


class TransportStreamHeaderTest(unittest.TestCase):
    def test_only_repeated_sync_bytes_identify_a_stream(self):
        packet = b'\x47' + bytes(187)
        self.assertEqual(container_format(packet * 6), 'mpegts')
        self.assertTrue(transport_stream((bytes(4) + packet) * 6))
        for data in (b'', b'G' * 4, packet * 3, b'GIF89a' + bytes(1018), packet * 2 + bytes(648)):
            self.assertFalse(transport_stream(data))


@unittest.skipUnless(AVAILABLE, 'Install optional edge native test dependencies')
class RecordingFormatsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from local_analysis_fixture import build
        from recording_formats import ROWS, arrival_times, rotated, write
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.root = Path(temp.name)
        build(cls.root)
        cls.files = cls.root / 'formats'
        cls.files.mkdir()
        for name, settings in ROWS.items():
            write(cls.files / name, **settings)
        rotated(cls.files / 'h264.mp4', cls.files / 'rotated.mp4', 1)
        rotated(cls.files / 'h265.mp4', cls.files / 'rotated-h265.mp4', 3)
        arrival_times(cls.files / 'h264.ts', cls.files / 'h264.m2ts')
        data = bytearray((cls.files / 'h264.ts').read_bytes())
        middle = len(data) // 188 // 2
        del data[188 * middle:188 * (middle + 4)]
        (cls.files / 'lost-packets.ts').write_bytes(data)

    def analyze(self, name):
        from edge.analyze import main
        out = Path(tempfile.mkdtemp(dir=self.root))
        with contextlib.redirect_stdout(io.StringIO()):
            main(['--video', str(self.files / name), '--model', str(self.root / 'fixture.onnx'), '--labels', str(self.root / 'labels.json'),
                  '--rules', str(self.root / 'rules.json'), '--output', str(out / 'receipt.json'), '--review-output', str(out / 'review.json')],
                 local_capture=True)
        return read_json(out / 'review.json')

    def opencv_reads(self, name):
        import cv2
        capture = cv2.VideoCapture(str(self.files / name))
        try:
            return capture.read()[0]
        finally:
            capture.release()

    def test_each_row_works_or_says_what_to_do_next(self):
        self.assertEqual({p.name for p in self.files.iterdir()}, set(EXPECTED))
        for name, expected in EXPECTED.items():
            # Only some OpenCV builds read AV1. Where one does, the whole file must be analyzed.
            if name == 'av1.mp4' and self.opencv_reads(name):
                expected = CHECKED
            with self.subTest(name=name):
                before = digest(self.files / name)
                if isinstance(expected, str):
                    with self.assertRaises(Exception) as caught:
                        self.analyze(name)
                    self.assertEqual(failures.code_of(caught.exception), expected)
                    self.assertRegex(failures.ANALYSIS[expected], r'Export|Keep the original|supported local video')
                else:
                    review = self.analyze(name)
                    receipt, trace = review['receipt'], review['trace']
                    self.assertEqual((receipt['media_coverage']['status'], receipt['state']), expected)
                    self.assertEqual((receipt['frames_read'], receipt['decision_clock']), (30, 'source-pts-v1'))
                    validate_clock(trace, receipt)
                    size = (trace['frames'][0]['width'], trace['frames'][0]['height'])
                    self.assertEqual(size, (240, 320) if name.startswith('rotated') else (320, 240))
                self.assertEqual(digest(self.files / name), before)

    def test_a_copy_keeps_every_frame_time_and_looks_like_the_original(self):
        import av
        import cv2
        import numpy as np
        def pictures(path):
            capture, found = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG), []
            while (read := capture.read())[0]:
                found.append(read[1])
            capture.release()
            return found
        for name in ('h265.ts', 'h265-audio.ts', 'h264.m2ts', 'h265-10bit.mkv', 'variable-h265.mkv', 'variable.mp4',
                     'rotated-h265.mp4', 'rotated.mp4', 'mjpeg.avi', 'mpeg4.avi'):
            with self.subTest(name=name):
                source, output = self.files / name, self.root / ('copy-' + name + '.mp4')
                before, timeline = digest(source), {}
                verify(source, before, 30, timeline=timeline)
                record = make(source, output)
                self.assertEqual((record['parent_sha256'], record['copy_sha256']), (before, digest(output)))
                self.assertEqual(digest(source), before)
                self.assertEqual((record['frames'], record['complete']), (30, True))
                self.assertEqual((record['width'], record['height']), (timeline['width'], timeline['height']))
                with av.open(str(output)) as copy:
                    self.assertEqual((len(copy.streams), copy.streams.video[0].codec_context.name), (1, 'vp9'))
                    times = [float(f.pts * f.time_base) for f in copy.decode(video=0)]
                np.testing.assert_allclose(times, [f['source_seconds'] for f in timeline['frames']], rtol=0, atol=1e-9)
                for original, copied in zip(pictures(source)[::7], pictures(output)[::7], strict=True):
                    self.assertEqual(original.shape, copied.shape)
                    self.assertLess(np.abs(original.astype(int) - copied).mean(), 5)

    def test_a_copy_reports_its_frame_limit_and_refuses_damage(self):
        record = make(self.files / 'h265.mp4', self.root / 'short.mp4', max_frames=7)
        self.assertEqual((record['frames'], record['complete']), (7, False))
        with self.assertRaises(failures.Failure) as caught:
            make(self.files / 'h265.mp4', self.root / 'large.mp4', max_bytes=100)
        self.assertEqual(caught.exception.failure, 'COPY_SIZE')
        with self.assertRaises(Exception) as caught:
            make(self.files / 'lost-packets.ts', self.root / 'damaged.mp4')
        self.assertEqual(failures.code_of(caught.exception), 'COPY_SOURCE')

    def finish(self, copies, key):
        deadline = time.monotonic() + 60
        while copies.status(key)['state'] == 'running' and time.monotonic() < deadline:
            time.sleep(.05)
        return copies.status(key)

    def test_the_real_worker_makes_checks_reuses_and_removes_one_copy(self):
        copies = PlaybackCopies()
        self.addCleanup(copies.close)
        source = self.files / 'h265.ts'
        with self.assertRaises(CopyError):
            copies.status('a')
        copies.start('a', source, digest(source))
        state = self.finish(copies, 'a')
        self.assertEqual((state['state'], state['error']), ('completed', None))
        folder = Path(copies.folder.name)
        with copies.open('a') as stream:
            self.assertEqual(stream.read(8)[4:], b'ftyp')
        self.assertEqual(copies.start('a', source)['record'], state['record'])
        # A source that no longer matches its saved fingerprint leaves no copy.
        copies.start('b', source, '0' * 64)
        self.assertFalse(folder.exists())
        state = self.finish(copies, 'b')
        self.assertEqual((state['state'], state['error']['code'], state['record']), ('failed', 'COPY_SOURCE', None))
        with self.assertRaises(CopyError):
            copies.open('b')
        with self.assertRaises(CopyError):
            copies.status('a')

    def test_cancel_stops_the_worker(self):
        class Slow:
            returncode, stdin = None, None
            def __init__(self, *args, **kwargs): pass
            def poll(self): return self.returncode
            def kill(self): self.returncode = -9
            def wait(self): return self.returncode
        copies = PlaybackCopies(process_factory=Slow)
        self.addCleanup(copies.close)
        copies.start('a', self.files / 'h265.ts')
        with self.assertRaises(CopyError):
            copies.start('b', self.files / 'h264.ts')
        state = copies.cancel('a')
        self.assertEqual((state['state'], copies.running), ('cancelled', False))

    def test_service_lists_needed_exports_and_keeps_copies_apart_from_jobs(self):
        from edge.local_service import JobError, Jobs, load_catalog
        recordings = self.root / 'recordings'
        shutil.copyfile(self.files / 'h265.ts', recordings / 'yard.ts')
        for name in ('gate.dav', 'raw.h264', 'notes.txt'):
            (recordings / name).write_bytes(b'x' * 64)
        jobs = Jobs(recordings, load_catalog(self.root / 'config.json'), backend='opencv-cpu')
        self.addCleanup(jobs.close)
        listed = jobs.available()
        self.assertEqual({item['name'] for item in listed['unsupported']}, {'gate.dav', 'raw.h264'})
        self.assertTrue(all('Export' in item['message'] or 'export' in item['message'] for item in listed['unsupported']))
        choice = next(item['id'] for item in listed['recordings'] if item['name'] == 'yard.ts')
        request = {'recording': choice, 'model': 'synthetic', 'rules': 'presence'}
        job = jobs.start(request)
        with self.assertRaises(JobError):
            jobs.start_copy('playback', 'a', self.files / 'h265.ts')  # Never beside a running analysis.
        jobs.thread.join(60)
        job = jobs.snapshot(job['id'])
        self.assertEqual((job['state'], job['result_state'], job['error']), ('completed', 'partial', None))
        source, mime = jobs.artifact(job['id'], 'source')
        self.assertEqual(mime, 'video/mp2t')
        jobs.start_copy('playback', 'a', source)
        with self.assertRaises(JobError) as caught:
            jobs.start(request)
        self.assertEqual(caught.exception.code, 'BUSY')
        self.assertEqual(self.finish(jobs.playback, 'a')['state'], 'completed')
        self.assertEqual(json.loads((source.parent / 'review.json').read_text())['receipt']['source_sha256'],
                         jobs.playback.status('a')['record']['parent_sha256'])

    @unittest.skipUnless(os.environ.get('DVR_TEST_SOCKETS') == '1', 'Set DVR_TEST_SOCKETS=1 to open loopback sockets')
    def test_backup_copies_use_the_same_guarded_routes(self):
        import threading
        from types import SimpleNamespace
        import urllib.error
        import urllib.request
        from edge.local_service import Jobs, LocalServer, load_catalog
        source, item = self.files / 'h265.mp4', 'c' * 32
        jobs = Jobs(self.root / 'recordings', load_catalog(self.root / 'config.json'), backend='opencv-cpu')
        self.addCleanup(jobs.close)
        library = SimpleNamespace(copy_source=lambda wanted: (source, digest(source)) if wanted == item else None)
        server = LocalServer(0, jobs, self.root, library=library)
        self.addCleanup(server.server_close)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        def call(path, body=None, token=jobs.token, task='playback'):
            request = urllib.request.Request(f'{server.origin}/api/library/items/{item}/{task}{path}', data=body,
                headers={'X-DVR-Token': token, 'Content-Type': 'application/json'})
            try:
                with urllib.request.urlopen(request, timeout=10) as response:
                    return response.status, response.read()
            except urllib.error.HTTPError as error:
                with error:
                    return error.code, error.read()
        self.assertEqual(call('', b'{}', token='wrong')[0], 403)
        self.assertEqual(call('', b'{"path":"/etc"}')[0], 400)
        self.assertEqual(call('')[0], 404)
        self.assertEqual(call('', b'{}')[0], 202)
        self.assertEqual(self.finish(jobs.playback, 'library/items/' + item)['state'], 'completed')
        record = json.loads(call('')[1])['record']
        status, video = call('/video')
        self.assertEqual((status, hashlib.sha256(video).hexdigest()), (200, record['copy_sha256']))
        self.assertEqual(json.loads(call('/cancel', b'{}')[1])['state'], 'completed')  # Nothing left to cancel.
        # Movement uses the same routes, and reads the saved result kept beside the original.
        self.assertEqual(call('', b'{}', token='wrong', task='movement')[0], 403)
        self.assertEqual(call('', task='movement')[0], 404)
        self.assertEqual(call('/video', task='movement')[0], 404)
        review = self.files / 'review.json'
        review.write_text(json.dumps({'receipt': {}, 'trace': {'source_sha256': digest(source), 'tracking': None}}))
        self.addCleanup(review.unlink)
        self.assertEqual(call('', b'{}', task='movement')[0], 202)
        state = self.finish(jobs.movement, 'library/items/' + item)
        self.assertEqual(state['error']['code'], 'MOVEMENT_TRACKS')
        self.assertEqual(json.loads(call('/cancel', b'{}', task='movement')[1])['state'], 'failed')


if __name__ == '__main__':
    unittest.main()
