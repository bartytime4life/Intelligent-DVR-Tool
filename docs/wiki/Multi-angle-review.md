# Review the same moment across recordings

![Motion review workflow; explanatory diagram, not an application screenshot.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/motion.svg)

1. Open recognition results and match the original recording. This becomes reference A.
2. In **Multi-angle review**, confirm permission and add a different local video. Add up to three angles, each at most 512 MiB. The browser must be able to play and seek each file.
3. Pause A on an unmistakable event such as a door reaching its stop. Cue the same event in B and choose **Link B here**. Repeat for C and D. If you cannot establish a match, leave that view independent.
4. Play A, scrub the shared timeline or jump to an observation. **Mark moment** saves up to 24 temporary shortcuts. To check drift, compare a second event near the end and re-align if needed.

An offset is the secondary media time minus A's media time. For example, matching A at 5 seconds to B at 4 seconds gives −1 second. An eight-second B then spans A from 1 second up to, but excluding, 9 seconds. Bars show nominal spans. Within them, the browser can report unseekable gaps. The player hides unavailable frames. Missing content encoded as still frames may remain undetectable.

Playback follows A with periodic corrections. Manual alignment cannot establish device time, frame accuracy, common identity or clock drift. DVR observations, overlays and report exports remain scoped to A. The additional files are hashed locally for duplicate checks. Their provenance is unverified. No secondary footage is sent to a service or saved by this feature. Removing permission, replacing the source or leaving the review clears angles and marks.

## Ask across angles

Use **Ask across angles** to check footage availability without metadata. Try “Which cameras cover 8s?” and select a time button to pause the wall at that moment. Times in questions use seconds on A.

### Measure a short clip on this computer

Open the local DVR on localhost or 127.0.0.1. Use a continuous clip of a single person with permission. Under Kinescope Intelligence, confirm permission and choose **Measure movement · A**. For B through D, link the angle first and choose **Measure movement** on that tile. No companion export is needed. Only one measurement runs at a time. Cancel discards unfinished work. Use **Clear metadata** or **Clear measurements** to start over.

The local installation includes MediaPipe Holistic 0.5.1675471629 (Apache-2.0). Refresh dependencies with `npm ci` after updating a source checkout. The build includes roughly 37 MB of additional model and runtime files. The browser loads the selected runtime from the local app on demand. WebGL and WebAssembly are required. Each dimension must be between 64 and 4096 pixels. Review stays in memory. The browser decodes a separate muted copy from the same local file URL. This workflow starts no camera and uploads no video.

The processor requests 12 samples per second on the browser media clock. Local measurement checks browser presentation timestamps. Missing, non-increasing or displaced timestamps (over one sample from the requested time) stop the job. Replay uses the 12 Hz grid, so it can differ from presentation time by up to one sample. Distinct timestamps can still contain identical imagery. Keep this tab visible. Older imports lack this local check.

New wrist intervals require three consecutive above-threshold samples on the same side. Overlapping qualifying intervals count once in the combined timeline. Legacy files retain their combined signal. Side labels follow model anatomy and can be reversed by mirrors or pose errors.

Brightness and detail show the fraction of frames with at least 60% of thumbnail luminance values between 15 and 240 exclusive and mean horizontal difference of at least 3. Sparse block matches on the outer quarters flag possible camera motion when over 20% move. Fewer than six matches gives unknown. Foreground movement, low texture and compression affect these heuristics. They never qualify a fixed camera or measure model accuracy.

The processor requires three consecutive usable mouth estimates or three consecutive shoulder pairs more than 50 pixels apart. It filters each channel separately. The count shows retained samples. False detections remain possible, including in empty scenes. Check the source video before interpreting results. Compare the displayed fingerprint prefix with the original file. Missing landmarks stay unknown. The processor makes no speech guesses and withholds travel and posture changes because camera stability is unknown.

### Use an existing export

You can still attach matching Kinescope 2 JSON in Kinescope Intelligence for A and on each linked tile for B through D. Each export must match its own file hash and duration. The existing export limit is about 12 seconds per clip. Unsigned measurements are review aids. A hash match alone cannot verify the measurements.

### Compare measurements

- “What happened here?” shows the nearest measurement on each available angle.
- “When did a wrist lift?” gives full-clip findings with links to the first playable shared sample in each interval. For example, **B 2.00s → A 3.00s** pauses A at three seconds.
- “Mouth movement” shows changes in lip separation. These measurements cannot establish spoken words or whether two cameras show the same person.

The comparison uses local rules. It does not send questions to Ollama or combine speech guesses. The latest five exchanges stay in memory. Changing an attachment or alignment clears this conversation.

## Camera-free check

Use staggered renders of a generated scene with a common visible cue. Verify the example above before, inside and after the overlap. Try adding A twice, jumping to a sample, removing a playing angle and clearing permission. Confirm that the main video remains usable and no extra angles return on re-entry. Repeat at a narrow viewport. This checks the workflow only. Field acceptance remains on hold.

## Motion Lab

Open **Motion Lab** in the reference clip's Kinescope review after measuring movement or attaching a matching pose export. Choose a side and joint. Drag the slider or use the sample buttons. The gray skeleton shows current estimates. The mint trail ends at the selected joint and stops at missing measurements. Choose **Show DVR sample** to review the nearest matched frame. The diagram is a schematic, not enhanced footage.

- Visibility counts usable joint samples across the clip. Path sums adjacent visible steps only. Speed divides the latest step by elapsed presentation time. Image pixels include camera motion, perspective and pose noise. Missing data is unknown. No physical speed, identity or intent is inferred.
- Local measurements show sparse optical flow from the preceding sample. The grid uses 7 × 7 luminance blocks every 12 pixels on a thumbnail with a 160-pixel long edge. Search extends four pixels in each direction. Ambiguous and poorly matched blocks drop out. Amber dots mark moving vector ends. A lack of vectors can mean low texture or excessive displacement. The field describes image motion independently of joint estimates.
- Select a wrist interval to inspect its start or ask “When did the left wrist lift?” in the reference or linked review. Intervals use the nominal grid. Earlier combined-only exports cannot attribute a lift to a side. Presentation times and optical flow stay in local review memory and are unavailable on import.

For a manual check use a permitted short single-person recording with one wrist lifted and then the other. Compare both sides, scrub across an occlusion, hide flow and replay a linked sample. Clear metadata to discard results. Test again with camera movement and low light. Verify against the original clip before relying on a reading.

## Compare and export motion ranges

In Motion Lab, scrub to a sample and choose **Start here** and **End here**. The endpoints include both selected samples. **Whole clip** restores the full range. Marking a start after the current end (or an end before the current start) creates a one-sample range. Use **Keep reference**, then select a second range. Reference and selection always belong to this same recording and measurement run. Replacing measurements resets the reference, even when the recording fingerprint is unchanged.

The coverage strip selects samples for the chosen joint. Mint cells contain coordinates; striped cells are missing. The table shows all twelve joints. Click a joint name to select its trail. Runs are uninterrupted groups of visible samples. Path length sums only adjacent visible steps inside the selection. A single isolated point has no measurable path; repeated visible positions have a measured path of zero. Mean speed is total path divided by the sum of time between adjacent visible pairs. Missing intervals contribute neither distance nor time. Peak speed is the largest adjacent-pair speed; pose jitter can dominate it. Imported metadata retains image paths but has no independently checked presentation clock, so speed remains unknown.

Comparison columns are selected minus reference: coverage in percentage points and mean image speed in pixels per second. These are descriptive differences, not improvement scores. Different durations and missing samples can make comparisons misleading. Camera motion, perspective, scale changes and pose errors remain in the measurements. No calibration or physical velocity is inferred.

**Export measurement JSON** saves selected and reference summaries with schema `kinescope.motion-report.v1`, the matched recording fingerprint, pinned model, dimensions, measurement origin, timing basis and HOLD status. **Export measurement CSV** supplies one row per joint per range; unknown values are blank. Exports contain no footage, raw joint coordinates, speech guesses or identity claims. They are unsigned review summaries, not accepted Kinescope imports or field qualification receipts. Treat movement summaries as private. Clearing metadata does not delete downloaded files.

Verification: run `node --test tests/kinescope.test.mjs tests/motion-summary.test.mjs`. Generated coordinates check occlusion, range boundaries, independent joints, invalid clocks, unknown values and export provenance. For a browser check, select a range, keep a reference, change the range and export both formats; verify the twelve rows per range and source fingerprint. Replace measurements for the same recording and confirm the reference disappears. Repeat at a phone width. Physical-camera accuracy, installed hardware and field acceptance remain on HOLD.

## Optional body measurements

![Explicit opt-in body measurements, same-sample angle comparison and a private provenance-bearing export.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/body.svg)

After reviewing an authorized clip of a consenting subject, choose **Show body
measurements** in the range-review panel. It uses existing pose points locally;
opening Motion Lab alone does not expose this panel. Select a range and optionally
keep a reference to compare elbow/knee angles. Each row reports usable samples,
minimum, maximum, equally weighted sample mean and observed angular span.

Left/right differences use only the same samples with both sides usable. Missing
points and segments shorter than five source pixels are withheld. A span needs
at least two usable samples; extrema can occur across missing intervals. No gaps
are interpolated. These are projected image angles, not clinical joint range,
health assessments, emotion inference or identity signatures. Coverage is not
accuracy and a larger difference is not evidence of impairment.

**Export body measurement JSON** saves an unsigned `kinescope.body-measurements.v1`
report containing source fingerprint, model, dimensions, method, current/reference
summaries and HOLD status. It contains no raw coordinates, names, speech or video.
It is still sensitive body-measurement data. Keep it private and delete downloaded
copies separately. Hide body measurements closes the panel; replacing the data,
even for the same recording, requires explicitly showing it again. No measurements
are enrolled, added to Events, sent to Ollama or stored in a new browser database.

See [measurement mathematics](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-motion#projected-body-angles).

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/multi-angle-review.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
