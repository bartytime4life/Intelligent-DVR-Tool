# Several cameras, one period

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Find and ask](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask) · [Chapters](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Chapters-and-key-moments) · [Live timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-timeline)

Open two to four saved timelines together and read them on one shared clock. Each camera
is still read on its own. A track number belongs to one camera: the app never links a
track on one camera to a track on another, and never says it is the same person.

Nothing is analyzed again and no video is opened. Everything stays on this computer.

## Use it

1. Save a timeline file for each camera: **Save timeline file** on a recording's
   [context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) or on a [live timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-timeline#save-and-reopen).
2. Open **Recognition**, choose **Open saved results**, and under **Several cameras, one
   period** choose **Open saved timelines for one period**. Select all the files together.
3. Give each camera a name you will recognize.
4. Check the offsets (next section), then choose **Confirm these offsets**.
5. Read the rows, the **Summary** and **Chapters for the period**. Type a question under
   **Find across the cameras**. **Download period JSON** keeps the result.

## Offsets

An offset says how long after the period's zero a camera's own timeline starts. The
earliest camera starts the period at zero.

- **Proposed.** When every camera has a start time, the app proposes offsets: a live
  timeline's own start time, the [clock printed on the picture](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Printed-clock) once you
  confirmed it, or a date and time in a recording's file name such as
  `gate_20270101_120000.mp4`. A proposal is marked as not confirmed until you confirm it.
- **Given.** Type seconds (`12.5`) or a time (`1:05`). A minus sign starts that camera
  earlier. Typing an offset counts as your own statement of it.
- **No start times.** Every camera starts together until you set offsets, and the page says so.

Change an offset at any time. The rows, chapters, answers and the download all follow.
Where a printed clock jumps, the offset fits the part before its first jump. A file name's time is in the recorder's local time and may be off by seconds, so check a
moment you know on each camera, such as a light switching on.

## What you see

| Part | What it is |
| --- | --- |
| Rows | One row for each camera on the shared clock. Teal is something in view, grey is time that camera did not measure |
| Summary | Which part of the period each camera covers, and where they all overlap |
| Chapters for the period | A chapter lasts while every camera stays as it is: something in view, nothing found, or not measured. Each line of detail quotes one camera's own [chapters](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Chapters-and-key-moments) and names no other camera |
| Find across the cameras | The [same questions](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask) as for one timeline, with times on the shared clock. You get one answer for each camera, starting with its name. Answers are never combined |
| Entries | Every entry with its camera's name. **Camera** narrows the list to one |

Time before a camera's timeline starts and after it ends reads as not measured for that
camera. That does not mean nothing happened there.

## Limits

- Two to four timelines, each a saved timeline file of up to 64 MiB.
- Offsets of up to seven days either way.
- No video and no stills: moments cannot be opened from here. Open one camera's saved
  timeline on its own to watch a moment.
- "Something in view on Gate and Yard" says only that each camera had something in view
  then. Whether it was the same person or thing is for a person to judge from the video.
- The cameras line up only as well as the offsets. An offset wrong by a second moves that
  camera by a second against the others.

Accuracy on real footage is unmeasured and field acceptance stays on **HOLD**.

## File format

The download uses `intelligent-dvr.period.v1`, method `shared-clock-v1`: `cameras` (name,
`offset_seconds`, the span each covers, kind and sampling interval), `offsets_confirmed`,
`offsets_basis`, `summary`, `chapters` and `entries`. Every entry has a `camera` and an
id that starts with `camera-<n>:`, so ids from two cameras cannot be confused. It holds no
pictures. The saved timeline formats it reads are unchanged.

## What is not proven

Checked on generated metadata and on two drawn recordings of one scene, the second
starting 12 seconds late: a car seen by both lines up to within one sample. That shows the
clock arithmetic and the wording. It says nothing about real cameras, whose clocks drift
and whose views differ.

Checks: `node --test tests/period.test.mjs` and `tests/analysis-browser/period.spec.mjs`.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/several-cameras.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
