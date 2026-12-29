import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingSuggestionDays} from '../web/suggestion-history.js';
const day='2026-10-29';
const activity=(date=day,at=9)=>({id:date+'/'+at,date,kind:'activity',deviceId:'demo',bucketStart:new Date(date+`T${String(at).padStart(2,'0')}:00:00`).getTime()/1000,seconds:900,projectId:'p',attribution:{document:900}});
const sample=()=>({start:'2026-10-24',end:'2026-10-31',projectIds:['p'],evidence:[activity(),activity('2026-10-31'),activity('2026-10-23')],timelineDays:{},rules:{}});
test('reminders reuse suggestions and exclude today, old dates and covered or acknowledged days',()=>{
 const s=sample(),before=JSON.stringify(s),pending=pendingSuggestionDays(s);assert.equal(pending[0].date,day);assert.equal(pending[0].count,1);assert.equal(pending[0].minutes,15);assert.deepEqual([pending[0].slots[0].start,pending[0].slots[0].end,pending[0].slots[0].projectId], [540,555,'p']);assert.deepEqual(pending[0].slots[0].segments, [{start:540,end:555,projectId:'p'}]);assert.equal(JSON.stringify(s),before);
 for(const field of ['blocks','applied'])assert.deepEqual(pendingSuggestionDays({...s,timelineDays:{[day]:{[field]:[{start:540,end:555,projectId:'p'}]}}}),[]);
 assert.deepEqual(pendingSuggestionDays({...s,dateStamps:{[day]:'current'},timelineRead:{[day]:'current'}}),[]);
 assert.equal(pendingSuggestionDays({...s,dateStamps:{[day]:'new'},timelineRead:{[day]:'old'}}).length,1);
 assert.deepEqual(pendingSuggestionDays({...s,rules:{document:false}}),[]);
 assert.deepEqual(pendingSuggestionDays({...s,evidence:[{date:day,id:'file',kind:'file',projectId:'p',name:'one.txt',at:day+'T09:00:00'}]}),[]);
});
test('partial selections keep uncovered suggestions at quarter granularity',()=>{
 const s={...sample(),evidence:[activity(day,9),{...activity(day,9),id:'next',bucketStart:activity().bucketStart+900}]};
 const merged=pendingSuggestionDays(s);assert.equal(merged[0].count,1);assert.equal(merged[0].minutes,30);assert.deepEqual([merged[0].slots[0].start,merged[0].slots[0].end],[540,570]);assert.deepEqual(merged[0].slots[0].segments,[{start:540,end:555,projectId:'p'},{start:555,end:570,projectId:'p'}]);
 const partial=pendingSuggestionDays({...s,timelineDays:{[day]:{blocks:[{start:540,end:555}]}}});assert.equal(partial[0].count,1);assert.deepEqual([partial[0].slots[0].start,partial[0].slots[0].end],[555,570]);
});

test('dismissed ranges disappear from menu reminders while other suggestions remain',()=>{
 const s={...sample(),evidence:[activity(day,9),activity(day,10)],timelineDays:{[day]:{dismissed:[{start:540,end:555,projectId:'p'}]}}};
 const pending=pendingSuggestionDays(s);assert.equal(pending[0].count,1);assert.deepEqual([pending[0].slots[0].start,pending[0].slots[0].end],[600,615]);
 s.timelineDays[day].dismissed.push({start:600,end:615,projectId:'p'});assert.deepEqual(pendingSuggestionDays(s),[]);
 s.timelineDays[day].dismissed=[];assert.equal(pendingSuggestionDays(s)[0].count,2);
});

test('menu reminders use the same five-minute cells and dismissal boundaries',()=>{
 const s={...sample(),evidence:[{...activity(),projectId:'',attribution:{},visionClues:[{},{project:'p',count:2},{}]}]};
 const pending=pendingSuggestionDays(s);assert.equal(pending[0].count,1);assert.equal(pending[0].minutes,5);assert.deepEqual([pending[0].slots[0].start,pending[0].slots[0].end],[540,555]);assert.deepEqual(pending[0].slots[0].segments,[{start:545,end:550,projectId:'p'}]);
 s.timelineDays[day]={dismissed:[{start:545,end:550,projectId:'p'}]};
 assert.deepEqual(pendingSuggestionDays(s),[]);
});

test('menu shows the outer quarter and counts only supported minutes',()=>{
 const s={...sample(),evidence:[{...activity(),seconds:530,attribution:{document:530}}]};
 const [result]=pendingSuggestionDays(s);
 assert.equal(result.minutes,5);
 assert.deepEqual([result.slots[0].start,result.slots[0].end],[540,555]);
 assert.deepEqual(result.slots[0].segments,[{start:540,end:545,projectId:'p'}]);
 s.timelineDays[day]={blocks:[{projectId:'p',start:550,end:555}]};
 assert.deepEqual(pendingSuggestionDays(s),[]);
});

test('menu uses the same unique application match, continuous seconds and duplicate selection cap',()=>{
 const s=sample(),q=activity(),time=q.bucketStart;
 const screen={...q,app:'Editor',projectId:'',attribution:{},visionClues:Array(3).fill({project:'p',count:2})};
 s.projectNames={p:'Workbench'};
 s.evidence=[{...screen,seconds:899},{...screen,id:'second',bucketStart:time+900,seconds:450},
  {...screen,id:'other',app:'Workbench',bucketStart:time+900,seconds:200,visionClues:[]},
  {id:'save',kind:'file',name:'one.txt',deviceId:'demo',projectId:'p',date:day,
   touches:[{at:time+960,stamp:'one'},{at:time+1200,stamp:'two'}]}];
 assert.equal(pendingSuggestionDays(s)[0].minutes,25);
 assert.equal(pendingSuggestionDays({...s,projectNames:{}})[0].minutes,20);
 const blocks=[{projectId:'p',start:540,end:555}];
 s.timelineDays[day]={blocks,applied:blocks};
 assert.equal(pendingSuggestionDays(s)[0].minutes,10);
 s.timelineDays[day].dismissed=[{projectId:'p',start:555,end:560}];
 assert.equal(pendingSuggestionDays(s)[0].minutes,5);
});
