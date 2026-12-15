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

import {traffic,localStamp} from '../web/cloud-details.js';
test('sync details retain small checks and use the local clock',()=>{
 assert.equal(traffic(0),'0 B');
 assert.equal(traffic(307),'307 B');
 assert.equal(traffic(1350000000),'1.35 GB');
 assert.equal(traffic(2990873),'2.99 MB');
 assert.equal(localStamp(new Date(2026,0,2,5,9,17).getTime()/1000),'01-02 05:09:17');
});
