"""Movement per track, on a generated recording of two drawn figures. Software checks; no accuracy claim."""
import copy
import importlib.util
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

from edge import movement
from edge.failures import Failure
from edge.playback_copy import CopyError

AVAILABLE = all(importlib.util.find_spec(x) for x in ('av', 'cv2', 'numpy', 'onnx'))
try:
    INSTALLED = bool(movement.model_path())
except Failure:
    INSTALLED = False


class Steps(unittest.TestCase):
    def test_every_analyzed_sample_is_measured_at_about_twelve_a_second(self):
        self.assertEqual(movement.steps(5, 30), [0, 2])
        self.assertEqual(movement.steps(5, 10), [0, 1, 2, 3, 4])
        self.assertEqual(movement.steps(1, 60), [0])
        for fps in (5, 8, 12, 15, 25, 29.97, 50, 60):
            for stride in (1, 2, 5, 10, 30):
                chosen = movement.steps(stride, fps)
                self.assertEqual(chosen[0], 0)
                self.assertTrue(all(0 <= k < stride for k in chosen))

    def test_boxes_are_joined_only_between_touching_boxes_of_one_track(self):
        person = lambda track, x: {'label': 'person', 'track': track, 'box': [x, 0, .2, 1]}
        trace = {'stride': 2, 'frames': [
            {'width': 100, 'height': 100, 'detections': [person(1, .1), person(2, .7), {'label': 'car', 'track': 3, 'box': [0, 0, 1, 1]}]},
            {'width': 100, 'height': 100, 'detections': [person(1, .2), person(2, .1)]}]}
        found = movement.boxes(trace, 1)
        self.assertAlmostEqual(dict((t, b) for t, b in found if t)[1][0], 15)
        # Track 2 leapt across the picture: no lane for it here, but both places still count as people.
        self.assertEqual([t for t, _ in found], [1, None, None])
        self.assertEqual(len(movement.boxes(trace, 3)), 2)  # After the last sample nothing can be joined.


@unittest.skipUnless(AVAILABLE and INSTALLED, 'Install the edge test dependencies and the app packages (npm ci)')
class MovementTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import two_people
        cls.people = two_people
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.root = Path(temp.name)
        cls.video = two_people.write(cls.root / 'two.mp4', 28)
        two_people.detector(cls.root / 'two.onnx')
        (cls.root / 'labels.json').write_text('["person"]')
        (cls.root / 'rules.json').write_text('[{"name":"all","label":"person","rect":[0,0,1,1],"dwell":1}]')
        # The real analyzer and tracker supply the track numbers.
        subprocess.run([sys.executable, '-m', 'edge.analyze', '--video', str(cls.video), '--model', str(cls.root / 'two.onnx'),
                        '--labels', str(cls.root / 'labels.json'), '--rules', str(cls.root / 'rules.json'), '--profile', 'yolov8-raw-640',
                        '--output', str(cls.root / 'receipt.json'), '--review-output', str(cls.root / 'review.json')],
                       check=True, cwd=movement.ROOT, stdout=subprocess.DEVNULL, timeout=60)
        cls.review = json.loads((cls.root / 'review.json').read_text())
        cls.record = movement.measure(cls.video, cls.review)

    def at(self, record, seconds):
        return min(range(len(record['seconds'])), key=lambda i: abs(record['seconds'][i] - seconds))

    def test_each_figure_keeps_its_own_lane(self):
        record = self.record
        self.assertEqual((record['schema'], record['qualification'], record['stopped']), (movement.SCHEMA, 'HOLD', None))
        self.assertEqual([t['track'] for t in record['tracks']], [1, 2])
        self.assertEqual(len(record['seconds']), 276)  # Every frame up to the last analyzed sample.
        for seconds in (1, 3, 8, 13):
            i, wanted = self.at(record, seconds), self.people.draw(seconds)[1]
            a, b = (t['joints'][i] for t in record['tracks'])
            errors = [math.dist(p, q) for p, q in zip(a, wanted) if p]
            self.assertGreaterEqual(len(errors), 10)
            self.assertLess(max(errors), 30, seconds)  # Figure A stands 400 pixels tall.
            self.assertTrue(all(p is None or p[0] > 500 for p in b))
            self.assertEqual(a[4][1] < a[0][1], 2 <= seconds % 10 < 4)  # Only A raises its left wrist.
            self.assertGreater(b[4][1], b[0][1])

    def test_people_passing_each_other_leave_a_gap_in_both_lanes(self):
        meeting = self.at(self.record, 22.5)
        for track in self.record['tracks']:
            self.assertIsNone(track['joints'][meeting])
            gap = next(g for g in track['gaps'] if g['first'] <= meeting <= g['last'])
            self.assertIn(gap['reason'], ('overlap', 'lost'))
            for g in track['gaps']:
                self.assertTrue(all(track['joints'][i] is None for i in range(g['first'], g['last'] + 1)))

    def test_swapped_numbers_never_join_two_people(self):
        review = copy.deepcopy(self.review)
        for frame in review['trace']['frames'][10:]:
            for d in frame['detections']:
                if 'track' in d:
                    d['track'] = 3 - d['track']
        record = movement.measure(self.video, review, max_poses=0)  # Stops after the first window.
        self.assertEqual(record['stopped'], 'limit')
        self.assertLess(record['seconds'][-1], movement.WINDOW_SECONDS)
        switch = self.at(record, 4.7)
        for track in record['tracks']:
            self.assertIsNone(track['joints'][switch])
            self.assertTrue(any(g['first'] <= switch <= g['last'] for g in track['gaps']))

    def test_a_jump_between_neighbouring_moments_is_a_gap(self):
        here = [[60, 100], [20, 100], None, None, None, None, [52, 200], [28, 200], None, None, None, None]
        there = [p and [p[0] + 200, p[1]] for p in here]
        calls = []
        class Stub:
            runtime = 'stub'
            def __call__(self, image, box):
                calls.append(box)
                return here if len(calls) < 20 or len(calls) > 40 else there
        review = copy.deepcopy(self.review)
        for frame in review['trace']['frames']:
            frame['detections'] = [d for d in frame['detections'] if d.get('track') == 1]
        record = movement.measure(self.video, review, pose=Stub())
        self.assertEqual([(g['reason'], g['first']) for g in record['tracks'][0]['gaps']], [('jump', 19), ('jump', 40)])

    def test_wrong_files_and_results_are_refused(self):
        other = self.people.write(self.root / 'other.mp4', 1)
        cases = [(other, self.review, 'MOVEMENT_SOURCE')]
        for change, code in ((lambda t: t.update(tracking=None), 'MOVEMENT_TRACKS'),
                             (lambda t: [f.update(detections=[]) for f in t['frames']], 'MOVEMENT_PEOPLE'),
                             (lambda t: t['frames'][3].update(source_pts=1), 'MOVEMENT_SOURCE')):
            review = copy.deepcopy(self.review)
            change(review['trace'])
            cases.append((self.video, review, code))
        for source, review, code in cases:
            with self.assertRaises(Failure) as caught:
                movement.measure(source, review)
            self.assertEqual(caught.exception.failure, code)
        with tempfile.TemporaryDirectory() as empty, self.assertRaises(Failure) as caught:
            movement.model_path(Path(empty))
        self.assertEqual(caught.exception.failure, 'MOVEMENT_MODEL')

    def test_the_service_measures_cancels_and_never_overlaps_other_work(self):
        from edge.local_service import JobError, Jobs, load_catalog
        from local_analysis_fixture import build
        build(self.root / 'service')
        jobs = Jobs(self.root / 'service/recordings', load_catalog(self.root / 'service/config.json'), backend='opencv-cpu')
        self.addCleanup(jobs.close)
        short = copy.deepcopy(self.review)
        del short['trace']['frames'][11:]
        review = str(self.root / 'short.json')
        Path(review).write_text(json.dumps(short))
        jobs.start_copy('movement', 'a', self.video, None, review=review)
        for refused in (lambda: jobs.start_copy('playback', 'a', self.video), lambda: jobs.start_copy('movement', 'b', self.video, None, review=review),
                        lambda: jobs.claim('recorder')):
            with self.assertRaises(JobError) as caught:
                refused()
            self.assertEqual(caught.exception.code, 'BUSY')
        self.assertEqual(jobs.copy_call('movement', 'cancel', 'a')['state'], 'cancelled')
        jobs.start_copy('movement', 'a', self.video, None, review=review)
        deadline = time.monotonic() + 90
        while jobs.movement.running and time.monotonic() < deadline:
            time.sleep(.1)
        state = jobs.copy_call('movement', 'status', 'a')
        self.assertEqual((state['state'], state['error']), ('completed', None))
        self.assertEqual([t['joints'] for t in state['record']['tracks']], [t['joints'][:51] for t in self.record['tracks']])
        with self.assertRaises(CopyError):
            jobs.movement.status('b')
        # The same results are returned at once. Results of a new analysis under the same key are measured again.
        self.assertEqual(jobs.start_copy('movement', 'a', self.video, None, review=review)['state'], 'completed')
        short['trace']['run_id'] = 'analyzed-again'
        replaced = self.root / 'again.json'
        replaced.write_text(json.dumps(short))
        replaced.replace(review)
        self.assertEqual(jobs.start_copy('movement', 'a', self.video, None, review=review)['state'], 'running')
        while jobs.movement.running and time.monotonic() < deadline:
            time.sleep(.1)
        self.assertEqual(jobs.copy_call('movement', 'status', 'a')['record']['run_id'], 'analyzed-again')


if __name__ == '__main__':
    unittest.main()
