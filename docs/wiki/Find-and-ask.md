# Find and ask, and saving a timeline

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Chapters and key moments](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Chapters-and-key-moments) · [Areas and patterns](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Areas-and-patterns)

**Find and ask** searches the entries of a [context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) and
answers simple questions about them. It works by fixed rules. No AI model reads your
question or writes the answer, nothing leaves this computer, and every answer lists
the entries it rests on.

## Use it

1. Open a result in **Recognition**. **Find and ask** is under the key moments.
2. Type a search or a question and press **Find** (or Enter).
3. Read the answer. **Read as** shows how your words were understood.
4. Under the answer, click any entry to open the video at that moment.

If you would rather not type, open **Search with filters instead** and choose the kind,
area, track number, time range and length yourself.

## What you can type

| You want | Examples |
|---|---|
| A kind of entry | `entries into Door`, `exits`, `returns`, `rule observations`, `people near each other`, `not measured` |
| An area, by its own name | `time in Door`, `cars in Loading bay` |
| A track | `track #3`, `person 4 moving left` |
| A time range | `after 2:00`, `before 90 seconds`, `between 1:00 and 2:30`, `in the first 5 minutes` |
| A length | `stays longer than 30 seconds`, `time in Door under 1 minute` |
| A count or a total | `how many people`, `how long was track 1 in Door` |
| First, last, longest | `when was track #3 first seen`, `last exit`, `longest stay in Door` |
| One moment | `what happened at 1:30` |
| The [printed clock](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Printed-clock), once confirmed | `when did the clock jump` |
| Something heard, after [listening](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Speech-and-sound) | `when was delivery said`, `did anyone say "back door"`, `was an alarm heard`, `sudden loud moments` |

You can combine them: `entries into Door after 2:00`. Times compare the moment an entry
starts. "Stays" means both time in view and time in an area.

## The four kinds of reply

| Reply | Meaning |
|---|---|
| **Answer** | What the entries say, with the entries listed. "None found" is an answer too; it lists where the timeline looked, and adds that not finding something does not show it was absent. |
| **Not measured** | The timeline did not look at what you asked, or not at that time. It says why when a reason is known, for example that no area is set or that the camera was not declared fixed. This is never reported as "none". |
| **Outside what was measured** | You asked for something no measurement here can show: why someone did something, how they felt, who they are, who was speaking, their health, or whether anything was suspicious or wrong. |
| **Not understood** | Part of what you typed could not be read. Nothing is guessed. The reply names the words it could not read, and the classes and areas this timeline has. |

A count of tracks is not a count of people. One person can have several track numbers,
and a track number is never an identity.

## Save a timeline and open it again

**Save timeline file** (beside **Download timeline JSON**) writes one file with the
analysis results, your areas and thresholds, any movement measured for each person, and
anything heard, including the words, and the [printed clock](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Printed-clock) with your
confirmation.
It holds no video and no stills.

To open it again:

1. In **Recognition**, choose **Open recognition results** and pick the saved file.
2. Choose **Match original recording** and pick the same video file.

The recording's fingerprint is checked before anything from the video is shown. A
different recording is refused, and the timeline stays unmatched until the right file
is chosen. Everything in the saved file is checked again when it opens. Areas or
thresholds that are not valid are left out with a note.

A saved timeline can be up to 64 MiB. Movement is left out if it would not fit, and
the page says so. A live timeline cannot be saved this way, because it has no recording
to reopen with.

`Download timeline JSON` is different: it is the finished list of entries, for reading
elsewhere. It cannot be opened again in the app.

## The saved file

`intelligent-dvr.saved-timeline.v1`

| Field | Meaning |
|---|---|
| `recording.sha256`, `recording.name` | Fingerprint and name of the recording it belongs to |
| `kind` | `recording`, or `recording-in-parts` for a [whole recording](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings) |
| `review` | The analysis results, `intelligent-dvr.recognition-review.v1` (for `recording`) |
| `whole.manifest`, `whole.parts[]` | The run and each part's results (for `recording-in-parts`) |
| `patterns` | `areas`, `settings`, `fixed_camera` |
| `movement` | Movement of each person, `intelligent-dvr.movement.v1`, or `null` |
| `qualification` | Always `HOLD` |

Questions and answers are not saved. The grammar is `fixed-grammar-v1`.

## What is not proven

- Every search and question type is checked against a hand-checked generated record.
  That shows the rules count correctly. It says nothing about whether the entries
  themselves are right on real footage.
- The grammar is small and English only. It refuses what it cannot read, which will
  sometimes include a reasonable question worded another way.
- Whether people find the wording of questions and replies clear has not been tested
  with anyone.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/find-and-ask.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
