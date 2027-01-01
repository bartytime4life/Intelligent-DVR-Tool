# Your first five minutes

[Home](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Repository-overview) · [Visual handbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook) · [Screenshot atlas](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas) · [Install for PC testing](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing) · [Field acceptance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) · [Product status](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Product-status)

## Start without a camera

Use the full source checkout and its project Python environment with Python 3.11 or newer and NumPy. The desktop launcher also needs Tkinter. If you have only the extracted PC kit, start with [Install, Check and Start](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing). The source demo and the PC kit have different entry points.

1. Open a terminal at the folder containing `DVR-Demo.py`. Use the same interpreter for setup and execution. With that environment active, run the commands below. On Windows use the environment's Python executable.
2. Wait for **Ready** before running the second command. If setup names a missing dependency, fix that environment first. Use a new output path for every run.
3. Open **Autonomous-DVR-Demo.html** inside the results folder. Select the crossing example, press **Play** and compare it with the temporary occlusion. The examples use generated paths. The intentionally overlapping split should be blocked.
4. Keep **execution.json** with the report. Close the tab to finish. To repeat, choose another folder. Preserve a stopped run and its diagnostics even if a partial report opens.

```bash
python3 DVR-Demo.py --check
python3 scripts/autonomous-demo.py --plan docs/demo-work-plan.json --output qa-local/first-review
```

Prefer buttons? Use [Quick check and Run demo](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Autonomous-work-demo#desktop-starter). To review your own approved recording later, use [Recognition](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recognition-details#review-what-the-detector-observed). A demo report is a separate file format.

## Start with an approved source

![Schematic of five user-controlled steps from approved source to an exported human review.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/recording.svg)

**Start with one task.** Monitor's **What’s next?** guide offers **Watch cameras**,
**Analyze saved video**, **Keep DVR copies** and **Plan coverage**. The first
focuses **Connect source**; the others open their existing task controls. No
video connects until you explicitly choose a source and complete its permission/setup step.

![November 11 Monitor goal guide and source chooser, with no connected camera or synthetic footage.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/guided-experience-2026-11-11/04-monitor-after.jpg)

*Dated interface/reference capture; not recaptured for the December 21 visual refresh. See the [image refresh record](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Current-visual-guide) for provenance and current workflow illustrations.*

*Controlled November 11 application capture. No camera was connected.
[Capture provenance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guided-experience-visual-provenance). The older
[November 1 collection](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-provenance) remains dated separately.*

Use **Find a task** (**Ctrl+K** on Windows/Linux, **Cmd+K** on macOS) for the
full task list. Search, use Up/Down and Enter, or Escape to close.
[Complete task map](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook#find-the-next-task).

## Install, check and start

Use the [PC test kit](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing) for a prebuilt Linux/Windows installation,
or use the same launch scripts from a source checkout. Install finishes without
starting a service. Check validates the software setup. Start opens the local
application at http://127.0.0.1:4298 with all cameras disconnected.

For an Apple silicon Mac source checkout, follow the [Mac Install / Check / Start](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup). That launcher uses http://127.0.0.1:4180 by default; its prerequisites and worker limits differ from the Linux/Windows kit.

Running `npm run dev` alone only serves the browser preview. It does **not** start the local DVR preview, recorder or analysis service; use the matching Mac or PC launcher for those features.

A fresh Monitor has no stock photos or fake events. Existing historical review
records remain available without invented imagery.

## Try the workflows

| Workspace | First action | Expected result |
| --- | --- | --- |
| Monitor | Use the **Computer webcam** first-run card (or **Connect source**), then **Connect webcam** and allow browser permission | Live preview without automatic inference, visible status and explicit disconnect |
| Webcam clip | Record webcam clip → Stop recording → Open clip in Recognition | Opt-in bounded clip ready for a separately authorized local import and analysis job |
| Local DVR | Use the PC DVR Companion or an analysis-enabled service with camera setup enabled. Select **Add camera or DVR source** in Monitor's **Local DVR / IP camera** chooser; connect to this computer, save the channel, then return to Monitor to load/select and explicitly connect | Bounded RTSP/TCP preview; saving a source starts no preview or recording. [Supported setup and configuration alternatives](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Camera-sources) |
| Existing OEM DVR | On Linux/Windows, open **Start-DVR-Companion-Windows.cmd** / **Start-DVR-Companion-Linux.sh**, then **Keep DVR copies → Connect to this computer**. Select separate folders, save, then **Start backup** | Verified finished-recording copies; copy-only mode needs no detector model. [Backup workflow and Mac path](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup) |
| Recognition | **Analyze saved video** → **Connect local analysis**; select/import an approved recording, choose model/rules, then **Analyze recording** | Progress, cancellation and source-matched results using the existing analyzer |
| Train · detection tuning | Name the camera view, record calibration and confirm its prompts. Repeat sessions with that view name, then check a proposed threshold on fresh footage. [Guided session](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guided-training) | Matching confirmed sessions contribute together. A saved improvement must pass the fresh check and avoid regressions on earlier evidence. |
| Train: person enrollment | Enable [enrollment](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Person-enrollment), obtain consent and capture the guided baseline | A deletable face template stays in the local service; Recognition can explicitly request possible matches for local jobs |
| Events | Send a verified observation for review; add a note, confirm/dismiss and export | Decisions remain through workspace switches; no new simulated events |
| Zones | Use a still from a Monitor preview, a Recognition frame or an image file, draw the zone and **Export analyzer rules** | A rule file the local analyzer accepts, in full-frame coordinates of that camera's image; no live inference implied |
| Facility | Choose a task from **Current task** or the left guided steps; add a shape or import reviewed footprints, edit cameras and Undo | Estimated coverage and explicitly simulated route rehearsal |
| System | Start with recording/storage and camera-wall settings; expand **Advanced planning details** for processing/GPU/memory/power, then apply or export deliberately | Selected live feed stays visible within the applied 1/2/4-tile limit; other figures remain planning assumptions |

See [camera setup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Camera-sources), [recording analysis](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-analysis-service),
[Linux](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Linux-setup) and [Windows](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Windows-setup). Previews do not record.
The ordinary preview-only Start does not expose the companion's folder/source
setup service, even though the browser can show its task controls.
[Live AI](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-AI-and-tracking) with short-lived tracks runs only after **Start AI**
on a tile. Actual device compatibility, detection and tracking quality require
separate testing.

![Schematic of data boundaries: temporary browser preview, local analysis service, human review and explicit export.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/preserve.svg)

## Preserve your work

Use **Export reviews**, **Back up browser rules**, **Export plan** and **Export all facilities**. See the [update checklist](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup#preserve-data-when-updating). Browser localStorage
belongs to the exact origin and browser profile; it is not a backup or shared
audit system. Keep your chosen origin stable across updates (PC kit default http://127.0.0.1:4298; Mac source launcher http://127.0.0.1:4180). Export before
changing the browser profile, port or installation. Keep credentials and footage
out of exported planning/review metadata.

Training rules and person templates live beside the local service catalog, while session clips remain in the recordings folder. Deleting a person template does not delete those clips. See [training storage](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guided-training#what-is-saved-where) and [enrollment deletion](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Person-enrollment#storage-and-deletion).

Combined training evidence stays in this browser, with room for 50 confirmed
sessions. Keep the same browser profile and origin across updates. Older
summary-only sessions stay in Past sessions; they cannot be pooled into the new
scored library. Downloaded count receipts do not restore that library.

Facility import validates before replacement, and Undo restores the previous
edit. The [facility guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-planning) documents bounds and source fields.

Cancel a leave warning to keep an unfinished editor open. System's collapsed
advanced section retains edited values and shows **Unapplied advanced changes**;
errors and warnings remain visible. A loaded Recognition review survives ordinary
workspace switches, but opening a result is cancelled when Recognition or the
page is hidden. Return and explicitly retry the result or file opening. Background
analysis, backup and LAN recording have their own **Cancel**/**Stop** controls.

## Maps and location

Facility opens with a local grid. Address search, one-shot GPS, online street
tiles and building retrieval are explicit separate actions. Choose a provider,
submit an address or coordinates, review the bounded area and loaded footprints,
then apply selected drafts. Public services receive the submitted query/bounds;
offline OSM files and numeric coordinates avoid those requests.

Add to existing plan preserves cameras/rooms. Replace with a clean site explicitly
clears them; Undo restores the prior plan. Unknown heights/interiors remain
assumptions. See [map drafting](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Maps-and-shapes) and
[recovery limits](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Facility-setup-reliability).

## Troubleshooting

Run the matching [Mac](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Mac-setup) or [PC readiness check](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/PC-testing) first. See [symptom-by-symptom troubleshooting](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Troubleshooting). Use the [field-acceptance runbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) when recording physical webcam, DVR and recovery results. It reports missing dependencies,
config problems, native codec failures and occupied ports without probing devices.
Browser camera permissions, DVR credentials/channel paths and physical network
access still need testing on the actual PC. Facility requires working WebGL.
Export work before reset or reinstall. Historical [visual-tour screenshots](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-tour)
show earlier generated scenes and are not the current startup experience.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/getting-started.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
