# Review the same moment across recordings

1. Open recognition results and match the original recording. This becomes reference A.
2. In **Multi-angle review**, confirm permission and add a different local video. Add up to three angles, each at most 512 MiB. The browser must be able to play and seek each file.
3. Pause A on an unmistakable event such as a door reaching its stop. Cue the same event in B and choose **Link B here**. Repeat for C and D. If you cannot establish a match, leave that view independent.
4. Play A, scrub the shared timeline or jump to an observation. **Mark moment** saves up to 24 temporary shortcuts. To check drift, compare a second event near the end and re-align if needed.

An offset is the secondary media time minus A's media time. For example, matching A at 5 seconds to B at 4 seconds gives −1 second. An eight-second B then spans A from 1 second up to, but excluding, 9 seconds. Bars show nominal spans. Within them, the browser can report unseekable gaps. The player hides unavailable frames. Missing content encoded as still frames may remain undetectable.

Playback follows A with periodic corrections. Manual alignment cannot establish device time, frame accuracy, common identity or clock drift. DVR observations, overlays and report exports remain scoped to A. The additional files are hashed locally for duplicate checks. Their provenance is unverified. No secondary footage is sent to a service or saved by this feature. Removing permission, replacing the source or leaving the review clears angles and marks.

## Ask across angles

Use **Ask across angles** to check footage availability without metadata. Try “Which cameras cover 8s?” and select a time button to pause the wall at that moment. Times in questions use seconds on A.

For movement, attach the matching Kinescope 2 JSON in Kinescope Intelligence for A and on each linked tile for B through D. Each export must match its own file hash and duration. The existing export limit is about 12 seconds per clip. Unsigned measurements are review aids. A hash match alone cannot verify the measurements.

- “What happened here?” shows the nearest measurement on each available angle.
- “When did a wrist lift?” gives full-clip findings with links to the first playable shared sample in each interval. For example, **B 2.00s → A 3.00s** pauses A at three seconds.
- “Mouth movement” shows changes in lip separation. These measurements cannot establish spoken words or whether two cameras show the same person.

The comparison uses local rules. It does not send questions to Ollama or combine speech guesses. The latest five exchanges stay in memory. Changing an attachment or alignment clears this conversation.

## Camera-free check

Use staggered renders of a generated scene with a common visible cue. Verify the example above before, inside and after the overlap. Try adding A twice, jumping to a sample, removing a playing angle and clearing permission. Confirm that the main video remains usable and no extra angles return on re-entry. Repeat at a narrow viewport. This checks the workflow only. Field acceptance remains on hold.
