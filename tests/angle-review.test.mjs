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

import { compareAngles } from '../src/angle-answers.mjs';

const full = {length:1,start:()=>0,end:()=>10};
const data = {duration:8, samples:Array.from({length:96},(_,i)=>({t:i/12,wrist:i<6?null:.5,gap:null,tilt:null})),
  arm:[[6,10]],mouth:[],overlap:[],speech:'never expose'};
const views = [{id:'A',duration:10,offset:0,ranges:full},{id:'B',duration:8,offset:-1,ranges:full,data}];
test('an observation on B links to A without attributing it to A', () => {
  const {rows} = compareAngles(views,'When did a hand rise?');
  assert.deepEqual(rows[0].links,[]);
  assert.match(rows[0].text,/No movement metadata/);
  assert.deepEqual(rows[1].links,[{time:1.5,local:.5}]);
  assert.match(compareAngles(views,'What happened at 1.5s?').rows[1].text,/above shoulder/);
});
test('missing and independent angles never borrow coverage or return observations',()=>{
  const extra = [...views,{...views[1],id:'C',offset:null},{...views[1],id:'D',failed:true}];
  const {rows} = compareAngles(extra,'What happened here?',9);
  assert.match(rows[1].text,/No seekable/);
  assert.match(rows[2].text,/Link/);
  assert.match(rows[3].text,/unavailable/);
  assert.ok(rows.slice(1).every(r=>!r.links.length));
});
test('both videos must be seekable for a replay link',()=>{
  for(const n of [0,1]) {
    const missing = views.map((v,i)=>i===n?{...v,ranges:{length:0}}:v);
    assert.deepEqual(compareAngles(missing,'Wrist').rows[1].links,[]);
  }
});
test('decline speech, identity, malformed times and unavailable times',()=>{
  for(const q of ['Who moved?','What words at 2s?','Same person?','Read lips','at -1s','at 10s','at 2s and 3s','at 3:40']) {
    const response = compareAngles(views,q);
    assert.deepEqual(response.rows,[]);
    assert.ok(!response.text.includes(data.speech));
  }
});
test('first common sample inside a partially covered movement is playable',()=>{
  const partial = [views[0],{...views[1],offset:.75}];
  assert.deepEqual(compareAngles(partial,'Wrist').rows[1].links,[{time:0,local:.75}]);
});
test('linked wrist replay respects the requested side',()=>{
  const linked=[views[0],{...views[1],data:{...data,sides:{left:data.arm,right:[]}}}];
  assert.deepEqual(compareAngles(linked,'Left wrist').rows[1].links,[{time:1.5,local:.5}]);
  assert.deepEqual(compareAngles(linked,'Right wrist').rows[1].links,[]);
});
