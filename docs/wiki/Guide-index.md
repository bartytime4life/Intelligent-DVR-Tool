# Your guide to Intelligent DVR

## Choose a task

| Start here | Follow this path | How to know when to stop |
| --- | --- | --- |
| First visit | [Run the examples](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Getting-started#start-without-a-camera) → [Explore the report](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Autonomous-work-demo) | The report opens and the overlapping dataset is blocked |
| Install or upgrade | [Windows and Linux kit](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing) or [Mac source](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup) → [Troubleshooting](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Troubleshooting) | Check passes in the intended folder. Keep the previous installation until saved work reopens |
| Review a recording | [Recognition](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recognition-details#review-what-the-detector-observed) → [Events and reports](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Review-and-events) | Verify the paused picture, save the decision and reopen it before relying on the export |
| Connect approved equipment | [Camera sources](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Camera-sources) → [XProtect](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Milestone-XProtect), [OEM copies](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup) or [LAN segments](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/LAN-recording) | Check the source and recording separately. Stop each active job before disconnecting |
| Plan a building | [Facility](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-planning) → [Measurements](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Maps-and-shapes) → [Calibration](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Planar-calibration) | Save and reopen the plan. Mark blind spots and retain site validation as a separate task |
| Evaluate AI | [Training](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guided-training) → [Independent reviews](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Checked-evaluation-run#collect-two-independent-tracking-reviews) → [Checked scoring](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Checked-evaluation-run#score-a-checked-split) | Record split, coverage, thresholds and errors before changing a model or tracker |
| Maintain the system | [Architecture](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-architecture) → [Contracts](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-contracts) → [Recovery](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-operations) → [Development](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Development-and-checks) | Reproduce the issue and record the tested revision, environment and outcome |
| Decide readiness | [December checkpoint](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status#december-31-checkpoint) → [Verification index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Evidence-and-validation) → [Field runbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) | Leave unsupported claims on HOLD and identify the next measurement |

Use this index for navigation. Follow the linked procedure for operating instructions and its dated evidence for the exact conditions tested.

**[Engineering manual](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Home)** — architecture, contracts, measurement, operations and verification.

[Use an existing OEM DVR: local backup and guided LAN setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup).

[Home](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Repository-overview) · [Visual handbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook) · [First session](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Getting-started) · [Troubleshooting](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Troubleshooting) · [Product status](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status)

The [November 12 documentation check](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/documentation-status-2026-11-12/README.md)
records the merged source, completed CI workflows and calibration work then
under review, since merged as PR #117. Use [product status](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status) to distinguish them.

![Conceptual overview of the camera, local recording, human-review computer and facility plan.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/overview.png)

*Concept illustration. Use the [current screenshot atlas](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas) for actual interface captures and their provenance.*

The [integrated planning work](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/coordinate-integrity-math-2026-11-12/README.md),
merged as [PR #122](https://github.com/bartytime4life/Intelligent-DVR-Tool/pull/122), brings together ground visibility, coverage, calibration, image
diagnostics and site-coordinate recovery. Follow the task guides below;
[product status](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status) records its verification limits.
The [timing follow-up](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/rule-time-boundaries-2026-11-12/README.md)
and [planning readout record](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/planning-readouts-2026-11-12/README.md)
cover the latest boundary fixes and their documentation checks.

## Pick the outcome

In the app, Monitor's **What’s next?** guide opens **Watch cameras**, **Analyze
saved video**, **Keep DVR copies** and **Plan coverage**. **Find a task**
(**Ctrl+K** / **Cmd+K**) opens the complete task list. Choosing a route starts
no camera, recording, backup or analysis. [Task map and keyboard controls](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook#find-the-next-task).

| I want to… | Start here | Continue with |
| --- | --- | --- |
| Understand the whole tool | [Visual operator handbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook) | [First session](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Getting-started), [screenshots](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas) |
| Install or update a Mac | [Mac Install / Check / Start](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup) | [Local analysis setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-analysis-service), [troubleshooting](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Troubleshooting) |
| Install or test a PC | [PC kit](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing) | [Linux](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Linux-setup), [Windows](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Windows-setup), [field runbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) |
| Use Milestone XProtect | [Bridge setup and Smart Client exports](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Milestone-XProtect) | [Field checks](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Milestone-XProtect#field-checks) |
| Keep copies from an existing DVR | [OEM backup setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup) | [First session](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Getting-started#try-the-workflows), [acceptance procedure](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-field-acceptance) |
| Verify one completed OEM recording | [OEM acceptance procedure](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-field-acceptance) | [Backup setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup), [GPU execution](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-GPU) |
| Connect one source | [Webcam and local DVR](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Camera-sources) | [Approved public webcams](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Public-webcams) |
| See people and objects live | [Live AI and tracking](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-AI-and-tracking) | [Optional GPU setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-GPU), [Review and Events](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Review-and-events), [zones](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Zones) |
| Measure tracking accuracy | [Offline tracking evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Tracking-evaluation) | [Detection evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-evaluation), [field acceptance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) |
| Analyze a recording | [Clip-to-report workflow](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-workflow) | [Service configuration](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-analysis-service), [Recognition](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recognition-details), [coverage](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-coverage) |
| Check which video files work | [Recording formats](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-formats) | [Recording coverage](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-coverage), [OEM backup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup) |
| Measure lip reading before trusting it | [Lip-reading test](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Lip-reading-test) | [Kinescope movement](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope) |
| Check whether the camera moved, went dark, froze or was covered | [Picture health](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Picture-health) | [Areas and patterns](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Areas-and-patterns), [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) |
| Read the date and time printed on the picture, and line up cameras by it | [Printed clock](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Printed-clock) | [Several cameras](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Several-cameras) |
| Hear what was said, and find alarms, barking and loud moments | [Speech and sound](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Speech-and-sound) | [Find and ask](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask), [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) |
| Check the timeline against your own recording, and count how often it is right | [A first check on your own recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/First-trial-on-your-recordings) | [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline), [Whole recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings) |
| Search a timeline, ask it simple questions, or save it to open later | [Find and ask](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask) | [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline), [Areas and patterns](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Areas-and-patterns) |
| Read a recording as chapters and key moments, and print a report | [Chapters and key moments](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Chapters-and-key-moments) | [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline), [Whole recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings) |
| Get objects, movement, patterns and picture health for a recording with one button | [Full analysis](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Full-analysis) | [Whole recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings), [Movement of each person](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Person-movement), [Picture health](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Picture-health) |
| Read two to four cameras on one shared clock | [Several cameras, one period](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Several-cameras) | [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline), [Find and ask](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask), [Chapters](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Chapters-and-key-moments) |
| Analyze a video longer than a few minutes | [Whole recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings) | [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline), [Recording formats](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-formats) |
| See everything found in one video | [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) | [Recognition](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recognition-details), [movement](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope) |
| See entries, returns, direction and time in an area | [Areas and patterns](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Areas-and-patterns) | [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline), [Zones](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Zones) |
| See what live AI saw and when it was not checking | [Live timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-timeline) | [Live AI](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-AI-and-tracking), [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) |
| Measure several people's movement | [Movement of each person](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Person-movement) | [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) |
| Make and export review decisions | [Review desk and Events](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Review-and-events) | [Recognition reports](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-workflow), [optional sharpening comparison](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Enhancement-comparison) |
| Record one LAN camera | [LAN recording](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/LAN-recording) | [Field runbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance), [coverage](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-coverage) |
| Tune detection | [Guided training](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guided-training) | [Source/model setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-analysis-service) |
| Enroll a consenting person | [Person enrollment and deletion](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Person-enrollment) | [Storage boundaries](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Architecture-and-data), [security](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Security-boundary) |
| Define image rules | [Zones on a still](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Zones) | [Recognition details](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recognition-details) |
| Plan buildings and cameras | [Facility builder](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-planning) | [Maps/shapes](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Maps-and-shapes), [saved facilities](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Saved-facilities) |
| Inspect image science | [Diagnostics](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Image-diagnostics) | [Ground-plane calibration](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Planar-calibration) |
| Plan hardware and limits | [Basic and advanced System controls](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook#10-plan-resources) | [Control scopes](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Resource-controls), [hardware](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Hardware-guide), [GPUs](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/GPU-planning), [100-camera preparation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/100-camera-plan) |
| Validate an operating claim | [Product status](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status) | [Field acceptance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance), [evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-evaluation), [evidence checklist](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-qualification) |

## Set up a facility

![Site and shell, interior rooms/openings, then planned cameras and an exported backup.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/facility.svg)

[Facility builder](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-planning) covers shapes, placement, floors, room sketching, shared-wall edits, doorways, windows, stairs, camera aim and Undo. [Dependable setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-setup-reliability) covers submitted search, reviewed footprints and offline recovery. [Native local map delivery](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-map-services) covers operator-hosted map services; [saved facilities](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Saved-facilities) covers named plans and portable backups.

The [novice-study kit](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-study-kit) and [easy-setup research](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-setup-research) describe study/proposal boundaries; they do not report invented participants, site measurements or user-success rates.

## Engineering and acceptance library

| Area | Guides |
| --- | --- |
| Data and implementation | [Development and checks](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Development-and-checks), [contributing](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Contributing), [architecture](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Architecture-and-data), [science and algorithms](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Science-and-algorithms), [edge CLI](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Edge-CLI), [third-party notices](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Third-party-notices), [security](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Security-boundary) |
| [Agent harness playbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Agent-harness-playbook) | Task packets and paired verification for DVR workflows. |
| Evaluation | [Offline evaluation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-evaluation), [qualification checklist](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Offline-qualification), [dated model qualification](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Model-qualification-2026-10-26), [coverage](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-coverage) |
| Capacity and rollout | [Pilot scope](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Pilot-scope), [100-camera preparation](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/100-camera-plan), [roadmap](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Roadmap), [field acceptance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) |
| Evidence | [Verification index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Evidence-and-validation), [product status](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status), [November 11 image provenance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guided-experience-visual-provenance), [November 1 image provenance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-provenance), [earlier image provenance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PR61-visual-provenance) |

## Historical decisions and reviews

These keep their original dates, claims and evidence: [October 29 experience review](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Experience-review-2026-10-29), [facility upgrades](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-upgrades-2026-10-29), [October 30 full review](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Review-2026-10-30), [operational assessment](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Assessment-2026-10-30), [October 31 UX audit](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Workspace-audit-2026-10-31), and the [historical visual tour](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-tour). Use current task guides for operating instructions.

## Read images and claims correctly

- **Application screenshot:** actual UI from a named source revision and controlled fixture session. It is not a real-camera accuracy or endurance test.
- **Workflow diagram:** an authored explanation of steps or storage boundaries.
- **Concept illustration:** visual orientation, with no implied deployed system or captured interface.
- **Planning estimate:** geometry or arithmetic that still needs physical measurements.
- **Field evidence:** a separately recorded source, environment, workload and result; green CI is not a substitute.

The [GitHub Wiki](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki) has
its own published history. Its source pages are generated from these canonical
guides; updating them does not itself publish the Wiki. [Wiki publication
instructions](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Wiki-publication) explain the separate Git history and bundled image assets.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/README.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
