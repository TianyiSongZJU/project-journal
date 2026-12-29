// Compact only adjacent slices with the same status. A summary may group
// separate runs, but editing always refers back to a real interval.
export function reviewRows(items){
 const rows=[];
 for(const b of items){
  const last=rows.at(-1);
  if(last&&!b.review&&!last.review&&last.end===b.start&&last.projectId===b.projectId&&
   !!last.pending===!!b.pending&&!!last.dismissed===!!b.dismissed&&last.confidence===b.confidence&&
   !last.continuityBasis&&!b.continuityBasis&&!last.mixedVision&&!b.mixedVision){
   last.end=b.end;
   last.reasons=[...new Set([...(last.reasons||[]),...(b.reasons||[])])];
  }else rows.push({...b});
 }
 return rows;
}

export function compactReview(panel,items,{esc,label,color,fmt,projectOptions,save,selected,place}){
 const list=panel.querySelector('.dt-breakdown');
 const rows=[...list.children],groups=new Map();
 const grouped=items.length>3;
 for(const [i,b] of items.entries()){
  const row=rows[i];
  if(b.review)continue;
  const id=b.projectId;
  row.querySelector('b').title=label(id);
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(i);
  const wrapper=document.createElement('div');
  wrapper.className='dt-minute-line';
  row.replaceWith(wrapper);
  wrapper.append(row);
  const notes=[...row.querySelectorAll('.dt-vote-basis')];
  if(notes.length){
   const evidence=document.createElement('details');
   evidence.className='dt-minute-reasons';evidence.open=!grouped&&items.length<=2;
   evidence.innerHTML='<summary>查看依据</summary>';
   evidence.append(...notes);evidence.ontoggle=place;
   wrapper.append(evidence);
  }
  const toggle=document.createElement('button');
  toggle.type='button';toggle.className='quiet dt-minute-edit';
  toggle.setAttribute('aria-label',fmt(b.start)+' 调整时间和项目');
  toggle.setAttribute('aria-expanded','false');
  toggle.textContent='调整';
  wrapper.insertBefore(toggle,row.nextSibling);
  toggle.onclick=()=>{
   const previous=wrapper.querySelector('form');
   if(previous){previous.remove();toggle.setAttribute('aria-expanded','false');return}
   toggle.setAttribute('aria-expanded','true');
   const form=document.createElement('form');
   form.className='dt-minute-form';
   form.innerHTML='<span class="dt-minute-choice"><select aria-label="分配项目">'+projectOptions(id)+'</select><span aria-hidden="true"></span></span>'+
    '<div><input aria-label="开始时间" value="'+fmt(b.start)+'" maxlength="5"><span>–</span>'+
    '<input aria-label="结束时间" value="'+fmt(b.end)+'" maxlength="5">'+
    '<button type="submit">'+(selected(b)?'保存修改':'调整并计入')+'</button></div><small role="alert"></small>';
   wrapper.append(form);
   // WebKit may clip the last glyph of a native select. Keep its menu,
   // keyboard and focus handling, and let a regular text node ellipsize.
   const choice=form.querySelector('select');
   const caption=choice.nextElementSibling;
   const showChoice=()=>{caption.textContent=choice.selectedOptions[0]?.text||''};
   choice.onchange=showChoice;
   showChoice();
   const [from,to]=form.querySelectorAll('input');
   const parse=value=>{
    const m=/^(\d{1,2})[:：]([0-5]\d)$/.exec(value.trim());
    return m?Number(m[1])*60+Number(m[2]):-1;
   };
   form.onsubmit=e=>{
    e.preventDefault();
    const message=save(b,{start:parse(from.value),end:parse(to.value),projectId:choice.value});
    if(message)form.querySelector('small').textContent=message;
   };
   place();from.focus();from.select();
  };
 }
 if(!grouped||!groups.size)return ()=>{};
 panel.classList.add('is-summarized');
 const counts=[],summary=document.createDocumentFragment();
 const amount=ids=>ids.reduce((n,i)=>n+items[i].end-items[i].start,0);
 const max=Math.max(...[...groups.values()].map(amount));
 for(const [id,indices] of [...groups].sort((a,b)=>amount(b[1])-amount(a[1]))){
  const section=document.createElement('details');
  section.className='dt-minute-project';
  section.style.setProperty('--project-color',color(id));
  section.style.setProperty('--share',amount(indices)/max*100+'%');
  section.innerHTML='<summary><b title="'+esc(label(id))+'">'+esc(label(id))+'</b>'+
   '<small></small><strong>'+amount(indices)+' 分钟</strong><i></i></summary>';
  const small=section.querySelector('small');
  counts.push(()=>{
   const selectedMinutes=amount(indices.filter(i=>selected(items[i])));
   small.textContent=selectedMinutes===amount(indices)?'已选':selectedMinutes?'已选 '+selectedMinutes+' 分':indices.length+' 段';
  });
  for(const i of indices)section.append(rows[i].parentElement);
  section.ontoggle=place;
  summary.append(section);
 }
 list.prepend(summary);
 return ()=>counts.forEach(f=>f());
}
