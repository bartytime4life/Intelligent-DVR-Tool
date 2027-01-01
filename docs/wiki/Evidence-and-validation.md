# Verification index

## December 31 software checks

These are GitHub Actions **push** results for the indicated merge revisions. The five workflows cover cross-platform checks, browser regression, guided demo, Mac source install and PC installation. A later green run does not change an earlier failure.

| Change | Merge revision | Result and scope |
| --- | --- | --- |
| [#188](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/188) | `8706562` | 5/5 passed. Source-clock decisions and confirmed playback |
| [#189](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/189) | `0342868` | 4/5 passed. PC evaluator packaging passed. [Guided demo failed](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/53021837150) |
| [#190](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/190) | `d9d8aa3` | 5/5 passed. Contradictory cadence rejected at import and scoring |
| [#191](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/191) | `792b91e` | 5/5 passed. Segment timing and restart validation |
| [#192](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/192) | `be7f09a` | 5/5 passed. Offline annotation handoff and human reconciliation |

For the final revision inspect [cross-platform](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/53036818399), [browser](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/53036818387), [demo](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/53036818317), [Mac](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/53036818382) and [PC kit](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/53036818371). The PC workflow passed all four jobs including Windows and Ubuntu installation.

### Repeat on the exact release candidate

1. Record the tested ZIP digest and source SHA. Extract into clean Windows and Ubuntu folders, preserve the previous installation and run [readiness checks](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing). Invoke the installed evaluator from outside the checkout. Keep both installation receipts.
2. Run the eight generated tracking cases. Add a constant-rate source-clock case and one with matching sampled starts but a contradictory decoded end. The first should score and the second must be refused. Sparse samples alone cannot certify the whole source. Keep variable-rate playback available.
3. On the paired constant and variable fixtures check all 22 paused seeks against independently decoded pictures within 1 ms. Expect first dwell frames 30 and 60 with source timing, and 30 and 30 with historical decisions. Check wrong-file refusal, hidden boxes during scrubbing, late callbacks and missing confirmation, four saved stills, four reopened events, JSON, observation CSV and queue CSV. Keep the blank control empty.
4. Record browser, decoder, operating system and test inputs. Separate replay from new inference. Follow the [field runbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) before making deployment claims.

## Earlier evidence

[Privacy edits, December 17](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/privacy-2026-12-17.md) records the original and
redacted checksums for three files. Historical run hashes describe the
original copies.

[Live AI capture recovery and freshness, December 4](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/live-capture-recovery-2026-12-04/README.md)
records missing/stalled capture states, capture-start timestamps, preserved
review/restart behavior and focused generated-camera browser verification.

[JSON input opening and replacement faults, December 4](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/json-opening-2026-12-04/README.md)
records a bounded FIFO-hang reproduction, final-link and missing/directory races,
and reuse of the regular-file opener while retaining JSON capture/hash rules.

[Catalog JSON snapshot consistency, December 3](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/catalog-snapshots-2026-12-03/README.md)
records label/rule/training-name capture races, consistent metadata and byte
fingerprints, and refusal of changed configuration before recorded/live workers.

[Bounded model loading, December 3](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/model-loading-2026-12-03/README.md)
records unbounded CPU/live-CUDA model reads, new input-size and stability guards,
generated reproduction cases and retained fingerprint/non-ASCII path contracts.

[Live AI lifetimes and catalog read bounds, December 3](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/live-ai-lifetimes-2026-12-03/README.md)
records generated counterexamples for status-renewed leases, late frames,
busy/late session results and unbounded or missing catalog reads, with the
request-boundary/watchdog correction and regression commands.

[Offline pilot worksheet consistency checks, December 3](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/pilot-worksheet-checks-2026-12-03/README.md)
records the new bounded CSV checker and generated regression coverage for the
five-camera plan. Consistent worksheet structure always retains physical field
acceptance HOLD; referenced evidence and approvals are not verified.

[Current source readiness, December 1](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/readiness-2026-12-01/README.md)
records the PR #130 merge's four successful workflows, later operator recovery,
owner-PC measurement scopes and the withdrawn dependency advisory, while
preserving earlier receipts and deployment/field-acceptance boundaries.

[Durable parent-return latency and metric scope, November 18](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/durable-return-2026-11-18/README.md)
clarifies that the earlier age metric ends inside the worker, preserves the
original cadence receipts, and records one separately instrumented 120-second
baseline through parent return after terminal commit. Its latency distribution
is conditional on successful returns, with all replaced/pending work retained.

[Rejected controller-pause experiment, November 18](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/controller-cadence-2026-11-18/README.md)
records the next bounded native trial: a longer caller pause reduced controller
calls but lowered throughput and increased replacements. All six cases, matching
predictions, separate profiles and failed acceptance gates are retained; the
benchmark pause and pinned core remain unchanged.

[Owner-PC native CUDA and durable-result profiling, November 18](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/native-profile-2026-11-18/README.md)
records current hardware admission, recomputed CPU/GPU agreement on 100 saved
frames, seven offline replay cases and separate bounded timing attribution.
The five pinned core modules stayed unchanged; the result preserves observed
analysis losses and does not qualify physical 100-camera capacity.

[Targeted Photo to 3D CAD lessons, November 17](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/photo-cad-lessons-2026-11-17/README.md)
records reproduced image-import, frame-inspection, keyboard and map-body recovery
defects, bounded local fixes, and their regression checks. This source branch is
separate from installed-device or field acceptance.

[Fractional rule-time boundaries, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/rule-time-boundaries-2026-11-12/README.md)
records reproduced missed/duplicate observations, a shared bounded numerical
policy, unchanged independent rational oracles, generated CPU analyzer/review/
evaluation checks, current synthetic-fixture regeneration and documentation audit.
Older traces retain their historical fingerprints and require re-analysis for
current evaluation.

[Small planning readouts, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/planning-readouts-2026-11-12/README.md)
records nonzero/endpoint rounding counterexamples, bounded display formatting,
independent rational route/area checks, four expected baseline browser failures,
four passing final browser cases and byte-identical numerical exports. This
display-only proposal does not establish physical accuracy or installed capacity.

[Integrated planning and coordinate integrity, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/coordinate-integrity-math-2026-11-12/README.md)
records the combined ground-visibility, calibration and image-diagnostics source;
reproduced site-origin/shared-wall and outside-reference-ruler defects; independent
exact-coordinate checks; current documentation inventory; and separate local/CI/
publication evidence. Earlier records below retain their original bytes and limits.

[Coherent pinhole ground visibility, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/ground-frustum-math-2026-11-12/README.md)
records radial-sector and wall-shadow counterexamples, complete visible regions,
shared revision-bound consumers, independent mathematical corpora and recovery
checks. It preserves raw ideal-circle boundary disagreements and numerical
limits. This local integration of unmerged proposals is separate from main,
installed services and physical-camera acceptance.

[Zone coverage by area, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/zone-area-math-2026-11-12/README.md)
records sampled-grid counterexamples, distinct-camera area/overlap integration,
hole-preserving blind polygons, independent rational checks and bounded,
revision-bound background calculation. Proposed source remains separate from
merged, installed and field-qualified behavior.

[Ground pixel density through pinhole projection, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/dori-projection-2026-11-12/README.md)
records reproduced slant/depth errors, centreline ground intervals, straight
fan/sensor-clipped contours, an independent generated projection oracle and
readable short ranges in the browser and installer exports.

[Documentation status and full inventory, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/documentation-status-2026-11-12/README.md)
records merged documentation PR #116, completed final-head CI for PRs #114–#116,
the then-pending calibration correction (since merged as PR #117), and current link/Wiki/media checks.
Earlier read-time snapshots and historical receipts remain unchanged.

[Projective calibration mathematics, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/calibration-projective-math-2026-11-12/README.md)
records valid zero-coefficient perspective maps, scale-invariant projection,
collinear and noisy fitted-plane collapse refusals, independent exact-arithmetic
comparisons and the existing operator-gated ruler workflow.

[Image diagnostics mathematics, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/image-diagnostics-math-2026-11-12/README.md)
records the tight Sobel bound, unavailable-versus-zero support, versioned exports,
an independent generated-pixel oracle and desktop/phone browser checks. This is
proposed branch behavior until merged, without physical-camera qualification.

[Current documentation alignment, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/documentation-alignment-2026-11-12/README.md)
follows the earlier 197-path audit, records the merged route/evaluation baseline and
corrects rehearsal duration/position wording without replacing historical receipts.

[Evaluation input binding, November 12 integration](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/evaluation-binding-2026-11-11/README.md)
records four reproduced parsed-bytes/hash races, bounded UTF-8 snapshots,
tracking-stage consistency and generated integration checks. Historical proof
and the current merged-source validation are retained separately.

[Route coverage by arclength, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/route-coverage-math-2026-11-12/README.md)
records three reproduced sampling errors, covered/overlap distance and longest
blind stretch, independent rectangle/analytic checks and generated browser cases.
Zone grids and the simulated handoff rehearsal remain separate.

[Complete documentation follow-up, November 12](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/documentation-complete-2026-11-12/README.md)
records current merged v3 source, corrected update/source/memory instructions,
assistant data boundaries, developer checks, the Markdown inventory and generated
Wiki validation. Its CI snapshot preserves the browser workflow’s pending state.

[Science and mathematical improvements, November 11](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/science-math-2026-11-11/README.md)
records empirical threshold selection, lifecycle-aware detector sampling and exact
sparse association, with generated regressions and primary research references.

[Documentation reconciliation, November 11](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/documentation-refresh-2026-11-11/README.md)
records the merged PR #110 source/CI binding, reviewed guide inventory,
current task/setup instructions, dated screenshot collections and Wiki checks.

[Guided tasks, recovery and planning, November 11](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/guided-experience-2026-11-11/README.md)
records goal shortcuts, simpler System controls, guarded source setup,
cross-source review protection, expired-session recovery, fitted coverage
sampling and retained training choices, with controlled browser evidence.

[Track continuity across frame resizing, November 11](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/tracking-frame-size-2026-11-11/README.md)
records a reproduced ID loss and out-of-frame track box, fixed tracking units,
normalized-input equivalence and generated native CPU worker checks.

[Tracking mathematics and bounded association, November 11](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/tracking-algorithms-2026-11-11/README.md)
records elapsed-time noise integration, stable covariance updates, expiry before
matching, whole-run path sampling, median correction and class-partitioned
optimal assignment. Comparisons use generated boxes, not recognition accuracy.

[Cancellable Recognition handoff, November 11](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/recognition-transfer-2026-11-11/README.md)
records single-flight Send, explicit cancellation, replaced-source protection,
preserved review across navigation and interrupted still-capture cleanup.

[Bounded browser image storage, November 11](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/bounded-image-storage-2026-11-11/README.md)
records a reproduced stalled live handoff, five-second operation budgets, safe
late completion, bounded database opens and explicit retry recovery.

[Live AI reply validation, November 11](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/live-reply-validation-2026-11-11/README.md)
records a reproduced Monitor crash, session-bound frame validation, preserved
preview/review, trusted Stop requests and explicit restart recovery.

[Live review after disconnect, November 11](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/live-review-retention-2026-11-11/README.md)
records temporary stopped-source review, bounded admission, explicit discard
warnings, storage retry and one live still save at a time.

[Monitor setup recovery, November 11](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/live-catalogue-recovery-2026-11-11/README.md)
records catalogue validation, preserved previews, late-reply protection, visible
mobile Disconnect controls and inspected generated-camera captures.

[Merged software baseline, November 9](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/merged-baseline-2026-11-09/README.md)
records PR #93's four successful workflows, exact platform skips, a complete
151-case browser run, generated runtime checks and CI installer smoke tests.

[Workspace navigation, recovery and runtime continuity, November 9](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/workspace-experience-2026-11-09/README.md)
records searchable task paths, keyboard handoffs, protected note drafts and
machine-plan saves, interrupted person sessions and pending webcam cancellation.

[Source handoffs and runtime recovery, November 9](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/runtime-and-handoffs-2026-11-09/README.md)
records focused observation review, saved-person reconciliation, uncertain
analysis-start recovery, composition input and measured loading tradeoffs.

[Review and image preservation, November 9](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/workspace-recovery-followup-2026-11-09/README.md)
records preserved bulk-review notes, exact sample matching, cross-tab thumbnail
protection, plan-specific stills and interrupted zone-drawing checks.

[Facility draft continuity and browser save recovery, November 9](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/facility-recovery-2026-11-09/README.md)
records protected coordinate/map/import drafts, locked collection saves, portable
conflict copies, narrow-window layout and interrupted camera-drag checks.

[Work preservation and interruptible review, November 9](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/work-preservation-2026-11-09/README.md)
records unfinished Train protection, browser save conflicts, preserved-copy recovery,
bounded review transfers, quieter announcements and local-check limits.

[Recognition usability and backup recovery, November 9](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/experience-2026-11-09/README.md)
records task selection, retained drafts, explicit lost-status warnings, corrupt
receipt recovery, cancellation, review Undo and generated-browser checks.

[Repository checks and repairs, November 3](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/repository-checks-2026-11-03/README.md) covers cross-platform backup fixes, private-file and review-image boundaries, live provenance, browser regressions and qualification limits.

[GPU-first default, November 3](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/gpu-default-2026-11-03/README.md) records actual RTX 5080 CUDA execution, recorded-video and OEM-copy analysis, shared GPU-slot policy and explicit CPU fallback.

[OEM companion backup, November 3](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/oem-backup-2026-11-03/README.md) records verified file copying, optional local analysis, guided LAN setup and controlled browser checks; physical OEM/device acceptance remains open.

[Cumulative training, November 2](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/cumulative-training-2026-11-02/README.md)
records compatible-session pooling, replay/regression guards, duplicate-source
refusal, browser persistence and storage limits. Its generated-camera checks
establish workflow behavior, not physical-camera accuracy.

[Guided training verification on November 2](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/training-studio-2026-11-02/README.md) covers fresh recording comparisons, model and rule selection, and the pinned-detector smoke check.

[November 2 offline tracking evaluator validation](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/tracking-2026-11-02/README.md)
records known-answer metrics, deterministic tracker scenarios and local contract
checks. It does not measure physical-camera tracking accuracy.

November 1 visual documentation: [handbook, capture provenance and Wiki coverage checks](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/visual-documentation-2026-11-01/README.md).

[Current visual atlas](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas)

![The product's source-matched review process is illustrated separately from dated test records.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/current/workflow.svg)

*All historical logs, measurements, source hashes and qualification limits below remain unchanged.*

[Mac setup, November 1](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/mac-setup-2026-11-01/README.md): pinned source installation,
verified model preparation, private-data preservation, readiness, duplicate launch
and generated-video analysis/restart checks. Local Mac software evidence;
physical-device, accuracy and capacity qualification remain separate.

[Stair placement, November 1](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/facility-stairs-2026-11-01/README.md): local
map and touch controls, fixed start landing, and directed v6 floor connections.

[Exterior windows, November 1](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/facility-windows-2026-11-01/README.md): unpublished
map placement, touch and pointer resize, elevation editing, and portable v5 plans.

[Shared-wall doorways, November 1](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/facility-doorways-2026-11-01/README.md): local
unpublished click/drag placement, room-edit persistence, Undo and v4 plans;
270 unit checks and 15 controlled indoor browser scenarios, with four doorway
scenarios repeated after the final input guard. Software fixtures only.

**Historical interface/regression check (October 31 Central / November 1 UTC):** [PR #61](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/61) merged with **14/14 reported CI checks**; [Chromium run 41263964836](https://github.com/bartytime4life/Intelligent-DVR-Tool/actions/runs/41263964836) passed **65 general/Facility + 12 analysis + 13 feeds + 2 recorder browser scenarios**, capturing 1440px and 390px controlled UI states. [Visual manifest](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/media/current/manifest.json). These are software fixture tests, **not** field-camera recognition quality or 100-camera capacity.

[Review fixes, October 30](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/review-fixes-2026-10-30/README.md): PR #45/#46 on
`main`, with local Node/Python/browser runs and green Linux/Windows CI, plus the
follow-up PRs #47–#50 and the PC install kit fix in #52; synthetic fixtures only,
not physical-device or capacity acceptance.

[Recording coverage, October 30](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/media-coverage-2026-10-30/README.md):
strict decode/inventory checks, explicit early/corrupt failure and unverified
coverage; generated-media evidence, with physical-camera acceptance separate.

[Saved-recording sharpening comparison, October 30](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/enhancement-2026-10-30/README.md):
paired native pixel/model checks, source preservation, separate evaluation,
failure handling and recovery; physical-camera accuracy remains unqualified.

[One-camera LAN recorder, October 30](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/lan-recorder-2026-10-30/README.md):
controlled-source recording, native analysis and fault/recovery tests;
physical-camera and sustained deployment acceptance remain separate.


[Linux launcher recovery](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/launcher-recovery-2026-10-29/README.md) records opt-in
Start/Check, non-mutating storage inspection and extracted-kit restart testing.

[Recording analysis restart recovery, October 29](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/analysis-recovery-2026-10-29/README.md):
opt-in Linux last-job storage, native interruption and browser reopen checks;
process restart evidence, not recording or power-loss durability.

[Local feed integration, October 29](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/local-feeds-2026-10-29/README.md): webcam and
RTSP preview lifecycle; synthetic transport tests, not physical-device acceptance.


The [October 29 recording recognition check](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/recognition-2026-10-29/README.md)
adds analyzer-to-browser review contracts and two actual bounded CPU recording
runs. Recognition quality, live operation and 100-camera acceptance remain open.

[October 28 facility follow-up](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/facility-2026-10-28/README.md): polygon selection,
v2 courtyard/base geometry, bounded local delivery and novice-study preparation.
Local checks and unresolved field/human acceptance are recorded separately.


Index updated November 12, 2026; dated records retain their original scope. [Product status](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status) · [Home](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Repository-overview)

## Historical audited application baseline

The merged PR #11 revision is
[`82c862c68735720b8840461fc624e8dbe148a53a`](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/82c862c68735720b8840461fc624e8dbe148a53a).
Its October 27 runs passed **116 tests on Linux**, **113 on Windows with 3 skips**,
and **6 separate Chromium facility scenarios**. The
[baseline record](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/facility-2026-10-27/README.md) includes exact run/job URLs,
timestamped excerpts, machine-readable counts and evidence boundaries.

“Historical audited” identifies the revision examined here. Later commits need their
own CI checks; this index does not automatically certify future source or deployments.

## Dated records

| Record | Scope and results | Interpretation |
| --- | --- | --- |
| [Disk-backed overload, October 28](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/durable-overload-2026-10-28/README.md) | Commit-cost attribution, bounded overload probe, 512-page checkpoint confirmation and legacy-reader recovery | Synthetic disk/IPC evidence; FULL retained; native CUDA admission blocked; no physical capacity claim |
| [Durable cost profiling, October 28](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/profiling-2026-10-28/README.md) | Bounded phase timings, atomic bulk acknowledgment, reproducible synthetic probes and failure regressions | Local summaries interrupted by host loss; source-bound CI and owner native replay remain separate gates |
| [Atomic journal batching, October 28](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/batching-2026-10-28/README.md) | Atomic terminal groups, unread index, repeated matched replay and native transaction exit windows | Full SQLite durability retained; consumer cadence is measured separately; no physical-camera, power-loss or exactly-once claim |
| [Local outcome journal, October 28](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/journal-2026-10-28/README.md) | Optional durable dispatch/outcome records, parent-death cleanup, explicit acknowledgment and offline native checks | Process-exit recovery and at-least-once delivery; pending samples, per-camera rules, power-loss/recording durability and physical capacity remain unqualified |
| [Linux process recovery, October 28](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/recovery-2026-10-28/README.md) | Optional spawned-process deadlines/restarts, real fault tests and offline native qualification | Explicit failed-sample accounting; polled deadlines and bounded replay do not qualify physical cameras, durable recording or an OS sandbox |
| [Bounded local workers, October 28](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/workers-2026-10-28/README.md) | Explicit 1–4 execution adapter, native parity and 100-stream replay | Offline experiments with repeated public recordings; capacity, hard native-call cancellation and live-service acceptance remain open |
| [Optional CUDA analyzer, October 28](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/cuda-2026-10-28/README.md) | Explicit backend; 86 Python passes in each CPU/GPU environment, 100-frame analyzer parity, 120-second 30-feed run and 50/100-stream replay | CPU default preserved; replay queue replacements expose unmet cadence, not qualified 100-camera capacity |
| [Owner-PC continuation, October 28](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/host-2026-10-28/README.md) | CPU/GPU parity, 5/10/25/30 public-feed experiments, 300-image person benchmark and rejected crop/confidence trials | Local experiment records; media remains private, unpublished source is not promoted, field/sustained/100-camera acceptance remains open |
| [Native execution/runtime repair, October 28](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/native-2026-10-28/README.md) | 77 Python passes with no skips; pinned pretrained probes and a 20-frame synthetic recording | Actual local CPU execution; synthetic inputs, no representative quality or owner-hardware/capacity result |
| [Merged facility baseline](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/facility-2026-10-27/README.md) | 46 frontend + 4 packaging per platform; Python 66 Linux / 63 Windows + 3 skips; 6 separate Chromium scenarios | Software and mocked-service browser checks at the recorded merge revision |
| [Machine setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/hardware-2026-10-27/README.md) | Earlier CI: 107 Linux / 104 Windows passes + 3 Windows skips | Retains its original implementation revision, local skips and target-machine limits |
| [Documentation refresh](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/2026-10-27/README.md) | Earlier CI: 86 passes; separate local run had 8 native skips | Retains historical source/media/simulation provenance |
| [YOLOX qualification](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Model-qualification-2026-10-26) | Historical pretrained synthetic-input and generated-recording probes | Compatibility only; no representative detection-quality result |

Local and CI environments can differ. Always retain discovered, passed, failed
and skipped counts separately. Do not add browser results into a platform total
without explaining that they come from a distinct job.

## Reproduce and extend

Run the commands in the dated record against its recorded source revision.
For a documentation update, run `python3 scripts/check-docs.py` and
`python3 scripts/build-wiki.py --check`. The wiki generator only writes repository
mirrors; publication uses the separate wiki history.

For new application work, retain build, frontend, packaging, native Python and
browser results with the exact tested SHA and environment. Representative
recognition quality, target-host sustained performance, live-provider/local
deployment and 100-camera operation each need their own acceptance evidence.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/README.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
