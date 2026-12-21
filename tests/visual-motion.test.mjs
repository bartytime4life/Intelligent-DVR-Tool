import test from 'node:test';
import assert from 'node:assert/strict';
import {visualMotion} from '../src/visual-motion.mjs';

test('decorative motion runs only with a visible page and no pause preference',()=>{
  assert.equal(visualMotion(),'full');
  for(const paused of [false,true]) for(const reduced of [false,true]) for(const hidden of [false,true]) {
    assert.equal(visualMotion({paused,reduced,hidden}), paused||reduced||hidden?'quiet':'full');
  }
});
