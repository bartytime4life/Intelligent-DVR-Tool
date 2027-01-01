"""Bounded presentation timestamps from the analyzer's existing strict decode."""
import contextlib
from fractions import Fraction
import importlib.util
import io
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from edge.evaluation import digest, validate_clock, validate_trace
from edge.media_coverage import CoverageError, validate, verify


class SampleTimingTest(unittest.TestCase):
    @unittest.skipUnless(all(importlib.util.find_spec(x) for x in ['av', 'cv2', 'onnx', 'numpy']),
                         'Requires native analysis dependencies')
    def test_constant_variable_and_blank_use_the_presented_frame_for_dwell(self):
        """Synthetic light-response ONNX model. No device or production data."""
        import av
        import numpy as np
        from edge.analyze import main
        from local_analysis_fixture import build
        with tempfile.TemporaryDirectory() as folder:
            root = build(folder, training_model=True)
            for case, expected in [('constant', [30]), ('variable', [60]), ('blank', [])]:
                with self.subTest(case=case):
                    source = root / f'{case}.mp4'
                    starts = [2*i if case != 'variable' else i if i < 180 else 180+3*(i-180)
                              for i in range(360)]
                    with av.open(str(source), 'w') as container:
                        stream = container.add_stream('mpeg4', rate=29)
                        stream.width = stream.height = 64
                        stream.pix_fmt = 'yuv420p'
                        stream.codec_context.time_base = Fraction(1, 58)
                        for pts in starts:
                            pixels = np.full((64, 64, 3), 0 if case == 'blank' else 230, np.uint8)
                            frame = av.VideoFrame.from_ndarray(pixels, format='bgr24')
                            frame.pts = pts
                            frame.time_base = Fraction(1, 58)
                            for packet in stream.encode(frame):
                                container.mux(packet)
                        for packet in stream.encode():
                            container.mux(packet)
                    review = root / f'{case}-review.json'
                    with contextlib.redirect_stdout(io.StringIO()):
                        main(['--video', str(source), '--model', str(root/'light-response.onnx'),
                              '--labels', str(root/'labels.json'), '--rules', str(root/'rules.json'),
                              '--stride', '30', '--output', str(root/f'{case}.json'),
                              '--review-output', str(review)])
                    bundle = json.loads(review.read_text())
                    trace = bundle['trace']
                    validate_clock(trace, bundle['receipt'])
                    self.assertEqual(trace['decision_clock'], 'source-pts-v1')
                    self.assertEqual([e['frame_index'] for e in trace['events']], expected)
                    for i, sample in enumerate(trace['frames']):
                        self.assertEqual(sample['seconds'], starts[i*30]/58)
                        self.assertEqual(sample['source_end_seconds'], starts[i*30+1]/58)
                        if case == 'blank':
                            self.assertEqual(sample['detections'], [])

    def test_missing_or_regressing_unsampled_pts_disables_the_entire_extension(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder)/'synthetic.webm'
            source.write_bytes(b'\x1aE\xdf\xa3'+bytes(30))
            source_hash = digest(source)
            for times, expected in [([40, 41, 45, 51], [0., .5]), ([40, None, 45, 51], [None, None]),
                                    ([40, 41, 45, 42], [None, None])]:
                frames = [SimpleNamespace(pts=pts, time_base=Fraction(1, 10), duration=1, width=32,
                                          height=24, is_corrupt=False) for pts in times]
                video = SimpleNamespace(frames=4, duration=None, codec_context=SimpleNamespace(width=32, height=24, options={}))
                class Streams(list): pass
                streams = Streams([video]); streams.video = [video]
                container = SimpleNamespace(streams=streams, duration=None,
                    demux=lambda stream: [SimpleNamespace(is_corrupt=False, size=1, duration=1, decode=lambda: frames)])
                av = SimpleNamespace(open=lambda *a, **kw: contextlib.nullcontext(container),
                                     __version__='test', error=SimpleNamespace(FFmpegError=OSError))
                with self.subTest(times=times), patch.dict('sys.modules', av=av):
                    selected = {0: None, 2: None}
                    timeline = {}
                    coverage = verify(source, source_hash, 4, sampled_pts=selected, timeline=timeline)
                    if expected[0] is None:
                        self.assertEqual(timeline, {})
                    else:
                        self.assertEqual(timeline['source_time_base'], [1, 10])
                        self.assertEqual(timeline['source_start_pts'], 40)
                        self.assertEqual(timeline['frames'][2], {'source_pts': 45,
                            'source_seconds': .5, 'source_end_seconds': 1.1})
                    self.assertEqual(list(selected.values()), expected)
                    validate(coverage, source_hash, 4, 'completed')
                    self.assertNotIn('source_timing', coverage)
                    wrong_hash = {0: None}
                    with self.assertRaises(CoverageError): verify(source, 'b'*64, 4, sampled_pts=wrong_hash)
                    self.assertEqual(wrong_hash, {0: None})

    @unittest.skipUnless(all(importlib.util.find_spec(x) for x in ['av', 'cv2', 'onnx', 'numpy']),
                         'Requires native analysis dependencies')
    def test_vfr_recording_normal_entry_point_preserves_both_clocks(self):
        import av
        import numpy as np
        from edge.analyze import main
        from local_analysis_fixture import build
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder); build(root)
            source = root/'variable.webm'
            with av.open(str(source), 'w') as container:
                stream = container.add_stream('libvpx', rate=25)
                stream.width = 96; stream.height = 64; stream.pix_fmt = 'yuv420p'
                for timestamp in [0, 1, 2, 6, 12, 13]:
                    frame = av.VideoFrame.from_ndarray(np.full((64, 96, 3), 120, np.uint8), format='bgr24')
                    frame.pts = timestamp; frame.time_base = Fraction(1, 25)
                    for packet in stream.encode(frame): container.mux(packet)
                for packet in stream.encode(): container.mux(packet)
            (root/'rules.json').write_text(json.dumps([{'name':'whole frame', 'label':'person',
                'rect':[0,0,1,1], 'dwell':.4}]))
            args = ['--video', str(source), '--model', str(root/'fixture.onnx'), '--labels', str(root/'labels.json'),
                    '--rules', str(root/'rules.json'), '--stride', '2', '--max-frames', '8',
                    '--output', str(root/'receipt.json'), '--review-output', str(root/'review.json')]
            with contextlib.redirect_stdout(io.StringIO()): main(args)
            bundle = json.loads((root/'review.json').read_text())
            trace = bundle['trace']; coverage = trace['media_coverage']
            self.assertEqual(trace['source_timing'], 'pyav-relative-pts-v1')
            self.assertEqual([f['source_seconds'] for f in trace['frames']], [0., .08, .48])
            self.assertEqual([f['seconds'] for f in trace['frames']], [0., .08, .48])
            self.assertEqual([f['source_end_seconds'] for f in trace['frames']], [.04, .24, .52])
            self.assertEqual(trace['decision_clock'], 'source-pts-v1')
            self.assertEqual(bundle['receipt']['decision_clock'], trace['decision_clock'])
            self.assertEqual(trace['source_time_base'], [1, 1000])
            self.assertEqual(trace['source_start_pts'], 0)
            self.assertEqual([f['source_pts'] for f in trace['frames']], [0, 80, 480])
            self.assertEqual(trace['events'], bundle['receipt']['events'])
            self.assertEqual([(e['frame_index'],e['seconds']) for e in trace['events']], [(4,.48)])
            self.assertEqual(trace['tracking']['tracks'][0]['last_seconds'], .48)
            with self.assertRaisesRegex(ValueError, 'Decision clocks differ'):
                validate_clock(trace, {**bundle['receipt'], 'decision_clock':'nominal-unverified-v1'})
            with self.assertRaisesRegex(ValueError, 'Receipt does not match'):
                validate_clock(trace, {**bundle['receipt'], 'events':[]})
            clip = dict(camera=trace['camera'],source_sha256=digest(source),
                        frame_count=6, fps=trace['fps_metadata'])
            def check():
                validate_trace(trace, ['person'], digest(root/'labels.json'), clip)
            check()
            for row, key, changed in [(trace, 'source_start_pts', 1),
                    (trace, 'decision_clock', 'invented'), (trace, 'source_time_base', [1,0]),
                    (trace['frames'][1], 'source_end_seconds', .5),
                    (trace['frames'][1], 'source_pts', 81),
                    (trace['frames'][1], 'seconds', .1),
                    (trace['events'][0], 'frame_index', 2)]:
                original = row[key]
                row[key] = changed
                with self.subTest(key=key), self.assertRaises(ValueError): check()
                row[key] = original
            # Standalone receipts must not send decisions down a different clock.
            with contextlib.redirect_stdout(io.StringIO()):
                main(args[:args.index('--output')] + ['--output', str(root/'alone.json')])
            self.assertEqual(json.loads((root/'alone.json').read_text())['events'], trace['events'])
            self.assertEqual(coverage, bundle['receipt']['media_coverage'])
            validate(coverage, digest(source), 6, trace['state'])
