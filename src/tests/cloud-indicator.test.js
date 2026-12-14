import test from 'node:test';
import assert from 'node:assert/strict';
import {dotLift} from '../web/cloud-indicator.js';

test('sync dots rise left to right and stay within 2.5 CSS pixels at 20px',()=>{
 for(let i=0;i<3;i++){
  const delay=i*180;
  assert.equal(dotLift(delay,i),0);
  assert.equal(dotLift(delay+240,i)*20/24,2.5);
  assert.equal(dotLift(delay+480,i),0);
  assert.equal(dotLift(delay+1240,i),dotLift(delay+240,i));
 }
});
