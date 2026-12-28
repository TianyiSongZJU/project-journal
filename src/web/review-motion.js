// Keep only the previous project shares, never references to replaced rows.
const previous=new WeakMap();

// Reuse the new rows' slots only when the same ungrouped projects swap ranks.
// No stale measurements across window resizes, filtering or grouped layouts.
function settleRanking(rows,before){
 if(!before||rows.length!==before.size||rows.length<2||rows.length>24)return;
 const ids=rows.map(r=>r.dataset.project),oldIds=[...before.keys()];
 if(ids.every((key,i)=>key===oldIds[i])||!ids.every(key=>before.has(key)))return;
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const slots=rows.map(r=>r.parentElement.offsetTop);
 rows.forEach((r,i)=>{
  const delta=slots[oldIds.indexOf(ids[i])]-slots[i];
  if(delta)r.parentElement.style.setProperty('--rank-shift',Math.max(-48,Math.min(48,delta))+'px');
 });
}

export function updateAllocations(host,selectingRange){
 if(selectingRange){previous.delete(host);return}
 const before=previous.get(host);
 const rows=Array.from(host.querySelectorAll('.allocation[data-project]'));
 const next=new Map();
 // Bound the number of animated widths on long project lists.
 const animate=before&&rows.length<=24&&host.closest('details[open]');
 const flat=rows.length<=24&&rows.every(r=>r.parentElement.parentElement===host);
 if(animate&&flat&&before.flat)settleRanking(rows,before);
 next.flat=flat;
 for(const row of rows){
  const key=row.dataset.project,old=before?.get(key);
  const widths=Array.from(row.children,segment=>segment.style.width);
  next.set(key,widths);
  if(!animate||!old)continue;
  widths.forEach((width,index)=>{
   if(Math.abs(parseFloat(old[index])-parseFloat(width))<.1)return;
   row.children[index].style.setProperty('--previous-share',old[index]);
   row.children[index].classList.add('share-changed');
  });
 }
 previous.set(host,next);
}
