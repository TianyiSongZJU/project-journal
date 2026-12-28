// Read only the snapshots already retained for undo. Never restore other projects.
export function noteRevisions(state,id,key){
 const out=[];
 for(const v of (state.history?.versions||[]).slice(0,state.history.cursor+1)){
  const s=v.snapshot;
  if(!s?.projects?.some(p=>p.id===id))continue;
  const text=(key?s.entries?.find(e=>e.projectId===id&&e.date===key):s.projects.find(p=>p.id===id))?.note||'';
  if((text||out.length)&&text!==out.at(-1)?.text)out.push({text,at:v.at});
 }
 return out.reverse();
}
export function setupNoteVersions(get){
 const dialog=document.querySelector('#history-dialog'),pane=dialog.querySelector('#note-versions');
 const [projects,dates]=pane.querySelectorAll('select'),rows=pane.querySelector('section');
 function render(){
  const {state}=get(),versions=noteRevisions(state,projects.value,dates.value);
  rows.replaceChildren();
  if(!versions.length)rows.textContent='保留的操作历史中没有这篇笔记的版本。';
  versions.forEach(({text,at},i)=>{
   const item=document.createElement('details'),title=document.createElement('summary'),body=document.createElement('pre');
   const older=versions[i+1]?.text,delta=text.length-(older?.length||0);
   title.textContent=new Date(at).toLocaleString('zh-CN')+'　'+(i?'':'当前　')+(older==null?text.length:((delta>0?'+':'')+delta))+' 字';
   body.textContent=text||'（空）';item.append(title,body);rows.append(item);
  });
 }
 function change(){
  const days=new Set();
  for(const v of get().state.history?.versions||[])for(const e of v.snapshot?.entries||[])if(e.projectId===projects.value&&e.note)days.add(e.date);
  dates.replaceChildren(new Option('总体笔记',''),...[...days].sort().reverse().map(d=>new Option(d,d)));
  render();
 }
 projects.onchange=change;dates.onchange=render;
 pane.ontoggle=()=>{
  if(!pane.open)return;
  const {state,id}=get();
  projects.replaceChildren(...state.projects.map(p=>new Option([p.group,p.name].filter(Boolean).join(' / '),p.id,false,p.id===id)));
  change();
 };
 dialog.addEventListener('close',()=>{pane.open=false;rows.replaceChildren()});
}
