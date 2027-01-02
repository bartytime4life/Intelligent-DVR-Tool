# The clock printed on the picture

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Several cameras](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Several-cameras) · [Whole recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings)

Most recorders print the date and time on the picture. **Read the printed clock** reads it from
one recording you have analyzed. After you check it, the timeline shows real times beside
recording times, lists where the clock jumps or stands still, and can line up several cameras.
It runs on this computer, only when you press the button.

## Use it

1. Analyze a recording in **Recognition**, or open a [whole recording](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings) you
   analyzed in parts. Under the timeline, find **Printed clock** and press **Read the printed clock**.
2. If the date can be read two ways, such as 02/03/2027, choose how your recorder writes dates.
   The app asks. It does not guess.
3. Compare the small pictures with what was read from them. Press **Yes, these times are right**,
   or **No, show where the clock is** and mark the area that holds the date and time.
4. Real times now appear at the current moment, in the entries, and in
   [chapters and key moments](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Chapters-and-key-moments). Ask `when did the clock jump` under
   [Find and ask](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask).

Nothing is used before you confirm it. **Save timeline file** keeps the readings and your
confirmation, but not the small pictures. **Remove from timeline** takes it away again.

## Line up several cameras

Confirm the printed clock on each recording and save each timeline. Open them together under
[Several cameras, one period](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Several-cameras). The offsets are then proposed from the printed
clocks, and you confirm them there. This works only as well as the recorders' clocks agree: two
recorders set a minute apart give an offset that is a minute wrong.

## Install the text reader

The reader is an optional download of about 15 MB. In the folder of the app, using its own Python:

    python -m edge.prepare_clock --config local-analysis/catalog.json --download

Use the `catalog.json` your app starts with, then restart the app. The file comes from the Python
package index and is checked against its known fingerprint. Only its two model files are kept, in
a folder named `clock` beside the catalog, and nothing in it is run as a program. If you already
have the file, use `--from-file FILE` in place of `--download`. To remove the reader, delete the
`clock` folder.

The models are PP-OCRv4 mobile text detection and recognition from PaddleOCR, as packaged by
RapidOCR 1.4.4, both under Apache-2.0. The OpenCV that the app already has runs them. They were run
on Linux only.

## How it is decided

| Item | Rule |
| --- | --- |
| Where the clock is | Eight pictures spread over the recording are searched for a printed time such as 12:04:58, and the nearest date when it is printed apart |
| How often it is read | Once a second, or 600 times over a longer recording |
| Times in between | Worked out from the recording's own times while readings on both sides agree, to within about a second |
| Jump | The clock moved more than two seconds further, or less far, than the recording did, and at least two readings after it agree. In longer recordings each jump is then looked at more closely, for the first 40 or so |
| Standing still | The same time is shown for at least three seconds while the recording goes on |
| Misread | One reading that fits neither side is left out |

A recorder that saves only movement leaves a jump at every pause. A jump can also mean that
somebody set the clock, or that daylight saving time changed. The app cannot tell which.

## Limits

- The clock needs hours, minutes and seconds. A clock without seconds is not read.
- Dates can be numbers or English month names. Without a date, the time of day is shown and no
  offset is proposed for other cameras.
- A digit can be misread the same way all through a recording. That is why you compare the pictures.
- The recorder's own clock can be wrong. No time zone is known or assumed.
- Other printed text, such as the camera's name, is not kept unless it touches the clock's line.
- Checks used drawn overlays in five common layouts. Accuracy on your recordings is unmeasured,
  and field acceptance stays on **HOLD**.

## Saved record

The service returns `intelligent-dvr.printed-clock.v1`: the recording's fingerprint, where the
clock is, each reading with its time and score, and up to three small pictures of the clock. The
timeline download (`intelligent-dvr.context-timeline.v10`) has a `printed_clock` field with the
confirmed segments, jumps and stops. A [saved timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask) keeps the record under
`printed_clock` and checks it again when it opens.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/printed-clock.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
