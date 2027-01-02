// A live timeline saved to a file and opened again. There is no recording behind it: the file holds
// boxes, track numbers, times, gaps and sessions, and no picture. A reopened timeline is read-only.
import { checkLiveHealth, liveGaps, LIVE_MAX_DETECTIONS, LIVE_MAX_GAPS, LIVE_MAX_RULES, LIVE_MAX_SAMPLES } from './live-timeline.mjs';
import { checkArea, checkSettings, defaultSettings, MAX_OWN_AREAS } from './patterns.mjs';

export const SAVED_LIVE_SCHEMA = 'intelligent-dvr.saved-live-timeline.v1';
export const MAX_SAVED_LIVE_BYTES = 32 * 1024 ** 2;
const MAX_SESSIONS = 500, MAX_BOXES = 300;
const finite = Number.isFinite, fail = message => { throw Error(message); };
const bad = () => fail('This saved live timeline is damaged or was changed, so it was not opened.');
const text = (v, most = 160) => typeof v === 'string' && v.length > 0 && v.length <= most;
const hex = (v, n) => typeof v === 'string' && new RegExp(`^[a-f0-9]{${n}}$`).test(v);
const seconds = v => finite(v) && v >= 0 && v < 1e7;

/** Text of a saved live timeline, from a live run. It can be saved while the camera is still running; the file then ends at that moment. */
export function saveLive(run, {patterns = null, savedAt = new Date().toISOString()} = {}) {
  if (!run?.live) fail('Only a live timeline can be saved this way.');
  if (run.live.saved_at) fail('This timeline was opened from a file. It is already saved.');
  const {running:_, ...live} = run.live;
  const body = {schema:SAVED_LIVE_SCHEMA, saved_at:savedAt, qualification:'HOLD', review_required:true,
    // Said in the file itself, so nothing that reads it looks for a video.
    recording:null, camera:run.receipt.camera, model_sha256:run.receipt.model_sha256, tracker:run.tracking.method, live,
    samples:run.trace.frames.map(({seconds, width, height, detections}) => ({seconds, width, height, detections})),
    rules:run.receipt.events.map((event, i) => ({sample:run.eventFrames[i], event})),
    picture_health:run.health?.record ?? null,
    patterns:{areas:(patterns?.areas ?? []).map(a => ({name:a.name, rect:a.rect})), settings:{...defaultSettings, ...patterns?.settings}, fixed_camera:Boolean(patterns?.fixedCamera)}};
  const out = JSON.stringify(body);
  if (new Blob([out]).size > MAX_SAVED_LIVE_BYTES) fail('This live timeline is larger than 32 MiB, so it cannot be saved as one file.');
  return {text:out, file:`dvr-live-${live.started_at.slice(0, 19).replace(/\D/g, '')}-timeline.json`};
}

/**
 * Reads a saved live timeline. Every value is checked again: a file is not trusted because this app wrote it.
 * Returns {run, patterns:{areas, settings, fixedCamera}, notes}. run.live.running is false and run.live.saved_at is set.
 */
export function openSavedLive(value) {
  if (value?.schema !== SAVED_LIVE_SCHEMA) fail('This is not a saved live timeline from this app.');
  if (value.recording !== null || !text(value.camera) || !hex(value.model_sha256, 64) || !text(value.tracker, 80) || !text(value.saved_at, 40) || !finite(Date.parse(value.saved_at))) bad();
  const live = value.live, samples = value.samples, rules = value.rules;
  if (!live || !text(live.started_at, 40) || !finite(Date.parse(live.started_at)) || !seconds(live.end) || !finite(live.interval_seconds) || live.interval_seconds < 0 ||
      !Array.isArray(samples) || !samples.length || samples.length > LIVE_MAX_SAMPLES || !Array.isArray(rules) || rules.length > LIVE_MAX_RULES) bad();

  let at = -1, boxes = 0;
  const frames = samples.map((f, i) => {
    if (!seconds(f?.seconds) || f.seconds <= at || f.seconds > live.end + 1e-6 || !Number.isInteger(f.width) || !Number.isInteger(f.height) || f.width < 1 || f.height < 1 || f.width > 16384 || f.height > 16384 ||
        !Array.isArray(f.detections) || f.detections.length > MAX_BOXES) bad();
    at = f.seconds; boxes += f.detections.length;
    return {frame_index:i, seconds:f.seconds, width:f.width, height:f.height, detections:f.detections.map(d => {
      if (!text(d?.label, 80) || !finite(d.score) || d.score < 0 || d.score > 1 || !Array.isArray(d.box) || d.box.length !== 4 || !d.box.every(v => finite(v) && v >= -1 && v <= 2) ||
          (d.track !== undefined && !(Number.isInteger(d.track) && d.track >= 0 && d.track < 1e12))) bad();
      return {label:d.label, score:d.score, box:d.box.map(Number), ...(d.track === undefined ? {} : {track:d.track})};
    })};
  });
  if (boxes > LIVE_MAX_DETECTIONS) bad();

  const span = g => seconds(g?.start) && seconds(g.end) && g.end > g.start && g.end <= live.end + 1e-6;
  if (!Array.isArray(live.gaps) || live.gaps.length > LIVE_MAX_GAPS + 2 || !live.gaps.every(g => span(g) && Object.hasOwn(liveGaps, g.reason))) bad();
  if (!Array.isArray(live.sessions) || !live.sessions.length || live.sessions.length > MAX_SESSIONS) bad();
  const sessions = live.sessions.map((s, i) => {
    if (!hex(s?.id, 32) || s.number !== i + 1 || !seconds(s.started_seconds) || !text(s.model) || !hex(s.model_sha256, 64) || !text(s.rules) || s.track_offset !== i * 1e6) bad();
    return {id:s.id, number:s.number, started_seconds:s.started_seconds, model:s.model, model_sha256:s.model_sha256, rules:s.rules, track_offset:s.track_offset};
  });
  const count = v => Number.isInteger(v) && v >= 0, lost = live.dropped_frames;
  if (!lost || !['busy', 'rejected', 'no-picture'].every(k => count(lost[k]))) bad();
  const thinned = live.thinned ?? [];
  if (!Array.isArray(thinned) || thinned.length > 4 || !thinned.every(t => span(t) && finite(t.interval_seconds) && t.interval_seconds > 0 && t.interval_seconds <= 3600)) bad();
  if (![live.window_seconds, live.keep_seconds].every(v => finite(v) && v > 0 && v <= 7 * 86400) || !count(live.limits?.samples) || !count(live.limits?.detections)) bad();

  const events = [], eventFrames = [], seen = new Set();
  for (const r of rules) {
    const e = r?.event;
    if (!Number.isInteger(r?.sample) || !frames[r.sample] || !hex(e?.id, 32) || seen.has(e.id) || !text(e.rule) || !text(e.label, 80) || !finite(e.score) || e.score < 0 || e.score > 1) bad();
    seen.add(e.id);
    events.push({id:e.id, rule:e.rule, label:e.label, score:e.score, ...(finite(e.seconds) ? {seconds:e.seconds} : {}), ...(Number.isInteger(e.track) ? {track:e.track} : {})});
    eventFrames.push(r.sample);
  }

  const notes = [], p = value.patterns ?? {};
  let health = null;
  if (value.picture_health != null) {
    try {
      const record = checkLiveHealth(value.picture_health);
      if (record.samples.at(-1).t > live.end + 1e-6) throw Error('late');
      health = {record:{...record, samples:record.samples.map(({t, mean, detail, change, blocks, shift, explained}) => ({t, mean, detail, change, blocks, shift:shift ?? null, explained:explained ?? null}))}};
    } catch { notes.push('The saved picture health was not valid and was left out.'); }
  }
  const areas = Array.isArray(p.areas) ? p.areas.slice(0, MAX_OWN_AREAS).filter(a => checkArea(a) === null).map(a => ({name:a.name.trim(), rect:a.rect.map(Number)})) : [];
  if (Array.isArray(p.areas) && areas.length !== p.areas.length) notes.push('Some saved areas were not valid and were left out.');
  const named = new Set(), unique = areas.filter(a => !named.has(a.name) && named.add(a.name));
  let settings = defaultSettings;
  try { settings = checkSettings(Object.fromEntries(Object.keys(defaultSettings).map(k => [k, p.settings?.[k]]))); }
  catch { notes.push('The saved thresholds were not valid, so the usual ones are used.'); }

  const run = {
    receipt:{source_sha256:null, camera:value.camera, model_sha256:value.model_sha256, rules_sha256:null, state:'stopped', stride:null, decision_clock:'browser-capture-clock', events},
    trace:{frames}, tracking:{method:value.tracker, tracks_dropped:0, classes:{}}, timeline:null, events:[], eventFrames,
    live:{started_at:live.started_at, end:live.end, interval_seconds:live.interval_seconds, gaps:live.gaps.map(g => ({start:g.start, end:g.end, reason:g.reason})),
      dropped_frames:{busy:lost.busy, rejected:lost.rejected, 'no-picture':lost['no-picture']}, sessions, window_seconds:live.window_seconds, running:false,
      keep_seconds:live.keep_seconds, limits:{samples:live.limits.samples, detections:live.limits.detections},
      thinned:thinned.map(t => ({start:t.start, end:t.end, interval_seconds:t.interval_seconds})), saved_at:value.saved_at},
    health,
  };
  return {run, patterns:{areas:unique, settings, fixedCamera:p.fixed_camera === true}, notes};
}
