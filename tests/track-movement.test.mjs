import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, contextAt } from '../src/context-timeline.mjs';
import { checkMovement, jointsAt, measureMovement, movementLanes } from '../src/track-movement.mjs';
import { parseRecognition } from '../src/recognition.mjs';
import { recognitionFixture } from './fixtures/recognition.mjs';

// Two tracks for six seconds at ten frames a second. Track 2 leaves after three seconds.
function analysis(run_id = 'run-a') {
  const value = recognitionFixture(), count = 60, part = {state:'completed', frames_read:count, fps_metadata:10, stride:1, events:[]};
  Object.assign(value.receipt, part, {frames_analyzed:count}); Object.assign(value.trace, part, {run_id});
  const d = (track, x) => ({label:'person', score:.9, box:[x, .1, .2, .8], track});
  value.trace.frames = Array.from({length:count}, (_, i) => ({frame_index:i, seconds:i / 10, width:640, height:480, detections:i < 30 ? [d(1, .1), d(2, .6)] : [d(1, .1)]}));
  const track = (id, last) => ({id, label:'person', first_seconds:0, last_seconds:last, duration_seconds:last, hits:Math.round(last * 10) + 1, path:[], zones:{}});
  value.trace.tracking = {schema:'intelligent-dvr.tracks.v1', method:'bytetrack-style-iou-kalman-v3', tracks_dropped:0, tracks:[track(1, 5.9), track(2, 2.9)],
    classes:{person:{tracks:2, longest_duration_seconds:5.9, median_duration_seconds:4.4}}};
  return parseRecognition(value);
}
// Straight legs, arms down. `up` raises the left wrist above the shoulder.
const body = (x, up = false) => [[x + 20, 100], [x - 20, 100], [x + 30, up ? 80 : 150], [x - 30, 150], [x + 32, up ? 40 : 200], [x - 32, 200],
  [x + 12, 200], [x - 12, 200], [x + 12, 280], [x - 12, 280], [x + 12, 360], [x - 12, 360]];
function movement(change = () => {}) {
  const seconds = Array.from({length:60}, (_, i) => i / 10);
  const value = {schema:'intelligent-dvr.movement.v1', method:'track-crop-pose-v1', source_sha256:'a'.repeat(64), run_id:'run-a', width:640, height:480,
    model:{name:'Test pose'}, seconds, stopped:null, tracks_omitted:0, tracks:[
      {track:1, joints:seconds.map((_, i) => body(130, i >= 40 && i < 46)), gaps:[]},
      {track:2, joints:seconds.map((_, i) => i < 30 ? body(450, i >= 10 && i < 15) : null), gaps:[]}]};
  change(value);
  return value;
}
const context = (record, options = {}) => buildContext(analysis(), {duration:6, people:{record, ...options}});
const texts = record => record.summary.map(s => s.text).join('\n');

test('each person gets a lane, and movement stays with its own track', () => {
  const record = context(movement());
  assert.deepEqual(record.channels.map(c => c.id), ['objects', 'rules', 'mouth', 'person-1', 'person-2']);
  const raised = record.entries.filter(e => e.kind === 'left-wrist');
  assert.deepEqual(raised.map(e => [e.channel, e.track, e.start, e.end]), [['person-2', 2, 1, 1.4], ['person-1', 1, 4, 4.5]]);
  const at = t => Object.fromEntries(contextAt(record, t).map(c => [c.channel, c.entries.map(e => e.label).join() || c.status]));
  assert.match(at(1.2)['person-2'], /Left wrist raised/); assert.doesNotMatch(at(1.2)['person-1'], /wrist/);
  assert.equal(at(4.2)['person-2'], 'not-measured');
  assert.match(texts(record), /Person #2: left wrist raised once from 0:01\.0 to 0:01\.4\./);
  assert.match(record.entries.find(e => e.kind === 'not-measured' && e.channel === 'person-2').label, /not in view/);
  const ids = new Set(record.entries.map(e => e.id));
  assert.equal(ids.size, record.entries.length);
  for (const s of record.summary) assert.ok(s.refs.length && s.refs.every(id => ids.has(id)), s.text);
  assert.deepEqual(record.people.tracks, [1, 2]); assert.equal(record.movement, null);
});

test('overlap, loss and a jump end every run and show as gaps with their reason', () => {
  const record = movement(v => {
    const t = v.tracks[0];
    for (let i = 40; i < 46; i++) t.joints[i] = body(130, true);
    t.joints[43] = null; t.gaps.push({reason:'jump', first:43, last:43});
    for (let i = 50; i < 55; i++) t.joints[i] = null;
    t.gaps.push({reason:'overlap', first:50, last:54});
  });
  const lane = movementLanes(record)[0];
  // Three samples either side of the jump would be one raise if they were joined. The last two are too few alone.
  assert.deepEqual(lane.found.filter(e => e.kind === 'left-wrist').map(e => [e.start, e.end]), [[4, 4.2]]);
  assert.ok(lane.measured.every(([a, b]) => b <= 4.3 + 1e-9 || a >= 4.4 - 1e-9));
  const joined = context(record), labels = joined.entries.filter(e => e.kind === 'not-measured' && e.channel === 'person-1').map(e => e.label);
  assert.deepEqual(labels, ['Person #1 movement: not measured (the pose jumped)', 'Person #1 movement: not measured (people overlapped)']);
  assert.match(texts(joined), /Person #1: movement not measured from 0:04\.3 to 0:04\.4, from 0:05\.0 to 0:05\.5\./);
});

test('a stretch without samples, and one or two good poses, are not measurements', () => {
  const record = movement(v => {
    v.seconds = v.seconds.map(t => t >= 3 ? t + 2 : t);
    const t = v.tracks[0];
    t.joints = t.joints.map((row, i) => i >= 20 && i < 30 && i !== 24 && i !== 25 ? null : row);
  });
  assert.deepEqual(movementLanes(record)[0].measured.map(([a, b]) => [a, Math.round(b * 10) / 10]), [[0, 2], [5, 8]]);
});

test('direction and posture changes need a declared fixed camera', () => {
  const record = movement(v => { v.tracks[0].joints = v.seconds.map((_, i) => {
    const row = body(130 + 6 * i); if (i % 12 < 6) { [row[10], row[11]] = [[row[11][0], row[11][1]], [row[10][0], row[10][1]]]; }
    return row;
  }); });
  assert.equal(movementLanes(record)[0].found.some(e => e.kind === 'right'), false);
  assert.ok(movementLanes(record, {fixedCamera:true})[0].found.some(e => e.kind === 'right'));
  assert.match(context(record).limits.join(' '), /not declared fixed/);
});

test('results from another recording, another run or with altered joints are refused', () => {
  const run = analysis();
  assert.ok(checkMovement(movement(), run));
  for (const change of [v => { v.source_sha256 = 'b'.repeat(64); }, v => { v.run_id = 'run-b'; }, v => { v.width = 320; }, v => { v.tracks[1].track = 9; },
    v => { v.tracks[0].joints[3][0] = [640, 10]; }, v => { v.tracks[0].joints.pop(); }, v => { v.seconds[5] = v.seconds[4]; },
    v => { v.tracks[0].gaps.push({reason:'guilty', first:1, last:2}); }, v => { v.tracks[1].track = 1; }])
    assert.throws(() => checkMovement(movement(change), run), /do not belong/);
  assert.throws(() => buildContext(run, {people:{record:movement(v => { v.run_id = 'run-b'; })}}), /do not belong/);
});

test('a stopped measurement says so, and joints are drawn only on their own frame', () => {
  const record = movement(v => { v.stopped = 'limit'; v.tracks_omitted = 2; }), limits = context(record).limits.join(' ');
  assert.match(limits, /stopped at its limit/); assert.match(limits, /2 shorter person tracks were not measured/);
  assert.deepEqual(jointsAt(record, 1).map(t => t.track), [1, 2]);
  assert.deepEqual(jointsAt(record, 1.03), []); assert.deepEqual(jointsAt(null, 1), []);
});

test('time after an early stop is not described as the person leaving', () => {
  const stop = record => { record.stopped = 'limit'; record.seconds.length = 20; for (const t of record.tracks) t.joints.length = 20; };
  const record = context(movement(stop)), gaps = id => record.entries.filter(e => e.kind === 'not-measured' && e.channel === id).map(e => e.label);
  assert.deepEqual(gaps('person-1'), ['Person #1 movement: not measured (the measurement stopped at its limit)']);
  assert.match(texts(record), /Person #1: movement not measured from 0:02\.0 to 0:06\.0\./);
  // Track 2 had already left before this later stop.
  const late = context(movement(v => { v.stopped = 'damaged'; v.seconds.length = 50; for (const t of v.tracks) t.joints.length = 50; }));
  assert.match(late.entries.find(e => e.kind === 'not-measured' && e.channel === 'person-2').label, /not in view/);
  assert.match(late.entries.find(e => e.kind === 'not-measured' && e.channel === 'person-1').label, /damaged/);
});

test('measuring follows progress, then checks the record it receives', async () => {
  const states = [{state:'running', frames:10}, {state:'running', frames:40}, {state:'completed', record:movement()}], calls = [], seen = [];
  const fetcher = async (url, init) => { calls.push([init.method, url, init.headers['X-DVR-Token']]); return new Response(JSON.stringify(states.shift())); };
  const origin = {path:'analysis/jobs/' + 'c'.repeat(32), token:'t'};
  const record = await measureMovement(origin, analysis(), {fetcher, interval:0, progress:n => seen.push(n)});
  assert.equal(record.tracks.length, 2); assert.deepEqual(seen, [10, 40]);
  assert.deepEqual(calls[0], ['POST', `/api/${origin.path}/movement`, 't']); assert.equal(calls[1][0], 'GET');
  states.push({state:'failed', error:{message:'No person was followed.'}});
  await assert.rejects(measureMovement(origin, analysis(), {fetcher, interval:0}), /No person was followed/);
});
