// Week ranges use the same measured columns as the heatmap.
export function setupYearWeekRange({calendar,getWeeks,getRange,onChange,onFinish}){
 let gesture=null,frame=null;
 const band=()=>calendar.querySelector('.year-week-range');
 function weekAt(x){
  const grid=calendar.querySelector('.heat-grid'),weeks=getWeeks();
  if(!grid||!weeks.length)return null;
  const style=getComputedStyle(grid),pitch=14+parseFloat(style.columnGap);
  const index=Math.max(0,Math.min(weeks.length-1,Math.floor((x-grid.getBoundingClientRect().left)/pitch)));
  return weeks[index];
 }
 function update(){
  if(!gesture)return;
  const week=weekAt(gesture.x);
  if(!week)return;
  const start=week.start<gesture.anchor.start?week.start:gesture.anchor.start;
  const end=week.end>gesture.anchor.end?week.end:gesture.anchor.end;
  const current=getRange();
  if(!current||current.start!==start||current.end!==end)onChange({start,end});
 }
 function animate(){
  if(!gesture)return;
  const rect=calendar.getBoundingClientRect(),edge=30;
  const delta=gesture.x<rect.left+edge?-Math.min(12,(rect.left+edge-gesture.x)/3):
   gesture.x>rect.right-edge?Math.min(12,(gesture.x-rect.right+edge)/3):0;
  if(delta)calendar.scrollLeft+=delta;
  update();
  frame=requestAnimationFrame(animate);
 }
 function finish(cancel=false){
  if(!gesture)return;
  const previous=gesture.previous,id=gesture.id;
  gesture=null;cancelAnimationFrame(frame);frame=null;
  if(calendar.hasPointerCapture(id))calendar.releasePointerCapture(id);
  if(cancel)onChange(previous);
  else onFinish();
 }
 calendar.addEventListener('pointerdown',event=>{
  if(event.button!==0||!event.isPrimary||!event.target.closest('.year-week-range'))return;
  const week=weekAt(event.clientX);
  if(!week)return;
  event.preventDefault();event.stopPropagation();
  band().focus({preventScroll:true});
  gesture={id:event.pointerId,anchor:week,x:event.clientX,previous:getRange()};
  calendar.setPointerCapture(event.pointerId);
  update();animate();
 });
 calendar.addEventListener('pointermove',event=>{
  if(gesture?.id===event.pointerId){gesture.x=event.clientX;update()}
 });
 calendar.addEventListener('pointerup',event=>{if(gesture?.id===event.pointerId){gesture.x=event.clientX;update();finish()}});
 calendar.addEventListener('pointercancel',()=>finish(true));
 calendar.addEventListener('lostpointercapture',()=>finish(true));
 calendar.addEventListener('scroll',()=>{if(gesture)update()});
 calendar.addEventListener('keydown',event=>{
  if(!event.target.closest('.year-week-range'))return;
  if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();if(gesture)finish(true);else onChange(null);return}
  if(!['ArrowLeft','ArrowRight','Enter',' '].includes(event.key))return;
  event.preventDefault();
  const weeks=getWeeks(),range=getRange(),direction=event.key==='ArrowLeft'?-1:1;
  if(!weeks.length)return;
  if(!range){
   const rect=calendar.getBoundingClientRect(),week=weekAt(rect.left+rect.width/2);
   if(week)onChange({start:week.start,end:week.end});
  }else if(event.key.startsWith('Arrow')){
   const first=weeks.findIndex(week=>week.start<=range.start&&week.end>=range.start);
   const last=weeks.findIndex(week=>week.start<=range.end&&week.end>=range.end);
   if(first<0||last<first)return;
   if(event.shiftKey){
    const next=weeks[Math.max(0,Math.min(weeks.length-1,last+direction))];
    onChange({start:range.start<next.start?range.start:next.start,end:range.start<next.start?next.end:range.end});
   }else{
    // Slide by one week while retaining the complete selected window at either edge.
    const count=last-first+1,index=Math.max(0,Math.min(weeks.length-count,first+direction));
    onChange({start:weeks[index].start,end:weeks[index+count-1].end});
   }
  }
  onFinish();
 });
 return {cancel:()=>finish(true)};
}
