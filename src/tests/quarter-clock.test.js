import {suggestTimeSlots} from '../web/time-suggestions.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {quarterDecision,pendingSuggestionDays,evidenceGuides} from '../web/suggestion-history.js';

const date='2026-12-28', midnight=new Date(2026,11,28).getTime()/1000;
const rules={autoStrong:true,autoMedium:true};
const context={date,projectIds:['a','b','c'],gapMinutes:15,rules,revision:'r1',configRevision:'v1'};
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const counts=s=>Object.fromEntries(context.projectIds.map(id=>[id,s.split(id).length-1]));
function fixture(start){
 const bucketStart=midnight+60*start;
 const entry=(kind,id,deviceId='mac')=>({kind,date,id:start+'/'+deviceId+'/'+id,bucketStart,deviceId});
 function app(name,pattern,observations={},device='mac',projectId=''){
  const minuteSeconds=Array.from({length:15},(_,i)=>pattern[i]==='x'?60:Number(pattern[i])||0);
  const seconds=sum(minuteSeconds);
  const visionClues=Array.from({length:3},(_,cell)=>{
   const minutes=Object.entries(observations).flatMap(([i,v])=>Math.floor(+i/5)===cell?
    [...v].map(project=>({project,at:+i%5,count:1,confidence:92})):[]);
   return {count:minutes.length,minutes};
  });
  return {...entry('activity',name+projectId,device),app:name,minuteSeconds,seconds,visionClues,
   ...(projectId?{projectId,attribution:{journal:seconds}}:{})};
 }
 function journal(s,device){
  return [...new Set(s.replaceAll('-',''))].map(id=>app('项目手记',Array.from(s,c=>c===id?60:0),{},device,id));
 }
 const file=(id,offsets,bulk=false,device)=>({...entry('file',id,device),projectId:id,name:id+'.md',
  touches:offsets.map(i=>({at:bucketStart+i*60,stamp:String(start+i),bulk}))});
 const idle=mask=>({...entry('idle','idle'),idleMask:mask});
 return {journal,app,file,idle};
}
function line(start,items){
 const cells=Array(15).fill('-');
 for(const b of items){
  assert.ok(b.start>=start&&b.start<b.end&&b.end<=start+15);
  assert.ok(['strong','medium'].includes(b.confidence));
  for(let t=b.start;t<b.end;t++){
   assert.equal(cells[t-start],'-','double credit at '+t);
   cells[t-start]=b.projectId;
  }
 }
 return cells.join('');
}
function tick(start,evidence,options={}){
 return quarterDecision({...context,evidence,start,end:start+15,nowEnd:Math.min(1440,start+41),...options}).additions;
}

test('96 consecutive quarters, append only observed activity and check the complete minute ledger',t=>{
 const evidence=[],day={blocks:[],dismissed:[]},cost=[];
 let expected='',actual='',missed=0,extra=0,wrong=0;
 for(let start=0;start<1440;start+=15){
  const {app,journal,file,idle}=fixture(start);
  let want='';
  // Each character in the independent expectation is one real minute.
  switch(start/15){
   case 0: evidence.push(...journal('aabbb'));want='aabbb';break;
   case 1: evidence.push(...journal('----bb'));want='----bb';break;
   case 2: evidence.push(...journal('aa--bbbbccaaaaa'));want='aa--bbbbccaaaaa';break;
   case 3: evidence.push(app('Code','xxxxx',{0:'a',4:'a'}));want='aaaaa';break;
   case 4: evidence.push(app('Code','xxxxx',{4:'b'}),file('b',[4]));want='bbbbb';break;
   case 5: evidence.push(file('a',[0,4,9]),idle(32767));break;
   case 6: evidence.push(app('Word','xxxxx'),file('c',[1,4]));break;
   case 7: evidence.push(app('Code','x--x',{0:'a',3:'a'}),app('截图','-xx'));want='aaaa';break;
   case 8: evidence.push(app('Code','x--x',{0:'a',3:'a'}),app('Music','-xx'));want='a--a';break;
   case 9: evidence.push(app('Code','xxx',{0:'aab',1:'ab',2:'b'}));want='a-b';break;
   case 10: evidence.push(...journal('aabb'),...journal('abcc','win'));want='a---';break;
   case 11: evidence.push(...journal('aaaaaa'));
    day.blocks.push({start:start+1,end:start+3,projectId:'b'});
    day.dismissed.push({start:start+4,end:start+5,projectId:'a'});want='a--a-a';break;
   case 12: evidence.push({...journal('aaaaa')[0],minuteSeconds:undefined});break;
   case 13: evidence.push(app('ChatGPT','xxx',{0:'b',2:'b'}),idle(2));
    // A boundary blocks interpolation even when part of a minute was active.
    evidence.at(-2).boundaryMask=2;want='b-b';break;
   case 14: evidence.push(app('Code',[32,28,32,28],{0:'c',3:'c'}));want='-c-c';break;
   case 15: evidence.push(app('Code','xxx',{0:'z',2:'z'}));break;
   case 16: evidence.push(...journal('aaa'),...journal('aaa'));want='aaa';break;
   case 17: evidence.push(...fixture(start-15).journal('------cc'));break; // delayed upload
   case 18: evidence.push(app('Code','--------------x',{14:'b'}));want='--------------b';break;
   case 19: evidence.push(app('Code','x',{0:'b'}));want='b';break;
   case 20: evidence.push(app('Code','xxxx'),file('a',[0,3],true));break;
   case 21: evidence.push(app('Code','xxxxx',{4:'a'}),file('a',[4],false,'win'));want='----a';break;
   case 22: evidence.push(app('Code','xx--xx',{0:'c',5:'c'}),idle(12));want='c----c';break;
   case 23: evidence.push(app('Code','xxx',{0:'b',2:'b'}));want='bbb';break;
   case 95: evidence.push(...journal('-------------cc'));want='-------------cc';break;
   default:
    if(start>=480&&start<1200){
     evidence.push(...journal('aabbcc'),app('Editor','------xxxxx',{6:'b',10:'b'}),
      app('Browser','-----------xxxx',{11:'c',14:'c'}),file('c',[14]));
     want='aabbccbbbbbcccc';
    }
  }
  const before=performance.now(),items=tick(start,evidence,{day});
  cost.push(performance.now()-before);
  const got=line(start,items);
  want=want.padEnd(15,'-');
  for(let i=0;i<15;i++)if(got[i]!==want[i]){
   if(got[i]==='-')missed++;else if(want[i]==='-')extra++;else wrong++;
  }
  assert.equal(got,want,'quarter '+start/15);
  day.blocks.push(...items);
  assert.deepEqual(tick(start,evidence,{day}),[],'replay '+start/15);
  actual+=got;expected+=want;
 }
 assert.equal(cost.length,96);
 assert.deepEqual(counts(actual),counts(expected));
 cost.sort((a,b)=>a-b);
 t.diagnostic(JSON.stringify({ticks:cost.length,evidence:evidence.length,minutes:counts(actual),missed,extra,wrong,
  totalMs:+sum(cost).toFixed(2),p50Ms:+cost[47].toFixed(2),p95Ms:+cost[91].toFixed(2),maxMs:+cost.at(-1).toFixed(2)}));
});

test('independent rule switches and evidence thresholds',()=>{
 const {app,journal,file}=fixture(0);
 const run=(e,options,want)=>assert.equal(line(0,tick(0,e,{rules:{...rules,...options}})),want.padEnd(15,'-'));
 const a=app('Editor','xxxxx',{0:'a',4:'a'});
 run([a],{autoStrong:false},'-aaa');
 run([a],{autoMedium:false},'a---a');
 run([a],{autoMedium:false,autoStrong:false},'');
 run([a],{batchStrong:false,batchMedium:false},'aaaaa');
 run([a],{vision:false},'');
 run([a],{interpolate:false},'a---a');
 run(journal('aabb'),{journal:false},'');
 run([app('Code','x',{0:'aab'})],{majority:false},'');
 run([app('Code','x-x',{0:'a',2:'a'}),app('截图','-x')],{crossApp:false},'a-a');
 run([app('Code','xxxxx',{4:'b'}),file('b',[4])],{fileBack:false},'----b');
 run([app('Code','xxxxx',{4:'b'}),file('b',[4])],{files:false},'----b');
 run([app('Code',[30,30],{0:'a',1:'a'})],{carry:false},'');
 run([app('Code','xxxxx'),file('a',[0,4])],{batchLow:true},'');
});
test('menu ignores unresolved candidates, counts only available minutes',()=>{
 const {app,journal}=fixture(0);
 const menu=evidence=>pendingSuggestionDays({...context,evidence,start:date,end:'2026-12-29'});
 const conflict=app('Editor','x',{0:'ab'});
 assert.deepEqual(menu([conflict]),[]);
 assert.deepEqual(menu([conflict,...journal('--aa-b')]).map(x=>[x.date,x.minutes]),[[date,3]]);
});

test('streaming settlement agrees with a single end-of-day pass, including delayed corroboration',t=>{
 // Two minutes at the end of a quarter can precede a save in the next.
 // At 00:21 there is no independent match yet. At 00:29 there is one.
 const stream=[],all=[],day={blocks:[]},ledger=[],cost=[];
 for(let start=0;start<1440;start+=15){
  const {app,file,idle,journal}=fixture(start);
  switch(start/15%8){
   case 0:all.push(app('Editor','-------------xx'),file('b',[13]));break;
   case 1:all.push(app('Editor','xxxxxxxxxxxxxxx',{13:'b'}),file('b',[13]));break;
   case 2:all.push(app('Code','-----------xxxx',{11:'a'}));break;
   case 3:all.push(app('Code','xx',{0:'a'}),...journal('---bbbcc'));break;
   case 4:all.push(app('Writer','-----------xxxx',{11:'c'}),file('c',[11]));break;
   case 5:all.push(app('Writer','xxxx',{0:'b',3:'b'}),file('c',[1]),idle(16));break;
   case 6:all.push(app('Code','------------x',{12:'a'}),app('Snipaste','-------------xx'));break;
   case 7:all.push(app('Code','xx',{1:'a'}),file('b',[4]),...journal('----caaaaabbbb'));break;
  }
 }
 // Build a point-in-time snapshot. No later seconds, file stamps or matches
 // are visible to the streaming run. Use complete, independent inputs below.
 function snapshot(now){
  const out=[];
  for(const e of all){
   const n=now-(e.bucketStart-midnight)/60;
   if(n<=0)continue;
   if(n>=15){out.push(e);continue}
   if(e.kind==='file'){
    const touches=e.touches.filter(x=>x.at<midnight+now*60);
    if(touches.length)out.push({...e,touches});
   }else if(e.kind==='idle')out.push({...e,idleMask:e.idleMask&((1<<n)-1)});
   else{
    const minuteSeconds=e.minuteSeconds.map((v,i)=>i<n?v:0),seconds=sum(minuteSeconds);
    const visionClues=e.visionClues.map((c,i)=>{
     const minutes=c.minutes.filter(m=>5*i+m.at<n);
     return {minutes,count:minutes.length};
    });
    if(seconds)out.push({...e,seconds,minuteSeconds,visionClues,...(e.projectId?{attribution:{journal:seconds}}:{})});
   }
  }
  return out;
 }
 assert.equal(line(0,tick(0,snapshot(21))),'-'.repeat(15),'early evidence is too weak');
 for(let start=0;start<1440;start+=15){
  const now=Math.min(1440,start+41);
  const observed=snapshot(now);
  const before=performance.now();
  const items=tick(start,observed,{day,nowEnd:now});
  cost.push(performance.now()-before);
  stream.push(line(start,items));
  ledger.push(...items);
  day.blocks.push(...items);
 }
 assert.equal(stream[0],'-------------bb');
 assert.equal(stream[2],'-----------aaaa');
 const full=suggestTimeSlots({...context,...evidenceGuides(all,date),nowEnd:1440});
 const offline=full.filter(s=>s.minute&&!s.review&&!s.estimated&&['medium','strong'].includes(s.confidence));
 const minutes=entries=>entries.flatMap(b=>Array.from({length:b.end-b.start},(_,i)=>[b.start+i,b.projectId,b.confidence]));
 assert.deepEqual(minutes(ledger),minutes(offline));
 cost.sort((a,b)=>a-b);
 t.diagnostic(JSON.stringify({ticks:96,compared:minutes(ledger).length,distribution:counts(stream.join('')),differences:0,
  p50Ms:+cost[47].toFixed(2),p95Ms:+cost[91].toFixed(2)}));
});

test('a late conflicting device can change the full-day answer but cannot replace a confirmed selection',()=>{
 const {journal}=fixture(0),local=journal('aaaa'),remote=journal('bbbb','win');
 const confirmed=tick(0,local);
 assert.equal(line(0,confirmed),'aaaa-----------');
 assert.deepEqual(tick(0,[...local,...remote]),[]);
 const day={blocks:structuredClone(confirmed)};
 assert.deepEqual(tick(0,[...local,...remote],{day}),[]);
 assert.deepEqual(day.blocks,confirmed);
});
