# Import MOT tracking annotations

[Tracking evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Tracking-evaluation) · [Dataset splits](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Dataset-splits) · [Research plan](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Research-and-real-data)

The local MOT adapter accepts a strict subset of the MOT16/17 nine-column ground-truth format for one complete pedestrian sequence. It creates a new evaluation manifest with anonymous track IDs and labels on every analyzed frame. It does not download datasets, generate recordings, run models or identify people.

## Supported contract

Rows contain `frame,id,left,top,width,height,mark,class,visibility`. Frames start at 1; the output's source-frame index is `frame - 1`. IDs are positive integers and become `mot-<id>` within the sequence. They remain anonymous continuity labels through gaps and reentry.

All rows must have `mark=1` and pedestrian `class=1`, with visibility between 0 and 1. Visibility is validated, not used to remove difficult objects. Duplicate frame/ID pairs, nonfinite values, invalid dimensions, out-of-sequence frames and out-of-image boxes are rejected. Boxes are not silently clipped.

**This is not the complete MOTChallenge evaluation protocol.** That protocol includes distractor/ignore preprocessing that our manifest cannot express. An unsupported row anywhere in the input stops import, including on unsampled frames. Do not remove distractors or difficult objects merely to make an official sequence pass. Use independently reviewed compatible exports; full official-sequence preprocessing remains future work.

References: [MOT16 format and annotation protocol](https://arxiv.org/html/1603.00831v2) and [TrackEval MOT dataset adapter](https://github.com/JonathonLuiten/TrackEval/blob/master/trackeval/datasets/mot_challenge_2d_box.py). Dataset and checkpoint rights require separate review.

## Prepare the inputs

Start from the [evaluation manifest](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-evaluation) for an analyzed constant-rate recording. Use exactly one clip, `classes: ["person"]` and an empty clip `frames` array. Keep all source/model/approval bindings. The trace must be completed and contain sampled-frame dimensions matching the annotation coordinate space.

Verify constant frame rate independently before importing. The importer and evaluator
both [check the recording clock](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Tracking-evaluation#check-the-recording-clock).
Decoded samples that contradict the declared cadence by more than 1 ms stop import.
The import record's `cadence_status` distinguishes consistent sampled timestamps
from unverified nominal decisions. Neither establishes full recording cadence.

Create a plan with the exact template and annotation hashes. This example is a template, not permission or a runnable evidence record:

```json
{
  "schema": "intelligent-dvr.mot-import-plan.v1",
  "manifest_sha256": "REPLACE_WITH_TEMPLATE_SHA256",
  "annotations_sha256": "REPLACE_WITH_GT_SHA256",
  "dataset": "REPLACE_WITH_DATASET",
  "release": "REPLACE_WITH_RELEASE",
  "sequence": "REPLACE_WITH_SEQUENCE",
  "source_reference": "REPLACE_WITH_OFFICIAL_OR_PRIVATE_REFERENCE",
  "rights_reference": "REPLACE_WITH_RIGHTS_RECORD",
  "allowed_use": "REPLACE_WITH_ALLOWED_USE",
  "reviewed_by": "REPLACE_WITH_REVIEWER",
  "reviewed_at": "REPLACE_WITH_DATE",
  "id_policy": "REPLACE_WITH_INDEPENDENT_ANONYMOUS_ID_POLICY",
  "independent_labels": true,
  "exhaustive_sequence": true,
  "frame_mapping_reviewed": true,
  "sequence_length": 100,
  "width": 1920,
  "height": 1080,
  "fps": 25,
  "box_origin": 0
}
```

Replace the illustrative dimensions, rate and length with independently checked sequence metadata. Explicitly choose `box_origin` 0 or 1 according to the export's coordinate convention; the importer subtracts it from left/top before normalization. There is no guessed origin. Confirm the exported frames match the recording without cropping, resizing, rotation, frame drops, retiming or trimming. Metadata and byte hashes do not prove this correspondence.

Set the three declarations to true only after reviewing the full source/annotation relationship and label completeness. Every row is parsed and validated. Rows on unsampled frames are counted in provenance but not scored. Sampled frames without a row become explicit negatives, so incomplete annotation files can still mislead if their completeness is falsely declared.

## Import, check and score

```bash
python3 -m edge.import_mot \
  --manifest /private/pilot/template.json \
  --annotations /private/pilot/gt.txt \
  --plan /private/pilot/mot-plan.json \
  --output /private/pilot/mot-imported.json

python3 -m edge.evaluate_tracking \
  --manifest /private/pilot/mot-imported.json \
  --output /private/pilot/tracking-report.json
```

Use matching Windows paths and the configured Python command where applicable. The importer uses the standard library; the tracking evaluator requires the project's NumPy environment. No installation occurs automatically. Before scoring, include the final imported manifest hash in the [split collection](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Dataset-splits) and run its validator. Related MOT17 detector variants must share a scene group.

Outputs must be new files, with the imported manifest beside its template to preserve relative paths. Keep real inputs and reports outside source control. The original recording, annotations, template and traces remain unchanged.

`annotation_import` retains annotation/template/plan/trace hashes, provenance, the coordinate-origin choice, parsed row count and unsampled-row count. Retain these inputs with the report. The evaluation report binds the complete imported manifest; it remains unqualified and uses the existing sampled-sequence metric definitions, not an official leaderboard score.

Limits: 16 MiB / 100,000 annotation rows; 8 MiB template, plan and output; one sequence of at most 100,000 source frames; existing trace limit of 10,000 sampled frames; at most 1,000 objects per sampled frame. The evaluator independently applies its ID/matrix bounds. An empty annotation file is accepted only under the same explicit exhaustive-sequence declaration and creates all-negative sampled labels.

## Verification

Generated tests cover evaluator metric parity, anonymous continuity, empty frames, one-based frame conversion, both explicit box origins, unsampled-row accounting, rejected distractors/ignored rows, invalid coordinates, duplicate IDs, changed inputs, dimension/rate mismatch and output preservation. No public dataset or private footage was used in these regression tests.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/mot-annotation-import.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
