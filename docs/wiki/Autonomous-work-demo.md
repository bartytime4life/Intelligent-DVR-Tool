# From a work plan to executed work

Run a bounded work order and inspect the resulting interactive report. The executor
prepares inputs, invokes the actual tracker and rule engine, imports annotations,
checks dataset separation, calculates metrics and packages evidence without a
manual handoff between steps.

## Run the demonstration

Use a full repository checkout, including `tests/`, with Python and the tracking
evaluation dependencies installed (NumPy is required). See the
[tracking evaluation guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Tracking-evaluation) for the evaluation environment.
No camera, model download, network service or LLM is needed.

```bash
python3 scripts/autonomous-demo.py --plan docs/demo-work-plan.json --output qa-local/my-demo
```

Open `qa-local/my-demo/Autonomous-DVR-Demo.html` in a browser. It contains a selectable
tracking replay, calculated metrics, measured execution ledger, stopping-condition
result, artifact hashes and a downloadable JSON receipt. Replay starts only when
you press Play. The page is self-contained and makes no network requests.

The output directory must be new. Choose another directory for each run; existing
results are never overwritten.

## Paperwork becomes actions

| Work order | Automatically executed work | Evidence |
| --- | --- | --- |
| Select named scenarios | Generate prescribed paths and run Tracker / RuleEngine with supplied observations | Source fixtures, labels and actual output traces |
| Request annotation import | Produce MOT annotations and a bound import plan; invoke `edge.import_mot` | Imported manifest and provenance |
| Set scoring thresholds | Create a split collection; invoke `edge.evaluation_run` | Split receipt and tracking metrics |
| Require separation | Submit a separate deliberately conflicting collection | `BLOCKED` receipt with no evaluation |
| Produce a reviewable result | Assemble saved results into HTML and JSON | Interactive report and execution journal |

The default plan executes four scenarios: crossing, temporary occlusion,
disappearance/reappearance and confidence changes. This is 18 recorded steps.
The plan schema accepts only a goal, these named scenarios and numeric thresholds;
it cannot supply shell commands. Edit [demo-work-plan.json](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/demo-work-plan.json)
to select a subset or change thresholds. The goal is descriptive; the executor
does not interpret arbitrary prose into new actions.

## Failure and provenance

A command failure stops subsequent work and retains a failed journal and report.
Each child process has a 60-second timeout. The deliberately conflicting control
is an expected refusal, so the demonstration completes only when scoring is
confirmed absent. Review `execution.json` for command arguments, exit codes,
durations and captured output; `blocked-run.json` contains the full conflict.

The receipt includes the original plan hash, the saved normalized plan hash and
the executor source hash. Its artifact inventory covers files produced before
the final receipt and HTML report, excluding the receipt itself. These hashes
identify bytes; they are not an independent attestation of execution.

## What this establishes

This demonstrates deterministic autonomous orchestration of real repository code
over synthetic detections. Ground truth comes from prescribed paths independently
of tracker outputs. There is no detector inference, camera capture, GPU benchmark
or deployment. All results remain **synthetic and unqualified**. A perfect score
on a fixture is not field accuracy. Real recordings still need authorization,
independent labels, dataset review and the [checked evaluation run](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Checked-evaluation-run).

Validate the executor with:

```bash
python3 -m unittest discover -s tests -p 'test_autonomous_demo.py' -v
```

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/autonomous-demo.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
