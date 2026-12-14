import {setupCloudDetails} from './cloud-details.js';
import {toolbarIcon} from './toolbar-icons.js';

const labels={
 disabled:'未配置坚果云',checking:'正在检查云端',waiting:'等待同步',
 incoming:'有云端更新',syncing:'正在同步',synced:'已同步',
 paused:'同步已暂停',offline:'连接中断',error:'同步异常'
};
export function dotLift(elapsed,index){
 const t=(elapsed-index*180)%1000;
 return t<=0||t>=480?0:3*Math.sin(Math.PI*t/480)**2;
}

function wave(dots){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const draw=values=>dots.forEach((dot,i)=>dot.setAttribute('cy',String(12-values[i])));
 let frame=0,running=false;
 function animate(active){
  cancelAnimationFrame(frame);
  if(reduced.matches){draw([0,0,0]);return}
  const start=performance.now();
  const from=dots.map(dot=>12-Number(dot.getAttribute('cy')));
  function tick(now){
   const elapsed=Math.max(0,now-start);
   const remaining=(1-Math.min(1,elapsed/400))**3;
   draw(from.map((y,i)=>y*remaining+(active?dotLift(elapsed,i):0)));
   if(active||remaining>0)frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);
 }
 reduced.addEventListener('change',()=>animate(running));
 return active=>{if(active!==running){running=active;animate(active)}};
}

export function setupCloudIndicator(sync,readDetails){
 const menu=document.querySelector('.sidebar-more');
 const trigger=menu.querySelector('summary');
 trigger.innerHTML='<span aria-hidden="true">···</span>'+toolbarIcon('more');
 const motion=wave([...trigger.querySelectorAll('circle')]);
 const row=document.createElement('div');
 row.className='cloud-menu-status';
 row.hidden=true;
 row.innerHTML=toolbarIcon('cloud')+'<div><strong role="status"></strong><small></small></div><button type="button" aria-label="立即同步" title="立即同步">'+toolbarIcon('refresh')+'</button>';
 const list=menu.querySelector('.sidebar-menu');
 const open=document.createElement('button');
 open.type='button';
 open.id='show-cloud-details';
 open.innerHTML=toolbarIcon('chart')+'同步详情';
 open.setAttribute('aria-haspopup','dialog');
 const details=setupCloudDetails(readDetails,trigger);
 open.onclick=()=>{menu.open=false;details.open()};
 list.prepend(row,open);
 for(const [selector,icon] of [['[data-page="settings"]','settings'],['#open-history','clock'],['#quit','power']]){
  list.querySelector(selector).insertAdjacentHTML('afterbegin',toolbarIcon(icon));
 }
 list.append(list.querySelector('#save-status'));
 const action=row.querySelector('button');
 action.onclick=sync;
 const status=row.querySelector('strong'),stamp=row.querySelector('small');
 let current={State:'disabled'},unreachable=false;
 function paint(){
  const {State,Last,Message}=current;
  const state=['disabled','paused'].includes(State)?State:
   unreachable||!navigator.onLine?'offline':State;
  const last=Last?'上次同步 '+Last:'';
  const label=labels[state]||labels.checking;
  const detail=state==='waiting'?'本地已保存，等待同步':
   state==='incoming'?'等待本机编辑完成后合并':
   state==='offline'?(unreachable?'本地服务连接中断':'联网后自动重试'):Message;
  menu.dataset.cloud=state;
  const title=state==='disabled'?'更多操作':['更多操作 · '+label,detail,last].filter(Boolean).join('\n');
  trigger.title=title;
  trigger.setAttribute('aria-label',title.replaceAll('\n','，'));
  row.hidden=open.hidden=state==='disabled';
  if(status.textContent!==label)status.textContent=label;
  const now=new Date();
  const today=[now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
  const text=Last?'上次成功 '+(Last.startsWith(today)?Last.slice(-8):Last.slice(0,-3)):'暂无成功记录';
  if(stamp.textContent!==text)stamp.textContent=text;
  stamp.title=title;
  details.update(state,label,state==='waiting'?'':detail);
  action.disabled=unreachable||['checking','syncing','paused','incoming'].includes(state);
  motion(state==='syncing');
 }
 const events=new EventSource('/api/cloud-events');
 events.onmessage=e=>{current=JSON.parse(e.data);unreachable=false;paint()};
 events.onerror=()=>{unreachable=true;paint()};
 window.addEventListener('offline',paint);
 window.addEventListener('online',paint);
 window.addEventListener('pagehide',()=>events.close(),{once:true});
}
