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

// A saved block can cross a change of winner. Clip its display slices only,
// retaining the original id for the editor and the exact boundaries for undo.
export function segmentQuarters(blocks,visibleStart=0){
 const quarters=new Map();
 for(const b of [...blocks].sort((a,b)=>a.start-b.start)){
  for(let t=Math.max(visibleStart,Math.floor(b.start/15)*15);t<b.end;t+=15){
   if(!quarters.has(t))quarters.set(t,[]);
   quarters.get(t).push({...b,start:Math.max(b.start,t),end:Math.min(b.end,t+15)});
  }
 }
 return [...quarters].map(([start,parts])=>({start,parts}));
}

export function allocationFrames(blocks,selectedID,visibleStart=0){
 const frames=[];
 for(const {start,parts} of segmentQuarters(blocks,visibleStart)){
  const {projectId}=allocationSummary(parts);
  let frame=frames.at(-1);
  if(!frame||frame.displayEnd!==start||frame.projectId!==projectId||(!projectId&&frame.items.at(-1).id!==parts[0].id)){
   frame={displayStart:start,projectId,quarters:[],items:[]};
   frames.push(frame);
  }
  frame.displayEnd=start+15;
  frame.quarters.push({start,parts});
  for(const part of parts){
   const last=frame.items.at(-1);
   if(last?.id===part.id&&last.end===part.start)last.end=part.end;
   else frame.items.push({...part});
  }
 }
 const originals=new Map(blocks.map(b=>[b.id,b]));
 for(const frame of frames){
  const {items,projectId}=frame;
  frame.sources=items.map(b=>originals.get(b.id));
  frame.primary=frame.sources.find(b=>b.id===selectedID)||frame.sources.find(b=>b.projectId===projectId)||frame.sources[0];
  frame.others=new Set(items.map(b=>b.projectId).filter(id=>id&&id!==projectId)).size;
 }
 return frames;
}

// Only remove the portion inside the clicked frame, even if the source spans two.
export function removeSlices(blocks,items){
 const removed=new Map(items.map(item=>[item.id,item]));
 return blocks.flatMap(b=>{
  const part=removed.get(b.id);
  if(!part||part.end<=b.start||part.start>=b.end)return [b];
  const keep=[];
  if(b.start<part.start)keep.push({...b,end:part.start});
  if(b.end>part.end)keep.push({...b,start:part.end,id:keep.length?crypto.randomUUID():b.id});
  return keep;
 });
}

// Render one bar per uninterrupted project/status within a quarter. The
// overview keeps its original rows, including separate editing boundaries.
export function detailQuarters(items){
 return segmentQuarters(items).map(({start,parts})=>{
  const runs=[];
  for(const part of parts){
   const last=runs.at(-1);
   if(last&&!part.review&&!last.review&&!last.mixedVision&&!part.mixedVision&&
      !last.continuityBasis&&!part.continuityBasis&&last.end===part.start&&last.projectId===part.projectId&&
      !!last.pending===!!part.pending&&!!last.dismissed===!!part.dismissed)last.end=part.end;
   else runs.push({...part});
  }
  return {start,parts:runs};
 });
}

// IDs may change when a checkbox cuts a piece out of a longer source.
// Always resolve the visible interval against the current records.
export function coveredSlices(blocks,part){
 const slices=blocks.filter(b=>b.projectId===part.projectId&&b.start<part.end&&b.end>part.start)
  .map(b=>({...b,start:Math.max(b.start,part.start),end:Math.min(b.end,part.end)}));
 return slices.reduce((n,b)=>n+b.end-b.start,0)===part.end-part.start?slices:[];
}

export function projectRuns(items,gap=10){
 const runs=[];
 for(const b of [...items].sort((a,b)=>a.start-b.start)){
  const last=runs.at(-1);
  if(last&&b.start-last.end<=gap){
   last.end=b.end;last.items.push(b);
  }else runs.push({start:b.start,end:b.end,items:[b]});
 }
 return runs;
}

// A tied or under-budget cell stays editable but never enters bulk adoption.
export function visionReviewParts(details,occupied,start,end){
 const out=[];
 for(const [at,v] of details){
  const size=v.minute?1:5;
  if(!(v.mixed||v.multiProject)||at<start||at+size>end||occupied.some(b=>b.start<at+size&&b.end>at))continue;
  out.push({start:at,end:at+size,minute:v.minute,projectId:v.winner,projectIds:v.ids,pending:true,
   mixedVision:true,review:!v.winner?'归属待定':'需手动确认',active:v.active});
 }
 return out;
}

// These display rows must never be submitted as allocations. A click edits
// the clipped source slices, including minority projects and gaps.
export function fiveMinuteBands({start,parts}){
 const bands=[];
 for(let at=start;at<start+15;at+=5){
  const slices=parts.filter(p=>p.start<at+5&&p.end>at)
   .map(p=>({...p,start:Math.max(p.start,at),end:Math.min(p.end,at+5)}));
  if(!slices.length)continue;
  const eligible=slices.filter(p=>!p.review&&!p.dismissed);
  const {projectId,others}=allocationSummary(eligible.length?eligible:slices);
  const main=slices.find(p=>p.projectId===projectId&&!p.dismissed)||slices[0];
  bands.push({...main,start:at,end:at+5,others,slices});
 }
 return bands;
}
