"""Blind review with generated recordings and fictitious labels only."""
import base64
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest

from edge.evaluation import MANIFEST_SCHEMA, digest
from edge.evaluation_run import run
from edge.validate_splits import COLLECTION_SCHEMA
from evaluation_fixtures import write_json
from tools import tracking_review as review
from tracking_evaluation_fixtures import make_fixture


def rows(ids):
    return [{'frame_index': i*10, 'state': 'labeled' if key else 'empty', 'objects': [
        {'label': 'person', 'track_id': f'person-{key}', 'box': [.375, .375, .25, .25]}] if key else []}
        for i, key in enumerate(ids)]


class ComparisonTest(unittest.TestCase):
    def test_cadence_checks_unsampled_boundaries_and_duration(self):
        def timeline(times):
            return [{'source_seconds': a, 'source_end_seconds': b} for a, b in zip(times, times[1:])]
        review.check_cadence(timeline([0., .101, .2, .3]), 10)
        for times in ([0., .08, .2, .3], [0., .099, .201, .3], [0., .1, .2, .305]):
            with self.assertRaisesRegex(ValueError, 'constant-rate'):
                review.check_cadence(timeline(times), 10)

    def test_aliases_are_local_but_reassignment_across_gaps_is_flagged(self):
        a, b = rows([1, None, 1]), rows([9, None, 9])
        self.assertEqual(review.differences(a, b), [])
        swapped = rows([1, None, 2])
        for pair in [(a, swapped), (swapped, a)]:
            self.assertEqual(review.differences(*pair), [{'frame_index': 20, 'reasons': ['continuity']}])

    def test_flags_without_choosing_matches(self):
        a, b = rows([1, 1, None, 1]), rows([2, 2, 2, 2])
        b[0]['objects'][0]['box'][0] += .01
        b[1]['objects'][0].update(label='car', track_id='car-2')
        for item in (a, b):
            item[3]['objects'].append({**item[3]['objects'][0], 'track_id': 'person-3'})
        self.assertEqual([f['reasons'] for f in review.differences(a, b)],
                         [['geometry'], ['unmatched'], ['count', 'unmatched'], ['ambiguous']])

    def test_bad_frames_and_objects_rejected(self):
        original = rows([1, None, 1])
        task = {'classes': ['person'], 'frames': original}
        row = original[0]
        obj = row['objects'][0]
        for change in ([row], original[::-1], [{**row, 'frame_index': False}, *original[1:]],
                       [{**row, 'state': 'empty'}, *original[1:]],
                       [row, {**original[1], 'state': 'unsure'}, original[2]]):
            with self.assertRaises(ValueError):
                review.check_frames(change, task)
        for objects in ([obj, obj], [{**obj, 'label': 'car'}], [{**obj, 'track_id': 'person-0'}],
                        [{**obj, 'name': 'extra'}], [{**obj, 'box': [0, 0, 1, float('nan')]}],
                        [{**obj, 'box': [.7, 0, .4, 1]}], [{**obj, 'box': [False, 0, 1, 1]}]):
            with self.assertRaises(ValueError):
                review.check_frames([{**row, 'objects': objects}, *original[1:]], task)


@unittest.skipUnless(all(importlib.util.find_spec(x) for x in ['av', 'cv2', 'onnx', 'numpy']),
                     'Requires native analysis dependencies')
class WorkbookTest(unittest.TestCase):
    def setUp(self):
        from edge.analyze import main
        from local_analysis_fixture import build

        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        root = self.folder = build(self.root/'heldout')
        source = root/'recordings/synthetic.webm'
        with contextlib.redirect_stdout(io.StringIO()):
            main(['--video', str(source), '--model', str(root/'fixture.onnx'),
                  '--labels', str(root/'labels.json'), '--rules', str(root/'rules.json'),
                  '--stride', '10', '--output', str(root/'result.json'),
                  '--review-output', str(root/'review.json')])
        trace = self.trace = json.loads((root/'review.json').read_bytes())['trace']
        write_json(root/'trace.json', trace)
        self.template = root/'template.json'
        write_json(self.template, {'schema': MANIFEST_SCHEMA, 'data_kind': 'synthetic',
            'approval': {'split': 'test', 'source_rights': 'generated', 'annotation_policy': 'all samples'},
            'classes': ['person'], 'labels': 'labels.json', 'clips': [{'camera': trace['camera'],
                'source': 'recordings/synthetic.webm', 'trace': 'trace.json', 'source_sha256': digest(source),
                'fps': 10, 'frame_count': 30, 'frames': [], 'alert_review_intervals': []}]})
        self.task, _, self.bindings, self.manifest = review.load_task(self.template)
        self.a, self.b = root/'a.json', root/'b.json'
        self.sample = {'schema': review.LABELS, 'independent': True, 'task_id': self.task['task_id'],
                       'reviewer': 'fixture-a', 'frames': rows([1, None, 1])}
        write_json(self.a, self.sample)
        write_json(self.b, {**self.sample, 'reviewer': 'fixture-b', 'frames': rows([7, None, 8])})
        self.args = ['--manifest', str(self.template), '--first', str(self.a), '--second', str(self.b)]

    def test_prepare_only_anonymous_pixels_and_sample_coordinates(self):
        output = self.root/'review.html'
        command = ['prepare', '--manifest', str(self.template), '--output', str(output)]
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            review.main(command)
        self.assertFalse(output.exists())
        with contextlib.redirect_stdout(io.StringIO()):
            review.main([*command, '--confirm-rights'])
        page = output.read_text(encoding='utf-8')
        packet = json.loads(page.split('id="packet">', 1)[1].split('</script>', 1)[0])
        self.assertEqual(set(packet), {'task_id', 'width', 'height', 'stride', 'classes', 'frames', 'frame_count'})
        self.assertEqual(len(packet['frames']), 3)
        for index, item in enumerate(packet['frames']):
            self.assertEqual(set(item), {'frame_index', 'seconds', 'png'})
            self.assertEqual((item['frame_index'], item['seconds']), (10*index, index))
            self.assertTrue(base64.b64decode(item['png'], validate=True).startswith(b'\x89PNG'))
        for private in ['synthetic.webm', self.trace['source_sha256'], self.trace['model_sha256'], 'fixture-a']:
            self.assertNotIn(private, page)
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            review.main([*command, '--confirm-rights'])
        self.assertEqual(output.read_text(encoding='utf-8'), page)

    def test_unfinished_stale_and_duplicate_returns_never_compare(self):
        for patch in ({'independent': False}, {'reviewer': 'FIXTURE-A'}, {'task_id': 'wrong'},
                      {'frames': rows([1])}, {'reviewer': 'a b'}, {'independent': 1}):
            write_json(self.b, {**self.sample, 'reviewer': 'fixture-b', **patch})
            with self.assertRaises(ValueError):
                review.compare(self.task, self.bindings, self.a, self.b)

    def test_refuse_changed_timing_and_recording(self):
        self.trace['frames'][0]['width'] += 1
        write_json(self.folder/'trace.json', self.trace)
        with self.assertRaises(ValueError):
            review.load_task(self.template)
        self.trace['frames'][0]['width'] -= 1
        write_json(self.folder/'trace.json', self.trace)
        with (self.folder/'recordings/synthetic.webm').open('ab') as stream:
            stream.write(b'changed')
        with self.assertRaisesRegex(ValueError, 'differs'):
            review.load_task(self.template)

    def test_review_requires_exact_inputs_even_after_a_decision(self):
        report, first, second = review.compare(self.task, self.bindings, self.a, self.b)
        path = self.folder/'decision.json'
        write_json(path, report)
        with self.assertRaisesRegex(ValueError, 'Human review'):
            review.finalize(self.manifest, self.task, report, first, second, path)
        report['decision'].update(approved=True, independence_checked=True, coverage_checked=True,
            approved_by='fixture', rationale='generated control', selection='second', id_policy='same path')
        write_json(path, report)
        result = review.finalize(self.manifest, self.task, report, first, second, path)
        self.assertEqual(result['clips'][0]['frames'][2]['objects'][0]['track_id'], 'person-8')
        with self.b.open('ab') as stream:
            stream.write(b'\n')
        with self.assertRaisesRegex(ValueError, 'Comparison changed'):
            review.finalize(self.manifest, self.task, *review.compare(self.task, self.bindings, self.a, self.b), path)

    def test_reconciled_fixture_scores_twice_and_conflicting_split_blocks(self):
        decision = self.folder/'comparison.json'
        with contextlib.redirect_stdout(io.StringIO()):
            review.main(['compare', *self.args, '--output', str(decision)])
        report = json.loads(decision.read_bytes())
        self.assertEqual(report['status'], 'HOLD')
        self.assertEqual(report['differences'], [{'frame_index': 20, 'reasons': ['continuity']}])
        report['decision'].update(approved=True, independence_checked=True, coverage_checked=True,
            approved_by='fixture', rationale='generated control', selection='reconciled',
            frames=rows([3, None, 3]), id_policy='retain across empty sample')
        path = self.folder/'reviewed.json'
        write_json(path, report)
        target = self.folder/'final.json'
        with contextlib.redirect_stdout(io.StringIO()):
            review.main(['finalize', *self.args, '--decision', str(path), '--output', str(target)])
        self.assertEqual(json.loads(target.read_bytes())['annotation_import']['decision_sha256'], digest(path))
        make_fixture(self.root/'development')
        collection = {'schema': COLLECTION_SCHEMA, 'reviewed_by': 'fixture', 'reviewed_at': '2026-12-31',
                      'grouping_policy': 'different scenes', 'grouping_reviewed': True, 'manifests': []}
        for name, split, filename in [('development', 'train', 'manifest.json'), ('heldout', 'test', 'final.json')]:
            file = self.root/name/filename
            clip = json.loads(file.read_bytes())['clips'][0]
            collection['manifests'].append({'id': name, 'split': split, 'manifest': name+'/'+filename,
                'manifest_sha256': digest(file), 'clips': [{'camera': clip['camera'],
                'source_sha256': clip['source_sha256'], 'groups': [{'kind': 'scene', 'id': name}]}]})
        splits = self.root/'splits.json'
        write_json(splits, collection)
        result = run(splits, 'heldout', 'tracking')
        self.assertEqual(result, run(splits, 'heldout', 'tracking'))
        self.assertEqual((result['status'], result['qualification']), ('COMPLETED', 'unqualified'))
        self.assertEqual(result['evaluation']['aggregate']['FP'], 1)
        collection['manifests'][1]['clips'][0]['groups'][0]['id'] = 'development'
        write_json(splits, collection)
        self.assertEqual(run(splits, 'heldout', 'tracking')['status'], 'BLOCKED')
