# Review Kinescope metadata with a recording

This optional panel reads a local Kinescope 2 metadata export. Review is manual and field acceptance remains on HOLD. No new camera access, model downloads, speech inference, automatic decisions or changes to Events are part of this panel.

1. Use an authorized, browser-playable clip of one consenting speaker, at most 12 seconds and 100 MiB. Save the original analyzed recording and recognition results from [Recognition](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-workflow).
2. In the separate Kinescope 2 tool, open the exact same clip. Optionally attach its unverified visual speech candidate. Choose **Metadata** to save the review JSON. Do not trim, transcode or replace the original between steps.
3. Open the DVR results and match the recording. In Kinescope Intelligence, confirm permission and attach the Kinescope JSON. The panel checks its declared recording SHA-256, duration, sample cadence and measurement bounds. Metadata is unsigned. Anyone with the recording can create a matching claim.
4. Choose **Overlap** or ask “When did a hand rise?” The graph shows mouth gap in mint, wrist height in violet and the selected DVR sample in white. Gaps represent missing measurements. **This sample** reports the closest Kinescope measurement to the selected DVR frame. Independent playback does not move this selection.
5. Choose a time to pause and jump to the closest DVR sample. The displayed difference is relative to the start of the movement window. Links are withheld beyond 250 ms or when the recorded presentation timestamp differs from the player seek target by more than 50 ms. A partial DVR analysis may have no nearby frame.
6. **Review speech** reveals the optional whole-clip guess separately. It has no word timestamps. Never attribute those words to a person as evidence. The panel does not infer intent, emotion, deception or identity. Selecting **Clear metadata**, replacing the source or leaving the active workspace removes the panel's local history. Delete sensitive files separately when no longer needed.

## When speech is withheld

No accuracy has been measured. The [lip-reading test](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Lip-reading-test) says what to record to measure it. The companion and DVR require usable mouth gaps in at least 90% of samples, at least one complete five-sample mouth movement window, and a continuous-pts-v1 declaration from the speech adapter. This conservative review rule is experimental. It cannot distinguish speaking from silent facial movements. The declaration is unsigned and the browser cannot independently verify the original frame timestamps.

Old metadata remains usable for movement review. To see a speech candidate, run the [updated adapter](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/tools/kinescope/README.md) on the original recording and export again with the rebuilt companion. Keep prior outputs separately. A rejected recording should be reviewed manually. Re-encoding a broken timeline cannot establish missing evidence.

## Format and limits

Only kinescope.review.v2 local single clip exports up to 256 KiB are accepted. Practice labels, imported DVR counts and supplied windows are ignored. Demo exports, speech-only JSON and qualification receipts cannot be attached directly. Five-sample mouth windows require a change of at least 0.09 mouth widths. A wrist lift requires three consecutive samples more than 0.12 shoulder widths above the shoulder. Their intersection indicates timing only. Rule-based responses retain the latest eight exchanges while active. No data is sent to a chat provider.

Run node --test tests/kinescope.test.mjs tests/recognition.test.mjs for the parser and timing checks. In a browser, repeat with wrong-source and matched JSON, check that speech starts hidden and clears on replacement, and confirm Events and printed reports are unchanged. Real speech accuracy, tracking quality and camera behavior require separate field evaluation.

## Body movement review

Rebuild the [companion](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/tools/kinescope/README.md), open a single-person clip and select **Include 12 body joint positions in JSON** before export. Use an authorized full-body view with clear shoulders, wrists, hips, knees and ankles. Select the fixed-camera confirmation only for an uninterrupted stationary shot without zoom, cuts or reframing. The tool cannot independently verify this declaration. Do not use it for moving cameras or multiple people.

Attach the exported metadata in Recognition. The joint diagram follows video playback at the nearest 12 Hz measurement. Gaps stay empty. The original chart and **This sample** still refer to the selected DVR sample. Playback times and selected samples can differ. Select an interval in a chat answer to seek to a nearby DVR sample. A paused diagram may show no nearby sample at the end of a clip.

- **Posture** reports standing-like or seated-like geometry sustained for five samples. Both legs must be visible. A squat can look seated. This is not chair detection.
- **Transitions** looks for opposite sustained poses within two seconds and a hip shift of at least one quarter of projected torso length. Missing legs, jumps and large scale changes break the comparison. Requires a fixed view.
- **Reach** reports an outward or upward extended arm sustained for four samples. It cannot establish that the person touched anything.
- **Direction** looks for two reversals in relative ankle position and net horizontal hip travel of at least three quarters of a torso length in a continuous window of at least twelve samples. Each ankle order needs two samples. It describes net image displacement only. A change of direction may cancel earlier movement. Requires a fixed view.
- Missing or ambiguous measurements are inconclusive. Projection, reflections, camera motion and changes of subject can invalidate these experimental estimates. Do not use the results to infer identity, intent, risk or emotion.

### Optional JSON field

The optional pose object uses schema kinescope.pose.v1, integer source width and height, boolean fixedCamera and a points array aligned one-to-one with samples. Each entry holds twelve integer pixel pairs or nulls in left/right order for shoulders, elbows, wrists, hips, knees and ankles. Off-screen points and joints without visibility above 0.65 are omitted as nulls. No facial coordinates or names are added. Exported joint positions are sensitive. Keep the JSON private and delete it when no longer needed. Existing exports without this field retain the original movement and speech workflow.

Automated checks exercise generated coordinates, including a rigid screen translation, broken tracks, partial occlusion and ambiguous poses. These tests do not establish action recognition accuracy. Field acceptance remains on HOLD.

## Recording intelligence

After matching the original recording, attach metadata in Kinescope Intelligence. On wide screens the player and selected scene share the left column, with review tools on the right. On narrow screens the controls stack. This uses the existing video and sample selector. The optional joint diagram follows playback while **This sample** and **Objects** describe the selected DVR sample. Objects uses the current display threshold and detector input. A class count is not an identity or a count of distinct people across frames.

Numbers on movement buttons count measured intervals. A dash means a fixed camera was not declared. Choose **Mouth**, then **Show me**, **Next** or **Previous**. These follow-ups refer to the latest timed answer, skip links without a close DVR sample, and stop at the boundary. They do not start playback. A time question such as “What happened at 3s?” reads the nearest 12 Hz measurement and shows the difference to the DVR sample. A speech question never attaches words to that time.

### Optional local model

Built-in questions work without a model. In the local DVR app, expand **Optional local AI**, choose **Find local models**, and explicitly select an installed chat model. Discovery requests metadata only. No model installation or download is performed. The picker and local-only checks reuse the Train adapter. Hosted pages have no model controls.

The current typed question may be sent to Ollama on this computer at 127.0.0.1 port 11434. Do not type confidential details. No previous questions, video, hashes, joint measurements, detected objects or candidate speech are appended. Button questions, time lookups and playback commands run locally without a model call. The model can choose one supported topic. It cannot supply the words displayed as evidence, reveal the speech candidate or control playback. An invalid answer or timeout returns to built-in rules. Cancel discards the pending question and disables routing. Clear metadata or leave Recognition to discard the review state.

Verify with node --test tests/kinescope.test.mjs tests/recognition.test.mjs tests/ollama.test.mjs. Test a missing runtime, an invalid model reply and changing recordings during a request before relying on a new installation. Browser simulations do not qualify real Ollama performance or speech accuracy.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/kinescope.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
