// Native titlebar dragging sits above WebKit, including its popover top layer.
// Exclude visible popup surfaces as well as the normal header controls.
export function setupNativeHeaderRegions(){
 if(!window.journalMacHost||!window.webkit?.messageHandlers?.journalNative)return;
 let frame=0,last='',observed=new Set();
 const resize=new ResizeObserver(()=>schedule());
 function surfaces(){return [...new Set(document.querySelectorAll('.workspace-nav,.workspace-actions,[popover]:popover-open,dialog[open],.project-picker[open]>.project-picker-menu,.filter-popover,.sidebar-menu,.windows-inspector-view-menu,.dt-file-menu,.dt-client-menu'))].filter(el=>{
  if(!el.getClientRects().length)return false;
  const style=getComputedStyle(el),r=el.getBoundingClientRect();
  return style.visibility!=='hidden'&&style.display!=='none'&&r.width>0&&r.height>0&&r.top<58&&r.bottom>0;
 })}
 function sync(){
  frame=0;
  const elements=surfaces(),next=new Set(elements);
  for(const el of observed)if(!next.has(el))resize.unobserve(el);
  for(const el of next)if(!observed.has(el))resize.observe(el);
  observed=next;
  const rects=elements.map(el=>{const r=el.getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:r.height}}),key=JSON.stringify(rects);
  if(key===last)return;
  last=key;window.webkit.messageHandlers.journalNative.postMessage({action:'headerRegions',rects});
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(sync)}
 window.journalSyncHeaderDragRegions=()=>{last='';schedule()};
 new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden','class','style']});
 document.addEventListener('toggle',schedule,true);
 document.addEventListener('scroll',schedule,true);
 document.addEventListener('transitionend',schedule,true);
 document.addEventListener('animationend',schedule,true);
 window.addEventListener('resize',schedule);
 window.visualViewport?.addEventListener('resize',schedule);
 schedule();
}
