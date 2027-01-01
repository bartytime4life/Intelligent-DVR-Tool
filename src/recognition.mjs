import { matchesPresentation } from './presented-frame.mjs';
import { parseReceipt } from './data.mjs';
import { validateEnhancement } from './enhancement.mjs';
import { validateCoverage } from './media-coverage.mjs';
import { sha256File } from './sha256.mjs';

export const MAX_REVIEW_BYTES = 32 * 1024 ** 2;
export const MAX_VIDEO_BYTES = 512 * 1024 ** 2;
const finite = Number.isFinite;
const integer = (v, low, high) => Number.isSafeInteger(v) && v >= low && v <= high;
const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
const hash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const require = (ok, message) => { if (!ok) throw Error(message); };

// Presentation metadata identifies seek targets. The player must still check the
// frame it actually presents. Legacy traces may have independently decoded times
// even though their rules, track durations and decisions used nominal FPS.
export function reviewTimeline(trace) {
  if (trace?.media_coverage?.termination !== 'source-end') return null;
  try { validateCoverage(trace, trace); } catch { return null; }
  return decodedTargets(trace);
}

// A capped event prefix still has valid rule times, but lacks complete media
// coverage. Only complete decodes provide seek targets to the player.
function decodedTargets(trace) {
  if (trace?.origin !== 'offline-analyzer' || trace.source_timing !== 'pyav-relative-pts-v1' ||
      !hash(trace.source_sha256) || !integer(trace.frames_read, 1, 100000) || !integer(trace.stride, 1, 120) ||
      !Array.isArray(trace.frames) || trace.frames.length > 10000 ||
      trace.frames.length !== Math.ceil(trace.frames_read / trace.stride)) return null;
  const pts = trace.decision_clock === 'source-pts-v1';
  if (trace.decision_clock !== undefined && !pts) return null;
  const coverage = trace.media_coverage;
  if (coverage?.termination !== 'source-end' && !(pts && coverage?.termination === 'event-limit')) return null;
  const extent = coverage.decoded_duration_seconds;
  if (extent === null && coverage.termination !== 'event-limit') return null;
  const base = trace.source_time_base, origin = trace.source_start_pts;
  if (pts && (!Number.isSafeInteger(origin) || !Array.isArray(base) || base.length !== 2 ||
      !base.every(n => Number.isSafeInteger(n) && n > 0))) return null;

  const targets = [];
  for (const [i, frame] of trace.frames.entries()) {
    if (frame?.frame_index !== i * trace.stride || !integer(frame.width, 1, 16384) ||
        !integer(frame.height, 1, 16384) || frame.width * frame.height > 3840 * 2160) return null;
    const seconds = frame.source_seconds, previous = targets.at(-1);
    if (!finite(seconds) || (i === 0 ? seconds !== 0 : seconds <= previous.seconds) ||
        (extent !== null && seconds >= extent)) return null;
    const endSeconds = pts ? frame.source_end_seconds : null;
    if (pts) {
      const ticks = frame.source_pts - origin;
      if (!Number.isSafeInteger(frame.source_pts) || !Number.isSafeInteger(ticks) ||
          (i === 0 ? ticks !== 0 : frame.source_pts <= trace.frames[i-1].source_pts) ||
          Math.abs(ticks * base[0] / base[1] - seconds) > 1e-9 || frame.seconds !== seconds) return null;
      if (!finite(endSeconds) || endSeconds <= seconds || (extent !== null &&
          (frame.frame_index === trace.frames_read - 1 ? endSeconds !== extent : endSeconds >= extent))) return null;
      if (previous && (trace.stride === 1 ? previous.endSeconds !== seconds : previous.endSeconds >= seconds)) return null;
    }
    targets.push({seconds, endSeconds, frameIndex:frame.frame_index, width:frame.width, height:frame.height});
  }
  return targets;
}

export function parseRecognition(value) {
  require(value?.schema === 'intelligent-dvr.recognition-review.v1', 'Choose a recognition review JSON created with --review-output.');
  const { receipt: r, trace: t } = value;
  const events = parseReceipt(r);
  require(t?.schema === 'intelligent-dvr.detection-trace.v1' && t.origin === 'offline-analyzer', 'Missing analyzer frame trace.');
  for (const key of ['source_sha256', 'model_sha256', 'labels_sha256', 'rules_sha256', 'rules_file_sha256']) {
    require(hash(r[key]) && r[key] === t[key], 'Receipt and trace provenance do not match.');
  }
  require(text(r.camera, 80) && text(r.inference_profile, 80), 'Invalid camera or inference profile.');
  for (const key of ['camera', 'inference_profile', 'state', 'frames_read', 'fps_metadata', 'stride', 'decision_clock']) {
    require(r[key] === t[key], 'Receipt and trace settings do not match.');
  }
  require(integer(r.frames_read, 1, 100000) && integer(r.stride, 1, 120) && finite(r.fps_metadata) && r.fps_metadata > 0, 'Invalid sampling metadata.');
  require(Array.isArray(t.frames) && t.frames.length > 0 && t.frames.length <= 10000 && t.frames.length === r.frames_analyzed && t.frames.length === Math.ceil(r.frames_read / r.stride), 'Incomplete or oversized frame trace.');
  require(JSON.stringify(r.events) === JSON.stringify(t.events), 'Receipt and trace observations do not match.');
  const coverage = validateCoverage(r, t);
  const targets = decodedTargets(t);
  const timeline = coverage?.termination === 'source-end' ? targets : null;
  const pts = r.decision_clock === 'source-pts-v1';
  const nominal = r.decision_clock === 'nominal-unverified-v1';
  require(pts ? targets : !('source_start_pts' in t || 'source_time_base' in t),
    'The source frame timeline is incomplete or inconsistent. Reanalyze the recording.');
  require(!nominal || (coverage && !('source_timing' in t)), 'Nominal samples cannot assert presentation timing.');
  if (r.decision_replay !== undefined || t.decision_replay !== undefined) {
    require(pts && r.decision_replay && t.decision_replay?.detector_rerun === false &&
      t.decision_replay.review_sha256 === r.decision_replay.review_sha256 &&
      Object.keys(t.decision_replay).length === 2, 'Replay provenance does not match the receipt.');
  }
  let count = 0;
  for (const [i, frame] of t.frames.entries()) {
    require(frame?.frame_index === i * r.stride && frame.frame_index < r.frames_read && finite(frame.seconds) &&
      (pts || Math.abs(frame.seconds - frame.frame_index / r.fps_metadata) < 1e-6), 'Frame times do not match the sampling metadata.');
    require(!nominal || !('source_pts' in frame || 'source_seconds' in frame || 'source_end_seconds' in frame),
      'Nominal samples cannot assert presentation timing.');
    require(integer(frame.width, 1, 16384) && integer(frame.height, 1, 16384) && frame.width * frame.height <= 3840 * 2160, 'Invalid frame dimensions.');
    require(Array.isArray(frame.detections) && (count += frame.detections.length) <= 100000, 'Oversized detection trace.');
    for (const d of frame.detections) {
      require(text(d?.label, 80) && finite(d.score) && d.score >= 0 && d.score <= 1 && Array.isArray(d.box) && d.box.length === 4 && d.box.every(finite), 'Invalid detection label, score or box.');
      const [x, y, w, h] = d.box;
      require(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1.000001 && y + h <= 1.000001, 'Detection box extends outside its frame.');
    }
  }
  const eventFrames = r.events.map(e => r.decision_clock === undefined
    ? Math.round(e.seconds * r.fps_metadata / r.stride) : e.frame_index / r.stride);
  require(r.events.every((e, i) => e.camera === r.camera && t.frames[eventFrames[i]] && Math.abs(t.frames[eventFrames[i]].seconds - e.seconds) <= 1e-6), 'Observation refers to an unanalyzed frame or another camera.');
  // Enrich the queue copy only. Never rewrite an old rule decision or its timestamp.
  if (timeline) events.forEach((event, i) => {
    const target = timeline[eventFrames[i]];
    event.presentationSeconds = target.seconds;
    event.presentationFrame = target.frameIndex;
  });
  const enhancement = validateEnhancement(r, t);
  const tracking = validateTracking(t);
  return { receipt: r, trace: t, events, eventFrames, enhancement, coverage, tracking, timeline };
}

// Short-lived within-camera tracks (older results have none). Every box's track ID
// must name a track of the same class that spans that sampled frame.
export function validateTracking(t) {
  const value = t?.tracking;
  if (value === undefined) {
    require(t.frames.every(f => f.detections.every(d => !('track' in d))), 'Detections refer to tracks the result does not contain.');
    return null;
  }
  require(value?.schema === 'intelligent-dvr.tracks.v1' && text(value.method, 80) && Array.isArray(value.tracks) && value.tracks.length <= 2000, 'Invalid tracking record.');
  require(value.classes && typeof value.classes === 'object' && !Array.isArray(value.classes) && Object.keys(value.classes).length <= 2000 &&
    integer(value.tracks_dropped, 0, 100000), 'Invalid tracking summary.');
  const byId = new Map();
  for (const track of value.tracks) {
    require(integer(track?.id, 1, 1e9) && !byId.has(track.id) && text(track.label, 80) && finite(track.first_seconds) && finite(track.last_seconds) &&
      track.first_seconds >= 0 && track.last_seconds >= track.first_seconds && integer(track.hits, 1, 100000) &&
      finite(track.duration_seconds) && track.duration_seconds >= 0 && Math.abs(track.duration_seconds - (track.last_seconds - track.first_seconds)) <= 1e-5 &&
      Array.isArray(track.path) && track.path.length <= 64 && track.path.every(p => Array.isArray(p) && p.length === 3 && p.every(finite) && p[1] >= 0 && p[1] <= 1 && p[2] >= 0 && p[2] <= 1) &&
      track.zones && typeof track.zones === 'object' && Object.values(track.zones).every(z => finite(z?.seconds) && z.seconds >= 0 && finite(z.entered_seconds)),
      'Invalid track in the tracking record.');
    byId.set(track.id, track);
  }
  const durations = new Map();
  for (const track of value.tracks) durations.set(track.label, [...(durations.get(track.label) || []), track.duration_seconds]);
  require(Object.keys(value.classes).length === durations.size, 'Invalid tracking class summary.');
  for (const [label, times] of durations) {
    const summary = value.classes[label]; times.sort((a,b) => a-b);
    const middle = Math.floor(times.length / 2);
    // v1 receipts used the upper middle duration. Preserve that historical
    // contract; v2/v3 report the conventional average for an even-sized group.
    const conventional = ['bytetrack-style-iou-kalman-v2', 'bytetrack-style-iou-kalman-v3'].includes(value.method);
    const median = conventional && times.length % 2 === 0
      ? (times[middle - 1] + times[middle]) / 2 : times[middle];
    require(summary && summary.tracks === times.length && finite(summary.longest_duration_seconds) && finite(summary.median_duration_seconds) &&
      Math.abs(summary.longest_duration_seconds - times.at(-1)) <= .001 &&
      Math.abs(summary.median_duration_seconds - median) <= .001, 'Invalid tracking class summary.');
  }
  for (const frame of t.frames) {
    const seen = new Set();
    for (const d of frame.detections) {
      if (!('track' in d)) continue;
      const track = byId.get(d.track);
      require(track && track.label === d.label && !seen.has(d.track) && frame.seconds >= track.first_seconds - 1e-6 && frame.seconds <= track.last_seconds + 1e-6, 'A detection refers to a missing or inconsistent track.');
      seen.add(d.track);
    }
  }
  return { ...value, byId };
}

// Tracks for display, longest first, each with the first sampled frame showing it.
export function trackRows(tracking, frames, limit = 100) {
  if (!tracking) return [];
  const first = new Map();
  frames.forEach((f, i) => { for (const d of f.detections) if (Number.isInteger(d.track) && !first.has(d.track)) first.set(d.track, i); });
  return [...tracking.tracks].sort((a, b) => b.duration_seconds - a.duration_seconds || a.id - b.id).slice(0, limit)
    .map(track => ({ ...track, frame: first.get(track.id) ?? null }));
}

// limit: how many events the saved queue may hold. Reading decisions for a timeline admits nothing, so it passes Infinity.
export function mergeRecognitionEvents(existing, added, {limit = 1000} = {}) {
  // Repeat imports preserve saved human decisions and notes for the same observation.
  const previous = new Map(existing.map(e => [e.id, e]));
  require(previous.size === existing.length && new Set(added.map(e => e.id)).size === added.length, 'Duplicate observation IDs are not allowed.');
  for (const event of added) {
    const old = previous.get(event.id);
    if (!old) continue;
    // An ID alone is not evidence that two unsigned observations are the same.
    // Display times are rounded. Numeric sample times must also match, including
    // whether an older record has one; never infer exact evidence from its label.
    const keys = ['mode', 'camera', 'cameraName', 'title', 'label', 'time', 'seconds', 'score', 'rule', 'decisionClock', 'frameIndex', 'replayReviewSha'];
    if (old.presentationFrame !== undefined && event.presentationFrame !== undefined)
      keys.push('presentationFrame', 'presentationSeconds');
    require(keys.every(key => old[key] === event[key]) &&
      ['source_sha256', 'model_sha256'].every(key => old.provenance?.[key] === event.provenance?.[key]),
      'An observation ID conflicts with different evidence already in the queue. Export and clear the queue before reviewing this file separately.');
  }
  const ids = new Set(added.map(e => e.id));
  const merged = [...added.map(e => {
    const old = previous.get(e.id);
    // A restored decision fills an untouched pending entry. A saved pending
    // note (including an explicit clear) is a human edit and stays authoritative.
    const untouched = old?.status === 'pending' && !old.note && !old.reviewRevision;
    const saved = !old || (untouched && ['confirmed', 'dismissed'].includes(e.status)) ? e : old;
    // A standalone receipt lacks decoded targets. Preserve the target supplied
    // by the matching full review, regardless of import order.
    const target = old?.presentationFrame !== undefined ? old : e;
    return saved.presentationFrame === undefined && target.presentationFrame !== undefined
      ? {...saved, presentationFrame:target.presentationFrame, presentationSeconds:target.presentationSeconds} : saved;
  }), ...existing.filter(e => !ids.has(e.id))];
  require(merged.length <= limit, 'The review queue would exceed 1,000 events. Export and clear earlier reviews before importing this run.');
  return merged;
}

export const boxLabel = d => `${d.label}${Number.isInteger(d.track) ? ` #${d.track}` : ''} ${d.score.toFixed(2)}`;

export function frameSummary(frame, threshold = 0.5) {
  require(finite(threshold) && threshold >= 0.1 && threshold <= 1, 'Display threshold must be 0.10–1.00.');
  const detections = frame.detections.filter(d => d.score >= threshold);
  const counts = new Map();
  for (const d of detections) counts.set(d.label, (counts.get(d.label) || 0) + 1);
  return { detections, counts: [...counts].sort(([a], [b]) => a.localeCompare(b)) };
}

// Never hold old boxes over moving footage, an unrelated frame, or an unmatched file.
export function canShowBoxes(frame, fps, { matched, ready, paused, seeking, seconds, width, height, presentation }) {
  return Boolean(matched && ready && paused && !seeking && finite(seconds) &&
    presentation && presentation.frameIndex === frame.frame_index &&
    presentation.seconds === (frame.source_seconds ?? frame.seconds) &&
    matchesPresentation(presentation, presentation.mediaTime) && presentation.position === seconds &&
    width === frame.width && height === frame.height);
}

// Vite bundles this literal worker URL; Node and worker-less contexts hash on the same thread.
const recordingWorker = () => typeof Worker === 'function'
  ? new Worker(new URL('./sha256-worker.mjs', import.meta.url), { type: 'module' }) : null;

// Streams 4 MiB slices (no whole-recording buffer, no secure-context requirement). An
// aborted options.signal rejects with its reason and stops reading.
export async function matchRecording(file, expectedHash, { signal, createWorker = recordingWorker, maxBytes = MAX_VIDEO_BYTES } = {}) {
  require(hash(expectedHash), 'Invalid source fingerprint.');
  require(file && file.size > 0 && file.size <= maxBytes, maxBytes === MAX_VIDEO_BYTES ? 'Choose a nonempty recording up to 512 MiB; split larger recordings before analysis.'
    : `Choose the original recording. It is no larger than ${(maxBytes / 1024 ** 3).toFixed(0)} GiB.`);
  const actual = await sha256File(file, { signal, createWorker });
  require(actual === expectedHash, 'This recording does not match the analyzed source. Choose the original file.');
  return actual;
}
