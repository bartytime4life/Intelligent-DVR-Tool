"""COCO conversion and evaluator integration using supplied synthetic labels."""
import copy
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

from edge.evaluation import digest, evaluate
from edge.import_coco import PLAN_SCHEMA, convert, main
from evaluation_fixtures import make_fixture, write_json


class CocoImportTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.manifest, _, _ = make_fixture(self.root)
        self.expected = copy.deepcopy(self.manifest['clips'][0]['frames'])
        self.coco = {'images': [], 'categories': [{'id': 7, 'name': 'person'},
                     {'id': 23, 'name': 'car'}, {'id': 42, 'name': 'bicycle'}], 'annotations': []}
        self.plan = {'schema': PLAN_SCHEMA, 'dataset': 'generated arithmetic fixture',
                     'release': '1', 'source_reference': 'local synthetic generator',
                     'rights_reference': 'generated labels', 'allowed_use': 'regression testing',
                     'reviewed_by': 'fixture', 'reviewed_at': '2026-12-21',
                     'exhaustive_classes': True, 'frame_mapping_reviewed': True, 'frames': []}
        ids = {'person': 7, 'car': 23, 'bicycle': 42}
        for frame in self.expected:
            image_id = frame['frame_index']+100
            self.coco['images'].append({'id': image_id, 'width': 100, 'height': 200})
            self.plan['frames'].append({'image_id': image_id, 'camera': 'synthetic-camera',
                                        'frame_index': frame['frame_index']})
            for obj in frame['objects']:
                x, y, w, h = obj['box']
                self.coco['annotations'].append({'id': len(self.coco['annotations'])+1,
                    'image_id': image_id, 'category_id': ids[obj['label']], 'iscrowd': 0,
                    'bbox': [x*100, y*200, w*100, h*200]})
        self.manifest['clips'][0]['frames'] = []
        self.save()

    def save(self):
        write_json(self.root/'template.json', self.manifest)
        write_json(self.root/'coco.json', self.coco)
        self.plan['manifest_sha256'] = digest(self.root/'template.json')
        self.plan['annotations_sha256'] = digest(self.root/'coco.json')
        write_json(self.root/'plan.json', self.plan)

    def convert(self):
        return convert(self.root/'template.json', self.root/'coco.json', self.root/'plan.json')

    def test_roundtrip_normalization_negatives_and_evaluator_parity(self):
        result = self.convert()
        self.assertEqual(result['clips'][0]['frames'], self.expected)
        write_json(self.root/'converted.json', result)
        score = evaluate(self.root/'converted.json')
        original = evaluate(self.root/'manifest.json')
        self.assertEqual(score['per_class'], original['per_class'])
        self.assertEqual(score['frames_annotated'], 4)
        self.assertEqual(result['data_kind'], 'synthetic')
        self.assertEqual(result['annotation_import']['annotations_sha256'], digest(self.root/'coco.json'))
        self.assertTrue(all(v == 'unqualified' for v in score['qualification'].values()))

    def test_crowd_ignore_and_invalid_boxes_rejected(self):
        for patch in ({'iscrowd': 1}, {'iscrowd': True}, {'ignore': 1},
                      {'bbox': [-1, 0, 10, 20]}, {'bbox': [90, 0, 20, 20]},
                      {'bbox': [0, 0, 0, 20]}, {'bbox': [True, 0, 10, 20]}):
            with self.subTest(patch=patch):
                original = copy.deepcopy(self.coco['annotations'][0])
                self.coco['annotations'][0].update(patch)
                self.save()
                with self.assertRaises(ValueError): self.convert()
                self.coco['annotations'][0] = original

    def test_duplicate_ids_and_unknown_references_rejected(self):
        for section in ('images', 'categories', 'annotations'):
            with self.subTest(section=section):
                self.coco[section].append(copy.deepcopy(self.coco[section][0]))
                self.save()
                with self.assertRaises(ValueError): self.convert()
                self.coco[section].pop()
        self.coco['annotations'][0]['category_id'] = 999
        self.save()
        with self.assertRaisesRegex(ValueError, 'reference'): self.convert()

    def test_duplicate_mapping_and_unanalyzed_frame_rejected(self):
        self.plan['frames'].append(copy.deepcopy(self.plan['frames'][0]))
        self.save()
        with self.assertRaisesRegex(ValueError, 'reused'): self.convert()
        self.plan['frames'].pop()
        self.plan['frames'][1]['frame_index'] = 0
        self.save()
        with self.assertRaisesRegex(ValueError, 'destination'): self.convert()
        self.plan['frames'][1]['frame_index'] = 9
        self.save()
        with self.assertRaisesRegex(ValueError, 'Unanalyzed'): self.convert()

    def test_rights_and_review_declarations_required(self):
        for key in ('allowed_use', 'rights_reference', 'exhaustive_classes', 'frame_mapping_reviewed'):
            with self.subTest(key=key):
                old = self.plan.pop(key)
                self.save()
                with self.assertRaises(ValueError): self.convert()
                self.plan[key] = old

    def test_bound_inputs_and_source_mutation_rejected(self):
        with (self.root/'coco.json').open('a') as stream: stream.write(' ')
        with self.assertRaisesRegex(ValueError, 'annotations hash'): self.convert()
        self.save()
        (self.root/'source.synthetic.txt').write_text('changed')
        with self.assertRaisesRegex(ValueError, 'Source hash'): self.convert()

    def test_existing_annotations_and_real_claim_rejected(self):
        self.manifest['clips'][0]['frames'] = self.expected
        self.save()
        with self.assertRaisesRegex(ValueError, 'empty'): self.convert()
        self.manifest['clips'][0]['frames'] = []
        self.manifest['data_kind'] = 'approved-local-recordings'
        self.save()
        with self.assertRaisesRegex(ValueError, 'Synthetic trace'): self.convert()

    def test_omitted_frames_remain_unannotated(self):
        self.plan['frames'] = self.plan['frames'][:1]
        self.save()
        result = self.convert()
        self.assertEqual(len(result['clips'][0]['frames']), 1)
        self.assertEqual(result['annotation_import']['unmapped_images'], 3)

    def test_invalid_dimensions_and_missing_class_rejected(self):
        self.coco['images'][0]['width'] = 0
        self.save()
        with self.assertRaises(ValueError): self.convert()
        self.coco['images'][0]['width'] = 100
        self.coco['categories'].pop()
        self.save()
        with self.assertRaisesRegex(ValueError, 'category names'): self.convert()

    def test_cli_preserves_inputs_and_refuses_overwrite_or_relocation(self):
        args = ['--manifest', str(self.root/'template.json'), '--annotations', str(self.root/'coco.json'),
                '--plan', str(self.root/'plan.json'), '--output', str(self.root/'converted.json')]
        before = digest(self.root/'template.json')
        with contextlib.redirect_stdout(io.StringIO()): self.assertEqual(main(args), 0)
        self.assertEqual(digest(self.root/'template.json'), before)
        output_hash = digest(self.root/'converted.json')
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit): main(args)
        self.assertEqual(digest(self.root/'converted.json'), output_hash)
        args[-1] = str(self.root/'other'/'converted.json')
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit): main(args)

    def test_malformed_json_does_not_create_output(self):
        (self.root/'coco.json').write_text('{"images": [], "images": []}')
        args = ['--manifest', str(self.root/'template.json'), '--annotations', str(self.root/'coco.json'),
                '--plan', str(self.root/'plan.json'), '--output', str(self.root/'bad.json')]
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit): main(args)
        self.assertFalse((self.root/'bad.json').exists())


if __name__ == '__main__': unittest.main()
