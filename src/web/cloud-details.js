import {toolbarIcon} from './toolbar-icons.js';

export function traffic(bytes){
 if(!bytes)return '0 B';
 const unit=Math.min(3,Math.floor(Math.log10(bytes)/3));
 return Number((bytes/1000**unit).toFixed(unit?2:0))+' '+['B','KB','MB','GB'][unit];
}

const pad=n=>String(n).padStart(2,'0');
export function localStamp(seconds){
 const d=new Date(seconds*1000);
 return pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':');
}

export function syncEstimate(seconds,now=new Date(),state='waiting'){
 if(state!=='waiting'&&state!=='synced')return '';
 if(!Number.isFinite(seconds)||seconds*1000<=now.getTime())return '';
 const next=new Date(seconds*1000);
 const day=next.toDateString()===now.toDateString()?'':'明天 ';
 return (state==='synced'?'下次检查 ':'预计 ')+day+localStamp(seconds).slice(-8);
}

export function setupCloudDetails(read,trigger){
 const dialog=document.createElement('dialog');
 dialog.id='cloud-details';
 dialog.setAttribute('aria-labelledby','cloud-details-title');
 dialog.innerHTML=`
  <div class="dialog-heading"><h2 id="cloud-details-title">同步详情</h2>
   <button type="button" class="quiet" aria-label="关闭同步详情" title="关闭">${toolbarIcon('close')}</button>
  </div>
  <div class="sync-summary"><div><strong role="status"></strong><span class="sync-estimate"></span></div><span></span></div>
  <p class="sync-message" hidden></p>
  <div class="sync-stats" hidden>
   <div class="sync-totals">
    <div>${toolbarIcon('upload')}累计上传<b></b></div>
    <div>${toolbarIcon('download')}累计下载<b></b></div>
   </div>
   <div class="sync-section"><h3>本月用量</h3><span>本机预算</span></div>
   <div class="sync-meter"><span>上传</span><progress max="440000000" aria-label="本月上传"></progress><span></span></div>
   <div class="sync-meter"><span>下载</span><progress max="1350000000" aria-label="本月下载"></progress><span></span></div>
   <div class="sync-section"><h3>最近同步</h3><span class="sync-frequency"></span></div>
   <div class="sync-table"><table><thead><tr><th>完成时间</th><th>触发</th><th>结果</th><th>上传</th><th>下载</th></tr></thead><tbody></tbody></table></div>
   <p class="sync-footnote">仅统计本机。后台检查也会下载少量索引数据，实际用量以坚果云为准。</p>
  </div>`;
 document.body.append(dialog);
 const find=s=>dialog.querySelector(s);
 find('button').onclick=()=>dialog.close();
 let serial=0,latest='',notice='';
 const estimate=find('.sync-estimate');
 let expiry;
 function showEstimate(seconds){
  clearTimeout(expiry);
  estimate.textContent=syncEstimate(seconds,new Date(),dialog.dataset.cloud);
  if(estimate.textContent)expiry=setTimeout(()=>{
   showEstimate();
   if(dialog.open)refresh();
  },Math.max(0,seconds*1000-Date.now())+1000);
 }
 dialog.onclose=()=>{serial++;showEstimate();trigger.focus({preventScroll:true})};
 function message(text){
  const el=find('.sync-message');
  el.hidden=!text;el.textContent=text;
 }
 function render(v){
  const {Up,Down,TotalUp,TotalDown,Recent,LastSuccess}=v;
  find('.sync-stats').hidden=false;
  showEstimate(v.Paused?0:v.NextSync);
  find('.sync-summary>span').textContent=LastSuccess?'上次成功 '+localStamp(LastSuccess):'暂无成功记录';
  dialog.querySelectorAll('.sync-totals b').forEach((el,i)=>el.textContent=traffic([TotalUp,TotalDown][i]));
  dialog.querySelectorAll('progress').forEach((bar,i)=>{
   const bytes=[Up,Down][i];
   bar.value=bytes;
   bar.nextElementSibling.textContent=traffic(bytes)+' / '+traffic(bar.max);
  });
  find('.sync-frequency').textContent=v.Paused?'已暂停':(Up>=350000000?'约 15':'5')+' 分钟一次';
  const body=find('tbody');
  const key=JSON.stringify(Recent);
  if(key===latest)return;
  latest=key;
  body.replaceChildren();
  for(const entry of Recent||[]){
   const r=body.insertRow();
   r.dataset.result=entry.Result;
   for(const value of [localStamp(entry.At),entry.Trigger,entry.Result,traffic(entry.Up),traffic(entry.Down)]){
    r.insertCell().textContent=value;
   }
  }
  if(!Recent?.length){const cell=body.insertRow().insertCell();cell.colSpan=5;cell.textContent='暂无同步记录'}
 }
 async function refresh(){
  const token=++serial;
  try{
   const v=await read();
   if(token!==serial)return;
   render(v);message(notice);
  }catch(e){if(token===serial)message(e.message)}
 }
 return {
  open(){dialog.showModal();if(find('.sync-stats').hidden)message('正在读取本机统计…');refresh()},
  update(state,label,detail){
   if(state!==dialog.dataset.cloud)showEstimate();
   dialog.dataset.cloud=state;
   find('.sync-summary strong').textContent=label;
   notice=detail;
   message(notice);
   if(dialog.open&&state!=='syncing')refresh();
  }
 };
}
