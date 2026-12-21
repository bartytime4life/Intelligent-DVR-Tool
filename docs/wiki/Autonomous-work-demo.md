# From a work plan to executed work

Run a bounded work order and inspect the resulting interactive report. The executor
prepares inputs, invokes the actual tracker and rule engine, imports annotations,
checks dataset separation, calculates metrics and packages evidence without a
manual handoff between steps.

## Run the demonstration

### Desktop starter

In a full checkout, open **DVR-Demo.py** with your installed project Python environment.
If your operating system associates `.py` files with Python, double-clicking opens it;
otherwise launch `python3 DVR-Demo.py` (Windows: `py -3 DVR-Demo.py`). This is a source
launcher, not a packaged installer. Python 3.11+, NumPy and Tkinter are required.

1. The window checks Python, required project files and NumPy without starting the demo.
2. Choose **Quick check**, **Select all**, or tick the examples you want. Choose a
   results folder if desired, then select **Run demo**.
3. When execution finishes, select **Open results** to explore the report.

Each run receives a fresh subfolder. The window stays responsive while work runs,
prevents duplicate starts, and displays the captured output when finished. A stopped
run can still expose its failure report. A missing report is never presented as success.
Closing waits for the bounded work to finish. Nothing starts automatically after a run.

If execution reaches its 15-minute limit, the starter shows **Time limit reached**,
keeps the result-folder path and captured diagnostics visible, and offers any report
already created. Completion is not confirmed even if a receipt says completed: the
process did not return successfully. Keep the folder for troubleshooting; check setup
before retrying. A retry writes to a new folder and leaves partial evidence intact.
An interrupted receipt may still say `RUNNING`; do not edit it to mark success.

The setup check does not install packages or activate cameras. If Tkinter or a desktop
display is unavailable, the terminal prints the guided command below. For a read-only
setup check without a window, use `python3 DVR-Demo.py --check`.

**Return to earlier work:** select **Open saved run**, choose an individual
`demo-…` folder, and select **Open results**. Both `execution.json` and
`Autonomous-DVR-Demo.html` must be present. The starter labels completed and stopped
runs separately and displays a short summary before opening the report. Loading
saved results is read-only and does not require NumPy to be available; it never
starts a new run. A missing, unfinished or unsupported receipt gets recovery
guidance. Cancelling the folder chooser leaves the current result selected.

Keep the whole results folder when moving or backing up a run. A standalone HTML
copy can still be opened directly in a browser, but the starter's saved-run loader
also needs its JSON receipt. The loader checks format and presence, not an
independent attestation of the saved results.

### Verify a complete run

For maintainers, `python3 scripts/qualify_demo.py --output qa-local/demo-qualification`
executes all four examples through the desktop backend, checks all 18 steps and
the intentional stopping check, then reopens the saved result and compares every
file before and after. Use a new output directory each time; existing evidence is
never overwritten. The folder retains `qualification.json`, the execution log and
the complete generated run. A failed check exits unsuccessfully and preserves its
failure details; it does not become a pass because a report exists.

The **Guided demo qualification** GitHub Actions workflow runs the backend checks
on Linux, Windows and macOS. Its separate browser job generates a fresh report and
opens that actual file in Chromium, Firefox and WebKit at 390px and 1280px widths.
It checks keyboard interaction, JSON download contents against the receipt, visible
results and absence of HTTP requests. Evidence artifacts are named by runner and
commit. Locally, after generating the folder above and installing the repository's
Playwright test tools, use `npx playwright test --config=playwright.demo.config.mjs`.
No web server is needed for this report test.

These are automated synthetic workflow checks. They do not establish native Tk
window usability, physical mobile-device behavior, screen-reader acceptance,
novice task success or real-camera accuracy. Issue #174 remains open until its
human and device checks are recorded and the exact revision's CI has passed.

### Explore or use the terminal

**Just exploring?** Open a generated `Autonomous-DVR-Demo.html` report. No installation
is needed to explore saved results. Follow **Watch an example → Understand the result
→ Run your own copy**. Choose a scenario, press Play, and read **What happened**.
Restart and Next example let you explore without editing any files. Technical scores,
individual execution steps and file hashes expand only when you need them.

**Ready to execute the work?** With the project environment ready, use the guided command:

```bash
python3 scripts/autonomous-demo.py --guided --open
```

On Windows, replace `python3` with `py -3`. Press Enter to start or q to cancel.
The runner creates a unique directory under `qa-local` and opens the report in your
default browser. If the browser cannot open, the terminal prints the report path.
The HTML itself replays saved outputs; it cannot start Python or a camera.

**Experienced users:** keep using explicit plan and output options below. Omitting
`--output` selects a fresh directory automatically. Omitting `--guided` runs without
a prompt; the browser opens only with `--open`.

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

## If something needs attention

| What you see | What to do |
| --- | --- |
| Python command not found | Use the repository platform setup guide and its installed Python environment. |
| Setup needed / missing NumPy | Use the evaluation environment described in the tracking guide below. The demo does not install packages. |
| Results already exist | Run without `--output` to select a fresh folder automatically. |
| Run stopped | Expand the executed steps, inspect the failed step, and download results for troubleshooting. Completed artifacts remain available. |
| Stopping check passed | This is expected: the intentionally overlapping dataset was refused before scoring. |
| A high score | It describes this generated example only; it does not establish camera accuracy. |

## Paperwork becomes actions

### Choose the work in the desktop starter

| Choice | What executes | Planned steps |
| --- | --- | --- |
| Quick check | Objects crossing paths | 6 |
| Select all | All four generated examples | 18 |
| Individual checkboxes | Only the selected examples | 2 + 4 per example |

The two shared steps prepare independent development data and confirm that an
intentionally conflicting test is refused. Every selection retains that stopping
check. Run is disabled with no selected example. Selection controls are locked
while work runs, so the order cannot change mid-execution.

The starter keeps the existing scoring thresholds and creates an isolated work
order for the executor. The exact executed choices are saved in `work-plan.json`
and the receipt inside the results folder. Repository defaults and earlier runs
are unchanged. To repeat those choices from the terminal:

```bash
python3 scripts/autonomous-demo.py --plan path/to/saved-run/work-plan.json --open
```

This creates a fresh results folder. The short-lived input work order used by the
desktop starter is cleaned up after execution; the saved copy is the durable
reproduction input. Advanced threshold edits remain available through `--plan`.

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
