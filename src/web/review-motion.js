// Keep only the previous project shares, never references to replaced rows.
const previous=new WeakMap();

export function updateAllocations(host,selectingRange){
 if(selectingRange){previous.delete(host);return}
 const before=previous.get(host);
 const rows=host.querySelectorAll('.allocation[data-project]');
 const next=new Map();
 // Bound the number of animated widths on long project lists.
 const animate=before&&rows.length<=24&&host.closest('details[open]');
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
