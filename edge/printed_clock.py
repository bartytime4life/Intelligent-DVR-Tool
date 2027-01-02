"""Read the date and time that a recorder printed on its pictures. Explicit, local and temporary.

Two small text models (edge/prepare_clock.py) find printed text and read it, with the OpenCV that is already
installed. This step only returns what was read, where, and when. What the text means, whether the day or the
month comes first, and where the clock jumps are worked out by fixed rules in src/printed-clock.mjs, and a
person confirms the result before it is used. Nothing else printed on the picture is kept.
"""
import base64
import contextlib
import json
from pathlib import Path
import re
import sys
import time

from . import failures
from .failures import Failure, failing
from .media_coverage import open_strict
from .playback_copy import run_worker, worker
from .sound import SoundRuns, verified

SCHEMA = 'intelligent-dvr.printed-clock.v1'
METHOD = 'sampled-text-v1'
MAX_READINGS, LOOKS, MAX_JUMPS = 600, 8, 40
DECODE_ALL = 2              # Up to this many seconds between readings every picture is decoded; above it, only near each reading.
TEXT_SCORE, MAX_TEXT = .5, 80
WORK_SECONDS, WALL_SECONDS = 1200, 1500
RESULT_BYTES = 8 * 1024**2

MODELS = {
    'finder': {'file': 'ch_PP-OCRv4_det_infer.onnx', 'bytes': 4745517, 'license': 'Apache-2.0',
               'sha256': 'd2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9'},
    'reader': {'file': 'ch_PP-OCRv4_rec_infer.onnx', 'bytes': 10857958, 'license': 'Apache-2.0',
               'sha256': '48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b'},
}
NAME = {'name': 'PP-OCRv4 mobile text finder and reader', 'sha256': MODELS['reader']['sha256']}
LOOSE = re.compile(r'(?<=\d)\s*([-/:.;])\s*(?=\d)')  # The reader sometimes puts a space beside a mark.
TIME = re.compile(r'(\d{1,2})[:.;](\d{2})[:.;](\d{2})(?!\d)')
WHOLE_TIME = re.compile(r'(?<!\d)' + TIME.pattern)  # Not a piece of a longer number.
DATE = re.compile(r'\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[- ]?[A-Za-z]{3,9}[-, ]*\d{2,4}|[A-Za-z]{3,9}[- ]?\d{1,2},? ?\d{4}')


class Reader:
    """The two pinned text models, run by OpenCV on the CPU."""
    name = NAME
    FIND, LINE = (736, 960), (48, 800)  # Height and width that each model is given. OpenCV fixes them when it loads.

    def __init__(self, folder):
        path = {key: verified(Path(folder) / spec['file'], spec) for key, spec in MODELS.items()}
        import onnx
        model = onnx.load(str(path['reader']))
        self.letters = [''] + next(p.value for p in model.metadata_props if p.key == 'character').splitlines() + [' ']
        self.finder, self.reader = self._net(onnx.load(str(path['finder'])), self.FIND), self._net(model, self.LINE)

    @staticmethod
    def _net(model, size):
        import cv2
        import numpy as np
        for dim, value in zip(model.graph.input[0].type.tensor_type.shape.dim, (1, 3, *size)):
            dim.ClearField('dim_param')
            dim.dim_value = value
        return cv2.dnn.readNetFromONNX(np.frombuffer(model.SerializeToString(), np.uint8))

    def find(self, picture):
        """Boxes of printed text as [left, top, right, bottom] in pixels."""
        import cv2
        import numpy as np
        h, w = picture.shape[:2]
        scale = min(self.FIND[0] / h, self.FIND[1] / w, 3)
        H, W = max(1, round(h * scale)), max(1, round(w * scale))
        canvas = np.zeros((*self.FIND, 3), np.float32)
        canvas[:H, :W] = (cv2.resize(picture, (W, H)).astype(np.float32) / 255 - (.485, .456, .406)) / (.229, .224, .225)
        self.finder.setInput(canvas.transpose(2, 0, 1)[None])
        shapes, _ = cv2.findContours((self.finder.forward()[0, 0] > .3).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        out = []
        for x, y, bw, bh in map(cv2.boundingRect, shapes):
            if bw >= 6 and bh >= 3 and x < W and y < H:
                grow = .7 * bh  # The model marks the middle of each line.
                out.append([max(0, (x - grow) / scale), max(0, (y - grow) / scale), min(w, (x + bw + grow) / scale), min(h, (y + bh + grow) / scale)])
        return out

    def read(self, line):
        """(text, lowest letter score) of one printed line."""
        import cv2
        import numpy as np
        H, W = self.LINE
        h, w = line.shape[:2]
        canvas = np.zeros((H, W, 3), np.float32)
        wide = max(1, min(W, round(w * H / h)))
        canvas[:, :wide] = cv2.resize(line, (wide, H)).astype(np.float32) / 127.5 - 1
        self.reader.setInput(canvas.transpose(2, 0, 1)[None])
        scores = self.reader.forward()[0]
        text, least, before = '', 1., 0
        for index, score in zip(scores.argmax(1), scores.max(1)):
            if index and index != before:
                text += self.letters[index]
                least = min(least, float(score))
            before = index
        return text, least if text else 0.


def load_reader(folder):
    """(reader, None) or (None, failure code)."""
    if folder is None or not Path(folder).is_dir():
        return None, 'CLOCK_MODELS'
    try:
        return Reader(folder), None
    except Exception:
        return None, 'CLOCK_MODELS_UNUSABLE'


class Pictures:
    """Upright pictures of one recording at chosen times. Zero is its first picture."""
    def __init__(self, container):
        import av
        self.av, self.container, self.video = av, container, container.streams.video[0]
        self.video.thread_type = 'AUTO'
        self.base = self.video.time_base
        first = next(self._decode(), None)
        if first is None:
            raise Failure('CLOCK_SOURCE', 'No pictures')
        self.zero = first[0]
        length = (float(self.video.duration * self.base) if self.video.duration
                  else container.duration / av.time_base if container.duration else 0)
        self.length = max(0., length)

    def _decode(self):
        packets = self.container.demux(self.video)
        while True:
            try:
                packet = next(packets)
                frames = packet.decode()
            except StopIteration:
                return
            except self.av.error.EOFError:
                return
            except self.av.error.InvalidDataError:
                continue  # A damaged picture is passed over. The times of the others do not depend on it.
            for frame in frames:
                if frame.pts is not None and not frame.is_corrupt:
                    yield float(frame.pts * self.base), frame

    @staticmethod
    def upright(frame):
        import numpy as np
        pixels, turns = frame.to_ndarray(format='bgr24'), round(frame.rotation / 90) % 4
        return np.ascontiguousarray(np.rot90(pixels, turns)) if turns else pixels

    def _seek(self, t):
        self.container.seek(int((t + self.zero) / self.base), stream=self.video, backward=True)

    def near(self, t, exact=False):
        """(time, picture) at the last point before t from which decoding can start, or exactly at t; None past the end."""
        with contextlib.suppress(self.av.error.FFmpegError):
            self._seek(max(0, t))
            for at, frame in self._decode():
                if at - self.zero >= (t - 1e-3 if exact else -1e-3):
                    return at - self.zero, self.upright(frame)
        return None

    def every(self, step):
        """(time, picture) from the start, at least `step` seconds apart."""
        self._seek(0)
        due = 0.
        for at, frame in self._decode():
            at -= self.zero
            if at >= due - 1e-3:
                yield at, self.upright(frame)
                due = (int(at / step + 1e-6) + 1) * step


def time_in(text):
    """(match, clear) of a printed time. Dates are blanked first, because 2027.01.13 holds 27.01.13. A time written
    with dots looks like a short date too, so it still counts, but not as clear."""
    clear = TIME.search(DATE.sub(lambda m: ' ' * len(m[0]), text))
    return (clear, True) if clear else (WHOLE_TIME.search(text), False)


def rows(boxes):
    """Boxes on one line with little space between them, joined."""
    out = []
    for box in sorted(boxes):
        for row in out:
            tall = min(row[3] - row[1], box[3] - box[1])
            if min(row[3], box[3]) - max(row[1], box[1]) > .5 * tall and box[0] - row[2] < 2 * tall:
                row[:] = [min(row[0], box[0]), min(row[1], box[1]), max(row[2], box[2]), max(row[3], box[3])]
                break
        else:
            out.append(list(box))
    return out


def cut(picture, box):
    return picture[int(box[1]):int(box[3] + .999), int(box[0]):int(box[2] + .999)]


def locate(reader, looks, area=None):
    """Where the clock is printed, as one or two pixel boxes: the line with the time, and the date if it is apart."""
    groups = []  # [box, looks with a clear time, looks with any time, looks with a date]
    for picture in looks:
        h, w = picture.shape[:2]
        left, top, right, bottom = (area[0] * w, area[1] * h, (area[0] + area[2]) * w, (area[1] + area[3]) * h) if area else (0, 0, w, h)
        part = cut(picture, (left, top, right, bottom))
        found = [[x + int(left), y + int(top), X + int(left), Y + int(top)] for x, y, X, Y in rows(reader.find(part))]
        for box in found or ([[left, top, right, bottom]] if area else []):
            text = LOOSE.sub(r'\1', reader.read(cut(picture, box))[0])
            time, clear = time_in(text)
            has = bool(time and clear), bool(time), bool(DATE.search(text))
            if not any(has):
                continue
            for group in groups:
                a = group[0]
                shared = max(0, min(a[2], box[2]) - max(a[0], box[0])) * max(0, min(a[3], box[3]) - max(a[1], box[1]))
                if shared > .5 * min((a[2] - a[0]) * (a[3] - a[1]), (box[2] - box[0]) * (box[3] - box[1])):
                    group[0] = [min(a[0], box[0]), min(a[1], box[1]), max(a[2], box[2]), max(a[3], box[3])]
                    group[1:] = [count + seen for count, seen in zip(group[1:], has)]
                    break
            else:
                groups.append([box, *map(int, has)])
    timed = max(groups, key=lambda g: g[1:], default=None)
    if not timed or not timed[2]:
        return []
    places = [timed[0]]
    # A dotted time alone also reads as a short date, so that does not count as having found the date.
    if not timed[1] or timed[3] < timed[1] / 2:
        middle = lambda b: ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
        x, y = middle(timed[0])
        dated = max((g for g in groups if g is not timed and g[3]), default=None,
                    key=lambda g: (g[3], -abs(middle(g[0])[0] - x) - abs(middle(g[0])[1] - y)))
        if dated:
            places.insert(0, dated[0])
    return places


def second_of_day(text):
    """Seconds since midnight, or None. Only used to look closer at a jump."""
    text = LOOSE.sub(r'\1', text)
    match, _ = time_in(text)
    if not match:
        return None
    h, m, s = map(int, match.groups())
    half = re.match(r'\s*([AaPp])\.?\s?[Mm]', text[match.end():])
    if half:
        h = h % 12 + (12 if half[1] in 'Pp' else 0)
    return h * 3600 + m * 60 + s if h < 24 and m < 60 and s < 60 else None


def agree(a, b):
    """Whether the clock moved as far as the recording did between two readings. None when either shows no time."""
    x, y = second_of_day(a[1]), second_of_day(b[1])
    if x is None or y is None:
        return None
    return abs(((y - x) - (b[0] - a[0]) + 43200) % 86400 - 43200) <= 2


def read_clock(source, progress=lambda seconds: None, *, reader, area=None, stop=lambda: False, work_seconds=WORK_SECONDS):
    """Find the printed clock and read it through the recording. Returns the record."""
    import av
    import cv2
    from .analyze import digest
    from .evaluation import local_file
    source = local_file(source)
    sha, began, stopped = digest(source), time.monotonic(), None
    readings, samples, places, until = [], [], [], 0.

    def halted():
        nonlocal stopped
        stopped = 'stopped' if stop() else 'limit' if time.monotonic() - began > work_seconds else stopped
        return stopped is not None

    native = lambda error: 'CLOCK_SOURCE' if isinstance(error, av.error.FFmpegError) else None
    with failing(native), source.open('rb') as data, open_strict(av, data) as container:
        if len(container.streams.video) != 1:
            raise Failure('CLOCK_SOURCE', 'Expected one video track')
        pictures = Pictures(container)
        interval = max(1., pictures.length / MAX_READINGS)
        looks = []
        for n in range(LOOKS):
            if halted():
                break
            got = pictures.near(pictures.length * (n + .5) / LOOKS, exact=pictures.length < 60)
            if got and not any(got[0] == t for t, _ in looks):
                looks.append(got)
        shape = looks[0][1].shape if looks else None
        places = locate(reader, [p for _, p in looks if p.shape == shape], area)
        if places:
            # A little room, because letters differ in width from one second to the next.
            h, w = shape[:2]
            places = [[max(0, x - .3 * (Y - y)), max(0, y - .05 * (Y - y)), min(w, X + .6 * (Y - y)), min(h, Y + .05 * (Y - y))] for x, y, X, Y in places]

            def read(at, picture):
                if picture.shape != shape:
                    return None
                parts = [reader.read(cut(picture, box)) for box in places]
                reading = [round(at, 3), ' '.join(text for text, _ in parts)[:MAX_TEXT], round(min(score for _, score in parts), 3)]
                if second_of_day(reading[1]) is not None:
                    samples.append((reading, picture_of(cv2, picture, places)))
                return reading

            def steps():
                if interval <= DECODE_ALL:
                    yield from pictures.every(interval)
                    return
                for n in range(MAX_READINGS):
                    got = pictures.near(n * interval)
                    if got:
                        yield got
            last = -1.
            for at, picture in steps():
                if at <= last:
                    continue  # Two times can share one starting point.
                if halted():
                    break
                last = until = at
                reading = read(at, picture)
                if reading:
                    readings.append(reading)
                progress(int(at))
            # Look closer at each place where the clock and the recording part ways.
            closer = []
            for a, b in zip(readings, readings[1:]) if interval > DECODE_ALL else ():
                if len(closer) >= MAX_JUMPS * 12 or halted():
                    break
                if agree(a, b) is not False:
                    continue
                while b[0] - a[0] > 1 and not halted():
                    got = pictures.near((a[0] + b[0]) / 2, exact=True)
                    middle = read(*got) if got and a[0] < got[0] < b[0] else None
                    if not middle:
                        break
                    closer.append(middle)
                    if agree(a, middle):
                        a = middle
                    elif agree(middle, b):
                        b = middle
                    else:
                        break
            readings = sorted(readings + closer)
        else:
            until = looks[-1][0] if looks and stopped else pictures.length
        scale = (shape[1], shape[0]) * 2 if shape else None
    if digest(source) != sha:
        raise Failure('CLOCK_SOURCE', 'The recording changed while it was read')
    samples.sort(key=lambda s: s[0][0])  # The first, a middle and the last one are enough to check by eye.
    samples = [samples[i] for i in sorted({0, len(samples) // 2, len(samples) - 1})] if samples else []
    box = lambda b: [round(v, 4) for v in (b[0] / scale[0], b[1] / scale[1], (b[2] - b[0]) / scale[0], (b[3] - b[1]) / scale[1])]
    return {'schema': SCHEMA, 'method': METHOD, 'source_sha256': sha, 'model': reader.name, 'area': area, 'places': [box(p) for p in places],
            'interval_seconds': round(interval, 3), 'read_until': round(until, 3), 'stopped': stopped,
            'readings': readings, 'samples': [{'seconds': r[0], 'text': r[1], 'jpeg': jpeg} for r, jpeg in samples]}


def picture_of(cv2, picture, places):
    """The printed clock itself as a small JPEG, for a person to compare with what was read."""
    import numpy as np
    parts = [cut(picture, box) for box in places]
    wide = max(p.shape[1] for p in parts)
    joined = np.vstack([cv2.copyMakeBorder(p, 0, 0, 0, wide - p.shape[1], cv2.BORDER_CONSTANT) for p in parts])
    scale = min(1, 640 / wide)
    if scale < 1:
        joined = cv2.resize(joined, (640, max(1, round(joined.shape[0] * scale))))
    done, data = cv2.imencode('.jpg', joined, [cv2.IMWRITE_JPEG_QUALITY, 85])
    return base64.b64encode(data.tobytes()).decode() if done else ''


@worker(failures.CLOCK, file_bytes=RESULT_BYTES, cpu_seconds=4 * WALL_SECONDS)
def work(directory, arguments, progress):
    reader, problem = load_reader(arguments.get('models'))
    if problem:
        raise Failure(problem, 'Text models')
    return read_clock(arguments['source'], progress, reader=reader, area=arguments.get('area'), stop=(directory / 'stop').exists)


class ClockRuns(SoundRuns):
    """One recording at a time. Stopping keeps what was read so far."""
    module, codes = 'edge.printed_clock', failures.CLOCK
    folder_prefix, disk_bytes, wall = 'intelligent-dvr-clock-', 2 * RESULT_BYTES, WALL_SECONDS
    schema = SCHEMA
    texts = {
        'busy': 'The printed clock of another recording is being read. Wait for it or stop it first.',
        'disk': 'Reading the clock needs about 100 MiB of free disk space. Free some space, then retry.',
        'cancelled': 'Reading stopped before anything was kept. The recording and its results are unchanged.',
        'time': 'Reading the clock took longer than it may. Use a shorter part of the recording.',
        'failed': 'The printed clock could not be read. Export the recording again from the DVR as MP4, then retry.',
        'missing': 'Nobody has asked to read the clock of this recording.',
    }


if __name__ == '__main__':
    run_worker(work, sys.argv[1])
