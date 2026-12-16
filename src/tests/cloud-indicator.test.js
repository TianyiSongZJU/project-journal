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

import {traffic,localStamp,syncEstimate} from '../web/cloud-details.js';
test('sync details retain small checks and use the local clock',()=>{
 assert.equal(traffic(0),'0 B');
 assert.equal(traffic(307),'307 B');
 assert.equal(traffic(1350000000),'1.35 GB');
 assert.equal(traffic(2990873),'2.99 MB');
 assert.equal(localStamp(new Date(2026,0,2,5,9,17).getTime()/1000),'01-02 05:09:17');
});

test('sync estimate uses local time, marks midnight and hides stale schedules',()=>{
 const now=new Date(2026,11,31,23,58,0);
 const seconds=now.getTime()/1000;
 assert.equal(syncEstimate(seconds+65,now),'预计 23:59:05');
 assert.equal(syncEstimate(seconds+65,now,'synced'),'下次检查 23:59:05');
 assert.equal(syncEstimate(seconds+125,now,'synced'),'下次检查 明天 00:00:05');
 for(const state of ['syncing','paused','offline','error','incoming','disabled','checking'])assert.equal(syncEstimate(seconds+65,now,state),'');
 assert.equal(syncEstimate(seconds+125,now),'预计 明天 00:00:05');
 for(const value of [undefined,0,seconds,seconds-1])assert.equal(syncEstimate(value,now),'');
});
