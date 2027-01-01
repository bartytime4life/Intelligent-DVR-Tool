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
4. Choose **Download timeline JSON** to keep the record. It holds boxes, track numbers and
   times, which are private information, but no pictures.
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

After a stop, the gap grows for one minute and then the timeline waits for the next
**Start AI** on that camera.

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
| Time kept | The last 30 minutes for each camera |
| Samples and boxes kept | 4,500 samples and 50,000 boxes for each camera; the oldest go first |
| Cameras kept | 4. A new one replaces the oldest whose AI is stopped |

The [live AI limits](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-AI-and-tracking#limits) are unchanged: two cameras at once,
one picture in flight, 15 minutes for each start. Accuracy is unmeasured and field
acceptance stays on **HOLD**.

## File format

The download uses `intelligent-dvr.context-timeline.v7`, the
[same schema as a recording](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline#file-format). `source.kind` is `live`,
`source.sha256` is null, and `live` holds the sessions, the reason for each gap and the
number of dropped pictures.

Checks: `node --test tests/live-timeline.test.mjs` and
`tests/analysis-browser/live-timeline.spec.mjs`. Both use generated inputs.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/live-timeline.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
