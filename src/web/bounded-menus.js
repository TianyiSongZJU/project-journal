// Shared bounds for toolbar menus. The top layer escapes rounded scroll containers.
const panelSelector=':scope>#filter-options,:scope>.more-popover,:scope>.project-sort-popover,:scope>.project-status-options,:scope>.dt-file-menu,:scope>.sidebar-menu,:scope.dt-zoom-control>div';
export function setupBoundedMenus(root=document){
 const active=new Set();let frame=0;
 function place(details){
  const panel=details.querySelector(panelSelector),anchor=details.querySelector(':scope>summary');if(!panel||!anchor)return;
  if(!details.open||!details.isConnected){active.delete(details);if(panel.matches(':popover-open'))panel.hidePopover();return}
  const viewport=window.visualViewport,pad=12,gap=6,left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0,width=viewport?.width||innerWidth,height=viewport?.height||innerHeight;
  if(!panel.dataset.boundedWidth)panel.dataset.boundedWidth=String(panel.getBoundingClientRect().width||300);
  const w=Math.max(0,Math.min(Number(panel.dataset.boundedWidth),width-pad*2)),r=anchor.getBoundingClientRect(),below=Math.max(0,top+height-r.bottom-pad-gap),above=Math.max(0,r.top-top-pad-gap),up=below<Math.min(320,panel.scrollHeight)&&above>below;
  const set=(key,value)=>panel.style.setProperty(key,value,'important');
  set('position','fixed');set('inset','auto');set('margin','0');set('box-sizing','border-box');set('min-width','0');set('width',w+'px');set('max-width',Math.max(0,width-pad*2)+'px');set('max-height',(up?above:below)+'px');set('overflow-y','auto');
  set('left',Math.max(left+pad,Math.min(r.right-w,left+width-w-pad))+'px');
  if(up)set('bottom',Math.max(0,innerHeight-r.top+gap)+'px');else set('top',r.bottom+gap+'px');
  if(typeof panel.showPopover==='function'){panel.setAttribute('popover','manual');if(!panel.matches(':popover-open'))panel.showPopover()}
  active.add(details);
 }
 const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{for(const details of active)place(details)})};
 root.addEventListener('toggle',event=>{if(event.target.matches?.('details'))place(event.target)},true);
 window.addEventListener('resize',schedule);window.visualViewport?.addEventListener('resize',schedule);window.visualViewport?.addEventListener('scroll',schedule);
 root.addEventListener('scroll',event=>{if(![...active].some(details=>details.querySelector(panelSelector)?.contains(event.target)))schedule()},true);
 new MutationObserver(()=>{if(active.size)schedule()}).observe(root,{childList:true,subtree:true});
}
