# Keep development and evaluation data separate

[Research plan](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Research-and-real-data) · [COCO import](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/COCO-annotation-import) · [Offline evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-evaluation)

The split validator checks a declared collection of local evaluation manifests for repeated source bytes and scene, session or participant groups shared across training, validation and test partitions. It reads metadata and hashes source files; it does not decode footage, infer identity, load a model or use the network.

Run it before tuning or evaluating a candidate. Its receipt binds the exact collection and manifest bytes. Retain the receipt with the private run inputs; rerun after changing any inputs. A `CONSISTENT` result means only that the listed data passes these structural checks. It is not independent proof of grouping, annotation quality, representativeness or model performance.

## Create the collection

Put the collection above the manifest folders. Paths must be relative and remain inside that directory; referenced source files remain inside each manifest directory. Include every manifest used for the experiment. Keep real recordings and all private metadata outside Git.

```json
{
  "schema": "intelligent-dvr.split-collection.v1",
  "reviewed_by": "REPLACE_WITH_REVIEWER_ID",
  "reviewed_at": "REPLACE_WITH_DATE",
  "grouping_policy": "REPLACE_WITH_SCENE_SESSION_AND_PARTICIPANT_POLICY",
  "grouping_reviewed": true,
  "manifests": [
    {
      "id": "development",
      "split": "train",
      "manifest": "development/manifest.json",
      "manifest_sha256": "REPLACE_WITH_MANIFEST_SHA256",
      "clips": [{
        "camera": "camera-A",
        "source_sha256": "REPLACE_WITH_SOURCE_SHA256",
        "groups": [{"kind": "scene", "id": "scene-A"}]
      }]
    },
    {
      "id": "heldout",
      "split": "test",
      "manifest": "heldout/manifest.json",
      "manifest_sha256": "REPLACE_WITH_MANIFEST_SHA256",
      "clips": [{
        "camera": "camera-B",
        "source_sha256": "REPLACE_WITH_SOURCE_SHA256",
        "groups": [{"kind": "scene", "id": "scene-B"}]
      }]
    }
  ]
}
```

This template is not an approval. Replace placeholders and set `grouping_reviewed` only after checking the entire collection. Use lowercase SHA-256 values from the exact files, including final annotation-import output where applicable. The collection's `split` is the machine-checked partition; the manifest's legacy free-text approval description is retained separately.

Group IDs are case-sensitive, collection-wide pseudonyms, not file names. Every clip requires at least one scene group. Add session groups for shared capture sessions and participant groups for consented speaker/body experiments requiring participant-disjoint evaluation. Use the same group IDs across alternate encodes, adjacent segments and camera views of the same underlying event. A clip spanning several scenes or participants can carry several groups. No biometric matching is used to assign these IDs.

For MOT17, detector variants of the same underlying scene should share a scene group. The validator uses your reviewed grouping, not a filename heuristic. It cannot detect an omitted relationship or visually similar footage with different bytes.

## Run and interpret

```bash
python3 -m edge.validate_splits \
  --collection /private/pilot/splits.json \
  --output /private/pilot/split-report.json
```

Use corresponding private paths on Windows and the installed Python command. The output must be a new file.

| Result | Exit | Meaning |
| --- | ---: | --- |
| `CONSISTENT` | 0 | No duplicate source or cross-partition declared group found within the listed collection |
| `CONFLICT` | 1 | A report is written with the affected manifest IDs, cameras and partitions; correct the split before evaluation |
| Input error | 2 | Invalid schema, missing bindings, changed hashes, malformed inputs or unsupported configuration; no successful report |

The validator requires a test partition and at least one development partition (`train` or `validation`). It rejects mixed synthetic/real collections, repeated manifest bytes and missing clip bindings. It reports repeated source hashes even inside one partition to prevent duplicate sample weighting. Sharing a scene within the same partition is allowed when source bytes differ; sharing any declared group across partitions is a conflict.

Limits: 2–100 manifests, 1–100 clips per manifest, at most 1,000 clips total and 1–16 groups per clip. JSON inputs and reports are bounded to 8 MiB each. Sources are hashed in chunks. Reports contain group pseudonyms and source hashes, so keep them private alongside the dataset.

## Integration and remaining work

Use the [checked evaluation runner](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Checked-evaluation-run) to require this preflight and selected-manifest scoring in one command. The standalone validator remains separate from `edge.evaluate` and the COCO importer. The report does not validate traces or compute accuracy. Run the existing evaluator separately; it binds source/model/trace evidence. Store the split receipt and evaluation report together and confirm their manifest hashes match. A new receipt does not make a previously tuned test set independent again.

A [strict MOT annotation importer](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/MOT-annotation-import) is available for compatible pedestrian exports. Full benchmark ignore/distractor preprocessing and perceptual duplicate detection remain future work. Genuine held-out evidence still depends on independent labeling and a frozen experimental protocol.

Validation uses generated fixtures covering scene variants, participant/session leakage, identical bytes under different group names, missing bindings, changed files, malformed declarations and retained conflict reports. These tests establish the checker behavior without claiming field qualification.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/dataset-splits.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
