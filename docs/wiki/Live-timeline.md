# Live timeline: what live AI saw on each camera

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Live AI](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-AI-and-tracking) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Areas and patterns](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Areas-and-patterns)

While live AI runs, Monitor builds the same [context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) a
recording gets. It shows when the camera was really being checked, and when it was not.
It starts no camera and no analysis of its own.

## Use it

1. Connect a camera and choose **Start AI** on its tile ([guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-AI-and-tracking#use-live-ai)).
   The **Live timeline** appears below the cameras and updates every 2 seconds.
2. Read the **Summary** and the rows. **Camera** switches between cameras when there is
   more than one. Times count from the first analyzed picture; the start time is shown above.
3. To add areas, open **Areas and patterns**. The outline is drawn on the camera tile.
   Tick **This camera does not move or zoom** only if that is true.
4. Choose **Save timeline file** to keep it as a file you can open again (see
   [Save and reopen](#save-and-reopen)), or **Download timeline JSON** for the joined
   record. Both hold boxes, track numbers and times, which are private information, but
   no pictures.
5. **Stop AI**, then **Clear this timeline**, removes it.

The timeline stays after a disconnect and after you visit another page of the app.
Reloading or closing the tab removes it.

## Gaps

A gap longer than 2 seconds is striped as not measured. A shorter one is striped when a
picture was dropped in it. Each gap says why.

Nothing is joined across a gap, however short. A stay in an area, two people near each
other and a movement each end at the gap and start again after it, so no duration
counts time that was not seen. A network camera's picture counts as new only when a
new picture has reached this page, not when the local service merely reports one.
**Clear this timeline** is unavailable from the moment you press **Start AI** until AI
has stopped.

| Reason | What happened |
| --- | --- |
| The camera was disconnected | You disconnected it, or its picture source stopped |
| AI was stopped | You chose **Stop AI** |
| AI stopped with an error | The tile shows the message |
| This page was hidden / the camera left the wall | Live AI stops in both cases |
| No new picture arrived | The camera stalled or repeated an old picture. Boxes from a repeated picture are not counted again |
| The analyzer was busy / a picture could not be read | That picture was dropped |
| An analysis took too long | The next picture waited for it |
| Older than this timeline keeps | The start was removed to stay inside the limits below |
| Before this file's first sample | Reserved for saved files |

After a stop, the gap grows for one minute and then the timeline waits for the next
**Start AI** on that camera.

## Older time is thinned, not dropped

The newest 30 minutes are kept whole. Older samples are thinned to about one in 10 seconds
and kept for up to 4 hours. The line above the timeline, the **Summary** and the download
say which stretch was thinned and to how many seconds apart.

In a thinned stretch:

- **People and objects** stay measured, at the wider spacing. Something in view for less
  than that spacing may be missing.
- A sample where a rule was met is always kept, and so are the samples on each side of a gap.
- **Time in areas**, **Direction of travel** and **People near each other** read "not
  measured (older samples were thinned)" unless **Longest break** is set wider than the spacing.

If the limits below are reached sooner, for example with many boxes in every picture, the
thinned stretch is thinned further, then the whole stretch is shortened. Only after that is
the oldest time dropped and marked "older than this timeline keeps".

## Picture health, live

Each picture already taken for live AI also gives a small grey copy (96 by 54 points). About
every 2 seconds one copy is compared with the one before, and only the numbers are kept. The
copy itself is replaced by the next one and never stored. This adds the
[Picture health](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Picture-health) row with its usual thresholds: dark, no detail, no
change at all, shifted, changed everywhere.

- When the picture shifts or changes everywhere, **Direction of travel**, **Time in areas**
  and the other rows that depend on position read "not measured (the picture shifted or
  changed)" for that stretch, and nothing is joined across it.
- A stretch never runs through a pause, and the first picture after a pause is not
  compared with the last one before it.
- A picture served from another site that the browser may not read gives no health row.

## Save and reopen

**Save timeline file** writes `dvr-live-<start time>-timeline.json`. You can save while AI
runs; the file ends at that moment. It holds the samples, rules met, gaps, sessions,
picture-health numbers, areas and thresholds. It holds no picture.

To read it again, choose **Open a saved live timeline** under **Saved live timeline** on
Monitor. It opens read-only, is marked as having **no recording behind it**, and keeps its
gaps and sessions exactly. Every value in the file is checked again; a damaged or changed
file is refused. **Close it** removes it from the page. The Recognition page does not open
these files, because there is no video to match.

## Differences from a recording

- There is no recording behind it, so entries have no **Show** button and nothing can be re-checked.
- Track numbers restart with each **Start AI**. Later ones read **person #1 in session 2**.
  The app does not decide whether that is the same person.
- Mouth, arm and posture movement is not measured live.
- Times come from this computer's clock when the picture was taken from the page. Delay
  inside the camera or network is not known.

## Limits

| Limit | Value |
| --- | --- |
| Time kept | Up to 4 hours for each camera: the newest 30 minutes whole, older time thinned |
| Memory limit | 6,000 samples, 50,000 boxes, 2,000 gaps and 2,400 picture-health rows for each camera. A two-hour generated feed with two people saves as under 4 MB of text |
| Times a rule was met | At most 5,000 for each camera. Past that the oldest time is dropped and shown as older than the timeline keeps |
| Saved file | At most 32 MiB |
| Cameras kept | 4. A new one replaces the oldest whose AI is stopped |

The [live AI limits](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-AI-and-tracking#limits) are unchanged: two cameras at once,
one picture in flight, 15 minutes for each start. Accuracy is unmeasured and field
acceptance stays on **HOLD**.

## File format

The download uses `intelligent-dvr.context-timeline.v10`, the
[same schema as a recording](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline#file-format). `source.kind` is `live`,
`source.sha256` is null, and `live` holds the sessions, the reason for each gap and the
number of dropped pictures. Since v8 it also holds `thinned` (each thinned stretch and its
spacing), `keep_seconds`, `limits`, `recording` (always null) and `saved_at` (set when the
timeline was opened from a file).

The saved file uses `intelligent-dvr.saved-live-timeline.v1` and live picture health uses
`intelligent-dvr.live-picture-health.v1`. Recording files (`saved-timeline.v1`,
`picture-health.v1`) are unchanged.

Checks: `node --test tests/live-timeline.test.mjs` and
`tests/analysis-browser/live-timeline.spec.mjs`. Both use generated inputs.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/live-timeline.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
