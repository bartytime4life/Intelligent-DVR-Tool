import test from 'node:test';
import assert from 'node:assert/strict';
import { findPatterns, defaultSettings, checkSettings, patternDefinitions, VEHICLES } from '../src/patterns.mjs';

// Hand-checked generated boxes, two pictures a second. No footage: this checks the written rules only.
const STEP = .5;
const lerp = (t, a, b, x0, x1) => x0 + (x1 - x0) * Math.min(1, Math.max(0, (t - a) / (b - a)));
// scene(t) → [{track, label, x, y?, w?, h?}] with x the left edge, as shares of the picture.
function run(scene, seconds, options = {}) {
  const times = Array.from({length:Math.round(seconds / STEP)}, (_, i) => i * STEP);
  const frames = times.map((t, i) => ({frame_index:i, seconds:t, width:320, height:240,
    detections:scene(t).map(d => ({label:d.label ?? 'person', score:.9, track:d.track, box:[d.x, d.y ?? .4, d.w ?? .1, d.h ?? (d.label && d.label !== 'person' ? .1 : .4)]}))}));
  return findPatterns(frames, times, {fixedCamera:true, ...options});
}
const kinds = (result, kind) => result.entries.filter(e => e.kind === kind);
const person = (track, x) => ({track, x}), bag = (track, x, more = {}) => ({track, label:'backpack', x, y:.7, ...more});

test('an object that arrives beside a person and stays after they walk away', () => {
  // Person #1 walks in 0-5 s to x .4 and sets a bag down at 5 s. They stand until 8 s, then walk off to the right and are gone at 14 s.
  const scene = t => [...(t < 14 ? [person(1, t < 5 ? lerp(t, 0, 5, 0, .4) : lerp(t, 8, 14, .4, .9))] : []), ...(t >= 5 ? [bag(7, .42)] : [])];
  const result = run(scene, 40), [stay] = kinds(result, 'object-stays');
  assert.equal(kinds(result, 'object-stays').length, 1);
  assert.equal(stay.channel, 'together');
  assert.equal(stay.arrived_seconds, 5);
  assert.deepEqual(stay.tracks, [1]);
  assert.deepEqual(stay.refs, ['track-7', 'track-1']);
  // Beside means boxes touching or centers within one person-height (.4 × 240 = 96 px). The centers are 36 px apart
  // up and down, so 89 px apart sideways: the person's left edge passes .698 at 11.58 s, and the bag is first on its own at 12 s.
  assert.equal(stay.start, 12);
  assert.equal(stay.end, 39.5);
  assert.equal(stay.label, 'backpack #7 came into view beside person #1 at 0:05.0 and stayed in view for 28 seconds with no person beside it');
  assert.equal(kinds(result, 'object-leaves').length, 0);
  // The wording describes what was seen and never says why.
  for (const e of result.entries) assert.doesNotMatch(e.label, /stolen|abandon|misplac|forgot|suspicious|took|taken|theft/i);
  // Without the fixed-camera statement nothing position-based is claimed.
  assert.equal(run(scene, 40, {fixedCamera:false}).entries.filter(e => e.channel === 'together').length, 0);
});

test('an object already there, or one whose arrival was not seen, is not said to have arrived with anyone', () => {
  // The bag is in the first picture, beside a person who then leaves.
  const there = run(t => [...(t < 6 ? [person(1, lerp(t, 2, 6, .4, .95))] : []), bag(7, .42)], 40);
  assert.equal(kinds(there, 'object-stays').length, 0);
  // The bag comes into view with nobody beside it.
  const alone = run(t => [person(1, .05), ...(t >= 5 ? [bag(7, .7)] : [])], 40);
  assert.equal(kinds(alone, 'object-stays').length, 0);
  // It arrives with a person who never leaves it.
  const kept = run(t => [person(1, lerp(t, 0, 5, 0, .4)), ...(t >= 5 ? [bag(7, .42)] : [])], 40);
  assert.equal(kinds(kept, 'object-stays').length, 0);
});

test('a brief occlusion and a passer-by do not start or end anything', () => {
  // As the first case, but the bag's box is missing for 1.5 s at 20 s (hidden), and person #2 walks past it at 24-27 s.
  const scene = t => [...(t < 14 ? [person(1, t < 5 ? lerp(t, 0, 5, 0, .4) : lerp(t, 8, 14, .4, .9))] : []),
    ...(t >= 5 && !(t >= 20 && t < 21.5) ? [bag(7, .42)] : []), ...(t >= 22 && t < 30 ? [person(2, lerp(t, 22, 30, 0, .9))] : [])];
  const result = run(scene, 60), stays = kinds(result, 'object-stays');
  assert.equal(stays.length, 1); // One entry for the object, not one per stretch.
  assert.equal(stays[0].start, 12);
  // The first stretch on its own ends when person #2 comes beside it; the 1.5 s without a box is inside the 2 s break allowed.
  assert.ok(stays[0].end >= 22 && stays[0].end < 25, String(stays[0].end));
  assert.deepEqual(stays[0].tracks, [1]);
  // Person #2 walked past and the bag is still there afterwards: nothing "left with" anyone.
  assert.equal(kinds(result, 'object-leaves').length, 0);
});

test('a lost track is not an arrival, a departure or a second object', () => {
  // The bag's number changes from #7 to #9 at 25 s while person #2 stands in front of it, as a tracker does after an occlusion.
  const scene = t => [...(t < 14 ? [person(1, t < 5 ? lerp(t, 0, 5, 0, .4) : lerp(t, 8, 14, .4, .9))] : []),
    ...(t >= 5 && t < 25 ? [bag(7, .42)] : []), ...(t >= 27 ? [bag(9, .42)] : []),
    ...(t >= 22 && t < 34 ? [person(2, t < 24 ? lerp(t, 22, 24, 0, .4) : lerp(t, 28, 34, .4, .95))] : [])];
  const result = run(scene, 60);
  assert.deepEqual(kinds(result, 'object-stays').map(e => e.track), [7]); // #9 began beside person #2 but the same kind of box was there before.
  // #7 ended beside person #2, but a backpack box is at that place afterwards, so it is not reported as gone.
  assert.equal(kinds(result, 'object-leaves').length, 0);
});

// The hard cases below are checked by hand against the written definitions. Each comment gives the arithmetic.
test('a flickering box that comes back with a new number beside a passer-by is not an arrival', () => {
  // The bag is there from the first picture. Its box is missing from 19.5 to 21 s, and when it is found again at 21.5 s it has a
  // new number (#9). Person #2 walks by at that time: at 21.5 s their left edge is at .25, so their centre (.30, .60) is
  // 55 px sideways and 36 px up from the bag's centre (.47, .75) in a 320 × 240 picture: 66 px apart, inside one
  // person-height (96 px), so they are beside it. Their box (.25 to .35) does not cover the bag's place (.42 to .52).
  const scene = t => [...(t < 19.5 ? [bag(7, .42)] : []), ...(t >= 21.5 ? [bag(9, .42)] : []), ...(t >= 19 && t < 27 ? [person(2, lerp(t, 19, 27, 0, .8))] : [])];
  const result = run(scene, 60);
  // #9 began beside a person with a checked picture before it. Two seconds earlier, inside the 10 s looked back, the place held a backpack box.
  assert.equal(kinds(result, 'object-stays').length, 0);
  assert.equal(kinds(result, 'object-leaves').length, 0);
  // Looking back stops at the time set: the same scene with the box missing for 12 s is reported, and says only what was seen.
  const long = run(t => [...(t < 9.5 ? [bag(7, .42)] : []), ...(t >= 21.5 ? [bag(9, .42)] : []), ...(t >= 19 && t < 27 ? [person(2, lerp(t, 19, 27, 0, .8))] : [])], 60);
  assert.deepEqual(kinds(long, 'object-stays').map(e => [e.track, e.arrived_seconds]), [[9, 21.5]]);
});

test('boxes the tracker had not numbered yet count as the object’s own first pictures', () => {
  // As the first case, but the bag's box has no number at 5 and 5.5 s and becomes #7 at 6 s, as a tracker does.
  const scene = t => [...(t < 14 ? [person(1, t < 5 ? lerp(t, 0, 5, 0, .4) : lerp(t, 8, 14, .4, .9))] : []), ...(t >= 5 ? [bag(t < 6 ? undefined : 7, .42)] : [])];
  const [stay] = kinds(run(scene, 40), 'object-stays');
  assert.equal(stay.arrived_seconds, 5); // The first picture that showed it, not the first with a number.
  assert.equal(stay.label, 'backpack #7 came into view beside person #1 at 0:05.0 and stayed in view for 28 seconds with no person beside it');
  // A numbered box at the place is another track, not its own first picture: the lost-track case above still holds.
});

test('a box that splits in two is neither an arrival nor a departure', () => {
  // Bag #7 (.42 to .52) stands alone from the start. At 20 s person #2 is beside it and the detector starts giving two boxes,
  // #8 (.42 to .47) and #9 (.47 to .52), instead of one. Each half overlaps the old box by half its area (IoU .5, above .3).
  const scene = t => [...(t < 20 ? [bag(7, .42)] : [bag(8, .42, {w:.05}), bag(9, .47, {w:.05})]),
    ...(t >= 16 && t < 30 ? [person(2, t < 19 ? lerp(t, 16, 19, 0, .3) : lerp(t, 24, 30, .3, .95))] : [])];
  const result = run(scene, 60);
  assert.equal(kinds(result, 'object-stays').length, 0); // #8 and #9 began beside a person, but a backpack box was at their place in the picture before.
  assert.equal(kinds(result, 'object-leaves').length, 0); // #7 ended beside a person, but backpack boxes are at its place afterwards.
  assert.equal(result.entries.filter(e => e.channel === 'together').length, 0);
});

test('a person standing in front of an object says nothing about it until its place is in view again', () => {
  // Bag #7 stands alone from the start. Person #2 walks in, stands on top of its place from 22 to 30 s (their box .40 to .50
  // covers it, so the bag has no box), then walks off. In `back` the bag is there again at 30.5 s with a new number.
  const walker = t => t >= 18 && t < 36 ? [person(2, t < 22 ? lerp(t, 18, 22, 0, .4) : lerp(t, 30, 36, .4, .95))] : [];
  const back = run(t => [...(t < 22 ? [bag(7, .42)] : []), ...(t >= 30.5 ? [bag(9, .42)] : []), ...walker(t)], 70);
  assert.equal(kinds(back, 'object-stays').length, 0);  // #9 is the same place, and the last picture that showed that place had a backpack box.
  assert.equal(kinds(back, 'object-leaves').length, 0); // The place has a backpack box once it is in view again.
  // In `gone` there is no bag afterwards. #7 was last seen at 21.5 s beside person #2. Its place is hidden until the person's box
  // (left edge .4 + (t − 30) × .0917) clears .52 at 31.5 s, and is then in view without it to the end at 69.5 s: 38 seconds.
  const gone = run(t => [...(t < 22 ? [bag(7, .42)] : []), ...walker(t)], 70), [left] = kinds(gone, 'object-leaves');
  assert.equal(kinds(gone, 'object-leaves').length, 1);
  assert.equal(left.label, 'backpack #7 was last seen beside person #2. Its place was then in view for 38 seconds without it');
  assert.doesNotMatch(left.label, /stolen|abandon|misplac|took|taken/i);
  // While the place is still hidden at the end of the recording, nothing is said.
  const hidden = run(t => [...(t < 22 ? [bag(7, .42)] : []), ...(t >= 18 ? [person(2, lerp(t, 18, 22, 0, .4))] : [])], 40);
  assert.equal(kinds(hidden, 'object-leaves').length, 0);
});

test('an object gone from its place after being beside a person', () => {
  // A bag stands alone from the start. Person #3 walks to it at 20-24 s, stands over it, and walks off at 28-34 s. The bag's box ends at 27.5 s.
  const scene = t => [...(t < 28 ? [bag(7, .42)] : []), ...(t >= 20 && t < 34 ? [person(3, t < 24 ? lerp(t, 20, 24, 0, .4) : lerp(t, 28, 34, .4, .95))] : [])];
  const result = run(scene, 60), [gone] = kinds(result, 'object-leaves');
  assert.equal(kinds(result, 'object-leaves').length, 1);
  assert.equal(gone.start, 27.5);
  assert.deepEqual(gone.tracks, [3]);
  assert.deepEqual(gone.place, [.42, .7, .1, .1]);
  assert.match(gone.label, /^backpack #7 was last seen beside person #3\. Its place was then in view for \d+ seconds without it$/);
  assert.equal(gone.checked_until_seconds, 59.5);
  // If the person never moves off the place, nothing is known and nothing is said.
  const hidden = run(t => [...(t < 28 ? [bag(7, .42)] : []), ...(t >= 20 ? [person(3, lerp(t, 20, 24, 0, .4))] : [])], 60);
  assert.equal(kinds(hidden, 'object-leaves').length, 0);
  // If the recording ends before the place has been in view for the time set, nothing is said either.
  assert.equal(kinds(run(scene, 38), 'object-leaves').length, 0);
  // A bag that was never seen on its own (carried in and out) is not reported.
  const carried = run(t => [...(t < 20 ? [person(3, lerp(t, 0, 20, 0, .85)), bag(7, lerp(t, 0, 20, .02, .87))] : [])], 60);
  assert.equal(kinds(carried, 'object-leaves').length + kinds(carried, 'object-stays').length, 0);
});

test('a vehicle that stops and later moves', () => {
  const car = (track, x) => ({track, label:'car', x, y:.6, w:.2, h:.15});
  // Drives in 0-6 s, stands 6-30 s, drives off 30-36 s.
  const result = run(t => t < 36 ? [car(4, t < 6 ? lerp(t, 0, 6, 0, .4) : lerp(t, 30, 36, .4, .8))] : [], 50), [stop] = kinds(result, 'vehicle-stop');
  assert.equal(kinds(result, 'vehicle-stop').length, 1);
  assert.equal(stop.channel, 'vehicles');
  assert.equal(stop.began, 'stopped');
  // Within 3% of the picture of where the run began: from 5.6 s (x ≥ .37) until x passes .43 at 30.45 s.
  assert.equal(stop.start, 6);
  assert.equal(stop.end, 30);
  assert.equal(stop.label, 'car #4 stopped for 24 seconds, then moved');
  assert.equal(stop.moved_seconds, 31); // First picture more than 6% from where it stood.
  // Parked from the first picture, then drives off: said as such, not as a stop that was seen.
  const parked = kinds(run(t => t < 26 ? [car(4, lerp(t, 20, 26, .4, .8))] : [], 40), 'vehicle-stop');
  assert.equal(parked.length, 1);
  assert.equal(parked[0].began, 'first-seen');
  assert.match(parked[0].label, /^car #4 was standing still when first seen, for 20 seconds, then moved$/);
  // Stops and never moves again, or pauses for less than the stop time: nothing listed.
  assert.equal(kinds(run(t => [car(4, lerp(t, 0, 6, 0, .4))], 50), 'vehicle-stop').length, 0);
  assert.equal(kinds(run(t => [car(4, t < 6 ? lerp(t, 0, 6, 0, .4) : lerp(t, 12, 18, .4, .8))], 50), 'vehicle-stop').length, 0);
  // The stop time is adjustable.
  assert.equal(kinds(run(t => [car(4, t < 6 ? lerp(t, 0, 6, 0, .4) : lerp(t, 12, 18, .4, .8))], 50, {settings:{...defaultSettings, stop_seconds:5}}), 'vehicle-stop').length, 1);
  // A person standing still is not a vehicle.
  assert.equal(kinds(run(t => [person(1, t < 6 ? lerp(t, 0, 6, 0, .4) : lerp(t, 30, 36, .4, .8))], 50), 'vehicle-stop').length, 0);
});

test('a shift of the picture ends every position-based stretch, and nothing is joined across it', () => {
  const car = (track, x) => ({track, label:'car', x, y:.6, w:.2, h:.15});
  const scene = t => t < 36 ? [car(4, t < 6 ? lerp(t, 0, 6, 0, .4) : lerp(t, 30, 36, .4, .8))] : [];
  // The camera moved between 14 and 16 s: the car "stood" 8 s before and 14 s after, not 24 s.
  const stops = kinds(run(scene, 50, {shifts:[[14, 16]]}), 'vehicle-stop');
  assert.deepEqual(stops.map(e => [e.start, e.end, e.began]), [[16.5, 30, 'first-seen']]);
  // Direction of travel: one walk across, cut in two by a shift, with no leg spanning it.
  const walk = t => [person(1, lerp(t, 0, 40, 0, .8))];
  const whole = run(walk, 40).entries.filter(e => e.kind === 'travel-right'), cut = run(walk, 40, {shifts:[[18, 22]]}).entries.filter(e => e.kind === 'travel-right');
  assert.equal(whole.length, 1);
  assert.equal(cut.length, 2);
  assert.ok(cut[0].end < 18 && cut[1].start > 22, JSON.stringify(cut.map(e => [e.start, e.end])));
});

test('each new pattern has a written definition and bounded, adjustable thresholds', () => {
  for (const kind of ['object-stays', 'object-leaves', 'vehicle-stop']) assert.ok(patternDefinitions[kind].length > 80, kind);
  assert.doesNotMatch(Object.values(patternDefinitions).join(' '), /stolen|abandoned|misplaced/);
  assert.throws(() => checkSettings({...defaultSettings, alone_seconds:0}), /Time with nobody beside it must be from 1 to 3600/);
  assert.throws(() => checkSettings({...defaultSettings, still_share:2}), /Standing still must be from/);
  assert.ok(VEHICLES.includes('car') && !VEHICLES.includes('person'));
});

test('nothing about an object is joined across time known to be unmeasured', () => {
  // A car stands at x .5 for 30 s and then drives off. Half a second at 10 s is known to be unmeasured (a dropped live frame),
  // so the stop that can be stated begins after it: what the car did during the cut is not known.
  const scene = t => [{track:3, label:'car', x:t < 30 ? .5 : lerp(t, 30, 36, .5, .95), y:.5, w:.15, h:.15}];
  const [whole] = kinds(run(scene, 40), 'vehicle-stop');
  assert.equal(whole.start, 0);
  const stops = kinds(run(scene, 40, {cuts:[[10, 10.5]]}), 'vehicle-stop');
  assert.equal(stops.length, 1);
  assert.equal(stops[0].start, 10.5);
});

test('time while a person covers the place is not counted as the place being in view without the object', () => {
  // A bag alone from the start. Person #3 comes to it at 20-24 s; its box ends at 27.5 s. The person steps off the place for one
  // picture at 30 s, covers it again until 49 s, and is off it from 49.5 s. Two glimpses 19 s apart are not 19 s in view.
  const away = t => t >= 30 && t < 30.5 || t >= 49.5;
  const scene = end => t => [...(t < 28 ? [bag(7, .42)] : []), ...(t >= 20 ? [person(3, away(t) ? .9 : lerp(t, 20, 24, 0, .4))] : [])].filter(() => t < end);
  // The recording ends at 55 s: the place was in view for half a second, then for 5 s. Neither reaches the 10 s set.
  assert.equal(kinds(run(scene(55), 55), 'object-leaves').length, 0);
  // With 15 s in view in one go at the end, it is reported, and the time stated is that stretch only.
  const [gone] = kinds(run(scene(65), 65), 'object-leaves');
  assert.match(gone.label, /Its place was then in view for 15 seconds without it$/);
  assert.equal(gone.checked_until_seconds, 64.5);
});

test('an arrival and the time alone, or time alone and a departure, are never put together across a cut or a shift', () => {
  // As the first case: the bag arrives beside person #1 at 5 s and is first on its own at 12 s. With the picture shifted
  // at 9-11 s, the time on its own comes after the shift, so it says nothing about the arrival before it.
  const arrive = t => [...(t < 14 ? [person(1, t < 5 ? lerp(t, 0, 5, 0, .4) : lerp(t, 8, 14, .4, .9))] : []), ...(t >= 5 ? [bag(7, .42)] : [])];
  assert.equal(kinds(run(arrive, 40), 'object-stays').length, 1);
  assert.equal(kinds(run(arrive, 40, {shifts:[[9, 11]]}), 'object-stays').length, 0);
  assert.equal(kinds(run(arrive, 40, {cuts:[[9, 9.5]]}), 'object-stays').length, 0);
  // A bag alone from the start, gone after person #3 stood over it from 24 s. With a shift at 16-18 s the time alone
  // was before the shift and the person came after it: the two are not put together.
  const leave = t => [...(t < 28 ? [bag(7, .42)] : []), ...(t >= 20 && t < 34 ? [person(3, t < 24 ? lerp(t, 20, 24, 0, .4) : lerp(t, 28, 34, .4, .95))] : [])];
  assert.equal(kinds(run(leave, 60), 'object-leaves').length, 1);
  assert.equal(kinds(run(leave, 60, {shifts:[[16, 18]]}), 'object-leaves').length, 0);
  assert.equal(kinds(run(leave, 60, {cuts:[[16, 16.5]]}), 'object-leaves').length, 0);
});
