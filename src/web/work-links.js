import {workIcon,resolveWorkIcon,workIconOptions} from './work-icons.js';
import {setupMentions} from './work-mentions.js';
import {mountChecklistMenu} from './checklist-controls.js';
import {toolbarIcon} from './toolbar-icons.js';

const types={chat:['ChatGPT','workChat'],code:['Codex','workCode'],web:['网页','workWeb'],folder:['文件夹','folder'],file:['文件','workFile']};
const isProjectLink=value=>/^https:\/\/chatgpt\.com\/g\/[^/?#]+\/project(?:[/?#]|$)/i.test(value);
const slash=s=>s.replaceAll('\\','/').replace(/\/$/,'');
const leaf=s=>slash(s).split('/').pop();
const clean=s=>s.normalize('NFC').toLowerCase();
const local=s=>/^(?:[a-z]:[\\/]|\/(?!\/))/i.test(s);
export function parseWorkAddress(input,hint){
 const raw=input.trim(),md=raw.match(/^\[([^\n]*)\]\(([^\n]+)\)$/);
 let address=(md?.[2]||raw).trim();
 if(/^file:\/\/\//i.test(address)){
  try{address=decodeURIComponent(new URL(address).pathname).replace(/^\/(?=[a-z]:\/)/i,'')}catch{return}
 }
 if(!address||/[\x00-\x1f]/.test(address))return;
 if(local(address)){
  const kind=hint==='file'||hint==='folder'?hint:/\.[^./\\]+$/.test(address)?'file':'folder';
  return {address,kind,name:md?.[1]||leaf(address)||address};
 }
 try{
  const u=new URL(address);
  if(!u.hostname||u.username||u.password)return;
  const code=u.protocol==='codex:'&&u.host==='threads'&&/^\/[\w-]+$/.test(u.pathname);
  if(!code&&!['https:','http:'].includes(u.protocol))return;
  const chat=u.hostname==='chatgpt.com'&&u.pathname.includes('/c/');
  if(isProjectLink(u.href))return {address:u.href,kind:'chat',name:md?.[1]||'ChatGPT 项目'};
  return {address:u.href,kind:code?'code':chat?'chat':'web',name:md?.[1]||(code?'Codex 对话':chat?'ChatGPT 对话':u.hostname.replace(/^www\./,''))};
 }catch{return}
}

// Only use a project-relative address when the root is unambiguous.
export function bindAddress(parsed,roots){
 if(!local(parsed.address))return parsed;
 const path=slash(parsed.address);
 const match=roots.filter(b=>path===slash(b.path)||path.startsWith(slash(b.path)+'/')).sort((a,b)=>b.path.length-a.path.length)[0];
 if(!match)return parsed;
 const root=leaf(match.sourceRoot||match.path),relative=path.slice(slash(match.path).length+1);
 if(!root||relative.split('/').some(x=>x==='..'||x==='.'||x.includes(':')))return parsed;
 const result={...parsed,root,address:relative||'.'};
 return slash(resolveWorkAddress(result,roots))===path?result:parsed;
}
export function resolveWorkAddress(item,roots){
 if(!item.root)return item.address;
 const matches=roots.filter(b=>[b.path,b.sourceRoot].some(p=>p&&clean(leaf(p))===clean(item.root)));
 if(matches.length!==1)return '';
 const base=matches[0].path;
 if(item.address==='.')return base;
 const parts=item.address.split('/');
 if(parts.some(x=>!x||x==='.'||x==='..'||/[\\:]/.test(x)))return '';
 return [base,...parts].join(base.includes('\\')?'\\':'/');
}
export function workTrigger(scope,pid=""){
 return '<button type="button" class="ui-action work-trigger" data-pid="'+pid+'" data-work="'+scope+'" title="工作入口" aria-label="工作入口" aria-haspopup="dialog">'+toolbarIcon('work')+'</button>';
}
function iconChoice(form,initial){
 const trigger=form.querySelector('.wl-icon-choice'),panel=form.querySelector('#wl-icons');
 let value=initial,source={};
 const choices=[{id:'',label:'自动识别'},...workIconOptions];
 const label=id=>choices.find(o=>o.id===id)?.label||'默认';
 const buttons=choices.map(({id,label})=>{
  const b=document.createElement('button');
  b.type='button';b.title=label;b.setAttribute('aria-label',label);
  if(id)b.innerHTML=workIcon({icon:id});
  else b.textContent='自动';
  b.onclick=()=>{value=id;update(source);hide(true)};
  panel.append(b);
  return b;
 });
 const caption=document.createElement('small');
 panel.append(caption);
 function update(parsed){
  source=parsed||{};
  const current={...source,icon:value};
  const resolved=resolveWorkIcon(current),name=label(resolved);
  if(trigger.dataset.icon!==resolved){
   trigger.innerHTML=workIcon(current);
   trigger.dataset.icon=resolved;
  }
  trigger.title='更换图标 · '+(value?name:'自动识别为'+name);
  trigger.setAttribute('aria-label',trigger.title);
  buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(choices[i].id===value)));
  caption.textContent=label(value);
 }
 function hide(focus=false){
  panel.hidden=true;trigger.setAttribute('aria-expanded','false');
  if(focus)trigger.focus({preventScroll:true});
 }
 trigger.onclick=()=>{
  if(!panel.hidden)return hide();
  trigger.setAttribute('aria-expanded','true');panel.hidden=false;
  const current=panel.querySelector('[aria-pressed=true]')||buttons[0];
  current.focus({preventScroll:true});
 };
 function preview(e){caption.textContent=e.target.closest('button')?.title||label(value)}
 panel.onmouseover=panel.onfocusin=preview;
 panel.onmouseleave=()=>caption.textContent=label(value);
 form.addEventListener('pointerdown',e=>{if(!panel.contains(e.target)&&!trigger.contains(e.target))hide()});
 form.onfocusin=e=>{if(!panel.contains(e.target)&&e.target!==trigger)hide()};
 form.onkeydown=e=>{
  if(panel.hidden)return;
  const index=buttons.indexOf(e.target),step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-4,ArrowDown:4}[e.key];
  if(e.key==='Escape'){e.stopPropagation();e.preventDefault();hide(true)}
  if(step&&index>=0){e.preventDefault();buttons[(index+step+buttons.length)%buttons.length].focus()}
 };
 return {update,get value(){return value}};
}

export function setupWorkLinks({project,projects,projectId,toast,save,automation,esc,confirmAction,memory,remember,findNotes}){
 const dialog=document.createElement('dialog');
 dialog.id='work-links';dialog.tabIndex=-1;dialog.setAttribute('aria-label','工作入口');document.body.append(dialog);
 const $=s=>dialog.querySelector(s);
 let pid,anchor,full,query,expanded,menu,drag,busy=false,foldedSearch=false;
 const roots=()=>automation.workRoots(pid);
 const items=()=>project(pid)?.workLinks||[];
 const addressOf=item=>resolveWorkAddress(item,roots());
 const time=item=>Math.max(memory.opened[item.id]||0,item.added||0);
 const button=(action,icon,title)=>'<button type="button" class="ui-action" data-action="'+action+'" title="'+title+'" aria-label="'+title+'">'+toolbarIcon(icon)+'</button>';
 function place(){
  if(full||!dialog.open)return;
  const a=anchor.getBoundingClientRect(),w=dialog.offsetWidth,h=dialog.offsetHeight;
  dialog.style.left=Math.max(10,Math.min(innerWidth-w-10,a.right-w))+'px';
  dialog.style.top=Math.max(10,Math.min(innerHeight-h-10,a.bottom+h+16<=innerHeight?a.bottom+6:a.top-h-6))+'px';
 }
 new ResizeObserver(place).observe(dialog);
 window.addEventListener('resize',place);
 const editor=document.createElement('dialog');
 editor.id='work-editor';
 editor.tabIndex=-1;
 document.body.append(editor);
 function placeEditor(){
  if(!editor.open)return;
  const r=dialog.getBoundingClientRect(),w=editor.offsetWidth,h=editor.offsetHeight;
  const left=r.left>=w+24?r.left-w-12:r.right+w+24<=innerWidth?r.right+12:(innerWidth-w)/2;
  let top=r.top;
  if(left<r.right&&left+w>r.left){
   if(r.bottom+h+20<=innerHeight)top=r.bottom+12;
   else if(r.top>=h+20)top=r.top-h-12;
   else top=r.top+52;
  }
  editor.style.left=Math.round(left)+'px';
  editor.style.top=Math.max(8,Math.min(innerHeight-h-8,Math.round(top)))+'px';
 }
 new ResizeObserver(placeEditor).observe(editor);
 window.addEventListener('resize',placeEditor);
 editor.onclick=e=>{
  if(!busy&&e.target.closest('[data-action=close],[data-action=back]'))editor.close();
 };
 editor.oncancel=e=>{if(busy)e.preventDefault()};
 editor.onclose=()=>{if(!editor.open)editor.replaceChildren()};
 function error(msg){(editor.open?editor:dialog).querySelector('.wl-error').textContent=msg}
 function closeMenu(){menu?.remove();menu=null}
 const filters=new Set();
 function mountFilters(){
  const controls=Object.entries(types).map(([kind,[name]])=>{
   const b=document.createElement('button');
   b.type='button';b.textContent=name;b.dataset.kind=kind;
   b.dataset.toggleGroup='types';
   b.dataset.toggleLabel='入口类型';
   b.onclick=()=>{
    if(filters.has(kind))filters.delete(kind);else filters.add(kind);
    if(filters.size===controls.length)filters.clear();
    paint();rows();
   };
   return b;
  });
  const sort=$('[data-action=recent]');
  function updateSort(){
   sort.setAttribute('aria-pressed',String(memory.recent));
   sort.title=memory.recent?'最近使用 · 点击恢复自定义排序':'自定义排序 · 点击按最近使用排序';
  }
  updateSort();
  sort.onclick=()=>{
   memory.recent=!memory.recent;
   updateSort();remember();rows();
  };
  const notes=document.createElement('button');
  notes.type='button';notes.textContent='显示备注';
  notes.dataset.toggleGroup='notes';notes.dataset.toggleLabel='列表显示';
  notes.setAttribute('aria-pressed',String(memory.notes));
  notes.onclick=()=>{
   memory.notes=!memory.notes;
   notes.setAttribute('aria-pressed',String(memory.notes));
   remember();rows();
  };
  const picker=mountChecklistMenu($('header'),[...controls,notes],{before:$('[data-action=add]')});
  const summary=picker.querySelector('summary');
  function paint(){
   summary.title=filters.size?'入口筛选 · '+controls.filter(b=>filters.has(b.dataset.kind)).map(b=>b.textContent).join('、'):'入口筛选';
   summary.setAttribute('aria-label',summary.title);
   picker.classList.toggle('wl-filtered',filters.size>0);
   for(const b of controls)b.setAttribute('aria-pressed',String(filters.has(b.dataset.kind)));
  }
  paint();
 }
 const heading='<strong>'+toolbarIcon('work')+'工作入口</strong>';
 function list(){
  closeMenu();
  const search=full||items().length>6||query;
  dialog.innerHTML='<header class="wl-heading">'+heading+
   (search?button('search','search','搜索工作入口')+'<input type="search" class="wl-inline-search" placeholder="搜索名称、备注或地址" aria-label="搜索工作入口" value="'+esc(query)+'">':'')+
   button('recent','clock','最近使用')+button('add','plus','添加工作入口')+(full?button('close','close','关闭'):'')+'</header>'+
   '<div class="wl-list scrollbar-safe-actions"></div><div role="alert" class="wl-error"></div>';
  if(search){
   const field=$('.wl-inline-search'),toggle=$('[data-action=search]');
   function show(open){
    field.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
   }
   show(!!query);
   toggle.onclick=()=>{
    if(field.hidden){show(true);field.focus()}
    else {field.value=query='';show(false);rows()}
   };
   field.oninput=()=>{query=field.value;foldedSearch=false;rows()};
   field.onblur=e=>{if(!query&&e.relatedTarget!==toggle)show(false)};
  }
  mountFilters();
  rows();
 }
 function rows(){
  closeMenu();
  const visible=items().filter(i=>(!filters.size||filters.has(isProjectLink(i.address)?'chat':i.kind))&&clean(query.trim()).split(/\s+/).every(k=>clean(i.name+' '+(i.note||'')+' '+i.address+' '+(i.root||'')).includes(k)));
  const pins=visible.filter(i=>i.pinned&&!i.done),active=visible.filter(i=>!i.pinned&&!i.done),done=visible.filter(i=>i.done);
  if(memory.recent)active.sort((a,b)=>time(b)-time(a));
  const show=query.trim()?!foldedSearch:expanded;
  function row(i){
   const address=addressOf(i),[label,icon]=isProjectLink(i.address)?['ChatGPT 项目','workCode']:Object.hasOwn(types,i.kind)?types[i.kind]:types.web;
   const date=new Date(time(i)),opened=memory.opened[i.id],meta=(opened?'打开于 ':'添加于 ')+date.toLocaleString('zh-CN');
   const details=[i.name,i.note,label+' · '+meta,address||'未找到对应的项目资料夹'].filter(Boolean).join('\n');
   const canDrag=!i.done&&(i.pinned||!memory.recent)&&!query&&!filters.size;
   return '<div class="wl-row" data-id="'+esc(i.id)+'" draggable="'+canDrag+'">'+
    '<button class="wl-open" data-action="open" title="'+esc(details)+'">'+workIcon(i)+
    (icon==='workChat'||icon==='workCode'?'<small class="wl-kind">'+(i.kind==='code'?'work':'chat')+'</small>':'')+
    '<span class="wl-name"><span>'+esc(i.name)+'</span>'+(memory.notes&&i.note?'<small>'+esc(i.note)+'</small>':'')+'</span></button>'+
    (full?button('edit','edit','编辑入口'):'')+
    (i.pinned&&!i.done?'<span class="wl-pin" aria-label="已置顶">'+toolbarIcon('workPin')+'</span>':'')+
    button('menu','more','更多操作')+'</div>';
  }
  $('.wl-list').innerHTML=visible.length?pins.map(row).join('')+(pins.length&&active.length?'<hr>':'')+active.map(row).join('')+
   (done.length?'<button class="wl-fold" data-action="fold" aria-expanded="'+show+'">'+(show?'⌄':'›')+'　已完成　'+done.length+'</button>'+(show?done.map(row).join(''):''):''):
   '<div class="wl-empty">'+(items().length?'没有匹配的入口':'点击 ＋ 或直接粘贴链接、文件路径')+'</div>';
 }
 function edit(item,initial='',kind){
  closeMenu();
  const $=s=>editor.querySelector(s);
  editor.setAttribute('aria-label',(item?'编辑':'添加')+'工作入口');
  editor.innerHTML='<form autocomplete="off"><header>'+
  '<button type="button" class="wl-icon-choice" aria-expanded="false" aria-controls="wl-icons"></button>'+
  '<input required maxlength="180" name="title" aria-label="入口名称" placeholder="入口名称" autocomplete="off">'+button('close','close','关闭')+'</header>'+
  '<div id="wl-icons" role="group" aria-label="选择图标" hidden></div>'+
  '<div class="wl-location"><label for="wl-address">地址<small class="wl-info"></small></label>'+
  '<div class="wl-address"><input id="wl-address" name="address" required maxlength="8192" placeholder="粘贴链接或文件路径" autocomplete="off">'+
  (window.journalWindowsHost?button('file','workFile','选择文件'):'')+
  button('choose','folder',window.journalWindowsHost?'选择文件夹':'选择文件或文件夹')+'</div></div>'+
  '<label>进度备注<textarea data-plain-text name="progress" maxlength="2000" rows="2" placeholder="做到哪一步了？下次从哪里继续？"></textarea></label><div role="alert" class="wl-error"></div>'+
  '<footer><label><input type="checkbox" name="pin"> 置顶</label><button type="button" data-action="back">取消</button><button type="submit" class="primary">'+(item?'保存':'添加')+'</button></footer></form>';
  if(!editor.open)editor.showModal();
  editor.scrollTop=0;
  placeEditor();
  const form=$('form'),{address,title,pin}=form.elements;
  let hint=item?.kind||kind,auto=!item;
  const icons=iconChoice(form,item?.icon||'');
  form.elements.progress.value=item?.note||'';
  pin.checked=!!item?.pinned;title.value=item?.name||'';
  function update(){
   const parsed=parseWorkAddress(address.value,hint);
   icons.update(parsed);
   if(auto)title.value=parsed?.name.slice(0,180)||'';
   const root=parsed&&bindAddress(parsed,roots()).root;
   $('.wl-info').textContent=parsed?(root?'项目资料夹 · '+root:local(parsed.address)?'完整路径 · 仅适用于相同路径':types[parsed.kind][0]):'';
   const isLink=!!parsed&&!local(parsed.address),chooseIcon=parsed?.kind==='file'?'workFile':'folder';
   for(const button of form.querySelectorAll('.wl-address [data-action=file],.wl-address [data-action=choose]')){
    button.hidden=isLink;
    if(!isLink&&button.dataset.action==='choose'){button.innerHTML=toolbarIcon(chooseIcon);button.title=chooseIcon==='workFile'?'选择文件':'选择文件夹';button.setAttribute('aria-label',button.title)}
   }
  }
  function fill(value,kind){
   hint=kind;address.value=value;update();
   const parsed=parseWorkAddress(value,kind);
   if(parsed){address.value=parsed.address;title.focus();if(!item)title.select()}else if(value)address.focus();else editor.focus({preventScroll:true});
  }
  title.oninput=()=>auto=false;
  address.oninput=()=>{hint=null;update()};
  address.onpaste=e=>{const text=e.clipboardData.getData('text/plain');if(parseWorkAddress(text)){e.preventDefault();fill(text)}};
  form.onclick=async e=>{
   const b=e.target.closest('[data-action]');if(!b)return;
   const action=b.dataset.action;
   if(!['choose','file','root','other'].includes(action))return;
   const bound=roots(),parsed=parseWorkAddress(address.value,hint);
   let initial=bound[0]?.path||'';
   if(parsed&&local(parsed.address)){
    initial=parsed.kind==='folder'?parsed.address:parsed.address.slice(0,Math.max(parsed.address.lastIndexOf('/'),parsed.address.lastIndexOf(String.fromCharCode(92))));
   }
   if(!window.journalWindowsHost&&bound.length>1&&action==='choose'){
    const options=document.createElement('div');
    options.className='wl-roots';
    options.innerHTML='<strong>从项目资料夹选择</strong>'+bound.map((r,i)=>'<button type="button" data-action="root" data-root="'+i+'" title="'+esc(r.path)+'">'+toolbarIcon('folder')+esc(leaf(r.path))+'</button>').join('')+'<button type="button" data-action="other">浏览其他位置…</button>';
    $('.wl-roots')?.remove();$('.wl-location').append(options);return;
   }
   if(action==='root')initial=bound[Number(b.dataset.root)].path;
   if(action==='other')initial='';
   $('.wl-roots')?.remove();
   let path,kind;
   if(window.journalWindowsHost){
    if(action==='file'){path=await window.journalWorkFile(initial);kind='file'}
    else {path=(await window.journalChooseFolder())[0];kind='folder'}
   }else{
    const result=await automation.native('workChoose',{initial});
    if(result.unsupported)return error('请在桌面端选择，或直接粘贴路径');
    ({path,kind}=result);
   }
   if(path&&form.isConnected)fill(path,kind);
  };
  form.onsubmit=async e=>{
   e.preventDefault();
   const parsed=parseWorkAddress(address.value,hint);
   if(!parsed||!title.value.trim())return error('请填写名称和有效的网页、Codex 链接或本地绝对路径');
   const data=bindAddress(parsed,roots());
   const entry={id:item?.id||crypto.randomUUID(),added:item?.added||Date.now(),...data,...(icons.value?{icon:icons.value}:{}),name:title.value.trim(),note:form.elements.progress.value.trim(),pinned:pin.checked,done:!!item?.done};
   if(items().some(i=>i.id!==entry.id&&addressOf(i)===parsed.address))return error('这个地址已添加，可在列表中搜索或恢复');
   if(await change(all=>{
    if(!item){all.unshift(entry);return}
    const index=all.findIndex(i=>i.id===item.id);
    if(index<0)throw Error('入口已移除，请返回列表');
    all[index]=entry;
   })){
    editor.close();rows();
   }
  };
  fill(item?addressOf(item):initial,hint);
  if(item&&!address.value)error('未找到绑定资料夹，请重新选择 · '+item.root+'/'+item.address);
 }
 async function change(fn){
  if(busy)return false;
  busy=true;
  try{if(await save(pid,fn))return true;error('保存失败，请检查同步状态后重试')}catch(e){error(e.message)}finally{busy=false}
  return false;
 }
 function more(row,item){
  closeMenu();
  menu=document.createElement('div');menu.className='wl-menu';menu.dataset.id=item.id;
  const options=[['pin',item.pinned?'取消置顶':'置顶'],['edit','编辑'],['done',item.done?'恢复为进行中':'标记为已完成'],['copy','复制地址'],['remove','删除']];
  if(!item.done&&(item.pinned||!memory.recent)&&!query&&!filters.size){
   const group=items().filter(i=>!i.done&&!!i.pinned===!!item.pinned);
   if(group[0]!==item)options.splice(1,0,['up','上移']);
   if(group.at(-1)!==item)options.splice(1,0,['down','下移']);
  }
  if(findNotes&&!document.querySelector('dialog[open]:not(#work-links)'))options.splice(-1,0,['refs','相关记录']);
  const icons={refs:'link',pin:'workPin',edit:'edit',done:item.done?'restore':'done',copy:'workCopy',remove:'workTrash',up:'workUp',down:'workDown'};
  menu.innerHTML=options.map(([id,text])=>(id==='remove'?'<hr>':'')+'<button data-action="'+id+'">'+toolbarIcon(icons[id])+text+'</button>').join('');
  dialog.append(menu);
  const r=row.getBoundingClientRect(),d=dialog.getBoundingClientRect();
  if(menu.showPopover){
   menu.setAttribute('popover','manual');menu.showPopover();
   menu.style.position='fixed';menu.style.inset='auto';menu.style.margin='0';
   menu.style.left=Math.max(8,r.right-menu.offsetWidth)+'px';
   menu.style.top=Math.max(8,Math.min(innerHeight-menu.offsetHeight-8,r.bottom-2))+'px';
  }else
  menu.style.top=Math.max(6,Math.min(d.height-menu.offsetHeight-8,r.bottom-d.top))+'px';
  menu.querySelector('button').focus({preventScroll:true});
 }
 setupMentions({projects,projectId,
  open:(owner,item)=>open(item,owner)
 });
 async function open(item,owner){
  const fail=msg=>owner?toast(msg,true):error(msg);
  if(!item)return fail('工作入口已删除或暂不可用');
  const address=resolveWorkAddress(item,automation.workRoots(owner||pid)),parsed=address&&parseWorkAddress(address,item.kind);
  if(!parsed)return fail('地址无效或找不到绑定资料夹，请编辑入口');
  let ok;
  try{
   if(window.journalWorkOpen)ok=await window.journalWorkOpen(parsed.address);
   else{
    const res=await automation.native('workOpen',{address:parsed.address});
    if(res.unsupported&&['web','chat'].includes(parsed.kind)){window.open(parsed.address,'_blank','noopener,noreferrer');ok=true}
    else ok=res.ok;
   }
  }catch{ok=false}
  if(!ok)return fail('无法打开，请检查地址、文件权限或客户端是否可用');
  memory.opened[item.id]=Date.now();remember();if(!owner)dialog.close();
 }
 dialog.addEventListener('scroll',e=>{if(e.target!==menu)closeMenu()},true);
 window.addEventListener('resize',closeMenu);
 dialog.oncontextmenu=e=>{
  const row=e.target.closest('.wl-row');if(!row)return;
  e.preventDefault();more(row,items().find(i=>i.id===row.dataset.id));
 };
 dialog.onclick=async e=>{
  if(busy)return;
  const b=e.target.closest('[data-action]'),action=b?.dataset.action;
  const row=e.target.closest('[data-id]'),item=row&&items().find(i=>i.id===row.dataset.id);
  const hadMenu=menu;
  closeMenu();
  if(!action){
   if(!hadMenu&&e.target===dialog&&!editor.open){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}
   return;
  }
  error('');
  switch(action){
   case 'close':return dialog.close();
   case 'add':{
    edit();
    try{
     const form=editor.querySelector('form');
     let value='',kind;
     if(window.journalMacHost){
      ({value='',kind}=await automation.native('workClipboard'));
     }else if((await navigator.permissions?.query({name:'clipboard-read'}))?.state==='granted'){
      value=await navigator.clipboard.readText();
     }
     if(!editor.open||document.activeElement!==editor)return;
     if(form.isConnected&&!form.querySelector('.wl-icon-choice[aria-expanded=true]')&&!form.elements.address.value&&!form.elements.title.value&&!form.elements.progress.value&&!form.elements.pin.checked&&parseWorkAddress(value,kind))edit(null,value,kind);
    }catch{}
    return;
   }
   case 'fold':if(query.trim())foldedSearch=!foldedSearch;else expanded=!expanded;return rows();
  }
  if(!item)return;
  if(action==='menu')return hadMenu?.dataset.id===item.id?null:more(row,item);
  if(action==='refs'){dialog.close();return findNotes('#journal-work/'+pid+'/'+item.id,item.name)}
  if(action==='open')return open(item);
  if(action==='edit')return edit(item);
  if(action==='copy'){
   try{await navigator.clipboard.writeText(addressOf(item)||item.address)}catch{error('无法复制，请在编辑中选择地址')}
   return;
  }
  if(action==='remove'&&!await confirmAction('删除工作入口？','仅移除「'+item.name+'」的入口，原文件或对话会保留。'))return;
  if(await change(all=>{
   const index=all.findIndex(i=>i.id===item.id);
   if(index<0)return;
   if(action==='remove')all.splice(index,1);
   else if(action==='up'||action==='down'){
    const group=all.filter(i=>!i.done&&!!i.pinned===!!item.pinned);
    const other=group[group.indexOf(all[index])+(action==='up'?-1:1)];
    if(other){const target=all.indexOf(other);[all[index],all[target]]=[other,all[index]]}
   }
   else if(action==='pin')all[index].pinned=!item.pinned;
   else if(action==='done')all[index].done=!item.done;
  }))list();
 };
 dialog.onpaste=e=>{
  if(editor.open)return;
  const value=e.clipboardData.getData('text/plain');
  if(e.target.matches('input')&&!parseWorkAddress(value))return;
  if(value){e.preventDefault();edit(null,value)}
 };
 dialog.ondragstart=e=>{
  drag=e.target.closest('.wl-row[draggable=true]')?.dataset.id;
  if(!drag)return e.preventDefault();
  e.dataTransfer.setData('text/plain',drag);e.dataTransfer.effectAllowed='move';
 };
 const clearDrop=()=>$('.wl-drop')?.classList.remove('wl-drop');
 dialog.ondragend=()=>{drag=null;clearDrop()};
 dialog.ondragover=e=>{
  if(!editor.open&&e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';return}
  clearDrop();
  const row=e.target.closest('.wl-row[draggable=true]');
  if(drag&&row&&row.dataset.id!==drag&&!!items().find(i=>i.id===drag)?.pinned===!!items().find(i=>i.id===row.dataset.id)?.pinned){
   e.preventDefault();row.classList.add('wl-drop');
  }
 };
 dialog.ondrop=async e=>{
  e.preventDefault();
  if(!editor.open&&e.dataTransfer.files.length){
   const result=await automation.native('workDrop',{name:e.dataTransfer.files[0].name});
   if(result.path)edit(null,result.path,result.kind);
   else error('请点击 ＋ 选择文件或粘贴完整路径');
   return;
  }
  const id=drag,target=e.target.closest('.wl-drop')?.dataset.id;
  if(!id||!target)return;
  if(await change(all=>{
   const from=all.findIndex(i=>i.id===id),to=all.findIndex(i=>i.id===target);
   if(from>=0&&to>=0)all.splice(to,0,all.splice(from,1)[0]);
  }))rows();
 };
 dialog.oncancel=e=>{
  if(menu||busy){e.preventDefault();if(menu)closeMenu()}
 };
 dialog.onclose=()=>{closeMenu();dialog.replaceChildren()};
 document.addEventListener('click',e=>{
  const trigger=e.target.closest('[data-work]');if(!trigger)return;
  const scope=trigger.dataset.work;
  full=scope==='project';pid=full?trigger.dataset.pid:document.getElementById(scope+'-project').value;
  if(!project(pid))return;
  anchor=trigger;query='';filters.clear();expanded=false;
  dialog.className=full?'wl-full':'wl-quick';dialog.removeAttribute('style');
  list();dialog.showModal();dialog.focus({preventScroll:true});place();
 });
 return {open:(owner,id)=>open(project(owner)?.workLinks?.find(item=>item.id===id),owner)};
}
