import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestTimeSlots,availableSuggestions,adoptSuggestion} from '../web/time-suggestions.js';
import {bulkEligible} from '../web/minute-suggestions.js';
import {detailQuarters,fiveMinuteBands} from '../web/suggestion-rows.js';
import {reviewRows} from '../web/minute-review.js';
const projectIds=['a','b','c'];
function usage(seconds,extra={}){
 const minuteSeconds=Array.from({length:15},(_,i)=>seconds[i]||0);
 return {start:540,end:555,deviceId:'one',app:'Editor',minuteSeconds,seconds:minuteSeconds.reduce((s,n)=>s+n,0),...extra};
}
const journal=(id,pattern)=>{const a=usage([...pattern].map(x=>x===id?60:0));return {...a,app:'项目手记',projectId:id,basis:{journal:a.seconds}}};
const infer=(activities,options={})=>suggestTimeSlots({activities,projectIds,...options});
const shape=xs=>xs.map(b=>[b.start,b.end,b.projectId]);
const file=(at,id='a')=>({at,projectId:id,deviceId:'one',name:'file',stamp:String(at)});
test('minute time survives grouping, display, adoption and partial dismissal',()=>{
 const xs=infer(projectIds.map(id=>journal(id,'aa--bbbbccaaaaa')));
 assert.deepEqual(shape(xs),[[540,542,'a'],[544,548,'b'],[548,550,'c'],[550,555,'a']]);
 const [g]=availableSuggestions(xs,[],{group:true});
 assert.deepEqual([g.start,g.end,g.projectId,g.otherProjectIds.length,g.observedMinutes],[540,555,'a',2,13]);
 const bands=fiveMinuteBands(detailQuarters(xs)[0]);
 assert.deepEqual(bands.map(x=>[x.projectId,x.others]),[['a',1],['b',1],['a',0]]);
 assert.deepEqual(shape(bands[0].slices),[[540,542,'a'],[544,545,'b']]);
 const {blocks}=adoptSuggestion([],g);
 assert.deepEqual(shape(blocks),shape(xs));
 assert.deepEqual(availableSuggestions(xs,blocks),[]);
 const part=availableSuggestions(xs,[{start:545,end:546,projectId:'b'}],{dismissed:[{projectId:'b',start:546,end:547}]});
 assert.deepEqual(shape(part.filter(b=>b.projectId==='b')),[[544,545,'b'],[547,548,'b']]);
 assert.equal(reviewRows(xs).length,4);
 assert.deepEqual(infer([journal('a','aaaa')],{rules:{journal:false}}),[]);
});
test('unmatched file activity is weak, never overrides a known gap or a direct claim',()=>{
 const a=usage([60,60,0,60,60]),files=[file(544)];
 const xs=infer([a],{files});
 assert.deepEqual(shape(xs),[[543,545,'a']]);
 assert.equal(xs[0].confidence,'low');
 assert.equal(bulkEligible(xs[0]),false);
 assert.equal(bulkEligible(xs[0],{batchLow:true}),true);
 assert.deepEqual(infer([],{files,allowFileOnly:true,idle:[{start:540,mask:16,deviceId:'one'}]}),[]);
 assert.deepEqual(infer([],{files,allowFileOnly:true,rules:{fileOnly:false}}),[]);
 assert.deepEqual(infer([],{files,allowFileOnly:true,rules:{fileOnly:true}}),[]);
 assert.deepEqual(infer([a],{files:[{...files[0],bulk:true}]}),[]);
 assert.deepEqual(shape(infer([journal('b','bbbbb')],{files})),[[540,545,'b']]);
});
test('same project vision supports file attribution, app changes stop interpolation',()=>{
 const clue={count:2,minutes:[{at:0,project:'a',count:1},{at:3,project:'a',count:1}]};
 const a=usage([60,60,60,60],{visionClues:[clue]});
 assert.deepEqual(shape(infer([a])),[[540,541,'a'],[541,543,'a'],[543,544,'a']]);
 assert.deepEqual(shape(infer([{...a,boundaryMask:2}])),[[540,541,'a'],[543,544,'a']]);
 const match=infer([{...a,boundaryMask:2}],{files:[file(543)]});
 assert.equal(match.at(-1).confidence,'strong');
 assert.equal(match.find(x=>x.start===541).confidence,'medium');
 assert.deepEqual(infer([a],{rules:{vision:false}}),[]);
});
test('short seconds accumulate, overlapping devices do not double count, ties stay reviewable',()=>{
 const a={...usage([40,50]),projectId:'a',basis:{journal:90}};
 assert.deepEqual(shape(infer([a])),[[541,542,'a']]);
 assert.deepEqual(infer([a],{rules:{carry:false}}),[]);
 assert.deepEqual(shape(infer([a,{...a,deviceId:'two'}])),[[541,542,'a']]);
 const details=new Map();
 assert.deepEqual(infer([a,{...a,deviceId:'two',projectId:'b'}],{visionDetails:details}),[]);
 assert.equal(details.size,2);
 const x=usage([60],{visionClues:[{count:3,minutes:[{at:0,project:'b',count:1},{at:0,project:'a',count:2}]}]});
 assert.equal(infer([x])[0].confidence,'medium');
 assert.deepEqual(infer([x],{rules:{majority:false}}),[]);
});
test('independent confirmation cannot jump another project, missing time or known idle',()=>{
 const first=usage([60,0,0],{visionClues:[{count:1,minutes:[{at:0,project:'a',count:1}]}]});
 const last=usage([0,0,60],{app:'Other'});
 const files=[file(542)];
 for(const activities of [[first,last],[first,journal('b','-b'),last]]){
  const xs=infer(activities,{files});
  assert.equal(xs[0].confidence,'medium');
  assert.equal(xs.at(-1).confidence,'low');
 }
 const idle=[{start:540,deviceId:'two',mask:4}];
 assert.deepEqual(infer([],{files,allowFileOnly:true,idle}),[]);
});
test('reserved partial minutes do not finance other minutes or upgrade their evidence',()=>{
 const vision=usage([35,0],{visionClues:[{count:1,minutes:[{at:0,project:'a',count:1}]}]});
 const direct={...usage([0,35]),projectId:'a',basis:{journal:35}};
 assert.equal(infer([vision,direct])[0].confidence,'medium');
 const reserved=[{start:540,end:541,projectId:'a'}];
 assert.deepEqual(infer([vision,direct],{blocks:reserved}),[]);
 assert.deepEqual(infer([vision,direct],{dismissed:reserved}),[]);
});
test('accepting the first complete minute leaves the same unspent seconds',()=>{
 const usageRow={...usage([40,50,30]),projectId:'a',basis:{journal:120}};
 const blocks=[{start:541,end:542,projectId:'a'}];
 const after=availableSuggestions(infer([usageRow],{blocks}),blocks);
 assert.deepEqual(shape(after),[[542,543,'a']]);
});

test('helper switches use measured seconds, never other apps or automatic strong credit',()=>{
 const clues=['a-aa-','-a-aa','-aa-a'].map(pattern=>{
  const minutes=Array.from(pattern,(project,at)=>({project,at,count:1})).filter(m=>m.project==='a');
  return {minutes,count:minutes.length};
 });
 const apps=[
  usage([11,0,21,23,41,0,40,0,29,54,31,19,27,4,16],{visionClues:clues,boundaryMask:32767}),
  usage([47,60,26,21,19,59,18,60,31,6,29,35,33,48,44],{app:'项目手记'}),
  usage([0,0,13,16],{app:'Chat'}),
  usage([2,0,0,0,0,1,2,0,0,0,0,6,0,8],{app:'Snipaste'})
 ];
 const minutes=xs=>xs.reduce((n,x)=>n+x.end-x.start,0);
 assert.equal(minutes(infer(apps,{rules:{crossApp:false}})),4);
 const xs=infer(apps);
 assert.equal(minutes(xs),14);
 assert(xs.every(x=>x.confidence==='medium'&&x.reasons.some(r=>r.includes('跨应用'))));
 assert.equal(minutes(infer(apps,{rules:{vision:false}})),0);
 assert.equal(minutes(infer(apps,{nowEnd:542})),0);
 assert.deepEqual(shape(infer(apps.slice().reverse())),shape(xs));
});

test('helper links require two independent observations and no conflicting activity',()=>{
 const visual=usage([60,0,60],{visionClues:[{count:2,minutes:[0,2].map(at=>({at,project:'a',count:1}))}]});
 const helper=usage([0,60],{app:'Snipaste'});
 const links=(apps,options)=>infer(apps,options).filter(b=>b.reasons.some(r=>r.includes('跨应用')));
 assert.equal(links([visual,helper]).length,1);
 assert.equal(links([visual,helper],{files:[file(541)]})[0].confidence,'medium');
 for(const options of [{idle:[{start:540,mask:2,deviceId:'one'}]},{blocks:[{start:541,end:542,projectId:'b'}]},{files:[file(541,'b')]}]){
  assert.deepEqual(links([visual,helper],options),[]);
 }
 assert.deepEqual(links([visual,{...helper,deviceId:'two'}]),[]);
 assert.deepEqual(links([visual,{...helper,app:'Other'}]),[]);
 assert.deepEqual(links([visual,helper,{...journal('b','-b'),deviceId:'two'}]),[]);
});
test('ignored fragments share a quarter frame but never enter the adjacent batch',()=>{
 const xs=infer([journal('a','-aa-aa---aa')]);
 const dismissed=[{start:541,end:543,projectId:'a'},{start:549,end:551,projectId:'a'}];
 const shown=availableSuggestions(xs,[],{group:true,includeDismissed:true,dismissed});
 const ghost=shown.find(b=>b.dismissed),live=shown.find(b=>!b.dismissed);
 assert.deepEqual([ghost.start,ghost.end],[540,555]);
 assert.deepEqual(shape(adoptSuggestion([],ghost).blocks),[[541,543,'a'],[549,551,'a']]);
 assert.deepEqual(shape(adoptSuggestion([],live).blocks),[[544,546,'a']]);
});

test('mixed minute keeps its own candidates and never absorbs adjacent minutes',()=>{
 const visionDetails=new Map();
 const samples=[{at:0,project:'a',count:1},{at:1,project:'a',count:3},{at:1,project:'b',count:1}];
 const data=[usage([60,60],{visionClues:[{count:5,conflict:true,minutes:samples}]})];
 const slots=infer(data,{visionDetails});
 assert.deepEqual(shape(slots),[[540,541,'a'],[541,542,'a']]);
 assert.equal(visionDetails.get(541).winner,'a');
 assert.equal(visionDetails.get(541).observations.length,2);
 assert.equal(slots[1].confidence,'medium');
 assert.equal(bulkEligible({...slots[1],review:true}),false);
 assert.equal(bulkEligible({...slots[1],dismissed:true}),false);
 assert.equal(reviewRows(slots).length,2);
});

const bridgeSample=(pattern,app='Browser',start=540)=>usage([...pattern].map(x=>x===' '?0:60),{
 start,end:start+15,app,boundaryMask:32767,unmatchedMask:1,
 visionClues:[0,5,10].map(offset=>{
  const minutes=Array.from(pattern.slice(offset,offset+5),(project,at)=>({project,at,count:1})).filter(m=>projectIds.includes(m.project));
  return {minutes,count:minutes.length};
 })
});
test('context has a bounded lifetime, no propagation, and stops at idle or a personal project',()=>{
 const context={minutes:2,bridge:10,excluded:{b:true}},rules={context:true},opt={rules,context};
 assert.deepEqual(shape(infer([bridgeSample('a------')],opt)),[[540,543,'a']]);
 assert.deepEqual(shape(infer([bridgeSample('a---b---a')],opt)),[[540,543,'a'],[544,545,'b'],[548,549,'a']]);
 assert.deepEqual(shape(infer([bridgeSample('a- --a')],opt)),[[540,542,'a'],[545,546,'a']]);
 assert.deepEqual(shape(infer([bridgeSample('a----a')],{...opt,idle:[{start:540,deviceId:'one',mask:2}]})),[[540,541,'a'],[545,546,'a']]);
 assert.deepEqual(shape(infer([bridgeSample('a----a')],{...opt,dismissed:[{start:541,end:542,projectId:'a'}]})),[[540,541,'a'],[545,546,'a']]);
 assert.equal(infer([bridgeSample('a----a')],opt).find(b=>b.start===541).confidence,'strong');
 assert.deepEqual(infer([bridgeSample('a----')],{...opt,rules:{context:true,vision:false}}),[]);
});
test('file anchors need corroboration and context is scoped to the observed device and sampled apps',()=>{
 const rules={context:true},files=[file(540)],opt={rules,files};
 assert(!infer([bridgeSample('-----')],opt).some(b=>b.end>541));
 const slots=infer([bridgeSample('-----a')],opt);
 assert.equal(slots.find(b=>b.start===541)?.confidence,'medium');
 const a=bridgeSample('a'),b=bridgeSample(' ---','Viewer');
 assert.equal(infer([a,b],{rules})[0].end,544);
 for(const input of [{...b,deviceId:'two'},{...b,unmatchedMask:0}])assert.equal(infer([a,input],{rules})[0].end,541);
 assert.equal(infer([a,b],{rules:{context:true,crossApp:false}})[0].end,541);
});

test('a personal match on the last minute of an app run also stops interpolation',()=>{
 const a={...bridgeSample('a--a'),boundaryMask:0};
 const personal=bridgeSample('   b','Video');
 personal.seconds=personal.minuteSeconds[3]=20;
 a.minuteSeconds[3]=40;a.seconds-=20;
 const context={excluded:{b:true}};
 assert.deepEqual(shape(infer([a,personal],{context})),[[540,541,'a']]);
 const rows=infer([a,personal],{rules:{context:true},context});
 assert.deepEqual(shape(rows),[[540,543,'a']]);
 assert.equal(rows[0].confidence,'medium');
});
test('context can cross a quarter, but cannot invent seconds or extend through leisure',()=>{
 const opt={rules:{context:true},context:{excluded:{b:true},bridge:15,minutes:5}};
 const left=bridgeSample('             a-'),right=bridgeSample('--a-b--','Browser',555);
 const rows=infer([left,right],opt);
 assert.deepEqual(shape(rows),[[553,554,'a'],[554,555,'a'],[555,557,'a'],[557,559,'a'],[559,560,'b']]);
 const end=infer([left,right],{...opt,nowEnd:555});
 assert.equal(end.at(-1).confidence,'medium');
 assert.equal(rows[1].confidence,'strong');
 const short=bridgeSample('a---');short.seconds=150;short.minuteSeconds.splice(1,3,30,30,30);
 assert.equal(infer([short],opt).reduce((sum,b)=>sum+b.end-b.start,0),2);
});
