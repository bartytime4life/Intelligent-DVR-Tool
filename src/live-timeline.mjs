// A rolling record of one live camera, built from replies the AI session already sends.
// It keeps boxes, track numbers and times in this tab's memory. It keeps no pictures.
export const LIVE_WINDOW_SECONDS = 1800, LIVE_MAX_SAMPLES = 4500, LIVE_MAX_DETECTIONS = 50000, LIVE_MAX_TIMELINES = 4;
// Time without a new analyzed picture for longer than this is a gap. Live boxes are hidden sooner.
export const LIVE_GAP_SECONDS = 2;
const TAIL_SECONDS = 60, SESSION_TRACKS = 1e6;

export const liveGaps = {
  disconnected:'the camera was disconnected', stopped:'AI was stopped', hidden:'the page was hidden', 'off-wall':'the camera left the wall',
  'no-picture':'no new picture arrived', failed:'the AI session ended or failed', busy:'frames were dropped while the computer was busy',
  rejected:'frames could not be read', slow:'analysis took too long', older:'older than this timeline keeps',
};
// Track numbers start again with every AI session, so later sessions are named.
export const liveTrackName = track => track < SESSION_TRACKS ? String(track) : `${track % SESSION_TRACKS} in session ${Math.floor(track / SESSION_TRACKS) + 1}`;

export function liveTimeline(name, {now = () => performance.now(), wall = () => Date.now()} = {}) {
  let origin = now(), startedAt = new Date(wall()).toISOString();
  let frames = [], gaps = [], events = [], sessions = [], detections = 0, from = 0;
  let paused = null, missed = null, seenResult = null, counters = {busy:0, rejected:0};
  let starting = false; // From Start AI until the first picture, or until the start fails or is stopped.
  const dropped = {busy:0, rejected:0, 'no-picture':0};
  const at = time => Math.max(0, (time - origin) / 1000), last = () => frames.at(-1);
  const gap = (start, end, reason) => { if (end > start) gaps.push({start, end, reason}); };

  function trim(time) {
    let cut = 0;
    while (frames.length - cut > LIVE_MAX_SAMPLES || detections > LIVE_MAX_DETECTIONS || (cut < frames.length && frames[cut].seconds < time - LIVE_WINDOW_SECONDS))
      detections -= frames[cut++].detections.length;
    if (!cut) return;
    from = frames[cut]?.seconds ?? time;
    frames = frames.slice(cut);
    events = events.filter(e => e.frame >= cut).map(e => ({...e, frame:e.frame - cut}));
    gaps = gaps.filter(g => g.end > from).map(g => ({...g, start:Math.max(g.start, from)}));
  }
  function skip(reason) { dropped[reason]++; missed = reason; }
  function sample(result, time, latencyMs) {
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
    if (paused) gap(since, seconds, paused.reason);
    // A dropped frame is always a gap. Otherwise only an unusual wait is.
    else if (['busy', 'rejected'].includes(missed) || seconds - since > LIVE_GAP_SECONDS)
      gap(since, seconds, missed ?? (latencyMs > LIVE_GAP_SECONDS * 1000 ? 'slow' : 'no-picture'));
    paused = missed = null; starting = false;
    frames.push({frame_index:frames.length, seconds, width:result.width, height:result.height,
      detections:result.detections.map(d => d.track === undefined ? d : {...d, track:d.track + offset})});
    detections += result.detections.length;
    trim(seconds);
  }
  function pause(reason) { if (!paused && sessions.length) paused = {reason, seconds:Math.max(at(now()), last()?.seconds ?? 0)}; }

  return {
    name, get startedAt() { return startedAt; }, get size() { return last() ?? null; }, patterns:{areas:[], fixedCamera:false, settings:null}, draft:null,
    /** True while AI is starting or running. A timeline in use must not be cleared or given away. */
    get active() { return starting || (sessions.length > 0 && !paused); },
    get empty() { return !frames.length; },
    /** Take one detector snapshot. fresh is false when the camera's picture had stopped changing. */
    observe(snapshot, {fresh = true} = {}) {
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
        if (fresh) sample(result, snapshot.resultAt, snapshot.latencyMs); else skip('no-picture');
        // A rule can be met on a repeated picture. Keep it at the last picture that was new.
        if (frames.length) for (const o of result.observations) events.push({...o, frame:frames.length - 1});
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
      const steps = frames.slice(1).map((f, i) => f.seconds - frames[i].seconds).sort((a, b) => a - b), session = sessions.at(-1);
      const kept = [...(from > 0 ? [{start:0, end:from, reason:'older'}] : []), ...gaps, ...open].filter(g => g.end > g.start);
      const classes = {};
      return {
        receipt:{source_sha256:null, camera:name, model_sha256:session.model_sha256, rules_sha256:null, state:paused ? 'stopped' : 'live', stride:null,
          decision_clock:'browser-capture-clock', events:events.map(({frame, ...e}) => e)},
        trace:{frames:frames.map((f, i) => ({...f, frame_index:i}))}, tracking:{method:'bytetrack-style-iou-kalman-v3', tracks_dropped:0, classes},
        timeline:null, events:[], eventFrames:events.map(e => e.frame),
        live:{started_at:startedAt, end, interval_seconds:steps.length ? steps[Math.floor(steps.length / 2)] : 0, gaps:kept, dropped_frames:{...dropped},
          sessions:sessions.map((s, i) => ({...s, track_offset:i * SESSION_TRACKS})), window_seconds:LIVE_WINDOW_SECONDS, running:!paused},
      };
    },
  };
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
