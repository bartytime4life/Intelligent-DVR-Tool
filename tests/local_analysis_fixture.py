"""Generated pixels and ONNX integration fixtures. No physical-camera measurements."""
import argparse
import hashlib
import json
from pathlib import Path


def build(root, *, training_model=False, formats=False, people=0, long_minutes=0, things=False, sound=False):
    import cv2
    import numpy as np
    import onnx
    from onnx import helper, TensorProto, numpy_helper
    root = Path(root); root.mkdir(parents=True, exist_ok=True)
    recordings = root / 'recordings'; recordings.mkdir(exist_ok=True)
    nodes = [helper.make_node('GlobalAveragePool', ['image'], ['pooled']),
             helper.make_node('Flatten', ['pooled'], ['flat']),
             helper.make_node('Gemm', ['flat', 'weights', 'bias'], ['row'], transB=1),
             helper.make_node('Reshape', ['row', 'shape'], ['detections'])]
    initializers = [numpy_helper.from_array(np.zeros((5, 3), dtype=np.float32), 'weights'),
                    numpy_helper.from_array(np.array([320, 320, 160, 160, .9], dtype=np.float32), 'bias'),
                    numpy_helper.from_array(np.array([1, 5, 1], dtype=np.int64), 'shape')]
    graph = helper.make_graph(nodes, 'synthetic-only',
        [helper.make_tensor_value_info('image', TensorProto.FLOAT, [1, 3, 640, 640])],
        [helper.make_tensor_value_info('detections', TensorProto.FLOAT, [1, 5, 1])], initializers)
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 11)]); model.ir_version = 7
    onnx.save(model, str(root / 'fixture.onnx'))
    models = [{'id': 'synthetic', 'name': 'Synthetic test model', 'path': 'fixture.onnx',
               'labels': 'labels.json', 'profile': 'yolov8-raw-640',
               'sha256': hashlib.sha256((root / 'fixture.onnx').read_bytes()).hexdigest()}]
    if training_model:
        # Same one-box graph, with confidence equal to mean RGB on the decoded
        # image. Controlled gray levels in two real recordings exercise calibration.
        weights = np.zeros((5, 3), dtype=np.float32)
        weights[4, :] = 1 / 3
        tensors = {tensor.name: tensor for tensor in model.graph.initializer}
        tensors['weights'].CopyFrom(numpy_helper.from_array(weights, 'weights'))
        tensors['bias'].CopyFrom(numpy_helper.from_array(np.array([320, 320, 160, 160, 0], dtype=np.float32), 'bias'))
        model.graph.name = 'synthetic-light-response'
        onnx.save(model, str(root / 'light-response.onnx'))
        models.append({'id': 'synthetic-light', 'name': 'Synthetic light-response model', 'path': 'light-response.onnx',
                       'labels': 'labels.json', 'profile': 'yolov8-raw-640',
                       'sha256': hashlib.sha256((root / 'light-response.onnx').read_bytes()).hexdigest()})
    # VP8 is decodable by the browser as well as the CPU analyzer.
    writer = cv2.VideoWriter(str(recordings / 'synthetic.webm'), cv2.VideoWriter_fourcc(*'VP80'), 10, (320, 240))
    if not writer.isOpened():
        raise RuntimeError('VP8 fixture encoder unavailable')
    for _ in range(30):
        writer.write(np.full((240, 320, 3), (55, 65, 35), dtype=np.uint8))
    writer.release()
    # Deliberately incomplete local video for native browser failure/retry checks.
    source_bytes=(recordings/'synthetic.webm').read_bytes()
    (recordings/'truncated.webm').write_bytes(source_bytes[:len(source_bytes)//2])
    (recordings / 'invalid.mp4').write_text('not a video')
    if formats:
        from recording_formats import ROWS, write
        write(recordings / 'parking-h265.ts', **ROWS['h265.ts'])
        (recordings / 'gate.dav').write_bytes(b'DHAV' + bytes(60))
    if people:
        import two_people
        two_people.detector(root / 'two-figures.onnx')
        models.append({'id': 'two-figures', 'name': 'Synthetic two-figure model', 'path': 'two-figures.onnx',
                       'labels': 'labels.json', 'profile': 'yolov8-raw-640',
                       'sha256': hashlib.sha256((root / 'two-figures.onnx').read_bytes()).hexdigest()})
        two_people.write(recordings / 'two-people.webm', people, codec='libvpx', options={'deadline': 'realtime', 'cpu-used': '8', 'b': '2000000'})
    if long_minutes:
        import long_recording
        long_recording.write(recordings / 'long-yard.mp4', long_minutes, browser=True)
        # Three minutes with nothing in the picture from 0:50 to 1:40, for chapters.
        long_recording.write(recordings / 'quiet-yard.mp4', 3, empty=(50, 100), browser=True)
        # Ninety seconds with a camera bump at 0:45 and a dark picture at 1:10, for picture health.
        long_recording.write_moved(recordings / 'moved-yard.mp4', browser=True)
    if sound:
        import sound_recording as heard
        # Half a minute with a sudden loud tone at 0:08 and no signal at all from 0:20 to 0:24. No voices.
        heard.write(recordings / 'sound-yard.webm', 30, heard.samples(30, [(8, 10, heard.SPEECH, .3)], silent=[(20, 24)]))
    if things:
        import yard_things
        # A yard with two people, a bag and a car, and a detector with those three classes, for objects with people and vehicles stopping.
        yard_things.detector(root / 'yard-things.onnx')
        (root / 'labels-things.json').write_text(json.dumps(yard_things.LABELS))
        models.append({'id': 'yard-things', 'name': 'Synthetic yard model (person, backpack, car)', 'path': 'yard-things.onnx',
                       'labels': 'labels-things.json', 'profile': 'yolov8-raw-640',
                       'sha256': hashlib.sha256((root / 'yard-things.onnx').read_bytes()).hexdigest()})
        yard_things.write(recordings / 'yard-things.mp4')
        # Two cameras on the same drawn scene for the shared-clock check. The second starts 12 seconds later; the names carry the start times.
        yard_things.write(recordings / 'gate_20270101_120000.mp4', seconds=70)
        yard_things.write(recordings / 'yard_20270101_120012.mp4', seconds=70, start=12)
    (root / 'labels.json').write_text('["person"]')
    (root / 'rules.json').write_text('[{"name":"whole frame","label":"person","rect":[0,0,1,1],"dwell":1}]')
    (root / 'config.json').write_text(json.dumps({'models': models,
        'rules': [{'id': 'presence', 'name': 'Person presence', 'path': 'rules.json'}]}))
    return root


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--training-model', action='store_true', help='Include the input-dependent light-response fixture')
    parser.add_argument('--formats', action='store_true', help='Include an H.265 transport stream and a maker-only file')
    parser.add_argument('--people', type=int, default=0, metavar='SECONDS', help='Include a drawn two-person recording and its detector')
    parser.add_argument('--long', type=float, default=0, metavar='MINUTES', help='Include a long drawn recording for whole-recording checks (needs --people for its detector)')
    parser.add_argument('--things', action='store_true', help='Include a drawn yard with a bag and a car, and a three-class detector, for object and vehicle checks')
    parser.add_argument('--sound', action='store_true', help='Include a drawn yard with a known sound track, for listening checks (needs --people for its detector)')
    args = parser.parse_args()
    build(args.output, training_model=args.training_model, formats=args.formats, people=args.people, long_minutes=args.long, things=args.things, sound=args.sound)
