import {headings,marks} from './notebook-index.js';
import {workMentions} from './work-mentions.js';
import {desktopIcon} from './desktop-icons.js';
import {toolbarIcon} from './toolbar-icons.js';

const noteLink=/^#journal-note\/([\w-]{1,80})(?:\/(\d{4}-\d{2}-\d{2}))?(?:\/section\/([^/]+))?$/;
export function setupSlash({projects,entries,open}){
 let hover,timer,preview;
 function hide(){
  clearTimeout(timer);hover=null;
  preview?.remove();preview=null;
 }
 function show(link){
  const match=noteLink.exec(link.getAttribute('href'));
  if(!match||!link.isConnected)return;
  const [,pid,date,section]=match,p=projects().find(p=>p.id===pid);
  const note=date?entries().find(e=>e.projectId===pid&&e.date===date)?.note:p?.note;
  const title=sectionTitle(section),at=title?note?.indexOf(title):-1;
  preview=document.createElement('aside');
  preview.className='journal-note-tip';preview.setAttribute('popover','manual');
  const heading=document.createElement('strong'),summary=document.createElement('span');
  heading.textContent=[p?.name||'笔记不存在',date||'总体笔记'].join(' · ');
  summary.textContent=note?.slice(Math.max(0,at),Math.max(0,at)+360).replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').trim()||'暂无内容';
  preview.append(heading,summary);
  (link.closest('dialog')||document.body).append(preview);preview.showPopover?.();
  const r=link.getBoundingClientRect(),w=preview.offsetWidth,h=preview.offsetHeight;
  preview.style.left=Math.max(8,Math.min(innerWidth-w-8,r.left))+'px';
  preview.style.top=Math.max(8,r.bottom+h+14>innerHeight?r.top-h-6:r.bottom+6)+'px';
 }
 function sectionTitle(value){try{return decodeURIComponent(value||'')}catch{return ''}}
 document.addEventListener('pointerover',e=>{
  const link=e.target.closest('a[href^="#journal-note/"]');
  if(link===hover)return;
  hide();
  if(link){hover=link;timer=setTimeout(()=>show(link),360)}
 });
 document.addEventListener('pointerout',e=>{if(hover&&!hover.contains(e.relatedTarget))hide()});
 document.addEventListener('scroll',hide,true);
 document.addEventListener('keydown',hide,true);
 document.addEventListener('pointerdown',hide,true);
 window.addEventListener('blur',hide);
 workMentions.slash=(input,editor,options,choose)=>picker(input,editor,options,choose,projects,entries);
 // A link click may replace the whole editor. Finish the editor's native
 // mouse transaction before the host destroys its ProseMirror context.
 document.addEventListener('mousedown',event=>{
  if(event.target.closest('.ProseMirror a[href^="#journal-note/"]'))event.preventDefault();
 },true);
 document.addEventListener('click',event=>{
  if(event.target.closest('a[href^="#journal-mark/"]')){event.preventDefault();event.stopPropagation();return}
  const link=event.target.closest('a[href^="#journal-note/"]');
  if(!link)return;
  event.preventDefault();
  const match=noteLink.exec(link.getAttribute('href'));
  if(match){event.stopPropagation();setTimeout(()=>open(match[1],match[2]||'',sectionTitle(match[3])),0)}
 },true);
}

function picker(input,editor,options,choose,projects,entries){
 const shell=input.closest('.editor-label,.project-detail-section')||input.parentElement;
 const actions=[
  ...['一级标题','二级标题','三级标题'].map((label,i)=>({
   id:'heading',label,level:i+1,icon:'<b>H'+(i+1)+'</b>',hint:'#'.repeat(i+1),alias:'h'+(i+1)
  })),
  {id:'paragraph',label:'正文',icon:desktopIcon('layout'),alias:'text'},
  {id:'mark',label:'标记段落',icon:toolbarIcon('flag'),hint:'/mark',alias:'mark'},
  {id:'work',label:'引用工作入口',icon:toolbarIcon('work'),hint:'@',alias:'work'},
  {id:'project',label:'引用项目笔记',icon:toolbarIcon('link'),alias:'note project'},
  {id:'daily',label:'引用每日记录',icon:toolbarIcon('calendar'),alias:'day daily'},
  {id:'section',label:'引用笔记标题',icon:toolbarIcon('outline'),hint:'/section',alias:'section'},
  {id:'code',label:'代码块',icon:desktopIcon('code'),hint:'```',alias:'code'},
  {id:'table',label:'插入表格',icon:desktopIcon('table'),alias:'table',after:()=>shell.querySelector('.md-table-insert').click()},
  {id:'image',label:'插入图片',icon:desktopIcon('image'),alias:'image',after:()=>shell.querySelector('.md-image-insert').click()}
 ].filter(a=>options[a.id]!==false);
 const panel=document.createElement('div');
 panel.className='work-suggest slash-picker';panel.setAttribute('popover','manual');
 panel.innerHTML='<header><strong>插入与格式</strong><small>输入关键词筛选</small></header><div class="work-results"></div>';
 panel.onmousedown=e=>e.preventDefault();
 (editor.closest('dialog')||document.body).append(panel);
 panel.showPopover?.();
 const list=panel.lastElementChild;
 let candidates=actions,results=[],selected=0,coords,lastQuery,lastCandidates;
 function position(){
  if(!coords||!panel.isConnected)return;
  const r=coords(),above=r.top>innerHeight-r.bottom&&innerHeight-r.bottom<300;
  panel.style.maxHeight=Math.max(64,Math.min(334,(above?r.top:innerHeight-r.bottom)-12))+'px';
  panel.style.left=Math.max(6,Math.min(innerWidth-panel.offsetWidth-6,r.left-8))+'px';
  panel.style.top=(above?r.top-6-panel.offsetHeight:r.bottom+6)+'px';
 }
 function highlight(i){
  list.children[selected]?.classList.remove('selected');
  selected=i;
  const row=list.children[i];if(!row)return;
  row.classList.add('selected');
  if(row.offsetTop<list.scrollTop)list.scrollTop=row.offsetTop;
  if(row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=row.offsetTop+row.offsetHeight-list.clientHeight;
 }
 function select(item){
  if(!item)return;
  if(item.id==='mark'||item.id==='section'){
   if(item.id==='mark'){
    candidates=Object.entries(marks).map(([id,label])=>({label,alias:id,hint:id,icon:item.icon,link:'#journal-mark/'+id}));
   }else{
    const all=projects(),byId=new Map(all.map(p=>[p.id,p]));
    const records=[...all,...entries().filter(e=>e.note&&byId.has(e.projectId)).sort((a,b)=>b.date.localeCompare(a.date))];
    candidates=records.flatMap(record=>{
     const p=record.projectId?byId.get(record.projectId):record;
     return headings(record.note).map(({title,level})=>({
      label:title,hint:p.name+(record.date?' · '+record.date:''),icon:'<b>H'+level+'</b>',
      link:'#journal-note/'+p.id+(record.date?'/'+record.date:'')+'/section/'+encodeURIComponent(title).replaceAll('(','%28').replaceAll(')','%29')
     }));
    });
   }
   panel.querySelector('strong').textContent=item.label;
   panel.querySelector('small').textContent=item.id==='mark'?'选择标记':'项目、日期或标题';
   choose({reset:true});render('');
  }else if(item.id==='project'||item.id==='daily'){
   const all=projects(),daily=item.id==='daily';
   const byId=new Map(all.map(p=>[p.id,p]));
   const records=daily?entries().filter(e=>e.note?.trim()&&byId.has(e.projectId)).sort((a,b)=>b.date.localeCompare(a.date)):all;
   candidates=records.map(record=>{
    const p=daily?byId.get(record.projectId):record;
    const date=daily?record.date:'';
    return {label:p.name+(date?' · '+date:''),hint:p.group,alias:daily?record.note.slice(0,140):'',icon:item.icon,
     link:'#journal-note/'+p.id+(date?'/'+date:'')};
   });
   panel.querySelector('strong').textContent=item.label;
   panel.querySelector('small').textContent=daily?'项目名、日期或摘要':'项目名或分组';
   choose({reset:true});render('');
  }else choose(item);
 }
 function render(query){
  const key=query.normalize('NFC').toLowerCase();
  // Composition and caret decorations may update the view between arrow and Enter.
  // Keep the highlighted command until the query or list actually changes.
  if(lastCandidates===candidates&&lastQuery===key){position();return results.length>0||candidates!==actions}
  lastQuery=key;lastCandidates=candidates;
  results=candidates.filter(o=>[o.label,o.alias,o.hint].some(v=>v?.normalize('NFC').toLowerCase().includes(key))).slice(0,80);
  if(!results.length&&candidates===actions)return false;
  list.replaceChildren();
  for(const [i,item] of results.entries()){
   const row=document.createElement('button');row.type='button';
   row.innerHTML=item.icon+'<span></span><small></small>';
   row.querySelector('span').textContent=item.label;
   row.lastChild.textContent=item.hint||'';
   row.title=item.label;
   row.onpointermove=()=>highlight(i);row.onclick=()=>select(item);list.append(row);
  }
  if(!results.length)list.textContent='没有匹配的笔记';
  position();highlight(0);return true;
 }
 const scroll=e=>{if(!panel.contains(e.target))position()};
 document.addEventListener('scroll',scroll,true);window.addEventListener('resize',position);
 return {
  update(query,locate){coords=locate;return render(query)},
  key(key){
   if(!results.length)return false;
   if(key==='ArrowDown'||key==='ArrowUp'){highlight((selected+(key==='ArrowDown'?1:-1)+results.length)%results.length);return true}
   if(key==='Enter'||key==='Tab'){select(results[selected]);return true}
   return false;
  },
  destroy(){document.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',position);panel.remove()}
 };
}
