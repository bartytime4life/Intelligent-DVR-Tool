# Whole recordings: a long video in one timeline

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Recording formats](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-formats) · [Local analysis service](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-analysis-service)

One analysis reads up to 6,000 frames, a few minutes of video. A longer recording is
analyzed in parts on this computer and joined into one [context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline).
You can cancel a run and continue it later, even after the app restarts. Nothing starts
until you press the button, and nothing leaves this computer.

## Use it

To get movement of each person and picture health in the same run, press **Full analysis**
instead ([guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Full-analysis)). The steps below do objects, tracks and rules only.

1. Put the recording in the app's recordings folder. Files over 64 MiB cannot be imported
   through the page, so copy them there yourself.
2. In **Recognition**, choose **Analyze a recording**, then **Connect local analysis**.
3. Choose the **Model** and **Rules** as usual. Under **Longer recordings**, choose the
   recording and press **Analyze whole recording**.
4. Watch the progress. It names the part being worked on and how many have a result.
   **Cancel run** stops after the current step. Finished parts are kept.
5. Under the progress, each saved run has three buttons.
   - **Open timeline** opens what is finished, at any time. Parts without a result are
     striped as not measured.
   - **Continue** analyzes only the parts that have no result yet.
   - **Remove** deletes the saved results. It never touches the recording.
6. In the timeline, **Zoom in** goes from the whole recording down to five seconds
   around the current moment. **Earlier** and **Later** move the view. **Only the part
   shown above** limits the list of entries to that view.

A recording up to 512 MiB opens together with its timeline. For a larger one, choose
**Choose the original recording** in the player. Its fingerprint is checked before anything
is shown, which can take a minute or two for a large file.

## How the parts are made

The recording is never re-encoded. The service reads it once without decoding, and cuts
only where the file allows a clean start: a keyframe that nothing before it is shown
after. Each part is a copy of whole groups of pictures in a file of the same kind. After
copying, the part is read back and every picture must sit exactly as far from the first
one as in the original, or the part is refused.

Each part is then analyzed as an ordinary recording, under the ordinary limits, with its
own fingerprint and its own verified frame times. The copy of the part is deleted when its
result is saved. Sound is not copied.

A later part begins a little before the time it is responsible for. That replay lets a
rule or a track that began earlier be seen the same way as in one pass. The replay is
as long as the longest rule's waiting time plus its allowed gap plus one second, at least
2 seconds and at most 30, rounded back to a keyframe.

## How the parts are joined

The page joins the parts. It runs no model.

- **Samples.** A part contributes only the samples it is responsible for. Replayed samples
  belong to the part before.
- **Time.** Each sample's time is its time in the part plus the part's start in the
  recording. The player confirms the picture it shows against that time before any box
  is drawn.
- **Track numbers.** A number carries from one part to the next only when its box overlaps
  the other part's box by at least 50% on up to five samples both parts looked at. When
  the samples fall on different pictures, the nearest ones within one sampling step are
  compared. Otherwise the box gets a new number and the timeline lists a **break** there.
  A break says the number starts again. It does not say whether it is the same thing.
- **Rules.** An observation decided on a replayed sample is dropped, because the part
  before already decided that time.
- **Gaps.** A part that was not analyzed, failed, or could not be verified is a stretch
  marked not measured, with its reason. Track numbers start again after it.

The timeline is built in a background worker, so the page keeps responding. While it
builds, the page says so.

## Limits

| Limit | Value |
| --- | --- |
| One part | about 4,500 frames it is responsible for, up to 6,000 with its replay, 480 MiB, and the ordinary 5-minute analysis limit |
| One run | 80 parts, about 360,000 frames: roughly 3 hours 20 minutes at 30 frames per second |
| One recording | 8 GiB |
| Saved runs | 8; the oldest is removed when a ninth starts |
| Opened with its timeline | recordings up to 512 MiB; larger ones are chosen from disk |

What happens at a limit:

- A recording over 8 GiB is refused before anything runs.
- A recording longer than 80 parts is analyzed for its first 80 parts. Its full length is
  then not known, and the timeline says so.
- A stretch with no clean place to cut within one part is marked not measured. This
  happens with recordings that have very few keyframes.
- A part that fails, for example at the 5-minute limit, is marked not measured and the
  run goes on. **Continue** tries it once more.

What a joined timeline does not have: movement of each person, enrolled-people
suggestions and the sharpening comparison. Those work on one ordinary analysis.

A rule whose waiting time is longer than the 30-second replay can be reported late or
twice near a part boundary.

- Past the overall limit the end of the recording was never read. If the video you open
  is longer than the run covered, the rest is striped as not measured.
- A joined run may hold more than 1,000 rule observations. The timeline and the recording
  report show them all. The Events queue still takes at most 1,000, and it keeps
  observations from anywhere in a long recording after a reload.
- The recording report, its CSV and its printable page work for a joined run. **Save
  recognition results** is not offered, because a joined run is not one review file. Its
  parts stay with the local service and reopen from there.

## Where the results are kept

Finished parts are JSON files in a private folder beside the model catalog, named
`.whole-recordings`. Start the service with `--whole-state-dir` to choose another folder.
They hold boxes, track numbers, times and fingerprints, which are private information,
and no pictures. A run is reused only for the same recording bytes, model, labels, rules
and limits. Anything else starts a new run.

Keep this folder out of shared places and out of Git, like the recordings themselves.

## What has been checked

These are software checks on generated recordings. They do not show accuracy on real
footage, and field acceptance stays on HOLD.

- A drawn 31-minute recording runs in three parts, is cancelled, continued without
  analyzing finished parts again, and opens as one timeline in Chromium. A sample from
  the second part shows its boxes on the original recording at the confirmed time.
- A 4-minute drawn recording analyzed in four parts has the same boxes, times and rule
  observation as one ordinary analysis of the same file.
- A run continues after the service is closed and started again.
- 80 parts with 72,000 samples join and summarize in under a second in Node.

Not checked: a real DVR export, recordings with few keyframes, files near 8 GiB, how long
an hour of real video takes on a given computer, and Windows or macOS.

## File formats

The run's manifest is `intelligent-dvr.whole-recording.v1`
([source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/whole_recording.py)). It names the recording's fingerprint, the model
and rules, the limits, and for each part its frames, times, state and the fingerprint of
the part that was analyzed. The joined timeline exports as
`intelligent-dvr.context-timeline.v10`, which since v5 has a `whole` section with the parts, gaps,
breaks and the number of track links, and the source kind `recording-in-parts`
([joining source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/recording-parts.mjs)). Earlier timeline files stay readable.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/whole-recordings.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
