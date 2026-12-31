import {minuteSuggestions,measuredActivity} from './minute-suggestions.js';
import {unionSpans} from './auto-timeline.js';
export function dedupeFileChanges(files){const fileChanges=new Map();for(const f of files){const identity=(f.relativePath||f.path||f.name||'').replaceAll('\\','/').normalize('NFC'),key=f.projectId+'/'+identity+'/'+(f.stamp||Math.floor(f.at*60));let prev=fileChanges.get(key);if(prev){prev.at=Math.min(prev.at,f.at);prev.devices=[...new Set([...prev.devices,...(f.devices||[f.device||'本机'])])];prev.bulk=prev.bulk&&f.bulk}else fileChanges.set(key,{...f,devices:[...(f.devices||[f.device||'本机'])]})}
return [...fileChanges.values()] }
// At most 96 local quarter-hour buckets. Raw observations are never copied to storage.
// Notes corroborate ordinary files, but cannot create a competing project claim.
function preferOrdinaryFiles(files){
 const projects=new Set(files.filter(file=>!file.note).map(file=>file.projectId));
 return projects.size?files.filter(file=>!file.note||projects.has(file.projectId)):files;
}

// Exact five-minute counters take precedence. Split a quarter evenly
// across populated cells only when reading legacy activity.
function collectVisionParts(slot,activity,device,seconds,counters){
 const parts=activity.visionClues?.slice(0,3)||[],used=parts.filter(p=>p?.count>0).length;
 if(!used||seconds<=0)return;
 slot.parts??=Array.from({length:3},()=>({}));
 parts.forEach((p,index)=>{
  if(!p?.count||counters?.[index]===0)return;
  const cell=slot.parts[index];
  (cell.samples??=[]).push({device,p,seconds:counters?.[index]??seconds/used,app:activity.app||'应用'});
 });
}

// A sample is a vote, not a minute. Older mixed clues only retain their
// count. At least two projects occurred, so no rival can own all those votes.
function resolveVotes(part,known,label){
 const votes=new Map(),sources=[],devices=new Set(),observations=[],uncertain=[];
 let possible=0,mixed=false;
 for(const {device,p,app} of part.samples){
  devices.add(device);
  const counts=new Map();
  if(!p.conflict&&p.project)counts.set(p.project,p.count);
  else for(const m of p.minutes||[]){
   if(m.project&&m.count>0)counts.set(m.project,(counts.get(m.project)||0)+m.count);
  }
  const unknown=Math.max(0,p.count-[...counts.values()].reduce((a,b)=>a+b,0));
  possible+=p.conflict&&!counts.size?Math.max(1,unknown-1):unknown;
  mixed||=!!p.conflict||unknown>0;
  const notes=[];
  for(const [id,n] of counts){
   votes.set(id,(votes.get(id)||0)+n);
   if(known.has(id))observations.push({app,id,count:n});
   notes.push((known.has(id)?label(id):'已移除项目')+' '+n+' 次');
  }
  if(unknown)notes.push(unknown+' 次'+(p.conflict&&!counts.size?'分属多个项目，单项最多 '+Math.max(1,unknown-1)+' 次':'归属未知'));
  if(unknown||[...counts.keys()].some(id=>!known.has(id)))uncertain.push(app+' · '+notes.join('、'));
  sources.push(app+' · '+notes.join('、'));
 }
 const ranked=[...votes.keys()].sort((a,b)=>votes.get(b)-votes.get(a));
 const ids=ranked.filter(id=>known.has(id)),top=ranked[0];
 mixed||=ranked.length>1;
 const across=mixed&&devices.size>1;
 const winner=!across&&known.has(top)&&votes.get(top)>(votes.get(ranked[1])||0)+possible?top:'';
 const reason=across?'设备间归属不同':top&&!known.has(top)?'最多次的项目已移除':winner?'识别次数最多，建议记给'+label(winner):possible?'明细不足，无法确定最多项目':'最高次数相同';
 return {ids,winner,mixed,observations,uncertain,complete:!possible&&ids.length===ranked.length,reasons:[...sources,reason]};
}

// A project selected in our own foreground window has a duration, not a
// screenshot count. Never compare seconds to votes or promote a tie.
function cellEvidence(part,known,label){
 const vision=part.samples&&resolveVotes(part,known,label);
 if(!part.journal)return vision;
 const totals=new Map(),sources=[];
 for(const {id,seconds} of part.journal){
  totals.set(id,Math.max(totals.get(id)||0,seconds));
  sources.push('项目手记 · '+label(id)+' 前台 '+seconds+' 秒');
 }
 const ranked=[...totals.keys()].sort((a,b)=>totals.get(b)-totals.get(a));
 const [top,second]=ranked,ids=[...new Set([...(vision?.ids||[]),...ranked])];
 const cross=new Set([...part.journal,...(part.samples||[])].map(s=>s.device)).size>1&&ids.length>1;
 const conflict=cross||vision&&!vision.winner||totals.get(top)===totals.get(second)||
  vision&&vision.winner!==top&&totals.get(top)>=120;
 const winner=conflict?'':vision?.winner||top;
 const reason=conflict?'项目归属不同或时长相同，请核对':vision?.winner?vision.reasons.at(-1):'按手记内前台时间最长的项目建议';
 return {winner,ids,journal:true,mixed:!!(conflict||ids.length>1||vision?.mixed),
  reasons:[...(vision?.reasons.slice(0,-1)||[]),...sources,reason]};
}

function addSupport(support,{p,seconds,device}){
 const claim=support.get(device)||{seconds:0,count:0,first:Infinity,last:0};
 claim.seconds=Math.min(300,claim.seconds+seconds);
 claim.count+=p.count;
 if(p.first&&p.last){
  claim.first=Math.min(claim.first,p.first);
  claim.last=Math.max(claim.last,p.last);
 }else claim.legacy=true;
 support.set(device,claim);
}

function visionSegments(slots,coarse,bridge,known,label,details,rules){
 const cells=new Map(),out=[];
 for(const [i,s] of slots.entries()){
  const fallback=coarse[i];
  if(!s.parts){if(fallback)out.push(fallback);continue}
  s.parts.forEach((part,index)=>{
   const start=s.start+index*5,end=start+5;
   const files=preferOrdinaryFiles(s.files.filter(f=>f.at>=start&&f.at<end));
   const vote=cellEvidence(part,known,label);
   if(vote?.mixed&&rules.majority===false){vote.winner='';vote.reasons=[...vote.reasons.slice(0,-1),'已关闭多数优先，请核对']}
   const ids=new Set(vote?.winner?[vote.winner]:vote?.ids);
   for(const [id,p] of s.projects)if(p.seconds>=120)ids.add(id);
   const base={start,end,devices:[...new Set([...s.devices,...files.flatMap(f=>f.devices)])],observedMinutes:0};
   const cell={base,files,slot:s};
   cells.set(start,cell);
   const conflict=ids.size>1||s.crossConflict;
   if(vote&&details&&(vote.ids.length||vote.mixed)){
    const reasons=conflict&&vote.winner?[...vote.reasons.slice(0,-1),'其他前台归属不同，请核对']:vote.reasons;
    details.set(start,{...vote,mixed:vote.mixed||conflict,winner:conflict?'':vote.winner,reasons,active:s.active});
   }
   if(conflict||vote?.mixed&&!vote.winner){
    cell.result={...base,projectId:'',projectIds:[...ids],confidence:'conflict',reasons:vote?.mixed&&!vote.winner?vote.reasons:['同一时段的项目线索不一致，请手动核对']};
   }else if(!vote?.winner){
    if(fallback&&fallback.start<=start&&fallback.end>=end)
     cell.result={...fallback,...base};
   }else{
    cell.projectId=vote.winner;
    cell.support=new Map();
    // Attribute each mixed cell once, using only its participating apps.
    for(const sample of part.samples||[])addSupport(cell.support,sample);
    for(const {id,device,seconds} of part.journal||[]){
     if(id!==vote.winner)continue;
     const p=cell.support.get(device)||{seconds:0,count:0,first:Infinity,last:0};
     p.seconds=Math.min(300,p.seconds+seconds);
     p.journal=seconds;
     cell.support.set(device,p);
    }
    if(vote.mixed)cell.result={...base,clearMajority:vote.complete&&vote.ids.length>1,mixedVision:true,projectId:vote.winner,support:cell.support,confidence:'medium',reasons:vote.reasons};
   }
  });
 }
 for(const [start,c] of cells){
  if(!c.support||c.result)continue;
  const projectId=c.projectId;
  const file=c.files.some(f=>f.projectId===projectId);
  const otherFile=c.files.some(f=>f.projectId!==projectId);
  for(const [device,p] of c.support){
   if(p.seconds<120)continue;
   const repeated=p.count>=2&&(p.legacy||p.last-p.first>=45);
   const neighbor=[-5,5].some(delta=>{
    const next=cells.get(start+delta);
    if(next?.projectId!==projectId)return false;
    const q=next.support.get(device);
    if(!q||q.seconds<120)return false;
    return p.legacy||q.legacy||(delta>0?300+q.last-p.first:300+p.last-q.first)>=45;
   });
   if(!repeated&&!neighbor&&!file&&!(p.journal>=120))continue;
   const reasons=p.count?[repeated?'多次识别到同一项目':'窗口识别到该项目']:[];
   if(p.journal)reasons.push('项目手记前台打开该项目 '+p.journal+' 秒');
   if(neighbor)reasons.push('相邻时段项目一致');
   if(file)reasons.push('同一时段有该项目的文件修改');
   if(otherFile)reasons.push('该时段还有其他项目的修改，请核对');
   const strong=(p.journal>=120||repeated&&(file||neighbor))&&!otherFile;
   c.result={...c.base,projectId,support:c.support,confidence:strong?'strong':otherFile?'low':'medium',reasons};
   if(strong)break;
  }
 }
 // Bridge one isolated switch only. Never bridge an empty, conflicted or
 // independently supported interval, or use a bridge as another anchor.
 for(const [start,c] of cells){
  if(!c.result&&bridge&&c.support&&![...c.support.values()].some(p=>p.journal)){
   const left=cells.get(start-5),right=cells.get(start+5),id=left?.result?.projectId;
   if(id&&id===right?.result?.projectId&&left.support&&right.support&&
      [...c.support.values()].reduce((n,p)=>n+p.count,0)===1&&
      !c.files.some(f=>f.projectId!==id)&&
      [...c.support.keys()].some(d=>c.slot.deviceStats.get(d)?.active>=600&&left.support.get(d)?.seconds>=120&&right.support.get(d)?.seconds>=120)){
    out.push({...c.base,bridge:true,inferred:true,projectId:id,confidence:'low',reasons:['前后项目一致，中间仅有一次短暂切换，请核对']});
   }
  }
  if(c.result)out.push(c.result);
 }
 // A minority project may have convincing evidence but fall below a full
 // allocation. Expose its position for review, never to batch adoption.
 if(details)for(const slot of slots){
  if(!slot.parts)continue;
  const group=[0,5,10].map(dt=>cells.get(slot.start+dt)).filter(c=>c?.projectId&&c.support);
  if(new Set(group.map(c=>c.projectId)).size<2)continue;
  for(const c of group){
   const detail=details.get(c.base.start);
   if(detail&&[...c.support.values()].some(p=>p.seconds>=120||p.count>=2))detail.multiProject=true;
  }
 }
 return out.sort((a,b)=>a.start-b.start);
}

// Application names are only corroboration. Never use a display alias, a
// partial match or an ambiguous project name to infer a project on its own.
function uniqueAppProjects(known,names){
 const index=new Map();
 for(const id of known){
  const name=Object.hasOwn(names,id)&&names[id]?.trim().normalize('NFC').toLowerCase();
  if(name)index.set(name,index.has(name)?null:id);
 }
 return index;
}

// Only a fully supported quarter can share its fractional remainder. An
// empty cell, a short inferred switch or another device ends the run.
function continuousQuarter(slot,items,previous,gapMinutes){
 if(gapMinutes<5||slot.deviceStats?.size!==1||items.length!==3||slot.intervals.length)return null;
 const [[device,d]]=slot.deviceStats;
 const id=items[0].projectId;
 if(d.active<600||items.some(c=>c.projectId!==id||c.inferred||!c.support?.has(device))||
    [...d.projects.keys()].some(pid=>pid!==id)||slot.files.some(f=>f.projectId!==id))return null;
 const direct=items.reduce((n,c)=>n+c.support.get(device).seconds,0);
 if(direct<300)return null;
 const linked=previous?.end===slot.start&&previous.id===id&&previous.device===device;
 // A recurring save can corroborate a matching, otherwise unclassified
 // application. It cannot donate seconds from unrelated apps.
 const edits=slot.files.filter(f=>!f.note&&!f.bulk&&(f.deviceId||f.device||'local')===device);
 const nearby=linked?edits.concat(previous.edits):edits;
 const named=d.named.get(id)||0;
 const corroborated=named>0&&edits.some(f=>nearby.some(g=>Math.abs(g.at-f.at)>=3&&Math.abs(g.at-f.at)<=gapMinutes));
 const extra=corroborated?Math.min(300,named):0;
 const base=Math.min(d.active,direct+(d.projects.get(id)?.seconds||0));
 const budget=Math.min(d.active,base+extra);
 const seconds=budget+(linked?previous.remainder:0);
 const run=linked?previous.run:{start:slot.start,limit:0};
 const limit=Math.floor(seconds/300)*5;
 run.end=slot.end;
 run.limit+=limit;
 return {id,device,run,end:slot.end,limit,edits,remainder:seconds%300,
  directLimit:Math.floor(base/300)*5,localLimit:Math.floor(budget/300)*5,
  // Consume older seconds first. Only the new surplus can survive this quarter.
  named:budget>base,carriedNamed:linked&&previous.remainder>0&&previous.named};
}

function projectSeconds(slot,id,matches){
 let budget=0;
 for(const [device,d] of slot.deviceStats){
  const measured=d.projects.get(id)?.seconds||0;
  const vision=matches.reduce((n,c)=>n+(c.support?.get(device)?.seconds||0),0);
  const inferred=matches.some(c=>c.inferred)?d.unassigned:0;
  budget=Math.max(budget,Math.min(d.active,measured+vision+inferred));
 }
 return budget;
}

// Keep the strongest supported cells in place. Remainders travel forwards
// only; neither accepting nor dismissing a cell moves it to a different time.
function limitForeground(slots,candidates,gapMinutes,{blocks,dismissed,nowEnd}){
 const byQuarter=new Map(),out=[];
 for(const c of candidates){
  if(!c.projectId){out.push(c);continue}
  const slot=slots[Math.floor(c.start/15)];
  if(!byQuarter.has(slot))byQuarter.set(slot,[]);
  byQuarter.get(slot).push(c);
 }
 const rank={strong:3,medium:2,low:1};
 let continuity=null;
 for(const [slot,items] of byQuarter){
  const overlaps=b=>b.start<slot.end&&b.end>slot.start;
  const id=items[0].projectId;
  // Only estimate shorter legacy segments where the individual cells are
  // unambiguous and have independent repeated support.
  if(slot.coarse&&slot.deviceStats.size===1&&new Set(items.map(x=>x.projectId)).size>1&&
     items.every(x=>x.support&&!x.mixedVision&&!x.inferred)&&!slot.projects.size){
   const estimates=items.map(c=>{
    const p=[...c.support.values()][0];
    return {c,n:Math.min(5,Math.floor(p.seconds/60)),count:p.count};
   });
   if(estimates.every(x=>x.n>0&&x.count>=2)&&estimates.some(x=>x.n<5)){
    const activeLimit=Math.floor(slot.active/60);
    let remaining=activeLimit;
    for(const {c,n} of estimates){
     const used=Math.min(n,remaining);
     if(!used)break;
     const projectLimit=estimates.filter(x=>x.c.projectId===c.projectId).reduce((s,x)=>s+x.n,0);
     out.push({...c,end:c.start+used,activeLimit,projectLimit,observedMinutes:used,confidence:'medium',
      estimated:true,reasons:[...c.reasons,'旧版前台仅有刻钟总量，分钟位置和时长为估算']});
     remaining-=used;
    }
    continuity=null;
    continue;
   }
  }
  const blocked=slot.end>nowEnd||blocks.some(b=>b.projectId!==id&&overlaps(b));
  // A dismissal stops carry on both sides. Keep the independent evidence
  // in this quarter so declining one suggestion does not hide its neighbors.
  const isolated=dismissed.some(b=>b.projectId===id&&overlaps(b));
  continuity=blocked?null:continuousQuarter(slot,items,isolated?null:continuity,gapMinutes);
  let activeLimit=continuity?.limit??Math.floor(slot.active/300)*5;
  let remaining=activeLimit/5;
  if(!remaining&&!items.some(c=>c.clearMajority))continue;
  const limits=new Map(),projectMinutes=new Map(),choices=[];
  for(const id of new Set(items.map(c=>c.projectId))){
   const matches=items.filter(c=>c.projectId===id);
   const limit=continuity?.limit??Math.floor(projectSeconds(slot,id,matches)/300)*5;
   limits.set(id,limit/5);
   projectMinutes.set(id,limit);
   for(const c of matches){
    const strength=c.support?Math.max(...[...c.support.values()].map(p=>p.seconds)):0;
    for(let start=c.start;start<c.end;start+=5){
     const local=slot.legacyOnly&&slot.intervals.filter(a=>!a.projectId||a.projectId===id)
      .reduce((n,a)=>n+Math.max(0,Math.min(start+5,a.end)-Math.max(start,a.start)),0);
     const observed=slot.coarse?null:slot.cellSeconds[(start-slot.start)/5];
     if(slot.legacyOnly&&!local||observed===0)continue;
     choices.push({c,start,strength:local||strength||observed||0});
    }
   }
  }
  const chosen=[];
  choices.sort((a,b)=>rank[b.c.confidence]-rank[a.c.confidence]||b.strength-a.strength||a.start-b.start);
  for(const piece of choices){
   const id=piece.c.projectId;
   if(!remaining||!limits.get(id))continue;
   limits.set(id,limits.get(id)-1);
   remaining--;
   if(continuity&&chosen.length*5>=continuity.directLimit){
    const carried=chosen.length*5>=continuity.localLimit;
    const basis=[];
    if(carried)basis.push('同一项目连续工作，跨刻钟累计余秒满 5 分钟');
    if(continuity.named||carried&&continuity.carriedNamed)basis.push('连续识别与多次文件修改一致，纳入同名应用的前台时间');
    piece.c={...piece.c,confidence:'medium',continuityBasis:basis,reasons:[...piece.c.reasons,...basis]};
   }
   chosen.push(piece);
  }
  // Older devices only reported app totals. Preserve full cells first.
  // A clear majority can use the remaining whole minutes once, without
  // borrowing unclassified time or lending the same seconds to a later slot.
  if(slot.coarse&&slot.deviceStats.size===1&&!slot.intervals.length&&!slot.projects.size){
   let free=Math.floor(slot.active/60)-chosen.length*5;
   for(const piece of choices){
    const {c}=piece;
    if(!c.clearMajority||chosen.includes(piece)||free<=0||piece.start+5>nowEnd)continue;
    const matches=items.filter(x=>x.projectId===c.projectId);
    if(matches.some(x=>!x.support||x.inferred))continue;
    const seconds=projectSeconds(slot,c.projectId,matches);
    const used=chosen.filter(x=>x.c.projectId===c.projectId).reduce((n,x)=>n+(x.duration??5),0);
    const n=Math.min(5,free,Math.floor(seconds/60)-used,continuity?Math.floor(continuity.remainder/60):5);
    if(n<=0)continue;
    if(continuity){
     continuity.remainder-=n*60;
     continuity.run.limit+=n;
     activeLimit+=n;
    }else activeLimit=Math.floor(slot.active/60);
    projectMinutes.set(c.projectId,used+n);
    free-=n;
    chosen.push({...piece,duration:n,c:{...c,estimated:true,estimateSeconds:Math.floor(seconds),estimateUsed:used,
     reasons:[...c.reasons,'旧版仅记录刻钟总量，具体起止为估算']}});
   }
  }
  let last;
  for(const {c,start,duration=5} of chosen.sort((a,b)=>a.start-b.start)){
   if(last===c&&out.at(-1).end===start){
    out.at(-1).end+=5;out.at(-1).observedMinutes+=5;
   }else out.push({...c,start,end:start+duration,observedMinutes:duration,activeLimit,...(continuity?{run:continuity.run}:{}),projectLimit:projectMinutes.get(c.projectId)});
   last=c;
  }
  if(isolated)continuity=null;
 }
 return out.sort((a,b)=>a.start-b.start);
}

export function suggestTimeSlots({activities=[],files=[],idle=[],projectIds=[],projectNames={},context,gapMinutes=15,rules={},projectLabel=id=>id,visionDetails,reviewSignals,blocks=[],dismissed=[],nowEnd=1440}){
 const exact=new Set(activities.filter(measuredActivity).map(a=>a.start));
 for(const a of activities)if(!measuredActivity(a))exact.delete(Math.floor(a.start/15)*15);
 const known=new Set(projectIds),slots=Array.from({length:96},(_,i)=>({start:i*15,end:(i+1)*15,active:0,projects:new Map(),files:[],nearFiles:[],intervals:[],legacyOnly:true}));
 // Accumulate within each device, then use the maximum across devices for one project.
 // This prevents two simultaneous machines from manufacturing additional elapsed time.
 const seenActivities=new Set(),appProjects=uniqueAppProjects(known,projectNames);
 for(const a of activities){if(exact.has(a.start))continue;if(!Number.isFinite(a.start)||!Number.isFinite(a.end)||a.end<=a.start)continue;if(a.id){if(seenActivities.has(a.id))continue;seenActivities.add(a.id)}const seconds=Number.isFinite(a.seconds)?Math.max(0,a.seconds):(a.end-a.start)*60;
  for(let i=Math.max(0,Math.floor(a.start/15));i<Math.min(96,Math.ceil(a.end/15));i++){const s=slots[i];s.deviceStats??=new Map();const id=a.deviceId||a.device||'local';let d=s.deviceStats.get(id);if(!d){d={name:a.device||'本机',active:0,unassigned:0,named:new Map(),projects:new Map()};s.deviceStats.set(id,d)}const fraction=Math.max(0,Math.min(s.end,a.end)-Math.max(s.start,a.start))/(a.end-a.start),n=Math.min(900,seconds*fraction);d.active=Math.min(900,d.active+n);
   if(a.seconds==null)s.intervals.push(a);else s.legacyOnly=false;
   const quarter=a.start===s.start&&a.end===s.end;
   const cells=quarter&&a.cellSeconds?.length===3&&a.cellSeconds.every(v=>Number.isInteger(v)&&v>=0&&v<=300)&&
    a.cellSeconds.reduce((x,y)=>x+y,0)===n?a.cellSeconds:null;
   if(!cells)s.coarse=true;
   else{
    s.cellSeconds??=[0,0,0];
    cells.forEach((v,i)=>s.cellSeconds[i]+=v);
   }
   if(cells&&a.basis?.journal===n&&a.projectId){
    if(rules.journal===false)continue;
    if(known.has(a.projectId)){
     s.parts??=Array.from({length:3},()=>({}));
     cells.forEach((seconds,i)=>{
      if(seconds)(s.parts[i].journal??=[]).push({device:id,id:a.projectId,seconds});
     });
    }
    continue;
   }
   // A neutral journal page (settings, review, timeline) is known to have
   // no project. Never infer the namesake app's project from it.
   if(cells&&!a.projectId&&a.app==='项目手记')continue;
   const fine=rules.vision!==false&&quarter&&a.visionClues?.some(p=>p?.count);
   if(fine)collectVisionParts(s,a,id,n,cells);
   else if(!a.projectId){
    d.unassigned+=n;
    const pid=appProjects.get(a.app?.trim().normalize('NFC').toLowerCase());
    if(pid)d.named.set(pid,(d.named.get(pid)||0)+n);
   }
   if(known.has(a.projectId)){const basis=Object.entries(a.basis||{}),allowed=basis.length?basis.filter(([key])=>rules[key]!==false&&!(key==='vision'&&a.visionClues?.some(p=>p?.count))):rules.filename!==false?[['matched',seconds]]:[],attributed=Math.min(n,allowed.reduce((sum,[,v])=>sum+v*fraction,0));if(attributed<=0)continue;let p=d.projects.get(a.projectId);if(!p){p={seconds:0,basis:{}};d.projects.set(a.projectId,p)}p.seconds=Math.min(900,p.seconds+attributed);for(const [key,value]of allowed)p.basis[key]=Math.min(900,(p.basis[key]||0)+value*fraction)}
  }
 }
 for(const s of slots){s.devices=[...new Set([...(s.deviceStats?.values()||[])].map(d=>d.name))];const claims=[];for(const [id,d]of s.deviceStats||[]){s.active=Math.max(s.active,d.active);for(const [pid,p]of d.projects){if(p.seconds>=120)claims.push({id,pid});let total=s.projects.get(pid);if(!total){total={seconds:0,basis:{}};s.projects.set(pid,total)}total.seconds=Math.max(total.seconds,p.seconds);for(const [basis,n]of Object.entries(p.basis))total.basis[basis]=Math.max(total.basis[basis]||0,n)}}s.crossConflict=claims.some((a,i)=>claims.slice(i+1).some(b=>a.id!==b.id&&a.pid!==b.pid))}
 for(const s of slots)if(s.legacyOnly&&s.intervals.length){
  const seconds=unionSpans(s.intervals).reduce((n,a)=>n+(Math.min(s.end,a.end)-Math.max(s.start,a.start))*60,0);
  s.active=Math.min(s.active,seconds);
 }
 const fileChanges=dedupeFileChanges(files);
 for(const f of fileChanges){if(rules.files===false||f.bulk&&rules.ignoreBulk!==false||f.legacy||!known.has(f.projectId)||!Number.isFinite(f.at)||f.at<0||f.at>=1440)continue;const i=Math.floor(f.at/15);slots[i].files.push(f);for(let j=Math.max(0,i-1);j<=Math.min(95,i+1);j++)slots[j].nearFiles.push(f)}
 const candidates=slots.map(s=>{if(s.crossConflict)return {...s,projectId:'',projectIds:[...s.projects.keys()],confidence:'conflict',reasons:['多台设备在同一时间指向不同项目，请手动判断'],observedMinutes:Math.min(15,s.active/60)};const ranked=[...s.projects].sort((a,b)=>b[1].seconds-a[1].seconds),first=ranked[0],second=ranked[1],conflict=!!second&&(second[1].seconds>=120||second[1].seconds>=s.active*.25);if(conflict)return null;
  if(first&&first[1].seconds>=300&&first[1].seconds>=s.active*.6){const [projectId,p]=first,vision=(p.basis.vision||0),visionStrong=vision>=300&&vision>=s.active*.8,visionMedium=vision>=300&&vision>=s.active*.6,document=(p.basis.document||0)>=p.seconds*.5,filename=(p.basis.filename||0)>=p.seconds*.5;return {...s,projectId,confidence:visionStrong||document?'strong':'medium',reasons:[visionStrong?'连续窗口识别稳定指向此项目，请核对':document?'前台文档位于项目资料夹':filename?'前台标题匹配项目文件名':p.basis.folder?'前台标题匹配项目资料夹':visionMedium?'多次窗口识别指向此项目，请核对':'前台活动已匹配此项目'],observedMinutes:Math.min(15,s.active/60)}}
  // File saves support a span only if they recur; one save or a burst never buys time.
  if(s.active<300)return null;
  const relevant=preferOrdinaryFiles(s.nearFiles),ids=[...new Set(relevant.map(f=>f.projectId))];if(ids.length!==1||s.projects.size>1||first&&first[0]!==ids[0])return null;const fs=relevant.filter(f=>Math.abs(f.at-(s.start+7.5))<=22.5),times=[...new Set(fs.map(f=>f.at))].sort((a,b)=>a-b);if(times.length<2||times.at(-1)-times[0]<3)return null;
  const note=fs.some(f=>f.note),document=fs.some(f=>!f.note),evidence=note?(document?'文件和手记':'手记'):'文件';
  const start=Math.max(s.start,Math.floor(times[0]/5)*5),end=Math.min(s.end,Math.floor(times.at(-1)/5)*5+5);
  if(end<=start)return null;
  return {...s,start,end,inferred:true,files:s.files.filter(f=>f.projectId===ids[0]),projectId:ids[0],confidence:'low',reasons:[`活跃区间附近有同项目的连续${evidence}修改`],observedMinutes:Math.min(end-start,s.active/60)};
 });
 if(rules.gap!==false&&gapMinutes>=15)for(let i=1;i<95;i++){if(candidates[i]||slots[i].active<120||slots[i].parts||slots[i-1].parts||slots[i+1].parts)continue;const a=candidates[i-1],b=candidates[i+1];if(!a||!b||!a.projectId||a.projectId!==b.projectId||a.confidence==='low'||b.confidence==='low')continue;if([...slots[i].projects.keys()].some(id=>id!==a.projectId)||preferOrdinaryFiles(slots[i].files).some(f=>f.projectId!==a.projectId))continue;candidates[i]={...slots[i],inferred:true,files:slots[i].files.filter(f=>f.projectId===a.projectId),projectId:a.projectId,confidence:'low',reasons:['前后均为同一项目，中间有前台活跃；短间隔关联'],observedMinutes:Math.min(15,slots[i].active/60)}}
 const segments=visionSegments(slots,candidates,rules.gap!==false&&gapMinutes>=5,known,projectLabel,visionDetails,rules);
 const coarse=limitForeground(slots,segments,rules.gap===false?0:gapMinutes,{blocks,dismissed,nowEnd}).map(s=>{
  const {start,end,projectId,projectIds,confidence,reasons,observedMinutes,activeLimit,projectLimit,devices,files,bridge,mixedVision,run,continuityBasis}=s;
  return {start,end,projectId,projectIds,confidence,reasons,observedMinutes,activeLimit,projectLimit,
   ...(s.estimated?{estimated:true,estimateSeconds:s.estimateSeconds,estimateUsed:s.estimateUsed}:{}),...(run&&run.end-run.start>15?{run}:{}),...(mixedVision?{mixedVision}:{}),...(bridge?{bridge}:{}),
   ...(continuityBasis?{continuityBasis}:{}),
   devices:[...new Set([...(devices||[]),...(files||[]).flatMap(f=>f.devices||[])])]};
 });
 if(!exact.size&&!idle.length)return coarse;
 return minuteSuggestions({activities,context,files:fileChanges,idle,blocks,dismissed,known,rules,label:projectLabel,gapMinutes,nowEnd,details:visionDetails,coarse,reviewSignals});
}
// A shorter saved selection or dismissal can cut through older, coarser evidence.
function splitCoveredSlots(slots,blocks,dismissed){
 return slots.flatMap(s=>{
  if(s.end-s.start<=1)return [s];
  const edges=[s.start,s.end];
  for(const span of [...blocks,...dismissed.filter(d=>d.projectId===s.projectId)]){
   for(const n of [span.start,span.end])if(n>s.start&&n<s.end)edges.push(n);
  }
  if(edges.length===2)return [s];
  const sorted=[...new Set(edges)].sort((a,b)=>a-b);
  return sorted.slice(1).map((end,i)=>({...s,start:sorted[i],end,observedMinutes:s.observedMinutes*(end-sorted[i])/(s.end-s.start)}));
 });
}
// A manual selection elsewhere in the same quarter can already consume
// the observations. The menu may send the same selection in blocks and applied.
function reserveSelections(slots,blocks){
 if(!blocks.length)return slots;
 const remaining=new Map(),runRemaining=new Map();
 return slots.flatMap(s=>{
  if(!s.projectId||s.activeLimit==null)return [s];
  const start=Math.floor(s.start/15)*15,end=start+15;
  if(!remaining.has(start)){
   const selected=blocks.filter(b=>b.start<end&&b.end>start);
   const used=id=>unionSpans(selected.filter(b=>!id||b.projectId===id))
    .reduce((n,b)=>n+Math.min(b.end,end)-Math.max(b.start,start),0);
   remaining.set(start,{selected,used,total:s.activeLimit-used(),projects:new Map()});
  }
  const q=remaining.get(start);
  if(q.selected.some(b=>b.start<s.end&&b.end>s.start))return [];
  const project=q.projects.get(s.projectId)??s.projectLimit-q.used(s.projectId);
  // A manual block in an earlier or later quarter may already cover the
  // pooled remainder. Reserve it once, including blocks sent twice by the menu.
  const run=s.run;
  if(run&&!runRemaining.has(run.start)){
   const selected=unionSpans(blocks.filter(b=>b.start<run.end&&run.start<b.end))
    .reduce((n,b)=>n+Math.min(b.end,run.end)-Math.max(b.start,run.start),0);
   runRemaining.set(run.start,run.limit-selected);
  }
  const left=run?runRemaining.get(run.start):Infinity;
  const n=Math.floor(Math.min(q.total,project,s.end-s.start,left));
  if(n<=0)return [];
  if(run)runRemaining.set(run.start,left-n);
  q.total-=n;
  q.projects.set(s.projectId,project-n);
  return [{...s,end:s.start+n,observedMinutes:n}];
 });
}
export function availableSuggestions(slots,blocks,{start=0,end=1440,nowEnd=1440,dismissed=[],includeDismissed=false,group=false,gapMinutes=15}={}){const out=[];for(const slot of reserveSelections(splitCoveredSlots(slots,blocks,dismissed),blocks)){
 if(slot.bridge){
  const from=slot.start-5,to=slot.end+5;
  if(from<start||to>Math.min(end,nowEnd)||blocks.some(b=>b.projectId!==slot.projectId&&b.start<to&&b.end>from)||
     dismissed.some(d=>d.projectId===slot.projectId&&d.start<to&&d.end>from&&!(d.start<slot.end&&d.end>slot.start)))continue;
 }
 const ignored=dismissed.some(d=>d.projectId===slot.projectId&&d.start<slot.end&&d.end>slot.start),s=includeDismissed?{...slot,dismissed:ignored}:slot;if(s.start<start||s.end>end||s.end>nowEnd||!includeDismissed&&ignored||blocks.some(b=>b.start<s.end&&b.end>s.start))continue;const prev=out.at(-1);if(!group&&prev&&prev.end===s.start&&prev.projectId===s.projectId&&!!prev.dismissed===!!s.dismissed&&(prev.confidence==='conflict')===(s.confidence==='conflict')){prev.end=s.end;if(prev.confidence!==s.confidence)prev.confidence='mixed';prev.observedMinutes+=s.observedMinutes;prev.reasons=[...new Set([...prev.reasons,...s.reasons])];prev.devices=[...new Set([...(prev.devices||[]),...(s.devices||[])])];prev.projectIds=[...new Set([...(prev.projectIds||[]),...(s.projectIds||[])])]}else out.push({...s,reasons:[...s.reasons]})}const result=out.map(s=>({...s,id:`${s.start}-${s.end}-${s.projectId}-${s.confidence}`}));if(!group)return result;
 const active=groupSuggestions(result,{gapMinutes,blocks});
 // Keep ignored slices distinct from batch actions, even in a shared quarter.
 const ignored=groupSuggestions(result.filter(s=>s.dismissed).map(s=>({...s,dismissed:false})),{merge:false})
  .map(s=>({...s,id:'ignored-'+s.id,dismissed:true,segments:s.segments.map(p=>({...p,dismissed:true}))}));
 return [...active,...ignored].sort((a,b)=>a.start-b.start||a.end-b.end);
}

// Build one display window per quarter-hour. The winner is selected by total
// fine-grained evidence in that window. Adjacent windows merge only when their
// winner stays the same. The outer frame is for display, while `segments`
// retain exact evidence for accounting and adoption.
export function groupSuggestions(slots,{gapMinutes=15,quarterMinutes=15,blocks=[],merge=true}={}){
 const pieces=[];
 for(const slot of slots.filter(s=>!s.dismissed&&s.projectId).sort((a,b)=>a.start-b.start||a.end-b.end)){
  let start=slot.start;
  while(start<slot.end){
   const windowStart=Math.floor(start/quarterMinutes)*quarterMinutes, end=Math.min(slot.end,windowStart+quarterMinutes);
   pieces.push({...slot,start,end,observedMinutes:(slot.observedMinutes||0)*(end-start)/(slot.end-slot.start)});
   start=end;
  }
 }
 const windows=new Map();
 for(const piece of pieces){const key=Math.floor(piece.start/quarterMinutes)*quarterMinutes;if(!windows.has(key))windows.set(key,[]);windows.get(key).push(piece)}
 const windowsOut=[],rank={strong:3,medium:2,mixed:1,low:1,conflict:0};
 for(const [windowStart,items] of [...windows.entries()].sort((a,b)=>a[0]-b[0])){
  const duration=new Map();for(const s of items)duration.set(s.projectId,(duration.get(s.projectId)||0)+(s.end-s.start));
  const projectIds=[...duration.keys()],main=projectIds.slice().sort((a,b)=>duration.get(b)-duration.get(a))[0];
  const confidence=items.reduce((best,s)=>(rank[s.confidence]||0)>(rank[best]||0)?s.confidence:best,'low');
  windowsOut.push({start:windowStart,end:windowStart+quarterMinutes,displayBucket:true,displayStart:windowStart,displayEnd:windowStart+quarterMinutes,projectId:main,projectIds,otherProjectIds:projectIds.filter(id=>id!==main),group:projectIds.length>1,segments:items.map(s=>({...s})),confidence,reasons:[...new Set(items.flatMap(s=>s.reasons||[]))],observedMinutes:items.reduce((n,s)=>n+(s.observedMinutes||0),0),devices:[...new Set(items.flatMap(s=>s.devices||[]))]});
 }
 const merged=[];
 for(const item of windowsOut){
  const prev=merged.at(-1);
  if(merge&&prev&&prev.projectId===item.projectId&&prev.end===item.start&&!blocks.some(b=>b.start<item.end&&b.end>prev.start)){
   prev.end=item.end;prev.displayEnd=item.displayEnd;prev.projectIds=[...new Set([...prev.projectIds,...item.projectIds])];prev.otherProjectIds=prev.projectIds.filter(id=>id!==prev.projectId);prev.group=prev.group||item.group||prev.projectIds.length>1;prev.segments.push(...item.segments);prev.confidence=(rank[prev.confidence]||0)>=(rank[item.confidence]||0)?prev.confidence:item.confidence;prev.reasons=[...new Set([...prev.reasons,...item.reasons])];prev.observedMinutes+=item.observedMinutes;prev.devices=[...new Set([...prev.devices,...item.devices])];
  }else merged.push(item);
 }
 return merged.map(s=>({...s,id:s.group?`${s.start}-${s.end}-group-${s.projectIds.join('.')}`:`${s.start}-${s.end}-${s.projectId}-bucket`}));
}

// Join only touching selections of the same project; applied accounting stays unchanged.
export function adoptSuggestion(blocks, suggestion){
 if(Array.isArray(suggestion?.segments)&&(suggestion.group||suggestion.displayBucket)){
  let next=[...blocks],added=[];
  for(const segment of suggestion.segments){
   if(!segment.projectId)continue;
   // Suggestions carry evidence metadata for display only. Persist the same
   // compact allocation shape as manual records so sync payloads stay small.
   const clean={id:segment.id||`${segment.start}-${segment.end}-${segment.projectId}`,start:segment.start,end:segment.end,projectId:segment.projectId};
   const result=adoptSuggestion(next,clean);
   next=result.blocks;added.push(result.block);
  }
  return {blocks:next,block:added[0],blocksAdded:added,group:true};
 }
 // Suggestions carry confidence and evidence metadata for display only.
 // Timeline blocks persist the compact shared shape used by the API.
 let block={id:suggestion.id||`${suggestion.start}-${suggestion.end}-${suggestion.projectId}`,start:suggestion.start,end:suggestion.end,projectId:suggestion.projectId},remaining=[...blocks],joined;
 do{joined=false;remaining=remaining.filter(other=>{
  if(other.projectId!==block.projectId||(other.end!==block.start&&other.start!==block.end))return true;
  block={...block,id:other.id,start:Math.min(block.start,other.start),end:Math.max(block.end,other.end)};joined=true;return false;
 })}while(joined);
 return {blocks:[...remaining,block].sort((a,b)=>a.start-b.start),block};
}
