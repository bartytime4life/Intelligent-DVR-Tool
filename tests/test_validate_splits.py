"""Generated split fixtures; no real recording or model qualification."""
import contextlib
import copy
import io
import json
from pathlib import Path
import tempfile
import unittest

from edge.evaluation import digest
from edge.validate_splits import COLLECTION_SCHEMA, main, validate
from evaluation_fixtures import make_fixture, write_json


class SplitTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.collection = {'schema': COLLECTION_SCHEMA, 'reviewed_by': 'fixture',
                           'reviewed_at': '2026-12-21', 'grouping_policy': 'scene-disjoint synthetic fixtures',
                           'grouping_reviewed': True, 'manifests': []}
        for name, split in [('development', 'train'), ('heldout', 'test')]:
            folder = self.root/name
            manifest, _, _ = make_fixture(folder)
            manifest['approval']['split'] = split
            (folder/'source.synthetic.txt').write_text('synthetic '+name)
            manifest['clips'][0]['source_sha256'] = digest(folder/'source.synthetic.txt')
            write_json(folder/'manifest.json', manifest)
            self.collection['manifests'].append({'id': name, 'split': split,
                'manifest': name+'/manifest.json', 'manifest_sha256': digest(folder/'manifest.json'),
                'clips': [{'camera': manifest['clips'][0]['camera'],
                           'source_sha256': manifest['clips'][0]['source_sha256'],
                           'groups': [{'kind': 'scene', 'id': name}]}]})
        self.save()

    def save(self): write_json(self.root/'collection.json', self.collection)

    def run_check(self):
        self.save()
        return validate(self.root/'collection.json')

    def update_manifest(self, index, mutate):
        entry = self.collection['manifests'][index]
        path = self.root/entry['manifest']
        manifest = json.loads(path.read_text())
        mutate(manifest)
        write_json(path, manifest)
        entry['manifest_sha256'] = digest(path)

    def test_distinct_groups_are_consistent_but_unqualified(self):
        result = self.run_check()
        self.assertEqual(result['status'], 'CONSISTENT')
        self.assertEqual(result['clips'], 2)
        self.assertEqual(result['conflicts'], [])
        self.assertEqual(result['qualification'], 'unqualified')
        self.assertEqual(result, self.run_check())

    def test_scene_variants_with_different_bytes_conflict(self):
        for entry in self.collection['manifests']:
            entry['clips'][0]['groups'][0]['id'] = 'MOT17-scene-02'
        result = self.run_check()
        self.assertEqual(result['status'], 'CONFLICT')
        self.assertEqual(result['conflicts'][0]['reason'], 'cross-split-group')
        self.assertEqual(len(result['conflicts'][0]['members']), 2)

    def test_session_and_participant_groups_cross_splits(self):
        for kind in ['session', 'participant']:
            with self.subTest(kind=kind):
                for entry in self.collection['manifests']:
                    entry['clips'][0]['groups'] = [{'kind': 'scene', 'id': entry['id']},
                                                  {'kind': kind, 'id': 'shared'}]
                self.assertEqual(self.run_check()['conflicts'][0]['kind'], kind)

    def test_identical_bytes_conflict_even_if_group_names_differ(self):
        source = self.root/'heldout/source.synthetic.txt'
        source.write_bytes((self.root/'development/source.synthetic.txt').read_bytes())
        self.update_manifest(1, lambda m: m['clips'][0].update(source_sha256=digest(source)))
        self.collection['manifests'][1]['clips'][0]['source_sha256'] = digest(source)
        self.assertEqual(self.run_check()['conflicts'][0]['reason'], 'repeated-source')

    def test_changed_manifest_or_source_is_rejected(self):
        path = self.root/'heldout/manifest.json'
        original = path.read_bytes()
        path.write_bytes(original+b' ')
        with self.assertRaisesRegex(ValueError, 'Manifest hash'): self.run_check()
        path.write_bytes(original)
        (self.root/'heldout/source.synthetic.txt').write_text('changed')
        with self.assertRaisesRegex(ValueError, 'Source bytes'): self.run_check()

    def test_every_clip_must_be_bound_with_a_scene(self):
        entry = self.collection['manifests'][1]
        binding = copy.deepcopy(entry['clips'])
        entry['clips'] = []
        with self.assertRaisesRegex(ValueError, 'every'): self.run_check()
        entry['clips'] = binding
        entry['clips'][0]['groups'] = [{'kind': 'session', 'id': 'only-session'}]
        with self.assertRaisesRegex(ValueError, 'scene'): self.run_check()

    def test_all_test_or_missing_test_is_rejected(self):
        for split in ['test', 'train']:
            for entry in self.collection['manifests']: entry['split'] = split
            with self.assertRaisesRegex(ValueError, 'development split'): self.run_check()

    def test_mixed_synthetic_real_is_rejected(self):
        self.update_manifest(1, lambda m: m.update(data_kind='approved-local-recordings'))
        with self.assertRaisesRegex(ValueError, 'mix'): self.run_check()

    def test_duplicate_ids_groups_and_unreviewed_input_rejected(self):
        original = copy.deepcopy(self.collection)
        mutations = [lambda c: c.update(grouping_reviewed=False),
                     lambda c: c['manifests'][1].update(id='development'),
                     lambda c: c['manifests'][1]['clips'][0]['groups'].append({'kind': 'scene', 'id': 'heldout'}),
                     lambda c: c['manifests'][1]['clips'][0]['groups'][0].update(id=' heldout')]
        for mutate in mutations:
            self.collection = copy.deepcopy(original)
            mutate(self.collection)
            with self.assertRaises(ValueError): self.run_check()

    def test_path_escape_rejected(self):
        self.collection['manifests'][0]['manifest'] = '../manifest.json'
        with self.assertRaisesRegex(ValueError, 'relative'): self.run_check()

    def test_cli_retains_conflict_report_and_never_overwrites(self):
        for entry in self.collection['manifests']: entry['clips'][0]['groups'][0]['id'] = 'shared'
        self.save()
        args = ['--collection', str(self.root/'collection.json'), '--output', str(self.root/'report.json')]
        with contextlib.redirect_stdout(io.StringIO()): self.assertEqual(main(args), 1)
        report = json.loads((self.root/'report.json').read_text())
        self.assertEqual(report['status'], 'CONFLICT')
        before = digest(self.root/'report.json')
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit): main(args)
        self.assertEqual(before, digest(self.root/'report.json'))


if __name__ == '__main__': unittest.main()
