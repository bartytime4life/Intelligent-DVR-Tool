# Your guide to Intelligent DVR

## Choose a task

| Start here | Follow this path | How to know when to stop |
| --- | --- | --- |
| First visit | [Run the examples](getting-started.md#start-without-a-camera) → [Explore the report](autonomous-demo.md) | The report opens and the overlapping dataset is blocked |
| Install or upgrade | [Windows and Linux kit](pc-testing.md) or [Mac source](setup-macos.md) → [Troubleshooting](troubleshooting.md) | Check passes in the intended folder. Keep the previous installation until saved work reopens |
| Review a recording | [Recognition](recording-recognition.md#review-what-the-detector-observed) → [Events and reports](review-and-events.md) | Verify the paused picture, save the decision and reopen it before relying on the export |
| Connect approved equipment | [Camera sources](local-camera-feeds.md) → [XProtect](xprotect.md), [OEM copies](oem-backup.md) or [LAN segments](lan-recording.md) | Check the source and recording separately. Stop each active job before disconnecting |
| Plan a building | [Facility](facility-builder.md) → [Measurements](map-measurements-and-shapes.md) → [Calibration](facility-calibration.md) | Save and reopen the plan. Mark blind spots and retain site validation as a separate task |
| Evaluate AI | [Training](training.md) → [Independent reviews](evaluation-run.md#collect-two-independent-tracking-reviews) → [Checked scoring](evaluation-run.md#score-a-checked-split) | Record split, coverage, thresholds and errors before changing a model or tracker |
| Maintain the system | [Architecture](engineering/architecture.md) → [Contracts](engineering/contracts.md) → [Recovery](engineering/operations.md) → [Development](development.md) | Reproduce the issue and record the tested revision, environment and outcome |
| Decide readiness | [December checkpoint](product-status.md#december-31-checkpoint) → [Verification index](verification/README.md) → [Field runbook](field-acceptance.md) | Leave unsupported claims on HOLD and identify the next measurement |

Use this index for navigation. Follow the linked procedure for operating instructions and its dated evidence for the exact conditions tested.

**[Engineering manual](engineering-manual.md)** — architecture, contracts, measurement, operations and verification.

[Use an existing OEM DVR: local backup and guided LAN setup](oem-backup.md).

[Home](../README.md) · [Visual handbook](how-to.md) · [First session](getting-started.md) · [Troubleshooting](troubleshooting.md) · [Product status](product-status.md)

The [November 12 documentation check](verification/documentation-status-2026-11-12/README.md)
records the merged source, completed CI workflows and calibration work then
under review, since merged as PR #117. Use [product status](product-status.md) to distinguish them.

![Conceptual overview of the camera, local recording, human-review computer and facility plan.](media/engineering-visuals-2026-12-21/overview.png)

*Concept illustration. Use the [current screenshot atlas](visual-atlas.md) for actual interface captures and their provenance.*

The [integrated planning work](verification/coordinate-integrity-math-2026-11-12/README.md),
merged as [PR #122](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/122), brings together ground visibility, coverage, calibration, image
diagnostics and site-coordinate recovery. Follow the task guides below;
[product status](product-status.md) records its verification limits.
The [timing follow-up](verification/rule-time-boundaries-2026-11-12/README.md)
and [planning readout record](verification/planning-readouts-2026-11-12/README.md)
cover the latest boundary fixes and their documentation checks.

## Pick the outcome

In the app, Monitor's **What’s next?** guide opens **Watch cameras**, **Analyze
saved video**, **Keep DVR copies** and **Plan coverage**. **Find a task**
(**Ctrl+K** / **Cmd+K**) opens the complete task list. Choosing a route starts
no camera, recording, backup or analysis. [Task map and keyboard controls](how-to.md#find-the-next-task).

| I want to… | Start here | Continue with |
| --- | --- | --- |
| Understand the whole tool | [Visual operator handbook](how-to.md) | [First session](getting-started.md), [screenshots](visual-atlas.md) |
| Install or update a Mac | [Mac Install / Check / Start](setup-macos.md) | [Local analysis setup](local-analysis-service.md), [troubleshooting](troubleshooting.md) |
| Install or test a PC | [PC kit](pc-testing.md) | [Linux](setup-linux.md), [Windows](setup-windows.md), [field runbook](field-acceptance.md) |
| Use Milestone XProtect | [Bridge setup and Smart Client exports](xprotect.md) | [Field checks](xprotect.md#field-checks) |
| Keep copies from an existing DVR | [OEM backup setup](oem-backup.md) | [First session](getting-started.md#try-the-workflows), [acceptance procedure](oem-field-acceptance.md) |
| Verify one completed OEM recording | [OEM acceptance procedure](oem-field-acceptance.md) | [Backup setup](oem-backup.md), [GPU execution](live-gpu.md) |
| Connect one source | [Webcam and local DVR](local-camera-feeds.md) | [Approved public webcams](public-webcams.md) |
| See people and objects live | [Live AI and tracking](live-detection.md) | [Optional GPU setup](live-gpu.md), [Review and Events](review-and-events.md), [zones](zones.md) |
| Measure tracking accuracy | [Offline tracking evaluation](tracking-evaluation.md) | [Detection evaluation](offline-evaluation.md), [field acceptance](field-acceptance.md) |
| Analyze a recording | [Clip-to-report workflow](recording-workflow.md) | [Service configuration](local-analysis-service.md), [Recognition](recording-recognition.md), [coverage](recording-coverage.md) |
| Check which video files work | [Recording formats](recording-formats.md) | [Recording coverage](recording-coverage.md), [OEM backup](oem-backup.md) |
| Measure lip reading before trusting it | [Lip-reading test](lip-reading-test.md) | [Kinescope movement](kinescope.md) |
| Check whether the camera moved, went dark, froze or was covered | [Picture health](picture-health.md) | [Areas and patterns](patterns.md), [Context timeline](context-timeline.md) |
| Read the date and time printed on the picture, and line up cameras by it | [Printed clock](printed-clock.md) | [Several cameras](several-cameras.md) |
| Hear what was said, and find alarms, barking and loud moments | [Speech and sound](sound.md) | [Find and ask](find-and-ask.md), [Context timeline](context-timeline.md) |
| Check the timeline against your own recording, and count how often it is right | [A first check on your own recordings](first-trial.md) | [Context timeline](context-timeline.md), [Whole recordings](whole-recordings.md) |
| Search a timeline, ask it simple questions, or save it to open later | [Find and ask](find-and-ask.md) | [Context timeline](context-timeline.md), [Areas and patterns](patterns.md) |
| Read a recording as chapters and key moments, and print a report | [Chapters and key moments](chapters.md) | [Context timeline](context-timeline.md), [Whole recordings](whole-recordings.md) |
| Get objects, movement, patterns and picture health for a recording with one button | [Full analysis](full-analysis.md) | [Whole recordings](whole-recordings.md), [Movement of each person](person-movement.md), [Picture health](picture-health.md) |
| Read two to four cameras on one shared clock | [Several cameras, one period](several-cameras.md) | [Context timeline](context-timeline.md), [Find and ask](find-and-ask.md), [Chapters](chapters.md) |
| Analyze a video longer than a few minutes | [Whole recordings](whole-recordings.md) | [Context timeline](context-timeline.md), [Recording formats](recording-formats.md) |
| See everything found in one video | [Context timeline](context-timeline.md) | [Recognition](recording-recognition.md), [movement](kinescope.md) |
| See entries, returns, direction and time in an area | [Areas and patterns](patterns.md) | [Context timeline](context-timeline.md), [Zones](zones.md) |
| See what live AI saw and when it was not checking | [Live timeline](live-timeline.md) | [Live AI](live-detection.md), [Context timeline](context-timeline.md) |
| Measure several people's movement | [Movement of each person](person-movement.md) | [Context timeline](context-timeline.md) |
| Make and export review decisions | [Review desk and Events](review-and-events.md) | [Recognition reports](recording-workflow.md), [optional sharpening comparison](enhancement-comparison.md) |
| Record one LAN camera | [LAN recording](lan-recording.md) | [Field runbook](field-acceptance.md), [coverage](recording-coverage.md) |
| Tune detection | [Guided training](training.md) | [Source/model setup](local-analysis-service.md) |
| Enroll a consenting person | [Person enrollment and deletion](person-enrollment.md) | [Storage boundaries](architecture.md), [security](../SECURITY.md) |
| Define image rules | [Zones on a still](zones.md) | [Recognition details](recording-recognition.md) |
| Plan buildings and cameras | [Facility builder](facility-builder.md) | [Maps/shapes](map-measurements-and-shapes.md), [saved facilities](saved-facilities.md) |
| Inspect image science | [Diagnostics](facility-image-diagnostics.md) | [Ground-plane calibration](facility-calibration.md) |
| Plan hardware and limits | [Basic and advanced System controls](how-to.md#10-plan-resources) | [Control scopes](resource-controls.md), [hardware](hardware-guide.md), [GPUs](gpu-planning.md), [100-camera preparation](performance-100-cameras.md) |
| Validate an operating claim | [Product status](product-status.md) | [Field acceptance](field-acceptance.md), [evaluation](offline-evaluation.md), [evidence checklist](offline-qualification.md) |

## Set up a facility

![Site and shell, interior rooms/openings, then planned cameras and an exported backup.](media/engineering-visuals-2026-12-21/facility.svg)

[Facility builder](facility-builder.md) covers shapes, placement, floors, room sketching, shared-wall edits, doorways, windows, stairs, camera aim and Undo. [Dependable setup](facility-setup-reliability.md) covers submitted search, reviewed footprints and offline recovery. [Native local map delivery](facility-local-delivery.md) covers operator-hosted map services; [saved facilities](saved-facilities.md) covers named plans and portable backups.

The [novice-study kit](facility-novice-study.md) and [easy-setup research](easy-facility-setup.md) describe study/proposal boundaries; they do not report invented participants, site measurements or user-success rates.

## Engineering and acceptance library

| Area | Guides |
| --- | --- |
| Data and implementation | [Development and checks](development.md), [contributing](../CONTRIBUTING.md), [architecture](architecture.md), [science and algorithms](science-and-algorithms.md), [edge CLI](../edge/README.md), [third-party notices](third-party-notices.md), [security](../SECURITY.md) |
| [Agent harness playbook](agent-harness-playbook.md) | Task packets and paired verification for DVR workflows. |
| Evaluation | [Offline evaluation](offline-evaluation.md), [qualification checklist](offline-qualification.md), [dated model qualification](model-qualification-20261026.md), [coverage](recording-coverage.md) |
| Capacity and rollout | [Pilot scope](pilot-scope.md), [100-camera preparation](performance-100-cameras.md), [roadmap](roadmap.md), [field acceptance](field-acceptance.md) |
| Evidence | [Verification index](verification/README.md), [product status](product-status.md), [November 11 image provenance](media/guided-experience-2026-11-11/README.md), [November 1 image provenance](media/guide/README.md), [earlier image provenance](media/current/README.md) |

## Historical decisions and reviews

These keep their original dates, claims and evidence: [October 29 experience review](experience-review-2026-10-29.md), [facility upgrades](facility-workspace-upgrades.md), [October 30 full review](review-2026-10-30.md), [operational assessment](project-assessment-2026-10-30.md), [October 31 UX audit](workspace-ux-audit-2026-10-31.md), and the [historical visual tour](visual-tour.md). Use current task guides for operating instructions.

## Read images and claims correctly

- **Application screenshot:** actual UI from a named source revision and controlled fixture session. It is not a real-camera accuracy or endurance test.
- **Workflow diagram:** an authored explanation of steps or storage boundaries.
- **Concept illustration:** visual orientation, with no implied deployed system or captured interface.
- **Planning estimate:** geometry or arithmetic that still needs physical measurements.
- **Field evidence:** a separately recorded source, environment, workload and result; green CI is not a substitute.

The [GitHub Wiki](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki) has
its own published history. Its source pages are generated from these canonical
guides; updating them does not itself publish the Wiki. [Wiki publication
instructions](wiki/README.md) explain the separate Git history and bundled image assets.
