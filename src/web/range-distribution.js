import {summarize,addDays,parseDate} from './model.js';
// The same ordered series drives the ring, legend and weekly stacks.
export function rangeDistribution(entries,projects,estimates,range,{grouped=false,groupColors={}}={}){
 const list=entries.filter(e=>e.date>=range.start&&e.date<=range.end);
 let rows=projects.map(p=>({p,projectIds:[p.id],total:summarize(list.filter(e=>e.projectId===p.id),estimates).total})).filter(x=>x.total>0);
 if(grouped){
  const groups=new Map();
  for(const row of rows){const name=String(row.p.group||'').trim();let item=groups.get(name);if(!item){item={p:{id:'group:'+name,name:name||'未分组',color:groupColors[name]||row.p.color},projectIds:[],total:0};groups.set(name,item)}item.total+=row.total;item.projectIds.push(...row.projectIds)}
  rows=[...groups.values()];
 }
 rows.sort((a,b)=>b.total-a.total);
 const offset=(parseDate(range.start).getDay()+6)%7,weeks=[];
 for(let start=addDays(range.start,-offset);start<=range.end;start=addDays(start,7)){
  const first=start<range.start?range.start:start,last=addDays(start,6)>range.end?range.end:addDays(start,6);
  const part=list.filter(e=>e.date>=first&&e.date<=last);
  weeks.push({start:first,end:last,total:summarize(part,estimates).total,segments:rows.map(({p,projectIds})=>({id:p.id,color:p.color,total:summarize(part.filter(e=>projectIds.includes(e.projectId)),estimates).total}))});
 }
 return {rows,weeks};
}
