// Keep optional action clearance tied to real overflow, including filtered lists.
const mounted=new WeakSet();
export function setupScrollbars(root=document){
 for(const area of root.querySelectorAll('.scrollbar-safe-actions')){
  if(mounted.has(area))continue;mounted.add(area);
  let frame=0;
  function update(){
   frame=0;
   const overflowing=area.scrollHeight>area.clientHeight+1;
   area.classList.toggle('is-overflowing',overflowing);
   if(overflowing){
    const style=getComputedStyle(area);
    const gutter=Math.max(0,area.offsetWidth-area.clientWidth-parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth));
    const value=gutter+'px';
    if(area.style.getPropertyValue('--scrollbar-gutter-width')!==value)area.style.setProperty('--scrollbar-gutter-width',value);
   }else area.style.removeProperty('--scrollbar-gutter-width');
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(update)}
  new ResizeObserver(schedule).observe(area);
  new MutationObserver(schedule).observe(area,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class','style']});
  update();
 }
}
