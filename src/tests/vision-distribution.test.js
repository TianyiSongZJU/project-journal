import test from 'node:test';
import assert from 'node:assert/strict';
import {projectDistribution,roundedMinutes} from '../web/vision-distribution.js';
import {detailQuarters,coveredSlices,suggestionRows,allocationFrames,allocationSummary,projectRuns,removeSlices} from '../web/suggestion-rows.js';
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

test('quarter winners merge by project, never by source id or the active editor',()=>{
 const b=(id,projectId,start,end)=>({id,projectId,start,end});
 const blocks=[b('1','a',0,5),b('2','b',5,10),b('3','a',10,20),b('4','b',20,40),b('5','a',40,45),b('6','b',60,65)];
 const before=structuredClone(blocks),frames=allocationFrames(blocks,'3');
 assert.deepEqual(frames.map(f=>[f.displayStart,f.displayEnd,f.projectId,f.others]),[[0,15,'a',1],[15,45,'b',1],[60,75,'b',0]]);
 assert.equal(frames[1].primary.id,'3');
 assert.deepEqual(frames[1].quarters.map(q=>q.parts.map(b=>b.end-b.start)),[[5,10],[10,5]]);
 assert.deepEqual(removeSlices(blocks,frames[0].items),[b('3','a',15,20),...blocks.slice(3)]);
 assert.deepEqual(removeSlices(blocks,frames[1].items),[...blocks.slice(0,2),b('3','a',10,15),blocks[5]]);
 assert.deepEqual(blocks,before);
});
test('project rails join gaps of up to ten minutes without billing the gap',()=>{
 const parts=[[0,5],[10,20],[30,35],[50,60]].map(([start,end])=>({start,end}));
 const runs=projectRuns(parts);
 assert.deepEqual(runs.map(x=>[x.start,x.end]),[[0,35],[50,60]]);
 assert.equal(runs.flatMap(r=>r.items).reduce((n,b)=>n+b.end-b.start,0),30);
});

test('cancelling a morning display frame leaves hidden pre-08:00 minutes intact',()=>{
 const blocks=[{id:'early',start:465,end:495,projectId:'a'}];
 const [f]=allocationFrames(blocks,'',480);
 assert.deepEqual(removeSlices(blocks,f.items),[{...blocks[0],end:480}]);
 assert.equal(f.sources[0],blocks[0]);
});

test('detail bands preserve gaps, status and exact source boundaries when clicked',()=>{
 const blocks=[{id:'1',projectId:'a',start:5,end:10},{id:'2',projectId:'a',start:10,end:20}];
 const pending=[{projectId:'a',start:20,end:25,pending:true},{projectId:'a',start:25,end:30,pending:true,dismissed:true}];
 const q=detailQuarters([...blocks,...pending]);
 assert.deepEqual(q.map(q=>q.parts.map(b=>[b.start,b.end])),[[[5,15]],[[15,20],[20,25],[25,30]]]);
 const target=q[0].parts[0];
 assert.deepEqual(coveredSlices(blocks,target).map(x=>x.id),['1','2']);
 assert.deepEqual(coveredSlices(blocks.slice(1),target),[]);
 assert.deepEqual(removeSlices(blocks,coveredSlices(blocks,target)),[{...blocks[1],start:15}]);
 assert.equal(blocks[0].end,10);
});
