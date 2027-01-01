# Areas and patterns over time

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Movement of each person](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Person-movement) · [Zones](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Zones)

Lists entries, exits, time in an area, returns, direction of travel and people near
each other. It uses the boxes and track numbers an analysis already found, so
nothing is analyzed again and nothing leaves this computer.

## Use it

1. In **Recognition**, [analyze a recording](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-workflow) or open saved
   results that have track numbers. Three rows appear on the
   [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline): **Time in areas**, **Direction of travel**
   and **People near each other**.
2. Zones from the analysis's rules are used as areas. To add another, open **Areas and
   patterns**, choose **Add an area**, name it and set its edges in percent. The dashed
   outline on the picture follows the numbers.
3. Tick **This camera does not move or zoom** only if that is true. It adds direction
   of travel.
4. Read the **Summary**. **Show** opens the moment and **List all** shows every entry
   behind the sentence.
5. To change a threshold, open **How each pattern is decided**. The timeline
   recalculates at once.

Added areas last until you open another recording or reload the page. Up to 8 can be
added. They apply to every tracked type. A zone from a rule applies to that rule's types.
A rule that covers the whole picture is not an area, because nothing can enter it.

## Definitions

An area is a rectangle on the picture. A track is inside when the **center of its box**
is inside, as in the [zone rules](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Zones).

| Pattern | It is listed when | Evidence |
| --- | --- | --- |
| Entry | The center was seen outside, then inside, and stayed inside for the settle time. Timed at the first sample inside | The visit |
| Exit | The center was seen inside, then outside, and stayed outside for the settle time. Timed at the first sample outside | The visit |
| Time in an area | From the first to the last sample inside | The track |
| Return | The same track number was seen to leave, and seen to enter again after the time away | Each visit |
| Direction of travel | The center moved the travel distance one way without moving back by as much | The track |
| People near each other | Both boxes were within the near distance, neither was more than 1.5 times as tall as the other, for the near time | Both tracks |

| Threshold | Standard value | Range |
| --- | --- | --- |
| Longest break | 2 seconds | 0.1 to 30 |
| Settle time | 0.5 seconds | 0 to 10 |
| Time away before a return | 3 seconds | 0 to 3,600 |
| Travel distance | 0.15 of the picture's width or height | 0.02 to 1 |
| Near distance | 1 average box height | 0.1 to 5 |
| Time near | 2 seconds | 0 to 600 |

The standard values are starting points chosen for this app. They were not tuned on real footage.

## When a track is lost or hidden

| What happened | What is listed |
| --- | --- |
| Hidden for no longer than the longest break | The visit continues and records how many samples were missed |
| Lost for longer | The visit ends as **lost**, with no exit. If the track is found again inside, a new visit starts as **first seen inside**, with no entry |
| No picture was checked for longer than the longest break | The visit ends as **not checked**, and that time is striped as not measured |
| The track gets a new number | It counts as another track. It is never a return |

Direction is never joined across a break either.

## Limits

- Patterns are arithmetic on boxes. They do not show why anyone moved, waited or came
  back, or who they are.
- Returns are undercounted, because a person who is lost usually gets a new number.
  After people overlap, a number can also continue on the other person.
- **Near means close in the picture, not in the room.** It does not show that people
  know each other or interacted.
- A box that loses its legs behind furniture moves its center up. This can look like
  movement toward the top of the picture or cross an area's edge.
- Time in an area can differ slightly from a rule's own dwell time, because the settle
  time and breaks are handled as described above.
- People are not compared at moments with more than 50 in view. The list stops at 2,500
  patterns. Time after either limit is marked not measured.

Accuracy on real footage is unmeasured, and field acceptance stays on **HOLD**.

## Saved record

The timeline download (`intelligent-dvr.context-timeline.v3`) has a `patterns` field with
the method, every threshold, the definitions and the areas used. Each pattern entry
names the entries it came from in `refs`.

Checks: `node --test tests/patterns.test.mjs` covers hand-checked cases, including a
brief occlusion, a lost track and a sampling gap.
`tests/analysis-browser/patterns.spec.mjs` runs the whole path on a generated video.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/patterns.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
