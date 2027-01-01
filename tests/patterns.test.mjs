import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings, stays, findPatterns, legs, MAX_PATTERNS, ruleAreas } from '../src/patterns.mjs';

// Hand-checked cases at two samples a second on a 1000 x 1000 picture. Each character is one sample:
// a digit is the box center's tenth across the picture, "." is a sample that did not show the track.
const door = {name:'Door', rect:[.4, 0, .25, 1]}; // Centers 4, 5 and 6 are inside.
function scene(lines, {step = .5, times, label = 'person', height = .4} = {}) {
  const rows = Object.entries(lines), count = Math.max(...rows.map(([, s]) => s.length));
  const seconds = times ?? Array.from({length:count}, (_, i) => i * step);
  const frames = seconds.map((_, i) => ({width:1000, height:1000, detections:rows.flatMap(([track, line]) => /\d/.test(line[i] ?? '.')
    ? [{label, score:.9, track:Number(track), box:[line[i] / 10 - .05, .3, .1, Array.isArray(height) ? height[track - 1] : height]}] : [])}));
  return (options = {}) => findPatterns(frames, seconds, {areas:[door], ...options, settings:{...defaultSettings, ...options.settings}}).entries;
}
const brief = list => list.map(e => [e.kind, e.start, e.end]);
const only = (list, channel) => list.filter(e => e.channel === channel);

test('an observed entry and exit bound the time in an area', () => {
  //                         0 .5 1  1.5 2 2.5 3 3.5 4
  const found = only(scene({1:'225556622'})(), 'areas');
  assert.deepEqual(brief(found), [['enter', 1, 1], ['visit', 1, 3], ['exit', 3.5, 3.5]]);
  const visit = found.find(e => e.kind === 'visit');
  assert.deepEqual([visit.began, visit.ended, visit.samples_missed, visit.refs], ['entered', 'left', 0, ['track-1']]);
  assert.deepEqual(found.filter(e => e.kind !== 'visit').map(e => e.refs), [[visit.id], [visit.id]]);
});

test('a brief occlusion neither ends a visit nor invents an exit', () => {
  const found = only(scene({1:'225..5522'})(), 'areas'); // Hidden for 1.5 s, inside the 2 s break.
  assert.deepEqual(brief(found), [['enter', 1, 1], ['visit', 1, 3], ['exit', 3.5, 3.5]]);
  assert.equal(found.find(e => e.kind === 'visit').samples_missed, 2);
});

test('a track lost inside ends without an exit, and a later sighting starts without an entry', () => {
  const found = only(scene({1:'2255......5522'})(), 'areas'); // Missing for 3.5 s.
  assert.deepEqual(brief(found), [['enter', 1, 1], ['visit', 1, 1.5], ['visit', 5, 5.5], ['exit', 6, 6]]);
  assert.deepEqual(found.filter(e => e.kind === 'visit').map(e => [e.began, e.ended]), [['entered', 'lost'], ['first-seen', 'left']]);
  assert.ok(!found.some(e => e.kind === 'return'));
});

test('a sampling gap breaks a visit and is reported as not checked, not as lost', () => {
  const times = [0, .5, 1, 1.5, 9, 9.5, 10], result = scene({1:'2255555'}, {times});
  const visits = result().filter(e => e.kind === 'visit');
  assert.deepEqual(visits.map(e => [e.start, e.end, e.began, e.ended]), [[1, 1.5, 'entered', 'not-checked'], [9, 10, 'first-seen', 'end']]);
  const frames = times.map(() => ({width:10, height:10, detections:[]}));
  assert.deepEqual(findPatterns(frames, times, {}).breaks, [[1.5, 9]]);
});

test('jitter on an edge is not an entry, and the settle time is adjustable', () => {
  const edge = scene({1:'333433353333'});
  assert.deepEqual(only(edge(), 'areas'), []);
  assert.equal(edge({settings:{settle_seconds:0}}).filter(e => e.kind === 'enter').length, 2);
  // Exactly the settle time counts.
  assert.equal(scene({1:'33443333'})().filter(e => e.kind === 'visit').length, 1);
});

test('a return needs the same track to be seen leaving and entering again after the time away', () => {
  const away = scene({1:'25522222255222'}); // Last inside at 1 s, next entry at 4.5 s.
  const back = away().find(e => e.kind === 'return');
  assert.deepEqual([back.visits, back.start, back.end, back.segments], [2, .5, 5, [[.5, 1], [4.5, 5]]]);
  assert.deepEqual(back.refs, away().filter(e => e.kind === 'visit').map(e => e.id));
  assert.equal(away({settings:{away_seconds:3.5}}).filter(e => e.kind === 'return').length, 1);
  assert.ok(!away({settings:{away_seconds:4}}).some(e => e.kind === 'return'));
  // A second person is a second visit, never a return. So is one person who got a new number.
  assert.ok(!scene({1:'2552222.......', 2:'.......2225522'})().some(e => e.kind === 'return'));
});

test('a return still counts when the track was lost outside the area but seen leaving and entering', () => {
  assert.equal(scene({1:'2552.......2255'})().filter(e => e.kind === 'return').length, 0, 'one sample outside does not settle the exit');
  assert.equal(scene({1:'25522......2255'})().filter(e => e.kind === 'return').length, 1);
});

test('direction needs a fixed camera and follows turning points', () => {
  const walk = scene({1:'1112345554321'});
  assert.deepEqual(only(walk(), 'travel'), []);
  const found = only(walk({fixedCamera:true}), 'travel');
  assert.deepEqual(brief(found), [['travel-right', 1, 3], ['travel-left', 4, 6]]);
  assert.deepEqual(found.map(e => e.distance_share), [.4, .4]);
  assert.deepEqual(only(walk({fixedCamera:true, settings:{travel_share:.5}}), 'travel'), []);
  // A break is never bridged: two short halves do not make one long move.
  assert.deepEqual(only(scene({1:'12......34'})({fixedCamera:true}), 'travel'), []);
  // Small sways stay under the distance.
  assert.deepEqual(only(scene({1:'2323232323'})({fixedCamera:true}), 'travel'), []);
});

test('legs start at the last moment of standing still', () => {
  const at = values => values.map((v, t) => ({t, v}));
  assert.deepEqual(legs(at([5, 5, 5, 2, 1]), 3).map(l => [l.from.t, l.to.t, l.way]), [[2, 4, -1]]);
  // Tiny drift while waiting does not move the start or the end.
  assert.deepEqual(legs(at([5, 5.1, 5, 2, 1, .9, 1, .8]), 3).map(l => [l.from.t, l.to.t]), [[2, 4]]);
  assert.deepEqual(legs([], 1), []); assert.deepEqual(legs(at([1, 2]), 3), []);
});

test('two people are near only within the distance, for the time, at a similar size', () => {
  const pair = {1:'222222222', 2:'985544589'}; // Within .3 of the picture from 1 s to 3 s, with .4 tall boxes.
  const [found, ...rest] = only(scene(pair)(), 'near');
  assert.equal(rest.length, 0);
  assert.deepEqual([found.start, found.end, found.tracks, found.began, found.ended], [1, 3, [1, 2], 'came-near', 'moved-apart']);
  assert.equal(only(scene(pair)({settings:{near_seconds:5}}), 'near').length, 0);
  assert.equal(only(scene(pair)({settings:{near_heights:.4}}), 'near').length, 0);
  assert.equal(only(scene(pair, {height:[.6, .3]})(), 'near').length, 0, 'very different heights');
  assert.equal(only(scene(pair, {label:'car'})(), 'near').length, 0, 'people only');
});

test('people near each other survive a brief occlusion and stop at a lost track', () => {
  const near = lines => only(scene(lines)(), 'near').map(e => [e.start, e.end, e.ended]);
  assert.deepEqual(near({1:'3333333', 2:'44..444'}), [[0, 3, 'end']]);
  assert.deepEqual(near({1:'33333333333', 2:'44444......'}), [[0, 2, 'lost']]);
});

test('areas come from the analysis rules, without duplicates, whole pictures or broken ones', () => {
  const rules = [{name:'Door', label:'person', rect:[0, 0, .5, .5]}, {name:'Door car', label:'car', rect:[0, 0, .5, .5]},
    {name:'all', label:'person', rect:[0, 0, 1, 1]}, {name:'bad', label:'person', rect:[.9, 0, .5, .5]}, null];
  assert.deepEqual(ruleAreas({rules}), [{name:'Door', rect:[0, 0, .5, .5], labels:['person', 'car'], from:'rule'}]);
  assert.deepEqual(ruleAreas({}), []);
  assert.equal(scene({1:'2255'})({areas:[{...door, labels:['car']}]}).length, 0);
});

test('impossible settings and areas are refused, and a flood is cut at a stated time', () => {
  const run = scene({1:'2255'});
  for (const settings of [{settle_seconds:NaN}, {max_gap_seconds:0}, {near_heights:99}]) assert.throws(() => run({settings}), /must be from/);
  assert.throws(() => run({areas:[{name:'x', rect:[.5, .5, .6, .1]}]}), /inside the picture/);
  assert.throws(() => run({areas:[{name:' ', rect:[0, 0, 1, 1]}]}), /Name the area/);
  const long = '25'.repeat(1500), times = [...long].map((_, i) => i * .5);
  const frames = [...long].map(c => ({width:100, height:100, detections:[{label:'person', track:1, box:[c / 10 - .05, .3, .1, .4]}]}));
  const cut = findPatterns(frames, times, {areas:[door], settings:{...defaultSettings, settle_seconds:0}});
  assert.ok(cut.entries.length <= MAX_PATTERNS && cut.omitted > 0 && cut.entries.every(e => e.start < cut.full));
});

test('sparse samples of a track that never enters stay quick to work through', () => {
  let reads = 0; // Every sample follows a break, which once rescanned all earlier samples.
  const seen = Array.from({length:3000}, (_, i) => ({i, t:i * 3, get on() { reads++; return false; }}));
  assert.deepEqual(stays(seen, seen.map(s => s.t), {gap:2, settle:.5}), []);
  assert.ok(reads < 10 * seen.length, `${reads} reads`);
});
