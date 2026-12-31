import {removeSlices} from './suggestion-rows.js';
import {reviewRows} from './minute-review.js';

const overlaps=(a,b)=>a.start<b.end&&a.end>b.start;
export function reviewQueue(parts){
 const minutes=new Set(),starts=new Set();
 for(const b of parts)for(let m=b.start;m<b.end;m++){
  minutes.add(m);starts.add(m-m%15);
 }
 return {minutes:minutes.size,starts:[...starts].sort((a,b)=>a-b)};
}

// Resolve only this page. Evidence covered by a different assignment can be
// compared and explicitly reassigned, but is never a second billable interval.
export function reviewWindow({blocks,pending,slots,alternatives,dismissed},start,end){
 const within=b=>b.start<end&&b.end>start;
 const clip=b=>({...b,start:Math.max(start,b.start),end:Math.min(end,b.end)});
 const chosen=blocks.filter(within);
 const items=reviewRows([...chosen,...pending.filter(within)].map(clip).sort((a,b)=>a.start-b.start));
 const taken=new Map();
 function occupiedBy(id){
  if(!taken.has(id))taken.set(id,new Set());
  return taken.get(id);
 }
 function mark(b){
  if(!b.projectId)return;
  const occupied=occupiedBy(b.projectId);
  for(let t=Math.max(start,b.start);t<Math.min(end,b.end);t++)occupied.add(t);
 }
 items.forEach(mark);
 dismissed.filter(within).forEach(mark);
 function compare(b,coveredOnly){
  let run;
  const occupied=occupiedBy(b.projectId);
  for(let t=Math.max(start,b.start);t<Math.min(end,b.end);t++){
   if(occupied.has(t)||coveredOnly&&!chosen.some(c=>c.start<=t&&t<c.end))continue;
   occupied.add(t);
   if(run?.end===t)run.end++;
   else{
    run={...b,start:t,end:t+1,pending:true,review:coveredOnly?'系统推荐':b.review};
    items.push(run);
   }
  }
 }
 for(const b of slots)if(within(b))compare(b,true);
 for(const b of alternatives)if(within(b))compare(b,false);
 // An unresolved vote already has one row for each named candidate.
 return items.filter(b=>b.projectId||!items.some(x=>x.projectId&&overlaps(x,b)));
}

const strengthNames={strong:'强',medium:'中',low:'弱',mixed:'混合'};
function segmentText(b){
 const strength=b.pending&&strengthNames[b.confidence];
 const tag=strength||(b.review?'待定':'');
 const level=strength&&({strong:3,medium:2,low:1})[b.confidence];
 const ticks=level?`<i class="qr-level" style="--level:${level}" aria-hidden="true"></i>`:'';
 return `<span class="qr-segment">${tag?`<span>${tag}</span>`:''}<span>${b.end-b.start} 分</span>${ticks}</span>`;
}

// Reassign only the painted minutes. Retain both tails and their metadata.
export function reviewChange(blocks,range){
 if(!Number.isInteger(range.start)||!Number.isInteger(range.end)||range.end<=range.start||range.start<0||range.end>1440)throw Error('无效时间');
 const covered=blocks.filter(b=>overlaps(b,range)).map(b=>({...b,start:Math.max(range.start,b.start),end:Math.min(range.end,b.end)}));
 const conflicts=covered.filter(b=>b.projectId!==range.projectId);
 const next=removeSlices(blocks,covered);
 if(range.projectId)next.push({...range,id:crypto.randomUUID()});
 return {conflicts,next:next.sort((a,b)=>a.start-b.start)};
}

// Read only the observations used by the classifier. Older summaries have
// no event times, so they get a source label without inferred timestamps.
const icons={
 vision:'<rect x="2" y="3" width="16" height="12" rx="2"/><path d="M7 18h6M10 15v3M2 7h16"/>',
 journal:'<path d="M4 3h12v14H4zM7 3v14M10 7h3M10 10h2"/>',
 file:'<path d="M5 2h7l4 4v12H5zM12 2v5h4M8 10h5M8 13h4"/>',
 clock:'<circle cx="10" cy="10" r="8"/><path d="M10 5v5l3 2"/>',
 active:'<path d="M1 10h4l3-7 4 14 3-7h4"/>',
 projects:'<circle cx="5" cy="5" r="2"/><circle cx="15" cy="15" r="2"/><path d="M5 7v5q0 3 3 3h5M10 5h7M14 2l3 3-3 3"/>'
};
function diagramFor(b,{signals,notes,rows},fmt,esc){
 const node=(kind,text)=>`<span class="qr-node"><svg viewBox="0 0 20 20" aria-hidden="true">${icons[kind]}</svg><span>${esc(text)}</span></span>`;
 const arrow=(back=false)=>`<svg class="qr-arrow" viewBox="0 0 25 12" aria-hidden="true"><path d="${back?'M23 6H2l4-4M2 6l4 4':'M2 6h21l-4-4M23 6l-4 4'}"/></svg>`;
 const events=signals.flatMap(s=>s.signals);
 const files=signals.map(s=>s.file).filter(Boolean).sort((a,b)=>a.at-b.at);
 const link=signals.find(s=>s.link)?.link;
 const bridge=link||events.find(s=>s.kind==='bridge');
 const vision=events.filter(s=>s.kind==='vision');
 const apps=[...new Set(vision.map(s=>s.app))];
 const seen=vision.reduce((n,s)=>n+(s.count||0),0);
 const certainty=vision.length?Math.min(...vision.map(s=>s.certainty)):0;
 const sourceName=apps.join('、')+' · '+seen+' 次识别'+(certainty?' ≥ '+certainty+'%':'');
 const foreground=vision.length?node('vision',sourceName):
  events.some(s=>s.kind==='journal')?node('journal','手记当前项目'):node('active','前台活跃');
 if(files.length){
  const last=files.at(-1),first=files[0];
  const before=first.previous!=null&&first.previous<b.start?node('file',fmt(first.previous)+' 保存')+arrow():'';
  const when=first.at===last.at?fmt(last.at):fmt(first.at)+'–'+fmt(last.at);
  const reason=last.at>b.start?'向前回溯':vision.length?'同时段佐证':'';
  return before+foreground+arrow(true)+node('file',when+' 保存'+(reason?' · '+reason:''));
 }
 if(bridge){
  const anchor=(at,file)=>node(file?'file':'vision',fmt(at)+(file?' 保存':' 同项目'));
  return anchor(bridge.from,bridge.fromFile)+arrow()+node('active',link?link.apps.join('、')+(bridge.to==null?' · 延续':''):'连续活跃')+
   (bridge.to==null?'':arrow(true)+anchor(bridge.to,bridge.toFile));
 }
 if(events.length){
  return foreground+arrow()+(signals.some(s=>s.carry)?node('clock','累计活跃余秒满 1 分钟'):
   rows.length?node('projects','多个候选项目'):node('active','匹配活跃分钟'));
 }
 if(rows.length)return node('vision','窗口识别')+arrow()+node('projects',rows.length+' 个候选项目');
 if(b.draft)return node('clock','手动调整，确认后计入');
 if(!notes.length)return node('clock',b.pending?'暂无更多线索':'已有记录，未保留原始依据');
 const reason=notes.join(' ');
 const kind=/文件|保存/.test(reason)?'file':/手记前台/.test(reason)?'journal':/窗口|识别|次/.test(reason)?'vision':'active';
 const source={file:'文件修改',journal:'手记当前项目',vision:'窗口识别',active:'前台活动'}[kind];
 const result=/估算/.test(reason)?'旧版汇总估算':/待定|待核对|不足|手动|不明确/.test(reason)?'需要核对':/前后|相邻/.test(reason)?'前后项目一致':'当前项目线索';
 return node(kind,source)+arrow()+node('clock',result);
}

export function quarterReview({date,initial,quick,read,write,skip,focus,basisFor,fmt,label,color,esc,projectOptions,mountChoice}){
 const dialog=document.createElement('dialog');
 dialog.className='qr';
 dialog.setAttribute('aria-label','时段核对');
 document.body.append(dialog);
 dialog.onclose=()=>dialog.remove();
 let start,end,span=15,selection,model,busy=false,changed=false;
 const find=s=>dialog.querySelector(s);
 // A frame browses neighbouring time, the inbox jumps between actionable suggestions.
 const browsing=initial.browsing;
 function draw(at,prefer){
  model=read();
  start=Math.min(1440-span,Math.max(0,at));end=start+span;
  const {queue,blocks}=model;
  focus(start,end);
  const clip=b=>({...b,start:Math.max(start,b.start),end:Math.min(end,b.end)});
  const within=b=>overlaps(b,{start,end});
  const items=reviewWindow(model,start,end);
  const ids=[...new Set(items.map(b=>b.projectId||''))];
  if(!ids.length)ids.push('');
  const percent=t=>100*t/span+'%';
  const before=browsing?(start>0?Math.max(0,start-span):null):queue.starts.filter(m=>m<start).at(-1);
  const after=browsing?(end<1440?end:null):queue.starts.find(m=>m>=end);
  const navLabel=browsing?'时段':'待核对时段';
  dialog.innerHTML=`<header><strong>时段核对</strong><span>${date}</span>
   <select aria-label="待核对时段" class="qr-list"><option value="">待核对 ${queue.minutes} 分钟</option>${queue.starts.map(m=>`<option value="${m}">${fmt(m)}–${fmt(m+15)}</option>`).join('')}</select>
   <button class="quiet" data-close aria-label="关闭">×</button></header>
   <div class="qr-nav"><button class="quiet" data-prev aria-label="上一${navLabel}" ${before==null?'disabled':''}>‹</button>
   <b>${fmt(start)} – ${fmt(end)}</b><button class="quiet" data-next aria-label="下一${navLabel}" ${after==null?'disabled':''}>›</button>
   <select aria-label="核对跨度">${[15,30,60].map(n=>`<option ${n===span?'selected':''} value="${n}">${n} 分钟</option>`).join('')}</select>
   <small><i></i>待采纳　<i class="solid"></i>已计入</small></div>
   <div class="qr-chart" data-span="${span}" style="--tick:${percent(1)};--major:${percent(span===60?10:5)}">
   <div class="qr-row"><span>项目</span><div class="qr-scale">${Array.from({length:span/(span===60?10:5)+1},(_,i)=>i*(span===60?10:5)).map(m=>`<time style="left:${percent(m)}">${fmt(start+m)}</time>`).join('')}</div></div>
   ${ids.map((id,j)=>`<div class="qr-row${id?'':' is-empty'}" style="--p:${esc(color(id))}"><b title="${esc(label(id))}">${esc(id?label(id):'待分配')}</b><div class="qr-track" data-row="${j}">${items.map((b,i)=>(b.projectId||'')===id?`<button data-i="${i}" class="${b.review?'candidate':b.pending?'pending':'solid'}" aria-label="${esc(label(id))} ${fmt(b.start)}–${fmt(b.end)} ${b.review||(b.pending?'待采纳':'已计入')}${b.pending&&strengthNames[b.confidence]?' · 证据'+strengthNames[b.confidence]:''}" style="left:${percent(b.start-start)};width:${percent(b.end-b.start)};--shade:${b.review?6:({strong:32,medium:19,low:9}[b.confidence]||12)}%"><i data-edge="start"></i><i data-edge="end"></i>${segmentText(b)}</button>`:'').join('')}</div></div>`).join('')}
   </div><div class="qr-info"><div class="qr-readout"></div><div class="qr-candidates"></div>
    <details class="qr-details"><summary>详细依据</summary><div></div></details></div>
   <div class="qr-edit"><select aria-label="分配项目"></select><select aria-label="开始时间"></select>–<select aria-label="结束时间"></select></div>
   <div class="qr-alert" role="status"></div>
   <footer><button class="quiet" data-quick>逐段勾选</button><button class="quiet" data-skip>不采纳</button><button class="quiet" data-remove>取消计入</button><button class="quiet" data-all></button><button class="primary" data-save>计入</button></footer>`;
  if(items.some(b=>b.review))find('.qr-nav small').insertAdjacentHTML('beforeend','　<i class="candidate"></i>待判断');
  const classic=find('[data-quick]');
  classic.onclick=()=>{dialog.close();quick()};
  find('[data-close]').onclick=()=>dialog.close();
  find('[data-prev]').onclick=()=>draw(before);
  find('[data-next]').onclick=()=>draw(after);
  find('.qr-list').onchange=e=>{if(e.target.value)draw(+e.target.value)};
  find('.qr-nav select').onchange=e=>{span=+e.target.value;draw(start)};
  const info=find('.qr-info'),[choice,from,to]=dialog.querySelectorAll('.qr-edit select');
  const related=new Map();
  for(const id of ids){
   if(!id)continue;
   const matches=items.filter(b=>b.projectId===id);
   const recommended=matches.some(b=>b.pending&&(!b.review||b.review==='系统推荐'));
   const recorded=matches.some(b=>!b.pending);
   related.set(id,recommended?(recorded?'推荐 · 已计入':'推荐'):recorded?'已计入':'候选');
  }
  choice.innerHTML=projectOptions('');
  const picker=mountChoice(choice,related);
  picker.setAttribute('aria-label','分配项目');
  function choose(id){
   if(choice.value===(id||''))return;
   choice.value=id||'';
   choice._projectCaption();
  }
  const times=Array.from({length:span+1},(_,i)=>`<option value="${start+i}">${fmt(start+i)}</option>`);
  from.innerHTML=times.slice(0,-1).join('');to.innerHTML=times.slice(1).join('');
  const readout=find('.qr-readout'),details=find('.qr-details'),candidates=find('.qr-candidates');
  const bases=new WeakMap();
  function preview(b,hover=false){
   if(!bases.has(b))bases.set(b,b.draft?{signals:[],rows:[],notes:[],badge:''}:basisFor(b,true));
   const basis=bases.get(b),{badge,notes,rows}=basis;
   const state=b.review||(b.pending?'待采纳':b.draft?'手动选区':'已计入');
   const current=!b.pending&&!b.draft&&(notes.length||rows.length||basis.signals.length)?' · 当前线索':'';
   readout.innerHTML=`<div class="qr-caption"><time>${fmt(b.start)}–${fmt(b.end)}</time><b title="${esc(label(b.projectId))}">${esc(label(b.projectId))}</b><span>${hover?'预览 · ':''}${esc(state+current)}</span>${badge}</div>
    <div class="qr-flow">${diagramFor(b,basis,fmt,esc)}</div>`;
   // Previews show their own sources but never change the editing controls.
   candidates.inert=hover;
   details.hidden=!notes.length;
   details.querySelector('div').innerHTML=notes.map(n=>'<div>'+esc(n)+'</div>').join('');
   candidates.innerHTML=rows.join('');
   for(const el of candidates.children)el.setAttribute('aria-pressed',String(el.dataset.candidate===(hover?b.projectId:choice.value)));
   for(const el of candidates.querySelectorAll('[data-candidate]'))el.onclick=()=>{choose(el.dataset.candidate);update()};
  }
  function select(b){
   find('.qr-track .selected')?.classList.remove('selected');
   find('[data-i="'+items.indexOf(b)+'"]')?.classList.add('selected');
   selection=b;choose(b.projectId);from.value=b.start;to.value=b.end;
   preview(b);update();
  }
  const save=find('[data-save]'),remove=find('[data-remove]'),ignore=find('[data-skip]'),all=find('[data-all]'),alert=find('.qr-alert');
  const range=()=>({start:+from.value,end:+to.value,projectId:choice.value});
  const batch=model.eligible.filter(within).map(clip);
  all.textContent='采纳符合规则的 '+reviewQueue(batch).minutes+' 分钟';
  const resized=()=>!selection.pending&&!selection.draft&&(selection.start!==+from.value||selection.end!==+to.value);
  function update(){
   const r=range(),valid=r.start<r.end;
   for(const el of info.querySelectorAll('[data-candidate]'))el.setAttribute('aria-pressed',String(el.dataset.candidate===r.projectId));
   const touched=valid?blocks.filter(b=>overlaps(b,r)):[];
   const conflicts=touched.filter(b=>b.projectId!==r.projectId);
   const identical=selection.start===r.start&&selection.end===r.end&&(selection.projectId||'')===r.projectId;
   const same=!!r.projectId&&valid&&!conflicts.length&&touched.reduce((n,b)=>n+Math.min(b.end,r.end)-Math.max(b.start,r.start),0)===r.end-r.start;
   save.disabled=!valid||same&&!resized()||!r.projectId;
   save.textContent=conflicts.length?'确认改归':valid&&resized()?'保存调整':same?'已计入':valid?'计入 '+(r.end-r.start)+' 分钟':'计入';
   remove.hidden=!same||resized();ignore.hidden=!identical||!selection.pending||!!selection.review;
   all.hidden=!batch.length||!identical||!!selection.draft;
   classic.hidden=changed||!quick||start!==initial.at||span!==15||!identical||!!selection.draft;
   const changes=valid&&!identical;
   const duration=(r.end-r.start)+' 分钟';
   const tip=changes?'调整为 '+fmt(r.start)+'–'+fmt(r.end)+' · '+duration+(resized()?'，保存后替换原分段':'，确认后计入'):'拖动两端调整起止，在轨道内拖选新时段。';
   alert.textContent=!valid?'结束时间须晚于开始时间':conflicts.length?'将改归 '+conflicts.map(b=>label(b.projectId)+' '+(Math.min(b.end,r.end)-Math.max(b.start,r.start))+' 分钟').join('、'):tip;
   alert.classList.toggle('warn',!!conflicts.length||!valid);
   find('.qr-mark')?.remove();
   const track=find('[data-row="'+ids.indexOf(r.projectId)+'"]')||find('[data-row="'+ids.indexOf(selection.projectId||'')+'"]');
   find('.qr-track .altering')?.classList.remove('altering');
   dialog.querySelectorAll('.qr-track button.covered').forEach(btn=>btn.classList.remove('covered'));
   if(changes&&track)for(const btn of track.querySelectorAll('button')){
    if(overlaps(items[btn.dataset.i],r))btn.classList.add('covered');
   }
   if(changes)find('[data-i="'+items.indexOf(selection)+'"]')?.classList.add('altering');
   const count=changes&&(r.end-r.start)*15>=span*2?(r.end-r.start)+' 分':'';
   readout.querySelector('.qr-caption time').textContent=(changes?'原段 ':'')+fmt(selection.start)+'–'+fmt(selection.end);
   if(track&&valid)track.insertAdjacentHTML('beforeend',`<i class="qr-mark${changes||selection.draft?' changed':''}" style="left:${percent(r.start-start)};width:${percent(r.end-r.start)}">${count}<i data-edge="start"></i><i data-edge="end"></i></i>`);
  }
  for(const input of [choice,from,to])input.onchange=update;
  async function commit(action,prefer){
   if(busy)return;
   busy=true;dialog.inert=true;
   try{
    await action();
    const q=read().queue.starts;
    const stay=browsing||!queue.starts.some(m=>m>=start&&m<end)||q.some(m=>m>=start&&m<end);
    const target=stay?start:q.find(m=>m>=end)??q[0]??start;
    changed=true;draw(target,prefer);
   }catch(e){alert.textContent=e.message;alert.classList.add('warn')}
   finally{busy=false;dialog.inert=false}
  }
  save.onclick=()=>{
   const draft=range();
   commit(()=>write(model,[draft],false,resized()?selection:null),draft);
  };
  remove.onclick=()=>commit(()=>write(model,[{...range(),projectId:''}]));
  ignore.onclick=()=>commit(()=>skip(selection));
  all.onclick=()=>commit(()=>write(model,batch.map(({projectId,start,end})=>({projectId,start,end})),true));
  let dragging=false;
  for(const track of dialog.querySelectorAll('.qr-track')){
   let gesture;
   const projectId=ids[track.dataset.row];
   const minute=x=>Math.max(start,Math.min(end-1,start+Math.floor((x-track.getBoundingClientRect().left)*span/track.clientWidth)));
   track.onpointerdown=e=>{
    if(e.button!==0||dragging)return;
    const edge=e.target.dataset.edge,btn=e.target.closest('button'),anchor=minute(e.clientX);
    const b=btn&&items[btn.dataset.i];
    if(b)select(b);
    else if(!edge)select({draft:true,projectId,start:anchor,end:anchor+1});
    gesture={edge,anchor,x:e.clientX,initial:range(),id:e.pointerId};
    dragging=true;track.setPointerCapture(e.pointerId);
    track.classList.add('dragging');
   };
   track.onpointermove=e=>{
    if(!gesture||e.pointerId!==gesture.id)return;
    const {edge,anchor,x,initial}=gesture;
    if(!gesture.moved&&Math.abs(e.clientX-x)<3)return;
    gesture.moved=true;
    if(edge){
     const diff=Math.round((e.clientX-x)*span/track.clientWidth);
     const v=edge==='start'?Math.max(start,Math.min(initial.end-1,initial.start+diff)):
       Math.min(end,Math.max(initial.start+1,initial.end+diff));
     const input=edge==='start'?from:to;
     if(+input.value!==v){input.value=v;update()}
     return;
    }
    const m=minute(e.clientX),lo=Math.min(anchor,m),hi=Math.max(anchor,m)+1;
    if(selection.draft&&selection.start===lo&&selection.end===hi)return;
    select({draft:true,projectId,start:lo,end:hi});
   };
   track.onpointercancel=()=>{
    if(gesture?.edge){from.value=gesture.initial.start;to.value=gesture.initial.end;update()}
   };
   track.onlostpointercapture=()=>{gesture=null;dragging=false;track.classList.remove('dragging')};
   for(const btn of track.querySelectorAll('button')){
    const b=items[btn.dataset.i];
    btn.onclick=e=>{if(!e.detail)select(b)};
    btn.onpointerenter=btn.onfocus=()=>{if(!dragging&&b!==selection)preview(b,true)};
    btn.onpointerleave=btn.onblur=()=>{if(!dragging&&b!==selection){preview(selection);update()}};
   }
  }
  select(items.find(b=>prefer&&overlaps(b,prefer)&&b.projectId===prefer.projectId)||items.find(b=>b.pending&&model.eligible.some(r=>r.projectId===b.projectId&&overlaps(b,r)))||items.find(b=>b.pending)||items[0]||{draft:true,start,end,projectId:''});
 }
 draw(initial.at,initial.part);
 dialog.showModal();
 // The diagram and candidate list may differ in height. Anchor the chart
 // during hover and drag instead of letting browser centering move it.
 dialog.style.setProperty('--qr-top',Math.max(12,(innerHeight-dialog.offsetHeight)/2)+'px');
}
