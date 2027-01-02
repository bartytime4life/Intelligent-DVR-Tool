"""Generated recordings with a known date and time printed on the picture. Drawn shapes only; software checks."""
from datetime import datetime, timedelta
from fractions import Fraction

START = datetime(2027, 1, 13, 23, 59, 40)
FORMS = {
    'iso': '%Y-%m-%d %H:%M:%S', 'us': '%m/%d/%Y %I:%M:%S %p', 'eu': '%d-%m-%Y %a %H:%M:%S', 'time-first': '%H:%M:%S %Y/%m/%d', 'named': '%d-%b-%Y %H:%M:%S',
}
CELL = 13, 24  # Every letter gets its own cell, so a stand-in reader can tell letters apart without a model.
GLYPHS = '0123456789:-/ APMSunMoTeWdhFriatJ'


def glyph(letter, np, cv2):
    cell = np.full((CELL[1], CELL[0], 3), 196, np.uint8)  # The sky behind it.
    for color, thick in ((0, 0, 0), 4), ((255, 255, 255), 1):
        cv2.putText(cell, letter, (0, 18), cv2.FONT_HERSHEY_SIMPLEX, .6, color, thick, cv2.LINE_AA)
    return cell


def draw_text(image, text, at, np, cv2):
    """White letters with a black edge, over whatever is behind them. Returns their box."""
    for n, letter in enumerate(text):
        where = at[0] + n * CELL[0], at[1] + 18
        for color, thick in ((0, 0, 0), 4), ((255, 255, 255), 1):
            cv2.putText(image, letter, where, cv2.FONT_HERSHEY_SIMPLEX, .6, color, thick, cv2.LINE_AA)
    return [at[0], at[1], at[0] + len(text) * CELL[0], at[1] + CELL[1]]


def write(path, seconds, printed, *, at=(10, 6), rate=6, keyframe=6, browser=False, extra=None):
    """printed(t) gives the clock as a datetime, or None for no clock at that moment. `extra` prints (text, place) as well.
    Form: a strftime pattern, or two of them for a date and a time in different places with `at` as two places."""
    import av
    import cv2
    import numpy as np
    from long_recording import SIZE, draw, encoder
    name, options = encoder(keyframe, browser)
    with av.open(str(path), 'w') as output:
        video = output.add_stream(name, rate=rate, options=options)
        video.width, video.height, video.pix_fmt = *SIZE, 'yuv420p'
        for i in range(int(seconds * rate)):
            picture = draw(i / rate, np)
            lines = printed(i / rate)
            places = [at] if isinstance(at[0], int) else at
            for text, place in zip([lines] if isinstance(lines, str) else lines or (), places):
                draw_text(picture, text, place, np, cv2)
            if extra:
                draw_text(picture, *extra, np, cv2)
            frame = av.VideoFrame.from_ndarray(picture, format='bgr24')
            frame.pts, frame.time_base = i, Fraction(1, rate)
            output.mux(video.encode(frame))
        output.mux(video.encode())
    return path


def running(form='iso', start=START, skip=None):
    """A clock that runs with the recording. skip: (from second, seconds added) pairs."""
    pattern = FORMS.get(form, form)
    def printed(t):
        now = start + timedelta(seconds=t + sum(add for since, add in skip or () if t >= since))
        return now.strftime(pattern)
    return printed
