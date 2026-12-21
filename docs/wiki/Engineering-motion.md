# 03 · Motion measurement

[Engineering manual](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Home) · [Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Evidence](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Evidence-and-validation)

> **Engineering reference** · Source-linked implementation details. Field acceptance remains on HOLD.

## Measurement path

The Motion Lab combines optional local pose measurements with video review. It
tracks twelve joints in source-image pixels, exposes missing samples, and
summarizes an inclusive selected range. [MotionReview.jsx](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/MotionReview.jsx)
owns range/reference interaction; [motion-summary.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/motion-summary.mjs)
computes the report. See [multi-angle review](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Multi-angle-review) for controls.

| Pair | Indices | Coordinate meaning |
| --- | --- | --- |
| Shoulders | 0 left, 1 right | Source image pixels |
| Elbows | 2 left, 3 right | Same coordinate system |
| Wrists | 4 left, 5 right | Same coordinate system |
| Hips | 6 left, 7 right | Same coordinate system |
| Knees | 8 left, 9 right | Same coordinate system |
| Ankles | 10 left, 11 right | Same coordinate system |

These left/right labels are body-joint labels, not screen direction. Missing or
rejected points are null. Pixel distances preserve the original aspect ratio;
normalizing both axes as if the image were square would distort angles.

## Range mathematics

For inclusive range $[a,b]$, let $N=b-a+1$ and let $V$ be the indices with a
usable joint. Only adjacent visible pairs *inside* the range contribute:

$$
E=\{i:a<i\le b,\ i-1\in V,\ i\in V\}.
$$

$$
\mathrm{coverage}=\frac{|V|}{N},\qquad
L=\sum_{i\in E}\|p_i-p_{i-1}\|_2.
$$

With a valid presentation clock:

$$
T=\sum_{i\in E}(t_i-t_{i-1}),\qquad
\bar v=L/T,\qquad
v_{\max}=\max_{i\in E}\frac{\|p_i-p_{i-1}\|_2}{t_i-t_{i-1}}.
$$

Mean speed is distance divided by measured time, not the unweighted mean of
per-step speeds. No step crosses a missing point or the range's left boundary.
The longest run counts consecutive visible samples. Segment count increases
when visibility resumes. Coverage describes available measurements, not accuracy.

### Worked example: an occlusion breaks the path

| Sample | Time (s) | Joint (px) | Contribution |
| --- | --- | --- | --- |
| 0 | 0 | (0, 0) | First visible sample |
| 1 | 1/12 | (3, 4) | 5 px over 1/12 s |
| 2 | 2/12 | missing | Break |
| 3 | 3/12 | (30, 40) | New segment; no bridge |
| 4 | 4/12 | (33, 44) | 5 px over 1/12 s |

For the complete range: coverage is 4/5, two visible segments, longest run two,
two adjacent steps and 10 px path. With these valid timestamps, measured time
is 1/6 s, mean and peak speed are 60 px/s. Selecting only samples 1–3 leaves
no adjacent visible pair: path and speeds are unknown, not zero.

## Clock validity and missing values

The summary accepts presentation timing only if every frame has a finite,
nonnegative timestamp, the frame and sample counts agree, timestamps increase
strictly, and each timestamp differs from its nominal sample time by at most
1/12 s. Otherwise the report uses `nominal-grid` for range labels and withholds
time-dependent measurements. It does not repair timestamps by interpolation.

| Condition | Report behavior |
| --- | --- |
| Valid clock and adjacent stationary points | Path and speed can be measured zero |
| No adjacent visible pairs | `pathPixels`, mean and peak speed are null |
| Invalid or unavailable presentation clock | Measured seconds and speeds are null |
| Valid clock but no measured pairs | Measured seconds is zero; mean/peak remain null |
| Reference comparison | Current minus reference; null operand produces null speed delta |

CSV leaves null measurements blank. JSON retains null. Reports include source
hash, model, image dimensions, duration, origin and `acceptance: HOLD`.
Imported metadata remains unsigned; matching its source hash does not establish
that its points were measured correctly.

## What the model cannot establish

Camera motion, subject scale, perspective, occlusion and pose error affect image
paths and speeds. They are not metres, physical acceleration, identity, intent,
or biomechanical measurements. Multi-angle presentation is not calibrated 3D
reconstruction. Posture/travel heuristics have additional fixed-view and visible-
joint requirements; consult [body movement review](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Kinescope#body-movement-review).

**Focused checks:**

```bash
node --test tests/kinescope.test.mjs tests/motion-summary.test.mjs
npx playwright test --config=playwright.facility.config.mjs tests/browser/motion-review.spec.mjs
```

The browser fixture uses generated measurements. Passing it establishes range,
export and interaction behavior, not pose accuracy on a real subject.

---

[← 02 · Data contracts](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-contracts) · [04 · Facility geometry →](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Engineering-geometry)

## Projected body angles

![Body measurement workflow; no clinical or identity conclusions.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/body.svg)

[body-measurements.mjs](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/body-measurements.mjs) calculates the unsigned
angle at the middle joint using vectors `u = a - b`, `v = c - b` and
`atan2(abs(cross(u,v)), dot(u,v))`, converted to degrees in [0,180]. Segment
lengths below five source pixels are rejected as a numerical/visibility guard,
not a clinical threshold. The coordinate space is the original image, so aspect
ratio is preserved. Translation and uniform scaling preserve the angle when
both segments remain above the pixel guard; arbitrary camera perspective does not.

Elbows use shoulder–elbow–wrist and knees use hip–knee–ankle on each side. The
range summary reports min/max and unweighted mean over usable samples. Observed
span is max minus min only with at least two usable samples; it is not continuous
clinical range of motion. Paired comparisons compute absolute left/right angle
differences on the same usable sample before aggregation. They do not compare
means calculated from different missing-data subsets.

The opt-in [BodyMeasurements.jsx](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/src/BodyMeasurements.jsx) shares the
existing selected/reference ranges and resets on data replacement. Its separate
JSON report preserves provenance and unknown values without adding identity
matching or automatic decisions. Generated geometry tests cover exact angles,
translation/scaling, missing/degenerate input, range edges and paired coverage.
Browser regressions cover explicit reveal, download and replacement at 390/1280px.
Actual model accuracy, physical measurements and rendered browser behavior require
separate execution/evaluation; fixture tests alone do not establish them.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/engineering/motion.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
