// Group by project for reading, but keep the order of the original samples in
// the strip. A missing match says nothing about idle time or billable effort.
function spans(times,step){
 const result=[];
 for(const start of [...times].sort((a,b)=>a-b)){
  const last=result.at(-1);
  if(last?.end===start)last.end+=step;
  else result.push({start,end:start+step});
 }
 return result;
}

export function visionQuarters(activities,range){
 const quarters=new Map();
 for(const a of activities){
  if(a.start<range.start||a.start>=range.end||a.seconds<=0)continue;
  const parts=a.visionClues||[];
  const legacy=!parts.some(p=>p?.count)&&a.projectId&&a.basis?.vision>0;
  const journal=a.projectId&&a.basis?.journal>0&&a.cellSeconds;
  if(!journal&&!legacy&&!parts.some(p=>p?.count))continue;
  const start=a.start;
  let q=quarters.get(start);
  if(!q){
   q={start,samples:[],rows:new Map(),ticks:new Set(),minutes:Array.from({length:15},()=>new Set()),coarse:false};
   quarters.set(start,q);
  }
  function add(id,at,count,step){
   q.samples.push({id,start:start+at,end:start+at+step,step,count,app:a.app});
   let row=q.rows.get(id);
   if(!row){
    row={id,count:0,apps:new Set(),times:new Map()};
    q.rows.set(id,row);
   }
   row.count+=count;
   row.apps.add(a.app);
   if(!row.times.has(step))row.times.set(step,new Set());
   row.times.get(step).add(start+at);
   if(step===1)q.minutes[at].add(id);
   else q.coarse=true;
   q.ticks.add(at+step/2);
  }
  if(journal&&a.minuteSeconds)a.minuteSeconds.forEach((n,i)=>{if(n)add(a.projectId,i,0,1)});
  else if(journal)journal.forEach((n,i)=>{if(n)add(a.projectId,i*5,0,5)});
  else if(legacy)add(a.projectId,0,0,15);
  for(const [i,part] of parts.slice(0,3).entries()){
   if(!part?.count)continue;
   const samples=part.minutes||[];
   if(samples.length&&samples.reduce((n,m)=>n+m.count,0)===part.count){
    for(const m of samples)if(Number.isInteger(m.at)&&m.at>=0&&m.at<5)add(m.project,i*5+m.at,m.count,1);
   }else add(part.conflict?'':part.project,i*5,part.count,5);
  }
 }
 return [...quarters.values()].sort((a,b)=>a.start-b.start).map(q=>{
  const rows=[...q.rows.values()].map(row=>({
   id:row.id,count:row.count,apps:[...row.apps],minuteCount:row.times.get(1)?.size||0,
   ranges:[...row.times].flatMap(([step,times])=>spans(times,step)).sort((a,b)=>a.start-b.start)
  }));
  const empty=q.minutes.flatMap((ids,i)=>ids.size?[]:[q.start+i]);
  return {...q,rows,ticks:[...q.ticks].sort((a,b)=>a-b),unknown:q.coarse?[]:spans(empty,1)};
 });
}

// Merge adjoining observations only at the same precision. A gap is never work.
export function visionRuns(quarters){
 // Between captures there is no verdict. Leave that interval blank.
 const samples=quarters.flatMap(q=>q.samples).sort((a,b)=>a.start-b.start);
 const latest=new Map(),runs=[];
 for(const s of samples){
  const key=JSON.stringify([s.id,s.step]);
  let run=latest.get(key);
  if(!run||run.end<s.start){
   run={...s,apps:new Set(),intervals:new Map(),count:0};
   latest.set(key,run);runs.push(run);
  }
  run.end=Math.max(run.end,s.end);
  run.count+=s.count;
  if(s.app){
   run.apps.add(s.app);
   if(!run.intervals.has(s.app))run.intervals.set(s.app,[]);
   const list=run.intervals.get(s.app),last=list.at(-1);
   if(last&&last.end>=s.start)last.end=Math.max(last.end,s.end);
   else list.push({start:s.start,end:s.end});
  }
 }
 return runs;
}

export function visionRail(activities,range,scale,{esc,fmt,project,color,appColor,unmatched=[]}){
 const name=id=>id?project(id)?.name||'项目已移除':'识别到不同项目';
 const quarters=visionQuarters(activities,range);
 // Keep misses outside the project runs, durations and left-hand ruler.
 const misses=[...new Set(unmatched)].filter(t=>Number.isInteger(t)&&t>=range.start&&t<range.end).sort((a,b)=>a-b);
 if(!quarters.length&&!misses.length)return '';
 const colors=new Map();
 for(const app of [...new Set(quarters.flatMap(q=>q.samples.map(s=>s.app)))].filter(Boolean).sort()){
  const base=appColor?.(app)||'var(--green)';
  const palette=[base,'#b58465','#8291ac','#78977f','#ae839a','#a39761'];
  colors.set(app,palette.find(t=>![...colors.values()].includes(t))||base);
 }
 const runs=visionRuns(quarters).map(r=>{
  const label=esc(name(r.id));
  const apps=[...r.intervals];
  const meta=apps.map(([app,parts])=>`<small style="--app:${colors.get(app)}">${esc(app)} <span>${parts.map(p=>fmt(p.start)+'–'+fmt(p.end)).join('、')}</span></small>`).join('');
  const tracks=apps.length<2?'':`<div class="dt-app-tracks" aria-hidden="true">${apps.map(([app,parts],i)=>
   `<div style="--app:${colors.get(app)};--column:${i/apps.length};--spread:${i/(apps.length-1)}">${parts.map(p=>{
    const offset=100*(p.start-r.start)/(r.end-r.start),height=100*(p.end-p.start)/(r.end-r.start);
    return `<i style="top:${offset}%;height:${height}%"><span><b>${esc(app)}</b><time>${fmt(p.start)}–${fmt(p.end)}</time></span></i>`;
   }).join('')}</div>`).join('')}</div>`;
  return `<div aria-label="${fmt(r.start)}至${fmt(r.end)} ${label} ${r.step} 分钟精度" class="dt-match-row" style="--dot:${r.id?esc(color(r.id)):'var(--muted)'}" data-start="${(r.start-range.start)*scale}" data-end="${(r.end-range.start)*scale}">
   <div class="dt-match-label"><span class="dt-match-time">${fmt(r.start)}</span><i></i>
   <div><strong>${label}</strong>${meta}${r.id===''?'<small>无法确定归属</small>':''}</div></div>${tracks}
  </div>`;
 }).join('');
 const byStart=new Map(quarters.map(q=>[q.start,{...q,misses:[]}]));
 const dots=misses.filter(t=>!byStart.get(t-t%15)?.minutes[t%15].size).map(t=>`<span class="dt-unmatched" hidden aria-hidden="true" data-minute="${t}" data-y="${(t-range.start)*scale}"></span>`).join('');
 for(const minute of misses){
  const start=Math.floor(minute/15)*15;
  if(!byStart.has(start))byStart.set(start,{start,ticks:[],rows:[],misses:[]});
  byStart.get(start).misses.push(minute);
 }
 const buttons=[...byStart.values()].sort((a,b)=>a.start-b.start).map(q=>{
  const time=fmt(q.start)+'–'+fmt(q.start+15);
  const step=scale>=5?1:scale>=1.4?5:15;
  const points=[...new Set(q.ticks.map(at=>Math.floor(at/step)*step+step/2))];
  const ticks=points.map(at=>`<i data-y="${(q.start-range.start+at)*scale}" style="top:${at/15*100}%"></i>`).join('');
  const description=[q.rows.length?'项目线索，'+q.rows.map(r=>name(r.id)).join('、'):'',q.misses.length?q.misses.map(t=>fmt(t)).join('、')+' 已识别，未匹配项目':''].filter(Boolean).join('。');
  return `<button type="button" class="dt-match-tick" data-misses="${q.misses.length||''}" style="top:${(q.start-range.start)*scale}px;height:${15*scale}px" aria-label="${time} ${esc(description)}">${ticks}</button>`;
 });
 return `<div class="dt-match-rail" data-scale="${scale}" role="group" aria-label="项目线索时间刻度">${buttons.join('')}<div class="dt-match-panel dt-match-tip" hidden aria-label="窗口识别与手记线索">${runs}${dots}</div></div>`;
}

// Captions can cover a neighbouring line, but never another caption. Keep
// the bars on the time scale and stagger only the text that needs space.
function placeAppTracks(tracks,size,titleEnd,viewportTop){
 const bars=[...tracks.querySelectorAll('i')].map(bar=>{
  const start=size*parseFloat(bar.style.top)/100;
  const end=start+size*parseFloat(bar.style.height)/100;
  const left=bar.parentElement.offsetLeft,caption=bar.firstElementChild;
  return {bar,start,end,left,right:left+caption.offsetWidth,height:caption.offsetHeight};
 }).sort((a,b)=>a.start-b.start);
 const placed=[];
 let bottom=titleEnd;
 for(const item of bars){
  const {bar,start,end,left,right,height}=item;
  const top=Math.max(start,titleEnd);
  bar.style.setProperty('--title-inset',(top-start)+'px');
  const caption=bar.firstElementChild;
  caption.style.visibility=end<=viewportTop?'hidden':'';
  if(end<=viewportTop)continue;
  let y=top;
  for(const prev of placed){
   if(left<prev.right&&right>prev.left)y=Math.max(y,prev.bottom+3);
  }
  caption.style.top=(y-start)+'px';
  placed.push({left,right,bottom:y+height});
  bottom=Math.max(bottom,y+height);
 }
 return Math.max(size,bottom);
}

export function wireVisionRail(root,onOpen){
 const rail=root.querySelector('.dt-match-rail');
 if(!rail||rail.closePreview)return;
 const marks=[...rail.querySelectorAll('.dt-match-tick i')].map(mark=>({mark,y:Number(mark.dataset.y)}));
 const misses=[...rail.querySelectorAll('.dt-unmatched')].map(el=>({el,y:Number(el.dataset.y)}));
 if(!marks.length&&!misses.length)return;
 const panel=rail.querySelector('.dt-match-panel');
 const scroller=rail.closest('.dt-scroll');
 const ticks=[...rail.querySelectorAll('.dt-match-tick')];
 const guides=rail.closest('.dt-grid').querySelector('.dt-guides');
 const legend=root.querySelector('.dt-client-picker summary>span,.dt-legend-activity');
 const restingLabel=legend?.textContent;
 const grid=rail.closest('.dt-grid');
 const zoom=Math.max(1,8.4/Number(rail.dataset.scale));
 const marker=grid.querySelector('.dt-match-range')||document.createElement('div');
 marker.className='dt-match-range';grid.append(marker);
 const rows=[...panel.querySelectorAll('.dt-match-row')].map(el=>({el,start:Number(el.dataset.start),end:Number(el.dataset.end)}));
 const cursor=document.createElement('div');
 cursor.className='dt-match-cursor';
 cursor.setAttribute('aria-hidden','true');
 grid.append(cursor);
 const readout=document.createElement('span');
 readout.className='dt-match-readout';
 rail.append(readout);
 let current=null,period=null,previous=[],timer,frame,pointerY;
 function close(){
  clearTimeout(timer);cancelAnimationFrame(frame);frame=0;pointerY=null;
  current?.classList.remove('is-evidence-active');current=null;
  panel.querySelectorAll('.is-current').forEach(el=>el.classList.remove('is-current'));
  if(legend)legend.textContent=restingLabel;
  rail.classList.remove('is-expanded');panel.hidden=true;
  for(const mark of previous)mark.style.removeProperty('--proximity');
  previous=[];
 }
 rail.closePreview=close;
 function place(){
  const box=scroller.getBoundingClientRect(),rr=rail.getBoundingClientRect();
  const top=box.top+scroller.clientTop,h=scroller.clientHeight;
  const activityWidth=parseFloat(guides.style.getPropertyValue('--dt-activity-width'))||guides.clientWidth*.55;
  panel.style.top=(top-rr.top)+'px';
  panel.style.height=h+'px';
  panel.style.width=Math.min(activityWidth,guides.clientWidth,box.right-rr.right-4)+'px';
  const line=grid.querySelector('.dt-now');
  if(line){
   const left=rr.right+1-line.getBoundingClientRect().left;
   line.style.setProperty('--preview-left',left+'px');
   line.style.setProperty('--preview-right',(left+panel.offsetWidth)+'px');
  }
  const focus=period?period.start:(pointerY==null?parseFloat(current.style.top)+parseFloat(current.style.height)/2:pointerY-rr.top);
  const end=period?period.end:focus;
  // Both scales meet at the same instant. Keep the line on one grid layer
  // so fractional layout and scroll offsets cannot split its two halves.
  const at=pointerY==null?(focus+end)/2:pointerY-rr.top;
  const origin=rr.top-top+at;
  const minute=Math.max(0,Math.min(1439,Math.floor(Number(grid.dataset.start)+at/Number(rail.dataset.scale))));
  cursor.style.top=at+'px';
  readout.style.top=at+'px';
  readout.textContent=String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
  // Match the project dot's center on the expanded scale without taking a label row.
  for(const {el,y} of misses){
   const delta=(y-at)*zoom,center=origin+delta+1;
   const hidden=Math.abs(delta)>180||center<0||center>=h;
   if(el.hidden!==hidden)el.hidden=hidden;
   if(hidden)continue;
   el.style.top=center+'px';
   el.style.opacity=Math.max(.1,.42-Math.abs(delta)/480);
  }
  const leftTop=origin+(focus-at)*zoom,leftBottom=origin+(end-at)*zoom;
  panel.style.setProperty('--focus-top',leftTop+'px');
  panel.style.setProperty('--focus-height',(leftBottom-leftTop)+'px');
  const outerTop=rr.top-top+focus,outerBottom=rr.top-top+end;
  // Horizontal tangents at both joins keep even asymmetric zooms smooth.
  const join=Number.parseFloat(getComputedStyle(panel).getPropertyValue('--join-width'));
  const mid=join/2;
  panel.style.setProperty('--join',`path("M0 ${leftTop} C${mid} ${leftTop} ${mid} ${outerTop} ${join} ${outerTop} L${join} ${outerBottom} C${mid} ${outerBottom} ${mid} ${leftBottom} 0 ${leftBottom} Z")`);
  marker.style.top=focus+'px';
  marker.style.height=(end-focus)+'px';
  const left=rr.right+1-grid.getBoundingClientRect().left;
  cursor.style.left=left+'px';
  cursor.style.setProperty('--panel-width',panel.offsetWidth+'px');
  marker.style.left=(left+panel.offsetWidth)+'px';
  // Separate the fixed-scale marks from the labels. Let the focused label
  // borrow room from neighbours without stretching the time axis.
  const visible=[];
  const simultaneous=panel.querySelectorAll('.is-current').length>1;
  for(const row of rows){
   const y=origin+(row.start-at)*zoom;
   const size=(row.end-row.start)*zoom;
   const active=row.el.classList.contains('is-current');
   const shown=active||(y<h&&y+size>0&&y<origin+187&&y+size>origin-187);
   row.el.hidden=!shown;
   if(!shown)continue;
   row.el.style.setProperty('--axis-focus',(origin-y)+'px');
   row.el.style.top=y+'px';
   row.el.style.height=size+'px';
   const tracks=active&&!simultaneous&&row.el.querySelector('.dt-app-tracks');
   row.el.classList.toggle('with-lanes',!!tracks);
   visible.push({y,size,active,tracks,label:row.el.firstElementChild});
  }
  const occupied=[];
  const focused=visible.filter(x=>x.active);
  let total=focused.reduce((n,x)=>n+x.label.offsetHeight+5,0);
  let next=6;
  for(const item of focused){
   const height=item.label.offsetHeight;
   next=Math.max(next,Math.min(h-total-6,item.y-7));
   item.label.style.top=(next-item.y)+'px';
   item.label.style.opacity=1;
   const bottom=item.tracks?item.y+placeAppTracks(item.tracks,item.size,next-item.y+height+3,-item.y):next+height;
   occupied.push([next,bottom]);next+=height+5;total-=height+5;
  }
  for(const {label,y,size} of visible.filter(x=>!x.active).sort((a,b)=>Math.abs(a.y-origin)-Math.abs(b.y-origin))){
   const height=label.offsetHeight,start=y-7;
   const clear=start>=0&&start+height<=h&&!occupied.some(([a,b])=>start<b+1&&start+height>a-1);
   label.style.top=(start-y)+'px';
   label.style.opacity=clear?Math.max(.12,.84-Math.abs(start-origin)/220):0;
   if(clear)occupied.push([start,start+height]);
  }
 }
 function show(tick,y=parseFloat(tick.style.top)+parseFloat(tick.style.height)/2){
  clearTimeout(timer);
  const matches=rows.filter(r=>r.start<=y&&y<r.end);
  if(!matches.length&&!tick.dataset.misses){
   if(!current)return;
   panel.querySelectorAll('.is-current').forEach(el=>el.classList.remove('is-current'));
   period=null;place();return;
  }
  // Multiple apps can overlap. Paint their union once, behind all labels.
  period=matches.length?{start:Math.min(...matches.map(r=>r.start)),end:Math.max(...matches.map(r=>r.end))}:null;
  if(!current){
   onOpen?.();
   if(legend)legend.textContent='识别时段';
  }
  if(current!==tick)current?.classList.remove('is-evidence-active');
  current=tick;
  for(const r of rows)r.el.classList.toggle('is-current',matches.includes(r));
  current.classList.add('is-evidence-active');
  rail.classList.add('is-expanded');panel.hidden=false;
  place();
 }
 function wave(){
  frame=0;
  const y=pointerY-rail.getBoundingClientRect().top;
  const tick=ticks.find(t=>y>=parseFloat(t.style.top)&&y<parseFloat(t.style.top)+parseFloat(t.style.height));
  const nearby=tick?marks.filter(m=>m.mark.parentElement===tick):marks;
  if(!nearby.length){
   for(const mark of previous)mark.style.removeProperty('--proximity');
   previous=[];
   if(tick)return show(tick,y);
   return close();
  }
  const nearest=nearby.reduce((a,b)=>Math.abs(a.y-y)<=Math.abs(b.y-y)?a:b);
  if(!tick&&Math.abs(nearest.y-y)>5)return close();
  for(const mark of previous)mark.style.removeProperty('--proximity');
  previous=[];
  for(const item of marks){
   const distance=Math.abs(item.y-(tick?.dataset.misses?y:nearest.y));
   if(distance>40)continue;
   item.mark.style.setProperty('--proximity',Math.exp(-distance*distance/300));
   previous.push(item.mark);
  }
  show(tick||nearest.mark.parentElement,y);
 }
 rail.onpointermove=e=>{
  clearTimeout(timer);
  pointerY=e.clientY;
  if(!frame)frame=requestAnimationFrame(wave);
 };
 rail.onpointerleave=()=>{
  cancelAnimationFrame(frame);frame=0;pointerY=null;
  clearTimeout(timer);timer=setTimeout(close,100);
 };
 scroller.addEventListener('scroll',()=>{
  if(!current)return;
  if(pointerY!==null)wave();else place();
 },{passive:true});
 rail.addEventListener('focusin',e=>{
  if(ticks.includes(e.target)){pointerY=null;show(e.target)}
 });
 rail.addEventListener('focusout',e=>{if(!rail.contains(e.relatedTarget))close()});
 rail.onkeydown=e=>{
  if(e.key==='Escape')return close();
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();
  ticks[ticks.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)]?.focus();
 };
}
