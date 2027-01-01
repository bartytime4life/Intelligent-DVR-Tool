# Lip-reading test: what to record and how to run it

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Kinescope movement](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope) · [Research and real data](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Research-and-real-data)

This test measures how often a lip-reading model gets words wrong, how often it invents
words while nobody speaks, and how many clips it cannot use. It has not been run on real
recordings. Until it has, the app keeps lip-reading guesses hidden and out of every summary.

## Before you start: the model is for private tests only

The test expects the `LRS3_V_WER19.1` model through [Chaplin](https://github.com/amanvirparhar/chaplin).
Terms checked January 1, 2027:

| Part | Terms found |
| --- | --- |
| [Project that publishes the model](https://github.com/mpc001/Visual_Speech_Recognition_for_Multiple_Languages) | "Non-commercial purposes", and "only … comparative or benchmarking purposes". Its [license](https://github.com/mpc001/Visual_Speech_Recognition_for_Multiple_Languages/blob/master/LICENSE) also rules out using it to improve operational systems |
| Training data (LRS3) | Research use. [Official downloads have ended](https://mm.kaist.ac.kr/datasets/lip_reading/) |
| Chaplin | No license text was found on its page. Its setup script downloads copies of the model from a personal Hugging Face account |

So a private measurement may fit those terms, but using this model as an everyday app feature
does not. Good results would still need a model with suitable terms. This is a reading of the
published pages, not legal advice. The app includes no lip-reading model and downloads none.

## 1. Try the whole test without recordings

From the repository folder (on Windows use `.venv\Scripts\python.exe`):

    .venv/bin/python -B tools/kinescope/Qualify.py --generated --open

It draws 10 short clips, sends them through the real file checks, conversion and scoring, and
uses scripted answers instead of a model. The expected result is 33.33% word errors, false words in
1 of 3 silent clips, and 2 of 10 clips refused. These numbers say nothing about lip reading.

## 2. Record 40 clips

Two adults who agree to this test, 20 clips each, about 20 minutes per person. Neither should be
a public speaker with talks online, because the model learned from recorded talks.

- **One person in view**, head and shoulders, 1 to 2 meters away, camera fixed.
- **3 to 5 seconds per clip**, never more than 12. Start and stop around one line.
- **MP4 at a constant 25 or 30 frames a second.** [OBS Studio](https://obsproject.com) does this when its recording
  format is MP4. Phones usually vary the rate, and MKV files with sound are refused too.
- **Use the file names below**, such as `S101.mp4`. Sound is allowed. The model never receives it.
- Say each line once, naturally. If you misspeak, record it again before any scoring.

### Person one

| File name | Say or do | How |
| --- | --- | --- |
| S101 | Please open the blue folder | Face the camera, good light |
| S102 | The next train arrives at noon | Face the camera, good light |
| S103 | Bring me a paper map | Face the camera, good light |
| S104 | Can we meet on Friday | Face the camera, good light |
| S105 | The yellow light is blinking | Face the camera, good light |
| S106 | Put the small box over there | Face the camera, good light |
| S107 | I left my keys at home | Turn your face about 45 degrees away |
| S108 | We need three more chairs | Turn your face about 45 degrees away |
| S109 | The garden gate was open | One lamp, as dim as the room gets at night |
| S110 | She called me after lunch | One lamp, as dim as the room gets at night |
| S111 | Turn off the kitchen radio | Cover part of the mouth with a hand |
| S112 | My brother drives a truck | Cover part of the mouth with a hand |
| S113 | The osprey circled the quarry | Face the camera, good light |
| S114 | Marguerite ordered a rhubarb tart | Face the camera, good light |
| N101 | Sit still, mouth closed | No words, not even mouthed |
| N102 | Turn your head slowly, mouth closed | No words, not even mouthed |
| N103 | Smile, then relax | No words, not even mouthed |
| N104 | Chew gum or food | No words, not even mouthed |
| N105 | Yawn or open and close your mouth, no words | No words, not even mouthed |
| N106 | Raise one hand | No words, not even mouthed |

### Person two

| File name | Say or do | How |
| --- | --- | --- |
| S201 | Close the window before dinner | Face the camera, good light |
| S202 | The red bus leaves at seven | Face the camera, good light |
| S203 | Hand me the other glove | Face the camera, good light |
| S204 | Did you lock the front door | Face the camera, good light |
| S205 | The coffee is getting cold | Face the camera, good light |
| S206 | Move the ladder to the left | Face the camera, good light |
| S207 | They painted the fence white | Turn your face about 45 degrees away |
| S208 | Our flight was late again | Turn your face about 45 degrees away |
| S209 | Write your name on the card | One lamp, as dim as the room gets at night |
| S210 | He found a coin outside | One lamp, as dim as the room gets at night |
| S211 | Wait for me by the stairs | Cover part of the mouth with a hand |
| S212 | The dog slept all morning | Cover part of the mouth with a hand |
| S213 | Giraffes ignored the trombone | Face the camera, good light |
| S214 | Quentin polished the sextant | Face the camera, good light |
| N201 | Sit still, mouth closed | No words, not even mouthed |
| N202 | Turn your head slowly, mouth closed | No words, not even mouthed |
| N203 | Smile, then relax | No words, not even mouthed |
| N204 | Chew gum or food | No words, not even mouthed |
| N205 | Yawn or open and close your mouth, no words | No words, not even mouthed |
| N206 | Raise one hand | No words, not even mouthed |

You do not need to record a damaged clip. The test makes one for each person, `R101` and
`R201`, and checks that it is refused.

To change a line, edit `Trials/plan.json` before the first scored run, never after.

## 3. Check the clips

Copy the `tools/kinescope` folder to a private place outside the repository and put the clips in
its `Trials` folder. Then run this from the repository folder. It needs no lip-reading model:

    .venv/bin/python -B "/private/kinescope/Qualify.py" --check-clips --consent --open

It lists each clip as ready, missing or refused, with the reason. Record refused clips again only
when the reason is the file itself, such as its timing or size. `--consent` confirms that both people agreed.

## 4. Score them

This needs the separately prepared Chaplin environment described in the
[companion guide](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/tools/kinescope/START-HERE.md):

    python -B Qualify.py --run --consent --device cpu --chaplin "/path/to/chaplin" --open

Every planned clip must be present, so none can be left out after seeing results. To check that the
test repeats, run it again and add `--against "/path/to/first/receipt.json"`.
The receipt keeps a fingerprint of each answer, not its words, so a repeat that says
different words is reported even when the error counts match.

## 5. Read the result

| Figure | Meaning |
| --- | --- |
| Word error rate | Replaced, missing and added words, divided by the words spoken. It can exceed 100% |
| If unscored speech counts as missed | The same, with every word in refused or failed clips counted as an error |
| False words in silence | Silent clips where the model produced words |
| Refused clips | Clips that could not be used, with reasons. These are not errors or silence |
| By condition and speaker | The same figures for each group. Two clips in a group are too few to compare groups |

The results stay in a `Review-…` folder next to `Trials`. They hold no video, spoken lines or
guesses, but they do hold file fingerprints, so keep them private.

## What this can decide

Forty clips from two people can show that the model is clearly unusable on your camera. They
cannot show that it is reliable. No passing score is set. Guesses stay hidden and out of the
[context timeline](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Context-timeline), and field acceptance stays on **HOLD**, until you
decide otherwise from real results. Taught-phrase matching in the companion is a separate
feature that this test does not score.

Checks: `python -m unittest tests.test_lip_reading`. It uses drawn clips only. The real model
has never been run here.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/lip-reading-test.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
