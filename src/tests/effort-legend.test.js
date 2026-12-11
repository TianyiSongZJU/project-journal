import test from 'node:test';
import assert from 'node:assert/strict';
import {heatLevelRanges,level} from '../web/model.js';

test('legend ranges use the same configurable boundaries as calendar colors',()=>{
 for(const estimates of [{},{很短:0.5,短:1,中:3,长:6,很长:9},{很短:2,短:2,中:2,长:5,很长:5}]){
  const ranges=heatLevelRanges(estimates);
  for(const hours of [0,.1,.49,.5,.99,1,1.99,2,2.99,3,4,4.99,5,6,6.99,7,9,10,24]){
   const matches=ranges.filter(r=>!r.empty&&(r.level===0?hours===0:hours>0&&hours>=r.min&&hours<r.max));
   assert.equal(matches.length,1);assert.equal(matches[0].level,level(hours,estimates));
  }
 }
 assert.deepEqual(heatLevelRanges().map(r=>r.shortLabel),['0h','0-2h','2-4h','4-7h','7-10h','10h+']);assert.match(heatLevelRanges()[1].label,/小于 2/);assert.match(heatLevelRanges()[5].label,/10 小时及以上/);
});
