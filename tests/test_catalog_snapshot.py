"""Catalog choices and fingerprints must describe the same captured JSON bytes."""
from collections import Counter
from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from edge import evaluation
from edge import local_service as service
from edge.live_analysis import Live, LiveError


class CatalogSnapshotTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.recordings = self.root / 'recordings'
        self.recordings.mkdir()
        (self.recordings / 'video.avi').write_bytes(b'RIFF\0\0\0\0AVI ' + b'fixture')
        (self.root / 'model.onnx').write_bytes(b'fake')
        self.labels = self.root / 'labels.json'
        self.labels_raw = b'[\n  "person"\n]\n'
        self.labels.write_bytes(self.labels_raw)
        self.rules = self.root / 'rules.json'
        self.rule = {'name': 'Près du portail', 'label': 'person', 'rect': [0, 0, 1, 1],
                     'threshold': .7, 'dwell': 1}
        self.rules_raw = (json.dumps([self.rule], ensure_ascii=False, indent=2) + '\n').encode()
        self.rules.write_bytes(self.rules_raw)
        self.config = self.root / 'config.json'
        self.config.write_text(json.dumps({
            'models': [{'id': 'model', 'name': 'Test model', 'path': 'model.onnx',
                        'labels': 'labels.json', 'profile': 'yolov8-raw-640',
                        'sha256': hashlib.sha256(b'fake').hexdigest()}],
            'rules': [{'id': 'rules', 'name': 'Reviewed rule group', 'path': 'rules.json'}]}))
        self.trained = self.root / 'trained'
        self.trained.mkdir()
        self.trained_rule = self.trained / ('trained-' + 'a' * 12 + '.rules.json')
        self.trained_rule.write_bytes(self.rules_raw)

    def replacement(self, path):
        if path == self.labels:
            return b'["car"]'
        return json.dumps([{**self.rule, 'name': 'Replacement rule', 'threshold': .9}]).encode()

    @contextmanager
    def replace_after_capture(self, path):
        """The existing reader captures A; the on-disk path becomes B before return."""
        reader = evaluation.read_json_snapshot
        captured = []
        def capture(target, limit=32 * 1024**2):
            value, digest = reader(target, limit)
            if Path(target) == path:
                captured.append(digest)
                path.write_bytes(self.replacement(path))
            return value, digest
        # read_json delegates through evaluation; a direct snapshot import uses
        # the service alias. Both entry paths see the same deterministic edit.
        with patch.object(evaluation, 'read_json_snapshot', side_effect=capture), \
                patch.object(service, 'read_json_snapshot', side_effect=capture, create=True):
            yield captured

    def catalog(self):
        return service.load_catalog(self.config)

    def test_label_classes_and_hash_share_one_capture(self):
        with self.replace_after_capture(self.labels) as captured:
            catalog = self.catalog()
        model = catalog['models']['model']
        self.assertEqual(model['classes'], ['person'])
        self.assertEqual(model['labels_sha256'], hashlib.sha256(self.labels_raw).hexdigest())
        self.assertEqual(captured, [model['labels_sha256']])
        self.assertNotEqual(self.labels.read_bytes(), self.labels_raw)

    def test_rule_summary_classes_and_hash_share_one_capture(self):
        with self.replace_after_capture(self.rules) as captured:
            catalog = self.catalog()
        rule = catalog['rules']['rules']
        self.assertEqual(rule['sha256'], hashlib.sha256(self.rules_raw).hexdigest())
        self.assertEqual(captured, [rule['sha256']])
        self.assertEqual(rule['classes'], ['person'])
        self.assertEqual(rule['summary'], ['person ≥ 0.7; 1s in Près du portail'])
        self.assertEqual(rule['name'], 'Reviewed rule group')

    def test_trained_name_summary_and_hash_share_one_capture(self):
        with self.replace_after_capture(self.trained_rule):
            trained = service.load_trained(self.trained)
        item = trained[self.trained_rule.name.removesuffix('.rules.json')]
        self.assertEqual(item['name'], self.rule['name'])
        self.assertEqual(item['sha256'], hashlib.sha256(self.rules_raw).hexdigest())
        self.assertEqual(item['summary'], ['person ≥ 0.7; 1s in Près du portail'])

    def test_trained_name_is_not_reread_after_rule_validation(self):
        reader = service.rules_item
        def change_after_validation(item):
            result = reader(item)
            item['path'].write_bytes(self.replacement(item['path']))
            return result
        with patch.object(service, 'rules_item', side_effect=change_after_validation):
            trained = service.load_trained(self.trained)
        item = trained[self.trained_rule.name.removesuffix('.rules.json')]
        self.assertEqual(item['name'], self.rule['name'])
        self.assertEqual(item['sha256'], hashlib.sha256(self.rules_raw).hexdigest())

    @contextmanager
    def count_json_reads(self):
        opened, real_open = Counter(), Path.open
        targets = {self.config, self.labels, self.rules, self.trained_rule}
        def opening(path, *args, **kwargs):
            if path in targets and (args[0] if args else kwargs.get('mode')) == 'rb':
                opened[path] += 1
            return real_open(path, *args, **kwargs)
        with patch.object(Path, 'open', new=opening):
            yield opened

    def test_each_catalog_json_is_read_once(self):
        with self.count_json_reads() as opened:
            self.catalog()
        self.assertEqual({path.name: count for path, count in opened.items()},
                         {'config.json': 1, 'labels.json': 1, 'rules.json': 1})

    def test_trained_rule_json_is_read_once(self):
        with self.count_json_reads() as opened:
            trained = service.load_trained(self.trained)
        self.assertEqual(len(trained), 1)
        self.assertEqual(opened[self.trained_rule], 1)

    def test_late_replacements_block_recorded_analysis_before_worker_start(self):
        for path in (self.labels, self.rules):
            with self.subTest(input=path.name):
                self.labels.write_bytes(self.labels_raw)
                self.rules.write_bytes(self.rules_raw)
                with self.replace_after_capture(path):
                    catalog = self.catalog()
                factory = Mock(side_effect=AssertionError('No worker should start'))
                jobs = service.Jobs(self.recordings, catalog, process_factory=factory,
                                    backend='opencv-cpu')
                try:
                    choices = jobs.available()
                    recording = choices['recordings'][0]['id']
                    jobs.start({'recording': recording, 'model': 'model', 'rules': 'rules'})
                    jobs.thread.join(5)
                    self.assertFalse(jobs.thread.is_alive())
                    self.assertEqual(jobs.snapshot()['error']['code'], 'CONFIG_CHANGED')
                    factory.assert_not_called()
                finally:
                    jobs.close()

    def test_late_replacements_block_live_start_before_worker_start(self):
        for path in (self.labels, self.rules):
            with self.subTest(input=path.name):
                self.labels.write_bytes(self.labels_raw)
                self.rules.write_bytes(self.rules_raw)
                with self.replace_after_capture(path):
                    catalog = self.catalog()
                factory = Mock(side_effect=AssertionError('No worker should start'))
                live = Live(catalog, process_factory=factory, backend='opencv-cpu')
                try:
                    with self.assertRaises(LiveError) as caught:
                        live.start({'model': 'model', 'rules': 'rules', 'camera': 'Fixture camera'})
                    self.assertEqual(caught.exception.code, 'CONFIG_CHANGED')
                    factory.assert_not_called()
                    self.assertEqual(live.sessions, {})
                finally:
                    live.close()

    def test_stable_utf8_bytes_explicit_names_and_rule_metadata_are_preserved(self):
        catalog = self.catalog()
        self.assertEqual(catalog['models']['model']['labels_sha256'],
                         hashlib.sha256(self.labels_raw).hexdigest())
        item = catalog['rules']['rules']
        self.assertEqual(item['name'], 'Reviewed rule group')
        self.assertEqual(item['sha256'], hashlib.sha256(self.rules_raw).hexdigest())
        self.assertEqual(item['training_reference'], {'person_rules': 1, 'whole_view': True})
        self.assertEqual(service.load_trained(self.trained)[
            self.trained_rule.name.removesuffix('.rules.json')]['name'], self.rule['name'])


if __name__ == '__main__':
    unittest.main()
