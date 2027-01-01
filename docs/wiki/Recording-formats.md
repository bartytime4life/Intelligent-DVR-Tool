# Recording formats

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Recognition](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recognition-details) · [Local analysis](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Local-analysis-service) · [Recording coverage](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-coverage)

Which video files can be analyzed, which can be shown in the browser, and what to do
with the rest. If you can choose when exporting from a DVR, choose **MP4 with H.264**:
it is analyzed, checked for completeness and plays in most browsers.

## What happens to each format

Every row below is tested with a small generated file
([test](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/tests/test_recording_formats.py)). "Before" is the behavior up to this
change. These files prove that the software handles the format. They do not show that
any DVR model's exports work, or how accurate detection is.

| Recording | Before | Now | Picture in the browser |
| --- | --- | --- | --- |
| H.264 in MP4, MOV or MKV | Analyzed | Analyzed | Plays in most browsers; otherwise make a playable copy |
| H.264, Motion JPEG or MPEG-4 in AVI | Analyzed | Analyzed | Make a playable copy |
| VP8 or VP9 in WebM | Analyzed | Analyzed | Plays |
| H.265 (HEVC) in MP4 or MKV, including 10-bit | Analyzed, but most browsers showed only an error | Analyzed | Make a playable copy where the browser lacks H.265 |
| H.264, H.265 or MPEG-2 in a transport stream (`.ts`, `.m2ts`, `.mts`) | Not listed | Analyzed; marked partial because the file holds no length to check | Make a playable copy |
| MP4 with a variable frame rate and reordered pictures | Could be refused as incomplete | Analyzed with each picture's own time | As above |
| Video stored sideways with a rotation mark | Refused as mismatched | Analyzed upright | As above |
| AV1 | Linux: refused, no next step. Windows and Mac: analyzed | Linux: refused; export as H.264 or H.265. Windows and Mac: analyzed, because their video package includes an AV1 reader | Plays in most browsers; otherwise make a playable copy |
| Damaged `.ts` with lost packets | Not listed | Refused; keep the original and export again | Not applicable |
| Raw video (`.h264`, `.h265`, `.264`, `.265`) | Silently missing from the list | Listed with the reason: it has no frame times, so export as MP4 or `.ts` | Not applicable |
| Maker-only files (`.dav`, `.bvr`) | Silently missing from the list | Listed with the reason: export with the maker's player | Not applicable |
| `.mpg`, `.mpeg`, `.ps`, `.wmv`, `.asf`, `.flv` | Silently missing from the list | Listed with the reason: export as MP4 or `.ts` | Not applicable |
| A maker-only file named `.mp4` | Refused as not a video | Refused; explains that some DVRs do this and how to export again | Not applicable |

Interlaced video is analyzed as stored, without removing its comb lines. Changing
resolution part-way through a file is refused. The limits for every format are
512 MiB, 4K and 6,000 frames; 6,000 frames is about 3 minutes 20 seconds at 30 frames
a second.

### Why transport streams say "partial"

MP4 and AVI files state how many pictures or how many seconds they hold, so the
analyzer can check that it read them all. A transport stream states neither. Every
packet that was read is still checked, but a recording cut short looks the same as a
complete one. The result therefore says **recording completeness unverified**. The
last picture is assumed to last as long as the one before it.

## Make a playable copy

Analysis reads the original file directly, so it never needs a converted file. Only the
picture on screen does.

1. Analyze the recording in **Recognition**, or open an analyzed backup.
2. If the browser cannot show it, **Make a playable copy** appears where the video
   would be. Nothing is converted until you press it.
3. The copy is made on this computer. You can cancel it, and opening another recording
   or leaving the page cancels it too. Only one is made at a time,
   and not while an analysis or the LAN recorder is running.
4. The video and its boxes appear. **Showing a playable copy** under the video has both
   fingerprints, and buttons to save the copy and its record.

The original is opened for reading only. Its fingerprint is checked before and after.
Detections, rules, reports and **Save analyzed recording** keep using the original.

The copy is VP9 in MP4, without sound. It keeps the original size and the exact time of
every picture, which is checked after writing. It is slightly compressed, so stills and
movement measured while it is showing come from the copy; a context timeline made that
way records the copy's fingerprint, and so do the movement and body measurement
downloads (`measuredOnCopySha256`, or the last CSV column). The copy is held in a private temporary folder until
another copy is made or the service stops. It can take up to ten minutes and 512 MiB.

If you opened saved results without the local service, analyze the file on this computer
first. The copy can then be made.

### Copy record

`intelligent-dvr.playback-copy.v1`, unsigned:

| Field | Meaning |
| --- | --- |
| `parent_sha256`, `parent` | Fingerprint, container, codec, pixel format and rotation of the original |
| `copy_sha256`, `copy_bytes` | The copy itself |
| `frames`, `complete`, `duration_seconds`, `width`, `height` | What the copy holds; `complete` is false when it stops at 6,000 frames |
| `timing` | `same-relative-pts`: each picture keeps its time from the first picture |
| `audio` | `not-copied` |
| `made_with` | Tool version, encoder and every encoder setting |

## For developers

[`edge/playback_copy.py`](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/edge/playback_copy.py) makes the copy in a bounded worker.
The service routes are `POST` and `GET` `/api/analysis/jobs/{id}/playback`, `POST`
`…/playback/cancel` and `GET` `…/playback/video`; backups use `/api/library/items/{id}/playback`.
The VP9 encoder is libvpx (BSD-3-Clause), already inside the pinned PyAV package. No
dependency was added.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/recording-formats.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
