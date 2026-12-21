// Navigation is transient and separate from edit undo/redo.
export function createNavigation(snapshot,scrollTargets,restore){
 const visits=[];
 let cursor=-1,busy=false,frame=0,enabled=false;
 function record(){
  if(!enabled||busy)return;
  const next=snapshot();
  if(visits[cursor]?.key===next.key){visits[cursor]=next;return}
  visits.splice(cursor+1,Infinity,next);
  if(visits.length>100)visits.shift();
  cursor=visits.length-1;
 }
 function schedule(){
  if(!enabled||busy||frame)return;
  frame=requestAnimationFrame(()=>{frame=0;record()});
 }
 async function move(delta){
  if(!enabled||busy||Math.abs(delta)!==1||document.querySelector('dialog[open]'))return;
  record();
  const target=cursor+delta;
  if(!visits[target])return;
  busy=true;
  try{
   if(await restore(visits[target])){
    cursor=target;
    visits[cursor]=snapshot();
   }
  }finally{busy=false}
 }
 window.journalNavigate=move;
 window.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.shiftKey||e.repeat||document.querySelector('dialog[open]'))return;
  const direction=e.key==='ArrowLeft'||e.key==='BrowserBack'?-1:e.key==='ArrowRight'||e.key==='BrowserForward'?1:0;
  if(!direction)return;
  if(!e.key.startsWith('Browser')){
   if(!(e.metaKey||e.altKey)||e.ctrlKey||e.target.closest('input,textarea,select,[contenteditable=true],[role=textbox]'))return;
  }
  e.preventDefault();e.stopPropagation();void move(direction);
 },true);
 for(const type of ['mousedown','mouseup','auxclick'])window.addEventListener(type,e=>{
  if(e.button!==3&&e.button!==4)return;
  e.preventDefault();e.stopPropagation();
  if(type==='mousedown')void move(e.button===3?-1:1);
 },true);
 document.addEventListener('scroll',e=>{
  if(busy||cursor<0||!e.target.matches)return;
  const slot=scrollTargets.findIndex(selector=>e.target.matches(selector));
  if(slot>=0)visits[cursor].scroll[slot]=[e.target.scrollLeft,e.target.scrollTop];
 },true);
 return {schedule,start(){enabled=true;record()}};
}
