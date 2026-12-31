import {bulkEligible} from './minute-suggestions.js';
import {unionSpans} from './auto-timeline.js';
import {dedupeFileChanges,suggestTimeSlots,availableSuggestions} from './time-suggestions.js';
const dateKey=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const localMinute=ts=>{const d=new Date(ts*1000);return d.getHours()*60+d.getMinutes()+d.getSeconds()/60};
export function evidenceGuides(evidence,day){const activities=[],files=[],idle=[],seen=new Set();for(const e of evidence.filter(e=>e.date===day)){
  if(e.kind==='idle'){idle.push({start:localMinute(e.bucketStart),mask:e.idleMask,deviceId:e.deviceId});continue}
  if(e.kind==='activity'){if(e.bucketStart){const start=localMinute(e.bucketStart);activities.push({id:e.id,deviceId:e.deviceId,start,end:start+15,seconds:e.seconds,boundaryMask:e.boundaryMask,unmatchedMask:e.unmatchedMask,minuteSeconds:e.minuteSeconds,cellSeconds:e.cellSeconds,visionClues:e.visionClues,app:e.app||'应用',name:e.app,projectId:e.projectId,basis:e.attribution||{},device:e.deviceName||''});continue}const spans=unionSpans(e.spans||[]);for(const span of spans){const start=localMinute(span.start),end=Math.min(1440,start+(span.end-span.start)/60),id=`${e.deviceId||e.deviceName}/${e.projectId}/${e.app}/${e.name}/${span.start}/${span.end}`;if(seen.has(id))continue;seen.add(id);activities.push({id:e.id+'/'+span.start,deviceId:e.deviceId,start,end,app:e.app||'应用',name:e.name||e.app,projectId:e.projectId,basis:e.attribution||{},device:e.deviceName||''})}}
  else {const touches=e.touches?.length?e.touches:[];if(touches.length){for(const t of touches){const id=`${e.projectId}/${e.relativePath||e.name}/${t.stamp}/${Math.floor(t.at/60)}`;files.push({at:localMinute(t.at),name:e.name,path:e.path||e.relativePath||e.name,relativePath:e.relativePath||e.name,stamp:t.stamp,projectId:e.projectId,deviceId:e.deviceId,device:e.deviceName||'',bulk:!!t.bulk,...(e.source==='手记修改'?{note:true}:{})})}}else if(e.at){const t=Date.parse(e.at);if(Number.isFinite(t)&&dateKey(new Date(t))===day)files.push({at:localMinute(t/1000),name:e.name,path:e.path||e.relativePath||e.name,projectId:e.projectId,device:e.deviceName||'',legacy:true})}}
 }files.splice(0,files.length,...dedupeFileChanges(files));return {activities,files,...(idle.length?{idle}:{})};}
export function pendingSuggestionDays({evidence=[],timelineDays={},timelineRead={},dateStamps={},projectIds=[],projectNames={},rules={},context,gapMinutes=15,start,end}){
 rules=rules||{};gapMinutes=gapMinutes||15;
 const dates=[...new Set(evidence.map(e=>e.date))].filter(date=>date>=start&&date<end).sort();
 return dates.flatMap(date=>{
  if(dateStamps[date]&&timelineRead[date]===dateStamps[date])return [];
  const day=timelineDays[date]||{},guides=evidenceGuides(evidence,date);
  const blocks=[...(day.blocks||[]),...(day.applied||[])],dismissed=day.dismissed||[];
  const slots=suggestTimeSlots({...guides,projectIds,projectNames,context,gapMinutes,rules,blocks,dismissed});
  const suggestions=availableSuggestions(slots.filter(s=>bulkEligible(s,rules)),blocks,{dismissed,group:true,gapMinutes});
  return suggestions.length?[{date,count:suggestions.length,minutes:suggestions.reduce((n,s)=>n+((s.group||s.displayBucket)?(s.segments||[]).reduce((m,x)=>m+x.end-x.start,0):s.end-s.start),0),slots:suggestions.map(s=>{const slot={start:s.start,end:s.end,projectId:s.projectId};if(s.group||s.displayBucket){if(s.group)slot.group=true;slot.displayBucket=!!s.displayBucket;slot.projectIds=s.projectIds;slot.otherProjectIds=s.otherProjectIds;slot.segments=(s.segments||[]).map(({start,end,projectId})=>({start,end,projectId}))}return slot})}]:[];
 });
}

// Native hosts and an open journal run exactly the same classifier. The
// collector supplies one completed quarter plus evidence available at that tick.
export function quarterDecision(job){
 const {start,end,date,revision,configRevision}=job;
 return {start,end,date,revision,configRevision,additions:automaticQuarter(job)};
}
export function automaticQuarter({date,start,end,nowEnd,evidence,day={},rules,context,projectIds,projectNames,gapMinutes}){
 const blocks=day?.blocks||[],dismissed=day?.dismissed||[];
 const slots=suggestTimeSlots({...evidenceGuides(evidence,date),projectIds,projectNames,context,gapMinutes,rules,blocks,dismissed,nowEnd});
 const eligible=slots.filter(s=>s.minute&&!s.review&&!s.estimated&&s.projectId&&
  (s.confidence==='strong'&&rules.autoStrong||s.confidence==='medium'&&rules.autoMedium));
 return availableSuggestions(eligible,blocks,{start,end,nowEnd,dismissed,group:true})
  .flatMap(group=>group.segments.map(({projectId,start,end,confidence})=>({projectId,start,end,confidence})));
}
