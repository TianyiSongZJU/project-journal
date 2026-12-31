import {excludedProjects} from './investment.js';
import {quarterReview,reviewChange,reviewQueue} from './quarter-review.js';
import {fiveMinuteBands,allocationFrames,detailQuarters,visionReviewParts,coveredSlices,removeSlices,projectRuns,suggestionRows} from './suggestion-rows.js';
import {distributionHTML} from './vision-distribution.js';
import {visionRail,wireVisionRail} from './vision-rail.js';
import {toolbarIcon} from './toolbar-icons.js';
import {placeTimelinePopover} from './timeline-popover.js';
import {setupActivityRange,observedDuration,activityReportHeader} from './activity-range.js';
import {evidenceGuides} from './suggestion-history.js';
import {quarterSelection} from './timeline-selection.js';
import {displayActivities} from './app-aliases.js';
import {isDesktopHost} from './desktop-host.js';
import {setupClientTimeline,windowsAppName} from './desktop-timeline.js';
import {compactReview,reviewRows} from './minute-review.js';
import {bulkEligible} from './minute-suggestions.js';
import {suggestTimeSlots,availableSuggestions,adoptSuggestion} from './time-suggestions.js';
import {otherEntry,entryHours} from './model.js';
import {setupTimelineHistory} from './timeline-history.js';
import {projectLabel,groupBadge,mountProjectSelect,projectOptionHTML} from './projects.js';
import {duration,unionSpans} from './auto-timeline.js';
import {activitySlots,fileSlots,applicationRuns,applicationLabels} from './timeline-layout.js';

const dateKey=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const $=s=>document.querySelector(s),fmt=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`,today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`},same=(a,b)=>JSON.stringify(a||[])===JSON.stringify(b||[]);
export function setupDayTimeline({getState,flushMain,applyEnvelope,toast,esc,getSelectedDate,onSelectedDateChange,initialView={},onViewChange}){
 let SCALE=2.8,visibleHours=Math.max(1,Math.min(24,initialView.visibleHours||Number(localStorage.getItem('journal-visible-hours'))||4));
 let personalProjects=[],unmatchedVision=null,evidenceWarnings=[],dateStamps={},evidence=[],day=initialView.date||today(),blocks=[],applied=[],baseline=null,defaultProject=initialView.defaultProject||'',selectedID='',dirty=false,saving=null,saveTimer=null,drag=null,raf=0,scrollTop=null,fullDay=initialView.fullDay??false,active=false,loadGeneration=0,fileGap=15,displayGap=10;
 let reviewingSuggestion=false;
 let reminderRange=null,appLabelRuns=[];const nameMeasure=document.createElement('canvas').getContext('2d');
 let pendingNowJump=false,nowTimer=null,restoredScrollMinute=initialView.scrollMinute??null,viewMinute=initialView.scrollMinute??(fullDay?0:480);
 let showNoteChanges=initialView.showNoteChanges===true;
 let showSuggestions=initialView.showSuggestions??(localStorage.getItem('journal-time-suggestions')!=='off'),suggestionCache=null,suggestionList=[],suggestionRules={},contextLimits={};
 const root=$('#auto-cards');const windowsClients=isDesktopHost()?setupClientTimeline({esc,initialView,onViewChange}):null;const clone=v=>structuredClone(v),stored=()=>getState().timelineDays?.[day]||{blocks:[],applied:[]};
 const project=id=>getState().projects.find(p=>p.id===id),color=id=>project(id)?.color||'#a19578',label=id=>project(id)?projectLabel(project(id)):'待分配';
 document.addEventListener('pointerdown',event=>{
  if(framePopup&&!framePopup.contains(event.target)&&!event.target.closest('[data-frame-details]'))closeFramePopup();
  const picker=root.querySelector('.dt-file-picker[open]');
  if(picker&&!picker.contains(event.target))picker.open=false;
 });
 root.addEventListener('keydown',event=>{
  const picker=event.target.closest('.dt-file-picker[open]');
  if(picker&&event.key==='Escape'){
   picker.open=false;
   picker.querySelector('summary').focus();
  }
 });
 const activityRange=setupActivityRange({root,getActivities:()=>displayActivities((windowsClients?guides(true):guides()).activities,getState().settings),getDay:()=>day,esc,appColor:app=>appColor(app),hideEvidence,isBusy:()=>!!drag||!!saving});
 const assigned=xs=>xs.filter(b=>b.projectId),minutes=xs=>xs.reduce((n,b)=>n+b.end-b.start,0),key=b=>`${b.id}/${b.start}/${b.end}/${b.projectId}`;
 const allocationSnapshot=d=>JSON.stringify({blocks:d.blocks||[],applied:d.applied||[]});
 function adopt(){const d=stored();blocks=clone(d.blocks||[]);applied=clone(d.applied||[]);baseline=allocationSnapshot(d);dirty=false;if(defaultProject&&!project(defaultProject))defaultProject='';if(!defaultProject)defaultProject=[...blocks].reverse().find(b=>project(b.projectId))?.projectId||''}
 function status(text,error=false){const el=$('#auto-draft-status');el.textContent=text;el.classList.toggle('auto-error',error);const inline=root.querySelector('#dt-inline-save');if(inline){inline.textContent=error?'未保存':dirty?'保存中…':'已保存';inline.classList.toggle('auto-error',error)}}
 async function refresh(){const generation=++loadGeneration,res=await fetch('/api/auto/timeline');if(!res.ok)throw Error('活动线索读取失败');const data=await res.json();if(generation!==loadGeneration)return;personalProjects=data.personalProjects||[];unmatchedVision=data.unmatchedVision;evidence=data.evidence||[];evidenceWarnings=data.warnings||[];dateStamps=data.dateStamps||{};if(!dirty&&!saving&&!drag&&!framePopup&&!activityRange.isDragging()){adopt()}}
 const historyUI=setupTimelineHistory({getState,getStamps:()=>dateStamps,getDay:()=>day,changeDay,adoptDay,esc,review:async dates=>{try{if(!Object.keys(dates).length)return false;if(!await flush()||!await flushMain())return false;const live=await(await fetch('/api/state')).json();const res=await fetch('/api/auto/timeline/review',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:live.revision,dates})}),value=await res.json();if(!res.ok)throw Error(value.error||'已读状态保存失败');applyEnvelope(value);toast('已更新日期的已读状态');return true}catch(e){toast(e.message,true);return false}}});
 function renderDates(){historyUI.render();root.closest('#auto-layout').classList.remove('empty-inbox');$('#auto-overview-title').textContent='记录';$('#auto-date-title').textContent='';$('#auto-day-actions').hidden=true}
 function localMinute(ts){const d=new Date(ts*1000);return d.getHours()*60+d.getMinutes()+d.getSeconds()/60}
 function guides(displayOnly=false){const {activities,files,...rest}=evidenceGuides(displayOnly?evidence.filter(e=>windowsClients.includes(e)):evidence,day);activities.sort((a,b)=>a.start-b.start||a.end-b.end);const laneEnds=[];for(const a of activities){let lane=laneEnds.findIndex(end=>end<=a.start);if(lane<0)lane=laneEnds.length;laneEnds[lane]=a.end;a.lane=lane}return {activities,files,...rest,lanes:Math.max(1,laneEnds.length)}}
 function viewRange(){return {start:fullDay?0:480,end:1440}}
 function options(value,end=false){
  const choices=Array.from({length:96},(_,i)=>(i+Number(end))*15);
  if(value%15)choices.push(value);
  return choices.sort((a,b)=>a-b).map(n=>`<option value="${n}" ${n===value?'selected':''}>${fmt(n)}</option>`).join('');
 }
 function segmentSize(s){
  const height=((s.displayEnd??s.end)-(s.displayStart??s.start))*SCALE;
  if(s.displayBucket||s.group)return height<12?'dt-short':'';
  return height<12?'dt-short dt-thin':height<28?'dt-short':'';
 }
 function projectOptions(value){return `<option value="" ${!value?'selected':''}>待分配</option>`+projectOptionHTML(getState().projects,getState().settings.projectGroups||[]).replace(`value="${esc(value)}"`,`value="${esc(value)}" selected`)}
 function projectPicker(value,id,aria){return `<select id="${id}" aria-label="${aria}">${projectOptions(value)}</select>`}
 function changedBlock(b){return !applied.some(a=>key(a)===key(b))}
 function render(){if(!active||drag||activityRange.isDragging())return;onViewChange?.();hideEvidence();if(tip)tip.hidden=true;renderDates();const previous=root.querySelector('.dt-scroll'),anchor=previous&&scrollTop!==null?Number(previous.querySelector('.dt-grid').dataset.start)+previous.scrollTop/SCALE:null;const allGuides=guides(),g=windowsClients?guides(true):{...allGuides};if(!showNoteChanges)g.files=g.files.filter(file=>!file.note);const range=viewRange(g);visibleHours=Math.min(visibleHours,(range.end-range.start)/60);const panelHeight=Math.max(320,innerHeight-(root.querySelector('.dt-workspace')?.getBoundingClientRect().top??root.getBoundingClientRect().top)-18),viewport=previous?.clientHeight||panelHeight-115;SCALE=Math.max(.15,(viewport-36)/(visibleHours*60));const scale=SCALE,height=(range.end-range.start)*scale;appLabelRuns=[];root.innerHTML=`<div class="dt-workspace ${scale<1?'dt-overview-scale':''}"><section class="dt-surface"><div class="dt-toolbar"><div class="dt-navigation"><button type="button" id="dt-prev" aria-label="前一天"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 5-5 5 5 5"/></svg></button><input type="date" id="dt-date" aria-label="时间线日期" value="${day}"><button type="button" id="dt-next" aria-label="后一天"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg></button><button type="button" id="dt-today" class="quiet">${isDesktopHost()?'此刻':'今天'}</button></div><div class="dt-axis-meta"><button id="dt-full-day" type="button" title="显示全天" aria-label="显示全天" class="quiet ui-action ui-quiet dt-toolbar-toggle ${fullDay?'active':''}" aria-pressed="${fullDay}">${toolbarIcon('fullDay')}</button><button id="dt-toggle-suggestions" type="button" title="建议区间" aria-label="建议区间" class="quiet ui-action ui-quiet dt-toolbar-toggle ${showSuggestions?'active':''}" aria-pressed="${showSuggestions}">${toolbarIcon('suggestions')}</button><details class="dt-zoom-control"><summary class="ui-value" title="调整可见时长" aria-label="可见时长 ${visibleHours} 小时">${toolbarIcon('clock')}<span>${visibleHours}h</span></summary><div><label for="dt-visible-hours">可见时长 <output>${visibleHours} 小时</output></label><input id="dt-visible-hours" type="range" min="1" max="${(range.end-range.start)/60}" step="1" value="${visibleHours}" aria-label="页面显示小时数"><div class="dt-zoom-extents"><span>1 小时</span><span>${(range.end-range.start)/60} 小时</span></div></div></details><span id="dt-inline-save">${dirty?'待保存':'已保存'}</span><span class="dt-range-caption">${fullDay?'00:00':'08:00'}—24:00</span></div></div><div class="dt-axis-caption"><span>时间</span><div><span class="dt-legend-activity">前台活动</span><details class="dt-file-picker"><summary>文件修改 <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3"/></svg></summary><div class="dt-file-menu"><label><input type="checkbox" id="dt-show-note-changes" ${showNoteChanges?'checked':''}><span>显示项目手记笔记修改</span><i aria-hidden="true"></i></label></div></details></div><div><strong>选时间</strong></div></div><div class="dt-scroll" tabindex="0" aria-label="可滚动的每日时间线"><div class="dt-grid" style="height:${height}px;--dt-height:${height}px;--dt-hour:${scale*60}px;--dt-quarter:${scale*15}px" data-start="${range.start}" data-end="${range.end}" data-scale="${scale}"><div class="dt-clock">${Array.from({length:(range.end-range.start)/60+1},(_,i)=>`<time style="top:${i*60*scale}px">${fmt(range.start+i*60)}</time>`).join('')}${visionRail(displayActivities(g.activities,getState().settings),range,scale,{esc,fmt,project,color,appColor,unmatched:unmatchedVision&&(!windowsClients||windowsClients.includes(unmatchedVision))?unmatchedVision.days?.[day]:[]})}</div><div class="dt-guides" aria-label="前台活动和文件修改线索，仅供参考"><div class="dt-guide-lines"></div>${activityGuides(g,range,scale)}${fileNodes(g.files,range,scale)}${!g.activities.length&&!g.files.length?'<p class="dt-no-evidence">'+(windowsClients&&(allGuides.activities.length||allGuides.files.some(file=>showNoteChanges||!file.note))?'所选客户端当天暂无线索':'这一天暂无线索')+'<br><small>仍可在右侧划定投入时间</small></p>':''}</div><div class="dt-select-lane" role="region" aria-label="拖拽选择投入时间，15分钟一格"><div class="dt-selection-hint">在此拖拽选时间</div><div class="dt-now" hidden></div><div class="dt-suggestions" aria-label="规则建议区间，采纳后自动计入所选项目"></div><div class="dt-blocks"></div><div class="dt-preview" hidden></div></div></div></div></section><aside class="dt-allocations" aria-label="已选时间段"><div class="dt-list-heading"><h3>项目与时间</h3><button id="dt-queue" class="quiet" hidden></button><span id="dt-count"></span></div><div class="dt-default-project"><span>接下来记给</span>${projectPicker(defaultProject,'dt-default-project','新选区默认项目')}<button id="dt-clear-default" class="quiet" aria-label="新选区改为待分配" title="新选区改为待分配" ${!defaultProject?'hidden':''}>×</button></div><p class="dt-editor-hint">点击时间轴上的选区，在这里调整。</p><div class="dt-editor-content"><div id="dt-block-list"></div></div><div class="dt-selection-total"><strong id="dt-selected-total"></strong></div><div class="dt-apply-row"><div id="dt-project-totals" hidden></div><span id="dt-persist-note"></span><button id="dt-retry-save" hidden>重试保存</button></div></aside></div>`;
  root.querySelector('#dt-show-note-changes').onchange=event=>{
   showNoteChanges=event.target.checked;
   render();
   root.querySelector('.dt-file-picker').open=true;
   root.querySelector('#dt-show-note-changes').focus({preventScroll:true});
  };
  if(isDesktopHost())root.querySelector('.dt-grid').append(root.querySelector('.dt-now'));
  windowsClients?.mount(root,{...allGuides,activities:displayActivities(allGuides.activities,getState().settings)},render,evidence.filter(item=>item.date===day));
  root.querySelector('#dt-toggle-suggestions').onclick=()=>{showSuggestions=!showSuggestions;localStorage.setItem('journal-time-suggestions',showSuggestions?'on':'off');onViewChange?.();paintSuggestions();wireEvidence()};const zoom=root.querySelector('#dt-visible-hours');zoom.oninput=()=>root.querySelector('.dt-zoom-control output').textContent=zoom.value+' 小时';zoom.onchange=()=>{visibleHours=Number(zoom.value);localStorage.setItem('journal-visible-hours',String(visibleHours));render()};root.querySelector('#dt-full-day').onclick=()=>{fullDay=!fullDay;scrollTop=null;render()};root.querySelector('#dt-date').onchange=e=>changeDay(e.target.value);root.querySelector('#dt-today').onclick=()=>changeDay(today(),{atNow:isDesktopHost()});for(const [id,delta]of [['dt-prev',-1],['dt-next',1]])root.querySelector('#'+id).onclick=()=>{const d=new Date(day+'T12:00:00');d.setDate(d.getDate()+delta);changeDay(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`)};
  const select=root.querySelector('#dt-default-project');mountDayPicker(select);select.onchange=()=>{defaultProject=select.value;root.querySelector('#dt-clear-default').hidden=!defaultProject};root.querySelector('#dt-clear-default').onclick=()=>{defaultProject='';select.value='';select._projectCaption?.();root.querySelector('#dt-clear-default').hidden=true};root.querySelector('#dt-retry-save').onclick=()=>persist();paintBlocks();renderList();wireEvidence();fitPanels();layoutApplicationNames();wirePointer(range,scale);activityRange.mount();const scroller=root.querySelector('.dt-scroll'),focusTimes=[...g.activities.map(a=>a.start),...g.files.map(f=>f.at),...blocks.map(b=>b.start)],focusTime=focusTimes.length?Math.min(...focusTimes):range.start+60;const now=new Date();scroller.scrollTop=pendingNowJump?Math.max(0,(now.getHours()*60+now.getMinutes()-range.start)*scale-scroller.clientHeight*2/3):anchor!==null?Math.max(0,(anchor-range.start)*scale):scrollTop??Math.max(0,((restoredScrollMinute??(focusTime-30))-range.start)*scale);restoredScrollMinute=null;scrollTop=scroller.scrollTop;viewMinute=range.start+scrollTop/scale;showNow(range,scale);status(dirty?'选区有未保存改动':'选区已保存 · 可继续调整');requestAnimationFrame(()=>{if(active&&!drag&&Math.abs(SCALE-(root.querySelector('.dt-scroll').clientHeight-36)/(visibleHours*60))>.01)render();else pendingNowJump=false})
 }
 const appColor=app=>{let hash=0;for(const c of app)hash=(hash*31+c.charCodeAt(0))>>>0;return ['#819774','#b2a67d','#759b92','#9a91a5','#b78f72','#8798ae'][hash%6]};
 const appName=app=>windowsAppName(app);
 const minuteLabel=seconds=>seconds<60?'不足1分':Math.round(seconds/60)+'分';
 function evidenceCard(time,title,body,foot){return `<header><time>${time}</time><strong>${title}</strong></header><div class="dt-evidence-body">${body}</div><footer>${foot}</footer>`}
 function activityGuides(g,range,scale){g={...g,activities:displayActivities(g.activities,getState().settings)};return windowsClients?windowsClients.renderActivities(g,range,scale,activityRuns):activityRuns(g,range,scale)}
function activityRuns(g,range,scale,deviceName=''){const {runs}=applicationRuns(g.activities,range.start,range.end);return runs.map(run=>{
  const vision=distributionHTML(run,{esc,fmt,project,color});
  const detail=`<header class="dt-report-header">${activityReportHeader({start:run.start,end:run.end,seconds:run.seconds,esc})}</header><div class="dt-evidence-body">${[...run.apps].map(([app,seconds])=>`<div class="dt-evidence-row"><i style="background:${appColor(app)}"></i><span>${esc(appName(app))}</span><b>${esc(observedDuration(seconds))}</b></div>`).join('')}${vision}${g.merged?windowsClients.activityDetail(g.activities,run):''}</div>${!g.merged&&deviceName?`<footer>${esc(deviceName)}</footer>`:''}`;const hue=appColor(run.app),height=(run.end-run.start)*scale,points=[...run.slots.flatMap(q=>[[q.left,(q.at-run.start)*scale],[q.left,(q.at+15-run.start)*scale]]),...run.slots.slice().reverse().flatMap(q=>[[q.left+q.width,(q.at+15-run.start)*scale],[q.left+q.width,(q.at-run.start)*scale]])].map(p=>p.join(',')).join(' ');const index=appLabelRuns.push({run,scale})-1,labels=applicationLabels(run.slots,run.start,scale);return `<div data-app-label-index="${index}" class="dt-activity-summary dt-app-run dt-app-area" data-app="${esc(run.app)}" data-evidence="${esc(detail)}" aria-label="${esc((windowsClients?appName(run.app):run.app)+' '+fmt(run.start)+'至'+fmt(run.end)+(vision?'，包含窗口识别线索':''))}" style="top:${(run.start-range.start)*scale}px;height:${height}px;left:-4px;width:55%;--app-color:${hue}"><svg class="dt-area-shape" viewBox="0 0 100 ${height}" preserveAspectRatio="none" aria-hidden="true"><polygon points="${points}"/></svg>${labels.map(label=>`<span class="dt-area-name" data-label-at="${label.at}" style="left:${label.left}%;width:${label.width}%;top:${label.top}px">${run.app==='其他'?'...':esc(appName(run.app))}</span>`).join('')}</div>`}).join('')}

 function fileTouchTimes(slot,file){const times=slot.items.filter(f=>(f.path||((f.projectId||'')+'/'+f.name))===file.path).map(f=>f.rawAt??f.at);return times.length?fmt(Math.floor(Math.min(...times)))+(Math.max(...times)>Math.min(...times)?'–'+fmt(Math.floor(Math.max(...times))):''):''}
 function layoutApplicationNames(){for(const area of root.querySelectorAll('[data-app-label-index]')){const data=appLabelRuns[Number(area.dataset.appLabelIndex)];if(!data||!area.clientWidth)continue;const {run,scale}=data,text=run.app==='其他'?'...':appName(run.app);let probe=area.querySelector('.dt-area-name');if(!probe){probe=document.createElement('span');probe.className='dt-area-name';area.append(probe)}const style=getComputedStyle(probe);if(nameMeasure)nameMeasure.font=style.font;const pixels=(nameMeasure?nameMeasure.measureText(text).width:text.length*parseFloat(style.fontSize))+parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+2,labels=applicationLabels(run.slots,run.start,scale,pixels/area.clientWidth*100);area.querySelectorAll('.dt-area-name').forEach(el=>el.remove());for(const label of labels){const name=document.createElement('span');name.className='dt-area-name';name.dataset.labelAt=label.at;Object.assign(name.style,{left:label.left+'%',width:label.width+'%',top:label.top+'px'});name.textContent=text;area.append(name)}}}
 function fileNodes(files,range,scale){const groups=new Map();for(const f of files.filter(f=>f.at>=range.start&&f.at<range.end)){const id=f.projectId||'';if(!groups.has(id))groups.set(id,[]);groups.get(id).push(f)}return [...groups].sort(([a],[b])=>{const ids=getState().projects.map(p=>p.id);return (ids.indexOf(a)<0?999:ids.indexOf(a))-(ids.indexOf(b)<0?999:ids.indexOf(b))}).map(([pid,items],lane)=>{const rows=groups.size<=4?groups.size:3,cap=Math.max(38,180/groups.size),offset=lane%rows*20,step=Math.max(15,Math.ceil(38/(scale*15))*15),slots=fileSlots(items.map(f=>({...f,rawAt:f.at,at:range.start+Math.floor((f.at-range.start)/step)*step})),range.start,range.end),ids=new Map(),seen=new Set();for(const f of items){const key=f.path||f.name;if(!ids.has(key))ids.set(key,ids.size+1)}const hasNotes=items.some(item=>item.note),first=slots[0]?.at,last=slots.at(-1)?.at,name=project(pid)?.name||'未关联项目',origin=Math.max(0,(first-range.start)*scale-(windowsClients?26+Math.min(5,groups.size-1)*20:14+offset)),spineTop=windowsClients?Math.min(18+Math.min(5,lane)*20,(first-range.start)*scale+17-origin):18;return `<div class="dt-file-project" data-file-project="${esc(pid)}" style="top:${origin}px;height:${(last-range.start)*scale+17-origin}px;left:calc(60% + min(${lane*cap}px,${lane/groups.size*40}%));width:min(${cap}px,${40/groups.size}%);--file-label-space:${Math.min(rows,groups.size-lane)};--file-label-offset:${offset}px;--file-label-row:${lane%rows};--file-label-columns:${Math.min(rows,groups.size-Math.floor(lane/rows)*rows)};--file-project-color:${esc(color(pid))}"><span class="dt-file-project-name" data-evidence="${esc(evidenceCard(hasNotes?'修改线索':'文件修改',esc(name),ids.size+(hasNotes?' 项':' 个文件'),'该轨道只显示此项目的修改记录；相同文件版本的跨设备同步已合并'))}">${esc(name)}</span><div class="dt-file-spine" style="top:${spineTop}px;height:${(last-range.start)*scale+17-origin-spineTop}px"></div>${slots.map(slot=>{const noun=slot.items.some(item=>item.note)?'项':'个文件';const detail=evidenceCard(`${fmt(slot.at)}–${fmt(Math.min(1440,slot.at+step))}`,`${slot.files.length} ${noun} · ${slot.items.length} 条记录`,slot.files.slice(0,6).map(f=>`<div class="dt-evidence-file"><b>${esc(f.name)}</b><span>${fileTouchTimes(slot,f)} · ${f.count} 条${f.legacy?'日期线索':'修改记录'}</span></div>`).join(''),[...(new Set(slot.items.flatMap(f=>f.devices||[f.device||'本机'])))].join('、')+(slot.files.length>6?` · 另有 ${slot.files.length-6} ${noun}`:step>15?' · 缩小视图后合并临近节点':''));return `<div tabindex="0" class="dt-file dt-git-node" style="top:${(slot.at-range.start)*scale+3-origin}px" data-evidence="${esc(detail)}" aria-label="${slot.files.length}${noun}，${slot.items.length}条修改记录"><i class="dt-file-node"></i><span class="dt-node-metrics"><span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5h4l2 2V10H3zM7 1.5v2h2M4.5 5.5h3M4.5 7.5h3"/></svg><b>${slot.files.length}</b></span><span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 8 5-5 1.5 1.5-5 5-2 .5zM7 4l1.5 1.5"/></svg><b>${slot.items.length}</b></span></span></div>`}).join('')}</div>`}).join('')}

 let evidenceTip=null,evidenceHideTimer=null,framePopup=null;
 function closeFramePopup(){
  framePopup?.remove();framePopup=null;
 }
  function basisFor(b,diagram=false){
   const votes=[];
   const details=suggestionCache?.visionDetails;
   const minute=b.minute||details&&details.get(b.start)?.minute;
   if(details)for(let at=minute?b.start:Math.floor(b.start/5)*5;at<b.end;at+=5){
    const v=details.get(at);
    if(v?.minute&&!minute)continue;
    if(v&&(v.mixed||b.review&&v.multiProject||v.journal))votes.push(v);
    if(minute)break;
   }
   const vote=votes.length===1?votes[0]:null;
   const reasons=new Set(b.reasons||[]);
   if(!b.pending&&!b.draft){
    const sources=suggestionCache?.slots.filter(s=>s.projectId===b.projectId&&s.start<b.end&&s.end>b.start)||[];
    for(const source of sources)for(const reason of source.reasons||[])reasons.add(reason);
    if(sources.length)reasons.add('当前线索，仅供对照');
   }
   const rows=[];
   if(vote?.observations?.length&&vote.mixed&&b.end-b.start<=(vote.minute?1:5)){
    const byProject=new Map();
    for(const {app,id,count} of vote.observations){
     if(!project(id))continue;
     const item=byProject.get(id)||{id,apps:new Set(),count:0};
     item.count+=count;item.apps.add(app);byProject.set(id,item);
    }
    for(const item of [...byProject.values()].sort((a,z)=>z.count-a.count)){
     const id=item.id;
     rows.push('<button type="button" class="dt-candidate" data-candidate="'+esc(id)+'" aria-pressed="'+(id===b.projectId)+'" title="调整为'+esc(label(id))+'">'+
      '<i></i><span>'+esc(label(id))+'</span><span>'+esc([...item.apps].join('、'))+'</span><b>'+item.count+' 次</b></button>');
    }
   }
   for(const v of votes){
    if(!rows.length){for(const r of v.reasons)reasons.add(r);continue}
    for(const r of v.reasons)reasons.delete(r);
    for(const r of v.uncertain||[])reasons.add(r);
    for(const r of v.notes||[])reasons.add(r);
    if(!v.winner&&!v.minute)reasons.add(v.reasons.at(-1));
   }
   if(b.estimated){
    reasons.delete('旧版仅记录刻钟总量，具体起止为估算');
    reasons.delete('旧版前台仅有刻钟总量，分钟位置和时长为估算');
    if(b.estimateSeconds){
     const seconds=b.estimateSeconds;
     reasons.add('本刻钟可归属 '+Math.floor(seconds/60)+' 分 '+seconds%60+' 秒'+
      (b.estimateUsed?'，其他时段分配 '+b.estimateUsed+' 分钟':''));
    }
    reasons.add('旧版汇总估算，按整分钟计入');
   }
   if(b.review==='需手动确认'&&b.projectId)reasons.add('剩余前台时间不足，确认实际工作后可手动计入');
   if(b.review&&!b.projectId&&!rows.length)reasons.add('请选择归属项目');
   if(b.pending&&!b.review&&!b.dismissed&&!bulkEligible(b,suggestionRules))reasons.add('当前批量规则不含此项，可单独计入');
   const strength=b.confidence||(vote?.winner?(vote.journal&&!vote.mixed?'strong':'medium'):'');
   const caption=rows.length?(vote.winner?(vote.minute?'候选项目 · 点击可调整':'按次数最多推荐 · 点击可调整'):'点击候选项目选择归属'):'';
   const heading=caption||strength?'<div class="dt-basis-heading">'+(strength?confidenceBadge(strength):'')+caption+'</div>':'';
   if(diagram){
    const signals=[];
    for(let t=b.start;t<b.end;t++){
     const hit=suggestionCache?.reviewSignals.get(t);
     if(hit&&hit.id===b.projectId)signals.push(hit);
    }
    const levels=new Set(signals.map(s=>s.confidence));
    const level=strength||(levels.size>1?'mixed':signals[0]?.confidence);
    return {signals,rows,notes:[...reasons],badge:level?confidenceBadge(level,true):''};
   }
   const notes=[...reasons].map(r=>'<div>'+esc(r)+'</div>').join('');
   return heading||notes?'<div class="dt-vote-basis">'+heading+rows.join('')+notes+'</div>':'';
  }
 function reviewModel(){
  const eligible=suggestionsFor(0,1440,{batch:true});
  const pending=suggestionsFor(0,1440,{group:true}).filter(s=>!s.dismissed)
   .flatMap(s=>(s.segments||[s]).filter(b=>b.projectId&&!b.dismissed).map(b=>({...b,pending:true})));
  pending.push(...visionReviewParts(suggestionCache.visionDetails,[...blocks,...pending,...(stored().dismissed||[])],0,suggestionCutoff()));
  const alternatives=[],cutoff=suggestionCutoff();
  for(const [at,v] of suggestionCache.visionDetails){
   if(!v.mixed)continue;
   const end=at+(v.minute?1:5);
   if(end>cutoff)continue;
   // Old five-minute votes can have fewer allocatable minutes. Do not
   // stretch the other candidates across the unused part of the bucket.
   const primary=pending.find(b=>b.start<end&&b.end>at)||blocks.find(b=>b.start<end&&b.end>at);
   if(!primary)continue;
   for(const id of new Set([...(v.ids||[]),...(v.observations||[]).map(o=>o.id)])){
    if(project(id)&&id!==primary.projectId)alternatives.push({start:Math.max(at,primary.start),end:Math.min(end,primary.end),projectId:id,minute:v.minute,review:'其他候选',confidence:'conflict'});
   }
  }
  // A manual assignment can hide a recommendation from the adoption queue.
  // Keep it available for comparison only, never add it to the batch.
  const slots=suggestionCache.slots.filter(b=>b.end<=cutoff&&b.projectId&&project(b.projectId));
  return {blocks:clone(blocks),pending,alternatives,slots,dismissed:stored().dismissed||[],eligible,queue:reviewQueue(eligible),stamp:dateStamps[day]};
 }
 function openFramePopup(anchor,frame,part=null){
  if(document.querySelector('dialog.qr[open]')||drag||!active)return;
  hideEvidence();
  if(tip)tip.hidden=true;
  const date=day,initial={at:Math.floor((part?.start??frame.displayStart)/15)*15,part,browsing:!!anchor};
  quarterReview({date,initial,read:reviewModel,fmt,label,color,esc,projectOptions,basisFor,skip:dismissSuggestion,
   mountChoice(select,related){
    return mountProjectSelect(select,getState().projects,{
     groups:getState().settings.projectGroups||[],pinnedLabel:'本时段相关',
     pinnedIds:()=>new Set(related.keys()),entryFor:p=>related.get(p.id),entryLabel:value=>value||''
    });
   },
   quick:anchor?()=>{
    if(!anchor.isConnected||date!==day){toast('记录已更新，请重新选择时段');return}
    quickReview(anchor,frame,part);
   }:null,
   focus(start,end){
    const grid=root.querySelector('.dt-grid'),scroll=root.querySelector('.dt-scroll');
    if(!grid||!scroll)return;
    reminderRange={start,end};
    root.querySelectorAll('.reminder-target').forEach(el=>el.classList.remove('reminder-target'));
    root.querySelectorAll('.dt-suggestion,.dt-allocation').forEach(el=>{
     const at=Number(el.dataset.start??el.frame?.displayStart);
     if(at<end&&at+el.offsetHeight/SCALE>start)el.classList.add('reminder-target');
    });
    scroll.scrollTop=(start-Number(grid.dataset.start))*SCALE-scroll.clientHeight*.35;
   },
   async write(model,ranges,batch,replace){
    if(!await flush()||!active||date!==day||drag||reviewingSuggestion||!same(blocks,model.blocks)||dateStamps[day]!==model.stamp)
     throw Error('记录有更新，请重新打开核对');
    // A resize replaces only the visible piece. Preserve both tails outside the chart.
    let next=replace?reviewChange(blocks,{start:replace.start,end:replace.end,projectId:''}).next:blocks;
    for(const r of ranges){
     if(r.projectId&&!project(r.projectId))throw Error('项目已移除，请重新选择');
     const change=reviewChange(next,r);
     if(batch&&change.conflicts.length)throw Error('与已有记录重叠，请分段核对');
     next=change.next;
    }
    blocks=next;selectedID='';mutated();
    if(!await flush())throw Error('尚未保存，请关闭核对并重试保存');
   }});
 }
 function openQueue(){
  const first=reviewQueue(suggestionsFor(0,1440,{batch:true})).starts[0];
  if(first==null){toast('当天没有符合规则的待核对建议');return}
  showSuggestions=true;
  if(first<480)fullDay=true;
  render();
  openFramePopup(null,{displayStart:first});
 }
 function quickReview(anchor,frame,part=null){
  if(!part&&framePopup?.dataset.mode==='overview'&&framePopup.dataset.start===String(frame.displayStart)){closeFramePopup();return}
  hideEvidence();
  if(tip)tip.hidden=true;
  const date=day,items=reviewRows(part?part.slices||[part]:frame.items);
  const panel=framePopup=document.createElement('div');
  panel.className='dt-evidence-tip dt-suggestion-tip dt-frame-tip';
  panel.dataset.start=frame.displayStart;
  panel.dataset.mode=part?'part':'overview';
  // A single panel may span several autosaves. Keep just the sources cut by
  // each checkbox so restoring one cannot undo a change in a different row.
  const cuts=new Map();
  panel.setAttribute('role','group');
  panel.setAttribute('aria-label','调整时间段');
  function choicesFor(b){
   if(!b.review)return projectOptions(b.projectId);
   const choices=b.projectIds.filter(project);
   const matches=choices.map(id=>`<option value="${esc(id)}" ${id===b.projectId?'selected':''}>${esc(label(id))}</option>`).join('');
   return '<option value="">选择项目</option>'+(matches?`<optgroup label="窗口线索">${matches}</optgroup>`:'')+
    projectOptionHTML(getState().projects.filter(p=>!choices.includes(p.id)),getState().settings.projectGroups||[]);
  }
  panel.innerHTML=evidenceCard(fmt(frame.displayStart)+'–'+fmt(frame.displayEnd),'','<div class="dt-breakdown"></div>',
   (part?'<button type="button" class="quiet" data-skip-part>不采纳这段建议</button>':'')+
   '<span data-batch-scope></span><button type="button" data-accept-frame></button>');
  document.body.append(panel);
  const skip=panel.querySelector('[data-skip-part]'),accept=panel.querySelector('[data-accept-frame]');
  function eligible(){
   if(!items.some(b=>b.pending&&!b.review&&!b.dismissed))return [];
   const available=suggestionsFor(frame.displayStart,frame.displayEnd,{batch:true});
   return items.filter(b=>b.pending&&bulkEligible(b,suggestionRules)&&project(b.projectId)&&
    coveredSlices(available,b).length);
  }
  accept.onclick=()=>{
   if(!active||day!==date||drag||reviewingSuggestion||framePopup!==panel||panel.querySelector('form'))return;
   const additions=eligible().map(({start,end,projectId})=>({id:crypto.randomUUID(),start,end,projectId}));
   if(!additions.length||additions.some((b,i)=>!valid(b)||i&&additions[i-1].end>b.start)){
    closeFramePopup();toast('建议已变化，请重新核对',true);return;
   }
   blocks.push(...additions);selectedID=additions[0].id;
   hideEvidence();mutated();
  };
  const rect=anchor.getBoundingClientRect();
  const top=part&&anchor.detail?rect.top+(part.start-anchor.detail.displayStart)*SCALE:rect.top;
  const place=()=>{if(panel.isConnected)placeTimelinePopover(panel,{beside:true,anchor:{top,left:rect.left,right:rect.right},scroller:root.querySelector('.dt-scroll')})};
  const summarize=compactReview(panel,items,{esc,label,color,fmt,choicesFor,basisFor,place,frame,selected:b=>coveredSlices(blocks,b).length>0,
   save(b,next){
    if(!active||day!==date||drag||reviewingSuggestion||framePopup!==panel)return '请重新打开该时间段';
    if(!project(next.projectId))return '请选择一个项目';
    if(next.start<0||next.end>1440||next.end<=next.start)return '请输入有效的当天时间，如 09:05';
    const slices=coveredSlices(blocks,b);
    const remaining=removeSlices(blocks,slices);
    if(remaining.some(x=>x.start<next.end&&x.end>next.start))return '与已选时段重叠，请先调整起止时间';
    const added=adoptSuggestion(remaining,{...next,id:crypto.randomUUID()});
    blocks=added.blocks;selectedID=added.block.id;
    hideEvidence();mutated();return '';
   }});
  function update(){
   summarize();
   const activeItems=items.filter(b=>coveredSlices(blocks,b).length);
   panel.querySelector('header strong').textContent='已选 '+minutes(activeItems)+' 分钟';
   const additions=eligible(),amount=minutes(additions);
   accept.hidden=!amount;
   accept.textContent='采纳建议 '+amount+' 分钟';
   panel.querySelector('[data-batch-scope]').textContent=amount&&!part?(additions.length===1?
    fmt(additions[0].start)+'–'+fmt(additions[0].end):'共 '+additions.length+' 段符合规则'):'';
   if(skip){
    const candidates=suggestionList.filter(s=>!s.dismissed).flatMap(s=>s.segments||[s]);
    const canSkip=items.length===1&&!activeItems.length&&coveredSlices(candidates,items[0]).length>0;
    skip.hidden=!canSkip;
    skip.onclick=()=>void dismissSuggestion(items[0]);
   }
   accept.parentElement.hidden=accept.hidden&&(!skip||skip.hidden);
  }
  panel.onchange=e=>{
   const check=e.target;
   if(check.closest('form'))return;
   const b=items[Number(check.dataset.framePart)];
   if(!b||day!==date||drag||reviewingSuggestion||!active){closeFramePopup();return}
   if(check.checked){
    const next={id:crypto.randomUUID(),start:b.start,end:b.end,projectId:b.projectId};
    if(!valid(next)||(b.projectId&&!project(b.projectId))){
     update();toast('这段时间已被占用或项目已移除，请重新核对',true);return;
    }
    const cut=cuts.get(b);
    if(cut){
     const remaining=blocks.filter(x=>!cut.fragments.some(f=>key(f)===key(x)));
     if(remaining.length!==blocks.length-cut.fragments.length||
        cut.sources.some(source=>remaining.some(x=>x.id===source.id||x.start<source.end&&source.start<x.end))){
      update();toast('相邻时间已变动，请重新核对',true);return;
     }
     blocks=[...remaining,...cut.sources];selectedID=cut.sources[0].id;
     cuts.delete(b);
    }else{
     blocks.push(next);selectedID=next.id;
    }
   }else{
    const slices=coveredSlices(blocks,b);
    if(!slices.length){update();return}
    const ids=new Set(slices.map(x=>x.id)),sources=blocks.filter(x=>ids.has(x.id));
    const fragments=removeSlices(sources,slices);
    cuts.set(b,{sources,fragments});
    blocks=[...blocks.filter(x=>!ids.has(x.id)),...fragments];
    if(!blocks.some(x=>x.id===selectedID))selectedID='';
   }
   mutated();update();
  };
  update();
  place();
  panel.querySelector('[data-frame-part]:enabled, .dt-minute-edit')?.focus({preventScroll:true});
 }
 function hideGuideTip(){
  closeFramePopup();
  clearTimeout(evidenceHideTimer);
  if(evidenceTip){evidenceTip.hidden=true;evidenceTip.replaceChildren()}
  root.querySelectorAll('.is-evidence-active:not(.dt-match-tick)').forEach(el=>el.classList.remove('is-evidence-active'));
 }
 function hideEvidence(){hideGuideTip();root.querySelectorAll('.dt-match-rail').forEach(rail=>rail.closePreview?.())}
 // The suggestion layer is rebuilt after each adoption. Keep this open
 // preview bound to the original segments, and validate against live blocks.
 function wireSegmentActions(s){
  if(!s?.segments)return;
  const date=day,rows=suggestionRows(s.segments);
  const buttons=[...evidenceTip.querySelectorAll('[data-group-adopt]')];
  function update(){
   for(const button of buttons){
    const index=Number(button.dataset.groupAdopt),count=Number(button.dataset.parts);
    const first=s.segments[index],row=count>1?rows.find(r=>r.index===index&&r.count===count):first;
    if(!row)continue;
    const segment={projectId:first.projectId,start:row.start,end:row.end};
    const overlaps=blocks.filter(b=>b.start<row.end&&b.end>row.start);
    const done=overlaps.some(b=>b.projectId===segment.projectId&&b.start<=row.start&&b.end>=row.end);
    button.disabled=!!overlaps.length;
    button.textContent=done?'✓':button.disabled?'–':s.dismissed?'↶':'＋';
    button.setAttribute('aria-label',(done?'已采纳':button.disabled?'部分已占用':s.dismissed?'恢复并计入':'采纳')+' '+label(first.projectId)+' '+fmt(row.start)+'至'+fmt(row.end));
    button.onclick=event=>{
     event.stopPropagation();
     if(day!==date||drag||!project(segment.projectId)||!valid({id:'check',...segment})){
      toast('请核对日期和已有选区',true);return;
     }
     clearTimeout(evidenceHideTimer);
     const adopted=adoptSuggestion(blocks,segment);
     blocks=adopted.blocks;selectedID=adopted.block.id;
     mutated();update();sweepBlock(adopted.block,event,segment);
    };
   }
  }
  update();
 }
 function wireEvidence(){wireVisionRail(root,hideGuideTip);root.querySelectorAll('[data-evidence]').forEach(el=>{if(el.classList.contains('dt-match-tick'))return;const show=()=>{if(framePopup||activityRange.isOpen()||activityRange.isDragging()||drag)return;hideEvidence();el.classList.add('is-evidence-active');if(!evidenceTip){evidenceTip=document.createElement('div');evidenceTip.className='dt-evidence-tip';document.body.append(evidenceTip);evidenceTip.onpointerenter=()=>clearTimeout(evidenceHideTimer);evidenceTip.onpointerleave=()=>{clearTimeout(evidenceHideTimer);evidenceHideTimer=setTimeout(hideEvidence,450)}}const beside=el.matches('.dt-suggestion');evidenceTip.classList.toggle('dt-suggestion-tip',beside);evidenceTip.classList.toggle('dt-activity-evidence-tip',el.classList.contains('dt-app-area'));evidenceTip.classList.toggle('dt-time-evidence-tip',el.classList.contains('dt-project-run'));evidenceTip.innerHTML=el.dataset.evidence; if(beside)wireSegmentActions(suggestionList.find(s=>s.id===el.dataset.suggestion)); evidenceTip.hidden=false;
 const position=()=>{
  if(evidenceTip.hidden||!el.isConnected)return;
  const anchor=el.frameAnchor||el;
  if(beside)evidenceTip.style.width=Math.min(280,Math.max(216,innerWidth-anchor.getBoundingClientRect().right-24))+'px';
  else evidenceTip.style.removeProperty('width');
  placeTimelinePopover(evidenceTip,{beside,anchor:anchor.getBoundingClientRect(),scroller:root.querySelector('.dt-scroll')});
 };
 position();evidenceTip.querySelectorAll('details').forEach(d=>d.addEventListener('toggle',position))};
 if(el.matches('.is-bucket:not(.dt-remainder,.is-dismissed)')){
  const preview=e=>{
   if(framePopup||drag)return;
   const q=inspectQuarter(el,e);
   clearTimeout(evidenceHideTimer);
   if(q||e.target.closest('button')){
    if(tip)tip.hidden=true;
    if(!el.classList.contains('is-evidence-active'))show();
   }else{
    if(evidenceTip&&!evidenceTip.hidden)hideEvidence();
    if(!tip||tip.hidden||e.type==='pointerenter')tooltip(e,el.detail,false,null,el);
    else positionBlockTip(e,el);
   }
  };
  el.onpointerenter=el.onpointermove=preview;
 }else el.onpointerenter=show;
 el.onpointerleave=()=>{if(el.detail){inspectQuarter(el,null);if(tip&&!drag)tip.hidden=true}if(framePopup)return;if(evidenceTip?.classList.contains('dt-activity-evidence-tip')||el.matches('.dt-suggestion')||el.classList.contains('dt-match-tick')){clearTimeout(evidenceHideTimer);evidenceHideTimer=setTimeout(hideEvidence,450)}else hideEvidence()};if(el.classList.contains('dt-project-run')){el.onfocusin=show;el.onfocusout=hideEvidence}el.onfocus=show;el.onblur=()=>{if(!el.matches('.dt-suggestion')&&!el.classList.contains('dt-match-tick'))hideEvidence()}});root.querySelector('.dt-scroll').onscroll=()=>{hideGuideTip();const scroller=root.querySelector('.dt-scroll'),grid=root.querySelector('.dt-grid');if(active&&scroller.clientHeight){scrollTop=scroller.scrollTop;viewMinute=Number(grid.dataset.start)+scrollTop/Number(grid.dataset.scale);onViewChange?.()}}}
 function fitPanels(){const w=root.querySelector('.dt-workspace');if(w&&innerWidth>650)w.style.setProperty('--dt-panel-height',Math.max(320,innerHeight-w.getBoundingClientRect().top-18)+'px')}
 window.addEventListener('resize',()=>{hideEvidence();fitPanels();if(active&&!drag)render()});

 function showNow(range,scale){
  clearTimeout(nowTimer);root.querySelectorAll('.dt-clock time.now-overlap').forEach(el=>el.classList.remove('now-overlap'));const line=root.querySelector('.dt-now');if(!line)return;line.hidden=true;
  if(day===today()){const n=new Date(),m=n.getHours()*60+n.getMinutes();if(m>=range.start&&m<=range.end){line.hidden=false;line.style.top=(m-range.start)*scale+'px';line.innerHTML=`<span>${fmt(m)}</span>`;line.setAttribute('aria-label','此刻 '+fmt(m));
   if(isDesktopHost()){
    const label=line.querySelector('span').getBoundingClientRect();
    root.querySelectorAll('.dt-clock time').forEach(el=>{const tick=el.getBoundingClientRect();el.classList.toggle('now-overlap',tick.left<label.right&&tick.right>label.left&&tick.top<label.bottom+3&&tick.bottom>label.top-3)});
   }
  }}
  if(isDesktopHost()&&active&&!document.hidden)nowTimer=setTimeout(()=>showNow(range,scale),60000-Date.now()%60000+50);
 }
 document.addEventListener('visibilitychange',()=>{clearTimeout(nowTimer);if(active&&!document.hidden){const grid=root.querySelector('.dt-grid');if(grid)showNow({start:Number(grid.dataset.start),end:Number(grid.dataset.end)},Number(grid.dataset.scale));}});
 const confidenceLabel={strong:'依据较强',medium:'依据中等',low:'依据较弱',mixed:'含多种依据',conflict:'项目待核对'};
 function confidenceBadge(level,explicit=false){const text=(explicit&&confidenceLabel[level])||{low:'较弱',medium:'中等',strong:'较强',mixed:'混合',conflict:'待判断'}[level]||'混合',count={low:1,medium:2,strong:3}[level],shape=count?`<svg class="dt-confidence-bars" viewBox="0 0 17 14" aria-hidden="true">${[0,1,2].map(i=>`<rect x="${i*6}" y="${10-i*4}" width="4" height="${4+i*4}" rx="1" class="${i<count?'on':''}"/>`).join('')}</svg>`:level==='conflict'?'<svg viewBox="0 0 17 14" aria-hidden="true"><path d="M8.5 1.5 16 12.5H1z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M8.5 5v3M8.5 10v.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>':'<svg viewBox="0 0 17 14" aria-hidden="true"><rect x="1" y="5" width="8" height="8" rx="1.4" fill="none" stroke="currentColor"/><rect x="7" y="1" width="8" height="8" rx="1.4" fill="none" stroke="currentColor"/></svg>';return `<span class="dt-confidence ${level}" role="img" aria-label="${confidenceLabel[level]||'混合线索'}${count?'，'+count+'格，共三格':''}">${shape}<span>${text}</span></span>`}
 function suggestionCutoff(){
  const date=new Date();
  return day>today()?0:day===today()?date.getHours()*60+date.getMinutes():1440;
 }
 function suggestionsFor(start,end,{group=false,batch=false}={}){
  const known=JSON.stringify(getState().projects.map(p=>[p.id,p.name,p.group]));
  const nowEnd=suggestionCutoff(),dismissed=stored().dismissed||[];
  const context={...contextLimits,excluded:Object.fromEntries([...excludedProjects(getState()),...personalProjects].map(id=>[id,true]))};
  const rulesKey=JSON.stringify([suggestionRules,context,nowEnd,blocks,dismissed]);
  if(!suggestionCache||suggestionCache.evidence!==evidence||suggestionCache.day!==day||suggestionCache.gap!==fileGap||suggestionCache.known!==known||suggestionCache.rules!==rulesKey){
   const g=guides(),visionDetails=new Map(),reviewSignals=new Map();
   const projectNames=Object.fromEntries(getState().projects.map(p=>[p.id,p.name]));
   const slots=suggestTimeSlots({...g,visionDetails,reviewSignals,projectLabel:label,projectIds:Object.keys(projectNames),projectNames,
    gapMinutes:fileGap,rules:suggestionRules,context,blocks,dismissed,nowEnd});
   suggestionCache={evidence,day,visionDetails,reviewSignals,gap:fileGap,known,rules:rulesKey,slots};
  }
  return availableSuggestions(batch?suggestionCache.slots.filter(s=>bulkEligible(s,suggestionRules)):suggestionCache.slots,blocks,{start,end,nowEnd,dismissed,includeDismissed:group,group,gapMinutes:fileGap});
 }
 async function adoptDay(date){
  if(!active||date!==day||drag||reviewingSuggestion)return;
  if(!await flush()||date!==day||!active||drag)return;
  const additions=suggestionsFor(0,1440,{batch:true}).filter(s=>project(s.projectId))
   .map(({start,end,projectId})=>({id:crypto.randomUUID(),start,end,projectId}));
  if(!additions.length){toast('当天没有可采纳的建议');return}
  if(additions.some((b,i)=>!valid(b)||(i&&additions[i-1].end>b.start))){
   toast('建议时间有重叠，请逐段核对',true);return;
  }
  hideEvidence();
  blocks.push(...additions);
  mutated();
  if(await persist())toast(`已采纳 ${date} 的 ${minutes(additions)} 分钟建议，可撤销`);
 }
 // Overlay only. Keep one hit target and a stable outer rectangle while the
 // pointer crosses between the overview and the exact segments.
 function detailBands(quarters){
  const bands=quarters.map(({start,bands:parts})=>`<section data-quarter="${start}">${parts.map(b=>{
   const actual=minutes(b.slices.filter(p=>p.projectId===b.projectId&&!!p.pending===!!b.pending&&!!p.dismissed===!!b.dismissed&&!p.review));
   const amount=actual?'<strong>'+actual+'分</strong>':'';
   const text=(b.end-b.start)*SCALE>=8?esc(b.review?'待核对':project(b.projectId)?.name||label(b.projectId)):'';
   return `<i class="${b.pending?'is-pending':''} ${b.dismissed?'is-skipped':''} ${b.review?'is-review':''}" data-part-start="${b.start}" style="top:${(b.start-start)/15*100}%;height:${(b.end-b.start)/15*100}%;--part:${esc(color(b.projectId))}">${text?amount:""}<span>${text}</span>${text&&b.others?`<em>+${b.others}</em>`:""}</i>`;
  }).join('')}</section>`).join('');
  return `<section class="dt-peek" aria-hidden="true"></section><section class="dt-bands" aria-hidden="true">${bands}</section>`;
 }
 function setDetails(el,frame,extras=[]){
  const items=[...frame.items,...extras].sort((a,b)=>a.start-b.start);
  const quarters=detailQuarters(items).map(q=>({...q,bands:fiveMinuteBands(q)}));
  el.detail={...frame,items,quarters};
  const signature=JSON.stringify(quarters.map(q=>q.parts.map(p=>[p.start,p.end,p.projectId,!!p.pending,!!p.dismissed,p.review])));
  if(el.detailKey===signature)return;
  el.detailKey=signature;
  el.querySelectorAll('.dt-bands,.dt-peek').forEach(node=>node.remove());
  el.classList.remove('shows-parts');
  el.activeQuarter=el.hoveredPart=null;
  el.peekWidth=0;
  el.insertAdjacentHTML('afterbegin',detailBands(quarters));
 }
 function pointInFrame(el,e){
  const {displayStart,quarters}=el.detail,rect=el.getBoundingClientRect();
  const offset=Math.max(0,Math.min(quarters.length-.00001,(e.clientY-rect.top)/rect.height*quarters.length));
  return {quarter:quarters[Math.floor(offset)],minute:displayStart+offset*15,progress:Math.max(0,Math.min(1,(e.clientX-rect.left)*3/rect.width))};
 }
 function openPartAt(el,e){
  const {quarter,minute,progress}=pointInFrame(el,e);
  if(progress<1)return false;
  const part=quarter.bands.find(p=>p.start<=minute&&minute<p.end);
  if(part){
   e.preventDefault();e.stopPropagation();
   if(!part.projectId&&!part.review&&!part.slices?.some(s=>s.projectId)){selectSegment(part.id);return true}
   openFramePopup(el,{displayStart:quarter.start,displayEnd:quarter.start+15},part);
  }
  return true;
 }
 function inspectQuarter(el,e){
  const peek=el.querySelector('.dt-peek');
  if(!peek)return null;
  const {progress,quarter,minute}=e?pointInFrame(el,e):{progress:0};
  const inspect=progress>=1,width=e?Math.round(6+progress*38):0;
  if(width!==el.peekWidth){
   peek.style.width=width+'%';
   el.peekWidth=width;
  }
  el.classList.toggle('shows-parts',inspect);
  const next=inspect?quarter.start:null;
  if(el.activeQuarter!==next){
   el.querySelector('.dt-bands .is-current')?.classList.remove('is-current');
   if(inspect)el.querySelector(`[data-quarter="${next}"]`)?.classList.add('is-current');
   el.activeQuarter=next;
  }
  const hovered=inspect&&!e.target?.closest('button')?quarter.bands.find(p=>p.start<=minute&&minute<p.end)?.start:null;
  if(el.hoveredPart!==hovered){
   el.querySelector('.dt-bands .is-pointed')?.classList.remove('is-pointed');
   if(hovered!=null)el.querySelector(`[data-part-start="${hovered}"]`)?.classList.add('is-pointed');
   el.hoveredPart=hovered;
  }
  return inspect?quarter:null;
 }
 function paintSuggestions(){
  const layer=root.querySelector('.dt-suggestions');
  if(!layer)return;
  const grid=root.querySelector('.dt-grid'),start=Number(grid.dataset.start),end=Number(grid.dataset.end);
  suggestionList=showSuggestions?suggestionsFor(start,end,{group:true}):[];
  const pending=suggestionList.flatMap(s=>(s.segments||[s]).filter(b=>b.projectId).map(b=>({...b,pending:true})));
  const reviews=showSuggestions?
   visionReviewParts(suggestionCache.visionDetails,
    [...blocks,...pending,...(stored().dismissed||[])],start,Math.min(end,suggestionCutoff())):[];
  const segmentRows=(s,rows)=>rows.map(({index,count,start,end})=>{
   const item=s.segments[index];
   const action=(i,n,from,to)=>`<button type="button" data-group-adopt="${i}" data-parts="${n}" aria-label="采纳 ${esc(label(item.projectId))} ${fmt(from)}至${fmt(to)}">＋</button>`;
   const pieces=count>1?`<details class="dt-subparts" data-ui-panel="suggestion-parts"><summary>分段采纳 · ${count} 段</summary>${s.segments.slice(index,index+count).map((p,j)=>`<div><time>${fmt(p.start)}–${fmt(p.end)}</time>${action(index+j,1,p.start,p.end)}</div>`).join('')}</details>`:'';
   return `<div class="dt-group-segment" data-group-segment="${index}"><span><time>${fmt(start)}–${fmt(end)}</time>${confidenceBadge(item.confidence)}${s.group?`<b>${esc(label(item.projectId))}</b>`:''}<small>${(item.reasons||[]).map(esc).join(item.mixedVision?'<br>':' · ')}</small></span>${action(index,count,start,end)}</div>${pieces}`;
  }).join('');
  layer.innerHTML=suggestionList.map(s=>{
   const isConflict=s.confidence==='conflict',isGroup=!!s.group&&Array.isArray(s.segments),isBucket=!!s.displayBucket&&Array.isArray(s.segments),adoptAll=isGroup||(isBucket&&s.segments.length>1),visualStart=s.displayStart??s.start,visualEnd=s.displayEnd??s.end,hasDetails=isGroup||isBucket,other=entryHours(otherEntry(getState(),s.projectId,day),getState().settings.estimates),otherCount=isGroup?(s.otherProjectIds||[]).length:0;
   const title=isConflict?'待核对':`${esc(label(s.projectId))}`;
   const segments=s.segments||[];
   const minutes=hasDetails?segments.reduce((n,x)=>n+x.end-x.start,0):visualEnd-visualStart;
   const eligibleMinutes=segments.filter(p=>s.dismissed||bulkEligible(p,suggestionRules)).reduce((n,x)=>n+x.end-x.start,0);
   const needsCheck=hasDetails&&eligibleMinutes<minutes;
   const mixed=segments.some(x=>x.confidence!==s.confidence);
   const heading=isGroup?(otherCount+1)+' 个项目':title;
   const strength=isGroup?'':confidenceBadge(mixed?'mixed':s.confidence);
   const reasons=s.reasons.filter(reason=>reason!=='窗口识别到该项目'||!s.reasons.includes('多次识别到同一项目')).map(reason=>'<p>'+esc(reason)+'</p>').join('');
   const selected=blocks.filter(b=>b.start<visualEnd&&visualStart<b.end);
   const shared=selected.length>0;
   const selectedMinutes=shared?selected.reduce((sum,b)=>sum+Math.min(visualEnd,b.end)-Math.max(visualStart,b.start),0):0;
   const split=segments.length>1||(segments.length===1&&(shared||minutes<visualEnd-visualStart)),rows=suggestionRows(segments);
   const unresolved=reviews.filter(b=>b.start>=visualStart&&b.end<=visualEnd);
   const breakdown=split?`<div class="dt-breakdown" role="group" aria-label="时间段及依据">${segmentRows(s,rows)}</div>`:'';
   const detail=evidenceCard(fmt(visualStart)+'–'+fmt(visualEnd)+(isConflict?'':s.dismissed?'　已忽略 '+minutes+' 分钟':needsCheck?'　批量可计入 '+eligibleMinutes+' 分钟':'　可计入 '+minutes+' 分钟'),
    `<span class="dt-suggestion-title"><span>${heading}</span>${strength}</span>`,
    (shared?selected.map(b=>`<p>已选 ${esc(label(b.projectId))} · ${Math.min(visualEnd,b.end)-Math.max(visualStart,b.start)} 分钟</p>`).join(''):'')+
    (needsCheck?'<p>另有 '+(minutes-eligibleMinutes)+' 分钟需单独核对</p>':'')+
    (split?'':reasons)+
    (unresolved.length?`<p>另有 ${unresolved.length} 段待核对，点击对应分段查看依据</p>`:minutes+selectedMinutes<visualEnd-visualStart?`<p>其余 ${visualEnd-visualStart-minutes-selectedMinutes} 分钟不计入</p>`:'')+
    (isConflict&&s.projectIds?.length?'<p>涉及项目：'+s.projectIds.map(id=>esc(label(id))).join('、')+'</p>':'')+
    breakdown,
    (other>0?'当天另有其他已记 '+duration(other*3600)+'，请核对是否重复。':'')+(isConflict?'项目线索不一致，请手动划定时间。':s.devices?.length?esc(s.devices.join('、')):''));
   const more=isBucket&&(otherCount||segments.length>1||segments.some(x=>x.minute))?`<button type="button" data-frame-details class="dt-suggestion-more ${otherCount?'':'dt-more-parts'}" aria-label="查看并调整建议时间段">${otherCount?'+'+otherCount:'···'}</button>`:'';
   const labelText=isGroup?`${label(s.projectId)}${otherCount?`及另外 ${otherCount} 个项目`:''}`:label(s.projectId);
   return `<div class="dt-suggestion ${shared?'dt-remainder':''} ${s.confidence} ${isGroup?'is-group':''} ${isBucket?'is-bucket':''} ${segmentSize(s)} ${s.dismissed?'is-dismissed':''} ${reminderRange&&visualStart<reminderRange.end&&visualEnd>reminderRange.start&&(!reminderRange.projectId||s.projectId===reminderRange.projectId)?'reminder-target':''}" data-suggestion="${esc(s.id)}" data-start="${visualStart}" data-evidence="${esc(detail)}" style="top:${(visualStart-start)*SCALE}px;height:${(visualEnd-visualStart)*SCALE}px;--project-color:${esc(color(s.projectId))}" role="group" tabindex="${isConflict||s.dismissed?0:-1}" aria-label="${s.dismissed?'已不采纳建议':isConflict?'多项目':'建议'} ${fmt(visualStart)}至${fmt(visualEnd)} ${esc(labelText)} ${confidenceLabel[s.confidence]}"><span><small>${isConflict?'多项目':s.dismissed?'已忽略':isGroup?'组合建议':'建议'}</small><b>${isConflict?(segmentSize(s)?'多项目':'待核对'):esc(label(s.projectId))}</b>${more}</span>${isConflict?'':`<button type="button" data-adopt-suggestion="${esc(s.id)}" aria-label="${s.dismissed?'恢复并计入':needsCheck?eligibleMinutes?'按规则采纳':'逐段核对':adoptAll?'全部采纳':'采纳'} ${fmt(visualStart)}至${fmt(visualEnd)} ${esc(labelText)} 的建议"><svg viewBox="0 0 20 20" aria-hidden="true">${s.dismissed?'<path fill="none" stroke-linejoin="round" d="M7 3 3 7l4 4M3 7h8a5 5 0 1 1 0 10H8"/>':isGroup?'<path opacity=".65" d="M12 5h6M15 2v6"/><path d="M2 13h10M7 8v10"/>':'<path d="M4 10h12M10 4v12"/>'}</svg></button>`}${s.dismissed?'':`<button type="button" class="dt-cancel-selection" data-dismiss-suggestion="${esc(s.id)}" aria-label="不采纳 ${fmt(visualStart)}至${fmt(visualEnd)} 的建议" title="不采纳这段建议"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 3.5 9 9m0-9-9 9"/></svg></button>`}</div>`;
  }).join('');
  const detailsToShow=[...pending,...reviews];
  const within=(frame,parts)=>parts.filter(b=>b.start<frame.displayEnd&&b.end>frame.displayStart)
   .map(b=>({...b,start:Math.max(b.start,frame.displayStart),end:Math.min(b.end,frame.displayEnd)}));
  // Include other candidate projects in the details affordance. A review
  // is explicitly separate from the segments accepted by the plus button.
  function detailCount(button,el){
   const others=new Set(el.detail.items.filter(b=>!b.dismissed&&!b.review&&(!el.frame||!b.pending)&&b.projectId&&b.projectId!==el.detail.projectId).map(b=>b.projectId));
   const review=el.detail.items.filter(b=>b.review).length;
   button.textContent=others.size?'+'+others.size:'···';
   button.classList.toggle('dt-more-parts',!others.size);
   if(review)button.setAttribute('aria-label',button.getAttribute('aria-label')+'，另有 '+review+' 段待核对');
  }
  suggestionList.forEach((s,i)=>{
   const el=layer.children[i];
   if(!s.displayBucket||el.classList.contains('dt-remainder'))return;
   setDetails(el,{displayStart:s.displayStart,displayEnd:s.displayEnd,projectId:s.projectId,items:[]},within(s,detailsToShow));
   if(el.detail.items.some(b=>b.review)&&!el.querySelector('[data-frame-details]')){
    el.querySelector(':scope > span').insertAdjacentHTML('beforeend','<button type="button" data-frame-details class="dt-suggestion-more dt-more-parts" aria-label="核对全部时段">···</button>');
   }
   const more=el.querySelector('[data-frame-details]');
   if(more)detailCount(more,el);
   if(more)more.onclick=e=>{e.stopPropagation();openFramePopup(el,el.detail)};
  });
  for(const el of root.querySelectorAll('.dt-allocation')){
   const frame=el.frame,extras=within(frame,detailsToShow);
   setDetails(el,frame,extras);
   el.remainders=new Map();
   if(extras.length){
    suggestionList.forEach((s,i)=>{
     if(s.dismissed||s.start>=frame.displayEnd||s.end<=frame.displayStart)return;
     const pendingEl=layer.children[i];
     pendingEl.frameAnchor=el;
     for(let t=s.displayStart??s.start;t<(s.displayEnd??s.end);t+=15)el.remainders.set(t,pendingEl);
    });
   }
   const details=el.querySelector('[data-frame-details]');
   details.hidden=el.detail.items.length<2&&!el.detail.items.some(b=>b.start%5||b.end%5);
   details.setAttribute('aria-label',`查看并调整 ${fmt(frame.displayStart)}至${fmt(frame.displayEnd)} 的 ${el.detail.items.length} 段时间`);
   detailCount(details,el);
   el.classList.toggle('dt-combo',!details.hidden);
  }
  // A mixed cell without a block keeps one review control beside the drag area.
  for(const at of new Set(reviews.map(b=>Math.floor(b.start/15)*15))){
   if([...blocks,...pending].some(b=>b.start<at+15&&b.end>at))continue;
   const items=reviews.filter(b=>b.start>=at&&b.start<at+15);
   const action=document.createElement('button');
   action.type='button';action.dataset.frameDetails='';
   action.className='dt-review-only';
   action.textContent='待核对';
   action.setAttribute('aria-label',`核对 ${fmt(at)}至${fmt(at+15)} 的识别线索`);
   action.style.top=(at-start+7.5)*SCALE+'px';
   action.onclick=()=>openFramePopup(action,{displayStart:at,displayEnd:at+15,items});
   layer.append(action);
  }
  // A dismissed slice inside an active suggestion is drawn in its bands only.
  suggestionList.forEach((s,i)=>{
   if(s.dismissed&&suggestionList.some(other=>!other.dismissed&&other.displayBucket&&s.start<other.displayEnd&&s.end>other.displayStart))
    layer.children[i].classList.add('dt-remainder');
  });
  layer.querySelectorAll('[data-adopt-suggestion]').forEach(button=>{
   button.onfocus=()=>{const el=button.closest('[data-evidence]');el?.dispatchEvent(new FocusEvent('focus'))};
   button.onblur=e=>{if(!evidenceTip?.contains(e.relatedTarget))hideEvidence()};
   button.onclick=e=>{
    e.stopPropagation();if(drag||saving||reviewingSuggestion)return;
    let s=suggestionList.find(s=>s.id===button.dataset.adoptSuggestion);if(!s||(!s.group&&!s.displayBucket&&!project(s.projectId)))return;
    if(s.segments&&!s.dismissed){
     const eligible=s.segments.filter(p=>bulkEligible(p,suggestionRules));
     if(!eligible.length){
      const el=button.closest('.dt-suggestion');
      openFramePopup(el,el.detail||{displayStart:s.start,displayEnd:s.end,items:s.segments.map(x=>({...x,pending:true}))});return;
     }
     if(eligible.length<s.segments.length)s={...s,segments:eligible,partial:true};
    }
    const segments=(s.group||s.displayBucket)?(s.segments||[]):[s],invalid=segments.find(segment=>!project(segment.projectId)||!valid({id:'check',start:segment.start,end:segment.end,projectId:segment.projectId}));
    if(invalid){toast('组合建议有时间段与现有选区重叠，请先单独核对',true);return}
    const adopted=adoptSuggestion(blocks,s);blocks=adopted.blocks;selectedID=adopted.block?.id||adopted.blocksAdded?.[0]?.id||'';hideEvidence();mutated();if(adopted.block)sweepBlock(adopted.block,e,(s.group||s.displayBucket)?(s.segments?.[0]||s):s);toast(s.partial?'已采纳符合规则的时间，其余请单独核对':s.group?'已采纳组合建议，正在保存并更新项目时长':s.displayBucket?'已采纳细分建议，正在保存并更新项目时长':'已采纳，正在保存并更新项目时长');
   };
  });
  layer.querySelectorAll('[data-dismiss-suggestion]').forEach(button=>button.onclick=e=>{e.stopPropagation();const suggestion=suggestionList.find(s=>s.id===button.dataset.dismissSuggestion);if(suggestion)void dismissSuggestion(suggestion)});
  root.querySelector('.dt-selection-hint').hidden=!!blocks.length||!!layer.children.length;
  wireEvidence();
  const toggle=root.querySelector('#dt-toggle-suggestions');toggle.classList.toggle('active',showSuggestions);toggle.setAttribute('aria-pressed',String(showSuggestions));const conflicts=reviews.filter(b=>b.mixedVision&&!b.projectId).length;toggle.title=evidenceWarnings.join('；')||(conflicts?conflicts+' 处项目冲突，需核对':'显示或隐藏规则建议区间');toggle.dataset.warning=String(!!evidenceWarnings.length||!!conflicts);
 }
 function paintBlocks(){if(!drag&&tip)tip.hidden=true;const grid=root.querySelector('.dt-grid');if(!grid)return;const start=Number(grid.dataset.start),scale=SCALE;const frames=allocationFrames(blocks,selectedID,start);
  root.querySelector('.dt-blocks').innerHTML=frames.map(frame=>{
   const {primary:b,items,displayStart,displayEnd}=frame;
   const combo=items.length>1,partial=combo||b.start!==displayStart||b.end!==displayEnd;
   const {projectId,others}=frame;
   const name=label(projectId);
   const more=`<button type="button" data-frame-details class="${others?'':'dt-more-parts'}" aria-label="查看并调整 ${fmt(displayStart)}至${fmt(displayEnd)} 的 ${items.length} 段时间">${others?'+'+others:'···'}</button>`;
   const summary=items.map(item=>fmt(item.start)+'–'+fmt(item.end)+' '+label(item.projectId)).join('，');
   const resize=edge=>partial?'':`<button type="button" class="dt-resize ${edge}" data-edge="${edge}" aria-label="调整${edge==='start'?'起始':'结束'}时间，方向键每次15分钟"></button>`;
   const cancelLabel=combo?`取消 ${fmt(displayStart)}至${fmt(displayEnd)} 的全部 ${items.length} 段时间`:`取消 ${fmt(items[0].start)}至${fmt(items[0].end)} 时间段`;
   const cancel=`<button type="button" class="dt-cancel-selection" data-cancel-block="${esc(b.id)}" aria-label="${cancelLabel}" title="${cancelLabel}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 3.5 9 9m0-9-9 9"/></svg></button>`;
   return `<div class="dt-allocation ${(displayEnd-displayStart)*scale>=26?'dt-roomy':''} ${segmentSize(frame)} ${projectId?'assigned':'pending'} ${selectedID===b.id?'focused':''} ${frame.sources.some(changedBlock)?'modified':'applied'} ${partial?'dt-precise':''} ${combo?'dt-combo':''}" data-block="${esc(b.id)}" style="top:${(displayStart-start)*scale}px;height:${(displayEnd-displayStart)*scale}px;--project-color:${esc(color(projectId))}" tabindex="0" role="${combo?'group':'button'}" aria-label="${esc(summary)}">${cancel}${resize('start')}<div><span>${esc(name)}</span>${more}</div>${resize('end')}</div>`;
  }).join('');
  root.querySelectorAll('[data-cancel-block]').forEach(button=>button.onclick=e=>{
   e.stopPropagation();
   const frame=button.closest('[data-block]').frame;
   if(!frame||drag||reviewingSuggestion)return;
   hideEvidence();
   blocks=removeSlices(blocks,frame.items);
   if(!blocks.some(b=>b.id===selectedID))selectedID='';
   mutated();
  });
  root.querySelector('.dt-selection-hint').hidden=!!blocks.length;
  root.querySelectorAll('[data-block]').forEach((el,i)=>{
   const details=el.querySelector('[data-frame-details]');
   const frame=el.frame=frames[i];
   details.onclick=e=>{e.stopPropagation();openFramePopup(el,el.detail)};
   el.selectAt=e=>{
    if(e&&openPartAt(el,e))return;
    if(!frame.others&&el.detail.items.length>1){e?.stopPropagation();openFramePopup(el,el.detail);return}
    const parts=e?frame.quarters[Math.floor((pointInFrame(el,e).quarter.start-frame.displayStart)/15)].parts:frame.items;
    selectSegment((parts.find(b=>b.projectId===frame.projectId)||parts[0]).id);
   };
   let shown=null,pending=null;
   const show=e=>{
    if(drag||framePopup)return;
    if(el.releasePoint){
     // A new block under a stationary pointer gets a synthetic enter.
     // Let the release animation finish unless the user moves on purpose.
     if(!e||Math.hypot(e.clientX-el.releasePoint.x,e.clientY-el.releasePoint.y)<4)return;
     delete el.releasePoint;
    }
    if(e&&el.dataset.sweep)delete el.dataset.sweep;
    const q=inspectQuarter(el,e);
    const remainder=!q?.parts.some(b=>b.review)&&(q||!e)&&el.remainders?.get(q?.start??frame.displayStart);
    if(q===shown&&remainder===pending&&(pending||tip&&!tip.hidden)){
     if(tip&&!tip.hidden&&e)positionBlockTip(e,el);
     return;
    }
    shown=q;pending=remainder;
    if(tip)tip.hidden=true;
    hideEvidence();
    if(pending){pending.onpointerenter?.();return}
    const r=el.getBoundingClientRect();
    tooltip(e||{clientX:r.right,clientY:r.top+Math.min(r.height,scale*15)/2},el.detail,false,q,el);
   };
   const leave=()=>{delete el.releasePoint;inspectQuarter(el,null);pending?.onpointerleave?.();shown=pending=null;if(!drag&&tip)tip.hidden=true};
   el.onpointerenter=el.onpointermove=show;
   el.onpointerleave=leave;
   el.addEventListener('focusin',()=>show());
   el.addEventListener('focusout',leave);
   el.onkeydown=e=>{if(e.target!==el&&!e.target.dataset.edge)return;if(e.key==='Enter'||e.key===' '){e.preventDefault();el.selectAt()}if(e.target.dataset.edge&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();const b=blocks.find(b=>b.id===el.dataset.block),next={...b,[e.target.dataset.edge]:b[e.target.dataset.edge]+(e.key==='ArrowUp'?-15:15)};if(valid(next)){Object.assign(b,next);mutated()}else toast('调整后会重叠或超出当天范围',true)}}});paintSuggestions()}
 function overlap(b){return blocks.find(other=>other.id!==b.id&&other.start<b.end&&other.end>b.start)}
 function valid(b){return b.start>=0&&b.end<=1440&&b.end>b.start&&!overlap(b)}
 // Run once on a confirmed gesture, never on selection, redraw or autosave.
 function sweepBlock(block,event,suggestion){
  const range=suggestion||block;
  const el=[...root.querySelectorAll('.dt-allocation.focused')].find(node=>node.frame.displayStart<=range.start&&node.frame.displayEnd>range.start);
  if(!el||el.dataset.block!==block.id)return;
  const {displayStart,displayEnd}=el.frame,minutes=displayEnd-displayStart;
  // A suggestion can join neighbouring blocks. Leave their existing fill intact.
  if(suggestion||displayStart!==block.start||displayEnd!==block.end){
   el.style.setProperty('--sweep-top',100*(range.start-displayStart)/minutes+'%');
   el.style.setProperty('--sweep-bottom',100*Math.max(0,displayEnd-range.end)/minutes+'%');
  }
  // Use the painted range after snapping, including when released outside the lane.
  const bounds=el.getBoundingClientRect(),width=el.clientWidth;
  const top=bounds.top+el.clientTop+el.clientHeight*(range.start-displayStart)/minutes;
  const height=el.clientHeight*(range.end-range.start)/minutes;
  const keyboard=event.type==='click'&&event.detail===0;
  const clamp=(offset,size)=>keyboard?size/2:Math.max(0,Math.min(size,offset));
  const x=clamp(event.clientX-bounds.left-el.clientLeft,width),y=clamp(event.clientY-top,height);
  const distance=Math.hypot(Math.max(x,width-x),Math.max(y,height-y));
  const travel=Math.max(0,Math.min(1,(distance-110)/180));
  el.style.setProperty('--sweep-x',100*x/(width||1)+'%');
  el.style.setProperty('--sweep-y',100*y/(height||1)+'%');
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  // Vary the drift once per gesture, never from frame to frame.
  el.style.setProperty('--sweep-seed',Math.random()*360+'deg');
  el.style.setProperty('--sweep-time',1050+travel*100+'ms');
  const finish=e=>{
   if(e.animationName!=='dt-sweep'||e.pseudoElement!=='::before')return;
   delete el.dataset.sweep;
   el.removeEventListener('animationend',finish);
   el.removeEventListener('animationcancel',finish);
  };
  el.addEventListener('animationend',finish);
  el.addEventListener('animationcancel',finish);
  if(!keyboard)el.releasePoint={x:event.clientX,y:event.clientY};
  el.dataset.sweep=suggestion?'adopt':'manual';
 }
 function mutated(){blocks.sort((a,b)=>a.start-b.start);dirty=true;const grid=root.querySelector('.dt-grid'),nextRange=viewRange(guides());if(grid&&(nextRange.start<Number(grid.dataset.start)||nextRange.end>Number(grid.dataset.end))){scrollTop=null;render()}else{paintBlocks();renderList()}status('正在保存选区并更新项目时长…');clearTimeout(saveTimer);saveTimer=setTimeout(()=>persist(),450)}
 function mountDayPicker(select,info){
  mountProjectSelect(select,getState().projects,{
   groups:getState().settings.projectGroups||[],
   pinnedIds:()=>new Set([...(info||projectInfo())].filter(([,v])=>v.next>0||v.base>0||v.base===null).map(([id])=>id))
  });
 }
 function projectRail(xs,start,span,id){
  const pct=n=>100*n/span+'%';
  return projectRuns(xs,displayGap).map(run=>{
   const detail=`<div class="dt-time-tip"><time>${fmt(run.start)}–${fmt(run.end)}</time><strong>${duration(minutes(run.items)*60)}</strong></div>`;
   const buttons=run.items.map((b,i)=>{
    const prev=run.items[i-1],next=run.items[i+1];
    const left=prev?(prev.end+b.start)/2:b.start,right=next?(b.end+next.start)/2:b.end;
    return `<button class="dt-project-segment ${selectedID===b.id?'focused':''}" data-segment="${esc(b.id)}" style="flex:${right-left} 1 0" aria-label="${fmt(b.start)}至${fmt(b.end)} ${esc(label(id))}"></button>`;
   }).join('');
   return `<div class="dt-project-run" data-evidence="${esc(detail)}" style="--pieces:${run.items.length};left:${pct(run.start-start)};width:${pct(run.end-run.start)}">${buttons}</div>`;
  }).join('');
 }
 function renderList(){const list=root.querySelector('#dt-block-list');if(!list)return;const queue=root.querySelector('#dt-queue'),amount=reviewQueue(suggestionsFor(0,1440,{batch:true})).minutes;
 queue.hidden=!amount;queue.textContent='待核对 '+amount+' 分钟 ›';queue.onclick=openQueue;
 root.querySelector('#dt-count').hidden=!!amount;root.querySelector('#dt-count').textContent=blocks.length?`${blocks.length} 段${blocks.some(b=>!b.projectId)?' · 有待分配':''}`:'拖出第一段时间';root.querySelector('#dt-selected-total').textContent=duration(minutes(blocks)*60);const info=projectInfo(),ids=[...info.keys()].filter(id=>{const p=info.get(id);return p.base!==0||p.next!==0});list.innerHTML=ids.map(id=>{const p=info.get(id),xs=blocks.filter(b=>b.projectId===id),start=(fullDay||blocks.some(b=>b.start<480))?0:480,span=1440-start;return `<section class="dt-project-group" style="--project-color:${esc(color(id))}"><header><span>${groupBadge(project(id))}<span class="dt-project-name">${esc(project(id)?.name||'待分配')}</span></span><strong>${p.total==null?'待配置':compact(p.total*60)}</strong></header>${xs.length?`<div class="dt-project-rail" aria-label="${esc(label(id))} 当天时间段"><div class="dt-rail-baseline"></div>${projectRail(xs,start,span,id)}</div><div class="dt-rail-labels"><span>${fmt(start)}</span><span>${start===0?'12:00':'16:00'}</span><span>24:00</span></div>`:''}${xs.map(b=>`<div class="dt-block-row ${b.id===selectedID?'focused':''}" data-row="${esc(b.id)}" ${b.id!==selectedID?'hidden':''} style="--project-color:${esc(color(b.projectId))}"><span class="dt-row-dot"></span><div class="dt-row-times"><select data-field="start" aria-label="开始时间">${options(b.start)}</select><span>–</span><select data-field="end" aria-label="结束时间">${options(b.end,true)}</select></div><strong>${duration((b.end-b.start)*60)}</strong><div class="dt-row-project">${projectPicker(b.projectId,'dt-project-'+b.id,'时间段所属项目')}<button class="quiet dt-unassign" data-unassign aria-label="改为待分配" title="改为待分配" ${!b.projectId?'hidden':''}>×</button></div><small class="dt-block-state">${b.projectId?changedBlock(b)?'保存中':'已计入':'待分配'}</small><button type="button" class="quiet dt-delete" data-delete aria-label="删除 ${fmt(b.start)} 时间段">×</button></div>`).join('')}</section>`}).join('')||'<p class="dt-empty-selections">在左侧划定时间，再分配给项目。</p>';list.querySelectorAll('[data-segment]').forEach(el=>el.onclick=()=>{hideGuideTip();selectSegment(el.dataset.segment,true)});
  list.querySelectorAll('[data-row]').forEach(row=>{const b=blocks.find(b=>b.id===row.dataset.row);row.onpointerdown=e=>{if(e.target.closest('button,select,input,summary'))return;selectedID=b.id;paintBlocks();row.classList.add('focused');for(const other of list.querySelectorAll('[data-row]'))if(other!==row)other.classList.remove('focused')};row.querySelectorAll('[data-field]').forEach(el=>el.onchange=()=>{const next={...b,[el.dataset.field]:Number(el.value)};if(!valid(next)){toast('时间段不能重叠，且结束时间要晚于开始时间',true);renderList();return}Object.assign(b,next);selectedID=b.id;mutated()});const select=row.querySelector('select[id]');mountDayPicker(select,info);select.onchange=()=>{b.projectId=select.value;defaultProject=select.value;selectedID=b.id;mutated();const def=root.querySelector('#dt-default-project');if(def){def.value=defaultProject;def._projectCaption?.();root.querySelector('#dt-clear-default').hidden=!defaultProject}};row.querySelector('[data-unassign]').onclick=()=>{b.projectId='';mutated()};row.querySelector('[data-delete]').onclick=()=>{blocks=blocks.filter(x=>x.id!==b.id);mutated()};});renderTotals();root.querySelector('#dt-persist-note').textContent=blocks.some(b=>!b.projectId)?'待分配的选区也会保存；选择项目后自动计入。':''}
 function totals(xs){const m=new Map();for(const b of assigned(xs))m.set(b.projectId,(m.get(b.projectId)||0)+b.end-b.start);return m}
 const compact=seconds=>duration(seconds).replaceAll(' ','').replace('分钟','分');
 function projectInfo(){const old=totals(applied),next=totals(blocks),entries=getState().entries.filter(e=>e.date===day&&e.kind!=='none'),ids=[...new Set([...old.keys(),...next.keys(),...entries.map(e=>e.projectId),...(blocks.some(b=>!b.projectId)?['']:[])])];return new Map(ids.map(id=>{const e=entries.find(e=>e.projectId===id),h=entryHours(otherEntry(getState(),id,day),getState().settings.estimates),base=h==null?null:h*60,n=id?(next.get(id)||0):minutes(blocks.filter(b=>!b.projectId));return [id,{base,next:n,total:base==null?null:base+n}]}))}
 const equationTime=seconds=>esc(compact(seconds)).replace(/(小时|分)/g,'<em>$1</em>');
 function renderTotals(){root.querySelector('#dt-project-totals').replaceChildren();wireEvidence()}

 function selectSegment(id,reveal=false){selectedID=id;paintBlocks();renderList();if(reveal){const b=blocks.find(b=>b.id===id),grid=root.querySelector('.dt-grid'),scroller=root.querySelector('.dt-scroll');if(b&&grid)scroller.scrollTop=Math.max(0,(b.start-Number(grid.dataset.start)-30)*SCALE);root.querySelector(`[data-row="${CSS.escape(id)}"]`)?.scrollIntoView({block:'nearest'})}}

 // Acknowledging the save must not replace a block during its afterglow.
 function refreshSavedBlocks(){
  for(const el of root.querySelectorAll('.dt-allocation[data-block]')){
   const block=el.frame;
   if(!block)continue;
   const modified=block.sources.some(changedBlock);
   el.classList.toggle('modified',modified);
   el.classList.toggle('applied',!modified);
  }
  paintSuggestions();
 }
 async function persist(){clearTimeout(saveTimer);if(drag)return false;if(saving){const ok=await saving;if(!ok)return false;if(dirty)return persist();return true}if(!dirty)return true;const date=day,snapshot=clone(blocks),base=baseline;let success=false;saving=(async()=>{try{if(!await flushMain())return false;const live=await(await fetch('/api/state')).json();const liveDay=live.state.timelineDays?.[date]||{blocks:[],applied:[]};if(allocationSnapshot(liveDay)!==base)throw Error('时间线已被另一窗口或同步更新，当前选区保留在页面中；请核对后重新载入');const res=await fetch('/api/auto/timeline',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:live.revision,date,blocks:snapshot,apply:true})}),value=await res.json();if(!res.ok)throw Error(value.error||'时间线保存失败');applyEnvelope(value);if(date===day){
   const picker=root.querySelector('#dt-default-project');
   if(picker)mountDayPicker(picker);
   baseline=allocationSnapshot(value.state.timelineDays[date]);applied=clone(value.state.timelineDays[date].applied||[]);if(same(blocks,snapshot))dirty=false;status(dirty?'正在保存新的调整…':'已保存 · 项目时长已同步');renderDates();refreshSavedBlocks();renderList()}success=true;const retry=root.querySelector('#dt-retry-save');if(retry)retry.hidden=true;window.dispatchEvent(new Event('journal-timeline-change'));return true}catch(e){status('尚未保存：'+e.message,true);toast(e.message,true);return false}})();try{return await saving}finally{saving=null;if(active)renderList();if(dirty&&success){clearTimeout(saveTimer);saveTimer=setTimeout(()=>persist(),450)}else if(dirty){status('有未保存的选区，请重试保存',true);const retry=root.querySelector('#dt-retry-save');if(retry)retry.hidden=false}}}
 async function dismissSuggestion(s){
  if(drag||reviewingSuggestion)return;
  const date=day;
  if(!await flush()||!await flushMain()||day!==date||!active||reviewingSuggestion)return;
  reviewingSuggestion=true;root.inert=true;
  try{
   const live=await(await fetch('/api/state')).json(),res=await fetch('/api/auto/timeline/dismiss',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:live.revision,date:day,start:s.start,end:s.end,projectId:s.projectId||'',ranges:s.segments?.map(({start,end,projectId})=>({start,end,projectId}))})}),value=await res.json();
   if(!res.ok)throw Error(value.error||'建议尚未处理，请重试');
   applyEnvelope(value);adopt();hideEvidence();render();window.dispatchEvent(new Event('journal-timeline-change'));window.webkit?.messageHandlers?.journalNative?.postMessage({action:'refreshDaySummary'});toast('已不采纳这段建议，可通过撤销恢复');
  }catch(e){toast(e.message,true)}finally{reviewingSuggestion=false;root.inert=false}
 }
 window.addEventListener('journal-suggestions-changed',async()=>{
  if(reviewingSuggestion||!await flush()||!await flushMain())return;
  try{const res=await fetch('/api/state');if(!res.ok)throw Error('建议状态读取失败');applyEnvelope(await res.json());adopt();await refresh();render()}catch(e){toast(e.message,true)}
 });
 async function flush(){if(reviewingSuggestion)return false;if(saving&&!await saving)return false;if(dirty)return persist();return true}
 async function changeDay(value,{atNow=false,range=null,queue=false}={}){if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||drag)return false;if(!await flush()||onSelectedDateChange&&!await flushMain())return false;
 const review=document.querySelector('dialog.qr[open]');
 if(review?.inert)return false;
 review?.close();
 if(queue)try{await refresh()}catch{toast('暂时无法更新线索，显示上次结果',true)}
 day=value;pendingNowJump=atNow;if(atNow&&new Date().getHours()<8)fullDay=true;onSelectedDateChange?.(value);selectedID='';scrollTop=null;reminderRange=range;if(range){if(range.start<480)fullDay=true;showSuggestions=true;restoredScrollMinute=Math.max(0,range.start-30);visibleHours=Math.min(24,Math.max(visibleHours,Math.ceil((range.end-range.start+60)/60)))}adopt();render();if(queue)openQueue();if(range)requestAnimationFrame(()=>root.querySelector('.dt-suggestion.reminder-target')?.focus({preventScroll:true}));return true}
 let tip=null;
 function tooltip(e,b,bad,quarter,anchor){
  if(!tip){tip=document.createElement('div');tip.className='dt-drag-tip';tip.setAttribute('role','tooltip');document.body.append(tip)}
  tip.hidden=false;tip.classList.toggle('conflict',!!bad);
  const start=quarter?.start??b.displayStart??b.start,end=quarter?start+15:b.displayEnd??b.end;
  const parts=quarter?.parts||b.items||[b];
  const measured=anchor?.frame?parts.filter(p=>!p.pending):parts.filter(p=>!p.dismissed&&!p.review);
  const unresolved=parts.filter(p=>p.review);
  const medium=p=>!p.review&&p.confidence==='medium'?' · 中等':'';
  const suggestion=anchor?.matches('.dt-suggestion');
  const check=suggestion?minutes(measured.filter(p=>!bulkEligible(p,suggestionRules))):0;
  const status=suggestion?(check?'建议 ':'可计入 '):unresolved.length?'已计入 ':'';
  const heading=`<strong>${fmt(start)}–${fmt(end)}<span>${status}${duration(minutes(measured)*60)}</span></strong>`;
  const dot=id=>`<i style="background:${esc(color(id))}"></i>`;
  let rows;
  if(anchor&&!quarter){
   const byProject=totals(measured);
   if(measured.some(p=>!p.projectId))byProject.set('',minutes(measured.filter(p=>!p.projectId)));
   const ranked=[...byProject].sort((a,b)=>b[1]-a[1]);
   const total=minutes(measured);
   rows=ranked.map(([id,n])=>`<div class="dt-share">${dot(id)}<b>${esc(label(id))}</b><span>${duration(n*60)}</span><i aria-hidden="true" style="--share:${n/total*100}%;--part:${esc(color(id))}"></i></div>`).join('');
  }else rows=parts.map(p=>{
   if(p.review)return `<div class="is-pending">${dot('')}<time>${fmt(p.start)}–${fmt(p.end)}</time><b>${p.projectId?esc(label(p.projectId))+' · 时长不足，待核对':p.review}</b></div>`;
   const exact=parts.length>1||p.start!==start||p.end!==end;
   return `<div class="${p.pending?'is-pending':''}">${dot(p.projectId)}${exact?`<time>${fmt(p.start)}–${fmt(p.end)}</time>`:''}<b>${esc(label(p.projectId))}${p.pending?(p.dismissed?' · 已忽略':' · 建议'+medium(p)):''}</b>${parts.length>1?`<span>${duration((p.end-p.start)*60)}</span>`:''}</div>`;
  }).join('');
  if(unresolved.length){
   const sec=Math.floor(unresolved[0].active||0);
   rows+=`<div class="is-pending">${sec&&end-start===15?'前台 '+Math.floor(sec/60)+' 分 '+sec%60+' 秒':''}<span>待核对 ${unresolved.length} 段</span></div>`;
  }
  const hint=unresolved.length?'<footer>点击待核对段查看依据并确认计入</footer>':quarter?'<footer>点击项目段调整计入时间</footer>':anchor?.querySelector('.dt-peek')?'<footer>向右移动查看分段 <span aria-hidden="true">→</span></footer>':'';
  const batchNote=check?'<footer>批量可计入 '+(minutes(measured)-check)+' 分钟，另有 '+check+' 分钟需核对</footer>':'';
  tip.innerHTML=heading+rows+batchNote+hint+(bad?`<small>与 ${esc(label(bad.projectId))} ${fmt(bad.start)}–${fmt(bad.end)} 重叠</small>`:'');
  positionBlockTip(e,anchor);
 }
 function positionBlockTip(e,anchor){
  const r=tip.getBoundingClientRect(),box=anchor?.getBoundingClientRect();
  let x=(box?.right??e.clientX)+12,y=box?e.clientY-r.height/2:e.clientY-r.height-16;
  if(x+r.width>innerWidth-12)x=(box?.left??e.clientX)-r.width-12;
  if(!box&&y<12)y=e.clientY+20;
  tip.style.left=Math.max(12,Math.min(x,innerWidth-r.width-12))+'px';
  tip.style.top=Math.max(12,Math.min(y,innerHeight-r.height-12))+'px';
 }
 function cancelDrag(){if(!drag)return;try{drag.lane.releasePointerCapture(drag.pointer)}catch{}drag=null;cancelAnimationFrame(raf);raf=0;if(tip)tip.hidden=true;root.querySelector('.dt-preview')?.setAttribute('hidden','');root.classList.remove('dt-dragging')}
 function wirePointer(range,scale){const lane=root.querySelector('.dt-select-lane'),scroller=root.querySelector('.dt-scroll'),preview=root.querySelector('.dt-preview');const minute=(y,snap=Math.round)=>Math.max(0,Math.min(1440,snap((range.start+(y-lane.getBoundingClientRect().top)/scale)/15+1e-7)*15));
  function update(e){if(!drag)return;drag.last=e;const n=minute(e.clientY);let next;if(drag.original)next={...drag.original,[drag.edge]:Math.abs(e.clientY-drag.initialY)<3?drag.original[drag.edge]:n};else next={id:drag.id,...quarterSelection(drag.anchor,n),projectId:defaultProject};if(next.end<=next.start){if(drag.edge==='start')next.start=next.end-15;else next.end=next.start+15}const bad=overlap(next);drag.next=next;drag.bad=bad;preview.hidden=false;preview.classList.toggle('conflict',!!bad);preview.style.top=(next.start-range.start)*scale+'px';preview.style.height=(next.end-next.start)*scale+'px';preview.style.setProperty('--project-color',color(next.projectId));preview.innerHTML=`<time>${fmt(next.start)}–${fmt(next.end)}</time><strong>${duration((next.end-next.start)*60)}</strong>`;tooltip(e,next,bad)}
  function autoScroll(){if(!drag)return;const r=scroller.getBoundingClientRect(),y=drag.last.clientY;let delta=y<r.top+35?-Math.min(13,(r.top+35-y)/3):y>r.bottom-35?Math.min(13,(y-r.bottom+35)/3):0;if(delta){scroller.scrollTop+=delta;update(drag.last)}raf=requestAnimationFrame(autoScroll)}
  lane.onpointerdown=e=>{if(e.button!==0||saving)return;const cancel=e.target.closest('[data-cancel-block],[data-frame-details],[data-adopt-suggestion],[data-dismiss-suggestion]');if(cancel)return;
   const suggestion=e.target.closest('.dt-suggestion');
   if(suggestion?.detail&&!suggestion.classList.contains('is-dismissed')&&openPartAt(suggestion,e))return;
   if(suggestion?.classList.contains('is-dismissed')&&!suggestion.classList.contains('conflict')){
    const part=suggestionList.find(s=>s.id===suggestion.dataset.suggestion);
    if(part?.projectId){
     e.preventDefault();e.stopPropagation();
     openFramePopup(suggestion,suggestion.detail);
     return;
    }
   }
   hideEvidence();const blockEl=e.target.closest('[data-block]'),edge=e.target.closest('[data-edge]');if(blockEl&&!edge){blockEl.selectAt(e);return}e.preventDefault();const b=blockEl?blocks.find(b=>b.id===blockEl.dataset.block):null;drag={lane,pointer:e.pointerId,initialY:e.clientY,anchor:minute(e.clientY,b?Math.round:Math.floor),id:crypto.randomUUID(),original:b?clone(b):null,edge:edge?.dataset.edge,last:e};lane.setPointerCapture(e.pointerId);root.classList.add('dt-dragging');update(e);raf=requestAnimationFrame(autoScroll)};
  lane.onpointermove=e=>{if(drag)update(e)};lane.onpointerup=e=>{if(!drag)return;update(e);const d=drag;cancelDrag();if(d.bad){toast(`与 ${label(d.bad.projectId)} 的已有选区重叠，请调整边界`,true);return}if(!valid(d.next))return;if(d.original&&d.next[d.edge]===d.original[d.edge]){selectSegment(d.original.id);return}if(d.original)Object.assign(blocks.find(b=>b.id===d.original.id),d.next);else blocks.push(d.next);selectedID=d.next.id;mutated();if(!d.original||d.next[d.edge]!==d.original[d.edge])sweepBlock(d.next,e)};lane.onpointercancel=cancelDrag;lane.onlostpointercapture=()=>{if(drag)cancelDrag()};
 }
 document.addEventListener('keydown',e=>{if(e.key==='Escape')hideEvidence();if(e.key==='Escape'&&drag){e.preventDefault();cancelDrag()}if(active&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();persist()}});window.addEventListener('blur',()=>{cancelDrag();if(tip)tip.hidden=true});root.addEventListener('scroll',()=>{if(!drag&&tip)tip.hidden=true},true);
 return {openDate:changeDay,getView(){return {date:day,fullDay,visibleHours,showSuggestions,showNoteChanges,defaultProject,...(windowsClients?.getView()||{}),scrollMinute:Math.min(1440,viewMinute)}},cancelSelection(){if(!active)return;hideEvidence();if(activityRange.cancelSelection())return;if(drag){cancelDrag();return}selectedID='';paintBlocks();renderList();document.activeElement?.blur()},setRules(c){contextLimits={minutes:c.contextMinutes,bridge:c.contextBridge};displayGap=c.displayGapMinutes??10;fileGap=c.fileGapMinutes||15;suggestionRules=c.suggestionRules||{}},refresh,render,flush,async setActive(value){active=value;if(!active){document.querySelector('dialog.qr[open]')?.close();clearTimeout(nowTimer);hideEvidence();if(tip)tip.hidden=true;activityRange.hide();cancelDrag();return flush()}const selectedDate=getSelectedDate?.();if(selectedDate&&selectedDate!==day){day=selectedDate;selectedID='';scrollTop=null}if(!dirty&&!saving)adopt();render();return true},async stateChanged(){if(dirty||saving||drag||activityRange.isDragging())return;adopt();if(active){await refresh();render()}},isBusy:()=>!!drag||!!framePopup||!!document.querySelector('dialog.qr[open]')||activityRange.isDragging()||dirty||!!saving};
}
