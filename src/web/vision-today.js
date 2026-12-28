export function setupToday(find,projects,refreshStatus){
 const panel=find('#vision-today'),area=find('.vision-history'),list=area.querySelector('div'),img=area.querySelector('img');
 const status=panel.querySelector('[role=status]'),clear=find('#vision-clear'),refresh=find('#vision-refresh');
 const scale=find('#vision-scale'),size=find('#vision-size'),verdict=find('#vision-verdict'),raw=area.querySelector('pre'),pixels=img.parentElement;
 const endpoint='/api/auto/vision/today';
 const comparison=find('#vision-comparison'),assess=find('#vision-assess'),billing=find('#vision-billing');
 const marks=new Map();
 let records=[],active;
 function compare(){
  const groups=new Map();
  for(const r of records){
   if(!r.MaxWidth||r.Status!=='ok')continue;
   const label=r.Model+' · '+r.MaxWidth+' × '+r.MaxWidth*2/3+' · Q'+r.Quality;
   if(!groups.has(label))groups.set(label,[]);
   groups.get(label).push(r)
  }
  comparison.replaceChildren();
  for(const [label,rows] of groups){
   const rated=rows.filter(r=>marks.has(r.ID)),correct=rated.filter(r=>marks.get(r.ID)==='yes').length;
   const prices=rows.filter(r=>r.Cost!=null).map(r=>r.Cost);
   const row=document.createElement('small');
   row.textContent=label+' · '+rows.length+' 张'+(prices.length?' · 均价约 ¥'+(prices.reduce((a,b)=>a+b,0)/prices.length).toFixed(6):'')+(rated.length?' · 核对正确 '+correct+'/'+rated.length+'（'+Math.round(100*correct/rated.length)+'%）':' · 未核对');
   comparison.append(row)
  }
  for(const b of assess.querySelectorAll('button'))b.setAttribute('aria-pressed',String(marks.get(active)===b.value))
 }
 for(const b of assess.querySelectorAll('button'))b.onclick=()=>{
  if(marks.get(active)===b.value)marks.delete(active);else marks.set(active,b.value);
  compare()
 };
 let seq=0,timer,confirmTimer,confirming=false;
 function cancel(){
  clearTimeout(confirmTimer);confirming=false;clear.textContent='清空今日截图'
 }
 function reset(){
  records=[];comparison.replaceChildren();billing.textContent='';seq++;cancel();clearTimeout(timer);timer=null;zoom(false);size.textContent=verdict.textContent=raw.textContent='';list.replaceChildren();img.removeAttribute('src');area.hidden=clear.hidden=true;
  status.textContent=''
 }
 function zoom(on){
  area.classList.toggle('expanded',on);scale.textContent=on?'适应宽度':'原始尺寸';
  pixels.scrollTop=pixels.scrollLeft=0
 }
 function show(button,row){
  const id=row.ID;active=id;compare();assess.hidden=row.Status!=='ok';
  billing.textContent=(row.Input?'输入 '+row.Input+' / 输出 '+row.Output+' tokens':'')+(row.Cost!=null?' · 估算 ¥'+row.Cost.toFixed(6):'');
  size.textContent=row.Width+' × '+row.Height+' px · '+(row.Quality?'Q'+row.Quality+' · ':'')+(row.Bytes/1024).toFixed(1)+' KiB';
  const reason=row.Reason==='已采纳为线索'?'单次匹配，需结合连续采样':row.Reason;
  verdict.textContent=[row.Model,row.Choice,reason].filter(Boolean).join(' · ');
  raw.textContent=row.Reply||'无有效回复 · '+row.Status;
  pixels.scrollTop=pixels.scrollLeft=0;
  list.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
  button.setAttribute('aria-pressed','true');
  img.src=endpoint+'?id='+encodeURIComponent(id);
 }
 async function load(){
  reset();if(!panel.open||!panel.getClientRects().length)return;
  const current=seq,now=new Date();
  timer=setTimeout(load,new Date(now.getFullYear(),now.getMonth(),now.getDate()+1)-now+100);
  try{
   const res=await fetch(endpoint);if(!res.ok)throw Error();
   const {rows,failed}=await res.json();if(current!==seq)return;
   status.textContent=failed?'部分截图无法保存或读取，请检查本机存储和权限':rows.length?'已保留 '+rows.length+' 张 · 仅限今天':'暂无截图，开启保留并保存后可回看自动识别。';
   records=rows;
   const ids=new Set(rows.map(r=>r.ID));for(const id of marks.keys())if(!ids.has(id))marks.delete(id);
   if(!rows.length)return;
   area.hidden=clear.hidden=false;
   const names=new Map(projects().map(p=>[p.id,p.name]));
   for(const row of rows){
    const btn=document.createElement('button'),meta=document.createElement('small'),title=document.createElement('span');
    btn.type='button';btn.setAttribute('aria-pressed','false');
    meta.textContent=row.ID.slice(11,17).match(/../g).join(':')+' · '+row.App;
    title.textContent=row.Status!=='ok'?'请求失败':row.Project?(names.get(row.Project)||'项目已移除')+' · '+row.Confidence+'%':'未匹配';
    btn.title=meta.textContent+' · '+title.textContent;btn.append(meta,title);btn.onclick=()=>{if(active!==row.ID)show(btn,row)};list.append(btn)
   }
   list.scrollTop=0;show(list.firstChild,rows[0])
  }catch{if(seq===current)status.textContent='读取失败，请重试'}
 }
 clear.onclick=async()=>{
  if(!confirming){
   confirming=true;clear.textContent='再次点击确认清空';confirmTimer=setTimeout(cancel,4000);return
  }
  cancel();
  try{if(!(await fetch(endpoint,{method:'DELETE'})).ok)throw Error();load()}
  catch{status.textContent='部分截图无法清理，请重试'}
 };
 img.tabIndex=0;img.title='点击放大或还原';img.setAttribute('role','button');
 scale.onclick=img.onclick=()=>zoom(!area.classList.contains('expanded'));
 img.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();img.click()}};
 refresh.onclick=()=>{load();refreshStatus()};panel.ontoggle=load;
 document.addEventListener('visibilitychange',()=>document.hidden?reset():load());
 new IntersectionObserver(()=>{if(!panel.getClientRects().length)reset();else if(panel.open&&!timer)load()}).observe(panel)
}
