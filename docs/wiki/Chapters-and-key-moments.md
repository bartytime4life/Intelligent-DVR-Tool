# Chapters, key moments and the printed report

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Whole recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings) · [Areas and patterns](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Areas-and-patterns)

The [context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) lists everything that was found. Chapters
divide that list into stretches you can read at a glance, and key moments pick out the
times worth opening first. Both are made by fixed rules from entries the timeline already
has. No model writes them, nothing is sent anywhere, and every chapter and key moment
names the entries it rests on.

## Use it

1. Open a result in **Recognition** as usual. **Chapters** and **Key moments** appear
   under the timeline's summary.
2. Click a chapter or a key moment to open the video at that time. On the right of each
   one, **entries** lists the timeline entries it rests on.
3. Press **Add stills from the recording** to put a small picture on each key moment.
   This needs the original recording matched in the player.
4. Press **Print report** for a plain black-on-white report: the summary, the chapters,
   the key moments with their stills, and the limits. Use your browser's own
   "Save as PDF" if you want a file.
5. **Download chapters JSON** saves the chapters and key moments without pictures.

A live camera's timeline has chapters and key moments too. It has no recording behind
it, so there is nothing to open, no stills and no printed report.

## How a chapter is decided

| Chapter | Rule |
|---|---|
| **“person” in view** (or other classes) | At least one box was found. The chapter continues across up to 10 seconds with nothing found, or three sample intervals if that is longer. Its line says how many tracks of each class there were and the most at once, and counts rule observations, entries and returns to an area, and people near each other. |
| **Nothing found** | The pictures were checked and no box was found. This does not show that nobody was there. |
| **Not measured** | The analysis did not look at this time, with the reason when one is known. A chapter is never joined across it. |

A recording has at most 200 chapters. When there would be more, the quiet time a chapter
may continue across is doubled until they fit, and the report states the value used.

## How a key moment is chosen

In this order, up to 40 in all:

1. each time a rule was met;
2. the first time the most boxes were in view at once, when that is two or more;
3. each entry into an area, return to an area, and start of people being near each other;
4. the first thing to come into view in each chapter;
5. each start of time that was not measured.

When the list is full the later kinds are left out first, and the page says how many.
A key moment is not a judgement that the moment matters. It never says why anything
happened, and it never names a person: a track number is not an identity.

## Where stills are kept

A still is drawn from the recording file this browser already holds, at most 320 pixels
wide. Stills are kept in the open page only.

- They are not saved in browser storage, so they are gone when you reload or open
  another recording.
- They are not in the report JSON or the timeline JSON.
- They are never uploaded. The app refuses to make a still from anything but the local
  recording open in the player.

The printed report contains the stills. Paper or a PDF you save from the print dialog
is yours to keep and protect like the recording itself.

## The report file

`intelligent-dvr.recording-report.v1`, method `fixed-rules-chapters-v1`.

| Field | Meaning |
|---|---|
| `source`, `timeline_schema`, `extent_seconds` | The timeline this was made from |
| `settings` | Quiet seconds used, and both list limits |
| `chapters[]` | `id`, `kind` (`activity`, `quiet`, `not-measured`), `start`, `end`, `title`, `detail`, `refs` (timeline entry ids), `sample` |
| `key_moments[]` | `id`, `kind` (`rule`, `most`, `pattern`, `arrival`, `gap`), `seconds`, `sample`, `title`, `refs`, `chapter` |
| `key_moments_omitted` | How many lower-ranked moments did not fit |
| `summary`, `limits` | The timeline's sentences and limits, with the chapter rules added |
| `qualification` | Always `HOLD`: review required, accuracy unmeasured |

## What is not proven

- Checked on drawn recordings only. That shows the rules run as written. It does not
  show that chapters or key moments are right, or useful, on real footage.
- Stills were checked in Chromium on Linux with H.264 video. A recording your browser
  cannot play gets stills only through its [playable copy](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-formats).
- Printing was checked by rendering to PDF in Chromium. No physical printer was used.
- Speech guesses from the lip-reading test never reach a timeline, so they cannot reach
  chapters, key moments or the report.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/chapters.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
