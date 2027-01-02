# Picture health: did the camera move, go dark, freeze or get covered

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Areas and patterns](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Areas-and-patterns) · [Chapters and key moments](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Chapters-and-key-moments)

Everything else in the timeline assumes the camera was showing the scene. **Picture
health** checks the picture itself. It finds stretches where the picture was dark, had
almost no detail, did not change at all, shifted as a whole, or changed everywhere at
once. It runs on this computer, only when you press its button, and keeps no picture.

## Use it

1. Open a result in **Recognition** and match the original recording.
2. Under the timeline, find **Picture health** and press **Check picture health**.
   It looks at up to 900 moments, at least one second apart. **Stop** keeps what was
   checked and marks the rest not measured.
3. Read the findings. Click a time to open the video there.
4. The timeline gains a **Picture health** row, sentences in its summary, and key moments.

## The warning about a camera that moved

If you ticked **This camera does not move or zoom** under
[Areas and patterns](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Areas-and-patterns) and the picture shifted or changed everywhere, the
page warns you, and for those stretches:

- **Direction of travel**, **Objects with people** and **Vehicles stopping** are marked
  not measured, with the reason "the picture shifted or changed".
- Nothing position-based is followed across the stretch. A walk across the picture
  becomes two movements, one before and one after.
- Areas are not changed, but an area drawn before a shift may no longer cover the same
  place. Look at the moment and decide.

People near each other and time in view do not depend on where the camera points, so
they stay measured.

## Definitions

Each moment is reduced to a small grey copy, 96 by 54 points.

| Finding | It is listed when | The same reading also comes from |
| --- | --- | --- |
| Picture dark | Average brightness is below the dark level | Night, a failed camera |
| Picture without detail | Not dark, and neighbouring points barely differ | A covered lens, fog, glare, a blank wall |
| Picture did not change at all | No point changed between moments for the time set | A stuck picture, a perfectly still scene |
| Picture shifted | Most parts changed at once, and sliding the earlier picture explains at least half the change | A camera that turned or was bumped |
| Picture changed everywhere | Most parts changed at once, and no slide explains it | A zoom, a cut to another view, a sudden change of light |

| Threshold | Standard value | Range |
| --- | --- | --- |
| Dark | brightness 25 of 255 | 1 to 120 |
| No detail | 1.5 average step between neighbouring points | 0.1 to 20 |
| Changed | 6 brightness steps | 1 to 60 |
| Changed everywhere | 0.6 of the picture's 12 parts | 0.3 to 1 |
| No change at all | 10 seconds | 2 to 3,600 |

Open **How each is decided** to change a threshold. The result updates at once from the
numbers already measured; the recording is not checked again. The standard values are
starting points chosen for this app. They were not tuned on real footage.

A picture is compared only with the one before it, and only when both could be seen. So
going dark and coming back is one finding, not three.

## Limits

- A change shorter than the time between two checked moments is missed. For an hour of
  video that is four seconds.
- Something large moving across most of the view can read as a shift. A slow drift of
  less than about one point in a hundred per moment can be missed.
- A slide is searched up to 12 points each way, an eighth of the picture's width. A
  larger jump reads as "changed everywhere".
- The findings say what the picture did, never why. "Covered" does not mean anyone
  covered it.
- It is not available for a live camera, which has no recording to look at.

## Saved record

The timeline download (`intelligent-dvr.context-timeline.v10`) has a `picture_health`
field with the method `sampled-picture-v1`, the thresholds, the definitions, how many
moments were checked, and whether a shift was found while the camera was declared
fixed. The findings are entries on the `picture` row. A [saved timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask)
keeps the measured numbers (`intelligent-dvr.picture-health.v1`), never the pictures.

## What is not proven

- Checked on hand-made grey pictures and one drawn recording with a camera turn and a
  dark stretch. That shows the arithmetic and the wording. It says nothing about real
  cameras, real night scenes or real weather.
- Checked in Chromium on Linux only.

Live cameras get the same row from pictures already taken for live AI; see
[Picture health, live](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-timeline#picture-health-live).

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/picture-health.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
