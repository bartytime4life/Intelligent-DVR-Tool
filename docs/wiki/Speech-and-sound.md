# Speech and sound in a recording

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline) · [Find and ask](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask) · [Whole recordings](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings)

**Listen to this recording** reads the sound track of one recording you have analyzed and
adds three rows to its timeline: **Speech** with its words, **Sounds** such as an alarm or a
dog barking, and **Sudden loud moments**. It runs on this computer, only when you press the
button. No sound or text is sent anywhere.

## Before you listen

Recording or transcribing a conversation can need the consent of the people in it, even on
your own property, and the rules differ from place to place. Use this only on recordings you
are allowed to use this way. Live cameras and the LAN recorder keep no sound.

## Use it

1. Analyze a recording in **Recognition**, or open a [whole recording](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Whole-recordings)
   you analyzed in parts. A long recording is listened to in one go, for up to an hour of work.
2. Under the timeline, find **Sound** and press **Listen to this recording**.
3. Press **Stop and keep what was heard** at any time. The rest reads "not measured".
4. Click a sentence, a key moment or an entry to hear it in the video.
5. Ask for it: `when was delivery said`, `did anyone say "back door"`, `was an alarm heard`,
   `what was heard at 1:30`. See [Find and ask](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask).

**Save timeline file** keeps the result, including the words. Anyone you give that file to can
read them. **Remove from timeline** takes the sound rows away again.

## Install the speech and sound models

Sudden loud moments need nothing extra. Speech and sounds need an optional download of about
320 MB, which becomes 190 MB on disk. In the folder of the app, using its own Python:

    python -m pip install --require-hashes -r edge/requirements-sound.txt
    python -m edge.prepare_sound --config local-analysis/catalog.json --download

Use the `catalog.json` your app starts with. The files come from the sherpa-onnx project on
GitHub, each is checked against its known fingerprint, and they go in a folder named `sound`
beside the catalog. Then restart the app. If you already have the three files, use
`--from-folder FOLDER` in place of `--download`. To remove the models, delete the `sound`
folder.

The runtime is pinned for Python 3.12 on 64-bit Windows, Linux and Apple silicon Macs. It was
run on Linux only.

| Part | Model | License |
| --- | --- | --- |
| Finds speech | Silero VAD | MIT |
| Writes the words | OpenAI Whisper base.en, 8-bit | Apache-2.0 |
| Names sounds, and confirms speech | Zipformer small audio tagging, 8-bit | Apache-2.0 |
| Runs them | sherpa-onnx 2.0.4, on the processor | Apache-2.0 |

## How each is decided

| Row | It is listed when |
| --- | --- |
| Speech | The speech finder fires and the sound model also scores it as speech. This keeps cats, sirens and whistles out. Words that are only a noise note, or one phrase repeated, are dropped and the entry reads "Words not clear" |
| Sounds | The sound model scores one of the listed sounds at 0.4 or more in a four-second piece |
| Sudden loud moments | The level rises at least 25 decibels above the middle level of the ten seconds before it, and reaches at least −30 decibels of full scale |

Listed sounds: alarm, siren, dog barking, glass, shouting, vehicle horn, bang or thud, knock or
doorbell, baby crying. Nothing else the model can name is shown.

## What "not measured" means here

| You see | Meaning |
| --- | --- |
| This recording has no sound track | The file holds only pictures. Many DVRs record this way |
| The sound track carries no signal | The track is all zeros for at least two seconds. The microphone may be off or unplugged |
| The sound track does not cover this time | The sound starts late, ends early or has a hole |
| Listening was stopped, or reached its time limit | Everything after that point was not listened to |
| The speech and sound models are not installed | Only loudness was measured |

None of these is reported as "nothing was heard".

## Limits

- The words are a machine's guess, in **English only**. It can miss speech, mishear it, or
  write words nobody said, above all with distance, noise or several people talking. Other
  languages come out as wrong English. Listen before you rely on a word.
- **Nobody is named as the speaker.** Speech heard while a person is in view does not show that
  this person spoke. The microphone also picks up people who are out of view.
- A listed sound is the closest match. A television or a phone can sound like the real thing.
  Its time can be about two seconds early or late. "Bang or thud" does not say what it was.
- A sudden loud moment says nothing about its cause. Somebody starting to talk beside the
  microphone can be one. The first three seconds have nothing before them to compare with.
- Only the first sound track of a file is read.
- This has nothing to do with the experimental [lip-reading guesses](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Lip-reading-test).
  Those stay hidden, and out of every summary, search and report.
- Checks used generated recordings, and one public speech clip and one alarm clip with the real
  models. Accuracy on your recordings is unmeasured, and field acceptance stays on **HOLD**.

## Saved record

The service returns `intelligent-dvr.sound.v1`: the recording's fingerprint, the sound track's
format, the stretches that were listened to and that carried no signal, and what was found. The
timeline download (`intelligent-dvr.context-timeline.v10`) has a `sound` field with the method,
definitions and models. A [saved timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Find-and-ask) keeps the record under `sound`, and
checks it again when it opens.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/sound.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
