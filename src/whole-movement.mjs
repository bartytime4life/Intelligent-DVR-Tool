import { parseRecognition } from './recognition.mjs';
import { checkMovement, jointsAt, movementLanes } from './track-movement.mjs';

/**
 * Movement of tracked people over a recording that was analyzed in parts.
 * Each part is measured by itself, from the same copy that was analyzed. Here the parts are placed on the
 * recording's clock under the joined track numbers. Nothing is carried across a part boundary, and a part
 * with no movement says why.
 */
export const WHOLE_MOVEMENT_SCHEMA = 'intelligent-dvr.whole-movement.v1';
export const WHOLE_MOVEMENT_METHOD = 'parts-movement-v1';
export const MAX_ROWS = 24; // Person rows on one timeline. The rest are counted and named, not drawn.
export const partReasons = {
  budget:'the time allowed for movement ran out', failed:'movement could not be measured for this part',
  'not-asked':'movement was not asked for in this part', unverified:'the movement result for this part could not be checked',
  waiting:'this part is not finished',
  'not-chosen':'this track was not among those measured in this part: at most 12, each seen at least twice',
  'health-failed':'the picture could not be checked',
};
const round = n => Math.round(n * 1e6) / 1e6;
const fail = message => { throw Error(message); };

/**
 * manifest and reviews as given to joinParts, run its result, records: Map or object of part index → movement record.
 * Returns null when no part was asked to measure movement.
 */
export function joinMovement(run, manifest, reviews, records) {
  if (!run?.whole || !run.partTracks) fail('Movement in parts needs a recording that was analyzed in parts.');
  const get = (from, i) => from instanceof Map ? from.get(i) : from?.[i];
  if (!manifest.movement && !manifest.parts.some(p => p.movement)) return null;
  const parts = [];
  let model = null;
  for (const row of run.whole.parts) {
    if (row.state !== 'measured') continue; // The part itself has no result, so it has no tracks to follow either.
    const part = manifest.parts[row.index], m = part.movement, base = {index:row.index, start:row.start, end:row.end};
    if (!m) { parts.push({...base, state:'not-measured', reason:'not-asked'}); continue; }
    // Nothing to measure: nobody was tracked, or nobody was seen often enough to follow. Tracks seen too briefly are still named below.
    if (m.state === 'skipped' && m.reason !== 'budget') { parts.push({...base, state:'measured', offset:part.offset_seconds, record:null}); continue; }
    if (m.state !== 'completed') { parts.push({...base, state:'not-measured', reason:m.state === 'skipped' ? 'budget' : 'failed'}); continue; }
    const record = get(records, row.index);
    try {
      if (record == null) fail('missing');
      checkMovement(record, parseRecognition(get(reviews, row.index))); // Against the part it was measured from, as for one ordinary analysis.
      model ??= record.model;
      parts.push({...base, state:'measured', offset:part.offset_seconds, record});
    } catch { parts.push({...base, state:'not-measured', reason:'unverified'}); }
  }
  return {schema:WHOLE_MOVEMENT_SCHEMA, method:WHOLE_MOVEMENT_METHOD, qualification:'HOLD', review_required:true,
    source_sha256:run.receipt.source_sha256, run_id:run.trace.run_id, model,
    budget_seconds:manifest.movement?.budget_seconds ?? null, used_seconds:manifest.movement?.used_seconds ?? null, parts};
}

/** The record belongs to this joined run, part for part. */
export function checkWholeMovement(record, run) {
  const bad = () => fail('These movement results do not belong to this analysis, so they were not used. Run the full analysis again.');
  if (record?.schema !== WHOLE_MOVEMENT_SCHEMA || !run?.whole || !run.partTracks || record.source_sha256 !== run.receipt.source_sha256 ||
      record.run_id !== run.trace.run_id || !Array.isArray(record.parts)) bad();
  const known = new Map(run.whole.parts.filter(p => p.state === 'measured').map(p => [p.index, p]));
  let before = -1;
  for (const p of record.parts) {
    const row = known.get(p?.index);
    if (!row || p.index <= before || p.start !== row.start || p.end !== row.end) bad();
    before = p.index;
    if (p.state === 'measured') {
      if (p.record !== null && (p.record?.source_sha256 !== row.part_sha256 || !Array.isArray(p.record.seconds) || !Array.isArray(p.record.tracks) || !Number.isFinite(p.offset))) bad();
    } else if (p.state !== 'not-measured' || !Object.hasOwn(partReasons, p.reason)) bad();
  }
  return record;
}

const clip = (list, from, to) => list.map(e => ({...e, start:Math.max(e.start, from), end:Math.min(e.end, to)})).filter(e => e.end > e.start);

/**
 * Lanes on the recording's clock, as movementLanes gives for one analysis.
 * Returns {lanes, leftOut, rowsOmitted, moments, tracksOmitted, stopped}.
 * leftOut: [{part, start, end, reason, tracks}] for every stretch where person tracks were in view and not measured.
 */
export function wholeLanes(record, run, {fixedCamera = false} = {}) {
  // Where each joined person track was seen inside each part.
  const seenIn = new Map(); // part → Map(track → [first, last])
  const step = run.whole.interval_seconds;
  for (const f of run.trace.frames) for (const d of f.detections) if (d.label === 'person' && Number.isInteger(d.track)) {
    const rows = seenIn.get(f.part) || new Map(), span = rows.get(d.track);
    if (span) span[1] = f.seconds; else rows.set(d.track, [f.seconds, f.seconds]);
    seenIn.set(f.part, rows);
  }
  const lanes = new Map(), leftOut = [];
  const lane = track => { if (!lanes.has(track)) lanes.set(track, {track, measured:[], gaps:[], found:[]}); return lanes.get(track); };
  let moments = 0, tracksOmitted = 0, stopped = null;
  for (const p of record.parts) {
    const seen = seenIn.get(p.index) || new Map();
    if (p.state !== 'measured') {
      if (!seen.size) continue;
      for (const [track, [a, b]] of seen) lane(track).gaps.push({reason:p.reason, start:round(a), end:round(Math.min(p.end, b + step))});
      leftOut.push({part:p.index, start:p.start, end:p.end, reason:p.reason, tracks:[...seen.keys()].sort((a, b) => a - b)});
      continue;
    }
    if (!p.record) {
      // No measurement was made in this part. Any person track seen in it was not taken on, and says so; it is not dropped.
      const passed = [...seen.keys()].sort((a, b) => a - b);
      for (const track of passed) { const [a, b] = seen.get(track); lane(track).gaps.push({reason:'not-chosen', start:round(a), end:round(Math.min(p.end, b + step))}); }
      if (passed.length) leftOut.push({part:p.index, start:p.start, end:p.end, reason:'not-chosen', tracks:passed});
      continue;
    }
    const names = run.partTracks[p.index] || {}, shift = e => ({...e, start:round(e.start + p.offset), end:round(e.end + p.offset)});
    const own = record.parts.length ? [p.start, p.end] : null;
    moments += p.record.seconds.filter(t => t + p.offset >= p.start - 1e-6).length;
    tracksOmitted += p.record.tracks_omitted; stopped ??= p.record.stopped;
    const halt = p.offset + p.record.seconds.at(-1);
    for (const one of movementLanes(p.record, {fixedCamera})) {
      const track = names[one.track];
      if (track === undefined) continue; // Seen only in the replay before this part, which the part before owns.
      const row = lane(track);
      row.measured.push(...one.measured.map(([a, b]) => [Math.max(a + p.offset, own[0]), Math.min(b + p.offset, own[1])]).filter(([a, b]) => b > a).map(r => r.map(round)));
      row.gaps.push(...clip(one.gaps.map(shift), ...own));
      row.found.push(...clip(one.found.map(shift), ...own));
      // Work that stopped early leaves the rest of the part unmeasured. That is not the person leaving.
      const last = seen.get(track)?.[1];
      if (p.record.stopped && last > halt) row.gaps.push({reason:p.record.stopped, start:round(halt), end:round(Math.min(p.end, last + step))});
    }
    // Person tracks in this part that the measurement did not take on. They are named, not dropped.
    const taken = new Set(p.record.tracks.map(t => names[t.track])), passed = [...seen.keys()].filter(track => !taken.has(track)).sort((a, b) => a - b);
    for (const track of passed) { const [a, b] = seen.get(track); lane(track).gaps.push({reason:'not-chosen', start:round(a), end:round(Math.min(p.end, b + step))}); }
    if (passed.length) leftOut.push({part:p.index, start:p.start, end:p.end, reason:'not-chosen', tracks:passed});
  }
  const time = row => row.measured.reduce((n, [a, b]) => n + b - a, 0);
  // Rows go first to tracks with measured time, then to tracks a measurement was tried on, then by number.
  const tried = row => row.gaps.some(g => !Object.hasOwn(partReasons, g.reason)) ? 1 : 0;
  const ranked = [...lanes.values()].sort((a, b) => time(b) - time(a) || tried(b) - tried(a) || a.track - b.track);
  const shown = ranked.slice(0, MAX_ROWS).sort((a, b) => a.track - b.track);
  return {lanes:shown, leftOut, rowsOmitted:ranked.slice(MAX_ROWS).map(r => r.track).sort((a, b) => a - b), moments, tracksOmitted, stopped};
}

/** Joints measured on exactly this moment, under the joined track numbers. */
export function wholeJointsAt(record, run, time) {
  const p = record.parts.find(p => p.state === 'measured' && p.record && time >= p.start - 1e-6 && time < p.end);
  if (!p) return [];
  const names = run.partTracks[p.index] || {};
  return jointsAt(p.record, time - p.offset).filter(j => names[j.track] !== undefined).map(j => ({...j, track:names[j.track]}));
}

/**
 * Plain words for what was and was not measured. Working this out goes through every track of every part, and the page
 * draws again on every tick of the player, so the lines are kept for the record and run they were made from.
 */
const summaries = new WeakMap();
export function movementSummary(record, run) {
  const kept = summaries.get(record);
  if (kept?.run === run) return kept.lines;
  const lines = summarize(record, run);
  summaries.set(record, {run, lines});
  return lines;
}
function summarize(record, run) {
  const {leftOut, lanes, rowsOmitted} = wholeLanes(record, run), measured = record.parts.filter(p => p.state === 'measured').length;
  const out = [`Movement was measured in ${measured} of ${record.parts.length} ${record.parts.length === 1 ? 'part' : 'parts'}, for ${lanes.length + rowsOmitted.length} person ${lanes.length + rowsOmitted.length === 1 ? 'track' : 'tracks'}.`];
  const by = {};
  for (const g of leftOut) (by[g.reason] ||= []).push(g);
  for (const [reason, list] of Object.entries(by))
    out.push(`Not measured because ${partReasons[reason].split(':')[0]}: ${list.length === 1 ? 'part' : 'parts'} ${list.map(g => g.part + 1).join(', ')}, with person ${[...new Set(list.flatMap(g => g.tracks))].length === 1 ? 'track' : 'tracks'} ${[...new Set(list.flatMap(g => g.tracks))].sort((a, b) => a - b).map(t => `#${t}`).slice(0, 30).join(', ')}.`);
  if (rowsOmitted.length) out.push(`${rowsOmitted.length} more measured ${rowsOmitted.length === 1 ? 'track has' : 'tracks have'} no row: only the ${MAX_ROWS} measured longest are drawn.`);
  return out;
}
