import { mergeRecognitionEvents } from './recognition.mjs';
import { nearest } from './kinescope.mjs';
import { findPatterns, patternDefinitions, PATTERN_METHOD, defaultSettings, ruleAreas, VEHICLES } from './patterns.mjs';
import { checkLiveHealth, liveGaps, liveTrackName } from './live-timeline.mjs';
import { wholeGaps } from './recording-parts.mjs';
import { checkMovement, gapReasons, movementKinds, movementLanes } from './track-movement.mjs';
import { checkWholeMovement, movementSummary, partReasons, wholeLanes, WHOLE_MOVEMENT_METHOD, WHOLE_MOVEMENT_SCHEMA } from './whole-movement.mjs';
import { checkHealth, checkHealthSettings, defaultHealthSettings, healthDefinitions, healthIntervals, healthLabels, HEALTH_METHOD } from './picture-health.mjs';
import { checkClock, clockChannel, clockDefinitions, clockLanes, clockLimits, describeClock, readClock, CLOCK_METHOD } from './printed-clock.mjs';
import { checkSound, describeSound, soundChannels, soundDefinitions, soundLanes, soundLimits, SOUND_METHOD } from './sound.mjs';

// One account of one recording. Joins results the app already has; it runs no
// model and infers nothing between the pieces. Speech guesses never enter it.
export const CONTEXT_SCHEMA = 'intelligent-dvr.context-timeline.v10';
export const CONTEXT_METHOD = 'joined-results-v1';
export const SIGHTING_SCORE = .5;
export const MAX_ENTRIES = 5000;
const finite = Number.isFinite;
const RATE = 12; // Movement samples per second, fixed by kinescope.review.v2.

export const channels = [
  {id:'objects', label:'People and objects'},
  {id:'rules', label:'Rule observations'},
  {id:'mouth', label:'Mouth movement'},
  {id:'arms', label:'Raised wrists'},
  {id:'posture', label:'Posture and reach'},
];
const patternChannels = [
  {id:'areas', label:'Time in areas'},
  {id:'travel', label:'Direction of travel'},
  {id:'near', label:'People near each other'},
  {id:'together', label:'Objects with people'},
  {id:'vehicles', label:'Vehicles stopping'},
];
const pictureChannel = {id:'picture', label:'Picture health'};
// Patterns that compare positions in the picture, so they need a camera that stays put.
const PLACED = ['travel', 'together', 'vehicles'];
const personId = track => `person-${track}`, personLabel = track => `Person #${track} movement`;
// Measured channels only. Rules are decided on the same samples as objects.
const measuredName = {objects:'People and objects', mouth:'Mouth movement', arms:'Raised wrists', posture:'Posture and reach',
  areas:'Time in areas', travel:'Direction of travel', near:'People near each other', together:'Objects with people', vehicles:'Vehicles stopping', picture:'Picture health', clock:'Printed clock', ...Object.fromEntries(soundChannels.map(c => [c.id, c.label]))};

export function clock(seconds) {
  const tenths = Math.round(Math.max(0, seconds) * 10);
  return Math.floor(tenths / 600) + ':' + ((tenths % 600) / 10).toFixed(1).padStart(4, '0');
}
const span = e => e.end > e.start ? `${clock(e.start)} to ${clock(e.end)}` : clock(e.start);
const when = e => `${e.end > e.start ? 'from' : 'at'} ${span(e)}`;
const times = n => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const round = n => Math.round(n * 1e6) / 1e6;

// Consecutive sample positions as [first, last] pairs. A skipped sample splits a run.
function runs(positions, cut = () => false) {
  const out = [];
  for (const i of positions) {
    const last = out.at(-1);
    if (last && i === last[1] + 1 && !cut(i)) last[1] = i; else out.push([i, i]);
  }
  return out;
}

// Complement of sorted, possibly touching intervals within [0, end].
function outside(intervals, end) {
  const out = []; let at = 0;
  for (const [a, b] of intervals) { if (a - at > 1e-6) out.push([at, a]); at = Math.max(at, b); }
  if (end - at > 1e-6) out.push([at, end]);
  return out;
}

// The part of each interval that no hole covers. Holes may come in any order.
const without = (intervals, holes) => intervals.flatMap(([a, b]) =>
  outside(holes.toSorted((x, y) => x[0] - y[0]).filter(([x, y]) => y > a && x < b).map(([x, y]) => [Math.max(a, x) - a, Math.min(b, y) - a]), b - a).map(([x, y]) => [a + x, a + y]));

/**
 * run: value returned by parseRecognition, or by a live timeline, which adds `live`.
 * movement: {hash, data} from the movement panel, or null.
 * people: {record, fixedCamera} with movement measured for each tracked person, or null.
 * patterns: {areas, settings, fixedCamera} to work out patterns over time, or null.
 * health: {record, settings} from a picture health check of the same recording, or null.
 * sound: {record} from listening to the same recording, or null.
 * printedClock: {record, order, confirmed} from reading the clock on the same recording, or null. Used only once a person confirmed it.
 * duration: length the player reported for the matched file, if known.
 */
export function buildContext(run, {movement = null, people = null, patterns = null, health = null, sound = null, printedClock = null, reviews = [], duration = null, sourceMatched = false} = {}) {
  let healthFailed = false;
  const {receipt, trace, tracking, timeline, live = null, whole = null} = run, trackName = live ? liveTrackName : String;
  // Stretches with no result and a stated reason: a live pause, or a part of a long recording that was not analyzed.
  const holes = [...(live?.gaps ?? whole?.gaps ?? [])], holeText = {...liveGaps, ...wholeGaps};
  const source = receipt.source_sha256;
  if (movement && (movement.hash !== source || (movement.data?.sourceHash && movement.data.sourceHash !== source)))
    throw Error('These movement measurements belong to a different recording.');
  // A recording analyzed in parts has its movement in parts too, under the joined track numbers.
  const inParts = people?.record?.schema === WHOLE_MOVEMENT_SCHEMA ? wholeLanes(checkWholeMovement(people.record, run), run, people) : null;
  if (people && !inParts) checkMovement(people.record, run);
  if (health?.failed && !health.record) health = null, healthFailed = true;
  if (health) (live ? checkLiveHealth : checkHealth)(health.record, run);
  if (sound) checkSound(sound.record, run);
  const clockRead = !live && printedClock?.confirmed === true ? readClock(checkClock(printedClock.record, run), {order:printedClock.order}) : null;
  const clocked = clockRead?.state === 'read' ? clockRead : null;
  const healthUsed = health && checkHealthSettings({...defaultHealthSettings, ...health.settings});
  // A live stretch never runs through a pause: nothing is known about the picture while no sample arrived.
  const apart = e => live && !['moved', 'changed'].includes(e.kind) ? without([[e.start, e.end]], holes.map(g => [g.start, g.end])).map(([a, b]) => ({...e, start:a, end:b})) : [e];
  const sick = health ? healthIntervals(health.record, healthUsed).flatMap(apart) : [];
  // Where the picture itself moved or changed everywhere. Positions before and after cannot be compared.
  const shifts = sick.filter(e => e.kind === 'moved' || e.kind === 'changed').map(e => [e.start, e.end]);
  const seconds = trace.frames.map((f, i) => timeline ? timeline[i].seconds : f.seconds);
  const verified = Boolean(timeline) || receipt.decision_clock === 'source-pts-v1';

  // How far the analysis reached, and how long the recording is.
  const count = seconds.length, lastSample = seconds[count - 1];
  const interval = live ? live.interval_seconds : whole ? whole.interval_seconds : count > 1 ? (lastSample - seconds[0]) / (count - 1) : receipt.stride / receipt.fps_metadata;
  const coverage = receipt.media_coverage;
  const decoded = coverage?.termination === 'source-end' && finite(coverage.decoded_duration_seconds)
    ? coverage.decoded_duration_seconds : null;
  const reported = finite(duration) && duration > 0 && duration >= lastSample ? duration : null;
  const moved = movement ? movement.data.duration : 0;
  // Movement data was already matched to the player's length for this file.
  const length = decoded ?? reported ?? (movement ? moved : null);
  // End of the last frame the analysis is known to have read. Always after zero.
  const readEnd = live ? live.end : trace.frames[count - 1].source_end_seconds ??
    (timeline ? lastSample + 1 / receipt.fps_metadata : receipt.frames_read / receipt.fps_metadata);
  const extent = length === null ? Math.max(readEnd, lastSample) : Math.max(length, lastSample, moved);
  // A finished analysis covers the few frames after its final sample. One that
  // stopped at a limit does not, however close to the end it stopped.
  const stopped = receipt.state === 'partial' && coverage?.termination !== 'source-end';
  // A run that stopped at its overall limit never read the end of the recording. When the player
  // reports a longer video, the rest was not analyzed, so it must not read as measured.
  if (whole && !whole.length_known && extent > whole.extent_seconds + 1e-6)
    holes.push({start:whole.extent_seconds, end:extent, reason:'overall-limit', part:null});
  const reached = live || whole ? extent : decoded !== null || (!stopped && extent - lastSample <= interval + .05) ? extent : Math.min(extent, readEnd);

  const entries = [];
  const add = entry => entries.push({...entry, start:round(entry.start), end:round(entry.end)});

  // People and objects. Older results without tracks fall back to runs of samples per class.
  const seen = new Map(); let untracked = 0;
  trace.frames.forEach((frame, i) => {
    const here = new Set();
    for (const d of frame.detections) {
      const id = Number.isInteger(d.track) ? `track-${d.track}` : tracking ? null : d.score >= SIGHTING_SCORE ? `class-${d.label}` : null;
      if (!id) { if (d.score >= SIGHTING_SCORE) untracked++; continue; }
      if (here.has(id)) continue;
      here.add(id);
      if (!seen.has(id)) seen.set(id, {label:d.label, track:d.track ?? null, samples:[]});
      seen.get(id).samples.push(i);
    }
  });
  for (const [id, {label, track, samples}] of seen) {
    const pieces = runs(samples, i => holes.some(g => g.start < seconds[i] && g.end >= seconds[i]));
    if (track !== null) add({id, channel:'objects', kind:'track', label:`${label} #${trackName(track)}`, class:label, track,
      start:seconds[samples[0]], end:seconds[samples.at(-1)], sample:samples[0], samples_seen:samples.length,
      samples_missed:samples.at(-1) - samples[0] + 1 - samples.length,
      segments:pieces.map(([a, b]) => [round(seconds[a]), round(seconds[b])])});
    else pieces.forEach(([a, b], n) => add({id:`${id}-${n + 1}`, channel:'objects', kind:'sighting', label, class:label, track:null,
      start:seconds[a], end:seconds[b], sample:a, samples_seen:b - a + 1, samples_missed:0}));
  }

  // Rule observations, with this browser's review decision when there is one.
  const ids = new Set(run.events.map(e => e.id));
  const decisions = new Map(mergeRecognitionEvents(reviews.filter(e => ids.has(e.id)), run.events, {limit:Infinity}).map(e => [e.id, e]));
  receipt.events.forEach((event, i) => add({id:`rule-${event.id}`, channel:'rules', kind:'rule', label:event.rule, class:event.label,
    start:seconds[run.eventFrames[i]], end:seconds[run.eventFrames[i]], sample:run.eventFrames[i],
    score:event.score, review:decisions.get(`import-${event.id}`)?.status || 'pending'}));

  // Movement of one person. Link to the nearest analyzed sample only when it is close enough.
  const display = trace.frames.map((f, i) => ({...f, seconds:seconds[i]}));
  const looked = without([[0, reached]], holes.map(g => [g.start, g.end]));
  const measured = live ? {objects:looked} : {objects:looked, mouth:[], arms:[], posture:[]};
  // Where a track number could not be carried from one part to the next. The box may be the same thing or not.
  for (const [n, b] of (whole?.breaks ?? []).entries()) add({id:`break-${n + 1}`, channel:'objects', kind:'break', class:b.label, track:b.track,
    label:`${b.label} #${b.track}: the number starts again here. It may be a box that was followed before`, start:b.seconds, end:b.seconds,
    sample:nearest(trace.frames.map((f, i) => ({...f, seconds:seconds[i]})), b.seconds)?.index ?? null});
  const data = movement?.data;
  if (data) {
    const cells = usable => runs(data.samples.flatMap((s, i) => usable(s, i) ? [i] : []))
      .map(([a, b]) => [a / RATE, b === data.samples.length - 1 ? moved : (b + 1) / RATE]);
    measured.mouth = cells(s => s.gap !== null);
    measured.arms = cells(s => s.wrist !== null);
    measured.posture = data.motion ? cells((s, i) => data.motion.rows[i].legs || data.motion.rows[i].reach !== null) : [];
    const put = (channel, kind, label, list) => list.forEach(([a, b], n) => add({id:`${kind}-${n + 1}`, channel, kind, label,
      start:a / RATE, end:b / RATE, sample:nearest(display, a / RATE)?.index ?? null}));
    put('mouth', 'mouth', 'Mouth moving', data.mouth);
    if (data.sides) for (const side of ['left', 'right'])
      put('arms', `${side}-wrist`, `${side === 'left' ? 'Left' : 'Right'} wrist raised`, data.sides[side]);
    else put('arms', 'wrist', 'A wrist raised', data.arm);
    const motion = data.motion, by = (list, label) => list.filter(r => r.label === label).map(r => r.range);
    if (motion) {
      put('posture', 'standing', 'Standing-like posture', by(motion.poses, 'standing'));
      put('posture', 'seated', 'Seated-like posture', by(motion.poses, 'seated'));
      put('posture', 'reach', 'Arm extended', motion.reach.map(r => r.range));
      put('posture', 'rise', 'Possible rise to standing', by(motion.changes, 'rise'));
      put('posture', 'lower', 'Possible move to sitting', by(motion.changes, 'lower'));
      put('posture', 'right', 'Movement toward screen right', by(motion.travel, 'screen right'));
      put('posture', 'left', 'Movement toward screen left', by(motion.travel, 'screen left'));
    }
  }

  // Movement of each tracked person. The number ties it to that track's own boxes.
  const lanes = inParts ? inParts.lanes : people ? movementLanes(people.record, people) : [], why = {};
  const clip = ([a, b]) => [Math.min(a, extent), Math.min(b, extent)];
  for (const lane of lanes) {
    const channel = personId(lane.track), times = {};
    measured[channel] = lane.measured.map(clip).filter(([a, b]) => b > a);
    // Work that stopped early leaves the rest of a track unmeasured. That is not the person leaving.
    const halt = inParts ? Infinity : people.record.seconds.at(-1), last = seconds[seen.get(`track-${lane.track}`).samples.at(-1)];
    why[channel] = !inParts && people.record.stopped && last > halt ? [...lane.gaps, {reason:people.record.stopped, start:halt, end:last}] : lane.gaps;
    for (const e of lane.found) add({id:`${channel}-${e.kind}-${times[e.kind] = (times[e.kind] || 0) + 1}`, channel, kind:e.kind,
      label:e.label, track:lane.track, start:clip([e.start, e.end])[0], end:clip([e.start, e.end])[1], sample:nearest(display, e.start)?.index ?? null});
  }
  // Patterns over time come from the same tracks, so they cover no more time than objects do.
  const areas = patterns ? [...ruleAreas(trace), ...(patterns.areas || [])] : [];
  const settings = {...defaultSettings, ...patterns?.settings}, fixedCamera = Boolean(patterns?.fixedCamera);
  const found = patterns && findPatterns(trace.frames, seconds, {settings, areas, fixedCamera, trackName, cuts:live?.gaps.map(g => [g.start, g.end]), shifts}), withheld = {};
  if (found) {
    const whole = without(measured.objects, [...found.breaks, ...(found.full === null ? [] : [[found.full, extent]])]);
    const untrackedRun = tracking ? null : 'these results have no tracks';
    withheld.areas = untrackedRun || (areas.length ? null : 'no area is set');
    withheld.travel = untrackedRun || (fixedCamera ? null : 'the camera was not declared fixed');
    withheld.near = untrackedRun;
    withheld.together = withheld.vehicles = withheld.travel;
    for (const {id} of patternChannels) measured[id] = withheld[id] ? [] : id === 'near' ? without(whole, found.crowded) : PLACED.includes(id) ? without(whole, shifts) : whole;
    for (const {segments, ...e} of found.entries) add(segments ? {...e, segments:segments.map(s => s.map(round))} : e);
  }
  // Picture health, from the pictures it looked at. A stopped check leaves the rest not measured.
  if (healthFailed) { measured.picture = []; why.picture = [{reason:'health-failed', start:0, end:extent}]; }
  if (health) {
    const rows = health.record.samples, last = rows.at(-1).t + health.record.interval_seconds;
    // A finished check covers the length it was asked to check, not whatever the recording turns out to be: a recording longer
    // than that (one analyzed only up to the limit on parts, say) keeps its tail not measured. A difference smaller than the
    // time between two pictures is only the two clocks rounding differently.
    const asked = health.record.extent_seconds, whole = extent - asked <= health.record.interval_seconds;
    measured.picture = live ? without([[rows[0].t, extent]], holes.map(g => [g.start, g.end]))
      : [[rows[0].t, Math.min(extent, health.record.stopped ? last : whole ? Math.max(last, extent) : Math.max(last, asked))]].filter(([a, b]) => b > a);
    sick.forEach((e, n) => add({id:`picture-${e.kind}-${n + 1}`, channel:'picture', kind:`picture-${e.kind}`, label:healthLabels[e.kind], start:Math.min(e.start, extent), end:Math.min(e.end, extent),
      sample:nearest(display, e.start)?.index ?? null, ...(e.detail ? {detail:e.detail} : {})}));
  }
  // The printed clock: known time, and where it jumps or stands still.
  const shown = clocked ? clockLanes(clocked, extent) : null;
  if (shown) {
    measured.clock = shown.measured;
    for (const e of shown.entries) add({...e, sample:nearest(display, e.start)?.index ?? null});
  }
  // What was heard. Each kind states its own unmeasured time, because the models can be missing while loudness is not.
  const heard = sound ? soundLanes(sound.record, extent) : null;
  if (heard) {
    Object.assign(measured, heard.measured);
    for (const e of heard.entries) add({...e, sample:nearest(display, e.start)?.index ?? null});
  }
  const thinned = live?.thinned ?? [];
  const liveGap = (a, b) => [...new Set(holes.filter(g => g.start < b - 1e-6 && g.end > a + 1e-6).map(g => holeText[g.reason]))].join(', ') || null;
  const patternGap = (channel, a, b) => withheld[channel] || liveGap(a, b) || (PLACED.includes(channel) && shifts.some(([x, y]) => a >= x - 1e-3 && a < y + 1e-3) ? 'the picture shifted or changed' : null) || (found.breaks.some(([x, y]) => a >= x - 1e-3 && a < y) ? (thinned.some(t => a >= t.start - 1e-3 && a < t.end) ? 'older samples were thinned' : 'no picture was checked often enough') :
    found.full !== null && a >= found.full - 1e-3 ? 'the list is full' : found.crowded.some(([x, y]) => a >= x - 1e-3 && a < y) ? 'too many people to compare' : null);

  // One short entry per reason a stretch was not measured, taken from the measurement itself.
  const reasonsIn = (channel, a, b) => [...new Set((why[channel] || []).filter(g => g.start < b - 1e-3 && g.end > a + 1e-3).map(g => gapReasons[g.reason] ?? partReasons[g.reason]))];

  entries.sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1));
  // Only flickering results without tracks can exceed the bound. Stop claiming
  // coverage where the list stops, so later moments never read as empty.
  const spare = Math.max(0, MAX_ENTRIES - entries.filter(e => e.kind !== 'sighting').length);
  const dropped = new Set(entries.filter(e => e.kind === 'sighting').slice(spare));
  if (dropped.size) {
    measured.objects = [[0, [...dropped][0].start]].filter(([, b]) => b > 0);
    entries.splice(0, entries.length, ...entries.filter(e => !dropped.has(e)));
  }

  // State where each channel looked, and where it did not, as entries of their own.
  const coverageRows = [], tracked = new Map(lanes.map(l => [personId(l.track), l.track]));
  const name = channel => tracked.has(channel) ? personLabel(tracked.get(channel)) : measuredName[channel];
  const because = (channel, a, b) => {
    if (channel === 'objects' && liveGap(a, b)) return ` (${liveGap(a, b)})`;
    if (patternChannels.some(c => c.id === channel)) { const reason = patternGap(channel, a, b); return reason ? ` (${reason})` : ''; }
    if (channel === 'clock') return ' (the clock could not be read)';
    if (heard && soundChannels.some(c => c.id === channel)) return ` (${heard.why(channel, a, b)})`;
    const list = reasonsIn(channel, a, b); return list.length ? ` (${list.join(', ')})` : tracked.has(channel) ? ' (not in view)' : ''; };
  if (people && !movement) { delete measured.arms; delete measured.posture; }
  for (const [channel, intervals] of Object.entries(measured)) {
    const gaps = outside(intervals, extent), sum = list => round(list.reduce((n, [a, b]) => n + b - a, 0));
    coverageRows.push({channel, status:!intervals.length ? 'not-measured' : gaps.length ? 'partial' : 'measured',
      measured_seconds:sum(intervals), unmeasured_seconds:sum(gaps)});
    const put = (kind, list) => list.forEach(([a, b], n) => entries.push({id:`${kind}-${channel}-${n + 1}`, channel, kind,
      label:name(channel) + (kind === 'measured' ? ': measured here' : ': not measured' + because(channel, a, b)), start:round(a), end:round(b),
      // Without a close sample the player opens the interval's own time.
      sample:nearest(display, a)?.index ?? null}));
    put('measured', intervals); put('not-measured', gaps);
  }

  const record = {
    schema:CONTEXT_SCHEMA, method:CONTEXT_METHOD, qualification:'HOLD', review_required:true,
    source:{kind:live ? 'live' : whole ? 'recording-in-parts' : 'recording', sha256:source, camera:receipt.camera, fingerprint_matched:Boolean(sourceMatched)},
    time:{extent_seconds:round(extent), length_known:length !== null, basis:live ? receipt.decision_clock : verified ? 'source-pts' : 'estimated-from-frame-rate',
      sample_interval_seconds:round(interval)},
    analysis:{state:receipt.state, sampled_frames:count, stride:receipt.stride, model_sha256:receipt.model_sha256,
      rules_sha256:receipt.rules_sha256, tracker:tracking?.method ?? null, sighting_score:SIGHTING_SCORE,
      untracked_detections:untracked, tracks_dropped:tracking?.tracks_dropped ?? 0},
    movement:data ? {model:data.model ?? null, samples:data.samples.length, samples_per_second:RATE,
      fixed_camera_declared:Boolean(data.motion?.fixedCamera), linked_to_track:false,
      ...(movement.copySha ? {measured_on_copy_sha256:movement.copySha} : {})} : null,
    people:inParts ? {model:people.record.model?.name ?? null, method:WHOLE_MOVEMENT_METHOD, moments:inParts.moments,
      fixed_camera_declared:Boolean(people.fixedCamera), tracks:lanes.map(l => l.track), tracks_omitted:inParts.tracksOmitted, stopped:inParts.stopped, linked_to_track:true,
      in_parts:{parts:people.record.parts.length, parts_measured:people.record.parts.filter(p => p.state === 'measured').length, budget_seconds:people.record.budget_seconds,
        used_seconds:people.record.used_seconds, left_out:inParts.leftOut, tracks_without_row:inParts.rowsOmitted}} :
      people ? {model:people.record.model.name, method:people.record.method, moments:people.record.seconds.length,
      fixed_camera_declared:Boolean(people.fixedCamera), tracks:lanes.map(l => l.track), tracks_omitted:people.record.tracks_omitted,
      stopped:people.record.stopped, linked_to_track:true} : null,
    patterns:found ? {method:PATTERN_METHOD, settings, definitions:patternDefinitions, fixed_camera_declared:fixedCamera,
      areas:areas.map(a => ({name:a.name, rect:a.rect, classes:a.labels ?? null, from:a.from ?? 'reviewer'})), entries_omitted:found.omitted} : null,
    picture_health:health ? {method:HEALTH_METHOD, settings:healthUsed, definitions:healthDefinitions, moments:health.record.samples.length, interval_seconds:health.record.interval_seconds,
      stopped:health.record.stopped, shifted_while_declared_fixed:fixedCamera && shifts.length > 0} : null,
    printed_clock:clocked && {method:CLOCK_METHOD, definitions:clockDefinitions, confirmed_by_person:true, dated:clocked.dated, date_order:clocked.order, segments:clocked.segments, stops:clocked.stops,
      jumps:clocked.jumps, misread:clocked.misread, readings:clocked.asked, entries_omitted:shown.omitted, time_zone:null},
    sound:sound ? {method:SOUND_METHOD, definitions:soundDefinitions, track:sound.record.track, read_until:sound.record.read_until, stopped:sound.record.stopped,
      speech:{state:sound.record.speech.state, model:sound.record.speech.model}, sounds:{state:sound.record.sounds.state, model:sound.record.sounds.model},
      loud:{settings:sound.record.loud.settings ?? null, omitted:sound.record.loud.omitted}, speakers_identified:false} : null,
    live:live && {started_at:live.started_at, running:live.running, window_seconds:live.window_seconds, sessions:live.sessions, dropped_frames:live.dropped_frames,
      gaps:live.gaps.map(g => ({start:round(g.start), end:round(g.end), reason:g.reason})),
      keep_seconds:live.keep_seconds ?? live.window_seconds, limits:live.limits ?? null, recording:null, saved_at:live.saved_at ?? null,
      thinned:thinned.map(t => ({start:round(t.start), end:round(t.end), interval_seconds:t.interval_seconds}))},
    whole:whole && {method:whole.method, run:whole.key, recording:whole.recording, length_known:whole.length_known, link_iou:whole.link_iou, track_links:whole.links,
      parts:whole.parts, gaps:whole.gaps, breaks:whole.breaks},
    // With a lane for each person, the rows for one unlinked person appear only when that was measured too.
    channels:[...channels.filter(c => !live || ['objects', 'rules'].includes(c.id)).filter(c => !people || movement || !['arms', 'posture'].includes(c.id)),
      ...(patterns ? patternChannels : []), ...(health || healthFailed ? [pictureChannel] : []), ...(sound ? soundChannels : []), ...(clocked ? [clockChannel] : []),
      ...lanes.map(l => ({id:personId(l.track), label:personLabel(l.track)}))],
    coverage:coverageRows, entries, entries_omitted:dropped.size,
  };
  record.summary = summarize(record);
  record.limits = [
    'Joined from sampled detections, rules and movement estimates. Each needs human review; accuracy is unmeasured.',
    'A track follows one box. It is not a person, and one person can have several tracks.',
    ...(live ? ['Made live, with no recording behind it. Nothing here can be played back.', 'Track numbers start again with each AI session, so nobody is followed across a stop or a disconnect.',
      'Times come from this browser’s clock when it captured each picture. The camera’s own delay is unknown.', 'Raised wrists, posture and mouth movement are not measured live.'] : []),
    ...thinned.map(t => `From ${clock(t.start)} to ${clock(t.end)} only one sample in about ${t.interval_seconds} seconds was kept, to stay inside the memory limit. Anything in view for less than that may be missing there, and time in areas, direction and nearness are not measured there unless the longest break allows it.`),
    ...(live?.saved_at ? ['Opened from a saved file. It cannot be added to, and there is no recording to check it against.'] : []),
    ...(live && health ? ['Live picture health compares small grey copies of pictures already taken for AI, about every 2 seconds. The copies are not kept.'] : []),
    ...(whole ? [`Analyzed in ${whole.parts.length} parts and joined. A track number carries from one part to the next only when its box overlaps by at least ${Math.round(whole.link_iou * 100)}% on pictures both parts looked at.`,
      'After a part that was not measured, track numbers start again and nothing is followed across it.',
      'A rule that was already met before a part began is not repeated, so a rule whose waiting time is longer than the replay before each part can be reported late or twice.'] : []),
    ...(whole && !whole.length_known ? ['The recording is longer than one run may cover. Its full length is not known, and the rest was not measured.'] : []),
    ...(!live && (movement || !people) ? ['Movement measured in the browser covers one person in view and is not linked to a track.'] : []),
    ...(people ? ['Each person lane follows one track number. After people overlap, a number can continue on the other person.'] : []),
    ...(people ? ['The pose model was made for one person within about 4 meters, and its maker lists surveillance and identity recognition as unintended uses. Do not act on these lanes without watching the video.'] : []),
    ...(people && !people.fixedCamera ? ['The camera was not declared fixed, so direction and sitting or standing changes are left out.'] : []),
    ...(inParts ? [...movementSummary(people.record, run), 'Movement is measured inside each part by itself. A movement that runs across the join between two parts is listed as two.'] : []),
    ...(healthFailed ? ['Picture health was asked for and could not be checked, so its row reads not measured. The other rows do not depend on it.'] : []),
    ...(!inParts && people?.record.stopped ? [`Movement was not measured to the end: ${gapReasons[people.record.stopped]}.`] : []),
    ...(!inParts && people?.record.tracks_omitted ? [`${plural(people.record.tracks_omitted, 'shorter person track')} ${people.record.tracks_omitted === 1 ? 'was' : 'were'} not measured for movement.`] : []),
    ...(found ? ['Patterns are arithmetic on boxes, using the thresholds stored in this record. They do not show why anyone moved, waited or came back.',
      'Entries, exits and returns follow one track number. Somebody who was lost and found again has a new number, so returns are undercounted.',
      'Near means close in the picture. People at different distances from the camera can look close, and being near does not show that they know each other.'] : []),
    ...(found && areas.length ? ['Areas are fixed rectangles on the picture. They are wrong if the camera moved.'] : []),
    ...(found && fixedCamera ? ['Objects with people and vehicles stopping are positions of boxes. An object “beside” a person is near them in the picture, which does not show whose it is, who put it there or who took it.',
      'An object whose box was lost and found again has a new number, so its arrival is not known and it is not listed as staying. An object hidden behind something reads the same as one that is gone, so a place must be back in view before anything is said.'] : []),
    ...(health ? ['Picture health looks at one small picture every ' + health.record.interval_seconds + ' seconds. A shorter change between two of them is missed.',
      'Dark, no detail and no change are measurements of the picture. Night, fog, a blank wall or a still scene read the same as a failed or covered camera.',
      'A shift is found by comparing whole pictures. Something large moving across most of the view can read as a shift, and a slow drift can be missed.'] : []),
    ...(health && fixedCamera && shifts.length ? ['“This camera does not move” was ticked, but the picture shifted or changed. Direction of travel, objects with people and vehicles stopping are not measured during those stretches, and nothing is followed across them. Areas drawn before a shift may no longer fit.'] : []),
    ...(sound ? soundLimits(sound.record) : []),
    ...(clocked ? clockLimits : []),
    ...(found?.omitted ? [`The pattern list is full. ${found.omitted} later ${found.omitted === 1 ? 'entry was' : 'entries were'} left out and that time is marked not measured.`] : []),
    'Mouth movement does not show that anyone spoke. Movements do not show emotion, intent or identity.',
    'Time marked not measured says nothing about what happened then. Not finding something does not show it was absent.',
    ...(dropped.size ? [`The list is full. ${plural(dropped.size, 'later sighting')} were left out and that time is marked not measured.`] : []),
    ...(verified || live ? [] : ['Times are estimated from the frame rate in the file.']),
    ...(untracked ? [`${plural(untracked, 'detection')} did not join a track and are not listed.`] : []),
  ];
  return record;
}

// Fixed sentences over the finished entries. Every sentence names the entries it rests on.
export function summarize(record) {
  const {entries, coverage, time, live} = record, trackName = live ? liveTrackName : String, out = [];
  const pick = (kind, channel) => entries.filter(e => e.kind === kind && (!channel || e.channel === channel));
  const say = (text, refs) => out.push({text, refs:refs.map(e => e.id)});
  const row = id => coverage.find(c => c.channel === id);
  const total = clock(time.extent_seconds);

  const skipped = pick('not-measured', 'objects'), looked = pick('measured', 'objects')[0] ?? skipped[0];
  if (live) {
    const checked = pick('measured', 'objects');
    say(`The camera was checked for ${row('objects').measured_seconds.toFixed(1)} of ${time.extent_seconds.toFixed(1)} seconds` +
      `${time.sample_interval_seconds ? `, about every ${time.sample_interval_seconds.toFixed(2)} seconds` : ''}.`, checked.length ? checked : skipped);
    // Name every reason, longest gap first.
    for (const gap of [...skipped].sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start).slice(0, 4))
      say(`Not measured ${when(gap)}${gap.label.slice(gap.label.indexOf(' ('))}.`, [gap]);
    if (skipped.length > 4) say(`${plural(skipped.length - 4, 'shorter gap')} also not measured.`, skipped);
    for (const t of live.thinned ?? []) say(`Older samples were thinned: from ${clock(t.start)} to ${clock(t.end)} one in about ${t.interval_seconds} seconds was kept.`, checked.length ? [checked[0]] : skipped.slice(0, 1));
  } else say(`People and objects were checked about every ${time.sample_interval_seconds.toFixed(2)} seconds ${when(looked)}` +
    (time.length_known ? ` of a ${total} recording.` : '. The full length of the recording is not known.'), [looked]);
  if (!live && skipped.length) say(skipped.length > 4 ? `People and objects were not measured in ${skipped.length} stretches, ${row('objects').unmeasured_seconds.toFixed(1)} seconds in all. The first is ${when(skipped[0])}${skipped[0].label.includes(' (') ? skipped[0].label.slice(skipped[0].label.indexOf(' (')) : ''}.`
    : `People and objects were not measured ${skipped.map(e => when(e) + (record.whole && e.label.includes(' (') ? e.label.slice(e.label.indexOf(' (')) : '')).join(' or ')}.`, skipped);
  if (record.whole) {
    const {parts} = record.whole, done = parts.filter(p => p.state === 'measured').length;
    say(done === parts.length ? `The recording was analyzed in ${plural(parts.length, 'part')}, joined here into one timeline.`
      : `${done} of ${plural(parts.length, 'part')} of the recording ${done === 1 ? 'has' : 'have'} a result. The rest is marked not measured.`, [looked]);
    const stops = pick('break');
    if (stops.length) say(`Track numbers could not be carried across a part boundary ${times(stops.length)}, first at ${clock(stops[0].start)}. A number that starts there may be a box that was followed before.`, stops);
  }

  const things = entries.filter(e => e.kind === 'track' || e.kind === 'sighting'), classes = new Map();
  for (const e of things) classes.set(e.class, [...(classes.get(e.class) || []), e]);
  if (!things.length) say('No person or object was followed in the part that was checked.', [looked]);
  const ranked = [...classes].sort(([a, x], [b, y]) => y.length - x.length || (a < b ? -1 : 1));
  for (const [name, list] of ranked.slice(0, 6)) {
    const longest = [...list].sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
    const tracked = list[0].kind === 'track';
    if (list.length === 1) say(tracked ? `One “${name}” track, ${when(list[0])}.` : `“${name}” was detected ${when(list[0])}.`, longest);
    else say(tracked ? `${list.length} “${name}” tracks, at most ${most(list)} in view at once. The longest is ${when(longest[0])}.`
      : `“${name}” was detected in ${list.length} separate stretches. The longest is ${when(longest[0])}.`, longest);
  }
  if (ranked.length > 6) say(`${plural(ranked.length - 6, 'more type')} of object also appeared: ${ranked.slice(6, 12).map(([n]) => `“${n}”`).join(', ')}${ranked.length > 12 ? ' and others' : ''}.`,
    ranked.slice(6).flatMap(([, list]) => list));

  const rules = new Map();
  for (const e of pick('rule')) rules.set(e.label, [...(rules.get(e.label) || []), e]);
  if (!rules.size) say('No rule was met in the part that was checked.', [looked]);
  for (const [name, list] of [...rules].slice(0, 6)) {
    const state = s => list.filter(e => e.review === s).length;
    const marks = ['confirmed', 'dismissed'].filter(state).map(s => `${state(s)} ${s}`);
    say(`The rule “${name}” was met ${times(list.length)}${list.length > 1 ? ', first' : ''} at ${clock(list[0].start)}${marks.length ? ` (${marks.join(', ')} in review)` : ''}.`, list);
  }
  if (rules.size > 6) say(`${plural(rules.size - 6, 'other rule')} also had observations.`, [...rules.values()].slice(6).flat());

  if (record.patterns) describePatterns(record, say);
  if (record.picture_health) describePicture(record, say);
  if (record.printed_clock) describeClock(record, say, {clock, times});
  if (record.sound) describeSound(record, say, {clock, when, times, plural});

  for (const [id, kinds] of live ? [] : [['mouth', ['mouth']], ['arms', ['left-wrist', 'right-wrist', 'wrist']],
    ['posture', ['standing', 'seated', 'reach', 'rise', 'lower', 'right', 'left']]]) {
    if (!row(id)) continue;
    const where = pick('measured', id), missing = pick('not-measured', id);
    if (!where.length) { say(`${measuredName[id]}: not measured anywhere in this recording.`, missing); continue; }
    let any = false;
    for (const kind of kinds) {
      const list = pick(kind, id); if (!list.length) continue;
      any = true;
      say(`${list[0].label} ${times(list.length)}${list.length > 1 ? ', first' : ''} ${when(list[0])}.` +
        (kind === 'mouth' ? ' This does not show that anyone was speaking.' : ''), list);
    }
    if (!any) say(`${measuredName[id]}: nothing found in the ${row(id).measured_seconds.toFixed(1)} seconds that could be measured.`, where);
    if (missing.length) say(`${measuredName[id]}: not measured for ${row(id).unmeasured_seconds.toFixed(1)} of ${time.extent_seconds.toFixed(1)} seconds.`, missing);
  }
  const followed = (record.people?.tracks || []).map(track => [track, personId(track)]);
  for (const [track, id] of followed.slice(0, 6)) {
    const own = entries.filter(e => e.channel === id), where = own.filter(e => e.kind === 'measured');
    if (!where.length) { say(`Person #${track}: movement could not be measured.`, own); continue; }
    const followedFor = entries.find(e => e.id === `track-${track}`), blind = own.filter(e => e.kind === 'not-measured' && !e.label.endsWith('(not in view)'));
    const parts = movementKinds.map(kind => own.filter(e => e.kind === kind)).filter(list => list.length);
    for (const list of parts) say(`Person #${track}: ${list[0].label.toLowerCase()} ${times(list.length)}${list.length > 1 ? ', first' : ''} ${when(list[0])}.`, list);
    if (!parts.length) say(`Person #${track}: no listed movement found in the ${row(id).measured_seconds.toFixed(1)} seconds that could be measured.`, where);
    if (followedFor && blind.length) say(`Person #${track}: movement not measured ${blind.slice(0, 3).map(when).join(', ')}${blind.length > 3 ? ` and ${blind.length - 3} more times` : ''}.`, blind);
  }
  if (followed.length > 6) say(`${plural(followed.length - 6, 'more person lane')} also measured.`,
    followed.slice(6).map(([, id]) => entries.find(e => e.channel === id)));
  const mouths = pick('mouth'), wrists = entries.filter(e => e.channel === 'arms' && e.kind.endsWith('wrist'));
  const pairs = mouths.flatMap(m => wrists.filter(w => w.start <= m.end && m.start <= w.end).map(w => [m, w]));
  const overlap = pairs.length && Math.max(pairs[0][0].start, pairs[0][1].start);
  if (pairs.length) say(`A wrist was raised while the mouth was moving, first at ${clock(overlap)}. The timing alone does not show what it meant.`,
    // The entry that starts second opens the overlap itself.
    [...new Set(pairs.flatMap(pair => pair.sort((a, b) => b.start - a.start)))]);
  return out;
}

function describePatterns({entries, coverage, patterns, live}, say) {
  const trackName = live ? liveTrackName : String;
  const of = (channel, ...kinds) => entries.filter(e => e.channel === channel && (!kinds.length || kinds.includes(e.kind)));
  const open = id => coverage.find(c => c.channel === id).status !== 'not-measured';
  const big = text => text[0].toUpperCase() + text.slice(1), stay = e => e.end - e.start;
  const began = {'first-seen':'already inside when first seen'};
  const ended = {lost:'the box was lost there', 'not-checked':'no later picture was checked in time', end:'still inside at the last sample'};
  const names = [...new Set(patterns.areas.map(a => a.name))];
  if (open('areas')) for (const name of names.slice(0, 4)) {
    const visits = of('areas', 'visit').filter(e => e.area === name);
    if (!visits.length) { say(`${name}: no track stayed inside for ${patterns.settings.settle_seconds} seconds in the part that was checked.`, of('areas', 'measured')); continue; }
    const longest = [...visits].sort((a, b) => stay(b) - stay(a) || a.start - b.start)[0], who = new Set(visits.map(e => e.track)).size;
    const notes = [began[longest.began], ended[longest.ended]].filter(Boolean);
    say(`${name}: ${plural(who, 'track')}, ${plural(visits.length, 'visit')}. The longest is ${longest.class} #${trackName(longest.track)}, ${stay(longest).toFixed(1)} seconds ${when(longest)}${notes.length ? ` (${notes.join('; ')})` : ''}.`,
      [longest, ...visits.filter(e => e !== longest)]);
    for (const [kind, verb] of [['enter', 'entered'], ['exit', 'left']]) {
      const list = of('areas', kind).filter(e => e.area === name);
      if (list.length) say(`${name} was ${verb} ${times(list.length)}${list.length > 1 ? ', first' : ''} at ${clock(list[0].start)}, by ${list[0].class} #${trackName(list[0].track)}.`, list);
    }
  }
  if (open('areas') && names.length > 4) say(`${plural(names.length - 4, 'more area')} also checked.`, of('areas').filter(e => !names.slice(0, 4).includes(e.area)).concat(of('areas', 'measured')));
  const byId = new Map(entries.map(e => [e.id, e])), returns = of('areas', 'return');
  for (const e of returns.slice(0, 4)) say(`${big(e.label)} ${times(e.visits - 1)} after leaving, next at ${clock(byId.get(e.refs[1]).start)}.`, [byId.get(e.refs[1]), e, ...e.refs.filter((_, i) => i !== 1).map(id => byId.get(id))]);
  if (returns.length > 4) say(`${plural(returns.length - 4, 'more track')} also came back to an area.`, returns.slice(4));
  for (const kind of ['travel-left', 'travel-right', 'travel-up', 'travel-down']) {
    const list = of('travel', kind); if (!list.length) continue;
    say(`Movement ${list[0].label.split(' moved ')[1]} ${times(list.length)}${list.length > 1 ? ', first' : ''} ${when(list[0])}, by ${list[0].class} #${trackName(list[0].track)}.`, list);
  }
  if (open('travel') && !of('travel').some(e => e.kind.startsWith('travel-'))) say(`No track moved ${Math.round(patterns.settings.travel_share * 100)}% of the picture one way in the part that was checked.`, of('travel', 'measured'));
  const near = of('near', 'near').sort((a, b) => stay(b) - stay(a) || a.start - b.start);
  if (near.length) say(`People were near each other in the picture ${times(near.length)}. The longest is person #${trackName(near[0].tracks[0])} and person #${trackName(near[0].tracks[1])}, ${stay(near[0]).toFixed(1)} seconds ${when(near[0])}.`, near);
  else if (open('near') && new Set(entries.filter(e => e.kind === 'track' && e.class === 'person').map(e => e.track)).size > 1)
    say(`No two people were near each other for ${patterns.settings.near_seconds} seconds in the part that was checked.`, of('near', 'measured'));
  // Objects with people and vehicles stopping. Each sentence is the entry's own wording.
  const things = entries.filter(e => e.kind === 'track' && e.class !== 'person');
  for (const [channel, none] of [['together', 'No object was seen to come into view beside a person and stay, or to be gone from its place after being beside one, in the part that was checked.'],
    ['vehicles', `No vehicle was seen to stand still for ${patterns.settings.stop_seconds} seconds and then move in the part that was checked.`]]) {
    const list = of(channel).filter(e => !['measured', 'not-measured'].includes(e.kind));
    for (const e of list.slice(0, 4)) say(`${big(e.label)}.`, [e, ...e.refs.map(id => byId.get(id)).filter(Boolean)]);
    if (list.length > 4) say(`${plural(list.length - 4, 'more entry').replace('entrys', 'entries')} under ${channel === 'together' ? 'objects with people' : 'vehicles stopping'}.`, list.slice(4));
    const own = things.filter(e => (channel === 'vehicles') === VEHICLES.includes(e.class));
    if (!list.length && open(channel) && own.length) say(none, of(channel, 'measured'));
  }
}

// What the picture itself did, when that was checked.
function describePicture({entries, coverage, picture_health:health, patterns}, say) {
  const row = coverage.find(c => c.channel === 'picture'), looked = entries.filter(e => e.channel === 'picture' && e.kind === 'measured');
  if (!row || row.status === 'not-measured') return;
  const words = {'picture-dark':'was dark', 'picture-covered':'had almost no detail (covered or blank)', 'picture-frozen':'did not change at all', 'picture-moved':'shifted as a whole (the camera moved)', 'picture-changed':'changed everywhere at once (a zoom, a cut or the light)'};
  let any = false;
  for (const [kind, text] of Object.entries(words)) {
    const list = entries.filter(e => e.kind === kind); if (!list.length) continue;
    any = true;
    say(`The picture ${text} ${times(list.length)}${list.length > 1 ? ', first' : ''} ${when(list[0])}.`, list);
  }
  if (!any) say(`Picture health: nothing dark, blank, unchanging or shifted at the ${health.moments} moments checked, one every ${health.interval_seconds} seconds.`, looked);
  if (health.shifted_while_declared_fixed) say('“This camera does not move” is ticked, but the picture shifted or changed. Direction of travel, objects with people and vehicles stopping are not measured there, and areas may no longer fit.',
    entries.filter(e => e.kind === 'picture-moved' || e.kind === 'picture-changed'));
  if (health.stopped) say('The picture health check stopped early. The rest is not measured.', entries.filter(e => e.channel === 'picture' && e.kind === 'not-measured'));
}

// Largest number of tracks sharing one moment. Ends are inclusive: both endpoints were observed.
function most(list) {
  const marks = list.flatMap(e => (e.segments || [[e.start, e.end]]).flatMap(([a, b]) => [[a, 0], [b, 1]]))
    .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let now = 0, top = 0;
  for (const [, end] of marks) { now += end ? -1 : 1; top = Math.max(top, now); }
  return top;
}

// What the record says about one moment, keeping "not measured" separate from "nothing found".
export function contextAt(record, seconds) {
  const near = .5 / RATE, inside = (a, b) => seconds >= a - near && seconds <= b + near;
  return record.channels.filter(c => c.id !== 'rules' || record.entries.some(e => e.kind === 'rule')).map(({id, label}) => {
    const source = id === 'rules' ? 'objects' : id;
    const blind = record.entries.some(e => e.kind === 'not-measured' && e.channel === source && seconds >= e.start && (seconds < e.end || e.end >= record.time.extent_seconds));
    const found = record.entries.filter(e => e.channel === id && !['measured', 'not-measured', 'break'].includes(e.kind) &&
      (e.segments || [[e.start, e.end]]).some(([a, b]) => inside(a, b)));
    return {channel:id, label, status:found.length ? 'found' : blind ? 'not-measured' : 'nothing-found', entries:found};
  });
}

export function contextExport(record, generatedAt = new Date().toISOString()) {
  return JSON.stringify({...record, generated_at:generatedAt}, null, 2);
}
export const channelLabel = (record, id) => record.channels.find(c => c.id === id)?.label ?? id;
