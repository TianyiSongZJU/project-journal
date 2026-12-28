import test from 'node:test';
import assert from 'node:assert/strict';
import {visionQuarters,visionRuns} from '../web/vision-rail.js';
const range={start:540,end:600};
const app=(visionClues,extra={})=>({start:540,end:555,seconds:780,app:'Editor',visionClues,...extra});
const part=s=>{
 const minutes=Array.from(s,(project,at)=>({project,at,count:1})).filter(m=>m.project!=='-');
 return {minutes,count:minutes.length};
};
test('A / missing / B / C / A stays ordered on the strip and groups A into one row',()=>{
 const [q]=visionQuarters([app(['aa--b','bbbcc','aaaaa'].map(part))],range);
 assert.deepEqual(q.rows.map(r=>[r.id,r.minuteCount]),[['a',7],['b',4],['c',2]]);
 assert.deepEqual(q.rows[0].ranges,[{start:540,end:542},{start:550,end:555}]);
 assert.deepEqual(q.unknown,[{start:542,end:544}]);
 assert.equal(q.ticks.length,13);
});
test('multiple apps and repeated matches keep a single minute marker, not extra minutes',()=>{
 const [q]=visionQuarters([app([part('a----')]),app([part('a----')],{app:'Browser'}),app([part('b----')])],range);
 assert.deepEqual(q.ticks,[.5]);
 assert.deepEqual([...q.minutes[0]],['a','b']);
 assert.deepEqual(q.rows[0].apps,['Editor','Browser']);
 assert.equal(q.rows[0].minuteCount,1);
 assert.equal(q.rows[0].count,2);
});
test('old aggregates never create minute precision, out-of-view and idle apps disappear',()=>{
 const old=app([{project:'a',count:2,minutes:[{at:1,count:1,project:'a'}]}]);
 const [q]=visionQuarters([old],range);
 assert(q.coarse);
 assert.deepEqual(q.ticks,[2.5]);
 assert.deepEqual(q.rows[0].ranges,[{start:540,end:545}]);
 assert.deepEqual(visionQuarters([{...old,seconds:0},{...old,start:510},app([])],range),[]);
 assert.deepEqual(visionQuarters([app([],{projectId:'a',basis:{vision:400}})],range)[0].ticks,[7.5]);
});

test('continuous matches cross quarters, preserve gaps, counts and original precision',()=>{
 const q=visionQuarters([
  app([null,null,part('---aa')]),
  app([part('aa-a-'),{project:'a',count:3}],{start:555,app:'Word'})
 ],range);
 const runs=visionRuns(q).filter(r=>r.id==='a');
 assert.deepEqual(runs.map(r=>[r.start,r.end,r.step,r.count]),[[553,557,1,4],[558,559,1,1],[560,565,5,3]]);
 assert.deepEqual([...runs[0].apps],['Editor','Word']);
});
