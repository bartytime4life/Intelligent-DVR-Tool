"""MOT adapter arithmetic and tracking-evaluator parity on generated fixtures."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

from edge.evaluation import digest, evaluate
from edge.import_mot import PLAN_SCHEMA, convert, main
from edge.media_coverage import SOURCE_CLOCK, unchecked
from edge.tracking_evaluation import evaluate_tracking
from evaluation_fixtures import write_json
from tracking_evaluation_fixtures import make_fixture, obj


class MotImportTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.manifest, self.trace = make_fixture(self.root, [[obj('A')], [], [obj('A', .3)]])
        self.expected = self.manifest['clips'][0]['frames']
        self.manifest['classes'] = ['person']
        self.manifest['clips'][0]['frames'] = []
        self.lines = ['1,7,100,120,180,180,1,1,1', '5,7,300,120,180,180,1,1,0.5']
        self.plan = {'schema': PLAN_SCHEMA, 'dataset': 'generated fixture', 'release': '1',
                     'sequence': 'synthetic', 'source_reference': 'generated metadata',
                     'rights_reference': 'no footage', 'allowed_use': 'regression',
                     'reviewed_by': 'fixture', 'reviewed_at': '2026-12-21', 'id_policy': 'Anonymous per-sequence IDs',
                     'independent_labels': True, 'exhaustive_sequence': True, 'frame_mapping_reviewed': True,
                     'sequence_length': 5, 'fps': 10, 'width': 1000, 'height': 600, 'box_origin': 0}
        self.save()

    def save(self):
        write_json(self.root/'template.json', self.manifest)
        (self.root/'gt.txt').write_text('\n'.join(self.lines), encoding='utf-8')
        self.plan['manifest_sha256'] = digest(self.root/'template.json')
        self.plan['annotations_sha256'] = digest(self.root/'gt.txt')
        write_json(self.root/'plan.json', self.plan)

    def convert(self): return convert(self.root/'template.json', self.root/'gt.txt', self.root/'plan.json')

    def timed_sequence(self, ticks, rate=10000, fps=10, stride=2):
        """Empty synthetic clip. Ticks include the final frame's exclusive end."""
        count = len(ticks)-1
        indices = range(0, count, stride)
        self.manifest, self.trace = make_fixture(self.root, [[] for _ in indices], fps=fps, stride=stride)
        self.manifest['classes'] = ['person']
        clip = self.manifest['clips'][0]
        clip['frame_count'] = count
        coverage = unchecked(self.trace['source_sha256'], count, 'source-end')
        coverage.update(status='inventory-matched', validated_frames=count, declared_frames=count,
                        decoded_duration_seconds=ticks[-1]/rate, anchor='frames', validator_version='fixture')
        self.trace.update(frames_read=count, origin='offline-analyzer', decision_clock=SOURCE_CLOCK,
                          source_start_pts=80, source_time_base=[1, rate], source_timing='pyav-relative-pts-v1',
                          media_coverage=coverage)
        for index, frame, label in zip(indices, self.trace['frames'], clip['frames']):
            label['seconds'] = ticks[index]/rate
            frame.update(seconds=label['seconds'], source_seconds=label['seconds'], source_pts=80+ticks[index],
                         source_end_seconds=ticks[index+1]/rate)
        write_json(self.root/'trace.json', self.trace)
        # Prepare a direct manifest independently so importer refusal cannot mask a scoring bug.
        write_json(self.root/'manifest.json', self.manifest)
        clip['frames'] = []
        self.plan.update(sequence_length=count, fps=fps)
        self.lines = []
        self.save()

    def assert_timing_rejected(self, message):
        for name, action in [('import', self.convert), ('score', lambda: evaluate_tracking(self.root/'manifest.json'))]:
            with self.subTest(path=name), self.assertRaisesRegex(ValueError, message):
                action()

    def test_constant_rate_preserves_twelve_samples_in_both_paths(self):
        self.timed_sequence([2*i for i in range(361)], rate=58, fps=29, stride=30)
        imported = self.convert()
        self.assertEqual(imported['annotation_import']['cadence_status'], 'sampled-pts-consistent')
        self.assertEqual([f['seconds'] for f in imported['clips'][0]['frames']], [i/29 for i in range(0, 360, 30)])
        clip = evaluate_tracking(self.root/'manifest.json')['clips'][0]
        self.assertEqual(clip['cadence_status'], 'sampled-pts-consistent')
        self.assertEqual(clip['frames_scored'], 12)
        self.assertEqual(clip['sample_interval_seconds'], 30/29)

    def test_variable_source_is_valid_for_detection_but_not_constant_rate_tracking(self):
        ticks = [i if i < 180 else 180+3*(i-180) for i in range(360)] + [719]
        self.timed_sequence(ticks, rate=58, fps=360*58/719, stride=30)
        self.assertEqual(evaluate(self.root/'manifest.json')['frames_annotated'], 12)
        self.assert_timing_rejected('contradict constant-rate')

    def test_tolerance_includes_one_ms_but_rejects_gap_error_or_accumulated_drift(self):
        self.timed_sequence([0, 1000, 2010, 3000, 4000, 5000])
        self.assertEqual(self.convert()['clips'][0]['frames'][1]['seconds'], .201)
        self.assertEqual(evaluate_tracking(self.root/'manifest.json')['frames_scored'], 3)
        for middle, last in [(2006, 3995), (2006, 4011)]:
            with self.subTest(middle=middle, last=last):
                self.timed_sequence([0, 1000, middle, 3000, last, 5000])
                self.assert_timing_rejected('contradict constant-rate')

    def test_regular_sample_starts_cannot_hide_irregular_decoded_boundaries(self):
        # At stride 2 every sampled start is exactly 200 ms apart. The first
        # sequence alternates 50/150 ms frames. Only the last extent differs
        # in the second. Both still have a valid source clock for detection.
        for ticks in ([0, 500, 2000, 2500, 4000, 4500, 6000],
                      [0, 1000, 2000, 3000, 4000, 5000, 6100]):
            with self.subTest(ticks=ticks):
                self.timed_sequence(ticks)
                self.assertEqual(evaluate(self.root/'manifest.json')['frames_annotated'], 3)
                self.assert_timing_rejected('contradict constant-rate')

    def test_missing_duplicate_regressing_or_insufficient_pts_rejected(self):
        self.timed_sequence([0, 1000])
        self.assert_timing_rejected('single PTS sample')
        self.timed_sequence([0, 1000, 2000, 3000, 4000, 5000])
        del self.trace['frames'][1]['source_pts']
        write_json(self.root/'trace.json', self.trace)
        self.assert_timing_rejected('sample PTS')
        for last in (2000, 1900):
            with self.subTest(last=last):
                self.timed_sequence([0, 1000, 2000, 3000, last, 5000])
                self.assert_timing_rejected('timestamps are inconsistent')

    def test_historical_decision_clock_stays_nominal_even_with_decoded_playback_times(self):
        self.timed_sequence([0, 1000, 2000, 3000, 4000, 5000])
        for key in ('decision_clock', 'source_start_pts', 'source_time_base'):
            del self.trace[key]
        for frame in self.trace['frames']:
            del frame['source_pts'], frame['source_end_seconds']
        write_json(self.root/'trace.json', self.trace)
        self.assertEqual(self.convert()['annotation_import']['cadence_status'], 'nominal-unverified')
        clip = evaluate_tracking(self.root/'manifest.json')['clips'][0]
        self.assertEqual(clip['decision_clock'], 'legacy-nominal')
        self.assertEqual(clip['cadence_status'], 'nominal-unverified')
        self.trace['frames'][1]['source_seconds'] = .14
        write_json(self.root/'trace.json', self.trace)
        self.assert_timing_rejected('contradict constant-rate')

    def test_real_evaluator_parity_and_anonymous_continuity(self):
        result = self.convert()
        frames = result['clips'][0]['frames']
        self.assertEqual([f['frame_index'] for f in frames], [0, 2, 4])
        self.assertEqual(frames[1]['objects'], [])
        self.assertEqual(frames[0]['objects'][0]['track_id'], frames[2]['objects'][0]['track_id'])
        self.assertEqual(frames[0]['objects'][0]['box'], [.1, .2, .18, .3])
        write_json(self.root/'imported.json', result)
        self.assertEqual(evaluate_tracking(self.root/'imported.json')['aggregate'],
                         evaluate_tracking(self.root/'manifest.json')['aggregate'])
        self.assertEqual(result['annotation_import']['qualification'], 'unqualified')

    def test_explicit_one_based_box_origin(self):
        self.plan['box_origin'] = 1
        self.lines[0] = '1,7,101,121,180,180,1,1,1'
        self.save()
        self.assertEqual(self.convert()['clips'][0]['frames'][0]['objects'][0]['box'], [.1, .2, .18, .3])

    def test_unsampled_rows_are_validated_and_counted(self):
        self.lines.append('2,7,100,120,180,180,1,1,1')
        self.save()
        self.assertEqual(self.convert()['annotation_import']['unsampled_rows'], 1)
        self.lines[-1] = '2,7,100,120,180,180,0,1,1'
        self.save()
        with self.assertRaisesRegex(ValueError, 'marked pedestrian'): self.convert()

    def test_unsupported_or_malformed_rows_rejected(self):
        for line in ['1,7,100,120,180,180,1,8,1', '1,7,100,120,180,180,0,1,1',
                     '1,7,100,120,180,180,1,1', '1,7,NaN,120,180,180,1,1,1',
                     '1.5,7,100,120,180,180,1,1,1', '0,7,100,120,180,180,1,1,1',
                     '1,7,-1,120,180,180,1,1,1', '1,7,999,120,180,180,1,1,1',
                     '6,7,100,120,180,180,1,1,1', '1,7,100,120,180,180,1,1,2']:
            with self.subTest(line=line):
                self.lines = [line]
                self.save()
                with self.assertRaises(ValueError): self.convert()

    def test_duplicate_id_rejected(self):
        self.lines.append(self.lines[0])
        self.save()
        with self.assertRaisesRegex(ValueError, 'Duplicate'): self.convert()

    def test_changed_input_hash_rejected(self):
        with (self.root/'gt.txt').open('a') as stream: stream.write('\n')
        with self.assertRaisesRegex(ValueError, 'annotations hash'): self.convert()

    def test_dimensions_and_rate_must_match(self):
        for field in ('width', 'fps', 'sequence_length'):
            with self.subTest(field=field):
                original = self.plan[field]
                self.plan[field] += 1
                self.save()
                with self.assertRaises(ValueError): self.convert()
                self.plan[field] = original

    def test_requires_independent_exhaustive_labels(self):
        for key in ('independent_labels', 'exhaustive_sequence', 'frame_mapping_reviewed', 'rights_reference'):
            original = self.plan.pop(key)
            self.save()
            with self.assertRaises(ValueError): self.convert()
            self.plan[key] = original

    def test_no_overwrite_or_synthetic_promotion(self):
        args = ['--manifest', str(self.root/'template.json'), '--annotations', str(self.root/'gt.txt'),
                '--plan', str(self.root/'plan.json'), '--output', str(self.root/'converted.json')]
        with contextlib.redirect_stdout(io.StringIO()): self.assertEqual(main(args), 0)
        before = digest(self.root/'converted.json')
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit): main(args)
        self.assertEqual(before, digest(self.root/'converted.json'))
        self.manifest['data_kind'] = 'approved-local-recordings'
        self.save()
        with self.assertRaisesRegex(ValueError, 'Synthetic'): self.convert()

    def test_empty_sequence_remains_explicit_negatives(self):
        self.lines = []
        self.save()
        self.assertTrue(all(f['objects'] == [] for f in self.convert()['clips'][0]['frames']))


if __name__ == '__main__': unittest.main()
