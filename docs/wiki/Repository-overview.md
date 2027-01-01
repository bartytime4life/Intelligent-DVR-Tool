<div align="center">

**[Engineering manual](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Home)** — architecture, contracts, measurement, operations and verification.

![Concept artwork of a fictional office and warehouse, reception, loading bay, planned security cameras and local review workstation.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/business-security-2026-12-21/facility-security.png)

# Facility security. A closer look at every observation.

**Plan the premises. Watch authorized sources. Explore movement. Review what matters.**

[Start on Windows or Linux](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing) · [Start on Mac](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup) · [Visual handbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook) · [All guides](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index)

</div>

**New here? [Try the guided work demo](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Autonomous-work-demo#desktop-starter).**
Open `DVR-Demo.py` with your project Python environment, check setup, run the
generated examples, and explore the saved results. No camera is needed.

**Choose your next step** · [First camera-free run](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Getting-started#start-without-a-camera) · [Review a saved result](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recognition-details#review-what-the-detector-observed) · [Plan a facility](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-planning) · [Check the evidence](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status#december-31-checkpoint)

Field acceptance remains **HOLD**. Use a separate test profile and keep the original recording and review together. A successful demo establishes that the example ran. It cannot establish the accuracy of an installed camera.

## See the premises. Understand the moment.

Local video tools for businesses and facility teams: plan rooms and camera positions,
inspect recordings, review observations and preserve the supporting evidence.
Movement analysis and experimental visual speech live alongside that core workflow.

![Four concept panels: an observation bookmarked for review, a synthetic body-motion trail, experimental visual speech, and a carton in a zone presented as a question for human review.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/business-security-2026-12-21/observation-features.png)

*Both banners are AI-generated concept artwork. They illustrate intended uses,
not actual application screens, live detections or verified business deployments.*

| What you want to inspect | Product path | What it actually provides |
| --- | --- | --- |
| **The building and camera plan** | [Facility Studio](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-planning) | Editable buildings, floors, rooms, camera positions and estimated coverage. |
| **An observation worth revisiting** | [Recognition → Events](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Review-and-events) | Source-matched observations, review notes, explicit confirm/dismiss and export. |
| **Body motion and movement timing** | [Motion Lab and linked angles](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Multi-angle-review#motion-lab) | Joint paths, wrist intervals, sparse optical flow and opt-in projected body angles; no intent or emotion inference. |
| **Lip movement / visual speech** | [Kinescope review](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope) · [optional adapter](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/tools/kinescope/README.md) | Mouth measurements and a separately revealed, unverified whole-clip speech candidate. Experimental; not reliable transcription or evidence of spoken words. |
| **Items that seem out of place** | [Objects and image zones](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Zones) | Supported-class detections and configured class-presence rules help a reviewer inspect a region. General misplaced, abandoned or missing-item recognition is not implemented or qualified. |
| **Existing DVR recordings** | [DVR Companion](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup) · [XProtect guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Milestone-XProtect) | Separate verified copies of finished files, optional local analysis and deliberate review. Specific devices still need acceptance. |

### Inside the product

These are **actual, dated interface captures**, not generated mockups. Facility and
Events are from November 1, 2026, source `2566d845`; Monitor is from November 11.
The facility is fictional and the observation is a generated fixture. Controls may
have changed since capture. [Capture provenance and full-size gallery](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas).

| Plan the facility | Connect authorized sources |
| --- | --- |
| ![Actual November 1 Facility Studio showing a fictional warehouse, office, gate, planned cameras and a route.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/guide/facility.jpg) | ![Actual November 11 Monitor interface with task shortcuts and explicit source connection controls.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/guided-experience-2026-11-11/04-monitor-after.jpg) |
| [Rooms, cameras and coverage](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-planning) | [Webcam and DVR setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Camera-sources) |

| Review observations | Record the human decision |
| --- | --- |
| ![Actual November 1 Events interface with filters and one synthetic observation awaiting review.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/guide/events.jpg) | ![Actual November 1 observation review dialog with source context, note field and confirm or dismiss controls.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/guide/review-dialog.jpg) |
| [Event history and source context](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Review-and-events) | [Notes, decisions and exports](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook#4-review-and-export) |

> **You stay in control.** Camera connections, recording and inference require explicit actions. Observations are candidates for human review, not automatic security decisions. Planning is estimated; physical-device accuracy and 100-camera capacity remain unqualified. Field acceptance stays **HOLD**.

[Full visual collection and artwork provenance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Current-visual-guide) · [Movement and timing limits](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Multi-angle-review).

**Dated acceptance checkpoint — December 1, 2026:** [PR #130](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/130)
is merged at [`f5eea9bb`](https://github.com/bartytime4life/Intelligent-DVR-Tool/commit/f5eea9bbb3a4a887dea3fe049b69afdd94e22a31),
with all four hosted workflows passing on that exact merge. The newer source
includes [review, navigation and camera-setup recovery](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/126)
and separately recorded [owner-PC CUDA and latency measurements](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/native-profile-2026-11-18/README.md).
[Readiness and evidence](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/readiness-2026-12-01/README.md) distinguish
tested software, installed versions and the remaining physical-camera acceptance.

**Planning baseline from [PR #122](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/122):** [verified planning mathematics and coordinate integrity](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/coordinate-integrity-math-2026-11-12/README.md)
combines visible-ground geometry, pixel density, zone areas, projective calibration
and image diagnostics. Site corrections preserve shared room walls when keeping
map positions; the calibrated ruler refuses points outside its reference boundary.
The [timing follow-up](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/rule-time-boundaries-2026-11-12/README.md)
repairs fractional dwell/gap comparisons, while
[planning readouts](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/planning-readouts-2026-11-12/README.md)
keep small positive values and incomplete coverage visible.
[Product status](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status) separates this merged, software-tested work
from installed software and physical-camera qualification.

## Choose a launch path

| Your computer / task | Open this guide | Local address |
| --- | --- | --- |
| Apple silicon Mac, macOS 14+ | [Install → Check → Start](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup) | `http://127.0.0.1:4180/` |
| Linux or Windows PC | [Prebuilt kit or source setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing) | `http://127.0.0.1:4298/` |
| Browser-only interface development | [Source preview](#run-the-source-only-ui-preview) | Address printed by Vite |
| An installed system ready for real-device testing | [Field acceptance runbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) | Your chosen stable local origin |

On a PC the native app opens at [DVR Monitor](http://127.0.0.1:4298/#monitor).
For guided training on Linux, run `bash Start-Training-Linux.sh`.
See [local addresses and earlier installations](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing#local-addresses) for the standalone Lab and previously saved browser work.

![Install, check readiness, then start the local app before deliberately connecting a camera.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/start.svg)

## Explore the workflows

These are explanatory illustrations of implemented workflows, not screenshots.
Each guide retains explicit starts, local review and its measurement limits.

| Monitor · choose a source | Train · check an improvement |
| --- | --- |
| ![Three explicit source choices: webcam, configured LAN camera and approved public webcam.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/sources.svg) | ![Calibrate compatible sessions, validate on fresh footage, then explicitly apply a checked threshold improvement.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/training.svg) |
| [Open the source guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Camera-sources) | [Open the training guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guided-training) |

| Facility · plan the space | System · qualify the workload |
| --- | --- |
| ![Build an editable site, interior and camera plan with estimated coverage.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/facility.svg) | ![Budget resources, apply supported limits and qualify sources in stages.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/system.svg) |
| [Open the facility guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-planning) | [Open the resource guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Resource-controls) |

[Full-size current illustrations](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Current-visual-guide) · [Dated actual screenshots](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas)

## Use your existing DVR

On Linux/Windows, use **Start-DVR-Companion-Windows.cmd** or
**Start-DVR-Companion-Linux.sh** after installation. Copy-only mode needs no
detector model. Folder backup and guided source setup require this companion or
an analysis-enabled local service; an ordinary preview-only Start is insufficient.

Keep the OEM software recording and use **Recognition → Use my existing DVR**
to select its finished-recording/export folder and a separate local backup folder.
The tool verifies each copied file, preserves originals, avoids duplicate copies,
and optionally analyzes eligible videos. Local analysis prefers the GPU, with a
visible CPU fallback and an explicit CPU override. [GPU guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-GPU). Guided IP-camera/LAN-DVR channel setup
also saves authorized RTSP sources without JSON editing when the PC companion
or analysis-enabled service exposes camera setup.
See [Milestone XProtect setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Milestone-XProtect) for Open Network Bridge live sources and Smart Client exports.
In Monitor's **Local DVR / IP camera** chooser, **Add camera or DVR source**
opens that guided form; choose **Connect to this computer** if requested. Return
to Monitor, load the saved channel and explicitly connect when ready.
[Setup, supported formats and limits](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup). This companion path
has controlled software checks; particular OEMs and physical devices still need acceptance.

## From one clip to a useful review

![Capture or import a selected clip, analyze it locally, then review and export the matched results.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/recording.svg)

1. **Monitor:** choose a source and explicitly connect. For a webcam clip, deliberately record and stop it.
2. **Recognition:** import/select an approved recording, choose the local model and rules, then **Analyze recording**.
3. **Inspect:** read complete/partial coverage, sampled detections and the exact matched source.
4. **Events:** send observations deliberately, review the evidence, add notes and confirm/dismiss.
5. **Export:** save the report and the recognition-result/recording pair for reopening.

[Complete walkthrough](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook#3-analyze-a-clip) · [Review desk](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Review-and-events) · [Recording coverage](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-coverage).

**Live AI:** press **Start AI** on a Monitor tile to run the same local detector on that camera, with numbered short-lived tracks and rule observations you can send to Events. It never starts on its own and records no video; only analyzed stills explicitly
sent to Events are kept in this browser. [How live AI and tracking work](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-AI-and-tracking).

Detection scores are model outputs. Track numbers follow one box across frames; they are not identities. Reports remain subject to human review.

## Make the tool fit your view

| Your goal | What to do | What the result means |
| --- | --- | --- |
| Measure and tune person detection for this view | [Train → Start session](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guided-training) | Build on confirmed sessions for the same named camera view. Check a proposed threshold on fresh footage and earlier evidence before saving it for Recognition. |
| Review a possible enrolled-person match | [Get consent, enroll, then explicitly check a local job](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Person-enrollment) | A local suggestion for human confirmation, not proof of identity |
| Watch a specific image region | [Draw a zone on the correct still](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Zones) | A class-presence rule in that camera's image coordinates |
| Plan a building and cameras | [Facility: shell → floors → rooms/openings → cameras](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-planning) | Editable geometry, zone estimates, route covered distance and longest blind gap; simulated handoffs |
| Inspect image details or a measured plane | [Diagnostics](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Image-diagnostics) · [Calibration](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Planar-calibration) | Explicit pixel/ground-plane checks with stated limits |
| Preserve work before updating | [Browser exports + private-folder backup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup#preserve-data-when-updating) | Separate copies of data that Git does not retain |

## Keep your work

![Export browser work, back up the private analysis folder, and verify a copy outside the checkout before updating.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/preserve.svg)

Browser reviews, rules, plans, combined training evidence and session choices belong to the exact browser and origin. Models, recordings, tuned rule files and enrolled-person templates live in the private local service folders. Export temporary results before stopping the service; back up both storage areas separately. Keep the same browser and port for everyday work. Training JSON receipts preserve counts and provenance; they cannot restore the browser's scored evidence library.

[Updates and migration](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup#preserve-data-when-updating) · [Saved facilities](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Saved-facilities) · [Troubleshooting](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Troubleshooting).

## What is implemented and what still needs measurement

The current baseline includes explicit webcam/local DVR/approved public previews, bounded local recording analysis, human review and reports, guided threshold tuning, consent-based local face templates and possible-match suggestions, an editable facility planner and resource-planning controls. One configured LAN recorder has a separate explicit Start/Stop workflow.

**Physical-device endurance, independently measured detection/face-match quality, continuous multi-camera recording and 100-camera capacity remain unqualified.** Geometric coverage, sizing and route rehearsal are planning estimates. No subscription, paid inference or API key is required by the implementation; local hardware and storage still consume resources.

[Product status](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status) · [Verification records](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Evidence-and-validation) · [Field acceptance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) · [Data boundaries](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Architecture-and-data).

## Run the source-only UI preview

Use Node.js 22 and npm from the repository root:

```bash
npm ci
npm run dev -- --host 127.0.0.1 --port 4298
```

This starts the browser interface preview. Use the platform launcher for the local camera bridge, recording import, analysis and training APIs. [Mac](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup) · [PC kit](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing).

## Build toward 100 cameras

At least **100 simultaneously active cameras** is the owner's requirement. Connection count, recording continuity, analysis cadence and visible tiles are separate workloads. The fair bounded scheduler and synthetic load model prepare the engineering; they do not measure physical camera throughput.

[Performance preparation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/100-camera-plan) · [Workload scope](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Pilot-scope) · [Hardware](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Hardware-guide) · [GPU planning](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/GPU-planning) · [Roadmap](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Roadmap).

## Documentation map

Begin with the [visual handbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook), then use the [complete guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index). The [screenshot atlas](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas) distinguishes current controlled captures, explanatory graphics and the [historical visual tour](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-tour). The [GitHub Wiki](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki) has its own published history and image assets; checked source mirrors live in [docs/wiki](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Wiki-publication).

The [latest documentation record](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/documentation-status-2026-11-12/README.md)
checks the full guide inventory and separates merged capabilities, completed CI
and the calibration correction then under review, since merged as PR #117.

## Checks and project terms

Use a prepared platform Python environment for native checks. Build first;
the opt-in loopback fixtures run with `DVR_TEST_SOCKETS=1` as described in the
[development guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Development-and-checks#run-the-checks-that-cover-the-change).

```bash
npm run build
npm test
npm run test:sites
python3 -m unittest discover -s tests -p 'test_*.py'
python3 scripts/check-docs.py
python3 scripts/build-wiki.py --check
```

Use the platform's isolated dependencies for native checks; optional test fixtures require ONNX. [Verification](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Evidence-and-validation) keeps historical and current test scopes separate. The [November 12 input-binding record](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/evaluation-binding-2026-11-11/README.md) covers bounded JSON captures and matching evaluation hashes merged in [PR #114](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/114). The [route record](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/route-coverage-math-2026-11-12/README.md) covers covered/overlap distance and longest blind gap merged in [PR #115](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/115). The [November 11 algorithm record](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/science-math-2026-11-11/README.md) retains empirical training cutoffs, lifecycle-aware sampling and sparse association merged in [PR #112](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/112). The [guided-experience record](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/guided-experience-2026-11-11/README.md) keeps the earlier task, recovery and planning checks. Software and CI checks do not establish field acceptance. [Contributing](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Contributing) describes the review workflow.

[Cumulative training results](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/cumulative-training-2026-11-02/README.md)
record compatible-session pooling, browser persistence, duplicate-source
refusal and protection against regressions on saved examples.

This repository does not currently assign a software license. Public availability does not grant a software license. [Third-party notices](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Third-party-notices) cover separately licensed components/models; [SECURITY.md](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Security-boundary) describes the prototype boundary. No pretrained weights, private recordings, templates or credentials are bundled.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/README.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
