import { mergeRecognitionEvents } from './recognition.mjs';
import { nearest } from './kinescope.mjs';
import { checkMovement, gapReasons, movementKinds, movementLanes } from './track-movement.mjs';

// One account of one recording. Joins results the app already has; it runs no
// model and infers nothing between the pieces. Speech guesses never enter it.
export const CONTEXT_SCHEMA = 'intelligent-dvr.context-timeline.v2';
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
const personId = track => `person-${track}`, personLabel = track => `Person #${track} movement`;
// Measured channels only. Rules are decided on the same samples as objects.
const measuredName = {objects:'People and objects', mouth:'Mouth movement', arms:'Raised wrists', posture:'Posture and reach'};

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
function runs(positions) {
  const out = [];
  for (const i of positions) {
    const last = out.at(-1);
    if (last && i === last[1] + 1) last[1] = i; else out.push([i, i]);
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

/**
 * run: value returned by parseRecognition.
 * movement: {hash, data} from the movement panel, or null.
 * people: {record, fixedCamera} with movement measured for each tracked person, or null.
 * duration: length the player reported for the matched file, if known.
 */
export function buildContext(run, {movement = null, people = null, reviews = [], duration = null, sourceMatched = false} = {}) {
  const {receipt, trace, tracking, timeline} = run;
  const source = receipt.source_sha256;
  if (movement && (movement.hash !== source || (movement.data?.sourceHash && movement.data.sourceHash !== source)))
    throw Error('These movement measurements belong to a different recording.');
  if (people) checkMovement(people.record, run);
  const seconds = trace.frames.map((f, i) => timeline ? timeline[i].seconds : f.seconds);
  const verified = Boolean(timeline) || receipt.decision_clock === 'source-pts-v1';

  // How far the analysis reached, and how long the recording is.
  const count = seconds.length, lastSample = seconds[count - 1];
  const interval = count > 1 ? (lastSample - seconds[0]) / (count - 1) : receipt.stride / receipt.fps_metadata;
  const coverage = receipt.media_coverage;
  const decoded = coverage?.termination === 'source-end' && finite(coverage.decoded_duration_seconds)
    ? coverage.decoded_duration_seconds : null;
  const reported = finite(duration) && duration > 0 && duration >= lastSample ? duration : null;
  const moved = movement ? movement.data.duration : 0;
  // Movement data was already matched to the player's length for this file.
  const length = decoded ?? reported ?? (movement ? moved : null);
  // End of the last frame the analysis is known to have read. Always after zero.
  const readEnd = trace.frames[count - 1].source_end_seconds ??
    (timeline ? lastSample + 1 / receipt.fps_metadata : receipt.frames_read / receipt.fps_metadata);
  const extent = length === null ? Math.max(readEnd, lastSample) : Math.max(length, lastSample, moved);
  // A finished analysis covers the few frames after its final sample. One that
  // stopped at a limit does not, however close to the end it stopped.
  const stopped = receipt.state === 'partial' && coverage?.termination !== 'source-end';
  const reached = decoded !== null || (!stopped && extent - lastSample <= interval + .05) ? extent : Math.min(extent, readEnd);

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
    const pieces = runs(samples);
    if (track !== null) add({id, channel:'objects', kind:'track', label:`${label} #${track}`, class:label, track,
      start:seconds[samples[0]], end:seconds[samples.at(-1)], sample:samples[0], samples_seen:samples.length,
      samples_missed:samples.at(-1) - samples[0] + 1 - samples.length,
      segments:pieces.map(([a, b]) => [round(seconds[a]), round(seconds[b])])});
    else pieces.forEach(([a, b], n) => add({id:`${id}-${n + 1}`, channel:'objects', kind:'sighting', label, class:label, track:null,
      start:seconds[a], end:seconds[b], sample:a, samples_seen:b - a + 1, samples_missed:0}));
  }

  // Rule observations, with this browser's review decision when there is one.
  const ids = new Set(run.events.map(e => e.id));
  const decisions = new Map(mergeRecognitionEvents(reviews.filter(e => ids.has(e.id)), run.events).map(e => [e.id, e]));
  receipt.events.forEach((event, i) => add({id:`rule-${event.id}`, channel:'rules', kind:'rule', label:event.rule, class:event.label,
    start:seconds[run.eventFrames[i]], end:seconds[run.eventFrames[i]], sample:run.eventFrames[i],
    score:event.score, review:decisions.get(`import-${event.id}`)?.status || 'pending'}));

  // Movement of one person. Link to the nearest analyzed sample only when it is close enough.
  const display = trace.frames.map((f, i) => ({...f, seconds:seconds[i]}));
  const measured = {objects:[[0, reached]], mouth:[], arms:[], posture:[]};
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
  const lanes = people ? movementLanes(people.record, people) : [], why = {};
  const clip = ([a, b]) => [Math.min(a, extent), Math.min(b, extent)];
  for (const lane of lanes) {
    const channel = personId(lane.track), times = {};
    measured[channel] = lane.measured.map(clip).filter(([a, b]) => b > a);
    // Work that stopped early leaves the rest of a track unmeasured. That is not the person leaving.
    const halt = people.record.seconds.at(-1), last = seconds[seen.get(`track-${lane.track}`).samples.at(-1)];
    why[channel] = people.record.stopped && last > halt ? [...lane.gaps, {reason:people.record.stopped, start:halt, end:last}] : lane.gaps;
    for (const e of lane.found) add({id:`${channel}-${e.kind}-${times[e.kind] = (times[e.kind] || 0) + 1}`, channel, kind:e.kind,
      label:e.label, track:lane.track, start:clip([e.start, e.end])[0], end:clip([e.start, e.end])[1], sample:nearest(display, e.start)?.index ?? null});
  }
  // One short entry per reason a stretch was not measured, taken from the measurement itself.
  const reasonsIn = (channel, a, b) => [...new Set((why[channel] || []).filter(g => g.start < b - 1e-3 && g.end > a + 1e-3).map(g => gapReasons[g.reason]))];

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
  const because = (channel, a, b) => { const list = reasonsIn(channel, a, b); return list.length ? ` (${list.join(', ')})` : tracked.has(channel) ? ' (not in view)' : ''; };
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
    source:{sha256:source, camera:receipt.camera, fingerprint_matched:Boolean(sourceMatched)},
    time:{extent_seconds:round(extent), length_known:length !== null, basis:verified ? 'source-pts' : 'estimated-from-frame-rate',
      sample_interval_seconds:round(interval)},
    analysis:{state:receipt.state, sampled_frames:count, stride:receipt.stride, model_sha256:receipt.model_sha256,
      rules_sha256:receipt.rules_sha256, tracker:tracking?.method ?? null, sighting_score:SIGHTING_SCORE,
      untracked_detections:untracked, tracks_dropped:tracking?.tracks_dropped ?? 0},
    movement:data ? {model:data.model ?? null, samples:data.samples.length, samples_per_second:RATE,
      fixed_camera_declared:Boolean(data.motion?.fixedCamera), linked_to_track:false,
      ...(movement.copySha ? {measured_on_copy_sha256:movement.copySha} : {})} : null,
    people:people ? {model:people.record.model.name, method:people.record.method, moments:people.record.seconds.length,
      fixed_camera_declared:Boolean(people.fixedCamera), tracks:lanes.map(l => l.track), tracks_omitted:people.record.tracks_omitted,
      stopped:people.record.stopped, linked_to_track:true} : null,
    // With a lane for each person, the rows for one unlinked person appear only when that was measured too.
    channels:[...channels.filter(c => !people || movement || !['arms', 'posture'].includes(c.id)),
      ...lanes.map(l => ({id:personId(l.track), label:personLabel(l.track)}))],
    coverage:coverageRows, entries, entries_omitted:dropped.size,
  };
  record.summary = summarize(record);
  record.limits = [
    'Joined from sampled detections, rules and movement estimates. Each needs human review; accuracy is unmeasured.',
    'A track follows one box. It is not a person, and one person can have several tracks.',
    ...(movement || !people ? ['Movement measured in the browser covers one person in view and is not linked to a track.'] : []),
    ...(people ? ['Each person lane follows one track number. After people overlap, a number can continue on the other person.'] : []),
    ...(people ? ['The pose model was made for one person within about 4 meters, and its maker lists surveillance and identity recognition as unintended uses. Do not act on these lanes without watching the video.'] : []),
    ...(people && !people.fixedCamera ? ['The camera was not declared fixed, so direction and sitting or standing changes are left out.'] : []),
    ...(people?.record.stopped ? [`Movement was not measured to the end: ${gapReasons[people.record.stopped]}.`] : []),
    ...(people?.record.tracks_omitted ? [`${plural(people.record.tracks_omitted, 'shorter person track')} ${people.record.tracks_omitted === 1 ? 'was' : 'were'} not measured for movement.`] : []),
    'Mouth movement does not show that anyone spoke. Movements do not show emotion, intent or identity.',
    'Time marked not measured says nothing about what happened then. Not finding something does not show it was absent.',
    ...(dropped.size ? [`The list is full. ${plural(dropped.size, 'later sighting')} were left out and that time is marked not measured.`] : []),
    ...(verified ? [] : ['Times are estimated from the frame rate in the file.']),
    ...(untracked ? [`${plural(untracked, 'detection')} did not join a track and are not listed.`] : []),
  ];
  return record;
}

// Fixed sentences over the finished entries. Every sentence names the entries it rests on.
export function summarize(record) {
  const {entries, coverage, time} = record, out = [];
  const pick = (kind, channel) => entries.filter(e => e.kind === kind && (!channel || e.channel === channel));
  const say = (text, refs) => out.push({text, refs:refs.map(e => e.id)});
  const row = id => coverage.find(c => c.channel === id);
  const total = clock(time.extent_seconds);

  const looked = pick('measured', 'objects')[0], skipped = pick('not-measured', 'objects');
  say(`People and objects were checked about every ${time.sample_interval_seconds.toFixed(2)} seconds ${when(looked)}` +
    (time.length_known ? ` of a ${total} recording.` : '. The full length of the recording is not known.'), [looked]);
  if (skipped.length) say(`People and objects were not measured ${skipped.map(when).join(' or ')}.`, skipped);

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

  for (const [id, kinds] of [['mouth', ['mouth']], ['arms', ['left-wrist', 'right-wrist', 'wrist']],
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
    const blind = record.entries.some(e => e.kind === 'not-measured' && e.channel === source && seconds >= e.start && seconds < e.end);
    const found = record.entries.filter(e => e.channel === id && !['measured', 'not-measured'].includes(e.kind) &&
      (e.segments || [[e.start, e.end]]).some(([a, b]) => inside(a, b)));
    return {channel:id, label, status:found.length ? 'found' : blind ? 'not-measured' : 'nothing-found', entries:found};
  });
}

export function contextExport(record, generatedAt = new Date().toISOString()) {
  return JSON.stringify({...record, generated_at:generatedAt}, null, 2);
}
export const channelLabel = (record, id) => record.channels.find(c => c.id === id)?.label ?? id;
