import {uiPreferences} from './ui-preferences.js';
// Keep related controls in place when a project or filter has no matching tasks.
export function setChecklistAvailability(control,count){
 if(!control)return;
 control.hidden=false;
 control.disabled=!count&&control.getAttribute('aria-pressed')!=='true';
}
// Short visible labels; the action remains explicit for hover and assistive tools.
export function setChecklistToggle(control,{show=false,count=0,kind='done',noun='节点'}={}){
 if(!control)return;
 const label=kind==='cancelled'?'已取消':'已完成';
 control.textContent=label;
 control.setAttribute('aria-pressed',String(show));control.classList.toggle('active',show);
 control.title=(show?'隐藏':'显示')+label+noun;
 control.setAttribute('aria-label',control.title+(count?'，'+count+'项':''));
 setChecklistAvailability(control,count);
}


// A shared menu separates exclusive choices from independent visibility toggles.
export function mountChecklistMenu(heading,controls,{before=null}={}){
 if(!heading)return;
 controls=controls.filter(Boolean);if(!controls.length)return;
 const add=before||heading.querySelector('#new-deadline,#inspector-add-deadline,.weekly-add-goal');
 if(add){
  const label=add.getAttribute('aria-label')||(add.classList.contains('weekly-add-goal')?'添加目标':'添加节点');
  add.classList.add('checklist-add-icon');add.setAttribute('aria-label',label);add.title=label;
  if(!add.querySelector('svg[data-checklist-add]'))add.innerHTML='<svg data-checklist-add viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5v13M3.5 10h13"/></svg>';
 }
 let menu=heading._checklistMenu;
 if(!menu){
  menu=document.createElement('details');menu.className='checklist-menu';menu._entries=[];
  menu.innerHTML='<summary aria-label="显示选项" title="显示选项"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14M7 3v4M13 8v4M8 13v4"/></svg></summary><div class="checklist-menu-popover" popover="manual"></div>';
  heading._checklistMenu=menu;heading.insertBefore(menu,before);
  const summary=menu.querySelector('summary'),body=menu.querySelector('.checklist-menu-popover');
  summary.addEventListener('click',e=>e.stopPropagation());body.addEventListener('click',e=>e.stopPropagation());
  const close=()=>{menu.open=false};
  function place(){
   const r=summary.getBoundingClientRect(),width=Math.min(252,innerWidth-24),below=innerHeight-r.bottom-20,above=below<260&&r.top>below;
   Object.assign(body.style,{width:width+'px',left:Math.max(12,Math.min(innerWidth-width-12,r.right-width))+'px',top:above?'auto':r.bottom+7+'px',bottom:above?innerHeight-r.top+7+'px':'auto',maxHeight:Math.max(80,above?r.top-20:below)+'px'});
  }
  // Filtering may change a centered dialog's height and move its header.
  const dialog=heading.closest('dialog');
  const observer=dialog&&new ResizeObserver(()=>{if(!menu.isConnected)observer.disconnect();else if(menu.open)place()});
  menu.addEventListener('toggle',()=>{
   if(menu.open)observer?.observe(dialog);else observer?.disconnect();
   if(!menu.open){if(typeof body.hidePopover==='function'&&body.matches(':popover-open'))body.hidePopover();return}
   document.querySelectorAll('.checklist-menu[open]').forEach(other=>{if(other!==menu)other.open=false});
   place();
   if(typeof body.showPopover==='function'&&!body.matches(':popover-open'))body.showPopover();
  });
  menu.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu.open){e.preventDefault();e.stopPropagation();close();summary.focus()}});
  const outside=e=>{if(!menu.isConnected){document.removeEventListener('pointerdown',outside,true);return}if(!menu.contains(e.target))close()};document.addEventListener('pointerdown',outside,true);
  const attr=(el,key,value)=>{if(el.getAttribute(key)!==String(value))el.setAttribute(key,String(value))};
  menu._paint=()=>{
   for(const entry of menu._entries){
    if(entry.kind==='priority'){
     const select=entry.control.matches('select')?entry.control:entry.control.querySelector('select');if(!select)continue;
     select.hidden=true;const floor=Math.max(0,['低','中','高'].indexOf(select.value));
     entry.buttons.forEach(button=>{const selected=['低','中','高'].indexOf(button.dataset.value)>=floor;attr(button,'aria-pressed',selected);button.classList.toggle('active',selected);if(button.disabled!==select.disabled)button.disabled=select.disabled});
    }else if(entry.kind==='mode'||entry.kind==='scope'){
     entry.control.hidden=true;const on=entry.control.getAttribute('aria-pressed')==='true';
     entry.buttons.forEach((button,index)=>{attr(button,'aria-pressed',!!index===on);button.classList.toggle('active',!!index===on);if(button.disabled!==entry.control.disabled)button.disabled=entry.control.disabled});
    }
   }
  };
  new MutationObserver(menu._paint).observe(body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-pressed','disabled']});body.addEventListener('change',menu._paint);
 }
 const body=menu.querySelector('.checklist-menu-popover');
 function section(kind,title){
  let section=body.querySelector('[data-menu-section="'+kind+'"]');if(section)return section;
  section=document.createElement('section');section.dataset.menuSection=kind;section.className='checklist-option-section';const label=document.createElement('span');label.className='checklist-option-label';label.textContent=title;section.append(label);
  const order=['priority','mode','visibility','scope'],next=order.includes(kind)&&[...body.children].find(el=>order.indexOf(el.dataset.menuSection)>order.indexOf(kind));body.insertBefore(section,next||null);return section;
 }
 for(const control of controls){
  if(menu._entries.some(entry=>entry.control===control)||body.contains(control))continue;
  const priority=control.matches('select')||!!control.querySelector('select');
  const kind=priority?'priority':control.dataset.choiceLabels||['deadline-by-group','project-record-outline'].includes(control.id)?'mode':control.id==='include-completed-projects'?'scope':'visibility';
  const group=control.dataset.toggleGroup;
  const host=group?section(group,control.dataset.toggleLabel):section(kind,control.dataset.choiceTitle||{priority:'优先级',mode:'显示方式',scope:'项目',visibility:pendingScope(heading)?(pendingScope(heading).key==='weeklyGoalsPending'?'目标筛选':'节点筛选'):'显示内容'}[kind]);
  if(kind==='visibility'){let toggles=host.querySelector('.checklist-option-toggles');if(!toggles){toggles=document.createElement('div');toggles.className='checklist-option-toggles';host.append(toggles)}toggles.append(control);continue}
  control.hidden=true;const backing=document.createElement('span');backing.className='checklist-backing-control';backing.hidden=true;backing.style.setProperty('display','none','important');backing.append(control);host.append(backing);
  const segment=document.createElement('div');segment.className='checklist-option-segments'+(kind==='priority'?' is-multiple':'');segment.setAttribute('role','group');segment.setAttribute('aria-label',control.dataset.choiceTitle||{priority:'优先级',mode:'排列方式',scope:'项目范围'}[kind]);host.append(segment);
  const labels=control.dataset.choiceLabels?.split('|')||(kind==='priority'?['高','中','低']:kind==='mode'?(control.id==='project-record-outline'?['摘要','大纲']:['项目','分组']):['进行中','全部']);
  const buttons=labels.map((label,index)=>{const button=document.createElement('button');button.type='button';button.textContent=label;button.dataset.option=kind;button.dataset.value=kind==='priority'?label:String(!!index);segment.append(button);
   button.onclick=e=>{e.preventDefault();e.stopPropagation();if(kind==='priority'){
    const select=control.matches('select')?control:control.querySelector('select');if(!select)return;select.value=label;select.dispatchEvent(new Event('change',{bubbles:true}));
   }else if((control.getAttribute('aria-pressed')==='true')!==!!index)control.click();menu._paint()};return button});
  menu._entries.push({kind,control,buttons});
 }
 const visibility=body.querySelector('[data-menu-section=visibility] .checklist-option-toggles');if(visibility)mountPendingChoice(menu,heading,visibility);
 menu._paint();return menu;
}
function pendingScope(heading){
 const types=[['#inspector-task-panel','dayTasksPending','.daily-task'],['#windows-project-nodes,#inspector-project-ddl-panel','inspectorPending','.inspector-project-node'],['#project-deadline-panel','projectPending','.deadline-card'],['#deadline-panel','reviewPending','.deadline-card'],['.weekly-goals-section','weeklyGoalsPending','.weekly-goal']];
 for(const [selector,key,rows] of types){const root=heading.closest(selector);if(root)return {root,key,rows}}
 return null;
}
function mountPendingChoice(menu,heading,host){
 const scope=pendingScope(heading);if(!scope)return;
 if(menu._pending)return;
 const button=document.createElement('button');button.type='button';button.textContent='进行中';button.dataset.pendingFilter=scope.key;host.prepend(button);menu._pending=button;
 function paint(){
  const show=uiPreferences.flag(scope.key,true);if(button.getAttribute('aria-pressed')!==String(show))button.setAttribute('aria-pressed',String(show));button.title=(show?'隐藏':'显示')+'进行中';
  const rows=[...scope.root.querySelectorAll(scope.rows)];
  rows.forEach(row=>row.classList.toggle('checklist-pending-hidden',!show&&!row.matches('.is-done,.is-cancelled')));
  if(scope.key==='projectPending'){
   const empty=rows.every(row=>row.hidden||row.classList.contains('checklist-pending-hidden'));
   const panel=scope.root;
   if(panel.hasAttribute('data-empty')!==empty){
    panel.toggleAttribute('data-empty',empty);
    panel.open=!empty&&uiPreferences.panel(panel.dataset.uiPanel,true);
   }
   return;
  }
  // Daily and weekly headers already show progress and keep both actions available.
  if(scope.key==='weeklyGoalsPending'||scope.key==='dayTasksPending')return;
  let empty=scope.root.querySelector('.checklist-filter-empty');
  const noRows=rows.length>0&&rows.every(row=>row.hidden||row.classList.contains('checklist-pending-hidden'));
  if(noRows&&!empty){empty=document.createElement('p');empty.className='empty checklist-filter-empty';empty.textContent='当前筛选下暂无内容';const content=scope.root.querySelector('.fold-content,#inspector-project-deadlines')||scope.root;content.append(empty)}
  if(empty&&empty.hidden===noRows)empty.hidden=!noRows;
 }
 button.onclick=e=>{e.preventDefault();e.stopPropagation();uiPreferences.setFlag(scope.key,!uiPreferences.flag(scope.key,true));paint()};
 new MutationObserver(paint).observe(scope.root,{childList:true,subtree:true,...(scope.key==='projectPending'?{attributes:true,attributeFilter:['hidden']}:{})});paint();
}

if(typeof window!=='undefined')window.addEventListener('resize',()=>document.querySelectorAll('.checklist-menu[open]').forEach(menu=>menu.open=false));
