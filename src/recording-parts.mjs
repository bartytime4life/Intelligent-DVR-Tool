import { parseRecognition } from './recognition.mjs';

// One long recording, analyzed in parts by the local service (edge/whole_recording.py).
// This joins the finished parts into one record on the recording's own clock. It runs no
// model. A part that is missing, failed or cannot be verified becomes a stated gap.
export const WHOLE_SCHEMA = 'intelligent-dvr.whole-recording.v1';
// The same run, where a part may also say whether movement of its tracked people was measured.
export const WHOLE_SCHEMA_MOVEMENT = 'intelligent-dvr.whole-recording.v2';
export const JOIN_METHOD = 'parts-joined-v1';
export const LINK_IOU = .5;      // Least overlap of two boxes for one track number to carry on.
export const LINK_SAMPLES = 5;   // Shared samples compared before each boundary, at most.
export const MAX_WHOLE_BYTES = 8 * 1024 ** 3;

const finite = Number.isFinite;
const hash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const whole = (v, low, high) => Number.isSafeInteger(v) && v >= low && v <= high;
const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
const require = (ok, message) => { if (!ok) throw Error(message); };
const round = n => Math.round(n * 1e6) / 1e6;

// Why a stretch has no result. The sentences are shown as written.
export const wholeGaps = {
  'part-waiting': 'this part has not been analyzed yet',
  'part-failed': 'this part could not be analyzed',
  'part-unverified': 'the frame times of this part could not be verified',
  'part-mismatch': 'the saved result does not belong to this part',
  NO_CUT_POINT: 'the file has no clean place to cut within one part',
  PART_TOO_LARGE: 'this stretch is larger than one part may be',
  'overall-limit': 'past the overall limit for one run',
};

export function parseManifest(value) {
  require([WHOLE_SCHEMA, WHOLE_SCHEMA_MOVEMENT].includes(value?.schema) && /^[a-f0-9]{32}$/.test(value.key), 'This is not a whole-recording run from this app.');
  const moves = value.schema === WHOLE_SCHEMA_MOVEMENT;
  require(value.movement == null || (moves && finite(value.movement.budget_seconds) && value.movement.budget_seconds >= 0 && finite(value.movement.used_seconds) && value.movement.used_seconds >= 0), 'The run does not describe its movement budget.');
  const {parent, analysis, parts} = value;
  require(hash(parent?.sha256) && text(parent.name, 160) && whole(parent.bytes, 1, MAX_WHOLE_BYTES) && whole(parent.frames_read, 1, 1e7) &&
    (parent.duration_seconds === null || (finite(parent.duration_seconds) && parent.duration_seconds > 0)) &&
    finite(parent.planned_until_seconds) && typeof parent.complete === 'boolean', 'The run does not describe its recording.');
  require(hash(analysis?.model?.sha256) && hash(analysis.rules?.sha256) && text(analysis.model.name, 160) && text(analysis.rules.name, 160), 'The run does not name its model and rules.');
  require(Array.isArray(parts) && parts.length >= 1 && parts.length <= 200, 'The run has no parts.');
  let at = 0, seconds = 0;
  for (const [i, p] of parts.entries()) {
    require(p?.index === i && ['planned', 'completed', 'failed', 'skipped'].includes(p.state) && whole(p.first_frame, 0, 1e7) &&
      whole(p.end_frame, p.first_frame + 1, 1e7) && whole(p.lead_frame, 0, p.first_frame) && p.first_frame === at &&
      finite(p.start_seconds) && finite(p.end_seconds) && p.end_seconds > p.start_seconds && Math.abs(p.start_seconds - seconds) < 1e-6 &&
      finite(p.offset_seconds) && p.offset_seconds >= 0 && p.offset_seconds <= p.start_seconds, 'The parts of the run do not follow each other.');
    require(p.state !== 'completed' || (hash(p.part_sha256) && whole(p.part_frames, 1, 6000) && p.part_frames === p.end_frame - p.lead_frame), 'A finished part is not described.');
    const m = p.movement;
    require(m == null || (moves && p.state === 'completed' && ((m.state === 'completed' && hash(m.sha256)) || (m.state === 'skipped' && ['budget', 'no-people', 'too-brief'].includes(m.reason)) ||
      (m.state === 'failed' && text(m.error?.message, 400)))), 'A part does not describe its movement.');
    at = p.end_frame; seconds = p.end_seconds;
  }
  return value;
}

function overlap(a, b) {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]), h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  return w * h / (a[2] * a[3] + b[2] * b[3] - w * h);
}
const median = list => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Read one part and check that it is the part the run says it is.
function readPart(manifest, part, review) {
  if (part.state === 'skipped') return {gap:part.reason in wholeGaps ? part.reason : 'part-failed'};
  if (part.state === 'failed') return {gap:'part-failed'};
  if (part.state !== 'completed' || review == null) return {gap:'part-waiting'};
  let run;
  try { run = parseRecognition(review); } catch { return {gap:'part-unverified'}; }
  const r = run.receipt;
  if (r.source_sha256 !== part.part_sha256 || r.model_sha256 !== manifest.analysis.model.sha256 ||
      r.rules_file_sha256 !== manifest.analysis.rules.sha256 || r.frames_read !== part.part_frames) return {gap:'part-mismatch'};
  // Only a part read to its end, on its own frame times, can be placed on the recording's clock.
  if (!run.timeline || r.decision_clock !== 'source-pts-v1' || r.state !== 'completed') return {gap:'part-unverified'};
  return {run};
}

/**
 * manifest: value of parseManifest. reviews: Map or object of part index → review JSON.
 * Returns a run shaped like parseRecognition's, on the whole recording's clock, with `whole`.
 */
export function joinParts(manifest, reviews) {
  parseManifest(manifest);
  const get = i => reviews instanceof Map ? reviews.get(i) : reviews?.[i];
  const frames = [], timeline = [], receiptEvents = [], events = [], eventFrames = [], gaps = [], breaks = [], partRows = [];
  const tracks = new Map(), seenEvents = new Set(), partTracks = {};
  let nextTrack = 1, links = 0, dropped = 0, first = null, previous = null, stride = null;

  for (const part of manifest.parts) {
    const read = readPart(manifest, part, get(part.index));
    let run = read.run;
    if (run && stride !== null && run.receipt.stride !== stride) { run = null; read.gap = 'part-mismatch'; }
    if (!run) {
      gaps.push({start:part.start_seconds, end:part.end_seconds, reason:read.gap, part:part.index});
      partRows.push({index:part.index, start:part.start_seconds, end:part.end_seconds, state:'not-measured', reason:read.gap});
      previous = null;
      continue;
    }
    first ??= run; stride = run.receipt.stride;
    const offset = part.offset_seconds, lead = part.lead_frame, position = f => lead + f.frame_index;
    const owned = run.trace.frames.map(f => position(f) >= part.first_frame);

    // Which of this part's track numbers continue a number from the part before.
    const local = new Map();
    const alive = new Map(); // local id → {label, before, after}
    run.trace.frames.forEach((f, i) => { for (const d of f.detections) if (Number.isInteger(d.track)) {
      const row = alive.get(d.track) || {label:d.label, before:false, after:false};
      row[owned[i] ? 'after' : 'before'] = true; alive.set(d.track, row);
    } });
    if (previous) {
      const scores = new Map(); // "a|b" → [sum, count]
      const shared = run.trace.frames.map((f, i) => [f, i]).filter(([, i]) => !owned[i]).slice(-LINK_SAMPLES);
      let same = true;
      for (const [f] of shared) {
        // The sample of the part before that shows the same picture, or the nearest one within a stride.
        const at = position(f); let best = null;
        for (let k = previous.tail.length - 1; k >= 0; k--) {
          const far = Math.abs(previous.tail[k].frame_index - at);
          if (far < stride && (!best || far < Math.abs(best.frame_index - at))) best = previous.tail[k];
        }
        if (!best) continue;
        if (best.frame_index !== at) same = false;
        for (const b of f.detections) if (Number.isInteger(b.track)) for (const a of best.detections) {
          if (!Number.isInteger(a.track) || a.label !== b.label) continue;
          const key = `${a.track}|${b.track}`, row = scores.get(key) || [0, 0];
          row[0] += overlap(a.box, b.box); row[1]++; scores.set(key, row);
        }
      }
      const ranked = [...scores].map(([key, [sum, count]]) => [key.split('|').map(Number), sum / count, count])
        .filter(([, score]) => score >= LINK_IOU).sort((x, y) => y[1] - x[1] || x[0][0] - y[0][0] || x[0][1] - y[0][1]);
      const taken = new Set();
      for (const [[a, b]] of ranked) {
        if (local.has(b) || taken.has(a)) continue; // Each number carries on at most once.
        local.set(b, a); taken.add(a); links++;
      }
      // A box that was there before the boundary and after it, with no number to carry on.
      for (const [id, row] of alive) if (row.before && row.after && !local.has(id))
        breaks.push({seconds:round(part.start_seconds), part:part.index, label:row.label, local:id, reason:'no-match', compared:same ? 'same-pictures' : 'nearest-samples'});
      // With nothing replayed before the boundary, whatever is in the first picture may have been there already.
      if (!shared.length) for (const d of run.trace.frames[owned.indexOf(true)]?.detections ?? []) if (Number.isInteger(d.track))
        breaks.push({seconds:round(part.start_seconds), part:part.index, label:d.label, local:d.track, reason:'no-overlap', compared:'nothing'});
    }
    for (const [id, row] of alive) if (row.after && !local.has(id)) local.set(id, nextTrack++);
    for (const b of breaks) if (b.part === part.index && b.track === undefined) { b.track = local.get(b.local); delete b.local; }

    partTracks[part.index] = Object.fromEntries(local);
    const indexOf = new Map(), tail = [];
    run.trace.frames.forEach((f, i) => {
      if (!owned[i]) return;
      const target = run.timeline[i], seconds = offset + target.seconds, end = offset + target.endSeconds;
      indexOf.set(f.frame_index, frames.length);
      const detections = f.detections.map(d => Number.isInteger(d.track) ? {...d, track:local.get(d.track)} : d);
      const frame = {frame_index:position(f), seconds, source_seconds:seconds, source_end_seconds:end, width:f.width, height:f.height, detections, part:part.index};
      frames.push(frame);
      timeline.push({seconds, endSeconds:end, frameIndex:frame.frame_index, width:f.width, height:f.height});
      for (const d of detections) if (Number.isInteger(d.track)) {
        const t = tracks.get(d.track) || {id:d.track, label:d.label, first_seconds:seconds, hits:0, points:[], max_score:0};
        t.last_seconds = seconds; t.hits++; t.max_score = Math.max(t.max_score, d.score);
        t.points.push([seconds, d.box[0] + d.box[2] / 2, d.box[1] + d.box[3] / 2]); tracks.set(d.track, t);
      }
    });
    // Samples near the end, for the next part to compare with.
    for (let i = Math.max(0, frames.length - 64); i < frames.length; i++) if (frames[i].part === part.index) tail.push(frames[i]);

    // Observations decided on frames this part owns. Earlier ones belong to the part before.
    run.receipt.events.forEach((e, i) => {
      const at = indexOf.get(e.frame_index);
      if (at === undefined || seenEvents.has(e.id)) return;
      seenEvents.add(e.id);
      const frame = frames[at], seconds = round(offset + e.seconds);
      receiptEvents.push({...e, seconds, started_seconds:round(offset + (e.started_seconds ?? e.seconds)), frame_index:frame.frame_index, part:part.index});
      events.push({...run.events[i], seconds, frameIndex:frame.frame_index,
        time:`Clip +${seconds.toFixed(6)}s · frame ${frame.frame_index}`,
        presentationSeconds:frame.seconds, presentationFrame:frame.frame_index,
        provenance:{source_sha256:manifest.parent.sha256, model_sha256:run.receipt.model_sha256, state:'partial'}});
      eventFrames.push(at);
    });
    dropped += run.tracking?.tracks_dropped ?? 0;
    partRows.push({index:part.index, start:part.start_seconds, end:part.end_seconds, state:'measured', samples:tail.length ? indexOf.size : 0,
      lead_seconds:round(part.start_seconds - part.offset_seconds), part_sha256:part.part_sha256});
    previous = {tail};
  }
  require(frames.length > 0, 'No part of this recording has a result yet.');

  const {parent} = manifest, r = first.receipt;
  // Past the overall limit. When the end of the recording was never read, there is no length to mark.
  if (!parent.complete && parent.duration_seconds > parent.planned_until_seconds)
    gaps.push({start:parent.planned_until_seconds, end:parent.duration_seconds, reason:'overall-limit', part:null});
  const complete = parent.complete && gaps.length === 0;
  for (const e of events) e.provenance.state = complete ? 'completed' : 'partial';
  const list = [...tracks.values()].sort((a, b) => a.id - b.id).map(({points, ...t}) => {
    const step = Math.max(1, Math.ceil(points.length / 64));
    return {...t, first_seconds:round(t.first_seconds), last_seconds:round(t.last_seconds), duration_seconds:round(t.last_seconds - t.first_seconds),
      path:points.filter((_, i) => i % step === 0).slice(0, 64).map(p => p.map(round)), zones:{}};
  });
  const classes = {};
  for (const t of list) (classes[t.label] ||= []).push(t.duration_seconds);
  for (const [label, times] of Object.entries(classes)) classes[label] = {tracks:times.length, median_duration_seconds:round(median(times)), longest_duration_seconds:Math.max(...times)};
  const tracking = first.tracking ? {schema:'intelligent-dvr.tracks.v1', method:first.tracking.method, tracks:list, classes, tracks_dropped:dropped,
    byId:new Map(list.map(t => [t.id, t]))} : null;
  const extent = parent.duration_seconds ?? parent.planned_until_seconds;
  const steps = []; for (let i = 1; i < frames.length; i++) if (frames[i].part === frames[i - 1].part) steps.push(frames[i].seconds - frames[i - 1].seconds);
  const shared = {source_sha256:parent.sha256, model_sha256:r.model_sha256, labels_sha256:r.labels_sha256, rules_sha256:r.rules_sha256,
    rules_file_sha256:r.rules_file_sha256, camera:r.camera, inference_profile:r.inference_profile, state:complete ? 'completed' : 'partial',
    frames_read:manifest.parts.at(-1).end_frame, fps_metadata:r.fps_metadata, stride, decision_clock:'source-pts-v1', events:receiptEvents};
  const receipt = {schema:'intelligent-dvr.receipt.v1', mode:'offline-model', ...shared, frames_analyzed:frames.length, runtime:r.runtime,
    // The end of the recording is stated only when every picture was read while planning the parts.
    media_coverage:{whole:true, termination:parent.duration_seconds === null ? 'overall-limit' : 'source-end',
      decoded_duration_seconds:parent.duration_seconds, status:complete ? 'parts-verified' : 'parts-incomplete'}};
  const trace = {schema:'intelligent-dvr.detection-trace.v1', origin:'offline-analyzer', ...shared, run_id:manifest.key,
    rules:first.trace.rules, frames, ...(tracking ? {tracking:{...tracking, byId:undefined}} : {})};
  // partTracks: for each measured part, its own track numbers → the numbers used on this joined timeline.
  return {receipt, trace, events, eventFrames, enhancement:null, coverage:receipt.media_coverage, tracking, timeline, partTracks,
    whole:{schema:WHOLE_SCHEMA, method:JOIN_METHOD, key:manifest.key, recording:{name:parent.name, bytes:parent.bytes, sha256:parent.sha256},
      extent_seconds:extent, length_known:parent.duration_seconds !== null, interval_seconds:steps.length ? median(steps) : stride / r.fps_metadata,
      parts:partRows, parts_measured:partRows.filter(p => p.state === 'measured').length,
      gaps:gaps.map(g => ({...g, start:round(g.start), end:round(g.end)})), breaks, links, link_iou:LINK_IOU}};
}

// Plain words for the facts line above the player.
export function wholeLabel(run) {
  const {parts, parts_measured:done} = run.whole;
  return done === parts.length && run.receipt.state === 'completed' ? `All ${parts.length} parts analyzed and joined`
    : `PARTIAL · ${done} of ${parts.length} parts analyzed`;
}
