import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, contextAt, CONTEXT_SCHEMA } from '../src/context-timeline.mjs';
import { clearTimeline, liveTimeline, liveTimelines, LIVE_KEEP_SECONDS, LIVE_MAX_DETECTIONS, LIVE_MAX_HEALTH, LIVE_MAX_RULES, LIVE_MAX_SAMPLES, LIVE_MAX_TIMELINES, LIVE_THIN_SECONDS, LIVE_WINDOW_SECONDS, peekTimeline, timelineFor } from '../src/live-timeline.mjs';
import { openSavedLive, saveLive, SAVED_LIVE_SCHEMA, MAX_SAVED_LIVE_BYTES } from '../src/saved-live.mjs';
import { WIDTH, HEIGHT } from '../src/picture-health.mjs';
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
    see(seconds, detections = [], {observations = [], fresh = true, latencyMs = 50, grey = null} = {}) {
      clock = 1000 + seconds * 1000;
      timeline.observe(snapshot('live', {latencyMs, resultAt:clock, result:{width:320, height:240, detections, observations}}), {fresh, grey});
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

test('time older than the timeline keeps is dropped, and reads as not kept', () => {
  const cam = camera(); cam.start('a', 0);
  const rule = {id:hex('c', 32), label:'person', score:.9, seconds:0, rule:'early'};
  cam.see(0, [person(1)], {observations:[rule]});
  for (let t = 1; t <= LIVE_KEEP_SECONDS + 100; t++) cam.see(t, [person(1)]);
  const run = cam.timeline.run();
  assert.deepEqual(run.live.gaps.filter(g => g.reason === 'older'), [{start:0, end:100, reason:'older'}]); assert.equal(run.receipt.events.length, 0);
  assert.match(texts(buildContext(run, {})), /older than this timeline keeps/);
});

// A drawn picture for picture health: a bright bar on a dim textured ground. `slide` moves the whole picture sideways.
function picture(slide = 0, bar = 20) {
  const grey = new Uint8Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) { const u = x - slide; grey[y * WIDTH + x] = 60 + ((u * 7 + y * 13) % 40) + (Math.abs(u - bar) < 6 ? 120 : 0) + (Math.floor(u / 12) % 2 ? 25 : 0); }
  return grey;
}

test('a two-hour controlled feed stays inside the stated limits, and says what was thinned', () => {
  const cam = camera(); cam.start('a', 0);
  const rule = {id:hex('c', 32), label:'person', score:.9, seconds:600, rule:'early'};
  let most = {frames:0, boxes:0, rows:0};
  // Two pictures a second for two hours: two people, one of whom walks through for a minute in every ten.
  for (let i = 0; i <= 7200 * 2; i++) {
    const t = i / 2, boxes = [person(1), ...(t % 600 < 60 ? [person(2 + Math.floor(t / 600), .6)] : [])];
    cam.see(t, boxes, {grey:picture(0, 20 + (i % 40)), observations:t === 600 ? [rule] : []});
    if (i % 500 === 0) { const run = cam.timeline.run(); most = {frames:Math.max(most.frames, run.trace.frames.length), boxes:Math.max(most.boxes, run.trace.frames.reduce((n, f) => n + f.detections.length, 0)), rows:Math.max(most.rows, run.health.record.samples.length)}; }
  }
  const run = cam.timeline.run(), frames = run.trace.frames;
  assert.ok(most.frames <= LIVE_MAX_SAMPLES && most.boxes <= LIVE_MAX_DETECTIONS && most.rows <= LIVE_MAX_HEALTH, JSON.stringify(most));
  assert.ok(frames.length <= LIVE_MAX_SAMPLES);
  // What is kept is also small as text: this is what a saved file holds.
  assert.ok(saveLive(run).text.length < 4e6, String(saveLive(run).text.length));
  // Nothing was dropped: the record still starts at zero, with the oldest ninety minutes thinned.
  assert.equal(frames[0].seconds, 0); assert.equal(run.live.gaps.length, 0);
  assert.equal(run.live.thinned.length, 1);
  const [thin] = run.live.thinned;
  assert.equal(thin.start, 0); assert.equal(thin.interval_seconds, LIVE_THIN_SECONDS);
  assert.ok(thin.end >= 7200 - LIVE_WINDOW_SECONDS - 61 && thin.end <= 7200 - LIVE_WINDOW_SECONDS);
  const old = frames.filter(f => f.seconds < thin.end), recent = frames.filter(f => f.seconds >= thin.end);
  assert.ok(old.every((f, i) => i === 0 || f.seconds - old[i - 1].seconds >= LIVE_THIN_SECONDS - 1e-9 || f.seconds === 600));
  assert.ok(recent.every((f, i) => i === 0 || Math.abs(f.seconds - recent[i - 1].seconds - .5) < 1e-9));
  assert.equal(run.live.interval_seconds, .5);
  // The picture where a rule was met is always kept, and the rule still points at it.
  assert.equal(frames[run.eventFrames[0]].seconds, 600);

  const record = buildContext(run, {patterns:{areas:[], settings:null, fixedCamera:true}, health:run.health});
  assert.deepEqual(record.live.thinned, [{start:0, end:thin.end, interval_seconds:10}]);
  assert.equal(record.live.keep_seconds, LIVE_KEEP_SECONDS);
  assert.match(texts(record), /Older samples were thinned: from 0:00\.0 to .* one in about 10 seconds was kept\./);
  assert.ok(record.limits.some(l => /only one sample in about 10 seconds was kept, to stay inside the memory limit/.test(l)));
  // People and objects stay measured through the thinned time; the passer-by in the first ten minutes is still one track.
  assert.equal(record.coverage.find(c => c.channel === 'objects').status, 'measured');
  const early = record.entries.find(e => e.kind === 'track' && e.track === 2);
  assert.ok(early.start <= 10 && early.end >= 50);
  // Patterns need closer samples than that, and say why they were not measured there.
  const gap = record.entries.find(e => e.kind === 'not-measured' && e.channel === 'near');
  assert.equal(gap.start, 0); assert.match(gap.label, /older samples were thinned/);
});

test('when samples arrive faster than the limits allow, the whole stretch shortens before any time is dropped', () => {
  const fast = camera(); fast.start('a', 0);
  for (let i = 0; i < LIVE_MAX_SAMPLES + 500; i++) fast.see(i / 5, [person(1)]);
  const run = fast.timeline.run();
  assert.ok(run.trace.frames.length <= LIVE_MAX_SAMPLES);
  assert.equal(run.trace.frames[0].seconds, 0); assert.equal(run.live.gaps.length, 0);
  assert.equal(run.live.thinned[0].start, 0); assert.ok(run.live.thinned[0].end > 0);
  const crowd = camera(); crowd.start('a', 0);
  for (let i = 0; i < 700; i++) crowd.see(i / 5, Array.from({length:100}, (_, n) => person(n + 1)));
  const kept = crowd.timeline.run();
  assert.ok(kept.trace.frames.reduce((n, f) => n + f.detections.length, 0) <= LIVE_MAX_DETECTIONS);
  assert.ok(kept.live.thinned.length === 1 || kept.live.gaps.some(g => g.reason === 'older'));
});

test('thinning keeps the samples at the edges of a gap, so a disconnect still splits a track', () => {
  const cam = camera(); cam.start('a', 0);
  every(cam, 0, 100, [person(1)]);
  cam.end('stopped', 'disconnected', 100.2); cam.start('b', 163);
  every(cam, 163.5, LIVE_WINDOW_SECONDS + 400, [person(1)]);
  const run = cam.timeline.run(), times = run.trace.frames.map(f => f.seconds);
  assert.ok(run.live.thinned[0].end > 200);
  assert.ok(times.includes(100) && times.includes(163.5));
  assert.deepEqual(run.live.gaps.filter(g => g.reason === 'disconnected'), [{start:100, end:163.5, reason:'disconnected'}]);
  const record = buildContext(run, {});
  assert.equal(record.entries.filter(e => e.kind === 'track').length, 2);
  assert.equal(record.live.sessions.length, 2);
});

test('a camera move in a controlled feed withholds direction for that stretch, and a pause is not called dark', () => {
  const cam = camera(); cam.start('a', 0);
  // A person walks right the whole time. At 30 s the camera is turned: the whole picture slides.
  for (let t = 0; t <= 60; t += .5) cam.see(t, [person(1, .05 + t * .012)], {grey:picture(t >= 30 ? 8 : 0)});
  const run = cam.timeline.run();
  assert.equal(run.health.record.samples.length, 31);
  const record = buildContext(run, {patterns:{areas:[], settings:null, fixedCamera:true}, health:run.health});
  const moved = record.entries.filter(e => e.kind === 'picture-moved');
  assert.deepEqual(moved.map(e => [e.start, e.end]), [[28, 30]]);
  assert.equal(record.picture_health.shifted_while_declared_fixed, true);
  const blind = record.entries.filter(e => e.channel === 'travel' && e.kind === 'not-measured');
  assert.deepEqual(blind.map(e => [e.start, e.end]), [[28, 30]]);
  assert.match(blind[0].label, /the picture shifted or changed/);
  // Direction is reported on each side, and never across the move.
  const travel = record.entries.filter(e => e.kind.startsWith('travel-'));
  assert.ok(travel.length >= 2 && travel.every(e => e.end <= 28 + 1e-6 || e.start >= 30 - 1e-6), JSON.stringify(travel.map(e => [e.start, e.end])));
  assert.ok(record.channels.some(c => c.id === 'picture'));
  assert.ok(record.limits.some(l => /small grey copies of pictures already taken for AI/.test(l)));
  // No picture is in the record or in a saved file: only numbers.
  assert.doesNotMatch(JSON.stringify(record) + saveLive(run).text, /data:image|blob:|"grey"/);

  // A dark picture, then a pause. The dark stretch ends where the pictures stop.
  const night = camera(); night.start('a', 0);
  for (let t = 0; t <= 20; t += .5) night.see(t, [], {grey:new Uint8Array(WIDTH * HEIGHT).fill(4)});
  night.end('stopped', 'disconnected', 20.2); night.start('b', 80);
  for (let t = 80.5; t <= 90; t += .5) night.see(t, [], {grey:picture()});
  const after = night.timeline.run(), dark = buildContext(after, {health:after.health}).entries.filter(e => e.kind === 'picture-dark');
  assert.deepEqual(dark.map(e => [e.start, e.end]), [[0, 20]]);
  // The first picture after a pause is not compared with the one before it.
  assert.equal(after.health.record.samples.find(r => r.t > 80).change, null);
});

test('a saved live timeline reopens read-only with its gaps and sessions intact', () => {
  const cam = camera(); cam.start('a', 0);
  const rule = {id:hex('c', 32), label:'person', score:.9, seconds:4, rule:'Person presence'};
  for (let t = 0; t <= 20; t += .5) cam.see(t, [person(1)], {grey:picture(), observations:t === 4 ? [rule] : []});
  cam.drop('busy', 20.2); cam.see(21, [person(1)], {grey:picture()});
  cam.end('stopped', 'disconnected', 21.2); cam.start('b', 90);
  for (let t = 90.5; t <= 120; t += .5) cam.see(t, [person(1), person(2, .6)], {grey:picture()});
  cam.timeline.patterns = {areas:[{name:'Gate', rect:[.1, .1, .5, .8]}], settings:null, fixedCamera:true};
  const run = cam.timeline.run(), made = saveLive(run, {patterns:cam.timeline.patterns, savedAt:'2027-01-01T12:00:00.000Z'});
  assert.match(made.file, /^dvr-live-\d{14}-timeline\.json$/);
  const file = JSON.parse(made.text);
  assert.equal(file.schema, SAVED_LIVE_SCHEMA); assert.equal(file.recording, null);
  assert.doesNotMatch(made.text, /data:image|blob:/);

  const saved = openSavedLive(file), again = saved.run;
  assert.deepEqual(saved.notes, []);
  assert.deepEqual(again.live.gaps, run.live.gaps);
  assert.deepEqual(again.live.sessions, run.live.sessions);
  assert.deepEqual(again.live.dropped_frames, run.live.dropped_frames);
  assert.equal(again.live.running, false); assert.equal(again.live.saved_at, '2027-01-01T12:00:00.000Z');
  assert.deepEqual(again.trace.frames, run.trace.frames);
  assert.deepEqual(saved.patterns.areas, [{name:'Gate', rect:[.1, .1, .5, .8]}]); assert.equal(saved.patterns.fixedCamera, true);
  const before = buildContext({...run, live:{...run.live, running:false}}, {patterns:saved.patterns, health:run.health});
  const after = buildContext(again, {patterns:saved.patterns, health:again.health});
  assert.equal(after.schema, CONTEXT_SCHEMA); assert.equal(after.source.kind, 'live'); assert.equal(after.source.sha256, null);
  assert.equal(after.live.recording, null); assert.equal(after.live.saved_at, '2027-01-01T12:00:00.000Z');
  assert.deepEqual(after.entries, before.entries);
  assert.deepEqual(after.live.gaps.map(g => g.reason), ['busy', 'disconnected']);
  assert.ok(after.limits.some(l => /Opened from a saved file\. It cannot be added to, and there is no recording to check it against\./.test(l)));
  assert.ok(after.entries.some(e => e.kind === 'rule'));
  // A file that was opened is not saved a second time as if it were live.
  assert.throws(() => saveLive(again), /already saved/);

  // A file is checked again in full: a changed one is refused, whatever it claims.
  const broken = change => { const copy = JSON.parse(made.text); change(copy); return () => openSavedLive(copy); };
  assert.throws(broken(f => { f.schema = 'intelligent-dvr.saved-timeline.v1'; }), /not a saved live timeline/);
  assert.throws(broken(f => { f.recording = {sha256:hex('a', 64)}; }), /damaged or was changed/);
  assert.throws(broken(f => { f.samples[3].seconds = 0; }), /damaged or was changed/);
  assert.throws(broken(f => { f.samples[0].detections[0].box = [0, 0, 'x', 1]; }), /damaged or was changed/);
  assert.throws(broken(f => { f.live.gaps[0].reason = 'because'; }), /damaged or was changed/);
  assert.throws(broken(f => { f.live.sessions[1].number = 5; }), /damaged or was changed/);
  assert.throws(broken(f => { f.rules[0].sample = 9999; }), /damaged or was changed/);
  assert.throws(broken(f => { f.samples = Array.from({length:LIVE_MAX_SAMPLES + 1}, (_, i) => ({...f.samples[0], seconds:i})); }), /damaged or was changed/);
  const noHealth = JSON.parse(made.text); noHealth.picture_health.samples[2].t = 0;
  assert.match(openSavedLive(noHealth).notes.join(' '), /picture health was not valid and was left out/);
  assert.ok(MAX_SAVED_LIVE_BYTES >= 4e6);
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

test('thinning keeps a shift of the whole picture when a larger change in one part follows it', () => {
  // The camera is bumped at 2 seconds. At 4 seconds half of the picture changes far more, but only half of it.
  const half = () => { const grey = picture(8); for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH / 2; x++) grey[y * WIDTH + x] = 255 - grey[y * WIDTH + x]; return grey; };
  const cam = camera(); cam.start('a', 0);
  const end = LIVE_WINDOW_SECONDS + 200;
  for (let t = 0; t <= end; t += .5) cam.see(t, [], {grey:t < 2 ? picture(0) : t >= 4 && t < 6 ? half() : picture(8)});
  const run = cam.timeline.run();
  assert.ok(run.live.thinned[0].end > 60, 'the first minute was thinned');
  const early = run.health.record.samples.filter(r => r.t > 0 && r.t <= 10);
  assert.ok(early.length <= 2, 'the rows around the shift were thinned to one in ten seconds');
  const moved = buildContext(run, {patterns:{areas:[], settings:null, fixedCamera:true}, health:run.health}).entries.filter(e => e.kind === 'picture-moved');
  assert.equal(moved.length, 1); assert.ok(moved[0].start <= 10);
  // The largest change is still kept too, so the stretch cannot read as a picture that stood still.
  assert.ok(Math.max(...early.map(r => r.change)) > 30);
});

test('a timeline with more rule observations than a saved file may hold drops its oldest time, and its file opens again', () => {
  const cam = camera(); cam.start('a', 0);
  let n = 0;
  const made = () => Array.from({length:100}, () => ({id:(n++).toString(16).padStart(32, '0'), label:'person', score:.9, rule:'person present in Door for 1s'}));
  for (let t = 0; t <= 30; t += .5) cam.see(t, [person(1)], {observations:made()});
  const run = cam.timeline.run();
  assert.equal(n, 6100);
  assert.ok(run.receipt.events.length <= LIVE_MAX_RULES && run.receipt.events.length > LIVE_MAX_RULES - 100);
  // What was dropped is said: the start of the timeline is older than it keeps.
  assert.deepEqual(run.live.gaps[0].reason, 'older'); assert.ok(run.live.gaps[0].end > 0);
  assert.equal(run.receipt.events.at(-1).id, (n - 1).toString(16).padStart(32, '0'));
  const again = openSavedLive(JSON.parse(saveLive(run).text)).run;
  assert.equal(again.receipt.events.length, run.receipt.events.length);
});
