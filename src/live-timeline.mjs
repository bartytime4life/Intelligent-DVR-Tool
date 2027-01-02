// A rolling record of one live camera, built from replies the AI session already sends.
// It keeps boxes, track numbers and times in this tab's memory. It keeps no pictures.
import { HEALTH_METHOD, WIDTH, HEIGHT, measurePicture } from './picture-health.mjs';

// The newest LIVE_WINDOW_SECONDS are kept whole. Older samples are thinned to one in LIVE_THIN_SECONDS and kept
// for up to LIVE_KEEP_SECONDS, inside the stated limits: when a limit is reached the older stretch is thinned
// further, then the whole stretch is shortened, and only then is the oldest time dropped.
export const LIVE_WINDOW_SECONDS = 1800, LIVE_KEEP_SECONDS = 4 * 3600, LIVE_THIN_SECONDS = 10, LIVE_MAX_TIMELINES = 4;
export const LIVE_MAX_SAMPLES = 6000, LIVE_MAX_DETECTIONS = 50000, LIVE_MAX_GAPS = 2000, LIVE_MAX_HEALTH = 2400, LIVE_MAX_RULES = 5000;
// Picture health looks at one small grey copy of an analyzed picture this often. The copy is compared with the next and replaced.
export const LIVE_HEALTH_SECONDS = 2, LIVE_HEALTH_SCHEMA = 'intelligent-dvr.live-picture-health.v1';
const THIN_BATCH = 60, THIN_MOST = 320, WHOLE_LEAST = 60;
// Of a picture's 12 parts sorted by change, the one that 8 parts reach: the usual share for "changed everywhere" is 60%.
const SPREAD_BLOCK = 4;
// Time without a new analyzed picture for longer than this is a gap. Live boxes are hidden sooner.
export const LIVE_GAP_SECONDS = 2;
const TAIL_SECONDS = 60, SESSION_TRACKS = 1e6;

export const liveGaps = {
  disconnected:'the camera was disconnected', stopped:'AI was stopped', hidden:'the page was hidden', 'off-wall':'the camera left the wall',
  'no-picture':'no new picture arrived', failed:'the AI session ended or failed', busy:'frames were dropped while the computer was busy',
  rejected:'frames could not be read', slow:'analysis took too long', older:'older than this timeline keeps', unsaved:'before this file’s first sample',
};
// Track numbers start again with every AI session, so later sessions are named.
export const liveTrackName = track => track < SESSION_TRACKS ? String(track) : `${track % SESSION_TRACKS} in session ${Math.floor(track / SESSION_TRACKS) + 1}`;

export function liveTimeline(name, {now = () => performance.now(), wall = () => Date.now()} = {}) {
  let origin = now(), startedAt = new Date(wall()).toISOString();
  let frames = [], gaps = [], events = [], sessions = [], detections = 0, from = 0;
  let health = [], lastGrey = null, thinTo = 0, thinStep = LIVE_THIN_SECONDS;
  let paused = null, missed = null, seenResult = null, counters = {busy:0, rejected:0};
  let starting = false; // From Start AI until the first picture, or until the start fails or is stopped.
  const dropped = {busy:0, rejected:0, 'no-picture':0};
  const at = time => Math.max(0, (time - origin) / 1000), last = () => frames.at(-1);
  const gap = (start, end, reason) => { if (end > start) gaps.push({start, end, reason}); };
  const keep = list => {
    const index = new Map(list.map((old, i) => [old, i]));
    frames = list.map(i => frames[i]);
    events = events.filter(e => index.has(e.frame)).map(e => ({...e, frame:index.get(e.frame)}));
    detections = frames.reduce((n, f) => n + f.detections.length, 0);
  };
  // Thinned picture health keeps, since the sample kept before, the largest change (so a moving picture never reads as frozen)
  // and, separately, the numbers of the row where most of the picture changed at once. A larger change in one part of the
  // picture must not replace the blocks and the measured shift of a camera that moved.
  const spread = r => r.blocks.slice().sort((x, y) => x - y)[SPREAD_BLOCK];
  const heavier = (a, b) => {
    if (!a || a.change === null) return b;
    const whole = b.change === null || spread(a) > spread(b) || (spread(a) === spread(b) && a.change > b.change) ? a : b;
    return {...b, change:b.change === null ? a.change : Math.max(a.change, b.change), blocks:whole.blocks, shift:whole.shift, explained:whole.explained};
  };

  // Keep one sample in every `step` seconds before `before`. A sample where a rule was met, or that stands at the
  // edge of a gap, always stays, so rules and gaps read the same after thinning.
  function thin(before, step) {
    const fixed = new Set(events.map(e => e.frame)), edges = new Set(gaps.flatMap(g => [g.start, g.end])), list = [];
    let kept = -Infinity;
    frames.forEach((f, i) => {
      if (f.seconds < before && !fixed.has(i) && !edges.has(f.seconds) && f.seconds - kept < step - 1e-9) return;
      list.push(i); if (f.seconds < before) kept = f.seconds;
    });
    if (list.length < frames.length) keep(list);
    // Picture health keeps the largest change seen since the sample kept before, so a shift of the whole picture is not thinned away.
    const rows = []; let carry = null; kept = -Infinity;
    health.forEach((r, i) => {
      const stay = r.t >= before || r.change === null || health[i + 1]?.change === null || i === health.length - 1 || r.t - kept >= step - 1e-9;
      if (!stay) { carry = heavier(carry, r); return; }
      rows.push(r.change === null ? r : heavier(carry, r)); carry = null; if (r.t < before) kept = r.t;
    });
    health = rows;
  }
  function cut(count, time) {
    from = frames[count]?.seconds ?? time;
    keep(frames.map((_, i) => i).slice(count));
    gaps = gaps.filter(g => g.end > from).map(g => ({...g, start:Math.max(g.start, from)}));
    health = health.filter(r => r.t >= from);
    if (health[0] && health[0].change !== null) health[0] = {...health[0], change:null, blocks:null, shift:null, explained:null};
    thinTo = Math.max(thinTo, from);
  }
  const over = () => frames.length > LIVE_MAX_SAMPLES || detections > LIVE_MAX_DETECTIONS || gaps.length > LIVE_MAX_GAPS || health.length > LIVE_MAX_HEALTH;
  function trim(time) {
    let old = 0; while (old < frames.length && frames[old].seconds < time - LIVE_KEEP_SECONDS) old++;
    if (old) cut(old, time);
    const edge = time - LIVE_WINDOW_SECONDS;
    if (edge - thinTo >= THIN_BATCH) { thin(edge, thinStep); thinTo = edge; }
    while (over()) {
      if (thinTo > from && thinStep < THIN_MOST) thin(thinTo, thinStep *= 2);
      else if (time - thinTo > WHOLE_LEAST * 2) { thinTo = Math.max(thinTo, from) + (time - Math.max(thinTo, from)) / 2; thin(thinTo, thinStep); }
      else cut(1, time);
    }
  }
  // Times a rule was met are never thinned, so they have their own limit. Past it the oldest time is dropped and shown as
  // older than the timeline keeps, the same as for any other limit: a saved file must open again.
  function capRules(time) {
    while (events.length > LIVE_MAX_RULES) {
      const first = events[events.length - LIVE_MAX_RULES].frame;
      if (first > 0) cut(first, time); else if (frames.length > 1) cut(1, time); else events = events.slice(-LIVE_MAX_RULES);
    }
  }
  // One small grey copy of the picture the reply was made from. Only its numbers are kept.
  function look(grey, seconds, joined) {
    if (!(grey instanceof Uint8Array) || grey.length !== WIDTH * HEIGHT) return;
    const before = health.at(-1);
    if (joined && before && seconds - before.t < LIVE_HEALTH_SECONDS - 1e-9) return;
    const compare = joined && lastGrey && seconds - lastGrey.t <= LIVE_HEALTH_SECONDS * 3 ? lastGrey.grey : null;
    health.push({t:seconds, ...measurePicture(grey, compare)}); lastGrey = {t:seconds, grey};
  }
  function skip(reason) { dropped[reason]++; missed = reason; }
  function sample(result, time, latencyMs, grey) {
    // Time starts with the first picture, not while the model loads.
    if (!frames.length && !from) {
      // Sessions that began while the model loaded were timed from the old start. Move them with it.
      const moved = (time - origin) / 1000;
      for (const s of sessions) s.started_seconds = Math.max(0, s.started_seconds - moved);
      origin = time; startedAt = new Date(wall() - (now() - time)).toISOString();
    }
    const seconds = at(time), previous = last();
    if (previous && seconds <= previous.seconds) return;
    const offset = (sessions.length - 1) * SESSION_TRACKS, since = previous?.seconds ?? 0;
    const known = gaps.length;
    if (paused) gap(since, seconds, paused.reason);
    // A dropped frame is always a gap. Otherwise only an unusual wait is.
    else if (['busy', 'rejected'].includes(missed) || seconds - since > LIVE_GAP_SECONDS)
      gap(since, seconds, missed ?? (latencyMs > LIVE_GAP_SECONDS * 1000 ? 'slow' : 'no-picture'));
    paused = missed = null; starting = false;
    frames.push({frame_index:frames.length, seconds, width:result.width, height:result.height,
      detections:result.detections.map(d => d.track === undefined ? d : {...d, track:d.track + offset})});
    detections += result.detections.length;
    look(grey, seconds, gaps.length === known);
    trim(seconds);
  }
  function pause(reason) { if (!paused && sessions.length) paused = {reason, seconds:Math.max(at(now()), last()?.seconds ?? 0)}; }

  return {
    name, get startedAt() { return startedAt; }, get size() { return last() ?? null; }, patterns:{areas:[], fixedCamera:false, settings:null}, draft:null,
    /** True while AI is starting or running. A timeline in use must not be cleared or given away. */
    get active() { return starting || (sessions.length > 0 && !paused); },
    get empty() { return !frames.length; },
    /** Take one detector snapshot. fresh is false when the camera's picture had stopped changing. */
    observe(snapshot, {fresh = true, grey = null} = {}) {
      const {session, result, state} = snapshot;
      if (state === 'starting') starting = true; else if (state !== 'live') starting = false;
      if (session && ['live', 'failed', 'stopped'].includes(state) && session.id !== sessions.at(-1)?.id) {
        if (state !== 'live') return;
        pause('stopped');
        sessions.push({id:session.id, number:sessions.length + 1, started_seconds:at(now()), model:session.model, model_sha256:session.model_sha256, rules:session.rules});
        counters = {busy:0, rejected:0};
      }
      if (!sessions.length || session?.id !== sessions.at(-1).id) return;
      for (const [key, count] of [['busy', snapshot.skippedBusy], ['rejected', snapshot.frameErrors]])
        if (count > counters[key]) { dropped[key] += count - counters[key] - 1; counters[key] = count; skip(key); }
      if (result && snapshot.resultAt !== seenResult) {
        seenResult = snapshot.resultAt;
        if (fresh) sample(result, snapshot.resultAt, snapshot.latencyMs, grey); else skip('no-picture');
        // A rule can be met on a repeated picture. Keep it at the last picture that was new.
        if (frames.length) for (const o of result.observations) events.push({...o, frame:frames.length - 1});
        capRules(at(now()));
      }
      if (state === 'stopped' || state === 'failed')
        pause(Object.hasOwn(liveGaps, snapshot.errorCode) ? snapshot.errorCode : state === 'stopped' ? 'stopped' : snapshot.errorCode === 'FRAME_CAPTURE_TIMEOUT' ? 'no-picture' : 'failed');
    },
    /** The same shape a recording's results have, so one builder makes both records. Null before the first sample. */
    run() {
      if (!frames.length) return null;
      const tail = last().seconds, time = at(now());
      // Until a wait counts as a gap, the record ends at the last picture. What came after is not known yet.
      const end = Math.max(tail, paused ? Math.min(time, paused.seconds + TAIL_SECONDS) : time - tail > LIVE_GAP_SECONDS ? time : tail);
      const open = paused || end - tail > LIVE_GAP_SECONDS ? [{start:tail, end, reason:paused?.reason ?? missed ?? 'no-picture'}] : [];
      // The usual time between samples, from the part that was not thinned.
      const whole = frames.filter(f => f.seconds >= thinTo), paced = whole.length > 1 ? whole : frames, session = sessions.at(-1);
      const steps = paced.slice(1).map((f, i) => f.seconds - paced[i].seconds).sort((a, b) => a - b);
      const kept = [...(from > 0 ? [{start:0, end:from, reason:'older'}] : []), ...gaps, ...open].filter(g => g.end > g.start);
      const classes = {};
      return {
        receipt:{source_sha256:null, camera:name, model_sha256:session.model_sha256, rules_sha256:null, state:paused ? 'stopped' : 'live', stride:null,
          decision_clock:'browser-capture-clock', events:events.map(({frame, ...e}) => e)},
        trace:{frames:frames.map((f, i) => ({...f, frame_index:i}))}, tracking:{method:'bytetrack-style-iou-kalman-v3', tracks_dropped:0, classes},
        timeline:null, events:[], eventFrames:events.map(e => e.frame),
        live:{started_at:startedAt, end, interval_seconds:steps.length ? steps[Math.floor(steps.length / 2)] : 0, gaps:kept, dropped_frames:{...dropped},
          sessions:sessions.map((s, i) => ({...s, track_offset:i * SESSION_TRACKS})), window_seconds:LIVE_WINDOW_SECONDS, running:!paused,
          keep_seconds:LIVE_KEEP_SECONDS, limits:{samples:LIVE_MAX_SAMPLES, detections:LIVE_MAX_DETECTIONS},
          // Where older samples were thinned, and to how many seconds apart.
          thinned:thinTo > from + 1e-9 && frames[0].seconds < thinTo ? [{start:from, end:Math.min(thinTo, tail), interval_seconds:thinStep}] : []},
        health:health.length ? {record:{schema:LIVE_HEALTH_SCHEMA, method:HEALTH_METHOD, width:WIDTH, height:HEIGHT, interval_seconds:LIVE_HEALTH_SECONDS,
          extent_seconds:end, stopped:null, samples:health.slice()}} : null,
      };
    },
  };
}

/** Checks live picture health before it is used. It names no recording, so only its form can be checked. */
export function checkLiveHealth(record) {
  const fail = () => { throw Error('These live picture health numbers are not well formed, so they were not used.'); }, finite = Number.isFinite;
  if (record?.schema !== LIVE_HEALTH_SCHEMA || record.method !== HEALTH_METHOD || record.width !== WIDTH || record.height !== HEIGHT || record.interval_seconds !== LIVE_HEALTH_SECONDS ||
      !finite(record.extent_seconds) || record.extent_seconds < 0 || record.stopped !== null || !Array.isArray(record.samples) || !record.samples.length || record.samples.length > LIVE_MAX_HEALTH + 1) fail();
  let at = -1;
  for (const [i, r] of record.samples.entries()) {
    if (!finite(r?.t) || r.t <= at || !finite(r.mean) || r.mean < 0 || r.mean > 255 || !finite(r.detail) || r.detail < 0) fail();
    if (r.change !== null && (i === 0 || !finite(r.change) || r.change < 0 || !Array.isArray(r.blocks) || r.blocks.length !== 12 || !r.blocks.every(b => finite(b) && b >= 0))) fail();
    if (r.shift != null && !(Array.isArray(r.shift) && r.shift.length === 2 && r.shift.every(v => Number.isInteger(v) && Math.abs(v) <= 12) && finite(r.explained))) fail();
    at = r.t;
  }
  return record;
}

// Timelines outlive the camera connection, so a disconnect can be seen. They end with the tab or Clear.
const kept = new Map();
export const liveTimelines = () => [...kept].map(([key, timeline]) => ({key, timeline}));
export function timelineFor(key, name, options) {
  if (!kept.has(key)) {
    if (kept.size >= LIVE_MAX_TIMELINES) {
      const idle = [...kept].find(([, t]) => !t.active);
      if (idle) kept.delete(idle[0]);
    }
    kept.set(key, liveTimeline(name, options));
  }
  return kept.get(key);
}
export const clearTimeline = key => kept.delete(key);
export const peekTimeline = key => kept.get(key);
