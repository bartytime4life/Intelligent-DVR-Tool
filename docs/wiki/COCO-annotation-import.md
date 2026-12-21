# Import COCO-format frame annotations

[Research plan](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Research-and-real-data) · [Offline evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-evaluation)

Convert independently reviewed COCO-format bounding boxes into a new evaluation manifest. This first adapter is for annotation exports of frames from recordings that already have completed analyzer traces. It does not turn a collection of unrelated COCO photographs into a recording or establish temporal accuracy.

The importer uses only Python's standard library. It never downloads datasets, loads models, opens cameras or reads image pixels. Keep private exports, recordings, plans and results outside Git.

## Workflow

1. Start with the manifest described in [offline evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-evaluation), preserving its source paths/hashes, model labels, classes, approval, source timing and completed traces. Save a separate template with each clip's `frames` set to `[]`. Existing annotations are never replaced.
2. Export COCO detection annotations for independently labeled frames. Use exact model label names for the evaluated classes. Each image needs an integer ID, width and height. Each annotation needs a unique integer ID, image/category IDs, pixel `[left, top, width, height]` box and explicit `iscrowd: 0`.
3. Independently verify which source frame each image represents. Confirm original dimensions, orientation, crop and resize history. The adapter cannot verify this relationship from metadata. Cropped or resized coordinate spaces must be reconciled before import; do not merely change dimensions.
4. Create the reviewed import plan below. Its two hashes bind the exact template and annotation JSON bytes. Recalculate them only after deliberate review of changed inputs.
5. Import into a new filename beside the template, then evaluate normally. The evaluator still checks model/rule/source bindings and trace coverage. Existing human alert-review files bind the old manifest hash and cannot be reused without a new review binding.

```bash
python3 -m edge.import_coco \
  --manifest /private/pilot/template.json \
  --annotations /private/pilot/annotations.json \
  --plan /private/pilot/import-plan.json \
  --output /private/pilot/evaluation-imported.json

python3 -m edge.evaluate \
  --manifest /private/pilot/evaluation-imported.json \
  --output /private/pilot/detection-report.json
```

On Windows use equivalent private paths and `py -3` or the activated environment's `python`. Paths above are placeholders. No directories, recordings or annotations are supplied by these commands.

## Reviewed plan

This is a template, not a runnable approval or evidence record. Replace every placeholder with reviewed information. Compute SHA-256 with `sha256sum` on Linux, `shasum -a 256` on macOS or PowerShell `Get-FileHash -Algorithm SHA256` on Windows.

```json
{
  "schema": "intelligent-dvr.coco-import-plan.v1",
  "manifest_sha256": "REPLACE_WITH_TEMPLATE_SHA256",
  "annotations_sha256": "REPLACE_WITH_ANNOTATIONS_SHA256",
  "dataset": "REPLACE_WITH_DATASET_OR_PRIVATE_CAPTURE_ID",
  "release": "REPLACE_WITH_VERSION",
  "source_reference": "REPLACE_WITH_OFFICIAL_URL_OR_PRIVATE_RECORD_REFERENCE",
  "rights_reference": "REPLACE_WITH_LICENSE_AND_CONSENT_RECORD_REFERENCE",
  "allowed_use": "REPLACE_WITH_AUTHORIZED_USE",
  "reviewed_by": "REPLACE_WITH_REVIEWER_ID",
  "reviewed_at": "REPLACE_WITH_REVIEW_DATE",
  "exhaustive_classes": true,
  "frame_mapping_reviewed": true,
  "frames": [
    {"image_id": 101, "camera": "camera-pseudonym", "frame_index": 0}
  ]
}
```

The two true values are explicit human declarations. Set them only after reviewing completeness and the frame mapping. Text fields record decisions; software does not verify legal permission or annotation truth. Keep personally identifying consent records separate and reference them by private IDs.

## What is checked

| Input condition | Behavior |
| --- | --- |
| Image/annotation/category IDs | Require unique integer IDs and valid references; category names must be unique |
| Category names | Exact matching to evaluated model classes; no implicit COCO category-index conversion |
| Mapped image/frame | Require one image per unique analyzed destination; every clip must have at least one mapped frame |
| Empty mapped image | Becomes an explicit negative frame for all evaluated classes, relying on the completeness declaration |
| Unmapped image | Does not become a negative frame; count recorded in import provenance |
| Annotation of another class | Excluded from evaluation; count recorded for mapped images |
| Crowd or ignore annotation in an evaluated class on a mapped frame | Reject the import; these semantics cannot be represented by the current evaluator |
| Box outside image, zero area or nonfinite coordinates | Reject; never clip or repair silently |
| Existing template labels, duplicate sources, changed source bytes or partial/incompatible trace | Reject |
| Input JSON | Bounded reads; duplicate keys and nonfinite values rejected |
| Output | New file only, beside template to preserve relative paths; no source files changed |

Bounds: annotation JSON 32 MiB; template/plan/output 8 MiB; at most 100,000 images and annotations, 1,000 categories, 100 clips, 10,000 mapped frames total and 1,000 evaluated objects per frame. This is a bounded pilot importer, not a full COCO release loader. Prepare an independently reviewed subset when necessary; do not discard difficult annotations to improve a score.

## Provenance and interpretation

The output retains the evaluation-manifest schema and original data kind. `annotation_import` records the template, annotation and plan hashes, dataset/release, rights references, reviewer, mapped-frame count and exclusions. The subsequent evaluation report binds this full manifest by hash. Retain all input files privately to reproduce the chain.

This adapter produces the existing fixed-threshold detection precision/recall report. It does **not** implement official COCO AP, crowd matching, segmentation, pose evaluation or MOT/TrackEval conversion. It does not enforce split isolation across different manifests; use the [research plan's](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Research-and-real-data) scene/session grouping protocol until a collection-level split validator is added. Frame correspondence, image dimensions, exhaustive labels and rights remain human-reviewed declarations.

## Verification

`python3 -m unittest discover -s tests -p test_import_coco.py` exercises synthetic box normalization, empty frames, end-to-end evaluator parity, unsupported annotations, duplicate IDs/mappings, invalid dimensions, changed inputs, approval declarations, output preservation and malformed JSON. These checks establish conversion behavior, not accuracy on real footage.

Format reference: [official COCO Python API](https://github.com/cocodataset/cocoapi/blob/master/PythonAPI/pycocotools/coco.py). Dataset acquisition remains subject to [COCO terms](https://cocodataset.org/dataset/termsofuse.htm); an annotation export format does not grant rights to its images.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/coco-annotation-import.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
