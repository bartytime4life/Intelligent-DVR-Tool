import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, contextAt, CONTEXT_SCHEMA } from '../src/context-timeline.mjs';
import { clearTimeline, liveTimeline, liveTimelines, LIVE_MAX_SAMPLES, LIVE_MAX_TIMELINES, LIVE_WINDOW_SECONDS, peekTimeline, timelineFor } from '../src/live-timeline.mjs';
import { liveDetector } from '../src/live-ai.mjs';
import { pictureAge, pictureGone, pictureShown } from '../src/live-feeds.mjs';

const hex = (c, n) => c.repeat(n), session = id => ({id:hex(id, 32), camera:'Gate', model:'Test', rules:'Presence', model_sha256:hex('b', 64)});
const person = (track, x = .1) => ({label:'person', score:.9, box:[x, .2, .2, .5], track});

// A camera driven by hand. Times are seconds after the first picture.
function camera() {
  let clock = 1000, current = null, busy = 0, rejected = 0;
  const timeline = liveTimeline('Gate', {now:() => clock, wall:() => Date.UTC(2027, 0, 1) + clock});
  const snapshot = (state, extra = {}) => ({state, session:current, result:null, skippedBusy:busy, frameErrors:rejected, latencyMs:50, errorCode:'', ...extra});
  return {timeline,
    start(id, seconds) { clock = 1000 + seconds * 1000; current = session(id); busy = rejected = 0; timeline.observe(snapshot('live')); },
    see(seconds, detections = [], {observations = [], fresh = true, latencyMs = 50} = {}) {
      clock = 1000 + seconds * 1000;
      timeline.observe(snapshot('live', {latencyMs, resultAt:clock, result:{width:320, height:240, detections, observations}}), {fresh});
    },
    drop(kind, seconds) { clock = 1000 + seconds * 1000; if (kind === 'busy') busy++; else rejected++; timeline.observe(snapshot('live')); },
    end(state, errorCode, seconds) { clock = 1000 + seconds * 1000; timeline.observe(snapshot(state, {errorCode})); },
    wait(seconds) { clock = 1000 + seconds * 1000; },
    gaps: () => timeline.run().live.gaps.map(g => [g.start, g.end, g.reason])};
}
const every = (cam, from, to, detections, options) => { for (let t = from; t <= to + 1e-9; t += .5) cam.see(t, typeof detections === 'function' ? detections(t) : detections, options); };
const texts = record => record.summary.map(s => s.text).join('\n');

test('a controlled feed gives the same record format as a recording, and shows a disconnect', () => {
  const cam = camera(); cam.start('a', 0);
  every(cam, 0, 4, t => [person(1, t < 2 ? .1 : .5)], {});
  cam.see(4.5, [person(1, .5)], {observations:[{id:hex('c', 32), label:'person', score:.9, seconds:4.4, rule:'person present in Door for 1s'}]});
  cam.end('stopped', 'disconnected', 5); cam.wait(12);
  cam.start('d', 15); every(cam, 20, 22, [person(1, .1)]);
  const record = buildContext(cam.timeline.run(), {patterns:{areas:[{name:'Door', rect:[.5, 0, .4, 1]}], fixedCamera:true}});
  assert.equal(record.schema, CONTEXT_SCHEMA);
  for (const key of ['source', 'time', 'analysis', 'channels', 'coverage', 'entries', 'summary', 'limits', 'patterns']) assert.ok(record[key], key);
  assert.deepEqual([record.source.kind, record.source.sha256, record.time.basis, record.time.length_known, record.qualification], ['live', null, 'browser-capture-clock', false, 'HOLD']);
  const gap = record.entries.find(e => e.kind === 'not-measured' && e.channel === 'objects');
  assert.deepEqual([gap.start, gap.end], [4.5, 20]); assert.match(gap.label, /\(the camera was disconnected\)/);
  assert.match(texts(record), /The camera was checked for 6\.5 of 22\.0 seconds, about every 0\.50 seconds\./);
  assert.match(texts(record), /Not measured from 0:04\.5 to 0:20\.0 \(the camera was disconnected\)\./);
  // Track numbers restart, so the second visit belongs to another track. It is not a return.
  assert.deepEqual(record.entries.filter(e => e.kind === 'track').map(e => e.label), ['person #1', 'person #1 in session 2']);
  assert.ok(record.entries.some(e => e.kind === 'enter' && e.start === 2)); assert.ok(!record.entries.some(e => e.kind === 'return'));
  assert.equal(record.entries.find(e => e.kind === 'rule').start, 4.5);
  for (const channel of ['objects', 'areas', 'near']) assert.equal(contextAt(record, 10).find(c => c.channel === channel).status, 'not-measured', channel);
  const ids = new Set(record.entries.map(e => e.id)); assert.equal(ids.size, record.entries.length);
  for (const s of record.summary) assert.ok(s.refs.length && s.refs.every(id => ids.has(id)), s.text);
  assert.ok(record.limits.some(l => /no recording behind it/.test(l))); assert.ok(!/speech|identity of/.test(texts(record)));
});

test('dropped, unreadable, repeated and slow pictures are gaps with their reason', () => {
  const cam = camera(); cam.start('a', 0); every(cam, 0, 1, []);
  cam.drop('busy', 1.2); cam.see(1.5);            // Short, but a picture was dropped.
  cam.drop('rejected', 1.7); cam.see(2);
  every(cam, 2.5, 5, [person(1)], {fresh:false}); // The camera repeated its last picture.
  cam.see(5.5); cam.see(9, [], {latencyMs:3200}); cam.see(12);
  assert.deepEqual(cam.gaps(), [[1, 1.5, 'busy'], [1.5, 2, 'rejected'], [2, 5.5, 'no-picture'], [5.5, 9, 'slow'], [9, 12, 'no-picture']]);
  const run = cam.timeline.run();
  assert.ok(run.trace.frames.every(f => !f.detections.length), 'boxes from a repeated picture are not counted again');
  assert.deepEqual(run.live.dropped_frames, {busy:1, rejected:1, 'no-picture':6});
  assert.equal(camera().timeline.run(), null);
  const end = buildContext(run, {patterns:{areas:[]}});
  assert.equal(contextAt(end, end.time.extent_seconds).find(c => c.channel === 'areas').status, 'not-measured'); // The last moment belongs to its gap.
});

test('the timeline keeps going while nothing arrives, and for one minute after a stop', () => {
  const cam = camera(); cam.start('a', 0); every(cam, 0, 2, []);
  cam.wait(3); assert.deepEqual(cam.gaps(), []);
  cam.wait(8); assert.deepEqual(cam.gaps(), [[2, 8, 'no-picture']]);
  cam.end('failed', 'FRAME_CAPTURE_TIMEOUT', 17); cam.wait(20); assert.deepEqual(cam.gaps(), [[2, 20, 'no-picture']]);
  cam.wait(4000); assert.equal(cam.timeline.run().live.end, 77);
  assert.equal(cam.timeline.active, false); assert.equal(cam.timeline.run().live.running, false);
  for (const [state, code, reason] of [['stopped', '', 'stopped'], ['failed', 'WORKER_EXITED', 'failed'], ['stopped', 'hidden', 'hidden'], ['stopped', 'off-wall', 'off-wall']]) {
    const other = camera(); other.start('a', 0); other.see(0); other.end(state, code, 1);
    assert.deepEqual(other.gaps(), [[0, 1, reason]]);
    const record = buildContext(other.timeline.run(), {patterns:{areas:[]}}); // Nothing but a gap still makes a record.
    assert.ok(record.summary.every(s => s.refs.length));
  }
});

test('old samples leave the window, and that time reads as not kept', () => {
  const cam = camera(); cam.start('a', 0);
  const rule = {id:hex('c', 32), label:'person', score:.9, seconds:0, rule:'early'};
  cam.see(0, [person(1)], {observations:[rule]});
  for (let t = 1; t <= LIVE_WINDOW_SECONDS + 100; t++) cam.see(t, [person(1)]);
  const run = cam.timeline.run();
  assert.deepEqual(run.live.gaps, [{start:0, end:100, reason:'older'}]); assert.equal(run.receipt.events.length, 0);
  assert.match(texts(buildContext(run, {})), /older than this timeline keeps/);
  const fast = camera(); fast.start('a', 0);
  for (let i = 0; i < LIVE_MAX_SAMPLES + 50; i++) fast.see(i / 5, [person(1)]);
  assert.equal(fast.timeline.run().trace.frames.length, LIVE_MAX_SAMPLES);
  const crowd = camera(); crowd.start('a', 0);
  for (let i = 0; i < 700; i++) crowd.see(i / 5, Array.from({length:100}, (_, n) => person(n + 1)));
  assert.ok(crowd.timeline.run().trace.frames.length <= 500);
});

test('replies from a stopped session cannot reopen its timeline', () => {
  const cam = camera(); cam.start('a', 0); cam.see(0); cam.see(.5); cam.end('stopped', 'disconnected', 1);
  cam.end('stopped', '', 30); // A later dismissal emits the same stopped state again.
  assert.deepEqual(cam.gaps(), [[.5, 30, 'disconnected']]);
});

test('at most four cameras are kept, and the oldest idle one makes room', () => {
  for (let i = 0; i < LIVE_MAX_TIMELINES + 1; i++) timelineFor(`cam-${i}`, `Camera ${i}`);
  assert.equal(liveTimelines().length, LIVE_MAX_TIMELINES); assert.equal(peekTimeline('cam-0'), undefined);
  assert.equal(timelineFor('cam-2', 'x'), peekTimeline('cam-2'));
  for (const {key} of liveTimelines()) clearTimeline(key);
});

test('the real detector feeds the timeline and passes on why it stopped', async () => {
  const live = {...session('a'), state:'live'}, timeline = liveTimeline('Gate');
  const fetcher = async url => new Response(JSON.stringify(url.endsWith('/frame') ? {width:320, height:240, detector:'ran', detections:[person(1)], observations:[], session:live} : live));
  const detector = liveDetector({token:'t', model:'m', rules:'r', camera:'Gate', capture:async () => new Blob(['x']), fetcher, maxFps:100,
    wait:() => new Promise(r => setTimeout(r, 2)), onChange:s => timeline.observe(s)});
  await detector.start();
  while (timeline.empty || timeline.run().trace.frames.length < 3) await new Promise(r => setTimeout(r, 2));
  detector.stop('', 'disconnected');
  await new Promise(r => setTimeout(r, 5));
  const run = timeline.run();
  assert.equal(run.live.gaps.at(-1).reason, 'disconnected'); assert.equal(run.live.sessions.length, 1);
  assert.equal(buildContext(run).entries.find(e => e.kind === 'track').samples_seen, run.trace.frames.length);
});

test('the picture on screen ages until a new one has arrived, whatever the status replies say', () => {
  // A status reply, then its frame: the picture is as old as the camera said.
  const feed = {frame_age_seconds:.5, polledAt:1000};
  assert.equal(pictureAge(feed, 1000), Infinity); // Nothing is on screen yet.
  pictureShown(feed);
  assert.equal(pictureAge(feed, 2500), 2);
  // Later status replies succeed, but their frames are slow or fail. The old picture stays on screen and keeps ageing.
  Object.assign(feed, {frame_age_seconds:.1, polledAt:3000});
  Object.assign(feed, {frame_age_seconds:.1, polledAt:5000});
  assert.equal(pictureAge(feed, 5000), 4.5);
  pictureShown(feed);
  assert.ok(Math.abs(pictureAge(feed, 5200) - .3) < 1e-9);
  pictureGone(feed);
  assert.equal(pictureAge(feed, 5200), Infinity);
});

test('a dropped frame splits patterns even when the pictures around it are close together', () => {
  // Pictures every half second inside "Door" and beside another person; one frame was dropped between 0.5 and 1.
  const cam = camera(); cam.start('a', 0);
  const both = [person(1, .5), person(2, .6)];
  cam.see(0, both); cam.see(.5, both); cam.drop('busy', .75); cam.see(1, both); cam.see(1.5, both); cam.see(2, both);
  assert.deepEqual(cam.gaps(), [[.5, 1, 'busy']]);
  const settings = {near_seconds:1.5, settle_seconds:0}; // A 2-second stay would pass 1.5 seconds; neither half does.
  const record = buildContext(cam.timeline.run(), {patterns:{areas:[{name:'Door', rect:[.4, 0, .5, 1]}], fixedCamera:true, settings}});
  const visits = record.entries.filter(e => e.kind === 'visit' && e.track === 1).map(e => [e.start, e.end, e.began, e.ended]);
  assert.deepEqual(visits, [[0, .5, 'first-seen', 'not-checked'], [1, 2, 'first-seen', 'end']]);
  assert.deepEqual(record.entries.filter(e => e.kind === 'near'), []);
  for (const channel of ['objects', 'areas', 'near', 'travel']) assert.equal(contextAt(record, .75).find(c => c.channel === channel).status, 'not-measured', channel);
  assert.equal(contextAt(record, 1.5).find(c => c.channel === 'areas').status, 'found');
  // Movement is not joined across the drop either: each half is too short a move to count.
  const walk = camera(); walk.start('a', 0);
  walk.see(0, [person(1, .1)]); walk.see(.5, [person(1, .15)]); walk.drop('busy', .75); walk.see(1, [person(1, .3)]); walk.see(1.5, [person(1, .35)]);
  const moved = buildContext(walk.timeline.run(), {patterns:{areas:[], fixedCamera:true, settings:{travel_share:.2}}});
  assert.deepEqual(moved.entries.filter(e => e.channel === 'travel' && e.kind.startsWith('travel-')), []);
});

test('a timeline counts as in use from Start AI until the start fails or AI stops', () => {
  const cam = camera(); cam.start('a', 0); cam.see(0); cam.see(.5); cam.end('stopped', '', 1);
  assert.equal(cam.timeline.active, false);
  // Start AI again: the model is loading and there is no session yet.
  cam.timeline.observe({state:'starting', session:null, result:null, skippedBusy:0, frameErrors:0});
  assert.equal(cam.timeline.active, true);
  cam.start('d', 20); // The session exists, but no picture has been analyzed.
  assert.equal(cam.timeline.active, true);
  cam.see(21);
  assert.equal(cam.timeline.active, true);
  cam.end('stopped', '', 22);
  assert.equal(cam.timeline.active, false);
  // A start that fails before any session frees the timeline again.
  cam.timeline.observe({state:'starting', session:null, result:null, skippedBusy:0, frameErrors:0});
  cam.timeline.observe({state:'failed', session:null, result:null, skippedBusy:0, frameErrors:0, errorCode:''});
  assert.equal(cam.timeline.active, false);
  // A timeline that is starting is not given away to make room for a fifth camera.
  const keys = ['s1', 's2', 's3', 's4'];
  keys.forEach(key => timelineFor(key, key).observe({state:'starting', session:null, result:null, skippedBusy:0, frameErrors:0}));
  timelineFor('s5', 's5');
  assert.deepEqual(keys.map(key => Boolean(peekTimeline(key))), [true, true, true, true]);
  [...keys, 's5'].forEach(clearTimeline);
});

test('a session that began while the model loaded starts at the first picture, not after the timeline ends', () => {
  const cam = camera();
  cam.start('a', 30);  // The model took 30 seconds to load after the timeline was made; the first picture follows.
  cam.see(30.5); cam.see(31); cam.end('stopped', '', 31.5);
  cam.start('d', 40.5); cam.see(41.5);
  const live = cam.timeline.run().live;
  assert.deepEqual(live.sessions.map(s => s.started_seconds), [0, 10]);
  assert.equal(cam.timeline.run().trace.frames[0].seconds, 0);
  assert.ok(live.sessions.every(s => s.started_seconds <= live.end));
});
