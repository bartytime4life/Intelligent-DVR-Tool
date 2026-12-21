# Run a checked evaluation

[Dataset splits](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Dataset-splits) · [COCO import](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/COCO-annotation-import) · [MOT import](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/MOT-annotation-import)

`edge.evaluation_run` connects split validation and saved-trace scoring in one local command. It checks the complete declared collection, selects a validation or test manifest, runs the existing detection or tracking evaluator, then rechecks collection/source bindings before writing one report. It never opens cameras, runs inference, downloads data or modifies source files.

## One command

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
