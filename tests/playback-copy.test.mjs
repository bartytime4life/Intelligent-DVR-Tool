import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cancelCopy, checkCopyRecord, makeCopy, originalLength } from '../src/playback-copy.mjs';

const parent = 'a'.repeat(64), expected = {parent, width:320, height:240};
const bytes = Buffer.from('generated copy bytes'), sha = createHash('sha256').update(bytes).digest('hex');
const record = {schema:'intelligent-dvr.playback-copy.v1', parent_sha256:parent, copy_sha256:sha, timing:'same-relative-pts', width:320, height:240};
const origin = {path:'analysis/jobs/' + 'b'.repeat(32), token:'t'};
const json = (value, status = 200) => new Response(JSON.stringify(value), {status});

test('a copy must name this original, its size and its timing', () => {
  assert.equal(checkCopyRecord(record, expected), record);
  for (const change of [{parent_sha256:'c'.repeat(64)}, {copy_sha256:parent}, {copy_sha256:'x'}, {width:640}, {timing:'other'}, {schema:'other'}])
    assert.throws(() => checkCopyRecord({...record, ...change}, expected), /does not belong to this recording/);
  assert.throws(() => checkCopyRecord(null, expected), /does not belong/);
});

test('making a copy starts once, follows progress and reports the service message', async () => {
  const calls = [], seen = [];
  const replies = [json({state:'running', frames:0}, 202), json({state:'running', frames:12}), json({state:'failed', error:{message:'Export a shorter part.'}})];
  const fetcher = async (url, options) => { calls.push([options.method, url, options.headers['X-DVR-Token']]); return replies.shift(); };
  await assert.rejects(makeCopy(origin, expected, {fetcher, interval:1, progress:n => seen.push(n)}), /Export a shorter part/);
  assert.deepEqual(calls, [['POST', `/api/${origin.path}/playback`, 't'], ['GET', `/api/${origin.path}/playback`, 't'], ['GET', `/api/${origin.path}/playback`, 't']]);
  assert.deepEqual(seen, [0, 12]);
});

test('a copy for another recording is refused before its video is read', async () => {
  let reads = 0;
  const fetcher = async url => { if (url.endsWith('/video')) reads++; return json({state:'completed', record:{...record, parent_sha256:'c'.repeat(64)}}); };
  await assert.rejects(makeCopy(origin, expected, {fetcher}), /does not belong/);
  assert.equal(reads, 0);
});

test('cancelling stops following the copy', async () => {
  const controller = new AbortController();
  const fetcher = async () => { queueMicrotask(() => controller.abort()); return json({state:'running', frames:0}); };
  await assert.rejects(makeCopy(origin, expected, {fetcher, signal:controller.signal, interval:5000}), error => error.name === 'AbortError');
});

test('a copy that stopped early never sets the length of the original', () => {
  assert.equal(originalLength(12.5, undefined), 12.5); assert.equal(originalLength(12.5, {complete:true}), 12.5);
  assert.equal(originalLength(12.5, {complete:false}), null); assert.equal(originalLength(NaN, undefined), null);
});

test('abandoning a copy sends a cancel that outlives the page', async () => {
  let sent;
  await cancelCopy(origin, {keepalive:true, fetcher:async (url, options) => { sent = [url, options.method, options.keepalive]; return json({state:'cancelled'}); }});
  assert.deepEqual(sent, [`/api/${origin.path}/playback/cancel`, 'POST', true]);
});
