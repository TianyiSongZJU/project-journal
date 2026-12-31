// A measurement is an app's seconds in a minute. A match identifies a project,
// never a duration. Keep the original quarter totals for pre-upgrade records.
export function measuredActivity(a){
 const xs=a.minuteSeconds;
 return a.start%15===0&&a.end===a.start+15&&Array.isArray(xs)&&xs.length===15&&
  xs.every(n=>Number.isInteger(n)&&n>=0&&n<=60)&&xs.reduce((s,n)=>s+n,0)===a.seconds;
}
export function bulkEligible(s,rules={}){
 if(!s.projectId||s.review||s.dismissed||s.confidence==='conflict')return false;
 if(s.confidence==='low')return rules.batchLow===true;
 return s.confidence==='strong'?rules.batchStrong!==false:rules.batchMedium!==false;
}

const minuteDevice=x=>x.deviceId||x.device||'local';
const minuteRank={strong:3,medium:2,low:1};
function minuteVotes(a,i){
 const p=a.visionClues?.[Math.floor(i/5)];
 if(!p?.count)return [];
 // Older matches without offsets cannot be located more accurately.
 return (p.minutes||[]).filter(m=>m.at===i%5&&m.count>0&&m.project);
}

function appClaims(track,rules,known,label,blocked){
 const claims=new Map();
 for(const [t,x] of track){
  if(x.direct){claims.set(t,{id:x.direct,confidence:'strong',reason:'项目手记前台打开该项目'});continue}
  if(!x.votes.length)continue;
  const counts=new Map();
  for(const m of x.votes)counts.set(m.project,(counts.get(m.project)||0)+m.count);
  const ranked=[...counts].sort((a,b)=>b[1]-a[1]),[id,n]=ranked[0],mixed=ranked.length>1;
  const winner=known.has(id)&&(!mixed||rules.majority!==false&&n>ranked[1][1]);
  const sources=ranked.map(([pid,v])=>(known.has(pid)?label(pid):'已移除项目')+' '+v+' 次').join('、');
  const confidence=Math.min(...x.votes.map(m=>m.confidence||0));
  const reason=x.app+' · '+sources+(confidence?' · 置信度 ≥ '+confidence+'%':'');
  const observations=ranked.filter(([pid])=>known.has(pid)).map(([id,count])=>({id,app:x.app,count}));
  claims.set(t,{id:winner?id:'',mixed,observations,ids:ranked.map(([pid])=>pid).filter(pid=>known.has(pid)),confidence:'medium',
   reason:reason+(mixed?(winner?'，取命中最多的项目':'，归属待定'):'')});
 }
 // Interpolation is bounded by two actual observations in one unbroken app run.
 let prev;
 for(const t of [...claims.keys()].sort((a,b)=>a-b)){
  const x=claims.get(t);
  if(prev&&prev.x.id&&prev.x.id===x.id&&!prev.x.mixed&&!x.mixed&&t-prev.t<=5){
   let continuous=true;
   for(let k=prev.t;k<=t;k++)if(!track.has(k)||track.get(k).boundary||blocked.has(k))continuous=false;
   if(continuous){
    prev.x.confidence=x.confidence='strong';
    if(rules.interpolate!==false)for(let k=prev.t+1;k<t;k++)
     claims.set(k,{id:x.id,confidence:'medium',from:prev.t,to:t,reason:'同一应用连续活跃，前后识别到同一项目'});
   }
  }
  prev={t,x};
 }
 return claims;
}

// Only pairs of independent observations can support helper time. Do not
// propagate an inference, cross devices, or credit unrelated foreground apps.
function linkHelpers(d,totals,anchors,quarters,blocks,rules){
 if(!d.helpers.size||anchors.size<2)return;
 const files=new Map();
 for(const f of d.files){
  if(rules.files===false||f.legacy||f.bulk&&rules.ignoreBulk!==false||!f.projectId)continue;
  const t=Math.floor(f.at);
  if(!files.has(t))files.set(t,new Set());
  files.get(t).add(f.projectId);
 }
 const times=[...anchors.keys()].sort((a,b)=>a-b);
 const credited=new Set();
 for(let i=1;i<times.length;i++){
  const from=times[i-1],to=times[i],{id,app}=anchors.get(from),next=anchors.get(to);
  if(to-from>5||id!==next.id)continue;
  const additions=[];
  let valid=true,helper=false;
  for(let t=from;t<=to;t++){
   const row=totals.get(t),p=row?.amounts.get(id);
   if(!quarters.has(Math.floor(t/15)*15)||!d.active.has(t)||d.blocked.has(t)||
      row?.issues.length||row?.amounts.size&&(!p||p.mixed||row.amounts.size>1)||
      files.has(t)&&(!files.get(t).has(id)||files.get(t).size>1)||
      blocks.some(b=>b.start<=t&&t<b.end&&b.projectId!==id)){
    valid=false;break;
   }
   const extra=new Map(d.helpers.get(t));
   if(extra.size)helper=true;
   // Only the app matched at BOTH ends may resume between helper switches.
   if(!p&&app===next.app&&rules.interpolate!==false){
    const middle=d.tracks.get(JSON.stringify([app,'']))?.get(t);
    if(middle)extra.set(app,middle.seconds);
   }
   if(p)extra.delete(anchors.get(t)?.app);
   const seconds=[...extra.values()].reduce((sum,n)=>sum+n,0);
   if(!seconds&&!p){valid=false;break}
   if(seconds&&!credited.has(t))additions.push({t,seconds,apps:[...extra.keys()]});
  }
  if(!valid||!helper)continue;
  for(const {t,seconds,apps} of additions){
   const row=totals.get(t)||{amounts:new Map(),unknown:0,issues:[]};
   const p=row.amounts.get(id)||{seconds:0,reasons:[]};
   p.seconds=Math.min(d.active.get(t),p.seconds+seconds);
   p.confidence='medium';p.linked=true;p.link={from,to,apps};
   p.reasons.push('跨应用关联 · 前后同一项目，计入 '+apps.join('、')+' 的活跃时间');
   row.amounts.set(id,p);totals.set(t,row);credited.add(t);
  }
 }
}

// Only a real match or an actual save anchors a run. A newly inferred
// minute cannot renew the window or bridge a gap on a different device.
function extendContext(d,totals,anchors,hints,quarters,blocks,dismissed,rules,context){
 const limit=context.minutes||5,bridge=context.bridge||15;
 const excluded=id=>context.excluded?.[id]===true;
 let previous=null;
 const run=[];
 function finish(next){
  if(previous){
   const paired=next&&next.id===previous.id&&next.t-previous.t<=bridge;
   for(const {t,row} of run){
    if(!paired&&(t-previous.t>limit||previous.file))break;
    const apps=[...row.unassigned.keys()];
    const compatible=anchor=>rules.crossApp!==false||!anchor.file&&apps.every(app=>app===anchor.app);
    if(!compatible(previous)||paired&&!compatible(next))break;
    const seconds=Math.min(d.active.get(t),[...row.unassigned.values()].reduce((sum,s)=>sum+s,0));
    const why=paired?'前后同项目，关联中间的活跃时间':'沿用最近识别的项目，仅计入前台活跃时间';
    const link={from:previous.t,fromFile:previous.file,to:paired?next.t:null,toFile:paired&&next.file,apps};
    const confidence=paired&&!previous.file&&!next.file?'strong':'medium';
    row.amounts.set(previous.id,{seconds,confidence,linked:true,link,reasons:[why+' · '+apps.join('、')]});
   }
  }
  previous=next;run.length=0;
 }
 for(const t of [...d.active.keys()].sort((a,b)=>a-b)){
  if(!d.active.has(t-1))finish(null);
  const row=totals.get(t),anchor=anchors.get(t),files=hints.get(t);
  const saves=files?[...files].filter(([,f])=>f.at===t).map(([id])=>id):[];
  if(!row||!quarters.has(t-t%15)||d.blocked.has(t)||row.issues.length||row.amounts.size>1||
     [...row.amounts].some(([id,p])=>excluded(id)||p.mixed)||
     dismissed.some(b=>b.start<=t&&t<b.end)||blocks.some(b=>b.start<=t&&t<b.end&&b.projectId!==(anchor?.id||previous?.id))||
     saves.length>1||saves.some(id=>excluded(id)||anchor&&anchor.id!==id)){
   finish(null);continue;
  }
  if(anchor){finish({...anchor,t});continue}
  if(saves.length){finish({t,id:saves[0],file:true});continue}
  if(!previous)continue;
  if(row.amounts.size){
   if(!row.amounts.has(previous.id))finish(null);
   continue;
  }
  if(!row.unassigned?.size||files&&(!files.has(previous.id)||files.size>1)){finish(null);continue}
  run.push({t,row});
 }
 finish(null);
}

// Return file hints separately. Never let a save become its own corroboration.
function fileHints(files,gap,rules,known,blocked,nowEnd){
 const hints=new Map(),byProject=new Map();
 if(rules.files===false)return hints;
 for(const f of files){
  if(f.legacy||f.bulk&&rules.ignoreBulk!==false||!known.has(f.projectId)||!(f.at>=0&&f.at<nowEnd))continue;
  if(!byProject.has(f.projectId))byProject.set(f.projectId,new Set());
  byProject.get(f.projectId).add(Math.floor(f.at));
 }
 for(const [id,set] of byProject){
  const times=[...set].sort((a,b)=>a-b);
  for(const [i,at] of times.entries()){
   if(blocked.has(at))continue;
   const last=times[i-1],repeated=at-last>=3&&at-last<=gap;
   const from=rules.fileBack===false?at:repeated?last:Math.max(0,at-Math.min(4,gap));
   for(let t=at;t>=from&&!blocked.has(t);t--){
    if(!hints.has(t))hints.set(t,new Map());
    hints.get(t).set(id,{at,repeated,previous:repeated&&from<at?last:null});
   }
  }
 }
 return hints;
}

export function minuteSuggestions({activities,context={},files,idle,blocks=[],dismissed=[],known,rules,label,gapMinutes,nowEnd,details,coarse,reviewSignals}){
 const devices=new Map(),quarters=new Set(),seen=new Set(),legacy=new Set();
 const device=x=>{
  const id=minuteDevice(x);
  if(!devices.has(id))devices.set(id,{id,name:x.device||'本机',tracks:new Map(),blocked:new Set(),files:[],active:new Map(),helpers:new Map()});
  return devices.get(id);
 };
 for(const a of activities){
  if(!measuredActivity(a)){for(let t=Math.floor(a.start/15)*15;t<a.end&&t<1440;t+=15)legacy.add(t);continue}
  if(a.id&&seen.has(a.id))continue;
  if(a.id)seen.add(a.id);
  const d=device(a);
  quarters.add(a.start);
  const journal=a.basis?.journal===a.seconds&&a.projectId;
  const direct=journal&&rules.journal!==false&&known.has(a.projectId)?a.projectId:'';
  const key=JSON.stringify([a.app,a.projectId||'']);
  if(!d.tracks.has(key))d.tracks.set(key,new Map());
  const track=d.tracks.get(key);
  a.minuteSeconds.forEach((seconds,i)=>{
   const t=a.start+i;
   if(!seconds||t>=nowEnd)return;
   d.active.set(t,Math.min(60,(d.active.get(t)||0)+seconds));
   if(!a.projectId&&(a.app==='项目手记'&&rules.journal!==false||['Snipaste','截图','截屏','SnippingTool','Snipping Tool','Screenshot'].includes(a.app))){
    if(!d.helpers.has(t))d.helpers.set(t,new Map());
    d.helpers.get(t).set(a.app,seconds);
   }
   if((journal||a.app==='项目手记')&&!direct)return;
   const sampled=!!a.unmatchedMask||a.visionClues?.some(c=>c?.count>0);
   track.set(t,{app:a.app,seconds,direct,sampled,boundary:!!(a.boundaryMask&(1<<i)),votes:rules.vision===false?[]:minuteVotes(a,i)});
  });
 }
 for(const a of idle)for(let i=0;i<15;i++)if(a.mask&(1<<i)){
  device(a).blocked.add(a.start+i);
 }
 for(const f of files)device(f).files.push(f);
 // Keep the legacy estimator for a partially upgraded quarter.
 for(const q of legacy)quarters.delete(q);
 const byMinute=new Map();
 const reserved=(t,id)=>blocks.some(b=>b.start<=t&&t<b.end)||
  dismissed.some(b=>b.projectId===id&&b.start<=t&&t<b.end);
 for(const d of devices.values()){
  // A personal match is a hard boundary even for the older interpolation
  // and file-back rules. Keep its own measured seconds available.
  if(context.excluded)for(const track of d.tracks.values())for(const [t,x] of track){
   if(context.excluded[x.direct]===true||x.votes.some(v=>context.excluded[v.project]===true))d.blocked.add(t);
  }
  const hints=fileHints(d.files,Math.min(120,gapMinutes),rules,known,d.blocked,nowEnd);
  const totals=new Map(),anchors=new Map();
  for(const track of d.tracks.values()){
   const claims=appClaims(track,rules,known,label,d.blocked);
   for(const [t,x] of track){
    const q=Math.floor(t/15)*15;
    if(!quarters.has(q))continue;
    const claim=claims.get(t);
    if(!totals.has(t))totals.set(t,{amounts:new Map(),unknown:0,issues:[]});
    const row=totals.get(t);
    if(!claim){
     row.unknown+=x.seconds;
     if(x.sampled)(row.unassigned??=new Map()).set(x.app,x.seconds);
     continue;
    }
    if(!claim.id){row.issues.push(claim);continue}
    const id=claim.id;
    if(!claim.mixed&&(x.direct||x.votes.length))anchors.set(t,{id,app:x.app});
    const p=row.amounts.get(id)||{seconds:0,reasons:[],confidence:'strong'};
    p.seconds+=x.seconds;
    p.reasons.push(claim.reason);
    if(reviewSignals)(p.signals??=[]).push({kind:x.direct?'journal':claim.from!=null?'bridge':'vision',
     app:x.app,at:t,from:claim.from,to:claim.to,count:claim.observations?.find(o=>o.id===id)?.count,
     certainty:x.votes.length?Math.min(...x.votes.map(m=>m.confidence||0)):0});
    if(claim.observations)(p.observations??=[]).push(...claim.observations);
    if(claim.mixed)p.mixed=true;
    if(claim.confidence==='medium')p.confidence='medium';
    row.amounts.set(id,p);
   }
  }
  if(rules.crossApp!==false)linkHelpers(d,totals,anchors,quarters,blocks,rules);
  if(rules.context&&rules.vision!==false)extendContext(d,totals,anchors,hints,quarters,blocks,dismissed,rules,context);
  for(const [t,h] of hints){
   const q=Math.floor(t/15)*15;
   if(h.size!==1||legacy.has(q)||d.blocked.has(t))continue;
   const [[id,{at,repeated,previous}]]=h;
   if(legacy.has(Math.floor(at/15)*15))continue;
   const row=totals.get(t);
   if(!row||row.issues.length)continue;
   // Never cross an unrelated direct claim or a known gap when looking back.
   let stop=false,match=false;
   for(let k=t;k<=at;k++){
    const other=totals.get(k);
    const bucket=Math.floor(k/15)*15;
    if(d.blocked.has(k)||legacy.has(bucket)||other?.issues.length||
       other?.amounts.size&&(!other.amounts.has(id)||other.amounts.size>1)||
       !d.active.has(k)){stop=true;break}
    const same=other?.amounts.get(id);
    if(same&&!same.linked&&!same.fromFile&&!same.mixed)match=true;
   }
   if(stop)continue;
   const direct=row?.amounts.get(id);
   if(direct){
    if(!direct.mixed&&!direct.linked){
     direct.reasons.push('同一设备该项目的文件修改与项目线索一致');
     direct.confidence='strong';
     if(reviewSignals)direct.file={at,previous};
    }
    continue;
   }
   const seconds=row.unknown;
   if(!seconds)continue;
   const reasons=[(repeated?'连续保存':'文件修改')+(match?'，同一段前台另有该项目识别支持':'，未找到独立的项目佐证')];
   totals.set(t,{amounts:new Map([[id,{seconds,reasons,confidence:match?'medium':'low',fromFile:true,file:{at,previous}}]]),issues:[]});
  }
  for(const [t,row] of totals){
   if(!row.amounts.size&&!row.issues.length)continue;
   if(!byMinute.has(t))byMinute.set(t,[]);
   byMinute.get(t).push({...row,d});
  }
 }
 const result=[],carry=new Map();
 for(const [t,rows] of [...byMinute].sort((a,b)=>a[0]-b[0])){
  const ids=new Set(rows.flatMap(r=>[...r.amounts.keys(),...r.issues.flatMap(x=>x.ids)]));
  const ranked=rows.flatMap(r=>[...r.amounts].map(([id,p])=>({...p,id,d:r.d}))).sort((a,b)=>b.seconds-a.seconds||minuteRank[b.confidence]-minuteRank[a.confidence]);
  const p=ranked[0];
  const observations=rows.flatMap(r=>[...r.issues,...r.amounts.values()].flatMap(x=>x.observations||[]));
  if(!p||rows.some(r=>r.issues.length)||ids.size>1&&(rows.length>1||ranked[1]?.seconds===p.seconds||rules.majority===false)){
   const reasons=[...rows.flatMap(r=>r.issues.map(x=>x.reason)),rows.length>1?'设备间归属不同':rules.majority===false?'未启用多数优先，请选择项目':'项目归属不明确，请选择项目'];
   if(ids.size&&details)details.set(t,{minute:true,ids:[...ids],winner:'',mixed:true,reasons,observations,notes:[reasons.at(-1)]});
   continue;
  }
  if(ids.size>1){
   p.confidence='medium';
   p.reasons.push('同一分钟多个项目，按活跃秒数最多的项目建议');
  }
  const key=JSON.stringify([p.d.id,p.id,p.confidence==='low']);
  const prior=carry.get(key);
  const usable=rules.carry!==false&&prior&&t-prior.t<=15?prior.remainder:0;
  const seconds=Math.min(60,p.seconds)+usable;
  // An already covered minute consumes its credit. Do not lend its
  // incomplete foreground seconds to another suggestion.
  if(reserved(t,p.id)&&seconds<60)carry.delete(key);
  else if(p.seconds<60)carry.set(key,{t,remainder:seconds%60,confidence:
   seconds<60&&usable&&prior.confidence==='medium'?'medium':p.confidence});
  if(seconds<60)continue;
  if(p.seconds<60){
   if(prior.confidence==='medium')p.confidence='medium';
   p.reasons.push('累计同项目的活跃余秒满一分钟');
  }
  const reasons=[...new Set(p.reasons)];
  // Optional UI provenance only. Keep timestamps before adjacent minutes merge.
  if(reviewSignals)reviewSignals.set(t,{id:p.id,signals:p.signals||[],link:p.link,file:p.file,carry:p.seconds<60,confidence:p.confidence});
  const mixedVision=!!(p.mixed||ids.size>1);
  if(mixedVision&&details){
   const notes=[];
   if(ids.size>1)notes.push('同一分钟内按前台活跃秒数选择项目');
   if(p.seconds<60)notes.push('累计同项目的活跃余秒满一分钟');
   details.set(t,{minute:true,ids:[...new Set([...ids,...observations.map(o=>o.id)])],winner:p.id,mixed:true,reasons,observations,notes});
  }
  const last=result.at(-1);
  if(last&&!last.mixedVision&&!mixedVision&&last.end===t&&last.projectId===p.id&&last.confidence===p.confidence&&last.devices[0]===p.d.name&&t%15!==0){
   last.end++;last.observedMinutes++;
   last.reasons=[...new Set([...last.reasons,...reasons])];
  }else result.push({start:t,end:t+1,projectId:p.id,confidence:p.confidence,reasons,devices:[p.d.name],observedMinutes:1,minute:true,...(mixedVision?{mixedVision}:{})});
 }
 return [...coarse.filter(s=>!quarters.has(Math.floor(s.start/15)*15)),...result].sort((a,b)=>a.start-b.start);
}
