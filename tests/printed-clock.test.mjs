import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRecognition } from '../src/recognition.mjs';
import { buildContext } from '../src/context-timeline.mjs';
import { buildPeriod, proposeOffsets } from '../src/period.mjs';
import { answerQuestion } from '../src/timeline-search.mjs';
import { openSavedTimeline, saveTimeline } from '../src/saved-timeline.mjs';
import { checkClock, printed, readClock, readPrinted, readText, startOf, textAt } from '../src/printed-clock.mjs';
import { recognitionFixture } from './fixtures/recognition.mjs';

const run = parseRecognition(recognitionFixture());
const START = Date.UTC(2027, 0, 13, 23, 59, 40) / 1000, iso = v => printed(v);
// Text as the reader returns it: one reading a second, each showing whole seconds. late is the part of a second before the first tick.
const reads = (seconds, value, write = iso, step = 1) => Array.from({length:Math.floor(seconds / step)}, (_, i) => { const v = value(i * step); return v === null ? null : [i * step, write(v), .9]; }).filter(Boolean);
const record = (readings, change = {}) => ({schema:'intelligent-dvr.printed-clock.v1', method:'sampled-text-v1', source_sha256:run.receipt.source_sha256, model:{name:'Test reader'}, area:null,
  places:[[.01, .02, .5, .08]], interval_seconds:1, read_until:59, stopped:null, readings, samples:[{seconds:0, text:readings[0]?.[1] ?? '', jpeg:'AAAA'}], ...change});
const steady = late => t => START + late + t;
const us = v => { const d = new Date(Math.floor(v) * 1000), p = n => String(n).padStart(2, '0'), h = d.getUTCHours(); return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())}/${d.getUTCFullYear()} ${p(h % 12 || 12)}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} ${h < 12 ? 'AM' : 'PM'}`; };
const eu = v => iso(v).replace(/(\d+)-(\d+)-(\d+)/, '$3-$2-$1');

test('common ways to print a date and time are read, also when a space is lost', () => {
  const t = (h, m, s) => h * 3600 + m * 60 + s;
  for (const [text, time, dates] of [
    ['2027-01-13 23:59:40', t(23, 59, 40), {ymd:[2027, 1, 13]}], ['2027-01-1302:04:58', t(2, 4, 58), {ymd:[2027, 1, 13]}], ['23:59:402027/01/13', t(23, 59, 40), {ymd:[2027, 1, 13]}],
    ['01/13/2027 11:59:40 PM', t(23, 59, 40), {dmy:[2027, 13, 1], mdy:[2027, 1, 13]}], ['01/13/2027 12:00:05AM', t(0, 0, 5), {dmy:[2027, 13, 1], mdy:[2027, 1, 13]}],
    ['13-01-2027Wed 08:36:19', t(8, 36, 19), {dmy:[2027, 1, 13], mdy:[2027, 13, 1]}], ['Wed 13 Jan 2027 08:36:19', t(8, 36, 19), {ymd:[2027, 1, 13]}], ['Jan 13, 2027 08:36:19', t(8, 36, 19), {ymd:[2027, 1, 13]}],
    ['27-01-13 08:36:19', t(8, 36, 19), {ymd:[27, 1, 13], dmy:[13, 1, 27], mdy:[13, 27, 1]}], ['08.36.19', t(8, 36, 19), {}], ['CAM 01 08:36:19', t(8, 36, 19), {}], ['01/13/2027 08: 36: 19 PM', t(20, 36, 19), {dmy:[2027, 13, 1], mdy:[2027, 1, 13]}]])
    assert.deepEqual(readText(text), {time, dates}, text);
  for (const text of ['', 'CAM 01', '2027-01-13', '25:00:00', '08:61:00', '13:10:00 PM', '08:36']) assert.equal(readText(text), null, text);
});

test('a steady clock gives the right time anywhere, across midnight and with misread digits', () => {
  for (const write of [iso, us, eu]) {
    const list = reads(60, steady(.3), write); list[20][1] = list[20][1].replace(/:\d\d:/, ':08:'); list[30][1] = 'noise';
    const clock = readClock(record(list));
    assert.equal(clock.state, 'read', write.name); assert.equal(clock.segments.length, 1); assert.deepEqual([clock.jumps, clock.stops, clock.misread, clock.readable], [[], [], 1, 59]);
    for (const t of [0, 12.4, 19.9, 30, 58.6]) assert.ok(Math.abs(Date.parse(textAt(clock, t).replace(' ', 'T') + 'Z') / 1000 + .5 - (START + .3 + t)) <= 1, `${write.name} ${t}`);
  }
});

test('a date that can be read two ways is asked about, never guessed', () => {
  const at = Date.UTC(2027, 1, 3, 10) / 1000, list = reads(60, t => at + t, eu), clock = readClock(record(list));
  assert.equal(clock.state, 'ask'); assert.deepEqual(clock.examples.map(e => [e.order, e.text]), [['dmy', '2027-02-03 10:00:00'], ['mdy', '2027-03-02 10:00:00']]);
  assert.equal(textAt(clock, 5), null); assert.equal(startOf(clock), null);
  assert.equal(textAt(readClock(record(list), {order:'dmy'}), 5), '2027-02-03 10:00:05');
  assert.equal(textAt(readClock(record(list), {order:'mdy'}), 5), '2027-03-02 10:00:05');
  // The same day either way needs no question, and a midnight shows which number is the day.
  assert.equal(readClock(record(reads(60, t => Date.UTC(2027, 1, 2, 10) / 1000 + t, eu))).state, 'read');
  assert.equal(textAt(readClock(record(reads(60, t => Date.UTC(2027, 1, 3, 23, 59, 40) / 1000 + t, eu))), 30), '2027-02-04 00:00:10');
});

test('a clock that cannot be read gives no time', () => {
  assert.equal(readClock(record([], {places:[], samples:[]})).state, 'none');
  for (const list of [reads(60, () => 0, () => '8:8'), reads(60, t => START + (t * 7919) % 50000), [[0, iso(START), .9]]]) {
    const clock = readClock(record(list));
    assert.equal(clock.state, 'unreadable'); assert.equal(textAt(clock, 10), null);
  }
  const built = buildContext(run, {duration:60, printedClock:{record:record([[0, iso(START), .9]]), order:null, confirmed:true}});
  assert.equal(built.printed_clock, null); assert.ok(!built.channels.some(c => c.id === 'clock'));
});

test('jumps and a clock that stands still are listed where they happen', () => {
  const clock = readClock(record(reads(60, t => START + t + (t >= 20 ? 300 : 0) - (t >= 40 ? 3600 : 0))));
  assert.deepEqual(clock.jumps.map(j => [j.start, j.end, j.seconds]), [[19, 20, 300], [39, 40, -3600]]);
  assert.equal(textAt(clock, 10), '2027-01-13 23:59:50'); assert.equal(textAt(clock, 25), '2027-01-14 00:05:05'); assert.equal(textAt(clock, 50), '2027-01-13 23:05:30');
  assert.equal(textAt(clock, 19.5), null); // Inside a jump no time is claimed.
  const still = readClock(record(reads(60, t => START + Math.min(t, 20) + Math.max(0, t - 30))));
  assert.deepEqual([still.stops, still.jumps], [[{start:20, end:30, v:START + 20}], []]); assert.equal(textAt(still, 27), '2027-01-14 00:00:00'); assert.equal(textAt(still, 40), '2027-01-14 00:00:10');
  // A clock that freezes and then catches up did jump.
  const caught = readClock(record(reads(60, t => START + (t >= 20 && t < 30 ? 20 : t))));
  assert.equal(caught.stops.length, 1); assert.equal(caught.jumps.length, 1); assert.ok(Math.abs(caught.jumps[0].seconds - 9.5) <= 1);
  // A whole day missing shows only in the date.
  assert.equal(readClock(record(reads(60, t => START + t + (t >= 20 ? 86400 : 0)))).jumps[0].seconds, 86400);
});

test('without a date the time of day is shown, and no start is offered for other cameras', () => {
  const clock = readClock(record(reads(60, steady(0), v => iso(v).slice(11))));
  assert.deepEqual([clock.state, clock.dated, clock.jumps.length], ['read', false, 0]); assert.equal(textAt(clock, 30), '00:00:10'); assert.equal(startOf(clock), null);
});

test('the timeline uses the clock only after a person confirmed it', () => {
  const value = {record:record(reads(60, t => START + t + (t >= 20 ? 300 : 0))), order:null}, before = buildContext(run, {duration:60, printedClock:{...value, confirmed:false}});
  assert.equal(before.printed_clock, null); assert.ok(!before.entries.some(e => e.channel === 'clock'));
  const after = buildContext(run, {duration:60, printedClock:{...value, confirmed:true}}), ids = new Set(after.entries.map(e => e.id));
  assert.equal(after.schema, 'intelligent-dvr.context-timeline.v10'); assert.equal(after.printed_clock.confirmed_by_person, true);
  assert.equal(textAt(after.printed_clock, 10), '2027-01-13 23:59:50');
  assert.match(after.summary.map(s => s.text).join('\n'), /shows 2027-01-13 23:59:40 at 0:00\.0.*\n.*jumps once at 0:19\.0/);
  for (const s of after.summary) assert.ok(s.refs.length && s.refs.every(id => ids.has(id)), s.text);
  assert.match(answerQuestion(after, 'when did the clock jump').text, /1 change of the printed clock/);
  const partial = buildContext(run, {duration:60, printedClock:{record:record(reads(30, steady(0)), {read_until:29, stopped:'stopped'}), order:null, confirmed:true}});
  const gap = partial.entries.find(e => e.channel === 'clock' && e.kind === 'not-measured'); assert.deepEqual([gap.start, gap.end], [29, 60]);
});

test('a saved timeline keeps the reading and its confirmation, without pictures, and checks it again', () => {
  const value = {record:record(reads(60, steady(0))), order:null, confirmed:true}, saved = JSON.parse(saveTimeline(run, {printedClock:value}).text);
  assert.deepEqual(saved.printed_clock.record.samples, []);
  const back = openSavedTimeline(saved); assert.equal(back.printedClock.confirmed, true); assert.deepEqual(back.printedClock.record.readings, value.record.readings);
  const wrong = openSavedTimeline({...saved, printed_clock:{...saved.printed_clock, record:{...saved.printed_clock.record, source_sha256:'0'.repeat(64)}}});
  assert.equal(wrong.printedClock, null); assert.match(wrong.notes.join(' '), /clock reading did not belong/);
  const {printed_clock:_, ...old} = saved; assert.equal(openSavedTimeline(old).printedClock, null);
});

test('records that are not for this recording or not well formed are refused', () => {
  const good = record(reads(5, steady(0))); assert.equal(checkClock(good, run), good);
  for (const bad of [{source_sha256:'0'.repeat(64)}, {schema:'x'}, {places:[[0, 0, 2, 1]]}, {readings:[[1, 'a', .9], [1, 'b', .9]]}, {readings:[[0, 'a'.repeat(81), .9]]}, {samples:[{seconds:0, text:'', jpeg:'"><script>'}]}, {stopped:'maybe'}, {interval_seconds:0}])
    assert.throws(() => checkClock({...good, ...bad}, run), /does not belong/, JSON.stringify(bad).slice(0, 60));
});

test('two recordings line up from their confirmed printed clocks', () => {
  const camera = (late, confirmed = true) => buildContext(run, {duration:60, printedClock:{record:record(reads(60, t => START + late + t)), order:null, confirmed}});
  const cameras = [{file:'a.mp4', record:camera(.2)}, {file:'b_20270101_000000.mp4', record:camera(12.7)}], {offsets, basis} = proposeOffsets(cameras);
  assert.equal(offsets[0], 0); assert.ok(Math.abs(offsets[1] - 12.5) <= 1, String(offsets[1])); assert.deepEqual(basis, ['the printed clock', 'the printed clock']);
  const period = buildPeriod(cameras.map((c, i) => ({name:`C${i}`, record:c.record, offset:offsets[i]})), {basis}); assert.match(period.summary.at(-1), /proposed from the printed clock and have not been confirmed/);
  assert.equal(proposeOffsets([cameras[0], {file:'b.mp4', record:camera(12.7, false)}]).basis, null);
  // With the first seconds unread, a jump there cannot be ruled out, so no start is worked out from later readings.
  const late = buildContext(run, {duration:60, printedClock:{record:record(reads(60, t => START + t).slice(8)), order:null, confirmed:true}});
  assert.equal(startOf(late.printed_clock), null); assert.equal(proposeOffsets([cameras[0], {file:'b.mp4', record:late}]).basis, null);
  const jumpy = buildContext(run, {duration:60, printedClock:{record:record(reads(60, t => START + t + (t >= 20 ? 300 : 0))), order:null, confirmed:true}});
  const mixed = proposeOffsets([cameras[0], {file:'c.mp4', record:jumpy}]); assert.match(mixed.basis[1], /before its first jump/);
  assert.ok(buildPeriod([{name:'A', record:cameras[0].record, offset:0}, {name:'B', record:jumpy, offset:0}]).limits.some(l => /printed clock of B jumps/.test(l)));
});

test('reading starts with the chosen area and follows the service', async () => {
  const asked = [], good = record(reads(5, steady(0)));
  const fetcher = async (url, options) => { asked.push([url, options.method, options.body]); return Response.json(asked.length < 2 ? {state:'running', frames:3} : {state:'completed', record:good}); };
  assert.deepEqual(await readPrinted({path:'analysis/jobs/x', token:'t'}, run, {area:[0, 0, .5, .2], fetcher, interval:1}), good);
  assert.deepEqual(asked, [['/api/analysis/jobs/x/clock', 'POST', '{"area":[0,0,0.5,0.2]}'], ['/api/analysis/jobs/x/clock', 'GET', undefined]]);
});
