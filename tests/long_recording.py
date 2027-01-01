"""A long generated recording of two drawn blocks, for whole-recording checks. No footage; a software check only.

The two-figure test detector (tests/two_people.py) finds a blue and a red block. The blue one
stays. The red one walks across, and leaves the picture for the last third of every two minutes.
"""
from fractions import Fraction

SIZE = (480, 270)
PERIOD = 120  # Seconds between the red block's walks.


def red_position(seconds):
    """Left edge of the red block as a share of the width, or None while it is out of the picture."""
    phase = seconds % PERIOD
    if phase >= 80:
        return None
    return .62 - .5 * min(1, max(0, (phase - 20) / 40))


def draw(seconds, np, empty=None):
    width, height = SIZE
    image = np.empty((height, width, 3), np.uint8)
    image[:] = (196, 202, 205)
    image[int(height * .62):] = (125, 135, 143)
    if empty and empty[0] <= seconds < empty[1]:
        return image  # Nothing in the picture, for a stretch where nothing should be found.
    image[90:150, 150:196] = (160, 70, 40)  # Blue block (BGR).
    x = red_position(seconds)
    if x is not None:
        left = int(x * width)
        image[84:140, left:left + 44] = (50, 60, 170)  # Red block.
    return image


def write(path, minutes, rate=6, keyframe=30, empty=None, browser=False):
    """H.264 in MP4 with a keyframe every `keyframe` frames and B-frames, as DVR exports commonly have.
    With `browser`, VP9 in MP4 instead: the Chromium that the browser checks install plays no H.264,
    and those checks look at the recording's own pictures."""
    import av
    import numpy as np
    codec, options = ('libvpx-vp9', {'deadline': 'realtime', 'cpu-used': '8', 'g': str(keyframe), 'keyint_min': str(keyframe), 'auto-alt-ref': '0', 'crf': '40', 'b': '0'}) if browser \
        else ('libx264', {'preset': 'ultrafast', 'g': str(keyframe), 'bf': '2', 'crf': '30'})
    with av.open(str(path), 'w') as output:
        stream = output.add_stream(codec, rate=rate, options=options)
        stream.width, stream.height, stream.pix_fmt = *SIZE, 'yuv420p'
        for i in range(int(minutes * 60 * rate)):
            frame = av.VideoFrame.from_ndarray(draw(i / rate, np, empty), format='bgr24')
            frame.pts, frame.time_base = i, Fraction(1, rate)
            output.mux(stream.encode(frame))
        output.mux(stream.encode())
    return path
