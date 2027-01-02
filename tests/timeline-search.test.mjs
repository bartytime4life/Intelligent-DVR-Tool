import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContext } from '../src/context-timeline.mjs';
import { joinParts } from '../src/recording-parts.mjs';
import { answerQuestion, describeQuery, readQuestion, searchTimeline, groups } from '../src/timeline-search.mjs';
import { wholeFixture } from './fixtures/recording-parts.mjs';

// A hand-checked record. Generated metadata only: this checks the rules, not accuracy on footage.
// Ten pictures a second, sampled every half second, three minutes. 1:40 to 2:00 was not analyzed.
//   person #1  0:00-1:39.5  starts in "Staff door" (left fifth), walks right 0:10-0:30, enters "Door" at 0:25 and stays
//   car #2     0:20-0:49.5  in "Staff door"
//   person #3  0:40-1:09.5  stands in "Staff door"
//   person #4  2:10-2:39.5  starts in "Door", walks left 2:15-2:30, leaves Door at 2:19.5, enters "Staff door" at 2:27.5
//   one rule observation at 0:01
const between = (f, a, b) => f >= a * 10 && f < b * 10;
const lerp = (f, a, b, x0, x1) => x0 + (x1 - x0) * Math.min(1, Math.max(0, (f - a * 10) / ((b - a) * 10)));
const scene = f => [
  ...(between(f, 0, 100) ? [{key:'a', box:[lerp(f, 10, 30, .05, .6), .3, .1, .4]}] : []),
  ...(between(f, 40, 70) ? [{key:'b', box:[.1, .3, .1, .4]}] : []),
  ...(between(f, 130, 160) ? [{key:'c', box:[lerp(f, 135, 150, .6, .05), .3, .1, .4]}] : []),
  ...(between(f, 20, 50) ? [{key:'v', label:'car', box:[.05, .7, .3, .2]}] : []),
];
const areas = [{name:'Door', rect:[.5, 0, .3, 1]}, {name:'Staff door', rect:[0, 0, .2, 1]}];
function make(patterns = {areas, fixedCamera:true}) {
  const {manifest, reviews} = wholeFixture({scene, parts:[{first:0, end:1000, events:[{id:'e1', frame:10}]}, {first:1000, end:1200, state:'failed', reason:'failed'}, {first:1200, end:1800}]});
  return buildContext(joinParts(manifest, reviews), {patterns});
}
const record = make(), ids = new Set(record.entries.map(e => e.id));
const ask = text => answerQuestion(record, text);
const linked = a => { assert.ok(a.refs.length > 0, a.text); for (const id of a.refs) assert.ok(ids.has(id), id); return a; };

test('search by kind, area, track, time range and duration', () => {
  const find = q => searchTimeline(record, q).entries.map(e => e.id);
  assert.deepEqual(find({group:'enter'}), ['enter-1-1-1', 'enter-4-2-1']);
  assert.deepEqual(find({group:'enter', area:'Door'}), ['enter-1-1-1']);
  assert.deepEqual(find({group:'enter', area:'Door', from:120}), []);
  assert.deepEqual(find({group:'exit', to:60}), ['exit-1-2-1']);
  assert.deepEqual(find({group:'objects', track:3}), ['track-3']);
  assert.deepEqual(find({group:'objects', label:'car'}), ['track-2']);
  assert.deepEqual(find({group:'stay', longer:30}), ['track-1', 'visit-1-1-1']);
  assert.deepEqual(find({group:'visit', shorter:10}), ['visit-4-1-1']);
  assert.deepEqual(find({group:'visit', area:'Staff door', from:30, to:60}), ['visit-3-2-1']);
  assert.deepEqual(find({group:'travel', way:'left'}), ['travel-4-1']);
  assert.deepEqual(find({group:'rule'}), ['rule-e1']);
  assert.deepEqual(find({group:'gap', from:90, to:110}), ['not-measured-areas-1', 'not-measured-travel-1', 'not-measured-near-1', 'not-measured-together-1', 'not-measured-vehicles-1', 'not-measured-objects-1']);
  assert.deepEqual(find({track:4}).length, 6);
  assert.throws(() => searchTimeline(record, {group:'nonsense'}), /Unknown kind/);
  for (const g of groups) assert.doesNotThrow(() => searchTimeline(record, {group:g.id}));
  // Coverage travels with every result.
  const partly = searchTimeline(record, {group:'enter'}).coverage;
  assert.equal(partly.unmeasured_seconds, 20.5);
  assert.deepEqual(partly.gaps, ['not-measured-areas-1']);
  assert.equal(searchTimeline(record, {group:'near', from:100, to:120}).coverage.none, true);
  assert.equal(describeQuery(record, {group:'enter', area:'Door', from:120}), 'entries into an area, at Door, starting at or after 2:00.0');
});

test('typed searches are read by the fixed grammar, including both examples from the brief', () => {
  const q = text => readQuestion(record, text).query;
  assert.deepEqual(q('entries into Door after 2:00'), {group:'enter', label:null, area:'Door', track:null, way:null, picture:null, sound:null, words:null, from:120, to:null, longer:null, shorter:null});
  assert.deepEqual(q('stays longer than 30 seconds'), {group:'stay', label:null, area:null, track:null, way:null, picture:null, sound:null, words:null, from:null, to:null, longer:30, shorter:null});
  assert.deepEqual(q('Exits from the Staff door between 0:10 and 90 seconds'), {group:'exit', label:null, area:'Staff door', track:null, way:null, picture:null, sound:null, words:null, from:10, to:90, longer:null, shorter:null});
  assert.equal(q('cars in the first 2 minutes').to, 120);
  assert.equal(q('cars in the first 2 minutes').label, 'car');
  assert.equal(q('track #3').track, 3);
  assert.equal(q('person 4 moving right').way, 'right');
  assert.equal(q('who left Door').group, 'exit');
  assert.equal(q('time in Door under 1 minute').shorter, 60);
  assert.equal(q('rule observations').group, 'rule');
  assert.equal(readQuestion(record, 'how many people').ask, 'count');
  assert.equal(readQuestion(record, 'people in the first 30 seconds').ask, 'list');
  assert.deepEqual(readQuestion(record, 'after 1:75').unread, ['1:75']);
  assert.deepEqual(readQuestion(record, 'between 2:00 and 1:00').unread, ['2:00.0 to 1:00.0']);
  assert.deepEqual(readQuestion(record, 'show purple elephants').unread, ['purple', 'elephants']);
  assert.deepEqual(readQuestion(record, '   ').unread, []);
});

test('each question type is answered from the entries, and links to them', () => {
  let a = linked(ask('How many people?'));
  assert.equal(a.kind, 'answer');
  assert.match(a.text, /^3 tracks match \(people and objects, of “person”\)\. The first is person #1, from 0:00\.0 to 1:39\.5\. A track is one box followed over time, not a count of different people\. 20 seconds of that time were not measured\.$/);
  assert.deepEqual(a.refs, ['track-1', 'track-3', 'track-4']);
  a = linked(ask('how many cars'));
  assert.deepEqual(a.refs, ['track-2']);
  a = linked(ask('when was track #3 first seen'));
  assert.match(a.text, /^First: person #3, from 0:40\.0 to 1:09\.5\./);
  a = linked(ask('last exit'));
  assert.match(a.text, /^Last to start: person #4 left Door, at 2:19\.5\. 2 match in all\./);
  a = linked(ask('how long was track 1 in Door'));
  assert.match(a.text, /^1 stay in an area, 1 min 15 s added together\. The longest is person #1 in Door, 1 min 15 s, from 0:25\.0 to 1:39\.5\./);
  assert.deepEqual(a.refs, ['visit-1-1-1']);
  a = linked(ask('longest stay in Staff door'));
  assert.match(a.text, /^Longest: car #2 in Staff door, 29\.5 seconds, from 0:20\.0 to 0:49\.5\./);
  a = linked(ask('who entered Staff door'));
  assert.match(a.text, /^person #4\. These are track numbers, not people/);
  a = linked(ask('moved left'));
  assert.deepEqual(a.refs, ['travel-4-1']);
  a = linked(ask('was there a car in Staff door?'));
  assert.match(a.text, /^Yes: 1 stay in an area matches/);
  a = linked(ask('stays longer than 30 seconds'));
  assert.deepEqual(a.refs, ['track-1', 'visit-1-1-1']);
  a = linked(ask('what was not measured'));
  assert.match(a.text, /^9 stretches that were not measured match/);
});

test('what happened at one moment keeps found, nothing found and not measured apart', () => {
  let a = linked(ask('What happened at 0:45?'));
  assert.equal(a.kind, 'answer');
  assert.equal(a.text, 'At 0:45.0: People and objects: person #1, car #2 and person #3. Time in areas: car #2 in Staff door, person #1 in Door and person #3 in Staff door. ' +
    'Nothing found for rule observations, direction of travel, people near each other, objects with people and vehicles stopping. Not measured at that moment: mouth movement, raised wrists and posture and reach.');
  a = linked(ask('what happened at 1:50'));
  assert.equal(a.kind, 'not-measured');
  assert.match(a.text, /^At 1:50\.0: nothing was found\. Not measured at that moment: people and objects,/);
  assert.ok(a.refs.includes('not-measured-objects-1'));
  a = ask('what happened at 9:00');
  assert.equal(a.kind, 'unread');
  assert.match(a.text, /The timeline ends at 3:00\.0/);
});

test('nothing found is not the same as not measured, and both say which entries they rest on', () => {
  let a = linked(ask('entries into Door after 2:00'));
  assert.equal(a.kind, 'answer');
  assert.equal(a.text, 'None found: no entries into an area match (entries into an area, at Door, starting at or after 2:00.0). Not finding something does not show it was absent.');
  assert.deepEqual(a.refs, ['measured-areas-2']);
  a = linked(ask('was anyone near each other'));
  assert.match(a.text, /^None found: .*20\.5 seconds of that time were not measured\. Not finding something does not show it was absent\.$/);
  assert.deepEqual(a.refs, ['measured-near-1', 'measured-near-2', 'not-measured-near-1']);
  a = linked(ask('people near each other between 1:40 and 2:00'));
  assert.equal(a.kind, 'not-measured');
  assert.equal(a.text, 'People near each other was not measured in that time (this part could not be analyzed). That says nothing about whether there were any people near each other.');
  a = linked(ask('did anything happen between 1:45 and 1:55'));
  assert.equal(a.kind, 'not-measured');
  assert.match(a.text, /^Nothing was measured in that time \(this part could not be analyzed\)\. That says nothing about what happened then\.$/);
  a = linked(ask('wrist raised'));
  assert.equal(a.kind, 'not-measured');
  assert.match(a.text, /^Body movement was not measured\./);
  // Without areas, or without the fixed-camera statement, the answer is "not measured", never "none".
  const bare = make(null), plain = make({areas, fixedCamera:false});
  a = answerQuestion(bare, 'entries into Door');
  assert.equal(a.kind, 'unread'); // "Door" is not an area of that record, so it is not guessed at.
  a = answerQuestion(bare, 'how many entries');
  assert.equal(a.kind, 'not-measured');
  assert.match(a.text, /^Areas are not part of this timeline/);
  assert.ok(a.refs.length);
  a = answerQuestion(plain, 'moved left');
  assert.equal(a.kind, 'not-measured');
  assert.match(a.text, /^Direction of travel was not measured \(the camera was not declared fixed\)/);
  assert.ok(a.refs.length);
});

test('questions outside what was measured are refused plainly, and nothing is guessed', () => {
  for (const [text, words] of [
    ['why did person 1 enter Door', /cannot tell you why anyone did something/],
    ['who is person #1', /cannot tell you who anyone is/],
    ['was person 3 angry', /cannot tell you how anyone felt/],
    ['what did they say', /cannot tell you what anyone said/],
    ['was the car stolen', /cannot tell you whether anything was wrong, suspicious/],
    ['did anyone look suspicious near Door', /cannot tell you whether anything was wrong, suspicious/],
    ['is person 4 drunk', /cannot tell you anyone’s health or condition/],
    ['was that the same person as before', /cannot tell you who anyone is/],
  ]) { const a = ask(text); assert.equal(a.kind, 'outside', text); assert.match(a.text, words); assert.deepEqual(a.refs, []); }
  // An area's own name is never mistaken for one of those words.
  assert.equal(ask('entries into Staff door').kind, 'answer');
  let a = ask('is there a weapon');
  assert.equal(a.kind, 'unread');
  assert.match(a.text, /^This could not be read: “weapon”\. Nothing was guessed\. This timeline has “person” and “car”, and the areas Door and Staff door\./);
  assert.equal(ask('track 9').text, 'There is no track #9 in this timeline.');
  assert.match(ask('entries after 5:00').text, /^The timeline ends at 3:00\.0/);
  assert.equal(ask('x'.repeat(5000)).kind, 'unread');
});

// Review findings on the find-and-ask pull request. Each of these fails without its fix.
test('a question about people never counts other classes, even when no person was detected', () => {
  const cars = f => [...(between(f, 0, 60) ? [{key:'v', label:'car', box:[lerp(f, 5, 25, .05, .6), .6, .2, .2]}] : []), ...(between(f, 80, 120) ? [{key:'w', label:'car', box:[.1, .6, .2, .2]}] : [])];
  const {manifest, reviews} = wholeFixture({scene:cars, parts:[{first:0, end:1800}]});
  const only = buildContext(joinParts(manifest, reviews), {patterns:{areas, fixedCamera:true}});
  assert.equal(readQuestion(only, 'how many people').query.label, 'person');
  const none = answerQuestion(only, 'how many people');
  assert.match(none.text, /^None found/); assert.doesNotMatch(none.text, /2 tracks|car/);
  assert.match(answerQuestion(only, 'how many cars').text, /^2 tracks match/);
  // The class is kept when the question asks for another kind of entry, such as entries into an area.
  assert.equal(only.entries.filter(e => e.kind === 'enter' && e.area === 'Door').length, 1);
  const entered = readQuestion(only, 'how many people entered Door');
  assert.deepEqual([entered.query.group, entered.query.label, entered.query.area], ['enter', 'person', 'Door']);
  assert.doesNotMatch(answerQuestion(only, 'how many people entered Door').text, /^1 entr/);
  assert.match(answerQuestion(only, 'how many cars entered Door').text, /^1 entry matches/);
  // In the mixed record the person who entered Door is still counted, and the car in Staff door is not.
  assert.match(ask('how many people entered Door').text, /^1 entry matches/);
  // Body movement has no class, so "anyone" does not empty it.
  assert.equal(readQuestion(record, 'did anyone raise a wrist').query?.label ?? null, null);
});

test('a question about one moment is read in full, and anything it cannot use is reported', () => {
  assert.equal(ask('what happened at 0:45').kind, 'answer');
  assert.equal(ask('what was seen around 0:45').kind, 'answer');
  for (const text of ['what happened at 0:02 for track #99', 'what did purple elephants do at 0:02', 'what happened at 0:45 near the car']) {
    const a = ask(text);
    assert.equal(a.kind, 'unread', text); assert.match(a.text, /Nothing was guessed/); assert.deepEqual(a.refs, []);
  }
  assert.match(ask('what did purple elephants do at 0:02').text, /purple elephants/);
});

test('a kind with no row in the timeline is not measured, never "none found"', () => {
  // A live timeline has no rows for wrists, posture or mouth.
  const live = {...record, live:{}, channels:record.channels.filter(c => !['mouth', 'arms', 'posture'].includes(c.id) && !c.id.startsWith('person-')),
    entries:record.entries.filter(e => !['mouth', 'arms', 'posture'].includes(e.channel) && !e.channel.startsWith('person-'))};
  assert.equal(searchTimeline(live, {group:'movement'}).coverage.none, true);
  const a = answerQuestion(live, 'wrist raised');
  assert.equal(a.kind, 'not-measured'); assert.match(a.text, /Body movement .*not measured/); assert.doesNotMatch(a.text, /None found/);
  assert.ok(a.refs.length > 0);
  // Searching for unmeasured time itself still works.
  assert.equal(searchTimeline(live, {group:'gap'}).coverage.none, false);
});

test('“objects with people” names a kind of entry, not the class person', () => {
  for (const text of ['objects with people', 'objects with a person']) {
    const {query} = readQuestion(record, text);
    assert.equal(query.group, 'together', text);
    assert.equal(query.label, null, text);
  }
  // Entries of this kind carry the object's class, so a person filter would hide every one of them.
  const entry = {id:'object-stays-7', channel:'together', kind:'object-stays', class:'backpack', track:7, tracks:[1], start:12, end:30, label:'backpack #7', refs:['track-7']};
  const withBag = {...record, entries:[...record.entries, entry]};
  assert.deepEqual(searchTimeline(withBag, readQuestion(withBag, 'objects with people').query).entries.map(e => e.id), ['object-stays-7']);
});
