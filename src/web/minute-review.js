// Compact only adjacent slices with the same status. A summary may group
// separate runs, but editing always refers back to a real interval.
export function reviewRows(items){
 const rows=[];
 for(const b of items){
  const last=rows.at(-1);
  if(last&&!b.review&&!last.review&&last.end===b.start&&last.projectId===b.projectId&&
   !!last.pending===!!b.pending&&!!last.dismissed===!!b.dismissed&&last.confidence===b.confidence&&
   !last.estimated&&!b.estimated&&!last.continuityBasis&&!b.continuityBasis&&!last.mixedVision&&!b.mixedVision){
   last.end=b.end;
   last.reasons=[...new Set([...(last.reasons||[]),...(b.reasons||[])])];
  }else rows.push({...b});
 }
 return rows;
}

const parseTime=value=>{
 const m=/^(\d{1,2})[:：]([0-5]\d)$/.exec(value.trim());
 return m?Number(m[1])*60+Number(m[2]):-1;
};

// Keep one scale across all projects, even for the five-minute entry point.
// The handles edit a draft. Only submitting the form touches the allocation.
function editRange(line,rail,segment,b,options){
 const {fmt,frame,selected,save,choicesFor,place}=options;
 const {displayStart:start,displayEnd:end}=frame;
 const form=document.createElement('form');
 const clock=(name,value)=>'<span class="dt-minute-clock">'+
  '<button type="button" aria-label="'+name+'提前一分钟">−</button>'+
  '<input aria-label="'+name+'" value="'+fmt(value)+'" maxlength="5">'+
  '<button type="button" aria-label="'+name+'推后一分钟">+</button></span>';
 form.className='dt-minute-form';
 form.innerHTML='<div>'+clock('开始时间',b.start)+'<span>–</span>'+clock('结束时间',b.end)+'</div>'+
  '<span class="dt-minute-choice"><select aria-label="分配项目">'+choicesFor(b)+'</select><span aria-hidden="true"></span></span>'+
  '<button type="submit">'+(selected(b)?'保存修改':'计入')+'</button><small role="alert"></small>';
 line.append(form);
 const choice=form.querySelector('select');
 const caption=choice.nextElementSibling;
 const candidates=line.querySelectorAll('[data-candidate]');
 choice.onchange=()=>{
  caption.textContent=choice.selectedOptions[0]?.text||'';caption.title=caption.textContent;
  for(const el of candidates)el.setAttribute('aria-pressed',String(el.dataset.candidate===choice.value));
 };
 choice.onchange();
 const fields=[...form.querySelectorAll('input')],error=form.querySelector('small');
 const values=()=>fields.map(f=>parseTime(f.value));
 const offset=t=>Math.max(0,Math.min(100,(t-start)*100/(end-start)))+'%';
 const time=line.querySelector('time'),minutes=line.querySelector('small'),status=line.querySelector('.dt-minute-status');
 const original=[time.textContent,minutes.textContent,status.textContent];
 const draft=document.createElement('div');
 draft.className='dt-minute-draft';
 rail.append(draft);
 segment.classList.add('editing');
 const handles=fields.map((field,i)=>{
  const handle=document.createElement('span');
  handle.setAttribute('aria-hidden','true');
  draft.append(handle);
  const step=n=>{
   const t=values()[i];
   adjust(i,(t<0?(i?b.end:b.start):t)+n);
  };
  field.previousElementSibling.onclick=()=>step(-1);
  field.nextElementSibling.onclick=()=>step(1);
  field.onkeydown=e=>{
   if(['ArrowUp','ArrowDown'].includes(e.key)){
    e.preventDefault();step(e.key==='ArrowUp'?1:-1);
   }
  };
  field.oninput=draw;
  handle.onpointerdown=e=>{
   if(e.button!==0)return;
   e.preventDefault();
   const rect=rail.getBoundingClientRect(),initial=values()[i],x=e.clientX;
   handle.setPointerCapture(e.pointerId);
   handle.onpointermove=event=>{
    const dt=Math.round((event.clientX-x)*(end-start)/rect.width);
    adjust(i,Math.max(start,Math.min(end,initial+dt)));
   };
   handle.onlostpointercapture=()=>{handle.onpointermove=null};
  };
  return handle;
 });
 function adjust(i,t){
  const [a,z]=values();
  const lo=i?Math.max(1,a+1):0,hi=i?1440:z>0?z-1:1439;
  fields[i].value=fmt(Math.max(lo,Math.min(hi,t)));
  draw();
 }
 function draw(){
  const [a,z]=values();
  error.textContent='';
  const valid=a>=0&&z<=1440&&a<z;
  time.textContent=valid?fmt(a)+'–'+fmt(z):original[0];
  minutes.textContent=valid?(z-a)+' 分钟':'–';
  status.textContent='调整中';
  draft.hidden=!valid||a>=end||z<=start;
  draft.style.left=offset(a);
  draft.style.right='calc(100% - '+offset(z)+')';
  handles[0].hidden=a<start;
  handles[1].hidden=z>end;
  form.querySelector('button[type=submit]').textContent=(selected(b)?'保存':'计入')+(valid?' '+(z-a)+' 分':'');
 }
 form.onsubmit=e=>{
  e.preventDefault();
  const [start,end]=values();
  const message=save(b,{start,end,projectId:choice.value});
  if(message){error.textContent=message;place()}
 };
 draw();place();
 if(!b.projectId)choice.focus({preventScroll:true});
 else form.querySelector('button[type=submit]').focus({preventScroll:true});
 form.scrollIntoView({block:'nearest'});
 return ()=>{
  [time.textContent,minutes.textContent,status.textContent]=original;
  for(const el of candidates)el.setAttribute('aria-pressed',String(el.dataset.candidate===b.projectId));
  draft.remove();form.remove();segment.classList.remove('editing');
 };
}

export function compactReview(panel,items,options){
 const {esc,label,color,fmt,place,selected,frame,basisFor}=options;
 const list=panel.querySelector('.dt-breakdown'),groups=new Map(),refresh=[];
 const {displayStart:start,displayEnd:end}=frame;
 let closeEditor=null;
 for(const [i,b] of items.entries()){
  const id=b.projectId||'';
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(i);
 }
 for(const [id,indices] of groups){
  const section=document.createElement('section');
  section.className='dt-minute-project';
  section.style.setProperty('--project-color',color(id));
  const name=id?label(id):items[indices[0]].review?'待确认项目':'待分配';
  section.innerHTML='<div class="dt-minute-heading"><b title="'+esc(name)+'">'+esc(name)+'</b><small></small></div>'+
   '<div class="dt-minute-rail" role="group" aria-label="'+esc(name)+' 时间分布"></div>';
  list.append(section);
  const caption=section.querySelector('small'),rail=section.querySelector('.dt-minute-rail');
  rail.style.setProperty('--step',500/(end-start)+'%');
  const count=indices.length;
  const segments=[],lines=[];
  const nav=document.createElement('span');
  nav.className='dt-minute-nav';
  if(count>1)caption.before(nav);
  let active=0;
  function show(n,edit=false){
   closeEditor?.();
   active=(n+count)%count;
   lines.forEach((line,j)=>{
    line.hidden=j!==active;
    segments[j].setAttribute('aria-pressed',String(j===active));

   });
   if(count>1)nav.childNodes[1].textContent=(active+1)+'/'+count;
   if(edit)lines[active].querySelector('.dt-minute-edit').click();
   else if(panel.dataset.ready)place();
  }
  const total=indices.reduce((sum,i)=>sum+items[i].end-items[i].start,0);
  refresh.push(()=>{
   const used=indices.reduce((sum,i)=>sum+(selected(items[i])?items[i].end-items[i].start:0),0);
   const checks=indices.filter(i=>items[i].review&&!selected(items[i])).length;
   caption.textContent=count>1?(checks?checks+' 段待核对':used?'已选 '+used+' / '+total+' 分钟':count+' 段 · '+total+' 分钟'):'';
  });
  for(const [j,i] of indices.entries()){
   const b=items[i],time=fmt(b.start)+'–'+fmt(b.end);
   const segment=document.createElement('button');
   segment.type='button';segment.title=time+' · 调整时段';
   segment.setAttribute('aria-label',name+' '+segment.title);
   segment.style.left=(b.start-start)*100/(end-start)+'%';
   segment.style.width=(b.end-b.start)*100/(end-start)+'%';
   segment.onclick=()=>show(j,true);
   rail.append(segment);segments.push(segment);
   const line=document.createElement('div'),notes=basisFor(b);
   line.className='dt-minute-line';
   line.innerHTML='<div class="dt-group-segment"><span><time>'+time+'</time>'+
    '<small>'+(b.end-b.start)+' 分钟</small></span>'+
    '<input type="checkbox" aria-label="计入 '+esc(name)+' '+time+'" data-frame-part="'+i+'"></div>'+
    '<button type="button" class="quiet dt-minute-edit" aria-label="'+time+' 调整时间和项目" aria-expanded="false">调整</button>';
   section.append(line);lines.push(line);
   const check=line.querySelector('input'),toggle=line.querySelector('.dt-minute-edit');
   const info=line.querySelector('time').parentElement;
   const status=document.createElement('span');
   status.className='dt-minute-status';
   info.querySelector('small').before(status);
   if(notes){
    const body=document.createElement('div');
    body.className='dt-minute-reasons';body.innerHTML=notes;
    line.append(body);
    for(const button of body.querySelectorAll('[data-candidate]')){
     button.onclick=()=>{
      if(!line.querySelector('form'))toggle.click();
      const select=line.querySelector('select');
      select.value=button.dataset.candidate;
      select.onchange();
     };
    }
   }
   if(count>1&&j===0){
    nav.innerHTML='<button type="button" aria-label="上一段">‹</button>'+(j+1)+'/'+count+'<button type="button" aria-label="下一段">›</button>';
    nav.firstChild.onclick=()=>show(active-1);
    nav.lastChild.onclick=()=>show(active+1);
   }
   const pending=b.dismissed?'已忽略':b.review?(id?'仅供参考':'待选项目'):b.pending?'待采纳':'未计入';
   refresh.push(()=>{
    const on=selected(b);
    check.checked=on;check.disabled=!on&&!id;
    if(!line.querySelector('form'))status.textContent=on?'已计入':pending;
    status.classList.toggle('needs-check',!!b.review&&!on);
    segment.dataset.state=on?'selected':b.dismissed?'ignored':b.review?'review':'pending';
   });
   check.addEventListener('change',()=>closeEditor?.());
   toggle.onclick=()=>{
    const closing=toggle.getAttribute('aria-expanded')==='true';
    closeEditor?.();
    if(closing)return;
    toggle.setAttribute('aria-expanded','true');
    toggle.textContent='取消';
    check.disabled=true;panel.dataset.editing='true';
    const remove=editRange(line,rail,segment,b,options);
    closeEditor=()=>{
     remove();closeEditor=null;delete panel.dataset.editing;
     toggle.setAttribute('aria-expanded','false');
     toggle.textContent='调整';check.disabled=!id&&!selected(b);place();
    };
   };
  }
  const first=indices.findIndex(i=>items[i].pending&&!items[i].dismissed&&!selected(items[i]));
  show(Math.max(0,first));
 }
 panel.dataset.ready='true';
 return ()=>refresh.forEach(fn=>fn());
}
