# Full analysis: everything for one recording in one go

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Whole recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings) · [Movement of each person](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Person-movement) · [Picture health](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Picture-health) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline)

**Full analysis** is one button for a recording. It runs three steps one after another
and opens one [context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline):

1. **Objects, tracks and rules**, part by part, as in [whole recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings).
2. **Movement of each person**: raised wrists, posture and reach for each tracked person,
   measured inside each part ([how it is measured](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Person-movement)).
3. **Picture health**: whether the picture went dark, lost its detail, stopped changing
   or shifted ([how it is decided](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Picture-health)).

Areas and patterns need no step of their own. They are worked out from the tracks when
the timeline opens. Everything runs on this computer. Nothing starts until you press the
button.

## Use it

1. Put the recording in the app's recordings folder.
2. In **Recognition**, choose **Analyze a recording**, then **Connect local analysis**.
3. Choose the **Model** and **Rules**. Under **Longer recordings**, choose the recording
   and press **Full analysis**. It works for short recordings too.
4. One list shows the three steps and how far each one is. **Cancel full analysis** is
   the only cancel. It stops whichever step is running.
5. When the first two steps finish, the timeline opens by itself and picture health
   starts. A recording over 512 MiB cannot be handed to the page, so the list says
   "choose the original recording below to finish". Picture health starts once you do.

You can keep reviewing while it runs, or leave the page and come back.

## Cancel, restart and continue

- Each finished part is kept as soon as it has a result, and its movement is kept as
  soon as it is measured. **Continue full analysis** on the saved run does only what is
  still missing. Nothing finished is done again. This also works after the app restarts.
- A finished picture health check is kept in this browser, under the recording's
  fingerprint. Opening the timeline later shows it without checking again. A check that
  was stopped is not kept, so it is done again next time.
- **Analyze whole recording** still does the first step alone. **Measure movement** and
  **Check picture health** still work by themselves on an ordinary analysis. If a run was
  first made without movement, **Full analysis** on the same recording adds movement
  without analyzing any part again.

## The budget for movement

Movement is the slow step. It can take longer than the recording itself. One run may
spend at most 60 minutes on it for one recording. Start the service with
`--movement-budget-minutes` (1 to 240) to change that.

When the budget runs out, the remaining parts keep their objects, tracks and rules, and
their movement is left out. The page then says so in three places:

- The step list reads "Done in part · measured in 2 parts, not measured in 3".
- **Movement of each person** names the parts and the person tracks that were left out.
- On the timeline, each affected person row is striped as "not measured (the time allowed
  for movement ran out)" for exactly those stretches.

**Measure the movement left out** on the saved run starts a new run with a fresh budget,
for the missing parts only.

A run cancelled or interrupted while it was measuring a part counts that part as left out too,
so the same button finishes it. A person seen in only one picture of a part cannot be followed;
that track is named as not measured, not dropped. If you leave Recognition while the run is
going, the timeline opens and the picture is checked when you come back. Picture health covers
the length that was analyzed: on a recording longer than the limit on parts, the rest reads as
not measured. If the browser cannot keep the picture health result, the step says so.

Other limits, all stated on the page when they apply:

- In each part, the 12 person tracks seen most often are measured. The others are named,
  and their rows read "not measured" for that part.
- A timeline draws at most 24 person rows, the ones measured longest first. Others are counted.
- A movement that runs across the join between two parts is listed as two entries.
  Nothing is carried across a part boundary.

## When a step fails

Each step stands alone.

| What failed | What you see | What still stands |
| --- | --- | --- |
| One part cannot be analyzed | That stretch is striped "not measured" on every row | All other parts |
| Movement fails for one part | Person rows are "not measured (movement could not be measured for this part)" there | That part's objects, tracks, rules and patterns |
| Picture health cannot read the recording | The Picture health row is "not measured (the picture could not be checked)" | Objects, movement and patterns |

Nothing that failed is shown as "nothing found".

## What this does not tell you

- A track number is not a person's identity. One person can have several tracks, and a
  number can pass to someone else after people overlap.
- Movement does not show emotion, intent, health or identity.
- The pose model was made for one person within about 4 meters. Its maker lists
  surveillance and identity recognition as unintended uses. Watch the video before
  acting on a person row.
- Accuracy on real footage is unmeasured. Field acceptance stays on HOLD. To count how
  often the timeline is right on your own video, use the
  [first check on your own recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/First-trial-on-your-recordings).

## What has been checked

These are software checks on generated recordings. They do not show accuracy on real
footage.

- In Chromium, one **Full analysis** click on a drawn 31-minute recording is cancelled
  after its first part, continued without analyzing that part again, and opens one
  timeline with objects, rules, patterns, person rows and picture health. The test
  service allows one minute for movement, so the check also covers the budget running
  out: the page names the two parts left out. The page never stops painting for more
  than 1.5 seconds. After a reload, the timeline opens with all of it and starts nothing.
- In the service, a drawn 4-minute recording in four parts: movement is added to a
  finished run without analyzing again, a zero budget leaves every part's movement
  "skipped" with its analysis intact, and a movement step that crashes leaves the
  analysis of that part standing.
- In Node, nine checks of joining movement across parts: times land on the recording's
  clock, the replay before each part is not counted twice, a record from the wrong part
  is refused, and a saved timeline keeps movement and checks it again when opened.

Not checked: real people in real footage (the drawn figures are blocks, so the pose model
finds no body in them), how long an hour of real video takes on a given computer, and
Windows or macOS.

## File formats

- A run with movement has the manifest `intelligent-dvr.whole-recording.v2`
  ([source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/whole_recording.py)). It is v1 plus a `movement` budget and, for each
  part, whether movement was measured, skipped or failed. Runs made as v1 stay readable
  and can be continued.
- Each part's movement is an ordinary `intelligent-dvr.movement.v1` record, tied to the
  fingerprint of the part it was measured from.
- In the page they are joined as `intelligent-dvr.whole-movement.v1`
  ([source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/whole-movement.mjs)).
- The timeline exports as `intelligent-dvr.context-timeline.v10`. Its `people` section has
  a new `in_parts` entry with the budget, the stretches left out and the tracks without a
  row. Earlier timeline files stay readable.
- A [saved timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask) of a recording in parts now carries the movement
  records too, unless that would take the file over 64 MiB.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/full-analysis.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
