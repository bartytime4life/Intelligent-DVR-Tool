import test from 'node:test';
import assert from 'node:assert/strict';
import {coverage, target, addMark} from '../src/angle-review.mjs';

const ranges = {length:2,start:i=>[0,4][i],end:i=>[3,10][i]};
test('later and earlier starts clip against reference bounds', () => {
  assert.deepEqual(coverage(10,8,-1), {start:1,end:9});
  assert.deepEqual(coverage(10,8,2), {start:0,end:6});
  assert.deepEqual(coverage(10,18,0), {start:0,end:10});
  assert.equal(coverage(10,8,-10), null);
});
test('never treat unlinked or invalid clips as synchronized', () => {
  for (const offset of [null,undefined,NaN,Infinity,'0']) {
    assert.equal(coverage(10,8,offset), null);
    assert.equal(target(2,8,offset,ranges), null);
  }
});
test('seekable intervals exclude gaps, negative times and exact end', () => {
  assert.equal(target(0,8,-1,ranges),null);
  assert.equal(target(1,8,-1,ranges),0);
  assert.equal(target(4,8,-1,ranges),null);
  assert.equal(target(5,8,-1,ranges),4);
  assert.equal(target(9,8,-1,ranges),null);
  assert.equal(target(1,8,1,ranges),2);
  assert.equal(target(1,8,1,{length:0}),null);
});
test('marks are bounded, unique and chronological', () => {
  const marks = addMark([2],1,3);
  assert.deepEqual(marks,[1,2]);
  for (const t of [1.001,3,-1,NaN]) assert.equal(addMark(marks,t,3),marks);
  assert.equal(addMark(Array(24).fill(1),2,3).length,24);
});
