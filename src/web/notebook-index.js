// Built on demand from the current saved snapshot. The index never goes to disk.
const fold=s=>s.normalize('NFC').toLowerCase();
export const marks={finding:'关键结论',verify:'待验证',decision:'决策',idea:'灵感'};
const plain=text=>text.replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]*)\]\([^)]+\)/g,'$1').replace(/^\s*#{1,6}\s+/gm,'').replace(/[*`]/g,'').replace(/\s+/g,' ').trim();
const isFence=/^ {0,3}(`{3,}|~{3,})/;
export function headings(text=''){
 let fence='';
 const rows=[];
 for(const line of text.split('\n')){
  const start=isFence.exec(line)?.[1];
  if(fence){if(start?.startsWith(fence)&&line.trim()===start)fence='';continue}
  if(start){fence=start;continue}
  const match=line.match(/^ {0,3}(#{1,3})\s+(.+)/);
  if(match)rows.push({level:match[1].length,title:plain(match[2].replace(/\s+#+\s*$/,''))});
 }
 return rows;
}
export function notebookIndex(state){
 const rows=[],sources=new Map(),projects=new Map(state.projects.map(p=>[p.id,p]));
 const label=p=>[p.group,p.name].filter(Boolean).join(' / ');
 const work=new Map();
 for(const p of state.projects)for(const item of p.workLinks||[])work.set('#journal-work/'+p.id+'/'+item.id,item.name);
 function add(row,note='',extra=''){
  const refs=new Set(),counts=new Map();
  let fence='';
  const lines=[];
  for(const line of (note||'').split('\n')){
   const start=isFence.exec(line)?.[1];
   if(fence){if(start?.startsWith(fence)&&line.trim()===start)fence='';continue}
   if(start){fence=start;continue}
   const body=line.replace(/`+[^\n`]*`+/g,'');
   for(const [,ref] of body.matchAll(/(?<!!)(?:\[[^\]\n]*\])\((#journal-(?:work\/[\w-]+\/[\w-]+|note\/[\w-]+(?:\/\d{4}-\d{2}-\d{2})?))(?:\/section\/[^\s)]*)?\)/g))refs.add(ref);
   for(const [,kind] of body.matchAll(/\[[^\]]+\]\(#journal-mark\/([a-z]+)\)/g)){
    if(Object.hasOwn(marks,kind)){
     const ordinal=counts.get(kind)||0;
     counts.set(kind,ordinal+1);
     lines.push({...row,kind:'mark',text:plain(line).replace(marks[kind],'').trim(),target:'#journal-mark/'+kind,ordinal,scope:row.title,title:marks[kind],origin:row.kind});
    }
   }
  }
  const expanded=(note||'').replace(/\[@\]\((#journal-work\/[\w-]+\/[\w-]+)\)/g,(_,ref)=>work.get(ref)||'入口已失效');
  row.text=plain(expanded);
  for(const ref of refs){
   if(!sources.has(ref))sources.set(ref,[]);
   sources.get(ref).push(row);
  }
  for(const entry of [row,...lines]){
   entry.folded=fold(entry.text);
   entry.key=fold([entry.title,entry.scope,entry.folded,entry.date,extra].filter(Boolean).join(' '));
   rows.push(entry);
  }
 }
 for(const p of state.projects){
  const pid=p.id,scope=label(p);
  add({kind:'project',pid,title:p.name,scope:p.group||'项目'});
  if(p.note?.trim())add({kind:'note',pid,title:scope,scope:'总体笔记',ref:'#journal-note/'+pid},p.note);
  for(const item of p.workLinks||[])add({kind:'work',pid,id:item.id,title:item.name,scope,ref:'#journal-work/'+pid+'/'+item.id},item.note,item.address);
  for(const d of p.deadlines||[])add({kind:'deadline',pid,id:d.id,title:d.name,date:d.date,scope},d.note);
 }
 for(const e of state.entries||[]){
  const p=projects.get(e.projectId);
  if(p&&e.note?.trim())add({kind:'daily',pid:p.id,title:label(p),date:e.date,scope:'每日记录',ref:'#journal-note/'+p.id+'/'+e.date},e.note);
 }
 for(const [date,w] of Object.entries(state.weekly||{}))add({kind:'week',date,title:w.title||'周记',scope:'本周手记'},w.note,(w.goals||[]).map(g=>g.text).join(' '));
 return {rows,sources};
}
export function searchNotebook(rows,query,group='all'){
 const words=fold(query).trim().split(/\s+/).filter(Boolean);
 const results=[];
 for(const row of rows){
  if(group==='notes'?!['note','daily','week'].includes(row.kind):group!=='all'&&group!==row.kind)continue;
  if(row.kind==='mark'&&group==='all'&&!words.some(w=>row.title.includes(w)))continue;
  if(!words.every(w=>row.key.includes(w)))continue;
  const title=fold(row.title),text=row.folded,hit=words.find(w=>text.includes(w));
  const score=words.reduce((n,w)=>n+(title===w?8:title.includes(w)?4:text.includes(w)?2:1),0);
  const start=hit?Math.max(0,text.indexOf(hit)-18):0;
  results.push({row,score,hit,excerpt:(start?'…':'')+row.text.slice(start,start+160)});
 }
 return results.sort((a,b)=>b.score-a.score||(b.row.date||'').localeCompare(a.row.date||''));
}
