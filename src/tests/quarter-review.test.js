import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestTimeSlots} from '../web/time-suggestions.js';
import {reviewChange,reviewQueue,reviewWindow} from '../web/quarter-review.js';

test('review shows local assignments plus recommendations, never repeats covered or dismissed minutes',()=>{
 const blocks=[{start:0,end:15,projectId:'a'},{start:15,end:18,projectId:'b'}];
 const slots=[{start:13,end:20,projectId:'a',confidence:'medium'}];
 const pending=[{start:18,end:20,projectId:'a',pending:true}];
 const model={blocks,slots,pending,dismissed:[{start:16,end:17,projectId:'a'}],
  alternatives:[{start:15,end:20,projectId:'a',review:'其他候选'},{start:17,end:18,projectId:'c',review:'其他候选'}]};
 assert.deepEqual(reviewWindow(model,0,15),blocks.slice(0,1));
 const page=reviewWindow(model,15,30);
 assert.deepEqual(page.map(b=>[b.projectId,b.start,b.end,b.review]),[
  ['b',15,18,undefined],['a',18,20,undefined],['a',15,16,'系统推荐'],['a',17,18,'系统推荐'],['c',17,18,'其他候选']
 ]);
 assert.equal(page.filter(b=>b.pending&&!b.review).length,1);
 assert.deepEqual(reviewWindow(model,30,45),[]);
 assert.deepEqual(new Set(reviewWindow(model,0,60).map(b=>b.projectId)),new Set(['a','b','c']));
 assert.equal(blocks[0].end,15);
 assert.equal(slots[0].start,13);
});

test('a tied vote with named candidates does not add an extra blank project',()=>{
 const vote={start:8,end:9,projectId:'',pending:true,review:'归属待定'};
 const model={blocks:[],slots:[],pending:[vote],dismissed:[],alternatives:['a','b'].map(projectId=>({...vote,projectId}))};
 assert.deepEqual(reviewWindow(model,0,15).map(b=>b.projectId),['a','b']);
 assert.deepEqual(reviewWindow({...model,alternatives:[]},0,15),[vote]);
});

test('pending minutes use union and quarter boundaries, not hit counts',()=>{
 assert.deepEqual(reviewQueue([{start:615,end:620},{start:611,end:617},{start:611,end:613}]),{minutes:9,starts:[600,615]});
});
test('reassigning across projects preserves tails and prevents double counting',()=>{
 const blocks=[{start:50,end:61,projectId:'a',id:'a'},{start:61,end:68,projectId:'b',id:'b'}];
 const {conflicts,next}=reviewChange(blocks,{start:56,end:63,projectId:'c'});
 assert.deepEqual(conflicts.map(x=>x.end-x.start),[5,2]);
 assert.deepEqual(next.map(x=>[x.start,x.end,x.projectId]),[[50,56,'a'],[56,63,'c'],[63,68,'b']]);
 assert.equal(blocks[0].end,61);
 const cut=reviewChange(next,{start:57,end:59,projectId:''}).next;
 assert.equal(new Set(cut.map(x=>x.id)).size,4);
 assert.equal(cut.reduce((n,b)=>n+b.end-b.start,0),16);
 assert.throws(()=>reviewChange(next,{start:56,end:1441,projectId:'x'}));
});

test('evidence diagrams preserve real save and recognition times without changing the suggestion',()=>{
 const sample={start:540,end:555,deviceId:'one',app:'Editor',seconds:900,minuteSeconds:Array(15).fill(60)};
 const files=[543,551].map(at=>({at,deviceId:'one',projectId:'a',name:'file',stamp:String(at)}));
 const input={activities:[sample],files,projectIds:['a']};
 const reviewSignals=new Map();
 assert.deepEqual(suggestTimeSlots({...input,reviewSignals}),suggestTimeSlots(input));
 assert.deepEqual(reviewSignals.get(545).file,{at:551,previous:543});
 reviewSignals.clear();
 suggestTimeSlots({...input,reviewSignals,rules:{fileBack:false}});
 assert.equal(reviewSignals.has(545),false);
 assert.deepEqual(reviewSignals.get(551).file,{at:551,previous:null});
 reviewSignals.clear();
 const visionClues=[{count:2,minutes:[{at:0,project:'a',count:1},{at:4,project:'a',count:1}]}];
 const measured={...input,activities:[{...sample,visionClues}],files:[]};
 assert.deepEqual(suggestTimeSlots({...measured,reviewSignals}),suggestTimeSlots(measured));
 const bridge=reviewSignals.get(542).signals[0];
 assert.deepEqual([bridge.kind,bridge.from,bridge.to],['bridge',540,544]);
 assert.equal(reviewSignals.get(544).signals[0].count,1);
});
