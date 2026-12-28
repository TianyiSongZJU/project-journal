import {toolbarIcon} from './toolbar-icons.js';
import {notebookIndex,searchNotebook} from './notebook-index.js';

const groups={all:'全部',project:'项目',notes:'笔记',mark:'标记',work:'工作入口',deadline:'节点'};
const icons={project:'groups',note:'workFile',daily:'calendar',week:'target',mark:'flag',work:'work',deadline:'milestone'};
const element=(tag,text,cls)=>{
 const el=document.createElement(tag);
 if(cls)el.className=cls;
 if(text)el.textContent=text;
 return el;
};

export async function locateNote(id,{hit,target,section,ordinal=0}={}){
 if(!hit&&!target&&!section)return;
 const input=document.getElementById(id);
 if(!input)return;
 await input._markdownLive?.ready;
 requestAnimationFrame(()=>{
  if(!input.isConnected)return;
  const root=input.closest('.markdown-editor')?.querySelector('.ProseMirror');
  if(!root?.clientHeight)return;
  const nodes=[...root.querySelectorAll(section?'h1,h2,h3':target?'a':'h1,h2,h3,h4,h5,h6,p,pre,td')];
  const el=target?nodes.filter(n=>n.getAttribute('href')===target)[ordinal]:
   nodes.find(n=>section?n.textContent.trim()===section:n.textContent.toLowerCase().includes(hit));
  if(!el)return;
  el.scrollIntoView({block:'center',inline:'nearest'});
  // ProseMirror owns the DOM. Keep the transient highlight out of its
  // mutation observer and let the platform clean it up automatically.
  const color='color-mix(in srgb,var(--green) 17%,transparent)';
  const frames=matchMedia('(prefers-reduced-motion: reduce)').matches?[color,color]:[color,color,'transparent'];
  el.animate({backgroundColor:frames},{id:'journal-found',duration:1600});
 });
}

export function setupQuickFind({state,open,flush,toast}){
 const trigger=element('button','全局搜索');
 trigger.id='open-quick-find';trigger.title=window.journalMacHost?'⌘ K':'Ctrl + K';
 trigger.insertAdjacentHTML('afterbegin',toolbarIcon('search'));
 document.getElementById('open-history').before(trigger);
 const dialog=element('dialog');
 dialog.id='quick-find';dialog.setAttribute('aria-label','全局搜索');
 dialog.innerHTML='<header>'+toolbarIcon('search')+'<input type="search" placeholder="搜索项目、笔记、入口或节点…" aria-label="全局搜索" autocomplete="off" role="combobox" aria-controls="find-list" aria-expanded="true"><button class="ui-action" aria-label="关闭">'+toolbarIcon('close')+'</button></header><nav aria-label="搜索范围"></nav><div id="find-list" role="listbox" aria-label="搜索结果"></div><footer><span role="status"></span><span>↑ ↓ 选择　↵ 打开　Esc 关闭</span></footer>';
 document.body.append(dialog);
 const input=dialog.querySelector('input'),list=dialog.querySelector('#find-list'),tabs=dialog.querySelector('nav'),summary=dialog.querySelector('[role=status]');
 let index,results,active,group,ref,label,limit,timer,previous;
 dialog.querySelector('header button').onclick=()=>dialog.close();
 dialog.onclose=()=>{if(dialog.open)return;clearTimeout(timer);list.replaceChildren();index=results=null;input.value=''};
 dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}};
 function select(i,scroll=false){
  list.children[active]?.setAttribute('aria-selected','false');
  active=i;
  const row=list.children[i];
  if(!row){input.removeAttribute('aria-activedescendant');return}
  row.setAttribute('aria-selected','true');
  input.setAttribute('aria-activedescendant',row.id);
  if(scroll)row.scrollIntoView({block:'nearest'});
 }
 function showTabs(){
  tabs.replaceChildren();
  if(ref){
   const back=element('button','‹ 全部结果');
   back.onclick=()=>show('','',previous);
   tabs.append(back,element('span','引用了「'+label+'」的笔记'));
   return;
  }
  for(const [id,name] of Object.entries(groups)){
   const tab=element('button',name);
   tab.setAttribute('aria-pressed',String(group===id));
   tab.onclick=()=>{group=id;showTabs();render();input.focus()};
   tabs.append(tab);
  }
 }
 async function jump(i){
  const result=results?.[i];
  if(!result||!dialog.open)return;
  dialog.close();
  try{await open(result.row,result.hit)}catch{toast('暂时无法打开，请刷新后重试',true)}
 }
 function appendRows(){
  const more=list.querySelector('.find-more');
  more?.remove();
  const start=list.children.length;
  limit=Math.min(start+60,results.length);
  for(let i=start;i<limit;i++){
   const {row,excerpt}=results[i];
   const option=element('div',null,'find-row');
   option.id='find-option-'+i;option.setAttribute('role','option');option.setAttribute('aria-selected','false');
   option.innerHTML=toolbarIcon(icons[row.kind]);
   const body=element('div');
   body.append(element('strong',row.title));
   if(excerpt)body.append(element('small',excerpt));
   option.append(body,element('small',[row.date,row.scope].filter(Boolean).join(' · ')));
   const count=row.kind!=='mark'&&index.sources.get(row.ref)?.length;
   if(!ref&&count){
    const back=element('button',count+' 条引用');
    back.title='查看引用它的笔记';
    back.onclick=e=>{e.stopPropagation();previous={group,query:input.value,i};show(row.ref,row.title)};
    option.append(back);
   }
   option.onpointermove=()=>select(i);
   option.onclick=()=>jump(i);
   list.append(option);
  }
  if(limit<results.length){
   const button=element('button','更多结果','find-more');
   button.onclick=appendRows;list.append(button);
  }
 }
 function render(){
  clearTimeout(timer);timer=null;
  results=searchNotebook(ref?index.sources.get(ref)||[]:index.rows,input.value,group);
  list.replaceChildren();list.scrollTop=0;
  appendRows();
  select(results.length?0:-1);
  summary.textContent=results.length+' 条结果';
  if(!results.length)list.append(element('p',ref&&!input.value?'还没有笔记引用此入口':'没有匹配结果'));
 }
 function show(reference='',title='',restore){
  clearTimeout(timer);timer=null;
  group=restore?.group||'all';ref=reference;label=title;
  input.value=restore?.query||'';input.placeholder=ref?'筛选引用记录…':'搜索项目、笔记、入口或节点…';
  showTabs();render();
  if(!dialog.open)dialog.showModal();
  if(restore){while(limit<=restore.i&&limit<results.length)appendRows();select(restore.i,true)}
  input.focus();
 }
 async function start(reference,title){
  if(!state()||dialog.open||document.querySelector('dialog[open]'))return;
  document.querySelector('.sidebar-more').open=false;
  if(!await flush()||document.querySelector('dialog[open]'))return;
  previous=null;index=notebookIndex(state());show(reference,title);
 }
 input.oninput=()=>{clearTimeout(timer);timer=setTimeout(render,60)};
 input.onkeydown=e=>{
  if(e.isComposing||e.keyCode===229)return;
  if(e.key==='Escape'){e.preventDefault();dialog.close();return}
  if(!['ArrowUp','ArrowDown','Enter'].includes(e.key))return;
  e.preventDefault();
  if(timer)render();
  if(!results.length)return;
  if(e.key==='Enter')return jump(active);
  const next=Math.max(0,Math.min(results.length-1,active+(e.key==='ArrowDown'?1:-1)));
  if(next>=limit)appendRows();
  select(next,true);
 };
 trigger.onclick=()=>start();
 window.addEventListener('keydown',e=>{
  if(e.isComposing||e.altKey||e.shiftKey||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='k'||document.querySelector('dialog[open]'))return;
  e.preventDefault();e.stopPropagation();if(!e.repeat)start();
 },true);
 return start;
}
