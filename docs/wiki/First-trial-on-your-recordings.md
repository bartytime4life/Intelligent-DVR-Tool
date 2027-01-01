# A first check on your own recordings

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Whole recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings) · [Find and ask](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask)

Every test in this project runs on generated pictures. This page is how you find out,
on a recording of your own, how often the timeline is right. You watch a sample of
moments and mark each one. The app counts your marks. The recording and the worksheet
stay on this computer.

## Which recordings to choose

Pick **three**, each 10 to 30 minutes, from a camera you know well:

1. **A busy one**: people or vehicles come and go several times.
2. **A quiet one**: long stretches where nothing happens. This is where misses show.
3. **A hard one**: dusk or night, rain, glare, or people far from the camera.

Use recordings you are allowed to review. Do not pick a clip because the result looked
good. If you draw areas or tick **This camera does not move or zoom**, do it before you
start, because those entries are sampled too.

## How to do it

1. Analyze the recording in **Recognition** and keep the original open beside the result.
2. Under the timeline, find **Check this timeline against the video**.
3. Leave the sample sizes as they are (10 of each kind of entry, 10 quiet stretches,
   5 unmeasured stretches) or change them, then press **Start a check**.
4. For each item the video jumps to the moment and the app asks one question. Play a few
   seconds either side, then press **Right**, **Wrong** or **Unclear**.
   Use **Unclear** when the video does not settle it. Add a note if it helps.
5. Press **Download worksheet and counts** when you finish. You can stop and come back:
   the worksheet is kept in this browser for that recording until you remove it.

## Read the three together

When you have a worksheet for each recording:

1. Open **Recognition**, choose **Open saved results**, and find **Combine checks of
   several recordings**.
2. Choose **Open trial worksheets** and select the downloaded worksheets together (2 to 12,
   one for each recording).
3. Give each recording a label, such as **day**, **night** or **rain**.
4. Read **Counts across these recordings**. Kinds with the most wrong and unclear marks
   come first, each with its counts for every label.
5. Choose **Download combined report** to keep it (`intelligent-dvr.trial-set-report.v1`).

A range appears only when a kind has 30 clear marks across the recordings. A label gets a
range of its own only when it has 30 clear marks too. Below that you get counts.

### What another setting would have listed

Under the counts, pick one setting (**Time near** or **Vehicle stop**) and type values to
compare. For each value the app re-counts the entries you sampled and marked: how many
would still be listed, and how many of those you marked right and wrong.

This is a guide to what to try next, not a result. It uses only entries you sampled. It
cannot say what a lower setting would add, because entries that were never listed were
never sampled. To know, change the setting, analyze again and check a new sample.

## How long it takes

About 20 to 30 seconds per item. A recording with people, one area and the default
sample sizes gives roughly 50 to 70 items, so **20 to 35 minutes per recording**, and
about an hour and a half for all three. Combining the three worksheets takes about five
minutes more. Three recordings and one afternoon are all it needs.

## What the three kinds of item tell you

| Item | Question | What a "wrong" counts |
|---|---|---|
| A timeline entry | Did this really happen here? | Something listed that was not there |
| A quiet stretch (up to 10 seconds where nothing was found) | Is the picture really free of people and objects? | Something there that was not listed: a miss |
| An unmeasured stretch | Was it also free of people and objects? | Not an error. It shows what unmeasured time may hold |

## Reading the counts

Each line gives counts and the sample size, such as "7 right, 1 wrong, 1 unclear
(9 of 10 sampled items marked)". Below 30 clear marks for a kind, the app gives counts
only. From 30, it adds a range for entries like these **in this recording**.

The app never calls these numbers accuracy. They come from one recording, a small
sample and one person's marks. They tell you where to look next, such as a kind of entry
that is often wrong at night. They do not show how the system performs in general, and
field acceptance stays on HOLD.

## What is kept, and where

The worksheet holds times, entry labels, your marks and your notes. It holds no
picture and no video. It is stored in this browser under the recording's fingerprint
and in the file you download (`intelligent-dvr.trial-worksheet.v1`). Nothing is
uploaded. **Remove worksheet** deletes it from this browser.

## Limits

- The sample is drawn by chance. A second check of the same recording draws other items.
- A worksheet holds at most 400 items. Sample sizes that would draw more are refused, so a worksheet is never cut short.
- A worksheet belongs to the analysis it was drawn from. If you analyze the recording again, the page says so; remove
  the worksheet and start a new check for the new timeline.
- Lip-reading guesses are never sampled.
- A live timeline has no recording to check against, so it has no check.
- The combined report reads worksheets only. It never opens a recording, and the worksheets stay on this computer.
- The kit itself has only been run on generated recordings.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/first-trial.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
