"""Drawn clips and a scripted stand-in for the speech model. They check the software, never lip reading."""
import json
from pathlib import Path

WIDTH, HEIGHT, RATE, BITS = 320, 240, 25, 6
# ID, group, words in the drawn clip, scripted reply, and what should happen.
CASES = [
    ('S01', 'facing', 'Please open the blue folder', 'please open the blue folder', 'EXACT'),
    ('S02', 'facing', 'The next train arrives at noon', 'The last train arrives at noon', 'DIFFERENT'),  # 1 replaced
    ('S03', 'side', 'Can we meet on Friday', 'Can we meet Friday', 'DIFFERENT'),  # 1 missing
    ('S04', 'side', 'Bring me a paper map', 'Bring me a big paper map', 'DIFFERENT'),  # 1 added
    ('S05', 'covered', 'I left my keys at home', '', 'BLANK'),  # 6 missing
    ('S06', 'covered', 'We need three more chairs', None, 'REJECTED'),  # No face drawn
    ('S07', 'facing', 'The yellow light is blinking', '', 'REJECTED'),  # Picture too small
    ('N01', 'still', '', '', 'QUIET'),
    ('N02', 'chewing', '', 'hello there', 'FALSE WORDS'),
    ('N03', 'chewing', '', '', 'QUIET'),
]
GAP = {'id': 'R01', 'made_from': 'S01'}


def draw(index, moment, size, face=True):
    import cv2
    import numpy as np
    width, height = size
    image = np.full((height, width, 3), (62, 48, 36), np.uint8)
    if face:
        cv2.ellipse(image, (width//2, height*2//5), (width//7, height*3//10), 0, 0, 360, (150, 180, 225), -1, cv2.LINE_AA)
        for side in (-1, 1):
            cv2.circle(image, (width//2+side*width//18, height//3), max(2, width//64), (40, 40, 40), -1, cv2.LINE_AA)
        opening = 2 + int(abs((moment*3) % 2-1)*height/24)
        cv2.ellipse(image, (width//2, height*53//100), (width//22, opening), 0, 0, 360, (50, 40, 120), -1, cv2.LINE_AA)
    # The clip number is painted into the picture, so a mixed-up file gives a wrong score.
    step = width//BITS
    for bit in range(BITS):
        image[height-height//8:, bit*step:(bit+1)*step] = 235 if index >> bit & 1 else 20
    return image


def write(path, index, *, size=(WIDTH, HEIGHT), face=True, seconds=2):
    import av
    from fractions import Fraction
    with av.open(str(path), 'w') as output:
        stream = output.add_stream('mpeg4', rate=RATE)
        stream.width, stream.height, stream.pix_fmt = *size, 'yuv420p'
        stream.bit_rate = 2_000_000
        for i in range(seconds*RATE):
            image = av.VideoFrame.from_ndarray(draw(index, i/RATE, size, face), format='bgr24')
            image.pts, image.time_base = i, Fraction(1, RATE)
            output.mux(stream.encode(image))
        output.mux(stream.encode())


def create(folder):
    folder.mkdir(parents=True)
    clips = [{'id': k, 'speaker': 'drawn', 'condition': group, 'says': says} for k, group, says, _, _ in CASES]
    (folder/'plan.json').write_text(json.dumps({'schema': 'kinescope.plan.v2', 'clips': clips+[GAP]}), 'utf8')
    for index, (k, *_, expected) in enumerate(CASES, 1):
        write(folder/(k+'.mp4'), index, face=k != 'S06', size=(48, 48) if k == 'S07' else (WIDTH, HEIGHT))


class ScriptedEngine:
    """Reads the painted clip number from the converted video and gives the scripted reply."""
    def __init__(self, meta):
        meta['stand_in'] = 'scripted replies, no speech model'

    def __call__(self, path):
        import cv2
        video = cv2.VideoCapture(str(path))
        try:
            ok, image = video.read()
        finally:
            video.release()
        if not ok:
            raise RuntimeError('Converted clip is unreadable')
        height, width = image.shape[:2]
        step = width//BITS
        row = image[height-height//16]
        index = sum(1 << bit for bit in range(BITS) if row[bit*step+step//2].mean() > 128)
        reply = CASES[index-1][3]
        if reply is None:  # The same error the real face step raises.
            raise AssertionError('Cannot detect any frames in the video')
        return reply, {}
