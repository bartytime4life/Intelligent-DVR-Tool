# Run a checked evaluation

[Dataset splits](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Dataset-splits) · [COCO import](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/COCO-annotation-import) · [MOT import](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/MOT-annotation-import)

`edge.evaluation_run` connects split validation and saved-trace scoring in one local command. It checks the complete declared collection, selects a validation or test manifest, runs the existing detection or tracking evaluator, then rechecks collection/source bindings before writing one report. It never opens cameras, runs inference, downloads data or modifies source files.

## Collect two independent tracking reviews

Give two reviewers separate copies of the same blank HTML workbook. Each person needs only a browser. The coordinator needs a source checkout with the pinned Python analysis dependencies. Keep the input folder, workbook and exported JSON private. The workbook contains real pixels and may reveal people, locations or text in the picture. Restrict it to authorized reviewers.

### Prepare the workbook

Freeze the classes, sampling, object definition, identity rules and dataset group before review. Use a single [evaluation manifest](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-evaluation) as a template. Keep the source, source hash, trace, model labels, camera, frame count, FPS and data kind. Declare source rights, annotation policy and intended split under `approval`. Use `["person"]`, `["car"]` or both classes. Leave `frames` and `alert_review_intervals` empty and omit `tracking` and `annotation_import`. Set aside the original unchanged. Each command below writes a new file.

```bash
python -m tools.tracking_review prepare --confirm-rights \
  --manifest /private/task/template.json --output /private/task/review.html
```

Confirm rights only when you have permission to show those frames to both reviewers. The tool checks the source hash and decodes the entire recording, including frames between samples. Every frame's start, end and duration must match the constant-rate clock within 1 ms. It requires a completed source-timed trace from the current tracker, matching sampled times and dimensions, 2–120 samples, at most 512 MiB of source media and 48 MiB of sampled PNG data. Variable-rate recordings remain outside this tracking workflow.

The HTML carries lossless sampled pictures, class names, timing, dimensions and an opaque task reference. The coordinator retains predictions, prior labels, paths, audio and the trace. Keep written instructions neutral and identical for both reviewers. Do not identify suspected errors or tell them which frames to focus on.

### Review without predictions

1. Open the HTML locally. Drag around the visible part of every requested object, including those in the background. For small objects or keyboard entry, use **Enter box in pixels**. Positions start at the upper left.
2. Reuse an anonymous number for the same object across samples. Give each new object its own number within the class. Never enter names. Use **Mark empty** only when none are visible. Use **Unsure** for tentative boxes or unclear continuity.
3. Use **Save draft** before closing. Work stays in the tab until you download it. **Load draft** restores your own file. Use **Next unfinished** to revisit uncertain frames. If a frame cannot be resolved, retain the draft and keep the task on hold.
4. Once all samples are reviewed, enter your alias, attest to independent work and **Export labels**. Send only the final JSON to the coordinator through the approved private channel.

### Compare and reconcile

```bash
python -m tools.tracking_review compare --manifest /private/task/template.json \
  --first /private/task/a.json --second /private/task/b.json \
  --output /private/task/comparison.json
```

The comparison rejects drafts, duplicate aliases, wrong tasks, missing samples, invalid boxes and duplicate IDs. It flags count differences, unmatched objects, ambiguous matches, box differences and changes in continuity. It compares anonymous IDs across frames in both directions. Only unambiguous same-class pairs with intersection over union of at least 0.5 establish a mapping. Different ID numbers alone are harmless. A clean comparison still requires human review. The software cannot verify who prepared the files or detect shared omissions.

Inspect both returns against the original frames without consulting predictions. Copy the report to `reviewed.json` and edit only its `decision` object. Set `approved_by` to the adjudicator's alias and document the `rationale` and `id_policy`. Choose `selection` of `first` or `second` for one complete return. For `reconciled`, include the entire resolved `frames` array in the same format as a return inside `decision`. Set `independence_checked`, `coverage_checked` and `approved` to true only after those checks pass. Leave unresolved cases on **HOLD**.

```bash
python -m tools.tracking_review finalize --manifest /private/task/template.json \
  --first /private/task/a.json --second /private/task/b.json \
  --decision /private/task/reviewed.json --output /private/task/final.json
```

The command recomputes the comparison, binds the exact returns and decision by hash and writes a native tracking manifest beside the template. It does no scoring or inference. Keep related edits and timing variants of one source together in one dataset partition. Treat previously investigated clips as development controls. For genuine held-out evaluation, run the checked command below twice with distinct output filenames and compare the full reports. Field acceptance remains **HOLD**.

## Score a checked split

Prepare reviewed annotations using the appropriate importer, then put the **final imported manifest hashes** in the [split collection](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Dataset-splits). Include all development and held-out manifests relevant to the experiment.

```bash
python3 -m edge.evaluation_run \
  --collection /private/pilot/splits.json \
  --manifest-id heldout \
  --mode tracking \
  --score-threshold 0.1 \
  --iou-threshold 0.5 \
  --output /private/pilot/checked-tracking-run.json
```

Use `--mode detection` for detection scoring. Detection defaults to score threshold 0.5; tracking defaults to 0.1. Both default to IoU threshold 0.5. Pin these before examining held-out results. The output records the effective values and retains the existing evaluator's metric definitions. Tracking requires the project's NumPy environment; detection and split checking use the standard library.

Select an entry's `id`, not a path. Training entries cannot be selected for scoring through this runner. A collection must still include a test partition and at least one development partition. The split validator checks every listed source, while the evaluator scores only the selected manifest. Development traces are not scored or qualified by this preflight.

## Result meanings

| Status | Exit | Contents and next action |
| --- | ---: | --- |
| `COMPLETED` | 0 | Split checks and selected-manifest scoring completed; inspect metrics, coverage and errors |
| `BLOCKED` | 1 | Split conflict report retained, with `evaluation: null`; repair the dataset partition before scoring |
| Input/evaluation error | 2 | No successful run report; correct the reported schema, binding, trace, threshold or file error |

Every report uses `intelligent-dvr.evaluation-run.v1` and retains `qualification: unqualified`. It contains the full split receipt, the selected manifest and collection hashes, parameters, runner/validator code hashes and the nested evaluation report. A completed run establishes neither field accuracy nor deployment readiness.

The runner requires the evaluator's returned manifest hash to match the collection entry. After scoring it repeats split validation, including source-byte hashing, and refuses a result if the collection or its listed manifests/source bytes have changed. This is a before/after consistency check, not a filesystem lock or tamper-proof snapshot. Work from a stable private copy without concurrent edits. The nested evaluator retains its own trace/model/label bindings; the split validator does not independently validate every development trace or source rights.

The output must be a new filename and is bounded to 32 MiB. It contains private grouping references and evaluation evidence; keep it with the private dataset rather than committing it. The run envelope is not a browser event receipt or a replacement for the nested evaluator's schema.

## Scope and limits

The standalone `edge.evaluate` and `edge.evaluate_tracking` commands remain available for existing workflows and do not automatically require a collection. Use this runner when the experiment requires the split check. It does not automatically approve imported labels, discover undeclared duplicates, infer participant identity or verify human grouping decisions.

Human alert-review input and timing warm-up overrides are not exposed by this first combined runner. Detection false-alert rates therefore remain unknown without a separate adjudicated evaluation. It scores existing traces; preparing recordings, independent labels and actual model inference remains a separate explicit workflow.

Tests exercise both evaluators with generated inputs, retained blocking receipts, unsupported selections, hash mismatches, lasting source/collection changes during scoring, invalid thresholds and output preservation. No new real-footage performance claim follows from those tests.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/evaluation-run.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
