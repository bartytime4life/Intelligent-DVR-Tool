import test from 'node:test';
import assert from 'node:assert/strict';
import { captureStills, stillKey } from '../src/moment-stills.mjs';

// A made-up player: it records where it was asked to seek and draws the time it is at. No pixels are involved.
function player(duration = 1) {
  const seeks = [];
  class Video extends EventTarget {
    videoWidth = 640; videoHeight = 360; duration = duration; muted = false; at = 0;
    set src(value) { queueMicrotask(() => this.dispatchEvent(new Event('loadeddata'))); }
    get currentTime() { return this.at; }
    set currentTime(value) { seeks.push(value); this.at = value; queueMicrotask(() => this.dispatchEvent(new Event('seeked'))); }
    removeAttribute() {}
    load() {}
  }
  const video = new Video();
  const canvas = {drawn:null, getContext() { return {drawImage:v => { canvas.drawn = v.at; }}; }, toDataURL() { return `data:image/jpeg;generated,${canvas.drawn}`; }};
  return {seeks, doc:{createElement:tag => tag === 'video' ? video : canvas}};
}
async function stillsFor(moments, options) {
  const made = {}, {seeks, doc} = player(options?.duration);
  await captureStills('blob:generated', moments, {doc, onStill:(key, picture) => { made[key] = picture; }});
  return {made, seeks};
}

test('a still stays with its own time when the key-moment list changes under it', async () => {
  // Removing a pattern shifts the list: "moment-3" was at 0 s and is now the arrival at 60 s.
  const before = [{id:'moment-1', seconds:0}, {id:'moment-2', seconds:0}, {id:'moment-3', seconds:0}, {id:'moment-4', seconds:60}];
  const after = [{id:'moment-1', seconds:0}, {id:'moment-2', seconds:0}, {id:'moment-3', seconds:60}, {id:'moment-4', seconds:90}];
  const {made} = await stillsFor(before, {duration:120});
  assert.equal(made[stillKey(after[2])], 'data:image/jpeg;generated,60');
  assert.equal(made[stillKey(after[0])], 'data:image/jpeg;generated,0');
  assert.equal(made[stillKey(after[3])], undefined); // Not made yet, so no picture rather than another moment's.
  assert.equal(made['moment-3'], undefined);
});

test('a key moment on the last picture is drawn at its own time, not an earlier one', async () => {
  const last = 29 / 30;
  const {made, seeks} = await stillsFor([{id:'moment-1', seconds:last}], {duration:1});
  assert.deepEqual(seeks, [last]);
  assert.equal(made[String(last)], `data:image/jpeg;generated,${last}`);
});

test('a time past the end of the recording gets no picture instead of an earlier one', async () => {
  const {made, seeks} = await stillsFor([{id:'moment-1', seconds:.5}, {id:'moment-2', seconds:1.4}], {duration:1});
  assert.deepEqual(seeks, [.5]);
  assert.equal(made['0.5'], 'data:image/jpeg;generated,0.5');
  assert.equal(made['1.4'], null);
});
