import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRecognition } from '../src/recognition.mjs';
import { buildContext, contextAt } from '../src/context-timeline.mjs';
import { buildChapters } from '../src/chapters.mjs';
import { answerQuery, answerQuestion, readQuestion } from '../src/timeline-search.mjs';
import { openSavedTimeline, saveTimeline } from '../src/saved-timeline.mjs';
import { checkSound, listenTo, stopListening } from '../src/sound.mjs';
import { recognitionFixture } from './fixtures/recognition.mjs';

const run = parseRecognition(recognitionFixture()), model = {name:'Test model'};
const heard = (change = {}) => ({schema:'intelligent-dvr.sound.v1', method:'decoded-audio-v1', source_sha256:run.receipt.source_sha256,
  track:{codec:'aac', sample_rate:16000, channels:1, tracks:1}, stopped:null, read_until:60, listened:[[0, 60]], no_signal:[],
  speech:{state:'listened', model, found:[{start:10, end:16, words:'Your delivery is at the back door, don’t wait.'}, {start:20, end:21, words:null}]},
  sounds:{state:'listened', model, least_score:.4, found:[{start:25, end:28, kind:'alarm', score:.9}, {start:40, end:44, kind:'dog', score:.8}]},
  loud:{settings:{}, omitted:0, found:[{start:25, end:26, level_db:-9, rise_db:40}]}, ...change});
const timeline = (record = heard()) => buildContext(run, {sound:{record}, duration:60});
const texts = record => record.summary.map(s => s.text).join('\n');

test('speech, sounds and loud moments get rows, sentences and key moments of their own', () => {
  const record = timeline(), of = channel => record.entries.filter(e => e.channel === channel && !/measured/.test(e.kind));
  assert.deepEqual(of('speech').map(e => [e.start, e.label]), [[10, '“Your delivery is at the back door, don’t wait.”'], [20, 'Words not clear']]);
  assert.deepEqual(of('sounds').map(e => e.label), ['Alarm', 'Dog barking']); assert.equal(of('loud').length, 1);
  assert.match(texts(record), /Speech was heard twice, first from 0:10\.0 to 0:16\.0\. Who was speaking is not known\./);
  assert.match(texts(record), /written down by a machine: “Your delivery/);
  assert.match(texts(record), /A sound like “alarm” was heard once from 0:25\.0 to 0:28\.0\./);
  assert.equal(record.sound.speakers_identified, false);
  assert.ok(record.limits.some(l => /No voice is tied to anyone/.test(l)));
  const moments = buildChapters(record).key_moments;
  assert.deepEqual(moments.filter(m => m.kind === 'sound').map(m => m.title), ['Sudden loud sound', 'Heard: alarm', 'Heard: dog barking']);
  const ids = new Set(record.entries.map(e => e.id));
  assert.equal(ids.size, record.entries.length);
  for (const s of record.summary) assert.ok(s.refs.length && s.refs.every(id => ids.has(id)), s.text);
});

test('a timeline without a listening step has no sound rows at all', () => {
  const record = buildContext(run, {duration:60});
  assert.equal(record.sound, null); assert.ok(!record.channels.some(c => ['speech', 'sounds', 'loud'].includes(c.id)));
  assert.match(answerQuestion(record, 'was an alarm heard').text, /cannot tell you what anyone said or what was heard/);
});

test('time that was not listened to never reads as nothing heard, and says why', () => {
  const empty = {speech:{state:'listened', model, found:[]}, sounds:{state:'listened', model, found:[]}, loud:{omitted:0, found:[]}};
  const status = (record, t) => Object.fromEntries(contextAt(record, t).filter(c => ['speech', 'sounds', 'loud'].includes(c.channel)).map(c => [c.channel, c.status]));
  const all = value => ({speech:value, sounds:value, loud:value});
  const mute = timeline(heard({...empty, track:null, listened:[], read_until:0}));
  assert.deepEqual(status(mute, 5), all('not-measured')); assert.match(texts(mute), /has no sound track/); assert.doesNotMatch(texts(mute), /No speech was heard/);
  assert.match(answerQuestion(mute, 'did anyone speak').text, /not measured.*no sound track/);
  const off = timeline(heard({...empty, listened:[], no_signal:[[0, 60]]}));
  assert.deepEqual(status(off, 5), all('not-measured')); assert.match(texts(off), /microphone may be off/);
  const halted = timeline(heard({...empty, listened:[[0, 30]], read_until:30, stopped:'stopped'}));
  assert.deepEqual(status(halted, 5), all('nothing-found')); assert.deepEqual(status(halted, 40), all('not-measured'));
  assert.ok(halted.entries.some(e => e.channel === 'speech' && e.label === 'Speech: not measured (listening was stopped)'));
  assert.match(texts(halted), /Sound was not listened to for 30\.0 of 60\.0 seconds\./);
  const plain = timeline(heard({speech:{state:'not-installed', model:null, found:[]}, sounds:{state:'not-installed', model:null, found:[]}}));
  assert.deepEqual(status(plain, 5), {speech:'not-measured', sounds:'not-measured', loud:'nothing-found'});
  assert.match(texts(plain), /Speech and sounds were not measured: the speech and sound models are not installed\./);
  assert.match(answerQuestion(plain, 'was an alarm heard').text, /not measured.*models are not installed/);
  const holed = timeline(heard({...empty, listened:[[0, 20], [25, 60]], no_signal:[[20, 25]]}));
  assert.ok(holed.entries.some(e => e.channel === 'loud' && /carries no signal there/.test(e.label)));
});

test('spoken words and sounds are found by typed questions', () => {
  const record = timeline(), ask = text => answerQuestion(record, text), first = text => record.entries.find(e => e.id === ask(text).refs[0])?.start;
  for (const q of ['when was delivery said', 'did anyone say "back door"', 'how many times was delivery mentioned', 'did anyone mention don’t wait', 'the word delivery before 0:30', 'did someone say Back Door?'])
    { assert.equal(ask(q).kind, 'answer', q); assert.equal(ask(q).refs.length, 1, q); assert.equal(first(q), 10, q); assert.match(ask(q).text, /machine transcript/); }
  assert.match(ask('was the word delivery said after 0:30').text, /^None found/);
  assert.match(ask('did anyone say deliver').text, /^None found/); // Whole words only.
  assert.equal(first('was an alarm heard'), 25); assert.equal(first('when did a dog bark'), 40); assert.equal(first('sudden loud moments'), 25);
  assert.equal(ask('what was said between 0:05 and 0:30').refs.length, 2); assert.equal(ask('what was heard').refs.length, 5);
  assert.equal(ask('what was heard at 0:12').at, 12);
  for (const q of ['who said delivery', 'who was shouting', 'whose voice is that']) assert.equal(ask(q).kind, 'outside', q);
  assert.equal(readQuestion(record, 'how many people').query.label, 'person');
  assert.deepEqual(answerQuery(record, {words:'back door'}).refs, ['speech-1']);
  // Nothing about sound is half-read.
  assert.equal(ask('was anyone talking when the car left').kind, 'unread');
});

test('a saved timeline keeps what was heard, and drops it when it was changed', () => {
  const {text} = saveTimeline(run, {sound:{record:heard()}}), opened = openSavedTimeline(JSON.parse(text));
  assert.deepEqual(opened.sound.record, JSON.parse(JSON.stringify(heard()))); assert.deepEqual(opened.notes, []);
  const other = JSON.parse(text); other.sound.source_sha256 = 'c'.repeat(64);
  const dropped = openSavedTimeline(other);
  assert.equal(dropped.sound, null); assert.match(dropped.notes.join(' '), /saved sound results did not belong/);
  const old = JSON.parse(text); delete old.sound;
  assert.equal(openSavedTimeline(old).sound, null);
});

test('records that are not well formed or belong elsewhere are refused', () => {
  const bad = [{source_sha256:'c'.repeat(64)}, {schema:'x'}, {listened:[[5, 2]]}, {listened:[[0, 90]]}, {read_until:NaN}, {stopped:'because'}, {track:null},
    {speech:{state:'listened', model, found:[{start:1, end:2, words:''}]}}, {speech:{state:'listened', model, found:[{start:9, end:10, words:null}, {start:1, end:2, words:null}]}},
    {speech:{state:'not-installed', model:null, found:[{start:1, end:2, words:null}]}}, {speech:{state:'listened', model:null, found:[]}},
    {sounds:{state:'listened', model, found:[{start:1, end:2, kind:'toString', score:.9}]}}, {loud:{omitted:0, found:[{start:1, end:2}]}}, {loud:null}];
  for (const change of bad) assert.throws(() => checkSound(heard(change), run), undefined, JSON.stringify(change));
  assert.throws(() => buildContext(run, {sound:{record:heard({source_sha256:'c'.repeat(64)})}}), /do not belong/);
  assert.equal(checkSound(heard(), run).read_until, 60);
});

test('listening starts, follows and stops through the local service only', async () => {
  const calls = [], states = [{state:'running', frames:5}, {state:'completed', record:heard()}], seen = [];
  const fetcher = async (url, options) => { calls.push([options.method, url]); return {ok:true, json:async () => states.shift()}; };
  const origin = {path:'analysis/whole/runs/' + 'a'.repeat(32), token:'t'};
  assert.equal((await listenTo(origin, run, {fetcher, interval:1, progress:n => seen.push(n)})).read_until, 60);
  assert.deepEqual(calls, [['POST', `/api/${origin.path}/sound`], ['GET', `/api/${origin.path}/sound`]]); assert.deepEqual(seen, [5]);
  states.push({}); await stopListening(origin, {fetcher});
  assert.equal(calls.at(-1)[1], `/api/${origin.path}/sound/cancel`);
});
