// Animate the rendered result, without deferring the action or the save.
// Only watch the affected list during a user-initiated reorder.
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const pending=new WeakMap();
function watchOrder(host,selector,key){
 if(!host||reduced())return;
 pending.get(host)?.();
 const rows=()=>[...host.querySelectorAll(selector)];
 const items=rows();
 if(items.length<2||items.length>80)return;
 const order=items.map(key);
 const starts=new Map(items.map((row,i)=>[order[i],row.getBoundingClientRect().top]));
 const scroll=host.scrollTop;
 const observer=new MutationObserver(()=>{
  if(!host.isConnected||reduced()||host.scrollTop!==scroll)return stop();
  const next=rows();
  if(next.length!==starts.size||next.some(row=>!starts.has(key(row))))return stop();
  if(next.every((row,i)=>key(row)===order[i]))return;
  stop();
  const moves=next.map(row=>[row,starts.get(key(row))-row.getBoundingClientRect().top]);
  for(const [row,dy] of moves){
   if(!dy||!row.offsetHeight)continue;
   // A long drop settles at the destination instead of flying over unrelated rows.
   const distance=Math.abs(dy)>120?Math.sign(dy)*8:dy;
   row.animate([{translate:'0 '+distance+'px'},{translate:'0 0'}],{duration:185,easing:'cubic-bezier(.2,.78,.26,1)'});
  }
 });
 const timer=setTimeout(stop,1200);
 function stop(){clearTimeout(timer);observer.disconnect();pending.delete(host)}
 pending.set(host,stop);
 observer.observe(host,{childList:true,subtree:true});
}
function workOrder(){watchOrder(document.querySelector('#work-links .wl-list'),'.wl-row',row=>row.dataset.id)}

// The anchor may move to the opposite side on every open. Read the placement
// already provided by each menu, without measuring it again during animation.
document.addEventListener('beforetoggle',event=>{
 const el=event.target;
 if(event.newState==='open'&&el.matches('.checklist-menu-popover,.project-picker-menu')){
  el.style.transformOrigin=(el.classList.contains('project-picker-menu')?'left ':'right ')+(el.style.top==='auto'?'bottom':'top');
 }
},true);

document.addEventListener('click',event=>{
 if(reduced())return;
 const el=event.target;
 if(el.closest('[data-sort-id]')){
  watchOrder(document.getElementById('project-list'),'.project-list-row',row=>row.querySelector('[data-select-project]').dataset.selectProject);
 }else if(el.closest('#work-links :is([data-action=recent],[data-action=up],[data-action=down])'))workOrder();
 else if(el.matches('.weekly-goal input[type=checkbox],#deadline-done')){
  el.classList.toggle('motion-check',el.checked);
 }
},true);

let source;
function finishDrag(){
 source?.classList.remove('motion-drag');
 source=null;
}
document.addEventListener('dragstart',event=>{
 const row=event.target.closest('#work-links .wl-row[draggable=true]');
 if(!row||event.defaultPrevented)return;
 source=row;
 // Let the OS capture an opaque drag image first.
 requestAnimationFrame(()=>{if(source===row)row.classList.add('motion-drag')});
});
document.addEventListener('dragend',finishDrag,true);
document.addEventListener('drop',event=>{
 if(source&&event.target.closest('#work-links .wl-drop'))workOrder();
 finishDrag();
},true);
