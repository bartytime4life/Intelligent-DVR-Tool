# Context timeline: one account of a recording

[Guide index](README.md) · [Recognition](recording-recognition.md) · [Kinescope movement](kinescope.md) · [Data contracts](engineering/contracts.md)

The Context timeline sits under the video in **Recognition**. It joins the results
the app already has for one recording: people and objects, rule observations,
mouth movement, raised wrists, and posture. It runs no model of its own. A camera with
live AI gets a [live timeline](live-timeline.md) in the same format.

## Use it

1. [Analyze a recording](recording-workflow.md) or open saved results, then match
   the original file. The timeline appears straight away.
2. To add a row for each tracked person, choose **Measure movement for … person tracks**
   ([guide](person-movement.md)). For mouth movement, use **Measure movement** or attach
   an export under [Kinescope Intelligence](kinescope.md). That covers one person in
   clips up to 12 seconds.
3. To add areas and change what counts as an entry, a return or being near, use
   **Areas and patterns** ([guide](patterns.md)).
4. Read the **Summary**. Every sentence has a **Show** button that opens the video
   at the entry behind it. **List all** shows every entry the sentence rests on.
5. Check **At 0:07.0** to see what each source found at the moment on screen.
   **Chapters** and **Key moments** under the summary are described in [Chapters and key moments](chapters.md).
   **Find and ask** and **Save timeline file** are described in [Find and ask](find-and-ask.md).
   **Check this timeline against the video** is described in [A first check on your own recordings](first-trial.md).
   **Zoom in** narrows the rows to the time around that moment, down to five seconds.
6. Choose **Download timeline JSON** to keep the record. It contains no video,
   but movement and review decisions are private information.

Movement measured from a different file is refused. Clearing the movement data
returns those rows to not measured.

## "Not measured" and "Nothing found" are different

| Reading | Meaning |
| --- | --- |
| Colored bar | The source reported something during this time |
| Dark row, **Nothing found** | The source was working and reported nothing. Something may still have been missed |
| Striped row, **Not measured** | The source did not cover this time. It says nothing about what happened |

People and objects become not measured after an analysis stops early, for example
at the 6,000-frame limit. Movement is not measured wherever the needed body or face
points were not visible. Direction and sitting or standing changes also need a
[declared fixed camera](kinescope.md#body-movement-review).

## How entries are made

- A **track** runs from the first to the last sample that shows its number.
  Samples where the box was lost stay as gaps inside the entry.
- Results without tracks are listed as **sightings**: consecutive samples with the
  same class at a score of 0.50 or more. The display score slider does not change
  the timeline.
- A **rule** entry sits at the sample that met the rule. It shows a confirm or
  dismiss decision when the same observation is in this browser's Events queue.
- **Movement** entries use the existing [Kinescope intervals](kinescope.md),
  measured 12 times a second. They open at the nearest analyzed sample within 0.25
  seconds. Otherwise the player opens at the entry's own time, without boxes.
- The summary uses fixed sentences. No language model writes it. Each sentence is
  checked in tests to name at least one entry.

## Limits

A track is not a person. Each **Person #…** row follows one track number, which can move
to somebody else after people overlap. Movement measured under Kinescope Intelligence is
not linked to a track. Mouth movement does
not show that anyone spoke. [Speech and sound](sound.md) appears only after you ask for
it, and no voice is tied to a track. The record contains no lip-reading guess, joint positions,
emotion, intent or identity. Times are estimates unless the recording has a
verified source clock. Recognition and movement accuracy remain unmeasured, and
field acceptance stays on **HOLD**.

## File format

The download uses schema `intelligent-dvr.context-timeline.v10` and method
`joined-results-v1`. It is an unsigned summary and cannot be imported.

| Field | Contents |
| --- | --- |
| `source`, `analysis`, `movement` | Recording fingerprint, model and rules fingerprints, sampling, and whether movement was attached. `movement.measured_on_copy_sha256` appears when it was measured on a [playable copy](recording-formats.md#make-a-playable-copy) |
| `people`, `channels` | How the movement of each track was measured, if it was, and the rows in this record. New in v2 |
| `patterns` | Method, thresholds, definitions and areas behind the [patterns](patterns.md), or null. New in v3 |
| `source.kind`, `live` | `recording` or `live`, and the sessions and gaps of a [live timeline](live-timeline.md). New in v4 |
| `whole` | For a [recording analyzed in parts](whole-recordings.md): its parts, gaps, breaks in track numbers and how numbers were linked; `source.kind` is then `recording-in-parts`. Null otherwise. New in v5 |
| `picture_health` | Method, thresholds and definitions behind [picture health](picture-health.md), or null. The `patterns` method is `track-geometry-v2`, which adds objects with people and vehicles stopping. New in v6 |
| `people.in_parts` | For a [full analysis](full-analysis.md) of a recording in parts: how many parts had movement measured, the budget, each stretch left out with its reason and person tracks, and tracks without a row. New in v7 |
| `sound` | Method, definitions, models and state behind [speech and sound](sound.md), or null. Its entries are on the `speech`, `sounds` and `loud` rows. New in v9 |
| `printed_clock` | The [clock printed on the picture](printed-clock.md) once a person confirmed it: segments, jumps, stops and the date order, or null. Its entries are on the `clock` row. New in v10 |
| `live.thinned`, `live.keep_seconds`, `live.limits`, `live.recording`, `live.saved_at` | For a [live timeline](live-timeline.md): which older stretch was thinned and how far apart its samples are, how long and how much is kept, that no recording is behind it, and when it was saved if it was opened from a file. New in v8 |
| `time` | Length, whether the full length is known, clock basis and sampling interval |
| `coverage` | Measured and unmeasured seconds for each source |
| `entries` | Ordered findings, followed by `measured` and `not-measured` intervals |
| `summary` | Each sentence with the `refs` of its entries |
| `limits` | The limits that apply to this record |

The list holds at most 5,000 entries. If flickering sightings exceed that, the later
ones are left out and that time is marked not measured.

Checks: `node --test tests/context-timeline.test.mjs` and
`tests/browser/context-timeline.spec.mjs`. Both use generated inputs.
