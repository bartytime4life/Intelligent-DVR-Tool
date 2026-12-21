"""End-to-end gated scoring on synthetic traces; no inference or accuracy claims."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from edge.evaluation import digest, evaluate
from edge.evaluation_run import main, run
from edge.validate_splits import COLLECTION_SCHEMA
from evaluation_fixtures import write_json
from tracking_evaluation_fixtures import make_fixture


class EvaluationRunTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.collection = {'schema': COLLECTION_SCHEMA, 'reviewed_by': 'fixture',
                           'reviewed_at': '2026-12-21', 'grouping_policy': 'separate generated scenes',
                           'grouping_reviewed': True, 'manifests': []}
        for name, split in [('development', 'train'), ('heldout', 'test')]:
            folder = self.root/name
            manifest, _ = make_fixture(folder)
            if split == 'train':
                (folder/'source.synthetic.txt').write_text('Independent development source fixture')
                manifest['clips'][0]['source_sha256'] = digest(folder/'source.synthetic.txt')
                write_json(folder/'manifest.json', manifest)
            self.collection['manifests'].append({'id': name, 'split': split, 'manifest': name+'/manifest.json',
                'manifest_sha256': digest(folder/'manifest.json'),
                'clips': [{'camera': 'synthetic-camera', 'source_sha256': manifest['clips'][0]['source_sha256'],
                           'groups': [{'kind': 'scene', 'id': name}]}]})
        self.save()

    def save(self): write_json(self.root/'splits.json', self.collection)

    def score(self, **kwargs): return run(self.root/'splits.json', 'heldout', **kwargs)

    def test_detection_score_binds_manifest_and_split_receipt(self):
        report = self.score()
        self.assertEqual(report['status'], 'COMPLETED')
        self.assertEqual(report['evaluation'], evaluate(self.root/'heldout/manifest.json'))
        self.assertEqual(report['manifest_sha256'], report['evaluation']['manifest_sha256'])
        self.assertEqual(report['collection_sha256'], report['split_validation']['collection_sha256'])
        self.assertEqual(report['qualification'], 'unqualified')

    def test_tracking_uses_existing_metrics_and_declared_thresholds(self):
        report = self.score(mode='tracking', score_threshold=.2, iou_threshold=.6)
        self.assertEqual(report['evaluation']['aggregate']['HOTA'], 1)
        self.assertEqual(report['evaluation']['score_threshold'], .2)
        self.assertEqual(report['evaluation']['iou_threshold'], .6)

    def test_conflict_blocks_scoring_and_retains_details(self):
        self.collection['manifests'][1]['clips'][0]['groups'][0]['id'] = 'development'
        self.save()
        with patch('edge.evaluation_run.evaluate') as evaluator:
            report = self.score()
        evaluator.assert_not_called()
        self.assertEqual(report['status'], 'BLOCKED')
        self.assertIsNone(report['evaluation'])
        self.assertEqual(report['split_validation']['conflicts'][0]['reason'], 'cross-split-group')

    def test_unknown_or_training_selection_is_rejected(self):
        for selected in ['absent', 'development']:
            with self.subTest(selected=selected), self.assertRaises(ValueError):
                run(self.root/'splits.json', selected)

    def test_score_for_different_manifest_rejected(self):
        with patch('edge.evaluation_run.evaluate', return_value={'manifest_sha256': '0'*64}):
            with self.assertRaisesRegex(ValueError, 'Scored manifest'): self.score()

    def test_lasting_source_change_during_scoring_rejected(self):
        def change(path, **kwargs):
            report = evaluate(path, **kwargs)
            (self.root/'development/source.synthetic.txt').write_text('changed after scoring')
            return report
        with patch('edge.evaluation_run.evaluate', side_effect=change):
            with self.assertRaisesRegex(ValueError, 'Source bytes'): self.score()

    def test_collection_edit_during_scoring_rejected(self):
        def change(path, **kwargs):
            report = evaluate(path, **kwargs)
            self.collection['grouping_policy'] = 'changed after scoring'
            self.save()
            return report
        with patch('edge.evaluation_run.evaluate', side_effect=change):
            with self.assertRaisesRegex(ValueError, 'changed during evaluation'): self.score()

    def test_invalid_thresholds_rejected(self):
        for score in [float('nan'), -.1, 1.1]:
            with self.subTest(score=score), self.assertRaises(ValueError): self.score(score_threshold=score)

    def test_cli_blocked_exit_receipt_and_overwrite_protection(self):
        self.collection['manifests'][1]['clips'][0]['groups'][0]['id'] = 'development'
        self.save()
        args = ['--collection', str(self.root/'splits.json'), '--manifest-id', 'heldout',
                '--output', str(self.root/'run.json')]
        with contextlib.redirect_stdout(io.StringIO()): self.assertEqual(main(args), 1)
        self.assertEqual(json.loads((self.root/'run.json').read_text())['status'], 'BLOCKED')
        before = digest(self.root/'run.json')
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit): main(args)
        self.assertEqual(before, digest(self.root/'run.json'))


if __name__ == '__main__': unittest.main()
