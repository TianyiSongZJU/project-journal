// Match counts describe observations, not elapsed time. Use one vote per
// covered minute and cap the attributed time at the observed app total.
export function projectDistribution(run){
 const totals=new Map(),minutes=[];
 const add=(id,seconds)=>{if(seconds>0)totals.set(id,(totals.get(id)||0)+seconds)};
 let hasData=false;
 for(const slot of run.slots){
  if(slot.measured){
   let assigned=0;
   for(let i=0;i<15;i++){
    const ids=new Set();
    for(const a of slot.measured){
     const seconds=a.minuteSeconds[i];
     if(!seconds)continue;
     const marks=a.visionClues?.[Math.floor(i/5)]?.minutes||[];
     const matches=new Set(marks.filter(m=>m.at===i%5).map(m=>m.project));
     const id=a.basis?.journal?a.projectId:matches.size===1?[...matches][0]:'';
     if(!id)continue;
     ids.add(id);
     const amount=Math.min(seconds,slot.seconds-assigned);
     add(id,amount);assigned+=amount;
    }
    if(ids.size)hasData=true;
    minutes.push(ids.size===1?[...ids][0]:ids.size?'':null);
   }
   add('',slot.seconds-assigned);
   continue;
  }
  const cells=Array.from({length:15},()=>new Set());
  const clues=slot.clues||[];
  const mark=(at,id)=>cells[at]?.add(id||'');
  for(const c of clues){
   const offset=c.at-slot.at;
   if(c.minutes?.length&&c.minutes.reduce((n,m)=>n+m.count,0)===c.count){
    for(const m of c.minutes)if(m.at>=0&&m.at<5)mark(offset+m.at,m.project);
   }else for(let i=0;i<5;i++)mark(offset+i,c.conflict?'':c.project);
  }
  const fallback=!clues.length&&slot.vision?.length;
  if(fallback)for(const item of slot.vision)cells.forEach(set=>set.add(item.projectId));
  const covered=cells.filter(set=>set.size).length;
  const seconds=fallback?Math.min(slot.seconds,slot.vision.reduce((n,x)=>n+x.seconds,0)):slot.seconds;
  const share=covered?Math.min(60,seconds/covered):0;
  let assigned=0;
  for(const set of cells){
   const id=set.size===1?[...set][0]:set.size?'':null;
   minutes.push(id);
   if(id){add(id,share);assigned+=share}
  }
  if(covered)hasData=true;
  if(slot.seconds-assigned>.001)add('',slot.seconds-assigned);
 }
 const spans=[];
 minutes.forEach((id,i)=>{
  const last=spans.at(-1);
  if(last&&last.id===id)last.end++;
  else spans.push({id,start:run.start+i,end:run.start+i+1});
 });
 return {hasData,spans,totals:[...totals].sort(([a,x],[b,y])=>!a-!b||y-x)};
}

// Largest remainders keep the displayed minutes consistent with the total.
export function roundedMinutes(totals){
 const result=totals.map(([,s])=>Math.floor(s/60));
 const extra=Math.round(totals.reduce((sum,[,s])=>sum+s,0)/60)-result.reduce((a,b)=>a+b,0);
 const order=totals.map(([,s],i)=>({i,remainder:s%60})).sort((a,b)=>b.remainder-a.remainder);
 for(const {i} of order.slice(0,extra))result[i]++;
 return result;
}

export function distributionHTML(run,{esc,fmt,project,color}){
 const {hasData,spans,totals}=projectDistribution(run);
 if(!hasData)return '';
 const label=id=>id?project(id)?.name||'项目已移除':id===null?'无匹配数据':'未确定';
 const ink=id=>id?esc(color(id)):id===null?'transparent':'var(--muted)';
 const bars=spans.map(s=>`<i style="flex:${s.end-s.start};background:${ink(s.id)}" title="${fmt(s.start)}–${fmt(s.end)} ${esc(label(s.id))}"></i>`).join('');
 const amounts=roundedMinutes(totals);
 const rows=totals.map(([id],i)=>`<div class="dt-evidence-row"><i style="background:${ink(id)}"></i><span>${esc(label(id))}</span><b>${amounts[i]||'&lt;1'} 分钟</b></div>`).join('');
 return `<section class="dt-distribution"><strong>预估项目时间</strong><div class="dt-distribution-track">${bars}</div>${rows}<small>仅显示线索对应的前台时间，未计入工时</small></section>`;
}
