"""A generated recording of two drawn figures. Original shapes, no footage; a software check only."""
import math
from fractions import Fraction

SIZE = (960, 540)
SKIN = (150, 180, 225)
CLOTHES = (((160, 70, 40), (70, 55, 50)), ((50, 60, 170), (60, 80, 60)))


def limb(image, a, b, wide, narrow, color):
    import cv2
    import numpy as np
    a, b = np.array(a, float), np.array(b, float)
    along = b - a
    side = np.array([-along[1], along[0]]) / max(1, np.hypot(*along))
    for k in range(8):  # Lighter, narrower layers read as a round limb.
        part, shade = 1 - k / 8, tuple(int(c * (.62 + .38 * k / 7)) for c in color)
        shift = side * wide * .18 * k / 8
        corners = [a + shift + side * wide * part, b + shift + side * narrow * part,
                   b + shift - side * narrow * part, a + shift - side * wide * part]
        cv2.fillConvexPoly(image, np.int32([c * 16 for c in corners]), shade, cv2.LINE_AA, 4)
        for end, radius in ((a, wide), (b, narrow)):
            cv2.circle(image, tuple(int(v) for v in (end + shift) * 16), int(radius * part * 16), shade, -1, cv2.LINE_AA, 4)


def person(image, x, foot, height, phase, clothes, raised=False):
    """Draw one front-facing figure. Returns its 12 joints, in kinescope.pose.v1 order."""
    import cv2
    shirt, trousers = clothes
    u, swing = height / 8, math.sin(phase)
    hip, shoulder = foot - 4.1 * u + abs(swing) * .05 * u, foot - 6.45 * u
    at = {}
    for name, sign in (('left', 1), ('right', -1)):
        up = 1 if raised and name == 'left' else 0
        at[name] = {
            'hip': (x + sign * .5 * u, hip), 'shoulder': (x + sign * .95 * u, shoulder),
            'knee': (x + sign * (.55 + .1 * swing) * u, foot - 2.15 * u - max(0, sign * swing) * .2 * u),
            'ankle': (x + sign * .6 * u, foot - .3 * u - max(0, sign * swing) * .4 * u),
            'elbow': (x + sign * (1.25 + .5 * up) * u, shoulder + (1.45 - 1.75 * up) * u),
            'wrist': (x + sign * (1.35 + .2 * up) * u, shoulder + (2.8 - 4.4 * up) * u)}
    for name in ('right', 'left'):
        p, sign = at[name], 1 if name == 'left' else -1
        limb(image, p['hip'], p['knee'], .47 * u, .34 * u, trousers)
        limb(image, p['knee'], p['ankle'], .33 * u, .2 * u, trousers)
        limb(image, (p['ankle'][0], p['ankle'][1] + .12 * u), (p['ankle'][0] + sign * .3 * u, p['ankle'][1] + .25 * u), .17 * u, .14 * u, (40, 40, 50))
    limb(image, (x, shoulder + .25 * u), (x, hip - .1 * u), .85 * u, .72 * u, shirt)
    for name in ('right', 'left'):
        p = at[name]
        limb(image, p['shoulder'], p['elbow'], .3 * u, .25 * u, shirt)
        limb(image, p['elbow'], p['wrist'], .22 * u, .14 * u, SKIN)
        reach = math.dist(p['elbow'], p['wrist'])
        hand = [w + (w - e) / reach * .35 * u for e, w in zip(p['elbow'], p['wrist'])]
        limb(image, p['wrist'], hand, .16 * u, .12 * u, SKIN)
    limb(image, (x, shoulder - .05 * u), (x, shoulder - .55 * u), .26 * u, .24 * u, SKIN)
    face = shoulder - u
    def oval(cx, cy, w, h, color):
        cv2.ellipse(image, (int(cx), int(cy)), (max(1, int(w)), max(1, int(h))), 0, 0, 360, color, -1, cv2.LINE_AA)
    oval(x, face - .12 * u, .5 * u, .6 * u, (35, 45, 60))
    for k in range(6):
        oval(x, face, .42 * u * (1 - k * .1), .53 * u * (1 - k * .1), tuple(int(c * (.8 + .04 * k)) for c in SKIN))
    for sign in (-1, 1):
        oval(x + sign * .17 * u, face - .06 * u, .08 * u, .04 * u, (245, 245, 245))
        oval(x + sign * .17 * u, face - .06 * u, .035 * u, .035 * u, (40, 30, 30))
        oval(x + sign * .17 * u, face - .17 * u, .1 * u, .02 * u, (40, 50, 70))
    oval(x, face + .08 * u, .03 * u, .08 * u, (110, 140, 190))
    oval(x, face + .28 * u, .13 * u, .04 * u, (90, 90, 180))
    return [at[name][joint] for joint in ('shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle') for name in ('left', 'right')]


def box(x, foot, height, raised=False):
    """Normalized detector-style box around one figure."""
    u = height / 8
    left, right = x - 1.75 * u, x + (2.1 if raised else 1.75) * u
    top, bottom = foot - 8.2 * u - (.3 * u if raised else 0), foot + .2 * u
    return [left / SIZE[0], top / SIZE[1], (right - left) / SIZE[0], (bottom - top) / SIZE[1]]


def plan(seconds):
    """Where both figures are: A raises an arm in the third of every ten seconds; B crosses behind A from 20 to 24 s."""
    raised = 2 <= seconds % 10 < 4
    a = {'x': 320, 'foot': 500, 'height': 400, 'phase': 0, 'raised': raised}
    across = 700 - 560 * min(1, max(0, (seconds - 18) / 8)) if seconds >= 18 else 700
    b = {'x': across, 'foot': 480, 'height': 370, 'phase': 4 * seconds if 18 <= seconds < 26 else 0, 'raised': False}
    return a, b


def draw(seconds):
    import numpy as np
    width, height = SIZE
    image = np.empty((height, width, 3), np.uint8)
    image[:] = (196, 202, 205)
    image[int(height * .6):] = (125, 135, 143)
    a, b = plan(seconds)
    person(image, clothes=CLOTHES[1], **b)
    joints = person(image, clothes=CLOTHES[0], **a)
    return image, joints


def write(path, seconds, rate=10, codec='libx264', options=None):
    import av
    with av.open(str(path), 'w') as output:
        stream = output.add_stream(codec, rate=rate, options=options or {'preset': 'veryfast'})
        stream.width, stream.height, stream.pix_fmt = *SIZE, 'yuv420p'
        for i in range(int(seconds * rate)):
            frame = av.VideoFrame.from_ndarray(draw(i / rate)[0], format='bgr24')
            frame.pts, frame.time_base = i, Fraction(1, rate)
            output.mux(stream.encode(frame))
        output.mux(stream.encode())
    return path


def detector(path):
    """A tiny ONNX graph that finds the blue and the red shirt: [1, 5, 2] boxes at 640 pixels."""
    import numpy as np
    import onnx
    from onnx import TensorProto, helper, numpy_helper
    scale = 640 / SIZE[0]
    grid = np.arange(640, dtype=np.float32) + .5
    constants = {
        'colors': np.float32([[0, -1, 1], [1, -1, 0]]).reshape(2, 3, 1, 1), 'floor': np.float32([-.15, -.2]),
        'gain': np.float32([20]),
        'across': np.broadcast_to(grid, (1, 1, 640, 640)).copy(), 'down': np.broadcast_to(grid[:, None], (1, 1, 640, 640)).copy(),
        'tiny': np.float32([1e-6]), 'full': np.float32([120]),
        'lower': np.float32([1.3 * h / 8 * scale for h in (400, 370)]).reshape(1, 2, 1, 1),
        'size': np.float32([[3.85 * h / 8 * scale for h in (400, 370)], [8.4 * h / 8 * scale for h in (400, 370)]]).reshape(1, 2, 2),
        'flat': np.int64([1, 1, 2])}
    node = helper.make_node
    nodes = [
        node('Conv', ['image', 'colors', 'floor'], ['color']), node('Relu', ['color'], ['over']), node('Mul', ['over', 'gain'], ['strong']),
        # min(1, strong) written with the operators every supported runtime has.
        node('Clip', ['strong'], ['mask'], min=0., max=1.),
        node('GlobalAveragePool', ['mask'], ['area']), node('Add', ['area', 'tiny'], ['safe']),
        node('Mul', ['mask', 'across'], ['mx']), node('GlobalAveragePool', ['mx'], ['ax']), node('Div', ['ax', 'safe'], ['cx']),
        node('Mul', ['mask', 'down'], ['my']), node('GlobalAveragePool', ['my'], ['ay']), node('Div', ['ay', 'safe'], ['ty']),
        node('Add', ['ty', 'lower'], ['cy']), node('Mul', ['area', 'full'], ['much']), node('Clip', ['much'], ['score'], min=0., max=.95),
        *[node('Reshape', [name, 'flat'], [name + '1']) for name in ('cx', 'cy', 'score')],
        node('Concat', ['cx1', 'cy1', 'size', 'score1'], ['detections'], axis=1)]
    graph = helper.make_graph(nodes, 'two-drawn-figures', [helper.make_tensor_value_info('image', TensorProto.FLOAT, [1, 3, 640, 640])],
                              [helper.make_tensor_value_info('detections', TensorProto.FLOAT, [1, 5, 2])],
                              [numpy_helper.from_array(value, name) for name, value in constants.items()])
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 9)])
    model.ir_version = 7
    onnx.checker.check_model(model)
    onnx.save(model, str(path))
    return path
