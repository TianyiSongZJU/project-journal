import test from 'node:test';
import assert from 'node:assert/strict';
import {projectDistribution,roundedMinutes} from '../web/vision-distribution.js';
import {suggestionRows,allocationFrames,allocationSummary} from '../web/suggestion-rows.js';
test('repeated observations cannot inflate time; keep conflict and missing samples separate',()=>{
 const d=projectDistribution({slots:[{at:0,seconds:480,clues:[
  {at:0,count:5,minutes:[{at:0,project:'a',count:4},{at:1,project:'b',count:1}]},
  {at:5,count:2,conflict:true}
 ]}]});
 assert.deepEqual(d.totals,[['a',60],['b',60],['',360]]);
 assert.deepEqual(d.spans.map(s=>s.id),['a','b',null,'',null]);
});
test('project estimate never exceeds app total even with multiple simultaneous matches',()=>{
 const d=projectDistribution({slots:[{at:0,seconds:120,clues:[{at:0,project:'a'},{at:0,project:'b'},{at:5,project:'b'}]}]});
 assert.deepEqual(d.totals,[['b',60],['',60]]);
});
test('combine only touching suggestions with identical project, reasons and confidence',()=>{
 const segment=(start,reasons=['window'],confidence='medium',projectId='a')=>({start,end:start+5,reasons,confidence,projectId});
 const parts=[segment(0),segment(5),segment(10,['window','file']),segment(15),segment(25),segment(30,undefined,'strong'),segment(35,undefined,'strong','b')];
 assert.deepEqual(suggestionRows(parts).map(r=>[r.index,r.count,r.end]),[[0,2,10],[2,1,15],[3,1,20],[4,1,30],[5,1,35],[6,1,40]]);
 assert.equal(parts[0].end,5);
});

test('estimates round to whole minutes without inflating the displayed total',()=>{
 assert.deepEqual(roundedMinutes([['a',1472.5],['b',300],['',947.5]]),[24,5,16]);
});
test('precise allocations share only overlapping quarter frames, preserving exact times and selection',()=>{
 const items=[{start:5,end:10,id:'a'},{start:10,end:15,id:'b'},{start:15,end:20,id:'c'}];
 const frames=allocationFrames(items,'b');
 assert.deepEqual(frames.map(f=>[f.displayStart,f.displayEnd,f.primary.id,f.items.length]),[[0,15,'b',2],[15,30,'c',1]]);
 assert.deepEqual(items.map(i=>[i.start,i.end]),[[5,10],[10,15],[15,20]]);
});
test('frame title totals repeated projects, ignores unassigned time and keeps the first tie',()=>{
 const items=['a','b','b','a','c',''].map((projectId,i)=>({projectId,start:i*5,end:i*5+5}));
 assert.deepEqual(allocationSummary(items),{projectId:'a',others:2});
 assert.deepEqual(allocationSummary(items.slice(0,3)),{projectId:'b',others:1});
 assert.deepEqual(allocationSummary(items.slice(4)),{projectId:'c',others:0});
});
