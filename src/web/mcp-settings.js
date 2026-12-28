import {mountProjectList,projectLabel} from './projects.js';
import {toolbarIcon} from './toolbar-icons.js';
// Only the app session can manage grants. Never expose its cookie to the bridge.
export function setupMcpSettings({projects,flushDrafts,load,toast}){
 const panel=document.querySelector('#mcp-panel'),find=s=>panel.querySelector(s);
 const nav=document.querySelector('[data-section=mcp-panel]');
 const access=find('#mcp-access'),list=find('#mcp-projects'),write=find('#mcp-write');
 const status=find('[role=status]'),action=find('#mcp-actions button'),pending=find('#mcp-pending');
 const lifetime=find('#mcp-duration');
 lifetime.onchange=()=>summary();
 const expiryLabel=ms=>new Date(ms).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
 const time=ms=>new Date(ms).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
 const selected=new Set();
 const picker=find('#mcp-picker'),allBox=find('#mcp-all'),only=find('#mcp-only');
 const log=find('#mcp-log'),scopeButtons=[...find('#mcp-scopes').querySelectorAll('button')];
 const scopes={history:false,work:false,weekly:false};
 const labels={daily:'每日记录',deadline:'截止节点',project:'总体笔记',work:'工作入口',weekly:'全局周记与目标',review:'投入统计',list:'已授权项目列表',recent:'近期进展与节点'};
 let matches=[],selectedOnly=false,lastAudit='';
 function drawScopes(){
  for(const b of scopeButtons)b.setAttribute('aria-pressed',String(scopes[b.dataset.scope]));
  find('#mcp-scopes small').hidden=!scopes.weekly;
 }
 for(const b of scopeButtons)b.onclick=()=>{const k=b.dataset.scope;scopes[k]=!scopes[k];drawScopes()};
 const help=find('#mcp-help'),guide=find('#mcp-guide');
 help.insertAdjacentHTML('afterbegin',toolbarIcon('info'));
 help.onclick=()=>{guide.hidden=!guide.hidden;help.setAttribute('aria-expanded',String(!guide.hidden))};
 let allow=false;
 const choices=[...access.querySelectorAll('[role=radio]')];
 function setScope(option){
  allow=option===write;
  for(const b of choices){
   b.setAttribute('aria-checked',String(b===option));
   b.tabIndex=b===option?0:-1;
  }
  summary();
 }
 for(const b of choices){
  b.onclick=()=>setScope(b);
  b.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
   e.preventDefault();const other=choices.find(x=>x!==b);setScope(other);other.focus();
  };
 }
 write.tabIndex=-1;
 const projectName=id=>{
  const p=projects().find(p=>p.id===id);
  return p?[p.group,p.name].filter(Boolean).join(' / '):'项目已移除';
 };
 let session,busy=false,timer,signature,prior='',sequence=0;
 function summary(){
  if(!session)return;
  find('#mcp-state').textContent=session.enabled?(session.allowProposals?'可提议修改':'只读'):'未授权';
  find('#mcp-state').classList.toggle('enabled',session.enabled);
  find('#mcp-stats').textContent=session.enabled?
   session.projectIds.length+' 个项目　最近读取 '+(session.reads||[]).length+' 条　待确认 '+session.pending.length+' 项':
   selected.size?'已选 '+selected.size+' 个项目':'未分享项目';
  action.disabled=!session.enabled&&!selected.size;
  action.classList.toggle('primary',!session.enabled);
  action.textContent=session.enabled?'关闭授权':'授权 '+lifetime.selectedOptions[0].textContent;
  const names=(session.enabled?session.projectIds:[...selected]).map(projectName).join('、');
  const extras=scopeButtons.filter(b=>session.scopes?.[b.dataset.scope]).map(b=>b.textContent);
  picker.querySelector('summary span').textContent=selected.size?names:'选择项目';
  picker.querySelector('summary small').textContent=selected.size+' / '+projects().length;
  picker.querySelector('summary').title=names;
  action.parentElement.classList.toggle('connected',session.enabled);
  status.classList.toggle('active',session.enabled);
  status.querySelector('strong').textContent=session.enabled?
   '授权至 '+expiryLabel(session.expiresAt):
   selected.size?'已选 '+selected.size+' 个项目':'请选择要分享的项目';
  status.querySelector('small').textContent=session.enabled?[names,...extras].join(' · '):
   allow?'追加备注和新增节点都需你确认。':'';
 }
 function syncBulk(){
  const count=matches.filter(p=>selected.has(p.id)).length;
  allBox.indeterminate=count>0&&count<matches.length;
  allBox.checked=count>0&&count===matches.length;
  allBox.disabled=!matches.length;
  const done=matches.filter(p=>p.completed).length;
  allBox.nextElementSibling.textContent='全选'+(find('#mcp-query')?.value.trim()?'匹配项目':'')+' '+matches.length+(done?'（含已完成 '+done+'）':'');
  only.setAttribute('aria-pressed',String(selectedOnly));
  only.disabled=!selected.size&&!selectedOnly;
 }
 function toggle(items){
  const clear=items.every(p=>selected.has(p.id));
  for(const p of items)clear?selected.delete(p.id):selected.add(p.id);
  const redrawList=selectedOnly;
  if(!selected.size)selectedOnly=false;
  const focused=document.activeElement,focusKey=focused?.dataset.selectProjectGroup;
  const focusId=focused?.closest('.project-filter-row')?.querySelector('input').value;
  if(redrawList)refreshProjects(true);
  else list._projectList.refresh();
  if(focusKey!==undefined||focusId){
   const target=[...list.querySelectorAll('input[type=checkbox]')].find(el=>focusId?el.value===focusId:el.dataset.selectProjectGroup===focusKey);
   (target||only).focus({preventScroll:true});
  }
  summary();
 }
 allBox.onchange=()=>toggle(matches);
 only.onclick=()=>{selectedOnly=!selectedOnly;refreshProjects(true)};
 picker.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.isComposing&&picker.open){e.preventDefault();e.stopPropagation();picker.open=false;picker.querySelector('summary').focus()}
 });
 function refreshProjects(force=false){
  const all=projects();
  const key=JSON.stringify(all.map(p=>[p.id,p.group,p.name,p.completed,p.updatedAt,p.color]));
  if(!force&&signature===key)return;
  signature=key;
  for(const id of selected)if(!all.some(p=>p.id===id))selected.delete(id);
  if(!selected.size)selectedOnly=false;
  const shown=selectedOnly?all.filter(p=>selected.has(p.id)):all;
  const items=new Map(shown.map(p=>[p.id,p]));
  mountProjectList(list,shown,{
   searchId:'mcp-query',selection:{has:id=>selected.has(id),toggle},
   row:(p,{label,dim})=>{
    const name=list._projectList.grouped&&!list._projectList.recent?p.name:projectLabel(p);
    return `<label class="project-filter-row${dim?' recent-completed':''}"><input type="checkbox" value="${p.id}" ${selected.has(p.id)?'checked':''}><i class="project-dot" style="--project-color:${p.color}"></i><span>${label(name)}</span></label>`;
   },
   bind:root=>{
    matches=[];
    for(const box of root.querySelectorAll('.project-filter-row input')){
     const p=items.get(box.value);matches.push(p);
     box.parentElement.title=projectLabel(p);
     box.onchange=()=>toggle([p]);
    }
    syncBulk();
   }
  });
  if(!find('#mcp-projects #mcp-bulk'))list.querySelector('.project-search-wrap').after(find('#mcp-bulk'));
  summary();
 }
 function show(data){
  const wasActive=session?.enabled;
  session=data;
  if(wasActive&&!data.enabled){
   for(const k of Object.keys(scopes))scopes[k]=false;
   drawScopes();setScope(choices[0]);signature=null;
  }
  if(data.enabled)picker.open=false;
  const audit=JSON.stringify(data.reads);
  if(audit!==lastAudit){
   lastAudit=audit;
   const rows=(data.reads||[]).slice().reverse().map(item=>{
    const li=document.createElement('li');
    li.textContent=[time(item.at),labels[item.kind],item.projectId&&projectName(item.projectId)].filter(Boolean).join('　');
    return li;
   });
   log.querySelector('ol').replaceChildren(...rows);log.hidden=!rows.length;
   if(!rows.length)log.open=false;
  }
  access.hidden=data.enabled;
  find('code').textContent=data.sessionPath;
  refreshProjects();summary();
  const key=data.pending.map(p=>p.id).join(',');
  if(key===prior)return;
  if(data.pending.length){
   nav.dataset.count=data.pending.length;
   if((!nav.offsetWidth||!nav.matches('[aria-current=location]'))&&data.pending.some(p=>!prior.split(',').includes(p.id)))toast('有新提案，请在设置中的「AI 助手」确认');
  }else delete nav.dataset.count;
  prior=key;
  pending.replaceChildren();
  for(const p of data.pending){
   const row=document.createElement('article'),title=document.createElement('strong'),body=document.createElement('p');
   const kind=p.kind==='note'?'追加当日备注':'新增截止节点';
   title.innerHTML=toolbarIcon(p.kind==='note'?'workFile':'flag');
   title.append(kind);
   const meta=document.createElement('small');
   meta.textContent=projectName(p.projectId)+' · '+p.date;
   body.textContent=p.text;
   const footer=document.createElement('footer'),expiry=document.createElement('small');
   expiry.textContent=time(p.expiresAt)+' 前确认';
   const header=document.createElement('header');
   header.append(title,meta,expiry);
   for(const approve of [false,true]){
    const b=document.createElement('button');b.textContent=approve?'确认写入':'拒绝';
    b.className=approve?'primary':'quiet';b.onclick=()=>request({id:p.id,approve});footer.append(b);
   }
   row.append(header,body,footer);pending.append(row);
  }
 }
 async function request(payload){
  if(busy)return;
  const seq=++sequence;
  clearTimeout(timer);
  if(payload){busy=true;panel.inert=true}
  const main=document.querySelector('main');
  if(payload?.approve)main.inert=true;
  try{
   if(payload?.approve&&!await flushDrafts())return;
   const response=await fetch('/api/mcp'+(payload?.id?'/decide':''),payload?
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{cache:'no-store'});
   const data=await response.json();
   if(seq!==sequence)return;
   if(!response.ok)throw Error(data.error||'无法读取授权');
   show(data);
   if(payload?.approve){await load();toast('已写入项目手记')}
  }catch(e){
   if(seq!==sequence)return;
   if(payload)toast(e.message);
   else status.querySelector('strong').textContent='暂时无法读取授权状态';
  }finally{
   if(seq===sequence){
    if(payload?.approve)main.inert=false;
    if(payload){busy=false;panel.inert=false}
    if(session?.enabled||!session||payload)timer=setTimeout(()=>request(),payload?600:3000);
   }
  }
 }

 action.onclick=()=>request({durationMinutes:session.enabled?undefined:Number(lifetime.value),projectIds:session.enabled?[]:[...selected],scopes:session.enabled?{}:scopes,allowProposals:!session.enabled&&allow});
 nav.addEventListener('click',()=>{find('#mcp-options').open=true;request()});
 request();
 return {refreshProjects};
}
