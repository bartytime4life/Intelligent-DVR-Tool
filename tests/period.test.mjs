import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContext } from '../src/context-timeline.mjs';
import { joinParts } from '../src/recording-parts.mjs';
import { askPeriod, buildPeriod, latestOnly, periodChapters, periodExport, proposeOffsets, readOffset, timeInName, typedOffset, PERIOD_SCHEMA } from '../src/period.mjs';
import { wholeFixture } from './fixtures/recording-parts.mjs';

// Generated metadata only. Two cameras watch the same made-up scene; the second starts 12.5 s after the first.
// Scene clock, ten pictures a second, sampled every half second:
//   a person walks through 0:20-0:50, a car stands 1:00-1:20, a second person 1:30-1:50.
const LATE = 12.5, between = (t, a, b) => t >= a && t < b;
const scene = shift => f => { const t = f / 10 + shift; return [
  ...(between(t, 20, 50) ? [{key:'a', box:[.1 + (t - 20) * .02, .3, .1, .4]}] : []),
  ...(between(t, 60, 80) ? [{key:'v', label:'car', box:[.05, .7, .3, .2]}] : []),
  ...(between(t, 90, 110) ? [{key:'b', box:[.6, .3, .1, .4]}] : []),
]; };
function camera(shift, frames) {
  const {manifest, reviews} = wholeFixture({scene:scene(shift), parts:[{first:0, end:frames}]});
  return buildContext(joinParts(manifest, reviews), {patterns:{areas:[], fixedCamera:true}});
}
const gate = camera(0, 1200), yard = camera(LATE, 1000);
const two = offset => buildPeriod([{name:'Gate', record:gate, offset:0}, {name:'Yard', record:yard, offset}], {confirmed:true});
const firstOf = (period, name, label) => period.entries.find(e => e.camera === name && e.kind === 'track' && e.class === label);

test('two recordings with a known offset line up to within one sample', () => {
  const period = two(LATE), step = gate.time.sample_interval_seconds;
  assert.equal(period.schema, PERIOD_SCHEMA); assert.equal(period.qualification, 'HOLD');
  assert.equal(step, .5); assert.equal(period.extent_seconds, 120);
  assert.deepEqual(period.cameras.map(c => [c.name, c.start, c.end]), [['Gate', 0, 120], ['Yard', 12.5, 112.5]]);
  for (const label of ['person', 'car']) {
    const a = firstOf(period, 'Gate', label), b = firstOf(period, 'Yard', label);
    assert.ok(Math.abs(a.start - b.start) <= step + 1e-9, `${label} start ${a.start} ${b.start}`);
    assert.ok(Math.abs(a.end - b.end) <= step + 1e-9, `${label} end ${a.end} ${b.end}`);
  }
  // Every entry keeps its camera, and ids cannot collide between cameras.
  assert.ok(period.entries.every(e => ['Gate', 'Yard'].includes(e.camera)));
  assert.equal(new Set(period.entries.map(e => e.id)).size, period.entries.length);
  // Time outside a camera's own timeline is not measured for that camera.
  const outside = period.entries.filter(e => e.camera === 'Yard' && e.channel === 'objects' && e.kind === 'not-measured');
  assert.deepEqual(outside.map(e => [e.start, e.end]), [[0, 12.5], [112.5, 120]]);
  assert.match(outside[0].label, /before this camera’s timeline starts/);
  assert.match(period.summary.join(' '), /All 2 cameras cover 0:12\.5 to 1:52\.5\./);
});

test('a wrong offset can be corrected, and entries, chapters and answers all follow', () => {
  const wrong = two(0), right = two(LATE);
  assert.equal(firstOf(wrong, 'Yard', 'car').start, 47.5); assert.equal(firstOf(right, 'Yard', 'car').start, 60);
  assert.equal(firstOf(wrong, 'Gate', 'car').start, 60);
  const inView = p => periodChapters(p).chapters.filter(c => c.in_view.length === 2).map(c => [c.start, c.end]);
  assert.notDeepEqual(inView(wrong), inView(right));
  assert.ok(inView(right).every(([a, b]) => b - a >= 19), JSON.stringify(inView(right)));
  const at = p => askPeriod(p, 'what happened at 1:15').answers.map(a => a.text);
  assert.match(at(right)[1], /^Yard: .*car/); assert.doesNotMatch(at(wrong)[1], /car/);
  // A negative offset moves the other camera later instead: the earliest camera always starts the period.
  const early = buildPeriod([{name:'Gate', record:gate, offset:0}, {name:'Yard', record:yard, offset:-10}], {confirmed:true});
  assert.deepEqual(early.cameras.map(c => c.start), [10, 0]);
});

test('a search returns entries from each camera, each with its camera name, and answers are never combined', () => {
  const period = two(LATE), reply = askPeriod(period, 'how many people');
  assert.deepEqual(reply.answers.map(a => a.camera), ['Gate', 'Yard']);
  for (const a of reply.answers) { assert.ok(a.text.startsWith(`${a.camera}: `)); assert.ok(a.entries.length > 0); assert.ok(a.entries.every(e => e.camera === a.camera)); }
  assert.deepEqual([...new Set(reply.entries.map(e => e.camera))].sort(), ['Gate', 'Yard']);
  const ids = new Set(period.entries.map(e => e.id));
  assert.ok(reply.entries.every(e => ids.has(e.id)));
  // A time on the shared clock before one camera started is not measured for that camera, and says so.
  const early = askPeriod(period, 'what happened at 0:05').answers;
  assert.equal(early[1].kind, 'not-measured'); assert.match(early[1].text, /^Yard: /);
  assert.notEqual(early[0].kind, 'not-measured');
});

test('no sentence joins tracks across cameras', () => {
  const period = two(LATE), {chapters, limits} = periodChapters(period);
  // Each line of chapter detail is about one camera, and names no other.
  for (const c of chapters) for (const line of c.lines) {
    assert.ok(line.text.startsWith(`${line.camera}: `));
    for (const other of period.cameras) if (other.name !== line.camera) assert.ok(!line.text.includes(other.name), line.text);
    assert.ok(line.refs.every(id => id.startsWith(`camera-${period.cameras.findIndex(cam => cam.name === line.camera) + 1}:`)));
  }
  // Titles and the period summary name cameras, never tracks.
  for (const text of [...chapters.map(c => c.title), ...period.summary]) assert.doesNotMatch(text, /#\d|track/i, text);
  // Whatever mentions a track number mentions exactly one camera.
  const answers = ['how many people', 'when was track #1 first seen', 'what happened at 0:30'].flatMap(q => askPeriod(period, q).answers.map(a => a.text));
  for (const text of [...answers, ...chapters.flatMap(c => c.lines.map(l => l.text))]) {
    if (/#\d/.test(text)) assert.equal(period.cameras.filter(cam => text.includes(cam.name)).length, 1, text);
    assert.doesNotMatch(text, /same person|the same (one|thing|car)|also (seen|appears) on|then (on|appears)|moves? (from|to) (Gate|Yard)|(went|walked|came) (from|to) (Gate|Yard)/i, text);
  }
  assert.ok(period.limits.some(l => /the same number on two cameras is not the same person or thing/.test(l)));
  assert.ok(limits.some(l => /does not say they showed the same person or thing/.test(l)));
  // The same track number does exist on both cameras here, which is exactly why nothing may join them.
  assert.ok(firstOf(period, 'Gate', 'person').track === firstOf(period, 'Yard', 'person').track);
  const file = JSON.parse(periodExport(period, '2027-01-01T00:00:00.000Z'));
  assert.equal(file.schema, PERIOD_SCHEMA); assert.equal(file.cameras.length, 2); assert.equal(file.cameras[0].record, undefined);
  assert.ok(file.entries.every(e => e.camera)); assert.doesNotMatch(JSON.stringify(file), /data:image|blob:/);
});

test('chapters for the period say what each camera had in view, and cover it once', () => {
  const {chapters} = periodChapters(two(LATE));
  assert.equal(chapters[0].start, 0); assert.equal(chapters.at(-1).end, 120);
  for (let i = 1; i < chapters.length; i++) assert.equal(chapters[i].start, chapters[i - 1].end);
  assert.match(chapters[0].title, /^Nothing found on Gate; not measured on Yard$/);
  const car = chapters.find(c => c.start <= 65 && c.end >= 75);
  assert.equal(car.title, 'Something in view on Gate and Yard');
  assert.deepEqual(car.lines.map(l => l.camera), ['Gate', 'Yard']);
  assert.match(car.lines[0].text, /^Gate: “car” in view\./);
});

test('offsets are proposed from start times only when every camera has one, and are marked unconfirmed', () => {
  assert.equal(timeInName('gate_20270101_120000.mp4'), new Date(2027, 0, 1, 12, 0, 0).getTime());
  assert.equal(timeInName('Yard 2027-01-01 12.00.30.mkv'), new Date(2027, 0, 1, 12, 0, 30).getTime());
  assert.equal(timeInName('yard.mp4'), null); assert.equal(timeInName('clip-20271345_996000.mp4'), null);
  const named = [{record:gate, file:'gate_20270101_120000.mp4'}, {record:yard, file:'yard_20270101_120012.mp4'}];
  assert.deepEqual(proposeOffsets(named), {offsets:[0, 12], basis:['the time in the file name', 'the time in the file name']});
  assert.deepEqual(proposeOffsets([named[0], {record:yard, file:'yard.mp4'}]), {offsets:[0, 0], basis:null});
  const live = start => ({record:{live:{started_at:start}}, file:'x.json'});
  assert.deepEqual(proposeOffsets([live('2027-01-01T12:00:05.000Z'), live('2027-01-01T12:00:00.000Z')]).offsets, [5, 0]);
  const proposed = buildPeriod([{name:'Gate', record:gate, offset:0}, {name:'Yard', record:yard, offset:12}], {basis:proposeOffsets(named).basis});
  assert.equal(proposed.offsets_confirmed, false);
  assert.match(proposed.summary.at(-1), /proposed from the time in the file name and have not been confirmed/);
  assert.match(two(LATE).summary.at(-1), /set or confirmed by a person/);
  assert.match(buildPeriod([{name:'Gate', record:gate, offset:0}, {name:'Yard', record:yard, offset:0}]).summary.at(-1), /No start times were found/);
  assert.deepEqual(['12.5', '-0:10', '1:02:03', '+7', 'soon', '1:2:3:4', ''].map(readOffset), [12.5, -10, 3723, 7, null, null, null]);
});

test('a period needs two to four cameras with their own names', () => {
  const cam = name => ({name, record:gate, offset:0});
  assert.throws(() => buildPeriod([cam('Gate')]), /Choose 2 to 4 timelines/);
  assert.throws(() => buildPeriod(['a', 'b', 'c', 'd', 'e'].map(cam)), /Choose 2 to 4 timelines/);
  assert.throws(() => buildPeriod([cam('Gate'), cam('Gate')]), /both named “Gate”/);
  assert.throws(() => buildPeriod([cam('Gate'), {...cam('Yard'), offset:NaN}]), /offset for Yard/);
  assert.equal(buildPeriod(['a', 'b', 'c', 'd'].map(cam)).cameras.length, 4);
});

test('a period chapter tells only what each camera held during that chapter', () => {
  // On one camera a person is in view for 100 seconds and a car only from 0:80 to 0:90. On the other a person leaves at 0:10,
  // which cuts the first camera's one long chapter at about 0:10.
  const made = scene => { const {manifest, reviews} = wholeFixture({scene, parts:[{first:0, end:1000}]}); return buildContext(joinParts(manifest, reviews), {patterns:{areas:[], fixedCamera:true}}); };
  const long = made(f => [{key:'a', box:[.1, .3, .1, .4]}, ...(between(f / 10, 80, 90) ? [{key:'v', label:'car', box:[.05, .7, .3, .2]}] : [])]);
  const short = made(f => f / 10 < 10 ? [{key:'b', box:[.6, .3, .1, .4]}] : []);
  const period = buildPeriod([{name:'Gate', record:long, offset:0}, {name:'Yard', record:short, offset:0}], {confirmed:true});
  const {chapters} = periodChapters(period), first = chapters[0], later = chapters.find(c => c.start <= 80 && c.end >= 90);
  assert.ok(first.end < 20, 'the other camera going quiet cuts the chapter');
  const car = period.entries.find(e => e.camera === 'Gate' && e.class === 'car');
  const gate = first.lines.find(l => l.camera === 'Gate');
  assert.match(gate.text, /^Gate: “person” in view\. “person”: 1 track, at most 1 at once\.$/);
  assert.ok(!gate.refs.includes(car.id), 'the later car is not behind the first chapter');
  // The chapter the car is in still tells it, with the person who is there throughout.
  const then = later.lines.find(l => l.camera === 'Gate');
  assert.match(then.text, /“car”: 1 track/); assert.match(then.text, /“person”: 1 track/); assert.ok(then.refs.includes(car.id));
  const file = JSON.parse(periodExport(period));
  assert.doesNotMatch(file.chapters[0].lines.find(l => l.camera === 'Gate').text, /car/);
});

test('text that is not an offset leaves that camera without one, so no period is built from the number shown before', () => {
  const cameras = [{name:'Gate', record:gate, offset:0}, {name:'Yard', record:yard, offset:LATE}];
  for (const typed of ['', 'soon', '1:2:3:4']) {
    const patch = typedOffset(typed);
    assert.deepEqual(patch, {typed, offset:null});
    assert.throws(() => buildPeriod([cameras[0], {...cameras[1], ...patch}], {confirmed:true}), /The offset for Yard must be a number of seconds/);
  }
  assert.deepEqual(typedOffset('0:12'), {typed:'0:12', offset:12});
});

test('files chosen earlier never replace files chosen after them, whichever is read first', async () => {
  const newest = latestOnly();
  let slow, bad;
  const first = newest(() => new Promise(resolve => { slow = resolve; }));
  const failed = newest(() => new Promise((_, reject) => { bad = reject; }));
  const second = newest(async () => 'second');
  assert.deepEqual(await second, {value:'second'});
  slow('first'); bad(Error('the earlier file was damaged'));
  assert.equal(await first, null); assert.equal(await failed, null);
  // With nothing started after it, a result or an error is kept.
  assert.deepEqual(await newest(async () => 'third'), {value:'third'});
  assert.equal((await newest(async () => { throw Error('not a saved timeline'); })).error.message, 'not a saved timeline');
});
