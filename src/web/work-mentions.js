import {workIcon,resolveWorkIcon} from './work-icons.js';
import {toolbarIcon} from './toolbar-icons.js';

const live=new Set();
let context;
export function setupMentions(options){context=options;refreshMentions()}
export function refreshMentions(){for(const render of live)render()}
const find=({pid,id})=>context?.projects().find(p=>p.id===pid)?.workLinks?.find(i=>i.id===id);

function chip(attrs,fragment){
 const dom=document.createElement('span');
 dom.className='work-mention';dom.dataset.workRef=fragment;
 dom.contentEditable='false';dom.setAttribute('role','link');dom.tabIndex=0;
 function render(){
  const item=find(attrs),name=item?.name||'入口已失效';
  const heading=item?context.projects().find(p=>p.id===attrs.pid).name+' · '+name:name;
  const note=item?.note?.trim();
  const title=note?heading+'\n'+note:heading;
  const icon=item?resolveWorkIcon(item):'';
  if(dom.title===title&&dom.dataset.kind===icon)return;
  dom.title=title;dom.classList.toggle('missing',!item);
  dom.dataset.kind=icon;
  dom.innerHTML=item?workIcon(item):toolbarIcon('work');
  const label=document.createElement('span');label.textContent=name;dom.append(label);
 }
 live.add(render);render();
 dom.onmousedown=e=>e.preventDefault();
 dom.onclick=e=>{e.preventDefault();e.stopPropagation();context?.open(attrs.pid,find(attrs))};
 dom.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();dom.click()}};
 return {dom,stopEvent:()=>true,ignoreMutation:()=>true,destroy:()=>live.delete(render)};
}

function picker(input,editor,choose){
 const pid=context.projectId(input);
 let all=!pid,query='',results=[],index=0,coords;
 const panel=document.createElement('div');
 panel.className='work-suggest';panel.setAttribute('popover','manual');
 panel.innerHTML='<header><strong>工作入口</strong><button type="button">全部项目</button></header><div class="work-results"></div>';
 const toggle=panel.querySelector('button'),list=panel.lastElementChild;
 toggle.disabled=!pid;
 panel.onmousedown=e=>e.preventDefault();
 (editor.closest('dialog')||document.body).append(panel);
 panel.showPopover?.();
 function position(){
  if(!coords||!panel.isConnected)return;
  const r=coords(),width=panel.offsetWidth;
  const above=r.top>innerHeight-r.bottom&&innerHeight-r.bottom<260;
  panel.style.maxHeight=Math.max(64,(above?r.top:innerHeight-r.bottom)-16)+'px';
  panel.style.left=Math.max(6,Math.min(innerWidth-width-6,r.left-8))+'px';
  panel.style.top=(above?r.top-6-panel.offsetHeight:r.bottom+6)+'px';
 }
 function highlight(next){
  list.children[index]?.classList.remove('selected');index=next;
  const row=list.children[index];if(!row)return;
  row.classList.add('selected');
  if(row.offsetTop<list.scrollTop)list.scrollTop=row.offsetTop;
  else if(row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=row.offsetTop+row.offsetHeight-list.clientHeight;
 }
 function render(){
  toggle.setAttribute('aria-pressed',String(all));
  const key=query.normalize('NFC').toLowerCase();
  results=[];list.replaceChildren();
  for(const p of context.projects()){
   if(!all&&p.id!==pid)continue;
   for(const item of p.workLinks||[]){
    if(!item.name.normalize('NFC').toLowerCase().includes(key))continue;
    results.push({pid:p.id,id:item.id,item,project:p.name});
   }
  }
  results.sort((a,b)=>Number(a.item.done)-Number(b.item.done)||Number(b.item.pinned)-Number(a.item.pinned));
  for(const {pid,id,item,project} of results){
   const row=document.createElement('button');row.type='button';
   row.innerHTML=workIcon(item)+'<span></span><small></small>';
   row.querySelector('span').textContent=item.name;
   row.lastChild.textContent=[all?project:'',item.done?'已完成':''].filter(Boolean).join(' · ');
   row.title=project+' · '+item.name;row.onclick=()=>choose({pid,id});list.append(row);
  }
  if(!results.length)list.textContent=all?'没有匹配的工作入口':'没有匹配项，可切换到全部项目';
  position();highlight(0);
 }
 toggle.onclick=()=>{all=!all;render()};
 const scroll=e=>{if(!panel.contains(e.target))position()};
 document.addEventListener('scroll',scroll,true);window.addEventListener('resize',position);
 return {
  update(value,locate){coords=locate;query=value;render()},
  key(key){
   if(!results.length)return false;
   if(key==='ArrowDown'||key==='ArrowUp'){highlight((index+(key==='ArrowDown'?1:-1)+results.length)%results.length);return true}
   if(key==='Enter'||key==='Tab'){const {pid,id}=results[index];choose({pid,id});return true}
   return false;
  },
  destroy(){document.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',position);panel.remove()}
 };
}
export const workMentions={chip,picker};
