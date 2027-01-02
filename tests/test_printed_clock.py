"""Reading the clock printed on generated recordings. A stand-in reads drawn letters; no accuracy claim."""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
import zipfile

from edge import prepare_clock, printed_clock


AVAILABLE = all(importlib.util.find_spec(x) for x in ('av', 'cv2', 'numpy', 'onnx'))
REAL = os.environ.get('DVR_CLOCK_MODELS')  # The optional 15 MB install. Set this to its folder to check it too.
sys.path.insert(0, str(Path(__file__).parent))


class Letters:
    """Stands in for the two models: it knows where the test prints, and compares letters with the drawn alphabet."""
    name = {'name': 'Drawn letters', 'sha256': 'a' * 64}

    def __init__(self, *places):
        import cv2
        import numpy as np
        import clock_recording as made
        self.np, self.made, self.places = np, made, places or ((10, 6, 21),)
        self.letters = ''.join(sorted(set(made.GLYPHS)))
        self.bank = np.stack([self.ink(made.glyph(x, np, cv2)).ravel() for x in self.letters])

    def ink(self, picture):
        return self.np.clip((picture.astype(self.np.float32).min(2) - 196) / 59, -1, 1)

    def find(self, picture):
        W, H = self.made.CELL
        boxes = [[x, y, min(picture.shape[1], x + n * W), y + H] for x, y, n in self.places]
        return [b for b in boxes if b[3] <= picture.shape[0] and b[2] - b[0] > W and abs(self.ink(picture[b[1]:b[3], b[0]:b[2]])).mean() > .25]

    def read(self, line):
        np, (W, H) = self.np, self.made.CELL
        white, best = np.pad(self.ink(line), ((3, 6), (0, W))), None
        for dy in range(8):
            for dx in range(W):
                part = white[dy:dy + H, dx:]
                cells = part[:, :part.shape[1] // W * W].reshape(H, -1, W).transpose(1, 0, 2).reshape(-1, H * W)
                wrong = (cells ** 2).sum(1)[:, None] + (self.bank ** 2).sum(1) - 2 * cells @ self.bank.T
                score = wrong.min(1).sum()
                if best is None or score < best[0]:
                    best = score, ''.join(self.letters[i] for i in wrong.argmin(1)).strip()
        return best[1], .9


class Text(unittest.TestCase):
    def test_time_of_day_and_dates_are_told_from_other_print(self):
        for text, seconds in (('2027-01-13 23:59:40', 86380), ('01/13/2027 12:00:05 AM', 5), ('11.59.40 pm', 86380), ('08: 15: 10', 29710), ('CAM 01', None), ('2027-01-13', None), ('27:00:00', None), ('2027.01.13', None), ('13.01.2027', None), ('2027.01.13 23:59:40', 86380), ('01/13/202712:00:05', 43205)):
            self.assertEqual(printed_clock.second_of_day(text), seconds, text)
        for text in ('2027-01-13', '01/13/2027', '13-Jan-2027', 'Jan 13, 2027', '13.01.27'):
            self.assertTrue(printed_clock.DATE.search(text), text)
        for text in ('CAM 01', '12:00:05', 'CH04 DRIVE'):
            self.assertFalse(printed_clock.DATE.search(text), text)

    def test_the_text_reader_installs_whole_or_not_at_all(self):
        sha = lambda data: hashlib.sha256(data).hexdigest()
        files = {'a.onnx': b'first' * 9, 'b.onnx': b'second'}
        models = {name: {'file': name, 'bytes': len(data), 'sha256': sha(data)} for name, data in files.items()}
        packed = io.BytesIO()
        with zipfile.ZipFile(packed, 'w') as out:
            for name, data in {**{prepare_clock.FOLDER + n: d for n, d in files.items()}, '../escape': b'no', 'setup.py': b'no'}.items():
                out.writestr(name, data)
        data = packed.getvalue()
        with tempfile.TemporaryDirectory() as folder:
            config = Path(folder) / 'catalog.json'; config.write_text('{}')
            go = lambda content, **k: prepare_clock.prepare(config, opener=lambda url: io.BytesIO(content), source=('x', len(data), sha(data)), say=lambda text: None, **{'models': models, **k})
            with self.assertRaisesRegex(ValueError, 'not the pinned file'):
                go(data[:-1] + b'?')
            with self.assertRaisesRegex(ValueError, 'not the pinned file'):
                go(data, models={**models, 'b.onnx': {**models['b.onnx'], 'sha256': '0' * 64}})
            self.assertEqual([p.name for p in Path(folder).iterdir()], ['catalog.json'])
            self.assertEqual({p.name: p.read_bytes() for p in go(data).iterdir()}, files)
            with self.assertRaisesRegex(ValueError, 'left alone'):
                go(data)


@unittest.skipUnless(AVAILABLE, 'Needs the recording dependencies')
class Reading(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import clock_recording as made
        cls.made = made
        cls.folder = tempfile.TemporaryDirectory(); cls.addClassCleanup(cls.folder.cleanup)
        cls.root = Path(cls.folder.name)
        cls.video = made.write(cls.root / 'yard.mp4', 20, made.running())

    def right(self, record, printed, rate=6):
        self.assertTrue(record['readings'])
        for at, text, _ in record['readings']:
            self.assertEqual(text, printed(round(at * rate) / rate), at)

    def test_every_second_is_read_at_its_own_time(self):
        seen = []
        record = printed_clock.read_clock(self.video, seen.append, reader=Letters())
        self.right(record, self.made.running())
        self.assertEqual([round(r[0]) for r in record['readings']], list(range(20)))
        self.assertEqual((record['stopped'], len(record['places']), record['interval_seconds']), (None, 1, 1)); self.assertGreater(len(set(seen)), 15)
        self.assertEqual(record['samples'][0]['seconds'], 0); self.assertEqual([s['seconds'] for s in record['samples']], [0, 10, 19])
        json.dumps(record, allow_nan=False)

    def test_a_date_apart_from_the_time_is_read_with_it_and_other_print_is_left_out(self):
        date, clock = self.made.running('%Y-%m-%d'), self.made.running('%H:%M:%S')
        video = self.made.write(self.root / 'apart.mp4', 6, lambda t: (date(t), clock(t)), at=((10, 6), (340, 6)), extra=('SJ 14', (200, 120)))
        record = printed_clock.read_clock(video, reader=Letters((10, 6, 12), (340, 6, 9), (200, 120, 6)))
        self.assertEqual(len(record['places']), 2)
        self.right(record, lambda t: f'{date(t)} {clock(t)}')
        self.assertNotIn('SJ', json.dumps([r[1] for r in record['readings']]))

    def test_a_date_written_with_dots_is_not_taken_for_the_time(self):
        class Lines:  # Every line is one row of the picture; its first pixel says which.
            def __init__(self, *texts): self.texts = texts
            def find(self, picture): return [[0, 30 * n, 100, 30 * n + 20] for n in range(len(self.texts))]
            def read(self, line): return self.texts[int(line[0, 0, 0])], .9
        import numpy as np
        picture = np.repeat(np.arange(4, dtype=np.uint8), 30)[:, None, None] * np.ones((1, 100, 3), np.uint8)
        for texts, expected in ((('2027.01.13', '12:34:56', 'CAM 1'), [0, 1]), (('12:34:56', '13.01.27'), [1, 0]), (('2027.01.13 12:34:56', 'x'), [0]), (('2027-01-13', '11.59.40'), [0, 1]), (('2027.01.13', 'CAM 1'), [])):
            places = printed_clock.locate(Lines(*texts), [picture] * 3)
            self.assertEqual([int(p[1]) // 30 for p in places], expected, texts)

    def test_no_clock_or_a_wrong_area_gives_no_readings(self):
        blank = self.made.write(self.root / 'blank.mp4', 3, lambda t: None)
        for record in (printed_clock.read_clock(blank, reader=Letters()), printed_clock.read_clock(self.video, reader=Letters(), area=[.5, .5, .4, .4])):
            self.assertEqual((record['places'], record['readings'], record['samples']), ([], [], []))

    def test_a_long_recording_is_sampled_and_a_jump_is_looked_at_closely(self):
        printed = self.made.running(skip=[(1000.5, 300)])
        video = self.made.write(self.root / 'long.mp4', 1500, printed, rate=2, keyframe=20)
        record = printed_clock.read_clock(video, reader=Letters())
        self.assertEqual(record['interval_seconds'], 2.5); self.right(record, printed, 2)
        agree = [printed_clock.agree(a, b) for a, b in zip(record['readings'], record['readings'][1:])]
        self.assertEqual(agree.count(False), 1)
        a, b = record['readings'][agree.index(False)][0], record['readings'][agree.index(False) + 1][0]
        self.assertLess(a, 1000.5); self.assertGreaterEqual(b, 1000.5); self.assertLessEqual(b - a, 1)
        self.assertLess(len(record['readings']), 220)  # Only pictures from which decoding can start are read.

    def test_an_early_stop_keeps_what_was_read(self):
        asked = []
        record = printed_clock.read_clock(self.video, reader=Letters(), stop=lambda: asked.append(1) or len(asked) > printed_clock.LOOKS + 7)
        self.assertEqual(record['stopped'], 'stopped'); self.assertEqual(len(record['readings']), 7); self.assertEqual(record['read_until'], 6)
        self.assertEqual(printed_clock.read_clock(self.video, reader=Letters(), work_seconds=-1)['stopped'], 'limit')

    def test_the_service_says_when_the_reader_is_missing_and_checks_the_area(self):
        from edge.local_service import JobError, Jobs, clock_area, copy_path, load_catalog
        from local_analysis_fixture import build
        build(self.root / 'service')
        jobs = Jobs(self.root / 'service/recordings', load_catalog(self.root / 'service/config.json'), backend='opencv-cpu', clock_models=self.root / 'none')
        self.addCleanup(jobs.close)
        jobs.start_copy('clock', 'a', self.video, area=[0, 0, .5, .2])
        with self.assertRaises(JobError):
            jobs.start_copy('sound', 'a', self.video)
        deadline = time.monotonic() + 60
        while (state := jobs.copy_call('clock', 'status', 'a'))['state'] == 'running' and time.monotonic() < deadline:
            time.sleep(.05)
        self.assertEqual((state['state'], state['error']['code']), ('failed', 'CLOCK_MODELS')); self.assertIn('not installed', state['error']['message'])
        key = 'a' * 32
        self.assertEqual(copy_path(f'/api/analysis/whole/runs/{key}/clock'), ('analysis/whole/runs', key, 'clock', None, None))
        self.assertIsNone(clock_area({})); self.assertEqual(clock_area({'area': [0, 0, 1, .2]}), [0, 0, 1, .2])
        for body in ([], {'x': 1}, {'area': None}, {'area': [0, 0, 1]}, {'area': [0, 0, 1, 'x']}, {'area': [.5, 0, .6, .2]}, {'area': [0, 0, 0, .2]}, {'area': [0, 0, True, .2]}):
            with self.assertRaises(JobError):
                clock_area(body)

    def test_changed_model_files_are_not_used(self):
        folder = self.root / 'changed'; folder.mkdir(exist_ok=True)
        for spec in printed_clock.MODELS.values():
            (folder / spec['file']).write_bytes(b'x')
        self.assertEqual(printed_clock.load_reader(folder), (None, 'CLOCK_MODELS_UNUSABLE'))
        bad = self.root / 'bad.mp4'; bad.write_bytes(b'\0\0\0\x18ftypisom' + bytes(64))
        with self.assertRaises(Exception) as caught:
            printed_clock.read_clock(bad, reader=Letters())
        self.assertEqual(caught.exception.failure, 'CLOCK_SOURCE')

    @unittest.skipUnless(REAL, 'Needs the optional text reader')
    def test_the_real_reader_reads_common_layouts(self):
        reader, problem = printed_clock.load_reader(REAL)
        self.assertIsNone(problem)
        for form in self.made.FORMS:
            printed = self.made.running(form)
            record = printed_clock.read_clock(self.made.write(self.root / f'{form}.mp4', 12, printed), reader=reader)
            wrong = [r for r in record['readings'] if r[1].replace(' ', '') != printed(round(r[0] * 6) / 6).replace(' ', '')]
            self.assertEqual(len(record['readings']), 12); self.assertLessEqual(len(wrong), 1, (form, wrong))


if __name__ == '__main__':
    unittest.main()
