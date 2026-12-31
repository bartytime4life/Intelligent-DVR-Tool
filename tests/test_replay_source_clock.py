"""Offline replay on a generated four-picture recording. No detector or camera."""
from fractions import Fraction
import hashlib
import importlib.util
import json
from pathlib import Path
import runpy
import tempfile
import unittest

from edge.evaluation import canonical_hash, digest, read_json
from edge.model_profiles import ASSETS, YOLOX_PROFILE
from edge.rules import Rule, RuleEngine


@unittest.skipUnless(all(importlib.util.find_spec(x) for x in ('av', 'numpy')), 'Requires PyAV and NumPy')
class ReplayClockTest(unittest.TestCase):
    def setUp(self):
        import av
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.video, self.review, self.output = root/'vfr.mp4', root/'before.json', root/'after.json'
        with av.open(str(self.video), 'w') as mux:
            stream = mux.add_stream('mpeg4', rate=2)
            stream.width, stream.height, stream.pix_fmt = 64, 48, 'yuv420p'
            stream.codec_context.time_base = Fraction(1, 1000)
            for pts in (0, 250, 500, 1500):
                frame = av.VideoFrame(64, 48, 'yuv420p')
                for plane in frame.planes:
                    plane.update(b'\x80' * plane.buffer_size)
                frame.time_base, frame.pts = Fraction(1, 1000), pts
                for packet in stream.encode(frame):
                    mux.mux(packet)
            for packet in stream.encode():
                mux.mux(packet)
        rule = dict(name='area', label='person', rect=[0, 0, 1, 1], dwell=1)
        video_hash = digest(self.video)
        model_hash = read_json(ASSETS/'candidates'/f'{YOLOX_PROFILE}.json')['model_sha256']
        run = hashlib.sha256((video_hash + model_hash).encode()).hexdigest()
        engine = RuleEngine([Rule(**rule)], 'test', run)
        frames, events = [], []
        for i in range(4):
            detections = [dict(label='person', box=[.1, .2, .3, .4], score=.9, track=999)]
            frames.append(dict(frame_index=i, seconds=i/2, detections=detections,
                               width=64, height=48, inference_decode_ms=1))
            events.extend(engine.update(i/2, detections))
        common = dict(camera='test', frames_read=4, stride=1, fps_metadata=2, events=events,
                      state='completed', source_sha256=video_hash, model_sha256=model_hash,
                      labels_sha256=digest(ASSETS/'labels'/'coco80.json'), inference_profile=YOLOX_PROFILE,
                      rules_sha256=canonical_hash([rule]), rules_file_sha256='1'*64)
        self.bundle = dict(schema='intelligent-dvr.recognition-review.v1',
                           trace=dict(**common, schema='intelligent-dvr.detection-trace.v1',
                                      origin='offline-analyzer', run_id=run, frames=frames, rules=[rule],
                                      rule_engine_sha256=digest(ASSETS/'rules.py')),
                           receipt=dict(**common, schema='intelligent-dvr.receipt.v1',
                                        mode='offline-model', frames_analyzed=4))
        self.review.write_text(json.dumps(self.bundle))
        self.replay = runpy.run_path(str(ASSETS.parent/'scripts'/'replay-source-clock.py'))['replay']

    def test_retimes_dwell_rebuilds_tracks_and_preserves_original(self):
        before = digest(self.review)
        self.assertEqual(self.bundle['receipt']['events'][0]['seconds'], 1.)
        summary = self.replay(self.video, self.review, before, self.output)
        self.assertEqual(summary['review_sha256'], before)
        self.assertFalse(summary['detector_rerun'])
        result = read_json(self.output)
        self.assertEqual(digest(self.review), before)
        self.assertEqual(digest(self.output), summary['output_sha256'])
        self.assertEqual(result['receipt']['events'], result['trace']['events'])
        for part in (result['trace'], result['receipt']):
            self.assertEqual(part['decision_replay'], dict(review_sha256=before, detector_rerun=False))
            self.assertEqual(part['decision_clock'], 'source-pts-v1')
        event, = result['receipt']['events']
        self.assertEqual((event['frame_index'], event['seconds']), (3, 1.5))
        self.assertEqual(result['trace']['frames'][0]['detections'][0]['track'], 1)
        self.assertEqual(result['trace']['tracking']['tracks'][0]['last_seconds'], 1.5)
        with self.assertRaises(FileExistsError):
            self.replay(self.video, self.review, before, self.review)
        self.assertEqual(digest(self.review), before)

    def test_rejects_legacy_events_inconsistent_with_detections(self):
        self.bundle['trace']['events'][0]['seconds'] = 1.5
        self.review.write_text(json.dumps(self.bundle))
        with self.assertRaisesRegex(ValueError, 'deterministic rule replay'):
            self.replay(self.video, self.review, digest(self.review), self.output)
        self.assertFalse(self.output.exists())

    def test_rejects_wrong_hash_recording_or_geometry(self):
        with self.assertRaises(ValueError):
            self.replay(self.video, self.review, '0'*64, self.output)
        self.bundle['trace']['frames'][0]['width'] = 65
        self.review.write_text(json.dumps(self.bundle))
        with self.assertRaises(ValueError):
            self.replay(self.video, self.review, digest(self.review), self.output)
        self.bundle['trace']['frames'][0]['width'] = 64
        self.review.write_text(json.dumps(self.bundle))
        self.video.write_bytes(self.video.read_bytes() + b'changed')
        with self.assertRaises(ValueError):
            self.replay(self.video, self.review, digest(self.review), self.output)
        self.assertFalse(self.output.exists())
