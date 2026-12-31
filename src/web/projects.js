import {toolbarIcon} from './toolbar-icons.js';
import {uiPreferences} from './ui-preferences.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const projectGroup=p=>p?.group?.trim()||'';
export const projectLabel=p=>p?(projectGroup(p)?projectGroup(p)+' / ':'')+p.name:'选择项目';
export const groupBadge=p=>projectGroup(p)?`<small class="project-group-badge">${esc(projectGroup(p))}</small>`:'';
export function projectGroups(projects,order=[]){return [...new Set([...order,...projects.map(projectGroup)])].filter(Boolean).concat(projects.some(p=>!projectGroup(p))?['']:[])}
export function projectOptionHTML(projects,order=[]){return projectGroups(projects,order).map(group=>{const list=projects.filter(p=>projectGroup(p)===group);return list.length?`<optgroup label="${esc(group||'未分组')}">${list.map(p=>`<option value="${esc(p.id)}">${esc(projectLabel(p))}${p.completed?'（已完成）':''}</option>`).join('')}</optgroup>`:''}).join('')}
function searchLabel(terms){
 if(!terms.length)return esc;
 const pattern=[...new Set(terms)].sort((a,b)=>b.length-a.length).map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
 const hits=new RegExp('('+pattern+')','giu');
 return text=>text.split(hits).map((part,i)=>i%2?'<mark>'+esc(part)+'</mark>':esc(part)).join('');
}
let resultListId=0;
export function mountProjectList(target,projects,{row,bind=()=>{},groups=[],pinnedIds=null,pinnedLabel='',selection=null,manualOrder=false,placeholder='搜索项目或分组…',searchId=''}={}){
 const preferenceKey=target.dataset.uiScope||target.id||'project-picker';
 let ui=target._projectList;if(!ui){ui={query:'',searchCollapsed:false,...uiPreferences.list(preferenceKey)};target._projectList=ui;target.innerHTML=`<div class="project-search-wrap"><div class="project-search-field"><input type="search" class="project-search" ${searchId?`id="${searchId}"`:''} placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off"><div class="project-list-layout-toggles"><button type="button" class="quiet project-list-status-toggle" aria-pressed="true" title="按完成状态分区">按完成</button><button type="button" class="quiet project-list-group-toggle active" aria-pressed="true">按分组</button><button type="button" class="quiet project-list-recent-toggle" aria-label="最近修改的项目优先" title="最近修改的项目优先">${toolbarIcon('clock')}</button></div></div></div><div class="project-results"></div>`}
 Object.assign(ui,uiPreferences.list(preferenceKey));const persist=()=>uiPreferences.saveList(preferenceKey,ui);
 const input=target.querySelector('.project-search'),results=target.querySelector('.project-results');input.value=ui.query;
 let pointed=null;
 const clearPoint=()=>{pointed?.classList.remove('keyboard-target');pointed=null;input.removeAttribute('aria-activedescendant')};
 input.onblur=clearPoint;
 input.onkeydown=e=>{
  if(e.isComposing||e.keyCode===229||e.altKey||e.metaKey||e.ctrlKey)return;
  if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  const rows=[...results.querySelectorAll('[data-picker-id],[data-select-project],.project-filter-row')].filter(el=>el.getClientRects().length);
  if(!rows.length)return;
  if(e.key==='Enter'){(rows.includes(pointed)?pointed:rows[0]).click();return}
  const index=rows.indexOf(pointed),delta=e.key==='ArrowDown'?1:-1;
  clearPoint();
  const next=index<0?(delta>0?0:rows.length-1):Math.max(0,Math.min(rows.length-1,index+delta));
  pointed=rows[next];pointed.classList.add('keyboard-target');
  pointed.id||='project-result-'+listId+'-'+next;
  input.setAttribute('aria-activedescendant',pointed.id);
  pointed.scrollIntoView({block:'nearest',inline:'nearest'});
 };
 const listId=results.id||='project-results-'+(++resultListId);
 input.setAttribute('aria-controls',listId);
 // Recent is a display override. Keep the normal layout and its folds intact.
 const inRecent=()=>ui.recent&&!manualOrder;
 const toggles=[
  ['byCompletion',target.querySelector('.project-list-status-toggle')],
  ['grouped',target.querySelector('.project-list-group-toggle')],
  ['recent',target.querySelector('.project-list-recent-toggle')]
 ];
 function draw(){
  clearPoint();
  const flat=inRecent();
  for(const [key,button] of toggles){
   const active=key==='recent'?flat:!flat&&ui[key];
   button.setAttribute('aria-pressed',String(active));
   button.classList.toggle('active',active);
   if(key==='recent')button.title=manualOrder?'手动调整顺序时暂停最近排序':flat?'恢复之前的排列方式':'最近修改优先，平铺显示全部项目';
  }
  // Unmodified projects retain their existing order after dated projects.
  const modified=new Map();
  if(flat)for(const p of projects)modified.set(p.id,Date.parse(p.updatedAt)||0);
  const selectableGroups=new Map();const terms=ui.query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean),matches=projects.filter(p=>terms.every(t=>(projectLabel(p)).toLocaleLowerCase().includes(t)));
  const label=searchLabel(terms);
  const direct=new Set(terms.length?matches.filter(p=>terms.every(t=>p.name.toLocaleLowerCase().includes(t))):[]);
  if(!manualOrder&&(terms.length||flat)){
   matches.sort((a,b)=>Number(direct.has(b))-Number(direct.has(a))||(flat?modified.get(b.id)-modified.get(a.id):0));
  }
  const renderRow=(p,peers)=>row(p,{peers,label,dim:flat&&p.completed});
  function orderedGroups(list){
   const names=projectGroups(list,groups);
   if(!manualOrder&&direct.size){
    const first=new Set(list.filter(p=>direct.has(p)).map(projectGroup));
    names.sort((a,b)=>Number(first.has(b))-Number(first.has(a)));
   }
   return names;
  }
  const ids=pinnedIds?.();
  const pinned=ids?.size?matches.filter(p=>ids.has(p.id)):[];
  const remaining=pinned.length?matches.filter(p=>!ids.has(p.id)):matches;
  const top=pinned.length?`<div class="project-pinned" role="group" aria-label="${esc(pinnedLabel||'当日已有时间记录')}">${pinnedLabel?'<div class="project-pinned-label">'+esc(pinnedLabel)+'</div>':''}${pinned.map(p=>renderRow(p,pinned)).join('')}</div>`:'';
  const active=remaining.filter(p=>!p.completed),done=remaining.filter(p=>p.completed);
  const sections=list=>flat||!ui.grouped?list.map(p=>renderRow(p,list)).join(''):orderedGroups(list).map(group=>{const items=list.filter(p=>projectGroup(p)===group);if(!items.length)return '';const completed=ui.byCompletion&&!!items[0].completed,key=selection?JSON.stringify([ui.byCompletion?completed:null,group]):group,expanded=!ui.folded.has(key)||!!terms.length;
 let heading=`<button type="button" class="project-group-heading" data-fold-group="${esc(group)}" data-fold-key="${esc(key)}" aria-expanded="${expanded}"><span class="group-chevron">${expanded?'⌄':'›'}</span><span>${label(group||'未分组')}</span><small>${items.length}</small></button>`;
 if(selection){selectableGroups.set(key,items);const count=items.filter(p=>selection.has(p.id)).length;heading=`<div class="project-group-heading selectable-group"><button type="button" class="project-group-fold" data-fold-group="${esc(group)}" data-fold-key="${esc(key)}" aria-expanded="${expanded}" aria-label="${expanded?'收起':'展开'}${completed?'已完成的':''}${esc(group||'未分组')}"><span class="group-chevron">${expanded?'⌄':'›'}</span></button><label class="project-group-select"><input type="checkbox" data-select-project-group="${esc(key)}" ${count===items.length?'checked':''} data-mixed="${count>0&&count<items.length}" aria-label="选择${completed?'已完成的':''}${esc(group||'未分组')}分组"><span>${label(group||'未分组')}</span><small>${items.length}</small></label></div>`}
 return `<section class="project-group-section">${heading}<div class="project-group-items" ${expanded?'':'hidden'}>${items.map(p=>renderRow(p,items)).join('')}</div></section>`}).join('');const expanded=ui.query.trim()?!ui.searchCollapsed:ui.completed;results.innerHTML=top+(!flat&&ui.byCompletion?sections(active)+(done.length?`<button type="button" class="project-completed-toggle" aria-expanded="${expanded}"><span>${expanded?'⌄':'›'}</span>已完成<small>${done.length}</small></button><div class="project-completed-results" ${expanded?'':'hidden'}>${sections(done)}</div>`:''):sections(remaining))+(!matches.length?'<p class="project-no-results">没有匹配的项目</p>':'');const toggle=results.querySelector('.project-completed-toggle');if(toggle)toggle.onclick=e=>{e.preventDefault();const expanded=toggle.getAttribute('aria-expanded')!=='true';if(ui.query.trim())ui.searchCollapsed=!expanded;else ui.completed=expanded;persist();toggle.setAttribute('aria-expanded',String(expanded));toggle.firstElementChild.textContent=expanded?'⌄':'›';toggle.nextElementSibling.hidden=!expanded};results.querySelectorAll('[data-fold-group]').forEach(b=>b.onclick=e=>{e.preventDefault();const group=b.dataset.foldKey??b.dataset.foldGroup,expanded=b.getAttribute('aria-expanded')!=='true';if(expanded)ui.folded.delete(group);else ui.folded.add(group);persist();b.setAttribute('aria-expanded',String(expanded));b.querySelector('.group-chevron').textContent=expanded?'⌄':'›';b.closest('.project-group-section').querySelector(':scope>.project-group-items').hidden=!expanded});results.querySelectorAll('[data-select-project-group]').forEach(input=>{input.indeterminate=input.dataset.mixed==='true';input.onchange=()=>selection.toggle(selectableGroups.get(input.dataset.selectProjectGroup))});if(target.closest('.shared-project-picker'))results.querySelectorAll('[data-fold-group],.project-completed-toggle').forEach(b=>b.onmousedown=e=>e.preventDefault());bind(results)}
 for(const [key,button] of toggles){
  button.disabled=key==='recent'&&manualOrder;
  button.onmousedown=e=>e.preventDefault();
  button.onclick=e=>{
   e.preventDefault();e.stopPropagation();
   const scroller=target.closest('#filter-options,aside')||target;
   const returning=key==='recent'&&inRecent();
   if(key==='recent'&&!returning)ui.beforeRecent={query:ui.query,top:scroller.scrollTop,list:results.scrollTop,menu:target.scrollTop};
   if(inRecent()&&key!=='recent'){
    ui.recent=false;
    ui.byCompletion=key==='byCompletion';
    ui.grouped=key==='grouped';
   }else ui[key]=!ui[key];
   persist();draw();
   const saved=returning&&ui.beforeRecent?.query===ui.query?ui.beforeRecent:null;
   scroller.scrollTop=saved?.top||0;
   target.scrollTop=saved?.menu||0;
   results.scrollTop=saved?.list||0;
   if(!inRecent())delete ui.beforeRecent;
  };
 }
 input.oninput=()=>{ui.query=input.value;ui.searchCollapsed=false;draw();results.scrollTop=target.scrollTop=0};
 ui.pinnedIds=pinnedIds;
 ui.refresh=draw;
 draw();return ui;
}
export function mountProjectSelect(select,projects,{groups=[],pinnedIds=null,pinnedLabel='',entryFor=()=>null,entryLabel=e=>e?.kind==='hours'?e.hours+'h':e?.kind||''}={}){
 let picker=select._projectPicker;if(!picker){picker=document.createElement('details');picker.className='project-picker shared-project-picker';picker.id=select.id?select.id.replace(/-project$/,'')+'-picker':'';picker.innerHTML='<summary></summary><div class="project-picker-menu"></div>';select.hidden=true;select.after(picker);select._projectPicker=picker;select.addEventListener('change',()=>select._projectCaption?.());picker.addEventListener('toggle',()=>{const menu=picker.querySelector('.project-picker-menu');if(!picker.open){delete menu.dataset.positioned;if(typeof menu.hidePopover==='function'&&menu.matches(':popover-open'))menu.hidePopover();return}const place=()=>{if(!picker.open||!picker.isConnected)return;const r=picker.querySelector('summary').getBoundingClientRect(),gap=6,pad=12,vh=window.visualViewport?.height||innerHeight,vw=window.visualViewport?.width||innerWidth,aboveSpace=Math.max(0,r.top-pad-gap),belowSpace=Math.max(0,vh-r.bottom-pad-gap),above=belowSpace<Math.min(520,aboveSpace)&&aboveSpace>belowSpace,width=Math.min(vw-pad*2,288,Math.max(266,r.width)),height=Math.min(600,above?aboveSpace:belowSpace);Object.assign(menu.style,{position:'fixed',boxSizing:'border-box',margin:'0',inset:'auto',width:width+'px',left:Math.max(pad,Math.min(r.left,vw-width-pad))+'px',top:above?'auto':r.bottom+gap+'px',bottom:above?vh-r.top+gap+'px':'auto',maxHeight:height+'px',overflowY:'auto'});};place();if(typeof menu.showPopover==='function'){menu.setAttribute('popover','manual');if(!menu.matches(':popover-open'))menu.showPopover()}menu.dataset.positioned='true';if(menu._projectList?.recent||menu._projectList?.pinnedIds){menu._projectList.refresh();menu.scrollTop=0}menu.querySelector('.project-search').focus({preventScroll:true});requestAnimationFrame(place)});picker.addEventListener('keydown',e=>{if(!e.isComposing&&e.keyCode!==229&&e.key==='Escape'){e.preventDefault();e.stopPropagation();picker.open=false;picker.querySelector('summary').focus()}})}
 select._projectCaption=()=>{const current=projects.find(p=>p.id===select.value);picker.querySelector('summary').innerHTML=`${current?`<i class="project-dot" style="--project-color:${esc(current.color)}"></i>`:''}${groupBadge(current)}<span class="project-summary-name">${esc(current?.name||'选择项目')}</span>${current?.completed?'<small class="project-completed-badge">已完成</small>':''}<span class="picker-chevron">⌄</span>`;picker.querySelector('summary').title=projectLabel(current)+(current?.completed?' · 已完成':'');picker.querySelectorAll('[data-picker-id]').forEach(b=>{const on=b.dataset.pickerId===select.value;b.classList.toggle('current',on);b.setAttribute('aria-current',String(on))})};select._projectCaption();
 const menu=picker.querySelector('.project-picker-menu');menu.dataset.uiScope=['record-project','inspector-project','dt-default-project'].includes(select.id)?select.id:'timeline-project';
 mountProjectList(menu,projects,{groups,pinnedIds,pinnedLabel,row:(p,{label,dim})=>{const entry=entryFor(p);return `<button type="button" data-picker-id="${esc(p.id)}" aria-current="${p.id===select.value?'true':'false'}" class="project-choice ${dim?'recent-completed':''} ${entry?'recorded':''} ${p.id===select.value?'current':''}" title="${esc(projectLabel(p))}"><i class="project-dot" style="--project-color:${esc(p.color)}"></i><span>${label(p.name)}</span><small>${esc(entryLabel(entry))}</small></button>`},bind:root=>root.querySelectorAll('[data-picker-id]').forEach(b=>b.onclick=()=>{select.value=b.dataset.pickerId;picker.open=false;
  if(menu._projectList.query){menu._projectList.query='';menu.querySelector('.project-search').value='';menu._projectList.refresh()}
  select.dispatchEvent(new Event('change',{bubbles:true}));select.dispatchEvent(new Event('input',{bubbles:true}))})});return picker;
}
// Layout/focus-induced scroll is not a request to close a picker. Close only
// for an actual wheel/touch gesture outside the menu; outside clicks use the event path.
for(const type of ['wheel','touchmove'])document.addEventListener(type,e=>{const path=e.composedPath();document.querySelectorAll('.shared-project-picker[open]').forEach(d=>{if(!path.includes(d.querySelector('.project-picker-menu')))d.open=false})},{capture:true,passive:true});
window.addEventListener('resize',()=>document.querySelectorAll('.shared-project-picker[open]').forEach(d=>d.open=false));

// Editable group selection shares the app palette rather than the native datalist.
export function mountGroupInput(input,groups){
 const root=input.closest('.group-combobox'),menu=root.querySelector('.group-options'),toggle=root.querySelector('.group-input-toggle');let active=-1;
 const close=()=>{menu.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');active=-1};
 function choose(value){input.value=value;close();input.focus();input.dispatchEvent(new Event('change',{bubbles:true}))}
 function draw(){const q=input.value.trim(),matches=groups.filter(g=>g.toLocaleLowerCase().includes(q.toLocaleLowerCase()));menu.innerHTML=`<button type="button" role="option" data-group="">未分组</button>`+matches.map(g=>`<button type="button" role="option" data-group="${esc(g)}" aria-selected="${g===q}">${esc(g)}</button>`).join('')+(q&&!groups.includes(q)?`<button type="button" role="option" data-group="${esc(q)}"><small>新建分组</small> ${esc(q)}</button>`:'');menu.querySelectorAll('button').forEach((b,i)=>{b.id='group-option-'+i;b.onmousedown=e=>e.preventDefault();b.onclick=()=>choose(b.dataset.group)});menu.hidden=false;input.setAttribute('aria-expanded','true');active=-1;input.removeAttribute('aria-activedescendant')}
 input.onfocus=draw;input.oninput=draw;toggle.onclick=()=>{if(menu.hidden){input.focus();draw()}else close()};
 input.onkeydown=e=>{if(e.key==='Escape'&&!menu.hidden){e.preventDefault();e.stopPropagation();close()}else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(menu.hidden)draw();const rows=[...menu.querySelectorAll('button')];active=(active+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;rows.forEach((b,i)=>b.classList.toggle('highlighted',i===active));input.setAttribute('aria-activedescendant',rows[active].id);rows[active].scrollIntoView({block:'nearest'})}else if(e.key==='Enter'&&!menu.hidden){e.preventDefault();if(active>=0)choose(menu.querySelectorAll('button')[active].dataset.group);else close()}};
 root._outside?.abort();const controller=new AbortController();root._outside=controller;document.addEventListener('pointerdown',e=>{if(!root.contains(e.target))close()},{signal:controller.signal});input.closest('dialog').addEventListener('close',close,{signal:controller.signal});close();
}
