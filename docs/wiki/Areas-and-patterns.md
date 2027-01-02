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
| Object arrives with a person and stays | An object's track began with a person box beside it, and no earlier picture that showed its place, as far back as the time set, had a box of that kind there. Boxes at its place just before the tracker gave it a number count as its own first pictures. Later it stood still in view with no person beside it for the time set | The object's track and the person's |
| Object gone after being beside a person | An object stood still with no person beside it for the time set. Later its track ended beside a person, and afterwards its place was in view, without a box of that kind, for the time set | The object's track and the person's |
| Vehicle stops and later moves | A car, truck, bus, motorcycle or bicycle track stood still for the stop time, then moved more than twice the standing-still distance. It says whether the vehicle was seen arriving first | The vehicle's track |

The last three need **This camera does not move or zoom**, because "standing still" and
"its place" are positions in the picture. "Beside" means the boxes touch, or their
centers are within the beside distance. An object is any tracked class that is not a
person or a vehicle.

These describe what was seen. They never say an object was left behind on purpose,
forgotten, taken or stolen, whose it is, or who put it there.

| Threshold | Standard value | Range |
| --- | --- | --- |
| Longest break | 2 seconds | 0.1 to 30 |
| Settle time | 0.5 seconds | 0 to 10 |
| Time away before a return | 3 seconds | 0 to 3,600 |
| Travel distance | 0.15 of the picture's width or height | 0.02 to 1 |
| Near distance | 1 average box height | 0.1 to 5 |
| Time near | 2 seconds | 0 to 600 |
| Beside distance | 1 of the person's box heights | 0.1 to 5 |
| Time with nobody beside it | 10 seconds | 1 to 3,600 |
| Standing still | 0.03 of the picture | 0.005 to 0.5 |
| Vehicle stop | 10 seconds | 1 to 3,600 |

The standard values are starting points chosen for this app. They were not tuned on real footage.

## When a track is lost or hidden

| What happened | What is listed |
| --- | --- |
| Hidden for no longer than the longest break | The visit continues and records how many samples were missed |
| Lost for longer | The visit ends as **lost**, with no exit. If the track is found again inside, a new visit starts as **first seen inside**, with no entry |
| No picture was checked for longer than the longest break | The visit ends as **not checked**, and that time is striped as not measured |
| The track gets a new number | It counts as another track. It is never a return |

Direction is never joined across a break either.

### Objects and vehicles

| What happened | What is listed |
| --- | --- |
| Someone walks in front of an object for a moment | Nothing new. A box missing for up to the longest break is the same track |
| An object's box is lost and found with a new number | No arrival and no departure: a box of that kind was at that place before, and is there after |
| A person stays standing over the place where an object was | Nothing. The place must be back in view before anything is said |
| An object's box flickers, and comes back with a new number while someone walks by | No arrival: a box of that kind was at that place within the time set before |
| The detector gives two boxes where it gave one | No arrival and no departure: each new box overlaps the place of the old one |
| The tracker numbers an object a moment after it first shows it | Its arrival is the first picture that showed it, not the first with a number |
| A person stands in front of an object, and it is gone when they leave | Listed as gone from its place, once the place has been in view without it for the time set |
| The recording ends before the place has been in view for the time set | Nothing |
| An object was in the first picture | It is never listed as arriving with anyone |
| The picture shifted ([picture health](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Picture-health)) | Standing still and places are not compared across the shift |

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

The timeline download (`intelligent-dvr.context-timeline.v10`) has a `patterns` field with
the method, every threshold, the definitions and the areas used. Each pattern entry
names the entries it came from in `refs`.

Checks: `node --test tests/patterns.test.mjs` covers hand-checked cases, including a
brief occlusion, a lost track and a sampling gap.
`tests/analysis-browser/patterns.spec.mjs` runs the whole path on a generated video.

Objects and vehicles: `node --test tests/object-events.test.mjs` has twelve hand-checked
cases, including a flickering box, a box that splits in two, a tracker that numbers a box
late and a person standing in front of an object.
`tests/analysis-browser/objects-vehicles.spec.mjs` runs a drawn 90-second yard through the
real analyzer with a three-class test detector (person, backpack, car). A bag arrives
with a person and stays, a second person stands in front of it, a car stops and drives
off, and the bag leaves with the first person. Each event appears once on the timeline,
in chapters and key moments, in search and in the printed report, and no line says why,
whose, or that anything was taken or left behind. These are drawn blocks. They check the
written rules, not how well a real detector finds bags or cars.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/patterns.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
