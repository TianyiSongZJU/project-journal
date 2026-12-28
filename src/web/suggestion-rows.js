// A display group references the original segments. Never bridge a time gap.
export function suggestionRows(segments=[]){
 const rows=[];
 for(const [index,s] of segments.entries()){
  const key=JSON.stringify([s.projectId,s.confidence,!!s.bridge,[...(s.reasons||[])].sort(),[...(s.devices||[])].sort()]);
  const last=rows.at(-1);
  if(last&&last.end===s.start&&last.key===key){
   last.end=s.end;last.count++;
  }else rows.push({key,index,count:1,start:s.start,end:s.end});
 }
 return rows;
}

// Ranking is independent of the selected editor row. First occurrence wins ties.
export function allocationSummary(items){
 const totals=new Map();
 for(const b of items)if(b.projectId)totals.set(b.projectId,(totals.get(b.projectId)||0)+b.end-b.start);
 let projectId='',longest=0;
 for(const [id,duration] of totals)if(duration>longest){projectId=id;longest=duration}
 return {projectId,others:Math.max(0,totals.size-1)};
}

// The read-only geometry must never replace the exact, editable records.
export function allocationFrames(blocks,selectedID){
 const frames=[];
 for(const b of [...blocks].sort((a,b)=>a.start-b.start)){
  const start=Math.floor(b.start/15)*15,end=Math.ceil(b.end/15)*15;
  let frame=frames.at(-1);
  if(!frame||frame.displayEnd<=start){
   frame={displayStart:start,displayEnd:end,items:[],primary:b};
   frames.push(frame);
  }
  frame.displayEnd=Math.max(frame.displayEnd,end);
  frame.items.push(b);
  if(b.id===selectedID)frame.primary=b;
 }
 return frames;
}
