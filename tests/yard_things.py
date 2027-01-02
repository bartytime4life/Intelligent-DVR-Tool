"""A generated yard with two people, a bag and a car, and a tiny detector that finds them by colour.

Drawn blocks, no footage: a software check only. What happens, in seconds:

   4-14   a red person walks in from the left with a green bag beside them, and sets it down at 14
  18-26   the red person walks off to the right; the bag stays
  30-44   a blue person walks in from the right, stands in front of the bag from 34 to 39 so it cannot be seen, and leaves
  40-46   a yellow car drives in from the right, stands from 46 to 62, then drives off to the left by 70
  54-58   the red person comes back and stands by the bag; from 60 they walk off to the right with it
  90      end
"""
from fractions import Fraction

SIZE = (480, 270)
LABELS = ['person', 'backpack', 'car']
# name: (class, width, height, BGR colour, RGB weights and floor of its colour test)
THINGS = {
    'blue': (0, 44, 58, (160, 70, 40), ([0, -1, 1], -.15)),
    'red': (0, 44, 58, (50, 60, 170), ([1, -1, 0], -.2)),
    'bag': (1, 20, 16, (50, 180, 50), ([-1, 1, 0], -.2)),
    'car': (2, 90, 40, (25, 215, 230), ([1, 1, -1], -1.)),
}
FEET, ROAD, SPOT = 150, 230, 126  # Bottom of the people and the bag, bottom of the car, left edge of the bag where it is set down.


def slide(t, a, b, x0, x1):
    return x0 + (x1 - x0) * min(1, max(0, (t - a) / (b - a)))


def plan(seconds):
    """Left edge of everything in the picture at this moment: {name: x}. A thing that is not there is left out."""
    t, out = seconds, {}
    if 4 <= t < 26:
        out['red'] = slide(t, 4, 14, -44, 150) if t < 18 else slide(t, 18, 26, 150, 500)
    elif 54 <= t < 70:
        out['red'] = slide(t, 54, 58, 480, 150) if t < 60 else slide(t, 60, 68, 150, 500)
    if 4 <= t < 14:
        out['bag'] = out['red'] - 24  # Carried in behind the person, so the person is seen first.
    elif 14 <= t < 60:
        out['bag'] = SPOT
    elif 60 <= t < 70:
        out['bag'] = out['red'] + 48  # Carried out ahead of the person, so the person is still in view when it goes.
    if 30 <= t < 44:
        out['blue'] = slide(t, 30, 34, 480, 120) if t < 39 else slide(t, 39, 44, 120, -50)
    if 40 <= t < 70:
        out['car'] = slide(t, 40, 46, 480, 300) if t < 62 else slide(t, 62, 70, 300, -100)
    return out


def draw(seconds, np):
    width, height = SIZE
    image = np.empty((height, width, 3), np.uint8)
    image[:] = (196, 202, 205)
    image[int(height * .62):] = (125, 135, 143)
    where = plan(seconds)
    for name in ('car', 'bag', 'red', 'blue'):  # People are drawn last: a person in front of the bag hides it.
        if name not in where:
            continue
        _, w, h, colour, _ = THINGS[name]
        bottom, left = (ROAD if name == 'car' else FEET), int(round(where[name]))
        image[bottom - h:bottom, max(0, left):max(0, min(width, left + w))] = colour
    return image


def write(path, seconds=90, rate=6, keyframe=30, start=0):
    """VP9 in MP4, which every Chromium the browser checks use can show. `start` begins the same scene later, as a second camera switched on late would."""
    import av
    import numpy as np
    with av.open(str(path), 'w') as output:
        stream = output.add_stream('libvpx-vp9', rate=rate, options={'deadline': 'realtime', 'cpu-used': '8', 'g': str(keyframe), 'keyint_min': str(keyframe),
                                                                    'auto-alt-ref': '0', 'crf': '30', 'b': '0'})
        stream.width, stream.height, stream.pix_fmt = *SIZE, 'yuv420p'
        for i in range(int(seconds * rate)):
            frame = av.VideoFrame.from_ndarray(draw(start + i / rate, np), format='bgr24')
            frame.pts, frame.time_base = i, Fraction(1, rate)
            output.mux(stream.encode(frame))
        output.mux(stream.encode())
    return path


def detector(path):
    """A tiny ONNX graph with one candidate box per colour: YOLOv8-style raw output [1, 4 + 3, 4] at 640 pixels.
    Each box sits on the centre of its colour, has the drawn size, and scores by how much of the thing is in view."""
    import numpy as np
    import onnx
    from onnx import TensorProto, helper, numpy_helper
    names, count, scale = list(THINGS), len(THINGS), 640 / SIZE[0]
    grid = np.arange(640, dtype=np.float32) + .5
    sizes = np.float32([[THINGS[n][1] * scale for n in names], [THINGS[n][2] * scale for n in names]])
    classes = np.zeros((1, len(LABELS), count), np.float32)
    for k, n in enumerate(names):
        classes[0, THINGS[n][0], k] = 1
    constants = {
        'colors': np.float32([THINGS[n][4][0] for n in names]).reshape(count, 3, 1, 1), 'floor': np.float32([THINGS[n][4][1] for n in names]),
        'gain': np.float32([20]),
        'across': np.broadcast_to(grid, (1, 1, 640, 640)).copy(), 'down': np.broadcast_to(grid[:, None], (1, 1, 640, 640)).copy(),
        'tiny': np.float32([1e-6]),
        # All of a thing in view scores 0.95. Less than about five sixths in view scores in proportion.
        'full': (1.14 * 640 * 640 / (sizes[0] * sizes[1])).reshape(1, count, 1, 1).astype(np.float32),
        'size': sizes.reshape(1, 2, count), 'classes': classes, 'flat': np.int64([1, 1, count])}
    node = helper.make_node
    nodes = [
        node('Conv', ['image', 'colors', 'floor'], ['color']), node('Relu', ['color'], ['over']), node('Mul', ['over', 'gain'], ['strong']),
        node('Clip', ['strong'], ['mask'], min=0., max=1.),
        node('GlobalAveragePool', ['mask'], ['area']), node('Add', ['area', 'tiny'], ['safe']),
        node('Mul', ['mask', 'across'], ['mx']), node('GlobalAveragePool', ['mx'], ['ax']), node('Div', ['ax', 'safe'], ['cx']),
        node('Mul', ['mask', 'down'], ['my']), node('GlobalAveragePool', ['my'], ['ay']), node('Div', ['ay', 'safe'], ['cy']),
        node('Mul', ['area', 'full'], ['much']), node('Clip', ['much'], ['score'], min=0., max=.95),
        *[node('Reshape', [name, 'flat'], [name + '1']) for name in ('cx', 'cy', 'score')],
        node('Mul', ['score1', 'classes'], ['scores']),
        node('Concat', ['cx1', 'cy1', 'size', 'scores'], ['detections'], axis=1)]
    graph = helper.make_graph(nodes, 'yard-things', [helper.make_tensor_value_info('image', TensorProto.FLOAT, [1, 3, 640, 640])],
                              [helper.make_tensor_value_info('detections', TensorProto.FLOAT, [1, 4 + len(LABELS), count])],
                              [numpy_helper.from_array(value, name) for name, value in constants.items()])
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 9)])
    model.ir_version = 7
    onnx.checker.check_model(model)
    onnx.save(model, str(path))
    return path
