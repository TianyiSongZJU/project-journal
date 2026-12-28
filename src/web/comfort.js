// Session-only positions. Nothing here enters the project data, undo history or sync.
const positions=new Map();
let currentWeek=()=>null;
function noteKey(input){
 const value=id=>document.getElementById(id)?.value;
 const key=(...parts)=>parts.every(Boolean)?[input.id,...parts].join('/'):null;
 switch(input.id){
  case 'project-note':
  case 'inspector-project-note':return key(input.dataset.noteHeightKey);
  case 'inspector-note':return key(input._markdownContext);
  case 'record-note':return key(value('record-project'),value('record-date'));
  case 'deadline-note':return key(value('deadline-project'),value('deadline-id'));
  case 'weekly-note':return key(currentWeek());
  default:return null;
 }
}

export function rememberNote(input,live,controller){
 let key,top=0,pending=false,version=0;
 const scroll=()=>{if(!pending&&live.clientHeight)top=live.scrollTop};
 live.addEventListener('scroll',scroll,{passive:true});
 // Tabs and dialogs can be hidden during reset. Wait until the surface has
 // real bounds instead of clamping its saved position to zero.
 const visible=new ResizeObserver(restoreScroll);
 function restoreScroll(){
  if(!pending||!live.clientHeight)return;
  live.scrollTop=top;
  pending=false;
  visible.disconnect();
 }
 function leave(){
  ++version;
  visible.disconnect();
  const view=controller.view;
  if(!key||pending||!view||view.isDestroyed)return;
  scroll();
  const {selection,doc}=view.state;
  positions.delete(key);
  positions.set(key,{top,head:selection.head,size:doc.content.size});
  if(positions.size>160)positions.delete(positions.keys().next().value);
 }
 function enter(){
  key=noteKey(input);
  const saved=positions.get(key),ticket=++version;
  top=saved?.top||0;
  pending=true;
  controller.ready.then(()=>{
   if(ticket!==version||!live.isConnected)return;
   const view=controller.view;
   if(!view||view.isDestroyed)return;
   const {selection,doc,tr}=view.state;
   // Restore a caret only. Never select a range of text that the next
   // keystroke could overwrite, or steal focus from the project picker.
   if(saved&&saved.size===doc.content.size&&selection.head!==saved.head){
    const caret=selection.constructor.near(doc.resolve(saved.head));
    if(caret.empty)view.dispatch(tr.setSelection(caret).setMeta('addToHistory',false));
   }
   visible.observe(live);
   restoreScroll();
  });
 }
 function destroy(){leave();live.removeEventListener('scroll',scroll)}
 return {leave,enter,destroy};
}

export function setupComfort({week}){
 currentWeek=week;
 const mac=window.journalMacHost||(!window.journalWindowsHost&&/Mac/.test(navigator.platform));
 for(const [id,name,shortcut,key] of [
  ['undo-action','撤销',mac?'⌘Z':'Ctrl+Z',mac?'Meta+Z':'Control+Z'],
  ['redo-action','重做',mac?'⇧⌘Z':'Ctrl+Y',mac?'Meta+Shift+Z':'Control+Y']
 ]){
  const button=document.getElementById(id);
  if(!button)continue;
  button.title=name+' · '+shortcut;
  button.setAttribute('aria-keyshortcuts',key);
 }
 // The original task button retains its full note as a tooltip and opens
 // the editor. Fade only when text actually extends past the second line.
 const tasks=document.getElementById('inspector-tasks');
 if(!tasks)return;
 const resize=new ResizeObserver(entries=>{
  for(const {target} of entries)target.classList.toggle('note-clipped',target.clientHeight>0&&target.scrollHeight>target.clientHeight+1);
 });
 function watchNotes(){
  resize.disconnect();
  for(const note of tasks.querySelectorAll('.task-note'))resize.observe(note);
 }
 new MutationObserver(watchNotes).observe(tasks,{childList:true});
 watchNotes();
}
