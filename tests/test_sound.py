"""Listening to generated recordings. Tones stand in for speech and alarms; no accuracy claim."""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tarfile
import tempfile
import time
import unittest

from edge import prepare_sound, sound
from edge.failures import Failure
from edge.playback_copy import CopyError

AVAILABLE = all(importlib.util.find_spec(x) for x in ('av', 'cv2', 'numpy', 'onnx'))
# The real models are an optional 320 MB install. Set this to their folder, and DVR_SOUND_CLIPS to a folder
# with speech.wav, speech.txt and alarm.wav, to check them too.
REAL, CLIPS = os.environ.get('DVR_SOUND_MODELS'), os.environ.get('DVR_SOUND_CLIPS')


class Tones:
    """Stands in for the models: a 440 Hz tone is speech, a 3,000 Hz tone is an alarm."""
    names = {'speech': {'name': 'Tone speech', 'language': 'en', 'sha256': 'a' * 64}, 'sounds': {'name': 'Tone sounds', 'sha256': 'b' * 64}}

    def __init__(self, agree=True, said='Your delivery is here.'):
        self.agree, self.said = agree, said

    def restart(self):
        import numpy as np
        self.all, self.at, self.open = np.zeros(0, np.float32), 0, None

    def strength(self, samples, hertz):
        import numpy as np
        wave = np.exp(-2j * np.pi * hertz * np.arange(len(samples)) / sound.RATE)
        return abs(np.dot(samples, wave)) / max(1, len(samples))

    def find(self, samples, last=False):
        import numpy as np
        self.all, out, step = np.concatenate([self.all, samples]), [], sound.RATE // 10
        while self.at + step <= len(self.all):
            speaking = self.strength(self.all[self.at:self.at + step], 440) > .05
            if speaking and self.open is None:
                self.open = self.at
            elif not speaking and self.open is not None:
                out.append((self.open, self.all[self.open:self.at])); self.open = None
            self.at += step
        if last and self.open is not None:
            out.append((self.open, self.all[self.open:])); self.open = None
        return out

    def words(self, samples):
        return self.said

    def tags(self, samples):
        return {'Speech': .9 if self.agree and self.strength(samples, 440) > .01 else .1,
                'Smoke detector, smoke alarm': min(1, 10 * self.strength(samples, 3000)), 'Purr': .9}


class Words(unittest.TestCase):
    def test_noise_notes_and_loops_are_never_kept_as_words(self):
        for text in ('(buzzing)', '[MUSIC]', '*sighs*', '♪♪', ' ', 'thank you. ' * 12):
            self.assertIsNone(sound.clean(text), text)
        self.assertEqual(sound.clean(' (door) Come  in.\n'), 'Come in.')
        self.assertEqual(len(sound.clean(' '.join(f'word{i}' for i in range(400)))), sound.MAX_WORDS)

    def test_every_listed_sound_exists_once(self):
        names = [name for group in sound.KINDS.values() for name in group]
        self.assertEqual(len(names), len(set(names)))

    def test_models_install_whole_or_not_at_all(self):
        files = {'one.bin': b'first' * 9, 'two.txt': b'second'}
        packed = io.BytesIO()
        with tarfile.open(fileobj=packed, mode='w:bz2') as tar:
            for name, data in {**files, '../escape': b'no'}.items():
                info = tarfile.TarInfo(name if name.startswith('.') else 'pack/' + name); info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
        sha = lambda data: hashlib.sha256(data).hexdigest()
        models = {name: {'file': name, 'bytes': len(data), 'sha256': sha(data)} for name, data in files.items()}
        models['vad'] = {'file': 'vad.onnx', 'bytes': 3, 'sha256': sha(b'vad')}
        served = {'x/vad.onnx': b'vad', 'x/pack.tar.bz2': packed.getvalue()}
        archives = [('x/vad.onnx', 3, sha(b'vad'), {None: 'vad'}),
                    ('x/pack.tar.bz2', len(packed.getvalue()), sha(packed.getvalue()), {'pack/one.bin': 'one.bin', 'pack/two.txt': 'two.txt'})]
        with tempfile.TemporaryDirectory() as folder:
            config = Path(folder) / 'catalog.json'; config.write_text('{}')
            go = lambda content: prepare_sound.prepare(config, opener=lambda url: io.BytesIO(content[url.removeprefix(prepare_sound.RELEASES)]),
                                                       archives=archives, models=models, say=lambda text: None)
            with self.assertRaisesRegex(ValueError, 'not the pinned file'):
                go({**served, 'x/pack.tar.bz2': packed.getvalue()[:-1] + b'?'})
            with self.assertRaisesRegex(ValueError, 'not the pinned file'):
                go({**served, 'x/vad.onnx': b'vadx'})
            self.assertEqual([p.name for p in Path(folder).iterdir()], ['catalog.json'])
            target = go(served)
            self.assertEqual({p.name: p.read_bytes() for p in target.iterdir()}, {**files, 'vad.onnx': b'vad'})
            with self.assertRaisesRegex(ValueError, 'left alone'):
                go(served)
            self.assertEqual(sorted(p.name for p in Path(folder).iterdir()), ['catalog.json', 'sound'])


@unittest.skipUnless(AVAILABLE, 'Needs the recording dependencies')
class Listening(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, str(Path(__file__).parent))
        import sound_recording as made
        cls.made = made
        cls.folder = tempfile.TemporaryDirectory(); cls.addClassCleanup(cls.folder.cleanup)
        cls.root = Path(cls.folder.name)
        cls.sound = made.samples(40, [(8, 12, made.SPEECH, .2), (20, 26, made.ALARM, .3)], silent=[(30, 35)])
        cls.video = made.write(cls.root / 'yard.webm', 40, cls.sound)
        cls.mute = made.write(cls.root / 'mute.webm', 3)

    def near(self, found, *times, within=.3):
        self.assertEqual(len(found), len(times), found)
        for e, (start, end) in zip(found, times):
            self.assertAlmostEqual(e['start'], start, delta=within); self.assertAlmostEqual(e['end'], end, delta=within)

    def test_speech_alarm_and_loud_moments_are_placed_where_they_are(self):
        seen = []
        record = sound.listen(self.video, seen.append, models=Tones(), state='listened')
        self.near(record['speech']['found'], (8, 12))
        self.assertEqual(record['speech']['found'][0]['words'], 'Your delivery is here.')
        self.near(record['sounds']['found'], (20, 26), within=2.1)
        self.assertEqual([e['kind'] for e in record['sounds']['found']], ['alarm'])
        # The jump back from a true silence to quiet noise is not loud.
        self.assertEqual([round(e['start']) for e in record['loud']['found']], [8, 20])
        # Five seconds without any signal are not time that was listened to.
        self.assertEqual(len(record['no_signal']), 1)
        self.assertAlmostEqual(record['no_signal'][0][0], 30, delta=.3); self.assertAlmostEqual(record['no_signal'][0][1], 35, delta=.3)
        self.assertEqual(len(record['listened']), 2)
        self.assertEqual(record['stopped'], None); self.assertGreater(len(set(seen)), 30)
        json.dumps(record, allow_nan=False)

    def test_speech_needs_both_models_and_keeps_unclear_words_apart(self):
        self.assertEqual(sound.listen(self.video, models=Tones(agree=False), state='listened')['speech']['found'], [])
        unclear = sound.listen(self.video, models=Tones(said='(buzzing)'), state='listened')['speech']['found']
        self.assertEqual([e['words'] for e in unclear], [None])

    def test_a_recording_without_sound_says_so(self):
        record = sound.listen(self.mute, models=Tones(), state='listened')
        self.assertIsNone(record['track']); self.assertEqual(record['listened'], []); self.assertEqual(record['speech']['found'], [])

    def test_sound_that_starts_late_or_has_a_hole_keeps_its_own_times(self):
        late = sound.listen(self.made.write(self.root / 'late.mp4', 24, self.sound[:20 * 16000], codec='aac', late=3.), models=Tones(), state='listened')
        self.near(late['speech']['found'], (11, 15)); self.assertAlmostEqual(late['listened'][0][0], 3, delta=.2)
        holed = sound.listen(self.made.write(self.root / 'holed.webm', 20, self.sound[:20 * 16000], lost=(3, 6)), models=Tones(), state='listened')
        self.near(holed['speech']['found'], (8, 12))
        self.assertEqual(len(holed['listened']), 2, holed['listened'])
        self.assertAlmostEqual(holed['listened'][1][0], 6, delta=.3)

    def test_an_early_stop_keeps_what_was_heard(self):
        asked = []
        def stop():
            asked.append(1)
            return len(asked) > 14 * 50  # Opus packets are 20 ms long.
        record = sound.listen(self.video, models=Tones(), state='listened', stop=stop)
        self.assertEqual(record['stopped'], 'stopped'); self.assertAlmostEqual(record['read_until'], 14, delta=.5)
        self.near(record['speech']['found'], (8, 12)); self.assertEqual(record['sounds']['found'], [])
        self.assertLess(record['listened'][-1][1], 15)
        self.assertEqual(sound.listen(self.video, work_seconds=-1)['stopped'], 'limit')

    def test_files_without_a_picture_are_refused(self):
        bad = self.root / 'bad.mp4'; bad.write_bytes(b'\0\0\0\x18ftypisom' + bytes(64))
        with self.assertRaises(Exception) as caught:
            sound.listen(bad)
        self.assertEqual(caught.exception.failure, 'SOUND_SOURCE')

    def test_the_service_listens_stops_and_never_overlaps_other_work(self):
        from edge.local_service import JobError, Jobs, copy_path, load_catalog
        from local_analysis_fixture import build
        build(self.root / 'service')
        jobs = Jobs(self.root / 'service/recordings', load_catalog(self.root / 'service/config.json'), backend='opencv-cpu', sound_models=self.root / 'none')
        self.addCleanup(jobs.close)
        sha = hashlib.sha256(self.video.read_bytes()).hexdigest()
        def wait(key):
            deadline = time.monotonic() + 60
            while jobs.copy_call('sound', 'status', key)['state'] == 'running' and time.monotonic() < deadline:
                time.sleep(.05)
            return jobs.copy_call('sound', 'status', key)
        jobs.start_copy('sound', 'a', self.video, sha)
        for refused in (lambda: jobs.start_copy('playback', 'a', self.video), lambda: jobs.start_copy('sound', 'b', self.video), lambda: jobs.claim('recorder')):
            with self.assertRaises(JobError) as caught:
                refused()
            self.assertEqual(caught.exception.code, 'BUSY')
        done = wait('a')
        self.assertEqual(done['state'], 'completed', done)
        self.assertEqual(done['record']['speech'], {'state': 'not-installed', 'model': None, 'found': []})
        self.assertEqual([round(e['start']) for e in done['record']['loud']['found']], [8, 20])
        # A stop asked for before the first sound still ends the step, with a record or as cancelled.
        jobs.start_copy('sound', 'a', self.video, sha)
        self.assertIn(jobs.copy_call('sound', 'cancel', 'a')['state'], ('completed', 'cancelled'))
        jobs.start_copy('sound', 'a', self.video, '0' * 64)
        self.assertEqual(wait('a')['state'], 'failed')  # Another recording's fingerprint.
        key = 'a' * 32
        self.assertEqual(copy_path(f'/api/analysis/whole/runs/{key}/sound/cancel'), ('analysis/whole/runs', key, 'sound', '/cancel', None))
        self.assertEqual(copy_path(f'/api/library/items/{key}/sound'), ('library/items', key, 'sound', None, None))
        self.assertEqual(copy_path(f'/api/analysis/jobs/{key}/playback/video'), ('analysis/jobs', key, None, None, '/video'))
        for path in (f'/api/analysis/whole/runs/{key}/movement', f'/api/analysis/whole/runs/{key}/playback', f'/api/analysis/whole/runs/{key}/sound/video'):
            self.assertIsNone(copy_path(path))

    def test_changed_model_files_are_not_used(self):
        folder = self.root / 'changed'; folder.mkdir(exist_ok=True)
        for spec in sound.MODELS.values():
            (folder / spec['file']).write_bytes(b'x')
        models, state = sound.load_models(folder)
        self.assertIsNone(models); self.assertIn(state, ('unusable', 'not-installed'))

    @unittest.skipUnless(REAL and CLIPS, 'Needs the optional speech and sound models')
    def test_the_real_models_hear_known_speech_and_a_known_alarm_and_nothing_in_noise(self):
        import re
        import wave
        import numpy as np
        def clip(name):
            with wave.open(str(Path(CLIPS) / name)) as file:
                data = np.frombuffer(file.readframes(file.getnframes()), np.int16).reshape(-1, file.getnchannels()).mean(1) / 32768
                count = int(len(data) * sound.RATE / file.getframerate())
                return np.interp(np.arange(count) * file.getframerate() / sound.RATE, np.arange(len(data)), data).astype(np.float32)
        speech, alarm = clip('speech.wav'), clip('alarm.wav')[:6 * sound.RATE]
        track = self.made.samples(40)
        track[10 * 16000:10 * 16000 + len(speech)] += speech; track[28 * 16000:28 * 16000 + len(alarm)] += alarm
        models, state = sound.load_models(REAL)
        self.assertEqual(state, 'listened')
        record = sound.listen(self.made.write(self.root / 'real.webm', 40, track), models=models, state=state)
        words = lambda text: re.findall(r"[a-z']+", text.lower())
        said, heard = words((Path(CLIPS) / 'speech.txt').read_text()), words(' '.join(e['words'] or '' for e in record['speech']['found']))
        self.assertGreaterEqual(len([w for w in said if w in heard]) / len(said), .9, heard)
        self.assertAlmostEqual(record['speech']['found'][0]['start'], 10, delta=1)
        self.assertTrue(all(10 <= e['start'] + 1 and e['end'] <= 11 + len(speech) / 16000 for e in record['speech']['found']))
        alarms = [e for e in record['sounds']['found'] if e['kind'] == 'alarm']
        self.assertEqual(len(alarms), 1); self.assertAlmostEqual(alarms[0]['start'], 28, delta=2.5)
        quiet = sound.listen(self.made.write(self.root / 'quiet.webm', 30, self.made.samples(30)), models=models, state=state)
        self.assertEqual((quiet['speech']['found'], quiet['sounds']['found'], quiet['loud']['found']), ([], [], []))


if __name__ == '__main__':
    unittest.main()
