# Facility Studio: image diagnostics and capture comparison

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Visual handbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-handbook) · [Screenshot atlas](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Visual-atlas) · [Troubleshooting](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Troubleshooting)

![Workflow diagram for facility image diagnostics.](https://raw.githubusercontent.com/wiki/bartytime4life/Intelligent-DVR-Tool/docs/media/engineering-visuals-2026-12-21/science.svg)

**Quick path:** Choose an explicit local frame → freeze it → inspect pixels or compare A/B. Ground-plane measurement needs a separate calibration.

The illustration distinguishes image sampling from optional measured-reference calibration. **Luma/edge metrics are image diagnostics; a ground-plane distance requires separately measured reference points and independent validation.**

The Facility Studio is a **map-first planning workspace**. The compact **Current task** selector and seven guided steps in the left rail navigate Site, Buildings, Floors, Cameras, Coverage, Handoffs and Zones without repeating seven buttons across the top toolbar. **Focus map** expands the editing canvas, stopping any hidden preview; **Show panels** returns to the inventory and properties without deleting unsaved edits. Reconnect the source explicitly if needed. Help is accessible from its toolbar or the `?` shortcut. Keys `1`–`7` switch tasks outside text inputs and dialogs. `Esc` cancels drawing. On a selected camera, Alt+Arrow nudges by 0.5 m; `[`/`]` rotates in 5° steps. **Save camera** still commits the pending draft; changes are not silently saved.

## Inspect an actual captured image

1. Enter **Cameras**, select a planned camera and expand **Image diagnostics** inside its source inspector.
2. Explicitly connect an approved browser webcam or local RTSP preview, then click **Freeze live frame into A**. Alternatively, **Open local image** (PNG, JPEG or WebP, maximum 12 MiB and 24 megapixels). No camera is activated by opening the laboratory.
3. For an approved recording, click **Open local video** (MP4 or WebM, maximum 128 MiB), scrub or pause the browser player to the desired time, and press **Freeze video frame into A/B**. Playback stays local; codec support depends on the browser. No automated frame scan, tracking or inference starts.
4. Select **Frame B** to freeze another moment or choose a second image. A and B stay **only in browser memory** until the panel is unmounted, cleared or the page is left. Neither frame is uploaded, used for AI inference, saved in facility plans, nor automatically added to Events.
5. Draw a rectangular **region of interest (ROI)** across a frozen frame, or edit its left/top/width/height as numeric percentages using the keyboard. Each frame keeps its own region and pixel ruler when switching between A and B. A/B difference uses the currently selected frame's region on both images. Use **Full frame** to reset the selected frame's inspection.
6. Switch to **Pixel ruler** and drag a line. The line reads the number of pixels in the **downsampled** image, never metres or feet. A/B comparison requires identical sampled pixel dimensions.
7. **Save frozen frame** or **Export metrics JSON** explicitly if the operator wishes to retain the work. Exports contain the image or measurements respectively; they do not create a signed chain-of-custody record.

While an image opens, **Cancel image import** keeps the existing frames available.
Switching A/B, clearing frames, or freezing a replacement also retires the pending
import. A late decode or error cannot bring back a cleared image, replace newer
pixels, or reset their inspection. The browser may finish decoding internally;
its bitmap is closed when it settles. Replacing a frame resets only that frame's
region and ruler. **Clear frames** resets both. The visible image/video buttons
open the file chooser by keyboard without extra invisible tab stops.

The browser samples no more than 720 pixels on the longest image side. It draws incoming transparent pixels onto an **explicit opaque black background** before both computing statistics and generating the frozen image, so the analyzed and displayed colors agree. Frozen images export as **lossless PNG** rather than lossy JPEG. The metrics JSON records the black backing and image format. A frame may be reduced relative to the original camera resolution, so image analysis cannot establish native pixel density or calibrated optical performance. A cross-origin source without browser permission to read its pixels fails safely instead of bypassing origin restrictions.

## Metrics and proper interpretation

| Metric | Method | Important limits |
| --- | --- | --- |
| Mean luma, 0–255 | Mean of 8-bit channel-weighted sRGB brightness (0.2126R + 0.7152G + 0.0722B), composited over black for transparency | Approximate displayed luma, not linear luminance or lux |
| P05–P95 | Exact 5th/95th percentiles of selected image pixels | A histogram spread, not a camera dynamic-range measurement |
| Shadow/highlight clipping | Percent of pixels with luma at most 15 / at least 240 | Sensitive to gamma/exposure, not a proof of recoverable detail |
| Sobel edge strength, 0–100% | Mean 3×3 Sobel gradient magnitude divided by the maximum possible 8-bit response, `255 × √20` | Structural detail proxy, **not a percentage of edge pixels, calibrated focus, blur, resolution or detection accuracy** |
| Luma histogram | 16 bins from darkest to brightest pixels | Display distribution; no identity or scene recognition |
| Two-frame difference | Mean absolute luma difference (0–255) and percent of selected pixels differing by at least 24 luma levels | **Pixel-aligned only**; lighting, JPEG artifacts, shadows or camera motion can look like object changes |
| Pixel ruler | Euclidean distance between two user-selected points in the sampled image | No spatial scale, perspective calibration or physical length |

These diagnostic tools make it easier to compare exposure, investigate glare and shadow, examine contrast, and spot **candidate visual changes** before human review. They do **not** replace independent calibration or an annotated test for human/object recognition. Changing a planned field of view on the map does not physically move a camera. Planned DORI/coverage and image-level metrics are separate measurements with separate limitations.

### Read the edge result

The selected-area card shows the effective sampled width and height. Region
bounds round outward to whole pixels. Sobel uses only kernel centres whose full
3×3 neighbourhood lies inside that region, without padding or borrowing pixels
outside it. Its support count is `max(0, width - 2) × max(0, height - 2)`.

- **Unavailable** means the region is narrower or shorter than three pixels.
  Enlarge it or choose **Full frame**. Other exposure/histogram metrics still work.
- **0.0%** with a positive interior-pixel count is a measured result. A uniform
  region is one example; zero response does not establish optical quality.
- **100.0%** is the maximum response of this particular kernel and normalization.
  More strength does not necessarily mean a better image: texture, noise, exposure,
  resizing and compression all affect gradients.

The value averages individual gradient magnitudes; it is not RMS energy or an
edge-pixel count. Compare the same sampled region at the same dimensions and
processing settings. See the [derivation and numerical limits](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Science-and-algorithms#normalize-image-edge-strength).

### Export version and compatibility

**Export metrics JSON** keeps the filename `facility-image-diagnostics.json` and
uses schema `intelligent-dvr-image-diagnostics-v2`. The frame, source name/time,
original/sample dimensions, region, difference and pixel ruler remain present.
`metrics.method` and `processing.analysisMethod` identify
`srgb-luma-sobel-max-v2`.

| Export field | Meaning |
| --- | --- |
| `metrics.sobel` | Mean gradient as percent of the maximum, or JSON `null` when there are no interior samples |
| `metrics.sobelSamples` | Number of interior kernel centres; zero means unavailable |
| `metrics.sobelMeanMagnitude` | Mean raw gradient magnitude in luma/kernel units, or `null` |
| `metrics.sobelMaximum` | `255 × √20`, approximately `1140.3946685248927` |
| `processing.sobel` | Units, 3×3 kernel size, mean-magnitude aggregation, interior-only/no-padding support, maximum and null semantics |

Historical v1 exports remain historical files. Their divisor was `4 × 255`, so
a supported maximum patch could report about **111.8%**. For the same supported
pixels, the new percent equals the old percent times `2 / √5`, apart from floating
roundoff. An old zero alone cannot reveal whether any kernel centres existed;
do not convert that zero to a measured v2 zero without checking region dimensions.
There is no metrics-JSON import/migration flow. Keep versions explicit in external
comparisons rather than mixing their scales.

## Verification and operational boundary

The pure calculations have deterministic tests in `tests/image-science.test.mjs`, run by `npm test`. The [November 12 source-bound record](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/image-diagnostics-math-2026-11-12/README.md) includes an independent generated-pixel oracle, the exact kernel bound, phone/desktop recovery, genuine measured zero, maximum response and actual JSON-download checks. The broader Studio suite also exercises focus-mode recovery, keyboard navigation and frame comparison. These are software tests using generated pixels; they do **not** establish performance on any physical camera.

The [November 17 recovery record](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/photo-cad-lessons-2026-11-17/README.md)
adds delayed-decode cancellation, per-frame inspection recovery, export binding
and keyboard-picker checks, alongside cancelled map-response bodies.

Images are opened explicitly and read in the local browser. Frame data remain in session memory, not IndexedDB or localStorage. Do not use the tool to obtain images without camera-owner consent. Human-reviewed reports and original evidence should follow the [recording workflow](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Recording-workflow) and [field-acceptance runbook](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Field-acceptance) for identity, storage and recovery checks.

The [current integrated verification](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/coordinate-integrity-math-2026-11-12/README.md)
replays the frozen Sobel oracle alongside the current calibration and planner
source. Its results supplement the original record without changing it.

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/facility-image-diagnostics.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
