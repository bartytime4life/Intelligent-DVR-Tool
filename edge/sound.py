"""Listen to the sound track of one analyzed recording. Explicit, local and temporary.

Three separate things come out. Sudden loud moments are plain arithmetic and always work. Speech with its
words, and a short list of recognizable sounds, need the optional models from edge/prepare_sound.py. Time
without a sound track, without any signal, or after an early stop is kept apart from time that was listened
to, so silence in the file never reads as "nothing was heard". No voice is tied to a person.
"""
import json
import math
from pathlib import Path
import re
import sys
import time

from . import failures
from .failures import Failure, failing
from .media_coverage import open_strict
from .playback_copy import PlaybackCopies, run_worker, worker

SCHEMA = 'intelligent-dvr.sound.v1'
METHOD = 'decoded-audio-v1'
RATE = 16000
BLOCK = RATE // 10                  # Levels are kept for every tenth of a second.
GAP_SECONDS = .1                    # A larger jump in the sound track's own times starts a new stretch.
NO_SIGNAL, NO_SIGNAL_BLOCKS = 6e-5, 20  # Two seconds of samples that are all zero, give or take one step.
LOUD = {'rise_db': 25, 'level_db': -30, 'before_seconds': 10, 'least_before_seconds': 3, 'join_seconds': 1}
FLOOR_DB = -60
WINDOW, HOP = 4, 2                  # Seconds given to the sound model, and the step between looks.
SOUND_SCORE, SPEECH_SCORE = .4, .4
MAX_SPEECH, MAX_SOUNDS, MAX_LOUD, MAX_WORDS = 3000, 1000, 500, 600
WORK_SECONDS, WALL_SECONDS, STOP_SECONDS = 3600, 4200, 25
RESULT_BYTES = 16 * 1024**2

# What the sound model's own class names are listed as. Everything else it can name is left out.
KINDS = {
    'alarm': ('Alarm', 'Fire alarm', 'Smoke detector, smoke alarm', 'Car alarm', 'Buzzer', 'Alarm clock'),
    'siren': ('Siren', 'Civil defense siren', 'Police car (siren)', 'Ambulance (siren)', 'Fire engine, fire truck (siren)'),
    'dog': ('Dog', 'Bark', 'Bow-wow', 'Howl', 'Yip'),
    'glass': ('Glass', 'Shatter'),
    'shouting': ('Shout', 'Yell', 'Screaming', 'Children shouting'),
    'horn': ('Vehicle horn, car horn, honking', 'Air horn, truck horn', 'Toot'),
    'bang': ('Explosion', 'Gunshot, gunfire', 'Fireworks', 'Firecracker', 'Burst, pop', 'Bang', 'Slam', 'Thump, thud'),
    'knock': ('Knock', 'Doorbell', 'Ding-dong'),
    'baby': ('Baby cry, infant cry',),
}
SPEECH_CLASSES = ('Speech', 'Male speech, man speaking', 'Female speech, woman speaking', 'Child speech, kid speaking', 'Conversation', 'Narration, monologue')

MODELS = {
    'speech-finder': {'file': 'silero_vad.onnx', 'bytes': 643854, 'license': 'MIT',
                      'sha256': '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6'},
    'words-encoder': {'file': 'base.en-encoder.int8.onnx', 'bytes': 29120534, 'license': 'Apache-2.0',
                      'sha256': 'ef6b936f4c9b1d90a3b68634b60c4ed8576b26172b33c2535ec0e933c9edb823'},
    'words-decoder': {'file': 'base.en-decoder.int8.onnx', 'bytes': 130669978, 'license': 'Apache-2.0',
                      'sha256': 'f7162ad6db2dbef16cfaeaa7f945b9d7dd9c1b8d472f6aca82f2273d185e4d41'},
    'words-tokens': {'file': 'base.en-tokens.txt', 'bytes': 835554, 'license': 'Apache-2.0',
                     'sha256': '306cd27f03c1a714eca7108e03d66b7dc042abe8c258b44c199a7ed9838dd930'},
    'sounds': {'file': 'audio-tagging.int8.onnx', 'bytes': 27038066, 'license': 'Apache-2.0',
               'sha256': '69304b8a1b96bbe6b7d16c24079f0732c65faf3568a14cb82a8238c709afe76c'},
    'sounds-labels': {'file': 'class_labels_indices.csv', 'bytes': 14675, 'license': 'Apache-2.0',
                      'sha256': 'cdd1049833c4b86127c2773ac0d14a2754b6a6d0d1798002ed5c66e699708429'},
}
NAMES = {'speech': {'name': 'Whisper base.en (int8) after Silero VAD', 'language': 'en', 'sha256': MODELS['words-decoder']['sha256']},
         'sounds': {'name': 'Zipformer small audio tagging (int8)', 'sha256': MODELS['sounds']['sha256']}}


def clean(text):
    """The words of one stretch, or None when the model returned only a noise note or a loop."""
    text = re.sub(r'\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫]+', ' ', str(text))
    text = ' '.join(''.join(c if c.isprintable() else ' ' for c in text).split())
    words = re.findall(r"[\w']+", text.lower())
    if not words or (len(words) >= 8 and len(set(words)) <= len(words) // 4):
        return None
    return text[:MAX_WORDS]


def verified(path, spec):
    from .analyze import digest
    from .evaluation import local_file
    path = local_file(path)
    if path.stat().st_size != spec['bytes'] or digest(path) != spec['sha256']:
        raise ValueError('Not the pinned model file')
    return path


class Models:
    """The optional pinned models, run by sherpa-onnx on the CPU."""
    names = NAMES

    def __init__(self, folder):
        import sherpa_onnx as engine
        path = {key: str(verified(Path(folder) / spec['file'], spec)) for key, spec in MODELS.items()}
        self.recognizer = engine.OfflineRecognizer.from_whisper(
            encoder=path['words-encoder'], decoder=path['words-decoder'], tokens=path['words-tokens'], num_threads=2)
        self.tagger = engine.AudioTagging(engine.AudioTaggingConfig(model=engine.AudioTaggingModelConfig(
            zipformer=engine.OfflineZipformerAudioTaggingModelConfig(model=path['sounds']), num_threads=2),
            labels=path['sounds-labels'], top_k=20))
        config = engine.VadModelConfig()
        config.silero_vad.model = path['speech-finder']
        config.silero_vad.threshold, config.silero_vad.min_silence_duration = .5, .6
        config.silero_vad.min_speech_duration, config.silero_vad.max_speech_duration = .25, 20
        config.sample_rate = RATE
        self.finder = engine.VoiceActivityDetector(config, buffer_size_in_seconds=60)
        self.rest = None

    def restart(self):
        self.finder.reset()
        self.rest = None

    def find(self, samples, last=False):
        """Give more samples. Returns finished stretches of speech as (first sample, samples)."""
        import numpy as np
        self.rest = samples if self.rest is None else np.concatenate([self.rest, samples])
        whole = len(self.rest) // 512 * 512
        for at in range(0, whole, 512):
            self.finder.accept_waveform(self.rest[at:at + 512])
        self.rest = self.rest[whole:]
        if last:
            self.finder.flush()
        out = []
        while not self.finder.empty():
            out.append((self.finder.front.start, np.array(self.finder.front.samples, dtype=np.float32)))
            self.finder.pop()
        return out

    def words(self, samples):
        stream = self.recognizer.create_stream()
        stream.accept_waveform(RATE, samples)
        self.recognizer.decode_stream(stream)
        return stream.result.text

    def tags(self, samples):
        stream = self.tagger.create_stream()
        stream.accept_waveform(RATE, samples)
        return {event.name: event.prob for event in self.tagger.compute(stream)}


def load_models(folder):
    """(models or None, 'listened' | 'not-installed' | 'unusable')"""
    import importlib.util
    if folder is None or not Path(folder).is_dir() or importlib.util.find_spec('sherpa_onnx') is None:
        return None, 'not-installed'
    try:
        return Models(folder), 'listened'
    except Exception:  # A changed or damaged model file. Loud moments do not need it.
        return None, 'unusable'


def runs(flags):
    """[first, after last] of each run of true values."""
    out, start = [], None
    for i, flag in enumerate([*flags, False]):
        if flag and start is None:
            start = i
        elif not flag and start is not None:
            out.append((start, i)); start = None
    return out


class Stretch:
    """Sound without a break. Times are seconds from the recording's first picture."""
    def __init__(self, base, models, out):
        self.base, self.models, self.out = base, models, out
        self.count, self.held, self.levels, self.peaks = 0, [], [], []
        self.window, self.window_at, self.sounding = None, 0, {}
        if models:
            models.restart()

    def at(self, samples):
        return max(0, self.base + samples / RATE)

    def add(self, samples, last=False):
        """Takes any number of samples; works on whole tenths of a second and keeps the rest."""
        import numpy as np
        self.held.append(samples)
        data = np.concatenate(self.held)
        whole = len(data) if last else len(data) // BLOCK * BLOCK
        self.held, data = [data[whole:]], data[:whole]
        for at in range(0, len(data) // BLOCK * BLOCK, BLOCK):
            block = data[at:at + BLOCK]
            self.levels.append(max(-120., 10 * math.log10(float(np.mean(block * block)) + 1e-12)))
            self.peaks.append(float(np.max(np.abs(block))))
        self.count += len(data)
        if not self.models:
            return
        for start, speech in self.models.find(data, last):
            self.speech(start, speech)
        self.window = data if self.window is None else np.concatenate([self.window, data])
        while len(self.window) >= WINDOW * RATE:
            self.sounds(self.window[:WINDOW * RATE])
            self.window = self.window[HOP * RATE:]
            self.window_at += HOP * RATE
        if last and len(self.window) > (RATE if self.window_at == 0 else (WINDOW - HOP + .5) * RATE):
            self.sounds(self.window, last=True)

    def speech(self, start, samples):
        # The speech finder also fires on cats, whistles and sirens, so the sound model has to agree.
        tags = self.models.tags(samples[:10 * RATE])
        if max((tags.get(name, 0) for name in SPEECH_CLASSES), default=0) < SPEECH_SCORE:
            return
        self.out['speech'].append({'start': round(self.at(start), 2), 'end': round(self.at(start + len(samples)), 2),
                                   'words': clean(self.models.words(samples))})

    def sounds(self, samples, last=False):
        import numpy as np
        if float(np.max(np.abs(samples))) < NO_SIGNAL:
            return
        # Looks overlap, so each speaks for its middle two seconds. The first and last also speak for the ends.
        edge = (WINDOW - HOP) / 2 * RATE
        begin = self.at(self.window_at + (edge if self.window_at else 0))
        end = self.at(self.window_at + (len(samples) if last else WINDOW * RATE - edge))
        tags = self.models.tags(samples)
        for kind, names in KINDS.items():
            score = max(tags.get(name, 0) for name in names)
            if score < SOUND_SCORE:
                continue
            before = self.sounding.get(kind)
            if before and begin - before['end'] < .05:
                before['end'], before['score'] = round(end, 2), round(max(before['score'], score), 3)
            else:
                self.sounding[kind] = {'start': round(begin, 2), 'end': round(end, 2), 'kind': kind, 'score': round(score, 3)}
                self.out['sounds'].append(self.sounding[kind])

    def finish(self):
        import numpy as np
        self.add(np.zeros(0, np.float32), last=True)
        end = self.at(self.count)
        if end <= 0 or not self.count:
            return
        silent = [(a, b) for a, b in runs(p < NO_SIGNAL for p in self.peaks) if b - a >= NO_SIGNAL_BLOCKS]
        quiet = [[round(self.at(a * BLOCK), 2), round(min(end, self.at(b * BLOCK)), 2)] for a, b in silent]
        self.out['no_signal'] += quiet
        at = round(self.at(0), 2)
        for a, b in [*quiet, [round(end, 2)] * 2]:
            if a - at > .05:
                self.out['listened'].append([at, a])
            at = b
        for a, b, level, rise in loud_moments(self.levels):
            self.out['loud'].append({'start': round(self.at(a * BLOCK), 2), 'end': round(min(end, self.at(b * BLOCK)), 2),
                                     'level_db': round(level, 1), 'rise_db': round(rise, 1)})


def loud_moments(levels):
    """(first block, after last, level, rise) where the level jumps far above the seconds just before it."""
    import numpy as np
    levels = np.maximum(np.asarray(levels, dtype=np.float64), FLOOR_DB)
    before, least, join = (round(LOUD[k] * RATE / BLOCK) for k in ('before_seconds', 'least_before_seconds', 'join_seconds'))
    rise = np.zeros(len(levels))
    for i in np.nonzero(levels >= LOUD['level_db'])[0]:
        if i >= least:
            rise[i] = levels[i] - np.median(levels[max(0, i - before):i])
    found = []
    for a, b in runs(rise >= LOUD['rise_db']):
        if found and a - found[-1][1] < join:
            found[-1][1] = b
        else:
            found.append([a, b])
    return [(a, b, float(levels[a:b].max()), float(rise[a:b].max())) for a, b in found]


def first_picture(av, source):
    """The time of the first picture, which is zero on the timeline."""
    with source.open('rb') as data, open_strict(av, data) as container:
        if len(container.streams.video) != 1:
            raise Failure('SOUND_SOURCE', 'Expected one video track')
        for frame in container.decode(container.streams.video[0]):
            if frame.pts is not None:
                return float(frame.pts * frame.time_base)
    raise Failure('SOUND_SOURCE', 'No pictures')


def listen(source, progress=lambda seconds: None, *, models=None, state='not-installed', stop=lambda: False, work_seconds=WORK_SECONDS):
    """Read the sound track once, from start to end, and return the sound record."""
    import av
    import numpy as np
    from .analyze import digest
    from .evaluation import local_file
    source = local_file(source)
    sha, began = digest(source), time.monotonic()
    out = {'speech': [], 'sounds': [], 'loud': [], 'listened': [], 'no_signal': []}
    track, stopped, reached = None, None, 0.
    native = lambda error: 'SOUND_SOURCE' if isinstance(error, av.error.FFmpegError) else None
    with failing(native):
        zero = first_picture(av, source)
        with source.open('rb') as data, open_strict(av, data) as container:
            if container.streams.audio:
                audio = container.streams.audio[0]
                codec = audio.codec_context
                track = {'codec': codec.name, 'sample_rate': codec.sample_rate, 'channels': codec.channels, 'tracks': len(container.streams.audio)}
                stretch = resampler = None
                fed, began_at = 0, 0.
                def close():
                    if stretch is not None:
                        for piece in resampler.resample(None):
                            stretch.add(piece.to_ndarray().reshape(-1).astype(np.float32))
                        stretch.finish()
                def packets():
                    nonlocal stopped
                    try:
                        yield from container.demux(audio)
                    except av.error.FFmpegError:
                        stopped = 'damaged'
                for packet in packets():
                    if stop():
                        stopped = 'stopped'
                    elif time.monotonic() - began > work_seconds:
                        stopped = 'limit'
                    elif len(out['speech']) >= MAX_SPEECH or len(out['sounds']) >= MAX_SOUNDS:
                        stopped = 'full'
                    if stopped:
                        break
                    try:
                        frames = packet.decode()
                    except av.error.FFmpegError:
                        continue  # The missing time shows as a jump before the next piece of sound.
                    for frame in frames:
                        if frame.pts is None or not frame.samples:
                            continue
                        at = float(frame.pts * frame.time_base) - zero
                        if stretch is None or abs(at - (began_at + fed / frame.sample_rate)) > GAP_SECONDS:
                            if stretch is not None and at < began_at + fed / frame.sample_rate:
                                continue  # Times that run backwards are not listened to twice.
                            close()
                            stretch, fed, began_at = Stretch(at, models, out), 0, at
                            resampler = av.AudioResampler(format='flt', layout='mono', rate=RATE)
                        fed += frame.samples
                        for piece in resampler.resample(frame):
                            stretch.add(piece.to_ndarray().reshape(-1).astype(np.float32))
                        reached = at + frame.samples / frame.sample_rate
                        progress(int(max(0, reached)))
                close()
    if digest(source) != sha:
        raise Failure('SOUND_SOURCE', 'The recording changed while it was read')
    loud = sorted(out['loud'], key=lambda e: -e['rise_db'])
    return {'schema': SCHEMA, 'method': METHOD, 'source_sha256': sha, 'track': track, 'stopped': stopped,
            'read_until': round(max(0, reached), 2), 'listened': out['listened'], 'no_signal': out['no_signal'],
            'speech': {'state': state, 'model': models.names['speech'] if models else None, 'found': sorted(out['speech'], key=lambda e: e['start'])[:MAX_SPEECH]},
            'sounds': {'state': state, 'model': models.names['sounds'] if models else None, 'least_score': SOUND_SCORE,
                       'found': sorted(out['sounds'], key=lambda e: (e['start'], e['kind']))[:MAX_SOUNDS]},
            'loud': {'settings': LOUD, 'omitted': max(0, len(loud) - MAX_LOUD), 'found': sorted(loud[:MAX_LOUD], key=lambda e: e['start'])}}


@worker(failures.SOUND, file_bytes=RESULT_BYTES, cpu_seconds=4 * WALL_SECONDS)
def work(directory, arguments, progress):
    models, state = load_models(arguments.get('models'))
    return listen(arguments['source'], progress, models=models, state=state, stop=(directory / 'stop').exists)


class SoundRuns(PlaybackCopies):
    """One recording at a time. Stopping keeps what was heard so far; the rest reads as not measured."""
    module, codes = 'edge.sound', failures.SOUND
    folder_prefix, disk_bytes, artifact, wall = 'intelligent-dvr-sound-', 2 * RESULT_BYTES, None, WALL_SECONDS
    schema = SCHEMA
    texts = {
        'busy': 'Another recording is being listened to. Wait for it or stop it first.',
        'disk': 'Listening needs about 100 MiB of free disk space. Free some space, then retry.',
        'cancelled': 'Listening stopped before anything was kept. The recording and its results are unchanged.',
        'time': 'Listening took longer than it may. Use a shorter part of the recording.',
        'failed': 'The sound of this recording could not be read. Export it again from the DVR as MP4, then retry.',
        'missing': 'Nobody has asked to listen to this recording.',
    }

    def __init__(self, models=None, **options):
        super().__init__(**{'wall_seconds': self.wall, **options})
        self.models = models

    def start(self, key, source, expected_sha=None, **arguments):
        with self.lock:
            if not self.running:
                self._discard()  # Asking again does the work again, for example after the models were installed.
            return super().start(key, source, expected_sha, **arguments, **({'models': str(self.models)} if self.models else {}))

    def cancel(self, key):
        with self.lock:
            self._get(key)
            thread, running = self.thread, self.running
            if running:
                (Path(self.folder.name) / 'stop').touch()
        if running:
            thread.join(timeout=STOP_SECONDS)
        return super().cancel(key)

    def accept(self, record, expected_sha):
        if record['schema'] != self.schema or (expected_sha is not None and record['source_sha256'] != expected_sha):
            raise ValueError('Unexpected record')
        return int(record['read_until'])


if __name__ == '__main__':
    run_worker(work, sys.argv[1])
