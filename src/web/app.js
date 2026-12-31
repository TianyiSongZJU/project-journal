import {setupVision} from './vision-settings.js';
import {setupNoteVersions} from './note-versions.js';
import "./refined-motion.js";
import {setupQuickFind,locateNote} from './quick-find.js';
import {setupSlash} from './slash.js';
import {setupComfort} from './comfort.js';
import {setupMcpSettings} from './mcp-settings.js';
let mcpSettings;
import {setupScrollbars} from './scrollbars.js';
import {createNavigation} from './navigation.js';
import {setupOutlineIndex} from './outline-index.js';
import {setupNoteImageViewer} from './note-image-viewer.js';
import {setupCloud} from './cloud.js';
import {setupEffortLegend} from './effort-legend.js';
import {setupBoundedMenus} from './bounded-menus.js';
import {toolbarIcon,setupToolbarActions} from './toolbar-icons.js';
import {setupNativeHeaderRegions} from './native-header.js';
import {updateAllocations} from './review-motion.js';
import {rangeDistribution} from './range-distribution.js';
import {setChecklistAvailability,setChecklistToggle,mountChecklistMenu} from './checklist-controls.js';
import {setupTaskMenu,closeTaskMenu} from './task-context-menu.js';
import {deadlineClosed,deadlineStatus,setDeadlineStatus,deadlineResultText,deadlineResultDetail,completionsOnDate} from './task-status.js';
import {setupDatePickers,cancelDatePicker} from './date-picker.js';
import {setupSyncMerge} from './sync-merge.js';
import {watchLocalDay} from './day-rollover.js';
import {isCalendarDeadline,priorityMatches,dayTasks} from './deadline-priority.js';
import {setupYearWeekRange} from './year-week-range.js';
import {setupYearWeekHover} from './year-week-hover.js';
import {finishWindowsLaunch,notifyWindowsLaunchPainted} from './windows-launch.js';
import {createWeekly,weekStart} from './weekly.js';
import {createTimeReview} from './time-review.js';
import {defaultTimeReview,sanitizeTimeReview} from './time-review-model.js';

import {uiPreferences,bindPreferencePanel} from './ui-preferences.js';
import {setupAppearance} from './appearance.js';
import {createViewMemory,sanitizeViewState} from './view-state.js';
import {setupAppAliasSettings} from './app-aliases.js';
import {renderDesktopSaveStatus} from './desktop-icons.js';
import {isDesktopHost} from './desktop-host.js';
import {refineDesktopProject,refineDesktopNodes,refineDesktopInspector,refineDesktopTime,refineDesktopRecord} from './desktop-editor.js';
import {PROJECT_PALETTE,migrateProjectColors} from './palette.js';
import {renderMarkdown,setupMarkdownEditors,refreshMarkdownEditors} from './markdown.js';
import {cancelNoteTable} from './note-table.js';
import {cancelNotePaste} from './note-paste.js';
import {projectGroup,projectLabel,groupBadge,projectGroups,projectOptionHTML,mountProjectList,mountProjectSelect,mountGroupInput} from './projects.js';
import {setupAutomation} from './auto.js';
import {appliedHours,otherEntry,writeOtherEntry,refreshTimeTotals,KINDS,dateKey,parseDate,addDays,relativeDateLabel,monthKey,fmt,entryHours,summarize,level,yearDays,timelineDays,dateRange,applyBatch,monthWeeks,reorderProjects,sortProjects} from './model.js';
setupNativeHeaderRegions();
setupNoteImageViewer();
setupScrollbars();
setupToolbarActions();setupBoundedMenus();
document.querySelector('.inspector-deadline-flag').innerHTML=toolbarIcon('flag');
document.querySelector('.daily-tasks-heading .checklist-symbol').innerHTML=toolbarIcon('checklist');
document.querySelector('#inspector-project-ddl-panel .checklist-symbol').innerHTML=toolbarIcon('milestone');
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let now=new Date(),today=dateKey(now);let state=null,revision='',dataPath='',saving=false,conflict=false,page='review',mode='year',viewYear=now.getFullYear(),viewMonth=monthKey(now),filterIds=new Set(),selected=new Set(),anchor=null,batch=false,currentProject=null,deadlineProject=null,monthOffsets=[-6,6],scrollTimer=null,noteDirty=false,recordDirty=false,toastTimer=null;
import {refreshMentions} from './work-mentions.js';
import {setupWorkLinks,workTrigger} from './work-links.js';
let automationUI=null;
const workMemory={recent:false,opened:{}};
let timeReviewOptions=defaultTimeReview(today);
let timeReview=null;
let selectedWeek=null,yearWeekHover=null,selectedYearRange=null,yearRangePanels=false;
const weeklyUI=createWeekly($('#weekly-workspace'),{getState:()=>state,commit:next=>commit(next),flush:()=>flushDrafts(),schedule:()=>scheduleAutoSave(),onViewChange:()=>rememberView(),onSelect:date=>openWeek(date,true),confirmClear:()=>confirmAction('清除本周手记','只清除这一周的手记，标题和目标会保留。'),esc,today});
let calendarEntriesMap=new Map(),calendarDeadlinesMap=new Map(),dayDialogDate=null,syncCopies=[];
const SORT_NAMES={manual:'自定义',deadline:'DDL',created:'创建时间',updated:'最近记录'};
const orderedProjects=()=>sortProjects(state.projects,state.settings.projectSort||'manual',state.entries);
let calendarGesture=null,gestureFrame=null,suppressCalendarClickUntil=0;
let reviewLayoutMode=null,inspectedExplicit=false,reviewDeselected=false,totalUnit='hours';
let autoSaveTimer=null,flushPromise=null,inspectorEditVersion=0,recordEditVersion=0,noteEditVersion=0;
let projectDeadlineShowDone=false,inspectorDeadlineShowDone=false;
let inspectorDate=today,inspectorProject=null,inspectorTab='daily',inspectorDirty=false,sortMode=false;
const clone=s=>structuredClone(s),uid=()=>crypto.randomUUID(),project=id=>state.projects.find(p=>p.id===id),estimates=()=>state.settings.estimates;
// Only undo this exact deletion. Never roll a newer edit back with it.
function deletionToast(message){
 const saved=revision,cursor=state.history?.cursor;
 toast(message);
 if(!cursor)return;
 const undo=document.createElement('button');
 undo.type='button';undo.textContent='撤销';
 undo.onclick=async()=>{
  undo.disabled=true;
  if(!await flushDrafts()||(automationUI&&!await automationUI.flush()))return;
  if(saved!==revision||state.history?.cursor!==cursor||saving||conflict){
   toast('之后已有新的修改，请在操作历史中查看');return;
  }
  await restoreVersion(cursor-1);
 };
 $('#toast').append(undo);
}
function toast(message,error=false){$('#toast').textContent=message;$('#toast').classList.toggle('error',error);$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,error?12000:3500)}
async function confirmAction(title,message,html=null){const d=$('#confirm-dialog');$('#confirm-title').textContent=title;$('#confirm-message').textContent=message;if(html)$('#confirm-message').innerHTML=html;d.returnValue='cancel';d.showModal();return new Promise(resolve=>d.addEventListener('close',()=>resolve(d.returnValue==='ok'),{once:true}))}
function download(data,name){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
function exportData(){const snapshot=clone(state);if(inspectorDirty)writeInspector(snapshot);if(noteDirty&&$('#project-note')){const p=snapshot.projects.find(p=>p.id===currentProject);if(p)p.note=$('#project-note').value}weeklyUI.writeDraft(snapshot);if(recordDirty&&$('#record-dialog').open){const projectId=$('#record-project').value,date=$('#record-date').value,kind=$('#record-kind').value,hours=kind==='hours'?Number($('#record-hours').value):0;if(date&&Number.isFinite(hours)&&hours>=0&&hours<=24){writeDaily(snapshot,projectId,date,kind,hours,$('#record-note').value)}}download(snapshot,`项目手记-${today}.json`)}
async function load(){const res=await fetch('/api/state');if(!res.ok)throw Error((await res.json()).error||'读取失败');const data=await res.json();state=data.state;inspectorDirty=false;state.projects??=[];state.projects.forEach(p=>p.deadlines??=[]);state.entries??=[];state.settings.estimates??={};revision=data.revision;dataPath=data.dataPath;syncCopies=data.syncCopies||[];conflict=false;renderSyncCopies();$('#save-status').textContent='已保存到本地';$('#save-status').classList.remove('error');if(migrateProjectColors(state)){$('#save-status').textContent='正在更新主题色…';const migration=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,state:{...state,history:undefined}})}),updated=await migration.json();if(!migration.ok)throw Error(updated.error||'主题色更新失败，请重新载入');revision=updated.revision;state.history=updated.history;$('#save-status').textContent='已保存到本地'}if(!currentProject||!project(currentProject))currentProject=state.projects.find(p=>!p.completed)?.id||state.projects[0]?.id||null;filterIds=new Set([...filterIds].filter(id=>project(id)));renderAll()}
async function commit(next,noteEdit){try{refreshTimeTotals(next)}catch(e){toast(e.message,true);return false}const stamp=new Date().toISOString();for(const p of next.projects){const old=state.projects.find(x=>x.id===p.id);if(!old){p.createdAt||=stamp;p.updatedAt||=stamp}else if(JSON.stringify({...p,updatedAt:undefined,completed:undefined})!==JSON.stringify({...old,updatedAt:undefined,completed:undefined})||JSON.stringify(next.entries.filter(e=>e.projectId===p.id))!==JSON.stringify(state.entries.filter(e=>e.projectId===p.id)))p.updatedAt=stamp;}if(saving){toast('正在保存，请稍候再操作。',true);return false}if(conflict){toast('数据已更新，请先导出未保存内容，再重新载入。',true);return false}saving=true;$('#save-status').textContent='正在保存…';try{const res=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,state:{...next,history:undefined},noteEdit})});const data=await res.json();if(!res.ok){if(res.status===409){conflict=true;state=next;$('#save-status').classList.add('error');showConflict()}throw Error(data.error||'保存失败')}state=next;state.history=data.history;revision=data.revision;$('#save-status').textContent='已保存到本地';$('#save-status').classList.remove('error');renderAll();window.webkit?.messageHandlers?.journalNative?.postMessage({action:'refreshDaySummary'});return true}catch(e){$('#save-status').textContent=conflict?'同步数据有更新':'保存失败，请重试';$('#save-status').classList.add('error');toast(e.message,true);return false}finally{saving=false;renderHistory()}}
function showConflict(){let banner=$('#conflict-banner');if(banner)return;banner=document.createElement('div');banner.id='conflict-banner';banner.className='error-banner';banner.textContent='磁盘数据已由其他页面或同步软件更新。当前修改尚未保存，请先导出，再重新载入核对。';const ex=document.createElement('button');ex.textContent='导出当前编辑内容';ex.onclick=exportData;const reload=document.createElement('button');reload.textContent='重新载入';reload.onclick=async()=>{if(await confirmAction('重新载入','请先导出当前编辑内容。重新载入将放弃未保存的修改。')){try{await load();banner.remove()}catch(e){toast(e.message,true)}}};banner.append(document.createElement('br'),ex,reload);$('main').prepend(banner)}
import {countsGroup,excludedProjects,reviewIncludes} from './investment.js';
function reviewEntries(){
 const include=reviewIncludes(state,filterIds);
 return state.entries.filter(e=>include(e.projectId));
}
function scopeEntries(){const start=mode==='year'?`${viewYear}-01-01`:`${viewMonth}-01`,end=mode==='year'?`${viewYear}-12-31`:dateKey(new Date(Number(viewMonth.slice(0,4)),Number(viewMonth.slice(5)),0));return reviewEntries().filter(e=>e.date>=start&&e.date<=end&&inCustomRange(e.date))}
function inCustomRange(date){return(!$('#range-start').value||date>=$('#range-start').value)&&(!$('#range-end').value||date<=$('#range-end').value)}
function filteredEntries(){return reviewEntries().filter(e=>inCustomRange(e.date))}
function entryLabel(e){return e.kind==='none'?'仅备注':e.kind==='hours'?`${fmt(e.hours)} 小时`:e.kind}
function renderReviewBreakdown(m){$('#review-stats-breakdown').innerHTML=`<div><span>精确记录</span><strong>${fmt(m.exact)} 小时</strong></div><div><span>概括记录</span><strong>${KINDS.filter(k=>m.rough[k]).map(k=>k+' '+m.rough[k]).join(' · ')||'—'}</strong></div><div><span>已配置估算</span><strong>${fmt(m.estimated)} 小时</strong></div>${m.missing?`<p>${m.missing} 条概括记录尚未设置对应小时。</p>`:''}`}
function renderStats(){
 const list=scopeEntries(),m=summarize(list,estimates()),hasRough=Object.values(m.rough).some(Boolean),monthControls=$('#month-display-controls'),filterTools=$('#review-filters');
 monthControls.remove();filterTools.remove();
 const totalFigure=()=>`<strong>${fmt(totalUnit==='days'?m.total/24:m.total)}<small>${totalUnit==='days'?'天':'小时'}</small></strong>`;
 $('#stats').innerHTML=`<div class="primary-stat"><span class="stat-label">总投入</span><button type="button" id="total-unit-toggle" class="total-unit-toggle" aria-label="总投入，点击切换小时或天" title="点击切换小时／天；1 天 = 24 小时">${totalFigure()}</button>${hasRough?'<span class="estimate-tag">含估算</span>':''}${m.missing?`<span class="estimate-tag pending">${m.missing} 条待配置</span>`:''}</div><div class="secondary-stat"><span>记录</span><strong>${m.days}</strong><span>天</span></div><div class="review-context-tools"><button id="batch-toggle" class="quiet multi-select-toggle" aria-pressed="${batch}">${batch?'退出多选':'多选'}</button></div>`;
 $('#stats .review-context-tools').prepend(filterTools);renderReviewBreakdown(m);
 const totalToggle=$('#total-unit-toggle');
 totalToggle.onclick=()=>{
  totalUnit=totalUnit==='hours'?'days':'hours';
  totalToggle.innerHTML=totalFigure();
  totalToggle.setAttribute('aria-label','总投入 '+fmt(totalUnit==='days'?m.total/24:m.total)+(totalUnit==='days'?' 天':' 小时')+'，点击切换为'+(totalUnit==='days'?'小时':'天'));if(mode==='year'){if(groupTip)groupTip.hidden=true;renderScopedDistribution()}};
 $('#batch-toggle').before(monthControls);
 renderScopedDistribution();renderUpcoming();
}
function distributionRange(){
 if(batch)return null;
 if(mode==='year')return selectedYearRange;
 if(mode==='month'&&selectedWeek)return {start:selectedWeek,end:addDays(selectedWeek,6)};
 return null;
}
function renderScopedDistribution(){
 const range=distributionRange(),list=range?filteredEntries().filter(e=>e.date>=range.start&&e.date<=range.end):scopeEntries();
 const summary=summarize(list,estimates()),panel=$('#distribution-panel'),period=$('#distribution-period');
 panel.dataset.week=mode==='month'&&range?range.start:'';
 panel.dataset.range=range?range.start+'/'+range.end:'';
 panel.querySelector('summary>span').textContent=range?'所选周分布':'项目时间分布';
 $('#distribution-scope').textContent=range?range.start+' — '+range.end:mode==='year'?`${viewYear} 年`:viewMonth;
 $('#distribution-count').textContent=`${new Set(list.map(e=>e.projectId)).size} 个项目`;
 period.hidden=!range;
 if(range){
  period.innerHTML=`<span>统计范围</span><time datetime="${range.start}">${range.start.replaceAll('-','.')}</time><span>—</span><time datetime="${range.end}">${range.end.replaceAll('-','.')}</time>${$('#range-start').value||$('#range-end').value?'<small>已应用日期筛选</small>':''}${mode==='year'?'<button type="button" class="quiet" id="clear-week-range">取消周选择</button>':''}`;
  const clear=$('#clear-week-range');
  if(clear)clear.onclick=()=>setYearRange(null);
 }
 renderDistribution(list,summary);
 if(mode==='year'&&range)renderYearRangeSummary(list,summary,range);
}
function renderYearRangeSummary(list,summary,range){
 const grouped=uiPreferences.flag('rangeGrouped'),groupColors=Object.fromEntries(projectGroups(state.projects,state.settings.projectGroups||[]).map((name,i)=>[name,PROJECT_PALETTE[i*13%PROJECT_PALETTE.length]]));
 const {rows,weeks}=rangeDistribution(list,state.projects,estimates(),range,{grouped,groupColors}),panel=$('#year-range-summary');
 panel.classList.remove('range-chart-active');
 const average=weeks.length?summary.total/weeks.length:0,unit=totalUnit==='days'?'天':'小时',divisor=totalUnit==='days'?24:1;
 const circumference=2*Math.PI*48,max=Math.max(...weeks.map(w=>w.total),1);
 let offset=0;
 const slices=rows.map(({p,total},i)=>{const length=total/summary.total*circumference,start=offset;offset+=length;return `<circle class="range-slice" data-range-item="${i}" tabindex="0" role="img" aria-label="${esc(p.name)} · ${distributionTime(total,true)} · ${fmt(total/summary.total*100)}%" cx="70" cy="70" r="48" fill="none" stroke="${esc(p.color)}" stroke-width="25" stroke-dasharray="${Math.max(length*.7,length-1)} ${circumference-Math.max(length*.7,length-1)}" stroke-dashoffset="${-start}" transform="rotate(-90 70 70)"/>`}).join('');
 const legend=rows.map(({p,total},i)=>`<button type="button" data-range-item="${i}" style="--project-color:${esc(p.color)}" aria-label="${esc(projectLabel(p))} · ${distributionTime(total,true)} · ${fmt(total/summary.total*100)}%"><i></i><span>${esc(projectLabel(p))}</span><small>${fmt(total/summary.total*100)}%</small><strong>${distributionTime(total)}</strong></button>`).join('');
 const bars=weeks.map((w,wi)=>`<div class="year-range-bar"><time>${w.start.slice(5).replace('-','.')}–${w.end.slice(5).replace('-','.')}</time><span aria-label="${w.start} 至 ${w.end}，${distributionTime(w.total,true)}">${w.segments.map((x,i)=>x.total>0?`<button type="button" data-range-item="${i}" data-range-week="${wi}" style="width:${x.total/max*100}%;--project-color:${esc(x.color)}" aria-label="${esc(rows[i].p.name)} · ${distributionTime(x.total,true)}"></button>`:'').join('')}</span><strong>${distributionTime(w.total)}</strong></div>`).join('');
 panel.innerHTML=`<div class="year-range-heading"><div class="year-range-selection"><h2 aria-label="所选 ${weeks.length} 周" title="${weeks.length} 周">${weeks.length}<small>周</small></h2><p class="year-range-period"><span>${range.start.replaceAll('-','.')}</span><span class="range-date-dash" aria-hidden="true">—</span><span>${range.end.replaceAll('-','.')}</span></p></div><button type="button" class="range-total-unit" title="切换小时／天；1天 = 24小时" aria-label="总投入和周均，点击切换小时或天"><strong>${fmt(summary.total/divisor)}<small>${unit}</small></strong><span class="range-week-average"><span>周均</span><strong>${fmt(average/divisor)}</strong><small>${unit}</small></span></button></div><div class="year-range-toolbar"><div class="year-range-share-title"><h3>${grouped?'分组':'项目'}占比</h3>${summary.estimated||summary.missing?`<p class="year-range-qualifier">${[summary.estimated?'含估算':'',summary.missing?summary.missing+' 条待配置':''].filter(Boolean).join(' · ')}</p>`:''}</div><div class="segmented range-granularity" role="group" aria-label="统计粒度"><button type="button" data-range-grouped="false" aria-pressed="${!grouped}" class="${grouped?'':'active'}">项目</button><button type="button" data-range-grouped="true" aria-pressed="${grouped}" class="${grouped?'active':''}">分组</button></div></div>${rows.length?`<section class="year-range-section"><div class="year-range-pie-layout"><div class="year-range-ring"><svg viewBox="0 0 140 140" aria-label="${grouped?'分组':'项目'}投入占比">${slices}</svg><div class="range-ring-center"><strong>${rows.length}</strong></div><div class="range-ring-label">${grouped?'个分组':'个项目'}</div></div><div class="year-range-legend">${legend}</div></div></section>`:'<p class="empty">所选范围暂无可统计的投入。</p>'}<section class="year-range-section"><h3>逐周投入</h3><div class="year-range-bars">${bars}</div></section><div class="range-chart-tip" role="status" hidden></div>`;
 panel.querySelectorAll('[data-range-grouped]').forEach(button=>button.onclick=()=>{uiPreferences.setFlag('rangeGrouped',button.dataset.rangeGrouped==='true');renderScopedDistribution()});
 panel.querySelector('.range-total-unit').onclick=()=>{totalUnit=totalUnit==='days'?'hours':'days';renderStats();rememberView()};
 const tip=panel.querySelector('.range-chart-tip'),center=panel.querySelector('.range-ring-center'),ringLabel=panel.querySelector('.range-ring-label');
 function highlight(target){
  const index=Number(target.dataset.rangeItem),row=rows[index];if(!row)return;
  panel.classList.add('range-chart-active');
  panel.querySelectorAll('[data-range-item]').forEach(el=>el.classList.toggle('range-chart-match',Number(el.dataset.rangeItem)===index));
  const week=target.hasAttribute('data-range-week')?weeks[Number(target.dataset.rangeWeek)]:null,total=week?week.segments[index].total:row.total,percent=total/(week?week.total:summary.total)*100;
  center.innerHTML=`<strong>${fmt(percent)}%</strong>`;ringLabel.textContent=row.p.name;
  tip.innerHTML=`<strong>${esc(projectLabel(row.p))}</strong><span>${distributionTime(total,true)} · ${fmt(percent)}%${week?' · '+week.start.slice(5)+'–'+week.end.slice(5):''}</span>`;
  tip.hidden=false;const rect=target.getBoundingClientRect();tip.style.left=Math.max(8,Math.min(innerWidth-tip.offsetWidth-8,rect.left+rect.width/2-tip.offsetWidth/2))+'px';tip.style.top=Math.max(8,rect.top-tip.offsetHeight-9)+'px';
 }
 function clear(){panel.classList.remove('range-chart-active');tip.hidden=true;if(center)center.innerHTML=`<strong>${rows.length}</strong>`;if(ringLabel)ringLabel.textContent=grouped?'个分组':'个项目'}
 const item=target=>target?.closest?.('[data-range-item]');
 let focused=null,pointer=null;
 // Scrolling a newly focused bar under a stationary pointer must not replace its detail.
 panel.onpointerover=e=>{pointer??={x:e.clientX,y:e.clientY};const target=item(e.target);if(target)highlight(focused||target)};
 panel.onpointermove=e=>{if(pointer&&(Math.abs(e.clientX-pointer.x)>1||Math.abs(e.clientY-pointer.y)>1))focused=null;pointer={x:e.clientX,y:e.clientY};const target=item(e.target);if(target)highlight(focused||target)};
 panel.onpointerout=e=>{const next=item(e.relatedTarget);if(focused)highlight(focused);else if(next&&panel.contains(next))highlight(next);else if(e.target.closest?.('.year-range-legend')?.contains(e.relatedTarget))return;else clear()};
 panel._rangeFocus?.abort();const focusEvents=new AbortController();panel._rangeFocus=focusEvents;
 panel.addEventListener('focusin',e=>{focused=item(e.target);if(focused)highlight(focused)},{signal:focusEvents.signal});
 panel.addEventListener('focusout',e=>{const next=item(e.relatedTarget);focused=next&&panel.contains(next)?next:null;if(focused)highlight(focused);else clear()},{signal:focusEvents.signal});

}
function setYearRange(range){
 selectedYearRange=range;
 if(range&&batch){batch=false;selected.clear();anchor=null;renderBatch()}
 hideTooltip();yearWeekHover?.hide();
 paintYearWeek();renderScopedDistribution();syncWeekPanel();renderUpcoming();renderWeeklyOverview();if(!range)renderInspector();
}

function dayInfo(date){const entries=calendarEntriesMap.get(date)||[],m=summarize(entries,estimates());return{entries,m,caption:[m.exact?fmt(m.exact)+'h':'',...KINDS.filter(k=>m.rough[k]).map(k=>k+(m.rough[k]>1?'×'+m.rough[k]:''))].filter(Boolean).join(' · ')}}
function dayDeadlines(date){return calendarDeadlinesMap.get(date)||[]}
function dayButton(date,small=false,display=null,limits=null){
 const {entries,m,caption}=dayInfo(date),ddls=dayDeadlines(date),pending=ddls.filter(x=>!deadlineClosed(x.d));
 const classes=[small?'heat-day':'month-day',selected.has(date)?'selected':'',m.missing&&m.total===0?'unconfigured':'',!inCustomRange(date)?'outside-range':'',date===today?'today-mark':'',ddls.some(x=>!x.d.cancelled)?'has-ddl':'',ddls.length&&!pending.length?'ddl-complete':''].filter(Boolean).join(' ');
 const weekday=['周日','周一','周二','周三','周四','周五','周六'][parseDate(date).getDay()];
 const label=`${date} ${weekday} ${caption||'暂无记录'}${ddls.length?'，'+ddls.length+' 个截止节点':''}${m.missing?'，包含待配置的概括记录':''}`;
 const markerDeadlines=ddls.filter(({d})=>isCalendarDeadline(d)&&!d.cancelled);
 const bars=markerDeadlines.map(({p,d})=>`<i style="--ddl-project-color:${esc(p.color)}" class="ddl-pin ${d.done?'done':'priority-'+({'高':'high','中':'medium','低':'low'}[d.priority])}" aria-hidden="true"></i>`).join('');
 const marker=markerDeadlines.length?`<button type="button" class="day-ddl-button" data-open-day-ddl="${date}" aria-label="查看 ${date} 的 ${markerDeadlines.length} 个截止节点">${bars}</button>`:'';
 const pin=ddls.some(x=>!x.d.cancelled)?'<span class="year-ddl-corner" aria-hidden="true"></span>':'';
 const content=small?pin:`<span class="day-top"><b><span class=day-number>${Number(date.slice(-2))}</span>${date===today?'<small class="today-tag">今天</small>':''}</b><em>${esc(display?.projects&&!display.deadlines?(m.total?fmt(m.total)+'h':''):caption)}</em></span>`;
 const button=`<button type="button" class="${classes}" data-date="${date}" data-year="${date.slice(0,4)}" data-level="${level(m.total,estimates())}" aria-label="${esc(label)}" aria-pressed="${selected.has(date)}">${content}</button>`;
 if(small)return button;
 if(display?.projects&&!display.deadlines){
  const rows=entries.map(e=>`<button type="button" data-project-date="${date}" data-day-project="${esc(e.projectId)}" style="--project-color:${esc(project(e.projectId)?.color||'var(--muted)')}"><span>${esc(project(e.projectId)?.name||'项目')}</span><small>${esc(monthEntryTime(e))}</small></button>`).join('');
  return `<div class="month-day-wrap split-day${rows?'':' empty-day'}">${button}${rows?`<div class="month-project-rows">${rows}</div>`:''}${marker}</div>`;
 }
 if(display){
  return `<div class="month-day-wrap month-detail-day" style="--day-heat:var(--l${level(m.total,estimates())})">${button}${monthDayDetails(date,display.deadlines?[...ddls,...completionsOnDate(state.projects.filter(p=>!filterIds.size||filterIds.has(p.id)),date).map(row=>({...row,completion:true}))]:[],display.projects?entries:[],limits)}${marker}</div>`;
 }
 return `<div class="month-day-wrap ${markerDeadlines.length?'with-ddl':''}" style="--ddl-count:${markerDeadlines.length}">${button}${marker}</div>`;
}

const expandedMonthGroups=new Set();
function monthDisplay(){
 const legacy=uiPreferences.flag('monthDetails');
 return {
  deadlines:uiPreferences.flag('monthDeadlines',legacy),
  projects:uiPreferences.flag('monthProjects',legacy||!!state.settings.showMonthProjects)
 };
}
function monthEntryTime(entry){
 return entry.kind==='hours'?fmt(entry.hours)+'h':entry.kind==='none'?'备注':entry.kind;
}
function monthDayDetails(date,deadlines,entries,limits){
 if(!deadlines.length&&!entries.length)return '';
 const rows=deadlines.map(({p,d,completion})=>`<button type="button" class="month-detail-row month-detail-ddl ${d.cancelled?'is-cancelled':d.done?'is-done':''}" data-open-day-ddl="${date}" data-month-deadline="${esc(d.id)}" data-task-completion="${completion?'true':'false'}" data-deadline-project="${esc(p.id)}"><i aria-hidden="true">${d.cancelled?'−':d.done?'✓':''}</i><span>${esc(completion?'完成 · '+d.name:d.name)}</span></button>`);
 const work=entries.map(e=>{
  const p=project(e.projectId),name=p?.name||'项目';
  const note=monthNoteExcerpt(e.note);
  return `<button type="button" class="month-detail-row month-detail-work" data-project-date="${date}" data-day-project="${esc(e.projectId)}" style="--project-color:${esc(p?.color||'var(--muted)')}"><i aria-hidden="true"></i><span>${esc(note||name)}</span><small>${esc(monthEntryTime(e))}</small></button>`;
 });
 const showHeadings=rows.length>0&&work.length>0;
 return `<div class="month-detail-list">${monthDetailGroup(date,'deadlines','截止节点',rows,limits?.deadlines??rows.length,showHeadings)}${monthDetailGroup(date,'projects','当日投入',work,limits?.projects??work.length,showHeadings)}</div>`;
}

function monthDetailGroup(date,type,label,rows,limit,showHeading){
 if(!rows.length)return '';
 const id=`month-detail-${type}-${date}`, extra=rows.length-limit;
 const expanded=extra>0&&expandedMonthGroups.has(id);
 return `<div class="month-detail-group month-detail-${type}" aria-label="${label}">${showHeading||extra>0?`<div class="month-detail-heading${showHeading?'':' inline-only'}">${label}</div>`:''}${rows.slice(0,limit).join('')}${extra>0?`<div class="month-detail-extra" id="${id}" ${expanded?'':'hidden'}>${rows.slice(limit).join('')}</div><button type="button" class="month-detail-more" aria-expanded="${expanded}" aria-controls="${id}" aria-label="${date} ${label}，${expanded?'收起':'展开'} ${extra} 项额外详情"><span class="month-detail-count">+${extra}</span></button>`:''}</div>`;
}

function monthNoteExcerpt(note=''){
 return note.replace(/^```[^\n]*\n[\s\S]*?^```[^\n]*/gm,'')
  .split('\n').map(line=>line.replace(/!\[[^\]]*\]\([^)]*\)/g,'')
   .replace(/\[([^\]]+)\]\([^)]*\)/g,'$1')
   .replace(/^\s*(?:(?:#{1,6}|>|[-+*]|\d+\.)\s+)+/,'').replace(/^\[[ xX]\]\s+/,'')
   .replace(/[*_`~]/g,'').trim()).find(line=>line&&!/^[-=| ]+$/.test(line))?.slice(0,100)||'';
}

function renderDayDialog(){
 if(!dayDialogDate)return;
 $('#day-dialog-title').textContent=`${dayDialogDate.slice(5).replace('-','月')}日`;
 const ddls=dayDeadlines(dayDialogDate);
 $('#day-dialog-meta').textContent=`${dayDialogDate.slice(0,4)} 年 · ${ddls.length} 个截止节点`;
 $('#day-dialog-deadlines').innerHTML=ddls.map(deadlineHTML).join('')||'<p class="empty">当天没有截止节点。</p>';
}
function openDayDialog(date){dayDialogDate=date;renderDayDialog();hideTooltip();$('#day-dialog').showModal()}
let yearBounds=[Math.max(1900,viewYear-1),Math.min(2200,viewYear+1)],yearCells=[],yearRebuilding=false,yearScrollTimer=null;
const HEAT_PITCH=18;
function renderYear(jump=true){
 const scroller=$('#year-calendar'),oldLeft=scroller.scrollLeft;
 yearRebuilding=true;
 if(jump)yearBounds=[Math.max(1900,viewYear-1),Math.min(2200,viewYear+1)];
 const cells=timelineDays(...yearBounds),weeks=cells.length/7;
 yearCells=cells;
 const months=Array(weeks).fill(''),years=Array(weeks).fill('');
 for(let i=0;i<cells.length;i++){
  const c=cells[i];if(!c.inRange||c.date.slice(-2)!=='01')continue;
  const column=Math.floor(i/7),month=Number(c.date.slice(5,7));
  months[column]=`${month} 月`;
  if(month===1)years[column]=String(c.year);
 }
 const columns=`grid-template-columns:repeat(${weeks},14px)`;
 scroller.innerHTML=`<div class="year-map"><div class="year-week-range" role="group" tabindex="0" aria-label="拖选连续几周查看时间分布，方向键移动，Shift 加方向键扩展，Escape 取消" title="按住拖选几周，查看时间分布"></div><div class="timeline-years" style="${columns}">${years.map(y=>`<span>${y}</span>`).join('')}</div><div class="year-months" style="${columns}">${months.map(m=>`<span>${m}</span>`).join('')}</div><div class="heat-layout"><div class="heat-labels" aria-hidden="true"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div><div class="heat-grid" style="${columns}">${cells.map(c=>c.inRange?dayButton(c.date,true):'<span class="heat-empty"></span>').join('')}</div></div></div>`;
 if(jump){const i=cells.findIndex(c=>c.date===`${viewYear}-01-01`);scroller.scrollLeft=Math.max(0,Math.floor(i/7)*HEAT_PITCH-3)}else scroller.scrollLeft=oldLeft;
 $('#calendar-title').textContent=`${viewYear} 年投入`;
 $('#calendar-help').textContent='上方拖选周 · 日期点击补记';
 paintYearWeek();
 yearRebuilding=false;
}
function rebuildDayIndex(){const includeLow=mode==='month'&&monthDisplay().deadlines;calendarEntriesMap=new Map();calendarDeadlinesMap=new Map();for(const e of filteredEntries()){if(!calendarEntriesMap.has(e.date))calendarEntriesMap.set(e.date,[]);calendarEntriesMap.get(e.date).push(e)}for(const item of deadlineRows(state.projects.filter(p=>!filterIds.size||filterIds.has(p.id)),true)){if((!includeLow&&!isCalendarDeadline(item.d))||!inCustomRange(item.d.date))continue;if(!calendarDeadlinesMap.has(item.d.date))calendarDeadlinesMap.set(item.d.date,[]);calendarDeadlinesMap.get(item.d.date).push(item)}}
// Match the fixed line heights and gaps used by the calendar detail groups.
function monthDetailHeight(totals,visible,inline){
 const both=totals.deadlines>0&&totals.projects>0;
 let height=35+(both?9:0);
 for(const field of ['deadlines','projects']){
  const count=visible[field], more=count<totals[field];
  if(!count)continue;
  height+=19*count-2;
  if(both||more&&inline)height+=16;
  if(more&&!inline)height+=14;
 }
 return height;
}
function monthWeekLimits(days,display,width){
 if(!display?.deadlines||!display.projects)return [];
 const inline=width-8>=68;
 const totals=days.map(date=>({deadlines:dayDeadlines(date).length+completionsOnDate(state.projects.filter(p=>!filterIds.size||filterIds.has(p.id)),date).length,projects:calendarEntriesMap.get(date)?.length||0}));
 const limits=totals.map(({deadlines,projects})=>({deadlines:Math.min(deadlines,3),projects:Math.min(projects,2)}));
 const budget=Math.max(width,...totals.map((counts,index)=>monthDetailHeight(counts,limits[index],inline)));
 return limits.map((visible,index)=>{
  const counts=totals[index];
  for(const field of ['deadlines','projects']){
   if(visible[field]===counts[field])continue;
   const full={...visible,[field]:counts[field]};
   if(monthDetailHeight(counts,full,inline)<=budget)visible[field]=counts[field];
   else visible[field]=Math.min(counts[field]-1,visible[field]+Math.floor((budget-monthDetailHeight(counts,visible,inline))/19));
  }
  return visible;
 });
}
function monthHTML(days,display,width){const limits=monthWeekLimits(days,display,width);const first=days.find(d=>d.endsWith('-01')),key=(first||days[3]).slice(0,7),week=days[0],journal=state.weekly?.[week],has=!!(journal?.title?.trim()||journal?.note?.trim()||journal?.goals?.length),active=selectedWeek===week;return `<div class="month-week ${active?'week-inspected':''}" data-week-start="${week}" data-month="${key}"><div class="month-rail">${first?`<strong>${Number(first.slice(5,7))}月</strong><small>${first.slice(0,4)}</small>`:''}<button type="button" class="week-journal-trigger ${has?'has-content':''}" data-open-week="${week}" aria-label="${esc(journal?.title?.trim()||'写周记')}" aria-pressed="${active}" title="${esc(journal?.title?.trim()||'写周记')}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3.5h8l2 2V16.5H5zM8 8h4M8 11h4M8 14h2"/></svg></button></div>${days.map((d,index)=>dayButton(d,false,display,limits[index])).join('')}</div>`}
function syncWeekPanel(){const week=mode==='month'&&selectedWeek&&!batch?selectedWeek:'';if(state&&($('#distribution-panel').dataset.week||'')!==week)renderScopedDistribution();const rangeActive=mode==='year'&&!!selectedYearRange&&!batch;if(rangeActive!==yearRangePanels){yearRangePanels=rangeActive;bindPreferencePanel($('#deadline-panel'),rangeActive?'year.rangeDeadlines':'year.deadlines',rangeActive);bindPreferencePanel($('#weekly-overview'),rangeActive?'year.rangeWeekly':'year.weekly',true)}const active=(mode==='month'||mode==='year')&&!!selectedWeek&&!batch&&!rangeActive;$('#year-range-summary').hidden=!rangeActive;$('#page-review').classList.toggle('year-range-selected',rangeActive);$('#distribution-panel').hidden=rangeActive;$('#weekly-workspace').hidden=!active;$('#month-inspector').hidden=active||rangeActive||(mode==='year'&&(!inspectedExplicit||reviewDeselected)&&!batch);$('#page-review').classList.toggle('week-selected',active);$$('[data-week-start]').forEach(row=>{const chosen=active&&row.dataset.weekStart===selectedWeek;row.classList.toggle('week-inspected',chosen);row.querySelector('[data-open-week]')?.setAttribute('aria-pressed',String(chosen))});paintYearWeek();$$('[data-overview-week]').forEach(button=>button.setAttribute('aria-pressed',String(active&&button.dataset.overviewWeek===selectedWeek)));if(active){$$('[data-date].inspected').forEach(el=>el.classList.remove('inspected'));weeklyUI.render()}}
async function openWeek(date,reveal=false){selectedYearRange=null;if(!await leaveInspector())return;if(!await weeklyUI.select(date))return;selectedWeek=weekStart(date);batch=false;selected.clear();anchor=null;hideTooltip();if(reveal){if(mode==='year'){viewYear=Number(addDays(selectedWeek,3).slice(0,4));renderReview(true);requestAnimationFrame(()=>$('#year-calendar [data-date="'+selectedWeek+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'}))}else{viewMonth=date.slice(0,7);renderReview(true)}}else{renderBatch();syncWeekPanel();rememberView()}renderWeeklyOverview()}
function paintYearWeek(){
 const grid=$('#year-calendar .heat-grid');if(!grid)return;
 const index=selectedWeek?yearCells.findIndex(c=>c.date===selectedWeek):-1;
 const range=mode==='year'&&!batch?selectedYearRange:null;
 grid.classList.toggle('has-week-highlight',mode==='year'&&index>=0&&!batch&&!range);
 if(index>=0)grid.style.setProperty('--selected-week-column',Math.floor(index/7));
 const weeks=yearRangeWeeks(),first=range?weeks.findIndex(w=>w.end>=range.start):-1;
 const last=range?weeks.findLastIndex(w=>w.start<=range.end):-1;
 const band=$('#year-calendar .year-week-range');
 if(band){
  const map=grid.closest('.year-map').getBoundingClientRect(),rect=grid.getBoundingClientRect();
  band.style.left=rect.left-map.left+'px';
  band.style.height=rect.top-map.top+'px';
 }
 for(const element of [grid,band]){
  element?.classList.toggle('has-range-highlight',first>=0&&last>=first);
  if(element&&first>=0){
   element.style.setProperty('--week-range-left',first*HEAT_PITCH+'px');
   element.style.setProperty('--week-range-width',(last-first+1)*HEAT_PITCH-4+'px');
  }
 }
}
function yearRangeWeeks(){
 const weeks=[];
 for(let i=0;i<yearCells.length;i+=7){
  const days=yearCells.slice(i,i+7).filter(cell=>cell.inRange);
  weeks.push({start:days[0]?.date||yearCells[i].date,end:days.at(-1)?.date||yearCells[i+6].date});
 }
 return weeks;
}

function renderWeeklyOverview(){const panel=$('#weekly-overview');panel.hidden=mode!=='year';if(mode!=='year')return;const range=selectedYearRange,current=weekStart(today),dates=new Set(Object.keys(state.weekly||{}));panel.querySelector('summary>span').textContent=range?'范围周记':'周记总览';$('#weekly-overview-current').hidden=!!range;if(Number(addDays(current,3).slice(0,4))===viewYear)dates.add(current);if(selectedWeek)dates.add(selectedWeek);const weeks=[...dates].filter(date=>range?date<=range.end&&addDays(date,6)>=range.start:date<=viewYear+'-12-31'&&addDays(date,6)>=viewYear+'-01-01').sort();$('#weekly-overview-count').textContent=weeks.filter(date=>state.weekly?.[date]).length+' 篇';$('#weekly-overview-list').innerHTML=weeks.map(date=>{const data=state.weekly?.[date],title=data?.title?.trim(),goals=data?.goals?.filter(g=>g.text.trim())||[],note=data?.note?.replace(/[#*\[\]`>]/g,'').trim(),snippet=note||goals.find(g=>!g.done)?.text||goals[0]?.text||'写下这一周的目标、小结与展望',end=addDays(date,6);return `<button type="button" class="weekly-overview-item" data-overview-week="${date}" aria-pressed="${selectedWeek===date}"><span class="weekly-overview-date">${Number(date.slice(5,7))}月${Number(date.slice(8))}日 <span>— ${end.slice(5,7)!==date.slice(5,7)?Number(end.slice(5,7))+'月':''}${Number(end.slice(8))}日</span>${date===current?'<i>本周</i>':''}</span><strong>${esc(title||(data?'未命名周记':'这一周'))}</strong><small>${esc(snippet)}</small></button>`}).join('')||(range?'<p class="empty">所选范围还没有周记</p>':'<p class="empty">这一年还没有周记</p>');const track=document.createElement('div');track.className='weekly-overview-track';track.append(...$('#weekly-overview-list').childNodes);$('#weekly-overview-list').replaceChildren(track);$$('[data-overview-week]').forEach(button=>button.onclick=()=>openWeek(button.dataset.overviewWeek,true));$('#weekly-overview-current').onclick=event=>{event.preventDefault();event.stopPropagation();openWeek(current,true)}}


function shiftedMonth(key,n){const [y,m]=key.split('-').map(Number);return monthKey(new Date(y,m-1+n,1))}
let monthBase=viewMonth,monthRebuilding=false,monthPositionDate=null,monthLayoutWidth=0;
function renderMonthRows(first,last){
 const list=$('#month-list'), style=getComputedStyle(list), display=monthDisplay();
 monthLayoutWidth=list.clientWidth;
 const cellWidth=(monthLayoutWidth-parseFloat(style.getPropertyValue('--month-rail-width'))-7*parseFloat(style.getPropertyValue('--month-grid-gap')))/7;
 const details=display.deadlines||display.projects?display:null;
 list.innerHTML=monthWeeks(first,last).map(days=>monthHTML(days,details,cellWidth)).join('');
}
new ResizeObserver(()=>{
 if(!state||mode!=='month'||page!=='review')return;
 const list=$('#month-list'),display=monthDisplay();
 if(list.clientWidth&&list.clientWidth!==monthLayoutWidth&&display.deadlines&&display.projects)keepMonthPosition(()=>{
  const inspected=list.querySelector('[data-date].inspected')?.dataset.date;
  renderMonthRows(shiftedMonth(monthBase,monthOffsets[0]),shiftedMonth(monthBase,monthOffsets[1]));
  refreshBatchSelection();
  if(inspected)list.querySelector(`[data-date="${inspected}"]`)?.classList.add('inspected');
 });
}).observe($('#month-list'));
function renderMonths(jump=true){const scroller=$('#month-calendar'),oldTop=scroller.scrollTop;monthRebuilding=true;if(jump){monthPositionDate=null;monthBase=viewMonth;monthOffsets=[-6,6]}const first=shiftedMonth(monthBase,monthOffsets[0]),last=shiftedMonth(monthBase,monthOffsets[1]);renderMonthRows(first,last);if(jump){const target=$(`#month-list [data-date="${viewMonth}-01"]`);if(target)scroller.scrollTop=target.closest('.month-week').offsetTop-$('#month-list').offsetTop}else scroller.scrollTop=oldTop;monthRebuilding=false;$('#calendar-title').textContent=`${viewMonth} · 连续月历`;$('#calendar-help').textContent='上下滚动 · 选日期记录';renderInspector()}
function renderCalendar(jump=true){const legend=$('.legend');if(mode==='month')$('.review-analytics').after(legend);else $('.calendar-bottom').append(legend);renderMonthSplit();renderMonthDisplay();if(reviewLayoutMode!==mode){reviewLayoutMode=mode;if(mode==='year'){bindPreferencePanel($('#distribution-panel'),'year.distribution',true);bindPreferencePanel($('#deadline-panel'),'year.deadlines',false);bindPreferencePanel($('#weekly-overview'),'year.weekly',true)}else{for(const id of ['distribution-panel','deadline-panel','weekly-overview']){const panel=$('#'+id);panel.ontoggle=null;delete panel.dataset.uiPanel;panel.open=false}}}rebuildDayIndex();$('#year-calendar').hidden=mode!=='year';$('#month-workspace').hidden=mode!=='month';$('#page-review').classList.toggle('month-view',mode==='month');$('#year-label').hidden=mode!=='year';$('#month-label').hidden=mode!=='month';$('#year-input').value=viewYear;$('#month-input').value=viewMonth;$('#mode-year').classList.toggle('active',mode==='year');$('#mode-month').classList.toggle('active',mode==='month');$('#mode-year').setAttribute('aria-pressed',mode==='year');$('#mode-month').setAttribute('aria-pressed',mode==='month');if(mode==='year')renderYear(jump);else renderMonths(jump);renderInspector();renderBatch();if(mode==='month')sizeMonthViewport()}
function sizeMonthViewport(){if(page!=='review'||mode!=='month')return;const sc=$('#month-calendar'),main=$('main'),bottom=$('.calendar-bottom'),footer=$('#review-bottom'),outer=el=>{const cs=getComputedStyle(el);return el.getBoundingClientRect().height+(parseFloat(cs.marginTop)||0)+(parseFloat(cs.marginBottom)||0)};const top=sc.getBoundingClientRect().top+main.scrollTop,reserve=outer(bottom)+outer(footer)+4;sc.style.height=Math.max(200,Math.min(innerHeight,main.getBoundingClientRect().bottom)-top-reserve)+'px'}
window.addEventListener('resize',()=>requestAnimationFrame(sizeMonthViewport));
function distributionTime(hours,long=false){const days=mode==='year'&&totalUnit==='days';return fmt(days?hours/24:hours)+(days?' 天':long?' 小时':'h')}
function distributionGroups(rows){return projectGroups(rows.map(x=>x.p),state.settings.projectGroups||[]).map(group=>({group,total:rows.filter(x=>projectGroup(x.p)===group).reduce((n,x)=>n+x.s.total,0)})).sort((a,b)=>b.total-a.total).map(x=>x.group)}
function analyticsSections(rows,renderRow,meta,groups=projectGroups(rows.map(x=>x.p),state.settings.projectGroups||[])){return groups.map(group=>{const items=rows.filter(x=>projectGroup(x.p)===group);return items.length?`<section class="analytics-group"><div class="analytics-group-heading"><span>${esc(group||'未分组')}</span><small>${esc(meta(items))}</small></div>${items.map(renderRow).join('')}</section>`:''}).join('')}
function groupDistributionOverview(rows,m){const palette=PROJECT_PALETTE.map((_,i)=>PROJECT_PALETTE[i*13%32]),groups=distributionGroups(rows).map(group=>{const items=rows.filter(x=>projectGroup(x.p)===group),total=items.reduce((n,x)=>n+x.s.total,0),colorIndex=projectGroups(state.projects,state.settings.projectGroups||[]).indexOf(group);return{group:group||'未分组',count:items.length,total,color:palette[colorIndex%palette.length],percent:m.total?total/m.total*100:0}}).filter(g=>g.count&&(!m.total||g.total>0)),columns=min=>groups.map(g=>`minmax(${min}px,${m.total?g.total:1}fr)`).join(' ');return `<div class="group-distribution-overview" style="--group-columns:${columns(6)};--legend-columns:${columns(64)}"><div class="group-overview-caption"><span>分组总览</span><small>${distributionTime(m.total)}${m.estimated?' · 含估算':''}${m.missing?' · '+m.missing+' 条待配置':''}</small></div><div class="group-proportion-bar" role="img" aria-label="${esc(groups.map(g=>g.group+' '+distributionTime(g.total,true)+'，占'+fmt(g.percent)+'%').join('；'))}">${groups.filter(g=>g.total>0).map(g=>`<span style="width:${g.percent}%;background:${g.color}" tabindex="0" role="img" aria-label="${esc(g.group)} · ${distributionTime(g.total)} · ${fmt(g.percent)}%" data-group-detail="${esc(g.group)} · ${distributionTime(g.total,true)} · ${fmt(g.percent)}%"></span>`).join('')}</div><div class="group-proportion-legend">${groups.map(g=>`<div style="--swatch:${g.color}" title="${esc(g.group)} · ${distributionTime(g.total)} · ${m.total?fmt(g.percent)+'%':'待配置'}"><span>${esc(g.group)}</span><strong>${distributionTime(g.total)}</strong><small>${m.total?fmt(g.percent)+'%':'—'}</small></div>`).join('')}</div></div>`}
function distributionGroupingKey(){return mode==='year'?'distributionGroupYear':'distributionGroupMonth'}
function paintGroupingButton(id){let active=false;if(id==='distribution-by-group')active=state?.settings?.[distributionGroupingKey()]??(mode==='year');else {let legacy=false;try{legacy=localStorage.getItem(id)==='true'}catch{}active=uiPreferences.flag('deadlineGrouped',legacy)}const button=$('#'+id);button.setAttribute('aria-pressed',String(active));button.classList.toggle('active',active);return active}
let groupTip=null;
function layoutGroupOverview(){const overview=$('.group-distribution-overview');if(!overview)return;const legend=overview.querySelector('.group-proportion-legend');
 const bars=overview.querySelectorAll('.group-proportion-bar>span');
 const labels=[...legend.children],width=legend.clientWidth;
 const widths=Array.from(bars,b=>b.getBoundingClientRect().width);
 const wrap=labels.length*66-2>width;
 overview.classList.toggle('compact-labels',wrap||widths.some(w=>w<64));
 overview.classList.toggle('wrapped',wrap);
 overview.classList.toggle('stacked',wrap||!bars.length||widths.some(w=>w<155));
 labels.forEach((el,i)=>el.classList.toggle('tiny',widths[i]<64));
 bars.forEach((el,i)=>{
 const highlight=on=>{el.classList.toggle('highlighted',on);labels[i].classList.toggle('highlighted',on)};
 labels[i].onpointerenter=()=>highlight(true);
 labels[i].onpointerleave=()=>highlight(false);
 const show=()=>{highlight(true);if(!groupTip){groupTip=document.createElement('div');groupTip.className='group-proportion-tip';document.body.append(groupTip)}groupTip.textContent=el.dataset.groupDetail;groupTip.hidden=false;const r=el.getBoundingClientRect(),tip=groupTip.getBoundingClientRect();groupTip.style.left=Math.max(10,Math.min(innerWidth-tip.width-10,r.x+r.width/2-tip.width/2))+'px';groupTip.style.top=Math.max(10,r.y-tip.height-8)+'px'};el.onpointerenter=show;el.onfocus=show;el.onpointerleave=()=>{highlight(false);if(groupTip)groupTip.hidden=true};el.onblur=el.onpointerleave})}
let groupLayoutFrame=0;
new ResizeObserver(()=>{if(!groupLayoutFrame)groupLayoutFrame=requestAnimationFrame(()=>{groupLayoutFrame=0;layoutGroupOverview()})}).observe($('#distribution'));
function renderDistribution(list,m){const rows=state.projects.map(p=>({p,s:summarize(list.filter(e=>e.projectId===p.id),estimates())})).filter(x=>x.s.count).sort((a,b)=>b.s.total-a.s.total),grouped=paintGroupingButton('distribution-by-group');const renderRow=({p,s})=>`<div class="distribution-row" style="--project-color:${p.color}"><div class="distribution-head"><span><i class="project-dot"></i>${esc(grouped?p.name:projectLabel(p))}</span><span class="hint">${distributionTime(s.total)}${s.missing?' · '+s.missing+' 条待配置':''}</span></div><div class="allocation" data-project="${esc(p.id)}"><span style="width:${m.total?s.exact/m.total*100:0}%"></span><span class="estimated-segment" style="width:${m.total?s.estimated/m.total*100:0}%"></span></div></div>`;$('#distribution').innerHTML=rows.length?(grouped?groupDistributionOverview(rows,m)+analyticsSections(rows,renderRow,items=>distributionTime(items.reduce((n,x)=>n+x.s.total,0)),distributionGroups(rows)):rows.map(renderRow).join('')):'<p class="empty">这段时间还没有记录。选择日期，记录当天投入。</p>';updateAllocations($('#distribution'),!!selectedYearRange);layoutGroupOverview()}
function paintCancelledToggles(){
 const show=uiPreferences.flag('deadlineCancelled');
 $$('[data-show-cancelled-deadlines]').forEach(button=>{

  let nodes;
  if(button.closest('#project-deadline-panel'))nodes=(project(currentProject)?.deadlines||[]).filter(d=>priorityMatches(d,uiPreferences.deadlinePriority('project')));
  else if(button.closest('.inspector-node-actions'))nodes=(project(inspectorProject)?.deadlines||[]).filter(d=>priorityMatches(d,uiPreferences.deadlinePriority('inspector')));
  else if(button.closest('#inspector-task-panel'))nodes=dayTasks(state.projects,inspectorDate).map(row=>row.d);
  else nodes=reviewDeadlineCandidates().map(row=>row.d);
  setChecklistToggle(button,{show,count:nodes.filter(d=>d.cancelled).length,kind:'cancelled'});
 });
}
document.addEventListener('click',async event=>{
 const button=event.target.closest('[data-show-cancelled-deadlines]');if(!button)return;
 event.preventDefault();event.stopPropagation();
 if(!await leaveInspector()||!await leaveDirtyNote())return;
 uiPreferences.setFlag('deadlineCancelled',!uiPreferences.flag('deadlineCancelled'));
 renderReview(false);if(page==='projects')renderProjects();paintCancelledToggles();
},true);
function deadlineRows(projects,includeDone){const ranks={高:0,中:1,低:2};return projects.flatMap(p=>(p.deadlines||[]).filter(d=>(includeDone||!deadlineClosed(d))&&(uiPreferences.flag('deadlineCancelled')||!d.cancelled)).map(d=>({p,d}))).sort((a,b)=>Number(a.d.done)-Number(b.d.done)||a.d.date.localeCompare(b.d.date)||ranks[a.d.priority]-ranks[b.d.priority])}
function deadlinePresentation(d){const days=Math.round((parseDate(d.date)-parseDate(today))/86400000);return{days,tone:d.cancelled?'cancelled':d.done?'done':d.priority==='低'?'task':days<0?'overdue':days<=3?'soon':'pending',label:d.cancelled?'已取消':d.done?'已完成':days<0?'已逾期 '+Math.abs(days)+' 天':days===0?'今天截止':'剩余 '+days+' 天'}}
function deadlineRemainingHTML(status){const parts=status.label.match(/^(.*?)(\d+)(.*)$/);return parts?`${esc(parts[1])}<b>${parts[2]}</b>${esc(parts[3])}`:esc(status.label)}
function deadlineCard({p,d},timeline=false){
 const status=deadlinePresentation(d),remaining=deadlineRemainingHTML(status);
 return `<div class="${timeline?'timeline-node':'deadline-row'} deadline-card deadline-item is-${status.tone}" data-days="${status.days}" data-priority="${d.priority==='高'?'high':d.priority==='低'?'low':'medium'}" ${timeline&&d.done&&!projectDeadlineShowDone?'hidden':''} data-task-id="${esc(d.id)}" data-project-id="${esc(p.id)}" style="--deadline-color:${esc(p.color)}"><div class="deadline-surface"><input type="checkbox" data-deadline-check="${d.id}" data-project-id="${p.id}" ${d.done?'checked':''} ${d.cancelled?'disabled':''} aria-label="${esc(d.name)}标记完成"><div class="${timeline?'timeline-content':'deadline-content'}"><div class="deadline-card-heading"><button data-edit-deadline="${d.id}" data-project-id="${p.id}" title="${esc(projectLabel(p)+' · '+d.name+' · '+d.priority+'优先级'+(d.note?'\n'+d.note:''))}" class="${deadlineClosed(d)?'completed-text':''}">${esc(d.name)}</button>${deadlineResultDetail(d)?`<small class="task-result" title="${esc(deadlineResultDetail(d))}">${esc(deadlineResultDetail(d))}</small>`:''}${d.note?.trim()?`<div class="deadline-inline-note markdown-body" aria-label="节点备注" title="${esc(d.note)}">${renderMarkdown(d.note)}</div>`:''}</div>${timeline?'':`<div class="deadline-meta"><span class="deadline-project" title="${esc(projectLabel(p))}">${esc(p.name)}</span></div>`}</div><strong class="deadline-state">${remaining}</strong><time datetime="${d.date}" title="截止日期：${d.date}"><strong>${d.date.slice(5).replace('-','.')}</strong><small>${d.date.slice(0,4)}</small></time></div></div>`
}
function deadlineHTML(row){return deadlineCard(row)}
function projectTimelineHTML(row){return deadlineCard(row,true)}
function reviewDeadlineCandidates(){
 const includeCompleted=$('#include-completed-projects').getAttribute('aria-pressed')==='true',range=mode==='year'?selectedYearRange:null;
 return state.projects.filter(p=>(!filterIds.size||filterIds.has(p.id))&&(includeCompleted||!p.completed)).flatMap(p=>(p.deadlines||[]).map(d=>({p,d}))).filter(({d})=>range?d.date>=range.start&&d.date<=range.end:isCalendarDeadline(d));
}
function renderUpcoming(){
 const range=mode==='year'?selectedYearRange:null,showDone=$('#show-done-deadlines').getAttribute('aria-pressed')==='true',candidates=reviewDeadlineCandidates(),pending=candidates.filter(({d})=>!deadlineClosed(d)),done=candidates.filter(({d})=>d.done);
 const rows=candidates.filter(({d})=>(uiPreferences.flag('deadlineCancelled')||!d.cancelled)&&(d.cancelled||showDone||!d.done)).sort((a,b)=>Number(a.d.done)-Number(b.d.done)||a.d.date.localeCompare(b.d.date));
 setChecklistToggle($('#show-done-deadlines'),{show:showDone,count:done.length});
 $('#deadline-panel>summary>span').textContent=range?'范围节点':'截止节点';
 $('#deadline-count').textContent='待办 '+pending.length;
 $('#upcoming').innerHTML=rows.length?($('#deadline-by-group').getAttribute('aria-pressed')==='true'?analyticsSections(rows,deadlineHTML,items=>items.length+' 项'):rows.map(deadlineHTML).join('')):`<p class="empty">${range?'所选范围暂无匹配节点。':'暂无匹配节点。'}</p>`;
 paintCancelledToggles();
 mountChecklistMenu($('#deadline-panel>summary'),[$('#show-done-deadlines'),$('#deadline-panel [data-show-cancelled-deadlines]'),$('#include-completed-projects'),$('#deadline-by-group')]);
}


function sizeProjectFilter(){const menu=$('#filter-options'),r=$('#project-filter>summary').getBoundingClientRect();menu.style.maxHeight=Math.max(120,innerHeight-r.bottom-24)+'px'}
$('#project-filter').addEventListener('toggle',()=>{if($('#project-filter').open)sizeProjectFilter()});
window.addEventListener('resize',()=>{if($('#project-filter').open)sizeProjectFilter()});
function renderFilters(){const excluded=excludedProjects(state),summary=$('#project-filter>summary');summary.textContent=filterIds.size?`已选 ${filterIds.size} 项`:excluded.size?'项目筛选':'全部项目';summary.title=filterIds.size?'查看或更改已选项目':excluded.size?'默认仅统计计入投入的项目，可勾选其他项目查看':'筛选项目';$('#project-filter').classList.toggle('has-selection',!!filterIds.size);let root=$('#filter-project-list');if(!root){$('#filter-options').innerHTML='<button id="all-projects-filter">显示全部项目</button><div id="filter-project-list"></div>';root=$('#filter-project-list')}$('#all-projects-filter').textContent=excluded.size?'恢复默认':'显示全部项目';$('#all-projects-filter').onclick=()=>{filterIds.clear();renderReview(false)};mountProjectList(root,orderedProjects(),{groups:state.settings.projectGroups||[],selection:{has:id=>filterIds.has(id),toggle:items=>{const clear=items.every(p=>filterIds.has(p.id));for(const p of items)clear?filterIds.delete(p.id):filterIds.add(p.id);renderReview(false)}},row:(p,{label,dim})=>`<label class="project-filter-row${dim?' recent-completed':''}" title="${esc(projectLabel(p))}"><input type="checkbox" value="${p.id}" ${filterIds.has(p.id)?'checked':''}><i class="project-dot" style="--project-color:${p.color}"></i><span>${label(projectLabel(p))}</span>${excluded.has(p.id)?'<small class="review-excluded">默认不计</small>':''}</label>`,bind:root=>root.querySelectorAll('.project-filter-row input[type=checkbox]').forEach(el=>el.onchange=()=>{el.checked?filterIds.add(el.value):filterIds.delete(el.value);renderReview(false)})});$('#date-filter summary span').textContent=$('#range-start').value||$('#range-end').value?'已限定日期':'日期范围'}
function projectOptions(includeCompleted=true){return projectOptionHTML(orderedProjects().filter(p=>includeCompleted||!p.completed),state.settings.projectGroups||[])}
function refreshBatchSelection(){const pid=$('#batch-project').value,existing=state.entries.filter(e=>selected.has(e.date)&&e.projectId===pid).length;$('#selected-count').textContent=`已选择 ${selected.size} 天`;$('#batch-description').textContent=`${existing} 天已有记录 · 只调整其他已记 · 保留时间线与原备注${$('#batch-note').value.trim()?'，追加任务备注':''}`;$('#batch-apply').disabled=!selected.size||!state.projects.length;$$('.calendar-surface [data-date]').forEach(el=>{const checked=selected.has(el.dataset.date);el.classList.toggle('inspected',!selectedWeek&&!batch&&!reviewDeselected&&el.dataset.date===inspectorDate);if(el.classList.contains('selected')!==checked)el.classList.toggle('selected',checked);if(el.getAttribute('aria-pressed')!==String(checked))el.setAttribute('aria-pressed',checked)})}
function renderBatch(){syncWeekPanel();const current=$('#batch-project').value;$('#batch-project').innerHTML=projectOptions();if(project(current))$('#batch-project').value=current;else if(filterIds.size===1)$('#batch-project').value=[...filterIds][0];$('#batch-bar').hidden=!batch;$('#month-inspector').classList.toggle('batch-editing',batch);$('.calendar-surface').classList.toggle('selection-mode',batch);if(batch)$('#review-more').open=false;$('#batch-toggle').classList.toggle('active',batch);$('#batch-toggle').textContent=batch?'退出多选':'多选';$('#batch-toggle').setAttribute('aria-pressed',batch);const add=$('#batch-operation').value==='add',noteOnly=$('#batch-operation').value==='note';$('#batch-kind').disabled=add||noteOnly;$('#batch-duration').hidden=noteOnly;if(add)$('#batch-kind').value='hours';syncDuration('batch');mountProjectSelect($('#batch-project'),orderedProjects(),{groups:state.settings.projectGroups||[]});refreshBatchSelection()}
function renderReview(jump=true){
 rememberView();yearWeekHover?.hide();if($('#weekly-workspace').parentElement!==$('#review-bottom'))$('#review-bottom').append($('#weekly-workspace'));syncWeekPanel();
 for(const key of ['year','month','time']){$('#mode-'+key).classList.toggle('active',mode===key);$('#mode-'+key).setAttribute('aria-pressed',String(mode===key))}
 const active=mode==='time';$('#review-more .usage-help p').textContent=active?'滚动逐日浏览；悬浮查看当天项目与时段，点击日期查看记录。顶部可直接调整起止日期。':'点击日期补记；⌘ / Ctrl 多选，Shift 连选。年度左右滚动，月度上下滚动。颜色表示投入时长。';if(active){renderMonthDisplay();renderMonthSplit();}$('#tr-controls-host').hidden=!active;$('#page-review').classList.toggle('time-view',active);$('#time-workspace').hidden=!active;

 const inspector=$('#month-inspector'),host=$('.tr-inspector-host');
 if(active){
  $('#page-review').classList.remove('month-view');batch=false;selected.clear();anchor=null;$('#batch-bar').hidden=true;inspector.classList.remove('batch-editing');
  if(inspector.parentElement!==host)host.append(inspector);
  for(const key of ['year','month','time']){$('#mode-'+key).classList.toggle('active',mode===key);$('#mode-'+key).setAttribute('aria-pressed',String(mode===key))}
  const filter=$('#review-filters');filter.remove();timeReview?.render(state,timeReviewOptions,[...filterIds]);$('#tr-project-filter-host')?.append(filter);renderFilters();renderReviewBreakdown(summarize(reviewEntries().filter(e=>e.date>=timeReviewOptions.start&&e.date<=timeReviewOptions.end),estimates()));
  host.hidden=!timeReviewOptions.selectedDate;$('.tr-layout').classList.toggle('has-inspector',!!timeReviewOptions.selectedDate);
  if(timeReviewOptions.selectedDate){inspectorDate=timeReviewOptions.selectedDate;renderInspector()}
  return;
 }
 timeReview?.hideTip();if(inspector.parentElement!==$('#review-bottom'))$('#review-bottom').append(inspector);
 $('#mode-time').classList.remove('active');$('#mode-time').setAttribute('aria-pressed','false');
 renderFilters();renderStats();renderCalendar(jump);renderWeeklyOverview();
}
function renderProjectList(){const visible=orderedProjects();$('#project-sort').value=state.settings.projectSort||'manual';$('#sort-projects').hidden=(state.settings.projectSort||'manual')!=='manual';$('#sort-projects').textContent=sortMode?'完成排序':'调整顺序';$('#sort-projects').title=sortMode?'完成排序':'调整项目顺序';$('#sort-projects').setAttribute('aria-label',$('#sort-projects').title);$('#sort-projects').setAttribute('aria-pressed',sortMode);mountProjectList($('#project-list'),visible,{manualOrder:sortMode,groups:state.settings.projectGroups||[],row:(p,{peers,label,dim})=>{const i=peers.findIndex(x=>x.id===p.id);const m=summarize(state.entries.filter(e=>e.projectId===p.id),estimates());return `<div class="project-list-row"><button class="project-item ${dim?'recent-completed':''} ${p.id===currentProject?'active':''}" data-select-project="${p.id}"><strong><i class="project-dot" style="--project-color:${p.color}"></i><span>${label(p.name)}</span></strong><small>${fmt(m.total)}h${m.estimated?' 含估算':''} · ${m.count} 天${p.completed?' · 已完成':''}</small></button>${sortMode?`<div class="sort-arrows"><button data-sort-id="${p.id}" data-sort-target="${peers[i-1]?.id||''}" ${!i?'disabled':''} aria-label="上移 ${esc(p.name)}">↑</button><button data-sort-id="${p.id}" data-sort-target="${peers[i+1]?.id||''}" data-after="true" ${i===peers.length-1?'disabled':''} aria-label="下移 ${esc(p.name)}">↓</button></div>`:''}</div>`},bind:()=>{$$('[data-select-project]').forEach(b=>b.onclick=async()=>{if(!await leaveDirtyNote())return;currentProject=b.dataset.selectProject;noteDirty=false;renderProjects()});$$('[data-sort-id]').forEach(b=>b.onclick=async()=>{if(!await leaveDirtyNote())return;const next=clone(state);next.projects=reorderProjects(next.projects,b.dataset.sortId,b.dataset.sortTarget,b.dataset.after==='true');await commit(next)})}})}
function dailyNotePreview(note=''){
 const content=document.createElement('div');
 content.innerHTML=renderMarkdown(note);
 const first=content.firstElementChild;
 const title=first?.matches('h1,h2,h3,h4,h5,h6')?first.textContent.trim():'';
 if(title)first.remove();
 for(const block of content.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,tr,div,br')){
  block.after('\n');
 }
 const parts=content.textContent.split(/\n+/).map(part=>part.replace(/\s+/g,' ').trim()).filter(Boolean);
 return (title?'<strong>'+esc(title)+'</strong>':'')+parts.map(esc).join('<span class="daily-separator"> · </span>');
}
function dailyOutline(entries,preview=false){
 const groups=[],template=document.createElement('template');
 for(const {date,note} of entries){
  if(!note?.trim()||!/^ {0,3}#{1,3}(?:\s|$)/m.test(note))continue;
  template.innerHTML=renderMarkdown(note);
  const root={level:0,children:[]},stack=[root];
  for(const heading of template.content.children){
   if(!heading.matches('h1,h2,h3'))continue;
   const level=Number(heading.tagName[1]),title=heading.textContent.trim();
   if(!title)continue;
   while(stack.at(-1).level>=level)stack.pop();
   const node={level,title,skip:level-stack.at(-1).level-1,children:[]};
   stack.at(-1).children.push(node);
   stack.push(node);
  }
  if(!root.children.length)continue;
  const [year,month,day]=date.split('-');
  const list=nodes=>`<ul>${nodes.map(node=>{
   const title=esc(node.title),branch=node.children.length>0;
   const marker=branch&&!preview?`<button type="button" class="outline-marker" aria-expanded="true" aria-label="展开或收起 ${title}"></button>`:'<span class="outline-marker"></span>';
   const content=preview?`<span class="outline-title"><span>${title}</span></span>`:`<button type="button" class="outline-title" data-edit-entry="${date}" title="打开 ${date} 的记录"><span>${title}</span></button>`;
   return `<li data-outline-level="${node.level}" style="--skipped:${node.skip}"><div>${marker}${content}</div>${branch?list(node.children):''}</li>`;
  }).join('')}</ul>`;
  groups.push({date,html:`<div class="outline-day"><time datetime="${date}"><span>${year}.</span>${month}.${day}</time>${list(root.children)}</div>`});
 }
 if(preview)return groups;
 return {days:groups.length,html:groups.length?`<div class="daily-outline">${groups.map(g=>g.html).join('')}</div>`:'<p class="empty">暂无一至三级标题</p>'};
}
function dailyRecordsHTML(entries){if(!entries.length)return '<p class="empty">还没有每日记录。</p>';const months=[...new Set(entries.map(e=>e.date.slice(0,7)))];return months.map(month=>{const list=entries.filter(e=>e.date.startsWith(month)),total=summarize(list,estimates());return `<section class="daily-month"><div class="daily-month-heading"><span>${Number(month.slice(0,4))} 年 ${Number(month.slice(5))} 月</span><small>${list.length} 天 · ${fmt(total.total)}h${total.estimated?' 含估算':''}</small></div><div class="daily-month-records">${list.map(e=>{const date=parseDate(e.date),weekday=new Intl.DateTimeFormat('zh-CN',{weekday:'short'}).format(date);return `<button class="daily-card daily-record-row" data-edit-entry="${e.date}" aria-label="编辑 ${e.date} 的记录"><time datetime="${e.date}"><strong>${date.getDate()}</strong><small>${weekday}</small></time><div class="markdown-body daily-note ${e.note?'':'is-empty'}">${dailyNotePreview(e.note)||'当天未填写备注'}</div><strong class="daily-duration">${esc(entryLabel(e))}</strong><span class="daily-open" aria-hidden="true">›</span></button>`}).join('')}</div></section>`}).join('')}
function renderProjects(){rememberView();renderProjectList();const p=project(currentProject);if(!p){$('#project-detail').innerHTML='<div class="paper-panel empty">'+(state.projects.length?'选择一个项目，查看笔记和记录。':'点击＋新建项目。')+'</div>';return}const entries=state.entries.filter(e=>e.projectId===p.id).sort((a,b)=>b.date.localeCompare(a.date)),m=summarize(entries,estimates());$('#project-detail').innerHTML=`<div class="project-heading"><div class="project-identity" style="--project-color:${p.color}"><div class="project-title-row"><h2><i class="project-title-dot" aria-hidden="true"></i><span>${esc(p.name)}</span></h2>${groupBadge(p)}<details class="project-status-menu"><summary id="complete-project" class="project-status-toggle" title="更改项目状态" aria-label="项目状态：${p.completed?'已完成':'进行中'}，点击更改" data-completed="${p.completed}"><span>${p.completed?'已完成':'进行中'}</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m5 6.5 3 3 3-3"/></svg></summary><div class="project-status-options" role="group" aria-label="项目状态"><button type="button" data-project-completed="false" aria-pressed="${!p.completed}">进行中</button><button type="button" data-project-completed="true" aria-pressed="${!!p.completed}">已完成</button></div></details></div><div class="project-meta-row"><p class="hint">${fmt(m.total)} 小时 · ${m.days} 天${m.estimated?' · 含估算':''}${m.missing?' · '+m.missing+' 条待配置':''}</p></div></div><div class="button-row project-heading-actions">${workTrigger('project',esc(p.id))}<button id="project-folders" class="ui-action" data-project-id="${p.id}" title="项目资料夹" aria-label="项目资料夹">${toolbarIcon('folder')}</button><button id="edit-project" class="ui-action" title="编辑项目" aria-label="编辑项目">${toolbarIcon('edit')}</button><button id="project-add-record" class="primary ui-action" title="添加记录" aria-label="添加记录">${toolbarIcon('plus')}</button></div></div><section class="paper-panel project-detail-section"><div class="editor-heading"><h2>总体笔记</h2><span id="note-status" class="hint">已保存</span><button id="clear-project-note" type="button" class="clear-icon" aria-label="清除总体笔记" title="清除笔记，保存后生效">×</button><button id="save-note" class="save-icon" aria-label="保存总体笔记" title="保存 · ⌘S / Ctrl+S">✓</button></div><textarea id="project-note" data-note-height-key="project-note:${esc(p.id)}" class="note-editor" aria-label="项目总体笔记" placeholder="项目目标、思路和下一步…">${esc(p.note)}</textarea><div hidden class="editor-clear-actions"><button type="button" data-clear-note="project-note"><svg class="clear-cross" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>清除笔记</button></div></section><details class="fold-panel project-detail-section" id="project-deadline-panel" open><summary><span>截止节点</span>${prioritySelect('project-deadline-priority','project')}<button type="button" class="checklist-visibility-toggle quiet analytics-group-toggle" data-show-cancelled-deadlines aria-pressed="${uiPreferences.flag('deadlineCancelled')}">${uiPreferences.flag('deadlineCancelled')?'已取消':'已取消'}</button><button id="project-show-done-deadlines" type="button" class="checklist-visibility-toggle quiet analytics-group-toggle ${projectDeadlineShowDone?'active':''}" aria-pressed="${projectDeadlineShowDone}">已完成</button><span class="fold-meta">${p.deadlines.filter(d=>!deadlineClosed(d)).length} 个待完成</span><button type="button" id="new-deadline">＋ 添加节点</button></summary><div class="fold-content deadline-timeline">${deadlineRows([p],true).map(projectTimelineHTML).join('')}</div></details><details class="fold-panel project-detail-section" id="project-record-panel" open><summary><span>每日记录</span><span class="fold-meta">${entries.length} 天</span><button id="project-show-empty-records" type="button" class="quiet analytics-group-toggle" aria-pressed="true">收起无备注</button></summary><div class="fold-content daily-cards"></div></details><button id="delete-project" class="danger quiet">删除项目及其记录</button>`;
 const deadlinePanel=$('#project-deadline-panel');
 bindPreferencePanel(deadlinePanel,'project.deadlines',true);
 deadlinePanel.querySelector('summary').addEventListener('click',event=>{
  if(deadlinePanel.hasAttribute('data-empty')&&!event.target.closest('button,.checklist-menu'))event.preventDefault();
 });
 $('#project-deadline-priority').onclick=e=>e.stopPropagation();$('#project-deadline-priority').onchange=e=>{uiPreferences.setDeadlinePriority('project',e.target.value);applyProjectDeadlineFilters()};applyProjectDeadlineFilters();
 bindPreferencePanel($('#project-record-panel'),'project.records',true);
 const recordsPanel=$('#project-record-panel');
 const outlineButton=document.createElement('button');
 outlineButton.id='project-record-outline';
 outlineButton.type='button';
 outlineButton.setAttribute('aria-label','仅显示大纲');
 const recordMenu=mountChecklistMenu(recordsPanel.querySelector('summary'),[outlineButton,$('#project-show-empty-records')]);
 const paintRecords=()=>{
  const outline=uiPreferences.flag('projectRecordOutline');
  outlineButton.setAttribute('aria-pressed',String(outline));
  outlineButton.title=outline?'返回每日摘要':'仅显示大纲（一级至三级标题）';
  recordMenu.querySelector('[data-menu-section=visibility]').hidden=outline;
  const show=uiPreferences.flag('projectEmptyRecords',true),emptyCount=entries.filter(e=>!e.note?.trim()).length;
  const visible=show?entries:entries.filter(e=>e.note?.trim()),button=$('#project-show-empty-records');
  button.textContent='无备注'+(emptyCount?' '+emptyCount:'');button.title=(show?'隐藏':'显示')+'无备注记录';
  setChecklistAvailability(button,emptyCount);
  button.setAttribute('aria-pressed',String(show));
  button.classList.toggle('active',show);
  const tree=outline?dailyOutline(entries):null,days=tree?.days??visible.length;
  recordsPanel.querySelector('.fold-meta').textContent=(days===entries.length?'':days+' / ')+entries.length+' 天';
  recordsPanel.querySelector('.daily-cards').innerHTML=tree?.html??(entries.length&&!visible.length?'<p class="empty">这些记录都没有备注。</p>':dailyRecordsHTML(visible));
  recordsPanel.querySelectorAll('button.outline-marker').forEach(marker=>marker.onclick=()=>{
   const list=marker.parentElement.nextElementSibling;
   list.hidden=!list.hidden;
   marker.setAttribute('aria-expanded',String(!list.hidden));
  });
  recordsPanel.querySelectorAll('[data-edit-entry]').forEach(b=>b.onclick=()=>openRecord(b.dataset.editEntry,currentProject));
 };
 $('#project-show-empty-records').onclick=event=>{
  event.preventDefault();event.stopPropagation();
  uiPreferences.setFlag('projectEmptyRecords',!uiPreferences.flag('projectEmptyRecords',true));
  paintRecords();
 };
 outlineButton.onclick=event=>{
  event.preventDefault();event.stopPropagation();
  recordMenu.open=false;
  uiPreferences.setFlag('projectRecordOutline',!uiPreferences.flag('projectRecordOutline'));
  recordsPanel.open=true;
  paintRecords();
 };
 paintRecords();
 $('#project-show-done-deadlines').onclick=e=>{e.preventDefault();e.stopPropagation();projectDeadlineShowDone=!projectDeadlineShowDone;uiPreferences.setFlag('projectDone',projectDeadlineShowDone);const b=e.currentTarget;b.setAttribute('aria-pressed',String(projectDeadlineShowDone));b.classList.toggle('active',projectDeadlineShowDone);applyProjectDeadlineFilters()};
 $('#project-note').oninput=()=>{noteDirty=true;noteEditVersion++;setNoteSaveStatus('保存中…');scheduleAutoSave()};$('#save-note').onclick=flushDrafts;$('#clear-project-note').onclick=()=>{$('#project-note').value='';$('#project-note').dispatchEvent(new Event('input',{bubbles:true}))};$('#project-folders').onclick=()=>automationUI?.openBindings(p.id);$('#edit-project').onclick=()=>openProject(p);$$('[data-project-completed]').forEach(button=>button.onclick=async()=>{const completed=button.dataset.projectCompleted==='true';button.closest('details').open=false;if(completed===!!p.completed||!await leaveDirtyNote())return;const next=clone(state);next.projects.find(x=>x.id===p.id).completed=completed;await commit(next)});$('#project-add-record').onclick=()=>openRecord(today,p.id);$('#new-deadline').onclick=e=>{e.preventDefault();openDeadline(p.id)};$$('[data-edit-entry]').forEach(b=>b.onclick=()=>openRecord(b.dataset.editEntry,p.id));$('#delete-project').onclick=async()=>{if(await confirmAction('删除项目',`将删除“${p.name}”及其 ${entries.length} 条每日记录和全部截止节点。删除前会自动备份。`)){const next=clone(state);next.projects=next.projects.filter(x=>x.id!==p.id);next.entries=next.entries.filter(e=>e.projectId!==p.id);for(const d of Object.values(next.timelineDays||{})){d.blocks=(d.blocks||[]).filter(b=>b.projectId!==p.id);d.applied=(d.applied||[]).filter(b=>b.projectId!==p.id)}noteDirty=false;currentProject=next.projects[0]?.id||null;filterIds.delete(p.id);if(await commit(next))deletionToast('已删除项目')}};setChecklistAvailability($('#project-show-done-deadlines'),p.deadlines.filter(d=>d.done&&priorityMatches(d,uiPreferences.deadlinePriority('project'))).length);setChecklistAvailability($('#project-deadline-priority'),p.deadlines.length);setChecklistToggle($('#project-show-done-deadlines'),{show:projectDeadlineShowDone,count:p.deadlines.filter(d=>d.done&&priorityMatches(d,uiPreferences.deadlinePriority('project'))).length});if(isDesktopHost())refineDesktopProject(p);mountChecklistMenu($('#project-deadline-panel>summary'),[$('#project-deadline-priority'),$('#project-show-done-deadlines'),$('#project-deadline-panel [data-show-cancelled-deadlines]')],{before:$('#new-deadline')?.parentElement===$('#project-deadline-panel>summary')?$('#new-deadline'):null});paintCancelledToggles();automationUI?.refreshFolderWarning()}
async function saveNote(){const el=$('#project-note');if(!el||!noteDirty)return true;const version=noteEditVersion,next=clone(state);next.projects.find(p=>p.id===currentProject).note=el.value;const ok=await commit(next,{projectId:currentProject});if(ok&&version===noteEditVersion){noteDirty=false;renderProjectList();setNoteSaveStatus('已自动保存')}else if(!ok)setNoteSaveStatus('保存失败');return ok}
async function leaveDirtyNote(){return flushDrafts()}
function scheduleAutoSave(){clearTimeout(autoSaveTimer);autoSaveTimer=setTimeout(()=>flushDrafts({finishEditing:false}),700)}
async function flushDrafts({finishEditing=true}={}){for(const input of document.querySelectorAll('textarea'))input._markdownLive?.commit({finishEditing});clearTimeout(autoSaveTimer);const images=[...(globalThis.journalPendingNoteImages||[])];if(images.length){await Promise.allSettled(images);for(const input of document.querySelectorAll('textarea'))input._markdownLive?.commit({finishEditing})}if(flushPromise)return flushPromise;flushPromise=(async()=>{while(saving)await new Promise(resolve=>setTimeout(resolve,25));for(let i=0;i<20;i++){if(conflict)return false;if(weeklyUI.isDirty()){if(!await weeklyUI.save())return false}else if(recordDirty&&$('#record-dialog').open){if(!await saveRecordDraft())return false}else if(inspectorDirty){if(!await saveInspector())return false}else if(noteDirty){if(!await saveNote())return false}else return true}scheduleAutoSave();return false})();try{return await flushPromise}finally{flushPromise=null}}
async function saveRecordDraft(){if(!recordDirty)return true;const pid=lastRecordProject,date=lastRecordDate,kind=$('#record-kind').value,hours=kind==='hours'?Number($('#record-hours').value):0;if(!pid||!date||!Number.isFinite(hours)||hours<0||hours>24){toast('小时需介于 0 至 24，填写有效值后会自动保存。',true);recordSaveStatus('尚未保存');return false}const version=recordEditVersion,next=clone(state);try{writeDaily(next,pid,date,kind,hours,$('#record-note').value)}catch(e){toast(e.message,true);recordSaveStatus('尚未保存');return false}const ok=await commit(next,{projectId:pid,date});if(ok&&version===recordEditVersion){recordDirty=false;renderProjectPicker('record',date);recordSaveStatus('已自动保存')}else if(!ok)recordSaveStatus('保存失败');return ok}
async function closeRecord(){if(await flushDrafts()){$('#record-dialog').close();recordDirty=false}}

function renderSettings(){mcpSettings?.refreshProjects();appearanceUI.apply();applySurfaceHighlights();appAliasSettings.render();const f=$('#estimate-form');['tiny','short','medium','long','extended'].forEach((name,i)=>f.elements[name].value=estimates()[KINDS[i]]??'');$('#data-location').textContent='数据位置：'+dataPath}
function renderAll(){refreshMentions();renderReviewDeadlineBadge();renderHistory();if(page==='review')renderReview(false);else{renderFilters();renderStats();}if(page==='projects'&&!noteDirty)renderProjects();renderSettings();if($('#day-dialog').open)renderDayDialog();$('#footer-date').textContent=new Intl.DateTimeFormat('zh-CN',{dateStyle:'long'}).format(new Date())}

const openSyncMerge=setupSyncMerge({prepare:()=>flushDrafts(),afterApply:()=>load(),toast});
function renderSyncCopies(){
 const banner=$('#sync-warning');banner.hidden=!syncCopies.length;
 banner.replaceChildren();
 if(syncCopies.length){const text=document.createElement('span');text.textContent=`检测到 ${syncCopies.length} 个同步副本，尚未合并`;const b=document.createElement('button');b.textContent='查看副本';b.onclick=()=>setPage('settings');banner.append(text,b)}
 $('#sync-copy-panel').hidden=!syncCopies.length;
 $('#sync-copy-list').innerHTML=syncCopies.map((c,i)=>`<div class="sync-copy-row"><strong>${esc(c.name)}</strong><small>${esc(c.modified)} · ${c.valid?c.projects+' 个项目 · '+c.entries+' 条记录':c.kind==='partition'?'分文件同步副本':'副本格式异常或尚未同步完整'}</small><div class="button-row"><button data-copy-export="${i}">导出副本</button><button data-copy-resolve="${i}" data-adopt="false">保留当前并归档</button><button class="primary" data-copy-merge="${i}">查看差异</button>${c.valid?`<button data-copy-resolve="${i}" data-adopt="true">整份替换</button>`:''}</div></div>`).join('');
 $$('[data-copy-merge]').forEach(b=>b.onclick=()=>openSyncMerge(syncCopies[Number(b.dataset.copyMerge)]));
 $$('[data-copy-export]').forEach(b=>b.onclick=async()=>{try{const c=syncCopies[Number(b.dataset.copyExport)],res=await fetch('/api/sync-copy?name='+encodeURIComponent(c.name));if(!res.ok)throw Error('无法读取副本');const blob=await res.blob(),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=c.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}catch(e){toast(e.message,true)}});
 $$('[data-copy-resolve]').forEach(b=>b.onclick=async()=>{const c=syncCopies[Number(b.dataset.copyResolve)],adopt=b.dataset.adopt==='true';if(!await confirmAction(adopt?'采用同步副本':'保留当前版本',adopt?`将用“${c.name}”替换当前主数据。主数据先自动备份，此副本原文也会归档，其他副本不受影响。`:`当前主数据保持不变，“${c.name}”将完整保存在“备份/同步副本”中。`))return;try{const res=await fetch('/api/resolve-copy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:c.name,sourceRevision:c.revision,revision,adopt})});const data=await res.json();if(!res.ok)throw Error(data.error||'处理失败');await load();toast(adopt?'已采用副本，旧主数据已备份':'副本已完整归档')}catch(e){toast(e.message,true)}});
}
$('#day-record').onclick=async()=>{const date=dayDialogDate;$('#day-dialog').close();if(!await leaveInspector())return;focusInspectorDate(date);renderInspector(true)};

function revealInspectorDate({fraction=null,date=inspectorDate}={}){if(mode==='time')return;requestAnimationFrame(()=>{const sc=$('#'+(mode==='month'?'month-calendar':'year-calendar')),cell=sc.querySelector('[data-date="'+date+'"]');if(!cell)return;if(mode==='month'&&fraction!==null){const viewport=sc.getBoundingClientRect(),row=(cell.closest('.month-day-wrap')||cell).getBoundingClientRect();const before=sc.scrollTop;sc.scrollTop+=row.top+row.height/2-viewport.top-sc.clientHeight*fraction;monthPositionDate=sc.scrollTop!==before?date:null;rememberView()}else cell.scrollIntoView({block:'nearest',inline:'nearest'})})}

async function setPage(next,prepare){timeReview?.hideTip();if(automationUI&&!await automationUI.flush())return;if(!await leaveInspector()||!await leaveDirtyNote())return;finishCalendarGesture(true);prepare?.();if(next!=='review'){batch=false;selected.clear();anchor=null}page=next;['review','projects','settings','auto'].forEach(name=>{$('#page-'+name).hidden=name!==page});
$$('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));if(page==='projects')renderProjects();if(page==='settings')renderSettings();if(page==='review'){renderReview(true);if(isDesktopHost())revealInspectorDate()}await automationUI?.pageChanged(page);rememberView();return true}
function loadRecordForm(){reportForegroundProject();const p=$('#record-project').value,date=$('#record-date').value,e=otherEntry(state,p,date);$('#record-kind').value=e?.kind||'none';$('#record-hours').value=e?.kind==='none'||!e?'':e.hours;$('#record-note').value=e?.note||'';refreshMarkdownEditors($('#record-dialog'),{reset:true});syncDuration('record');recordSaveStatus(e?'已保存':'自动保存');renderProjectPicker('record',date);$('#delete-record').hidden=!state.entries.some(x=>x.projectId===p&&x.date===date);$('#delete-record').textContent=appliedHours(state,p,date)?'清除其他已记与备注':'删除当日记录';const others=state.entries.filter(e=>e.date===date&&e.projectId!==p);$('#day-other-projects').innerHTML=(others.length?'<span class=other-projects-label>当天其他项目 · 点击切换编辑</span>':'')+others.map(e=>`<button type="button" data-day-project="${e.projectId}">${esc(projectLabel(project(e.projectId)))} · ${esc(entryLabel(e))}</button>`).join('');$$('#day-other-projects [data-day-project]').forEach(b=>b.onclick=()=>switchRecordProject(b.dataset.dayProject));lastRecordProject=p;lastRecordDate=date;recordDirty=false}
async function switchRecordProject(id){if(!await flushDrafts())return;$('#record-project').value=id;loadRecordForm()}
async function openRecord(date=today,id=null){if(!await leaveInspector()||!await leaveDirtyNote())return;if(!state.projects.length){toast('先新建一个项目，再记录投入。');await setPage('projects');openProject();return}$('#record-project').innerHTML=projectOptions();$('#record-project').value=id||(filterIds.size===1?[...filterIds][0]:currentProject)||state.projects[0].id;$('#record-date').value=date;loadRecordForm();$('#record-dialog').showModal();syncDuration('record')}
function openProject(p=null){$('#project-id').value=p?.id||'';$('#project-name').value=p?.name||'';$('#project-group').value=projectGroup(p);mountGroupInput($('#project-group'),projectGroups(state.projects,state.settings.projectGroups||[]).filter(Boolean));$('#project-color').value=p?.color||'#87AB97';$('#project-dialog-title').textContent=p?'编辑项目':'新建项目';renderPalette();$('#project-dialog').showModal()}
// An input exposes its text baseline through its flex sibling. Align the visible glyphs.
function alignDeadlineTitle(){
 const input=$('#deadline-name'),check=$('#deadline-done'),baseline=$('.deadline-title-baseline');
 if(!$('#deadline-dialog').open)return;
 const style=getComputedStyle(input),canvas=document.createElement('canvas').getContext('2d');if(!canvas)return;
 canvas.font=[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
 const ink=canvas.measureText(input.value||input.placeholder);
 check.style.transform='none';
 const box=check.getBoundingClientRect(),center=baseline.getBoundingClientRect().top+(ink.actualBoundingBoxDescent-ink.actualBoundingBoxAscent)/2;
 check.style.transform=`translateY(${Math.round((center-box.top-box.height/2)*2)/2}px)`;
}
$('#deadline-name').addEventListener('input',alignDeadlineTitle);
window.addEventListener('resize',alignDeadlineTitle);
document.fonts?.ready.then(alignDeadlineTitle);
async function openDeadline(pid,id=null,{quickTask=false,defaultDate=quickTask&&page==='review'&&!selectedWeek?inspectorDate:today}={}){
 if(!await leaveDirtyNote())return;
 const dialog=$('#deadline-dialog'),d=project(pid)?.deadlines?.find(d=>d.id===id);
 deadlineProject=pid;
 dialog.dataset.quickTask=String(quickTask);
 dialog.setAttribute('aria-label',quickTask?'添加待办':'编辑截止节点');
 $('#deadline-project-field').hidden=!quickTask;
 const select=$('#deadline-project');
 select.innerHTML='<option value="">请选择项目</option>'+projectOptions();
 select.disabled=!quickTask;
 select.value=pid||'';
 $('#deadline-id').value=d?.id||'';
 $('#deadline-name').value=d?.name||'';
 $('#deadline-name').placeholder=quickTask?'要做什么？':'为节点起个名字';
 $('#deadline-date').value=d?.date||defaultDate;
 paintDeadlineDate();
 $('#deadline-priority').value=d?.priority||(quickTask?'低':'中');
 paintDeadlinePriority();
 if(quickTask){
  mountProjectSelect(select,orderedProjects(),{groups:state.settings.projectGroups||[]});
  select._projectPicker.inert=false;
 }
 $('#deadline-done').checked=d?.done||false;
 $('#deadline-status').value=d?deadlineStatus(d):'pending';
 $('#deadline-completed-date').value=d?.completedDate||'';
 $('#deadline-completed-date').max=today;
 $('#deadline-cancel-reason').value=d?.cancelReason||'';
 paintDeadlineOutcome();
 $('#deadline-note').value=d?.note||'';
 renderDesktopSaveStatus($('#deadline-note-status'),d?'已保存':'尚未保存');
 $('#save-deadline').textContent=quickTask?'保存待办':'保存节点';
 $('#save-deadline').disabled=quickTask&&!project(pid);
 refreshMarkdownEditors(dialog,{reset:true});
 deadlineSavedSnapshot=d?deadlineDraftSnapshot():'';paintDeadlineSaveState();
 $('#delete-deadline').hidden=!d;
 $('#deadline-form .dialog-actions .close-dialog').textContent=d?'关闭':'取消';
 dialog.showModal();
 alignDeadlineTitle();
}
function paintDeadlineOutcome(){
 const status=$('#deadline-status').value;
 $$('#deadline-status-options [data-task-status]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.taskStatus===status)));
 $('#deadline-done').checked=status==='done';
 $('#deadline-completed-field').hidden=status!=='done';
 $('#deadline-completed-date').required=false;
 $('#deadline-cancel-field').hidden=status!=='cancelled';
 $('#deadline-completed-hint').textContent=$('#deadline-completed-date').value?'':'此前未记录完成日期，可在这里补填';
}
$('#deadline-status-options').onclick=event=>{
 const button=event.target.closest('[data-task-status]');if(!button)return;
 $('#deadline-status').value=button.dataset.taskStatus;
 $('#deadline-status').dispatchEvent(new Event('change',{bubbles:true}));
};
$('#deadline-status').onchange=()=>{
 if($('#deadline-status').value==='done'&&!$('#deadline-done').checked)$('#deadline-completed-date').value=today;
 paintDeadlineOutcome();
};
$('#deadline-done').onchange=()=>{
 $('#deadline-status').value=$('#deadline-done').checked?'done':'pending';
 if($('#deadline-done').checked)$('#deadline-completed-date').value=today;
 paintDeadlineOutcome();
};
$('#inspector-add-task').onclick=async()=>{
 if(!await leaveInspector())return;
 await openDeadline(inspectorProject,null,{quickTask:true});
};
$('#quick-add-task').onclick=async()=>{
 if(!await leaveInspector())return;
 await openDeadline(null,null,{quickTask:true});
};
function paintDeadlineDate(){
 const input=$('#deadline-date'),hint=$('#deadline-date-hint');
 hint.textContent=input.validity.valid?relativeDateLabel(input.value,today):'';
}
$('#deadline-date').addEventListener('input',paintDeadlineDate);
$('#deadline-date').addEventListener('change',paintDeadlineDate);
function paintDeadlinePriority(){
 $$('#deadline-priority-options button').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.priority===$('#deadline-priority').value)));
}
$('#deadline-priority-options').onclick=event=>{
 const button=event.target.closest('[data-priority]');
 if(!button)return;
 $('#deadline-priority').value=button.dataset.priority;
 paintDeadlinePriority();
};
$('#deadline-priority').onchange=paintDeadlinePriority;
$('#deadline-project').onchange=event=>{
 deadlineProject=event.target.value||null;
 $('#save-deadline').disabled=!project(deadlineProject);
};
async function selectDate(date,event){if(event.ctrlKey||event.metaKey||event.shiftKey||batch){batch=true;if(event.shiftKey&&anchor){try{dateRange(anchor,date).forEach(d=>selected.add(d))}catch(e){toast(e.message,true)}}else{selected.has(date)?selected.delete(date):selected.add(date);anchor=date}renderBatch()}else if(mode==='month'||mode==='year'){if(!await leaveInspector())return;focusInspectorDate(date);renderInspector(true)}else await openRecord(date)}
function hideTooltip(){$('#tooltip').hidden=true}
// Interactions are delegated so selection and saved edits can refresh the calendars safely.
$('.calendar-surface').addEventListener('click',async e=>{if(performance.now()<suppressCalendarClickUntil){suppressCalendarClickUntil=0;e.preventDefault();return}const more=e.target.closest('.month-detail-more');if(more){toggleMonthDayDetails(more);return}const week=e.target.closest('[data-open-week]');if(week){await openWeek(week.dataset.openWeek);return}const part=e.target.closest('[data-day-project]');if(part&&!batch&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey){if(!await leaveInspector())return;focusInspectorDate(part.dataset.projectDate);inspectorProject=part.dataset.dayProject;renderInspector(true);return}const ddl=e.target.closest('[data-open-day-ddl]');if(ddl){if(!await leaveInspector())return;focusInspectorDate(ddl.dataset.openDayDdl);renderInspector(true);return}const b=(e.target.closest('[data-date]')||e.target.closest('.month-day-wrap')?.querySelector('[data-date]'));if(b)selectDate(b.dataset.date,e)});
function toggleMonthDayDetails(button){
 if(batch)return;
 hideTooltip();
 const expand=button.getAttribute('aria-expanded')!=='true';
 const week=button.closest('.month-week');
 const open=week.querySelector('.month-detail-more[aria-expanded="true"]');
 if(open)setMonthDetailExpanded(open,false);
 if(expand)setMonthDetailExpanded(button,true);
 if(open){
  // WebKit can keep a stretched grid row at its previous height after its contents shrink.
  const id=button.getAttribute('aria-controls'),focused=document.activeElement===button;
  const replacement=week.cloneNode(true);
  week.replaceWith(replacement);
  button=replacement.querySelector(`[aria-controls="${id}"]`);
  if(focused)button.focus({preventScroll:true});
 }
 const calendar=$('#month-calendar');
 const above=calendar.getBoundingClientRect().top-button.getBoundingClientRect().top;
 if(above>0)calendar.scrollTop-=above+4;
}
function setMonthDetailExpanded(button,expanded){
 const id=button.getAttribute('aria-controls');
 if(expanded)expandedMonthGroups.add(id);
 else expandedMonthGroups.delete(id);
 button.setAttribute('aria-expanded',String(expanded));
 button.setAttribute('aria-label',button.getAttribute('aria-label').replace(expanded?'展开':'收起',expanded?'收起':'展开'));
 document.getElementById(id).hidden=!expanded;
}
function tooltipHTML(date,target){
 const day=dayInfo(date),d=parseDate(date);
 let entries=day.entries,ddls=dayDeadlines(date),m=day.m;
 if(target.dataset.dayTotal){entries=reviewEntries().filter(e=>e.date===date);m=summarize(entries,estimates());ddls=[];}else if(target.dataset.monthDeadline){
  if(target.dataset.taskCompletion==='true')ddls=completionsOnDate(state.projects,date);
  ddls=ddls.filter(({p,d})=>p.id===target.dataset.deadlineProject&&d.id===target.dataset.monthDeadline);
  entries=[];
 }else if(target.dataset.dayProject){
  entries=entries.filter(e=>e.projectId===target.dataset.dayProject);
  m=summarize(entries,estimates());
  ddls=[];
 }
 const heading=`<div class="tooltip-heading"><strong>${d.getMonth()+1}月${d.getDate()}日</strong><span>${d.getFullYear()} · ${new Intl.DateTimeFormat('zh-CN',{weekday:'short'}).format(d)}</span>${entries.length?`<b>${fmt(m.total)}h${m.estimated?' ≈':''}</b>`:''}</div>`;
 const deadlines=ddls.length?`<div class="tooltip-group"><span class="tooltip-label">截止节点</span>${ddls.slice(0,6).map(({p,d})=>`<div class="tooltip-ddl ${d.done?'done':''}"><i></i><div><strong>${esc(d.name)}</strong><small>${esc(p.name)}${deadlineClosed(d)?' · '+esc(deadlineResultText(d)):''}</small>${d.note?`<div class="ddl-note markdown-body"><span class="ddl-note-prefix">备注：</span>${renderMarkdown(d.note)}</div>`:''}</div><span>${d.cancelled?'已取消':d.done?'完成':esc(d.priority)}</span></div>`).join('')}${ddls.length>6?`<small>另 ${ddls.length-6} 个节点</small>`:''}</div>`:'';
 const work=entries.length?`<div class="tooltip-group"><span class="tooltip-label">当日投入</span>${entries.slice(0,6).map(e=>`<div class="tooltip-entry"><div class="tooltip-entry-heading"><i class="project-dot" style="--project-color:${esc(project(e.projectId)?.color)}"></i><strong>${esc(projectLabel(project(e.projectId)))}</strong><span>${esc(entryLabel(e))}</span></div>${e.note?`<div class="markdown-body tooltip-note">${renderMarkdown(e.note)}</div>`:''}</div>`).join('')}</div>`:'';
 return heading+deadlines+work+(deadlines||work?'':'<p class="tooltip-empty">还没有记录</p>');
}
function showTooltipFor(el){
 if(batch||calendarGesture)return;
 const date=el.dataset.dayTotal||el.dataset.projectDate||el.dataset.openDayDdl||el.dataset.date;
 const t=$('#tooltip');
 t.innerHTML=tooltipHTML(date,el);
 t.hidden=false;
 const r=el.getBoundingClientRect();
 t.style.left=Math.max(8,Math.min(r.left,innerWidth-t.offsetWidth-8))+'px';
 t.style.top=Math.max(8,Math.min(innerHeight-t.offsetHeight-8,r.top>t.offsetHeight+12?r.top-t.offsetHeight-8:r.bottom+(mode==='year'?36:8)))+'px';
}
const dayTotalTip=$('#inspector-day-total');
dayTotalTip.addEventListener('pointerenter',()=>showTooltipFor(dayTotalTip));
dayTotalTip.addEventListener('pointerleave',hideTooltip);
dayTotalTip.addEventListener('focus',()=>showTooltipFor(dayTotalTip));
dayTotalTip.addEventListener('blur',hideTooltip);
const calendarTooltipTarget='[data-date],[data-open-day-ddl],[data-project-date]';
const calendarSurface=$('.calendar-surface');
calendarSurface.addEventListener('pointerover',e=>{
 const target=e.target.closest(calendarTooltipTarget);
 if(target&&!target.contains(e.relatedTarget))showTooltipFor(target);
});
calendarSurface.addEventListener('pointerout',e=>{
 const target=e.target.closest(calendarTooltipTarget);
 if(target&&!target.contains(e.relatedTarget))hideTooltip();
});
calendarSurface.addEventListener('focusin',e=>{
 const target=e.target.closest(calendarTooltipTarget);
 if(target?.matches(':focus-visible'))showTooltipFor(target);
});
calendarSurface.addEventListener('focusout',hideTooltip);

yearWeekHover=setupYearWeekHover({calendar:$('#year-calendar'),getMode:()=>mode,isBusy:()=>batch||!!calendarGesture,onOpen:date=>openWeek(date,true),getTitle:date=>state?.weekly?.[date]?.title?.trim()||'写周记',weekStart});

const yearWeekRange=setupYearWeekRange({
 calendar:$('#year-calendar'),getWeeks:yearRangeWeeks,getRange:()=>selectedYearRange,onChange:setYearRange,
 onFinish:()=>{if(selectedYearRange){$('#distribution-panel').open=true;}}
});
$('#year-calendar').setAttribute('tabindex','0');
$('#year-calendar').setAttribute('aria-label','左右连续滚动的年度热力图');
$('#year-calendar').addEventListener('wheel',e=>{if(mode!=='year'||e.ctrlKey||Math.abs(e.deltaX)>=Math.abs(e.deltaY))return;e.preventDefault();$('#year-calendar').scrollLeft+=e.deltaY*(e.deltaMode===1?18:1)},{passive:false});
$('#year-calendar').addEventListener('keydown',e=>{if(e.target!==$('#year-calendar'))return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();$('#year-calendar').scrollLeft+=e.key==='ArrowLeft'?-126:126}});
$('#year-calendar').addEventListener('scroll',()=>{
 hideTooltip();if(yearRebuilding||mode!=='year'||page!=='review'||!$('#year-calendar').clientWidth)return;
 clearTimeout(yearScrollTimer);yearScrollTimer=setTimeout(()=>{
  if(page!=='review'||mode!=='year')return;
  const sc=$('#year-calendar'),column=Math.floor((sc.scrollLeft+Math.min(sc.clientWidth,52*HEAT_PITCH)/2-32)/HEAT_PITCH),focus=yearCells[Math.max(0,Math.min(yearCells.length-1,column*7+3))];
  if(focus&&focus.year!==viewYear&&focus.year>=1900&&focus.year<=2200){viewYear=focus.year;viewMonth=`${viewYear}-${viewMonth.slice(5)}`;$('#year-input').value=viewYear;$('#calendar-title').textContent=`${viewYear} 年投入`;renderStats()}
  if(sc.scrollLeft<120&&yearBounds[0]>1900){const previousFirst=yearCells.find(c=>c.inRange).date,oldLeft=sc.scrollLeft;yearBounds[0]=Math.max(1900,yearBounds[0]-2);renderYear(false);const shift=Math.floor(yearCells.findIndex(c=>c.date===previousFirst)/7)*HEAT_PITCH;sc.scrollLeft=oldLeft+shift}
  else if(sc.scrollWidth-sc.clientWidth-sc.scrollLeft<180&&yearBounds[1]<2200){yearBounds[1]=Math.min(2200,yearBounds[1]+2);renderYear(false)}
 },90);
});

$('#month-calendar').addEventListener('scroll',()=>{hideTooltip();if(monthRebuilding||mode!=='month'||page!=='review'||!$('#month-calendar').clientWidth)return;clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>{if(page!=='review'||mode!=='month')return;const sc=$('#month-calendar'),top=sc.getBoundingClientRect().top;let visible=$$('.month-week').find(el=>el.getBoundingClientRect().bottom>top+75);if(visible){const key=monthPositionDate?.slice(0,7)||visible.dataset.month;monthPositionDate=null;if(key!==viewMonth){viewMonth=key;$('#month-input').value=key;$('#calendar-title').textContent=`${key.slice(0,4)} 年 ${Number(key.slice(5))} 月 · 连续月历`;renderStats()}}if(sc.scrollTop<250&&shiftedMonth(monthBase,monthOffsets[0])>'1900-01'){const before=sc.scrollHeight;monthOffsets[0]-=3;renderMonths(false);sc.scrollTop+=sc.scrollHeight-before}else if(sc.scrollHeight-sc.clientHeight-sc.scrollTop<400&&shiftedMonth(monthBase,monthOffsets[1])<'2200-12'){monthOffsets[1]+=3;renderMonths(false)}},100)});
async function changeMode(next){if(!await leaveInspector())return;finishCalendarGesture(true);if(next==='time'||mode==='time')$('main').scrollTop=0;mode=next;selectedYearRange=null;selected.clear();anchor=null;viewYear=Number(viewMonth.slice(0,4));renderReview(true)}
$('#mode-time').onclick=()=>changeMode('time');$('#mode-year').onclick=()=>changeMode('year');$('#mode-month').onclick=()=>changeMode('month');function shiftPeriod(n){selectedYearRange=null;selected.clear();anchor=null;if(mode==='year'){viewYear=Math.max(1900,Math.min(2200,viewYear+n));viewMonth=`${viewYear}-${viewMonth.slice(5)}`}else{viewMonth=shiftedMonth(viewMonth,n);if(viewMonth<'1900-01')viewMonth='1900-01';if(viewMonth>'2200-12')viewMonth='2200-12'}renderReview(true)}$('#period-prev').onclick=()=>shiftPeriod(-1);$('#period-next').onclick=()=>shiftPeriod(1);$('#period-week').onclick=async()=>{
 const date=dateKey(new Date());
 await openWeek(date,true);
 if(mode==='month'&&selectedWeek===weekStart(date))revealInspectorDate({date,fraction:0.5});
};
$('#period-today').onclick=async()=>{if(!await leaveInspector())return;batch=false;selected.clear();anchor=null;const date=dateKey(new Date());focusInspectorDate(date);viewYear=Number(date.slice(0,4));viewMonth=date.slice(0,7);renderReview(true);revealInspectorDate({fraction:mode==='month'?2/3:null})};$('#year-input').onchange=()=>{const v=Number($('#year-input').value);if(!Number.isInteger(v)||v<1900||v>2200){$('#year-input').value=viewYear;return}selectedYearRange=null;viewYear=v;viewMonth=`${v}-${viewMonth.slice(5)}`;renderReview(true)};$('#month-input').onchange=()=>{if(!$('#month-input').value)return;viewMonth=$('#month-input').value;renderReview(true)};
for(const s of ['#range-start','#range-end'])$(s).onchange=()=>{if($('#range-start').value&&$('#range-end').value&&$('#range-start').value>$('#range-end').value){toast('开始日期应早于结束日期。',true);return}renderReview(false)};$('#clear-range').onclick=()=>{$('#range-start').value='';$('#range-end').value='';renderReview(false)};
async function toggleBatch(){if(!await flushDrafts())return;finishCalendarGesture(true);batch=!batch;if(!batch){selected.clear();anchor=null}renderBatch();hideTooltip()}
document.addEventListener('click',e=>{if(e.target.closest('#batch-toggle'))toggleBatch()});
$('#selection-clear').onclick=()=>{finishCalendarGesture(true);batch=false;selected.clear();anchor=null;renderBatch()};['#batch-project','#batch-operation','#batch-kind'].forEach(s=>$(s).onchange=renderBatch);$('#batch-note').oninput=refreshBatchSelection;
function batchPreviewHTML(args,next,existing){const rows=args.dates.map(date=>{const old=state.entries.find(e=>e.projectId===args.projectId&&e.date===date),after=next.entries.find(e=>e.projectId===args.projectId&&e.date===date);return `<div class="batch-preview-row"><time>${date.slice(5).replace('-',' / ')}</time><span>${esc(old?entryLabel(old):'无记录')}</span><i>→</i><strong>${esc(after?entryLabel(after):'清除')}</strong></div>`}).join('');const value=args.operation==='note'?'追加任务':args.operation==='add'?`+${fmt(args.hours)} h`:args.kind==='hours'?`${fmt(args.hours)} h`:args.kind==='none'?'清除时长':args.kind;return `<div class="batch-preview-project"><i class="project-dot" style="--project-color:${esc(project(args.projectId).color)}"></i>${esc(projectLabel(project(args.projectId)))}</div><div class="batch-preview-hero"><strong>${esc(value)}</strong><span>${args.operation==='add'?'其他已记每天增加':args.operation==='note'?'保留原时长':'其他已记每天设为'}</span><b>${args.dates.length}<small> 天</small></b></div>${args.note.trim()?`<div class="batch-preview-task"><small>追加任务</small><div class="markdown-body">${renderMarkdown(args.note.trim())}</div></div>`:''}<div class="batch-preview-summary"><span>新增 <b>${args.dates.length-existing}</b> 天</span><span>更新 <b>${existing}</b> 天</span><span>时间线与原备注保留</span></div><div class="batch-preview-dates" aria-label="逐日总计变化">${rows}</div>`}
async function applyBatchSelection(){if(!selected.size)return;if(!await leaveInspector())return;try{const args={dates:[...selected].sort(),projectId:$('#batch-project').value,operation:$('#batch-operation').value,kind:$('#batch-kind').value,hours:Number($('#batch-hours').value),note:$('#batch-note').value},next=applyBatch(state,args),existing=state.entries.filter(e=>e.projectId===args.projectId&&selected.has(e.date)).length;if(await confirmAction('确认批量应用','',batchPreviewHTML(args,next,existing))){if(await commit(next)){selected.clear();anchor=null;renderBatch();toast(`已更新 ${args.dates.length} 天`)}}}catch(e){toast(e.message,true)}}
$('#batch-apply').onclick=()=>applyBatchSelection();
$$('[data-page]').forEach(b=>b.onclick=async()=>{await setPage(b.dataset.page);$('.sidebar-more').open=false});$('.brand').onclick=e=>{e.preventDefault();setPage('review')};$('#new-project').onclick=async()=>{if(await leaveDirtyNote())openProject()};$('#show-done-deadlines').onclick=e=>{e.preventDefault();e.stopPropagation();const b=e.currentTarget,active=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(active));b.classList.toggle('active',active);uiPreferences.setFlag('reviewDone',active);renderUpcoming()};
$('#include-completed-projects').onclick=e=>{e.preventDefault();e.stopPropagation();const button=e.currentTarget,active=button.getAttribute('aria-pressed')!=='true';button.setAttribute('aria-pressed',String(active));button.classList.toggle('active',active);uiPreferences.setFlag('reviewCompletedProjects',active);renderUpcoming()};
document.addEventListener('click',async e=>{const edit=e.target.closest('[data-edit-deadline]');if(edit){if(edit.closest('#month-inspector')&&!await leaveInspector())return;$('#day-dialog').close();openDeadline(edit.dataset.projectId,edit.dataset.editDeadline);}const check=e.target.closest('[data-deadline-check]');if(check){if(check.closest('#month-inspector')&&!await leaveInspector()){check.checked=!check.checked;return}if(!await leaveDirtyNote()){check.checked=!check.checked;return}const next=clone(state);setDeadlineStatus(next.projects.find(p=>p.id===check.dataset.projectId).deadlines.find(d=>d.id===check.dataset.deadlineCheck),check.checked?'done':'pending',today);if(!await commit(next))check.checked=!check.checked;
 else if(check.checked){
  const id=CSS.escape(check.dataset.deadlineCheck);
  for(const box of document.querySelectorAll(`[data-deadline-check="${id}"][data-project-id="${CSS.escape(check.dataset.projectId)}"]:checked`)){
   box.parentElement.classList.add('just-checked');
  }
 }
}});
$$('.close-dialog').forEach(b=>b.onclick=async()=>{const d=b.closest('dialog');if(d.id==='record-dialog'){await closeRecord();return}if(d.id==='deadline-dialog'&&!await flushDeadlineDraft())return;d.close()});
$('#record-dialog').addEventListener('cancel',e=>{e.preventDefault();closeRecord()});
$('#record-dialog').addEventListener('click',e=>{if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeRecord()});
$('#record-form').addEventListener('input',e=>{if(['record-note','record-hours','record-kind'].includes(e.target.id)){recordDirty=true;recordEditVersion++;recordSaveStatus('保存中…');scheduleAutoSave()}});$('#record-kind').onchange=()=>{syncDuration('record');recordDirty=true;recordEditVersion++;scheduleAutoSave()};let lastRecordProject='',lastRecordDate='';
$('#record-project').onchange=async()=>{const pid=$('#record-project').value;if(!await flushDrafts()){$('#record-project').value=lastRecordProject;renderProjectPicker('record',lastRecordDate);return}$('#record-project').value=pid;loadRecordForm()};
$('#record-date').onchange=async()=>{const date=$('#record-date').value;if(!date||!await flushDrafts()){$('#record-date').value=lastRecordDate;return}$('#record-date').value=date;loadRecordForm()};
$('#record-form').onsubmit=async e=>{e.preventDefault();await closeRecord()};

$('#delete-record').onclick=async()=>{const pid=$('#record-project').value,date=$('#record-date').value,hasTimeline=appliedHours(state,pid,date)>0;if(!await confirmAction(hasTimeline?'清除其他已记与备注':'删除当日记录',hasTimeline?'清除其他已记时间和当日备注，已计入的时间线会保留。':'将删除这个项目当天的时长和备注，删除前自动备份。'))return;const next=clone(state);writeDaily(next,pid,date,'none',0,'');if(await commit(next)){recordDirty=false;$('#record-dialog').close();deletionToast(hasTimeline?'已清除其他已记与备注':'已删除当日记录')}};
$('#project-form').onsubmit=async e=>{e.preventDefault();const next=clone(state),id=$('#project-id').value||uid(),name=$('#project-name').value.trim(),color=$('#project-color').value;if(!name)return;let p=next.projects.find(p=>p.id===id);if(!p){p={id,note:'',completed:false,deadlines:[]};next.projects.push(p)}const group=$('#project-group').value.trim();Object.assign(p,{name,color,group});if(group&&!next.settings.projectGroups?.includes(group))next.settings.projectGroups=[...(next.settings.projectGroups||[]),group];currentProject=id;if(await commit(next)){$('#project-dialog').close();await setPage('projects')}};
let deadlineSavedSnapshot='',deadlineSaveTimer=null,deadlineSavePromise=null;
function deadlineDraftSnapshot(){
 const fields=['deadline-project','deadline-name','deadline-date','deadline-priority','deadline-note','deadline-status','deadline-completed-date','deadline-cancel-reason'];
 return JSON.stringify(fields.map(id=>$('#'+id).value.trim()));
}
function deadlineDraftDirty(){return $('#deadline-dialog').open&&!!$('#deadline-id').value&&deadlineDraftSnapshot()!==deadlineSavedSnapshot}
function paintDeadlineSaveState(){
 const clean=deadlineSavedSnapshot&&deadlineDraftSnapshot()===deadlineSavedSnapshot;
 renderDesktopSaveStatus($('#deadline-note-status'),clean?'已保存':deadlineSavePromise||deadlineSaveTimer?'正在保存':'尚未保存');
}
function scheduleDeadlineSave(){
 clearTimeout(deadlineSaveTimer);deadlineSaveTimer=null;
 if(deadlineDraftDirty()&&$('#deadline-form').checkValidity())deadlineSaveTimer=setTimeout(()=>{deadlineSaveTimer=null;void saveDeadline(false)},600);
 paintDeadlineSaveState();
}
async function flushDeadlineDraft(){
 $('#deadline-note')._markdownLive?.commit({finishEditing:false});
 clearTimeout(deadlineSaveTimer);deadlineSaveTimer=null;
 if(deadlineSavePromise&&!await deadlineSavePromise)return false;
 if(!deadlineDraftDirty())return true;
 return saveDeadline(false);
}
async function saveDeadline(close=true){
 $('#deadline-note')._markdownLive?.commit({finishEditing:false});
 clearTimeout(deadlineSaveTimer);deadlineSaveTimer=null;
 if(deadlineSavePromise){if(!await deadlineSavePromise)return false;if(!deadlineDraftDirty()){if(close)$('#deadline-dialog').close();return true}}
 clearTimeout(deadlineSaveTimer);deadlineSaveTimer=null;
 if($('#deadline-id').value&&!deadlineDraftDirty()){paintDeadlineSaveState();if(close)$('#deadline-dialog').close();return true}
 const task=saveDeadlineNow(false);deadlineSavePromise=task;
 let ok;try{ok=await task}finally{if(deadlineSavePromise===task)deadlineSavePromise=null}
 if(!ok){if(project(deadlineProject)&&$('#deadline-form').checkValidity())renderDesktopSaveStatus($('#deadline-note-status'),'\u4fdd\u5b58\u5931\u8d25');else paintDeadlineSaveState()}
 if(ok&&deadlineDraftDirty()){if(close)return saveDeadline(true);scheduleDeadlineSave()}
 else if(ok&&close)$('#deadline-dialog').close();
 return ok;
}
async function saveDeadlineNow(close=true){$('#deadline-note')._markdownLive?.commit({finishEditing:false});if(!project(deadlineProject)){toast('请选择待办所属项目');$('#deadline-project')._projectPicker?.querySelector('summary').focus();return false}if(!$('#deadline-form').reportValidity())return false;if(!await flushDrafts({finishEditing:false}))return false;const next=clone(state),p=next.projects.find(p=>p.id===deadlineProject),id=$('#deadline-id').value||uid();if(!p)return false;p.deadlines??=[];let d=p.deadlines.find(d=>d.id===id);if(!d){d={id};p.deadlines.push(d)}Object.assign(d,{name:$('#deadline-name').value.trim(),date:$('#deadline-date').value,priority:$('#deadline-priority').value,note:$('#deadline-note').value.trim()});setDeadlineStatus(d,$('#deadline-status').value,$('#deadline-completed-date').value);if(d.cancelled)d.cancelReason=$('#deadline-cancel-reason').value.trim();renderDesktopSaveStatus($('#deadline-note-status'),'正在保存');const submitted=deadlineDraftSnapshot();const ok=await commit(next);if(ok){deadlineSavedSnapshot=submitted;paintDeadlineSaveState()}else renderDesktopSaveStatus($('#deadline-note-status'),'\u4fdd\u5b58\u5931\u8d25');if(ok){$('#deadline-id').value=id;$('#delete-deadline').hidden=false;$('#deadline-project').disabled=true;if($('#deadline-project')._projectPicker)$('#deadline-project')._projectPicker.inert=true;if(close)$('#deadline-dialog').close()}return ok}
$('#deadline-form').addEventListener('input',scheduleDeadlineSave);
$('#deadline-form').addEventListener('change',scheduleDeadlineSave);
$('#deadline-form').addEventListener('click',e=>{if(e.target.closest('[data-priority],[data-task-status]'))scheduleDeadlineSave()});
$('#deadline-dialog').addEventListener('cancel',e=>{if(deadlineDraftDirty()||deadlineSavePromise){e.preventDefault();void flushDeadlineDraft().then(ok=>{if(ok)$('#deadline-dialog').close()})}});
$('#deadline-dialog').addEventListener('close',()=>{clearTimeout(deadlineSaveTimer);deadlineSaveTimer=null});
$('#deadline-form').onsubmit=async e=>{e.preventDefault();await saveDeadline()};$('#delete-deadline').onclick=async()=>{if(!await confirmAction('删除截止节点','删除这个节点？每日时间记录不受影响。'))return;clearTimeout(deadlineSaveTimer);deadlineSaveTimer=null;if(deadlineSavePromise&&!await deadlineSavePromise)return;const next=clone(state);const p=next.projects.find(p=>p.id===deadlineProject);p.deadlines=p.deadlines.filter(d=>d.id!==$('#deadline-id').value);if(await commit(next)){$('#deadline-dialog').close();deletionToast('已删除截止节点')}};
let restoredView={};
const viewMemory=createViewMemory(()=>({version:2,work:{recent:workMemory.recent,notes:workMemory.notes,opened:Object.fromEntries(Object.entries(workMemory.opened).sort((a,b)=>b[1]-a[1]).slice(0,250))},ui:uiPreferences.snapshot(),page,mode,weeklyDate:weeklyUI.getView(),weeklySelected:!!selectedWeek,viewYear,viewMonth,date:inspectorDate,currentProject,inspectorProject,inspectorTab,totalUnit,reviewDeselected,inspectedExplicit,filterIds:[...filterIds],rangeStart:$('#range-start').value,rangeEnd:$('#range-end').value,timeReview:timeReviewOptions,scroll:{main:$('main').scrollTop,year:$('#year-calendar').scrollLeft,month:$('#month-calendar').scrollTop},timeline:automationUI?.getView()||restoredView.timeline||{}}));
const scrollTargets=['main','#project-detail','.settings-sections','#month-inspector','#year-calendar','#month-calendar','.dt-scroll','#project-detail .markdown-live','#month-inspector .markdown-live:not([hidden])','#weekly-workspace .markdown-live','#inspector-note'];
function locationSnapshot(){
 // On desktop the timeline adopts the inspector date asynchronously on page entry.
 const timelineDate=page==='auto'?(isDesktopHost()?inspectorDate:automationUI?.getView().date):null;
 const rangeStart=$('#range-start').value,rangeEnd=$('#range-end').value;
 const position=page==='review'?[mode,mode==='time'?[timeReviewOptions.start,timeReviewOptions.end]:mode==='month'?viewMonth:viewYear,selectedYearRange,selectedWeek,inspectorDate,inspectorProject,inspectorTab,reviewDeselected,rangeStart,rangeEnd,[...filterIds]]:page==='projects'?currentProject:timelineDate;
 const scroll=scrollTargets.map(key=>{const el=$(key);return el?[el.scrollLeft,el.scrollTop]:null});
 return {key:JSON.stringify([page,position]),page,mode,viewMonth,viewYear,currentProject,inspectorDate,inspectorProject,inspectorTab,reviewDeselected,inspectedExplicit,selectedWeek,selectedYearRange,timelineDate,rangeStart,rangeEnd,filters:[...filterIds],time:{...timeReviewOptions},scroll,yearBounds:[...yearBounds],monthBase,monthOffsets:[...monthOffsets]};
}
const frameDone=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const navigation=createNavigation(locationSnapshot,scrollTargets,async saved=>{
 closeIndex();
 const ok=await setPage(saved.page,()=>{
  batch=false;selected.clear();anchor=null;
  if(saved.page==='projects')currentProject=project(saved.currentProject)?.id||null;
  if(saved.page==='auto'&&saved.timelineDate)focusInspectorDate(saved.timelineDate);
  if(saved.page!=='review')return;
  ({mode,viewMonth,viewYear,inspectorDate,inspectorProject,inspectorTab,reviewDeselected,inspectedExplicit,selectedWeek,selectedYearRange}=saved);
  weeklyUI.restore(selectedWeek);timeReviewOptions={...saved.time};
  filterIds=new Set(saved.filters.filter(id=>project(id)));
  $('#range-start').value=saved.rangeStart;$('#range-end').value=saved.rangeEnd;
 });
 if(!ok)return false;
 if(page==='auto'&&saved.timelineDate&&automationUI.getView().date!==saved.timelineDate)await automationUI.openDate(saved.timelineDate);
 if(page==='review'&&mode==='year'&&String(yearBounds)!==String(saved.yearBounds)){yearBounds=[...saved.yearBounds];renderYear(false)}
 if(page==='review'&&mode==='month'&&(monthBase!==saved.monthBase||String(monthOffsets)!==String(saved.monthOffsets))){
  monthBase=saved.monthBase;monthOffsets=[...saved.monthOffsets];renderMonths(false);
 }
 await frameDone();await frameDone();
 saved.scroll.forEach((pos,i)=>{if(pos)$(scrollTargets[i])?.scrollTo({left:pos[0],top:pos[1],behavior:'instant'})});
 await frameDone();return true;
});
// Keep the native foreground sampler aligned with visible project changes.
// An inspector left selected behind the calendar is not an active project.
let lastForegroundProject=null;
function reportForegroundProject(){
 if(!window.journalViewReady||!state)return;
 const dialogs=$$('dialog[open]');
 let id='';
 if(!document.hidden&&document.hasFocus()){
  if(dialogs.length===1){
   const fields={'record-dialog':'record-project','deadline-dialog':'deadline-project','project-dialog':'project-id'};
   const field=fields[dialogs[0].id];
   if(field)id=document.getElementById(field)?.value;
  }else if(!dialogs.length){
   if(page==='projects')id=currentProject;
   if(page==='review'&&document.activeElement?.closest('#month-inspector .markdown-editor'))id=inspectorProject;
  }
 }
 const value=id&&project(id)?id:'';
 if(value===lastForegroundProject)return;
 lastForegroundProject=value;
 if(window.journalSetProject)window.journalSetProject(value);
 else window.webkit?.messageHandlers?.journalNative?.postMessage({action:'journalProject',project:value});
}
function rememberView(){viewMemory.schedule();navigation.schedule();reportForegroundProject()}
let outlineCache;
const closeIndex=setupOutlineIndex({
 read(){
  const field=$('#inspector-note');
  const key=[inspectorProject,inspectorDate,mode,timeReviewOptions.start,timeReviewOptions.end,inspectorEditVersion,revision].join('/');
  if(outlineCache?.key!==key||outlineCache.state!==state){
   const records=state.entries.filter(e=>e.projectId===inspectorProject&&e.date!==inspectorDate&&(mode!=='time'||(e.date>=timeReviewOptions.start&&e.date<=timeReviewOptions.end)));
   records.push({date:inspectorDate,note:field.value});
   records.sort((a,b)=>a.date.localeCompare(b.date));
   outlineCache={key,state,items:dailyOutline(records,true)};
  }
  return {items:outlineCache.items,date:inspectorDate};
 },
 async jump(date){
  const id=inspectorProject;
  if(!await leaveInspector()||!project(id))return;
  focusInspectorDate(date);inspectorProject=id;
  if(mode==='time')timeReviewOptions.selectedDate=date;
  else{viewYear=Number(date.slice(0,4));viewMonth=date.slice(0,7)}
  renderReview(true);
  await frameDone();
  if(mode!=='time'){
   const calendar=$('#'+mode+'-calendar'),cell=calendar.querySelector('[data-date="'+date+'"]');
   if(cell){
    const r=cell.getBoundingClientRect(),box=calendar.getBoundingClientRect();
    if(mode==='year')calendar.scrollLeft+=r.left-box.left-(box.width-r.width)/2;
    else calendar.scrollTop+=r.top-box.top-(box.height-r.height)/2;
   }
  }
  const field=$('#inspector-note'),live=field.closest('.markdown-editor').querySelector('.markdown-live');
  await field._markdownLive?.ready;
  field.scrollTop=0;
  if(live)live.scrollTop=0;
  rememberView();
 }
});
timeReview=createTimeReview($('#time-review-chart'),{controls:$('#tr-controls-host'),today,
 onScroll:position=>{Object.assign(timeReviewOptions,position);rememberView()},
 onChange:async next=>{if(!await leaveInspector())return;timeReviewOptions={...timeReviewOptions,...next};renderReview(false)},
 onSelect:async(date,projectId)=>{if(!await leaveInspector())return;focusInspectorDate(date);if(projectId)inspectorProject=projectId;timeReviewOptions.selectedDate=date;renderReview(false)},
 onTimeline:async date=>{if(!await leaveInspector())return;focusInspectorDate(date);await setPage('auto')}
});
$('#tr-close-inspector').onclick=async()=>{if(!await leaveInspector())return;timeReviewOptions.selectedDate='';renderReview(false)};
$('#tr-open-timeline').onclick=async()=>{if(!await leaveInspector())return;focusInspectorDate(timeReviewOptions.selectedDate);await setPage('auto')};
uiPreferences.onChange(rememberView);
const appearanceUI=setupAppearance(uiPreferences);
function applySurfaceHighlights(){const enabled=uiPreferences.flag('highlights',true);document.documentElement.dataset.highlights=enabled?'on':'off';$('#interface-highlights').checked=enabled}
$('#interface-highlights').onchange=e=>{uiPreferences.setFlag('highlights',e.currentTarget.checked);applySurfaceHighlights()};
function restoreUIPreferences(){
 appearanceUI.apply();applySurfaceHighlights();
 projectDeadlineShowDone=uiPreferences.flag('projectDone');inspectorDeadlineShowDone=uiPreferences.flag('inspectorDone');
 const completedButton=$('#include-completed-projects'),includeCompleted=uiPreferences.flag('reviewCompletedProjects');completedButton.setAttribute('aria-pressed',String(includeCompleted));completedButton.classList.toggle('active',includeCompleted);
 const button=$('#show-done-deadlines'),done=uiPreferences.flag('reviewDone');button.setAttribute('aria-pressed',String(done));button.classList.toggle('active',done);
 paintGroupingButton('deadline-by-group');
 bindPreferencePanel($('.auto-more-settings'),'auto.advanced');bindPreferencePanel($('.auto-history-settings'),'auto.history');
}
function restoreViewContext(value){
 restoredView=sanitizeViewState(value,state.projects.map(p=>p.id));
 uiPreferences.restore(restoredView.ui,state.projects.map(p=>p.id));restoreUIPreferences();
 if(!value||!Object.keys(value).length)return;
 timeReviewOptions=sanitizeTimeReview(restoredView.timeReview,today);
 weeklyUI.restore(restoredView.weeklyDate);selectedWeek=restoredView.weeklySelected?weeklyUI.getView():null;mode=restoredView.mode;viewYear=restoredView.viewYear??viewYear;viewMonth=restoredView.viewMonth??viewMonth;
 inspectorDate=restoredView.date??inspectorDate;inspectedExplicit=restoredView.inspectedExplicit===true;
 currentProject=restoredView.currentProject;inspectorProject=restoredView.inspectorProject;inspectorTab=restoredView.inspectorTab;totalUnit=restoredView.totalUnit;reviewDeselected=restoredView.reviewDeselected;filterIds=new Set(restoredView.filterIds);
 $('#range-start').value=restoredView.rangeStart||'';$('#range-end').value=restoredView.rangeEnd||'';
}
function renderReviewDeadlineBadge(){
 if(!state)return;const date=dateKey(new Date()),count=state.projects.reduce((n,p)=>n+(p.deadlines||[]).filter(d=>d.date===date&&!deadlineClosed(d)&&isCalendarDeadline(d)).length,0),badge=$('#review-deadline-count'),button=$('.workspace-nav [data-page="review"]');
 badge.textContent=count>99?'99+':String(count);badge.hidden=!count;badge.setAttribute('aria-label',count+' 个当天未完成截止节点');button.setAttribute('aria-label',count?'回顾 · '+count+' 个当天未完成截止节点':'回顾');
}
function refreshLocalDay(next,previous,date){
 today=next;now=date;if(!state)return;
 for(const card of $$('.deadline-card')){
  const check=card.querySelector('[data-deadline-check]'),d=project(check?.dataset.projectId)?.deadlines.find(d=>d.id===check?.dataset.deadlineCheck);if(!d)continue;
  const status=deadlinePresentation(d);card.dataset.days=status.days;
  for(const tone of ['cancelled','done','task','overdue','soon','pending'])card.classList.toggle('is-'+tone,status.tone===tone);
  card.querySelector('.deadline-state').innerHTML=deadlineRemainingHTML(status);
 }
 for(const cell of $$('.calendar-surface [data-date]')){
  const current=cell.dataset.date===today;cell.classList.toggle('today-mark',current);
  const label=cell.querySelector('.day-top>b');if(label){label.querySelector('.today-tag')?.remove();if(current){const tag=document.createElement('small');tag.className='today-tag';tag.textContent='今天';label.append(tag)}}
 }
 if($('#deadline-dialog').open)paintDeadlineDate();
 hideTooltip();timeReview?.setToday(today);renderReviewDeadlineBadge();renderWeeklyOverview();
 $('#footer-date').textContent=new Intl.DateTimeFormat('zh-CN',{dateStyle:'long'}).format(date);
 window.webkit?.messageHandlers?.journalNative?.postMessage({action:'refreshDaySummary'});
}
const dayClock=watchLocalDay({onChange:refreshLocalDay});
window.journalCheckDay=dayClock.check;
document.addEventListener('click',rememberView);document.addEventListener('change',rememberView);document.addEventListener('scroll',rememberView,{capture:true,passive:true});
window.addEventListener('pagehide',()=>{if(!window.journalQuitting)void viewMemory.flush(true)});
const appAliasSettings=setupAppAliasSettings({getState:()=>state,commit,toast,esc});
$('#estimate-form').onsubmit=async e=>{e.preventDefault();const next=clone(state);['tiny','short','medium','long','extended'].forEach((name,i)=>{const v=e.target.elements[name].value;next.settings.estimates[KINDS[i]]=v===''?null:Number(v)});if(await commit(next))toast('估算设置已保存，历史颜色和估算已更新')};$('#export-data').onclick=exportData;$('#import-data').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const value=JSON.parse(await f.text());let next=value.state||value;if(next.storageVersion){const res=await fetch('/api/storage/expand',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)});next=await res.json();if(!res.ok)throw Error(next.error||'备份内容尚未同步完整')};if(!Array.isArray(next.projects)||!Array.isArray(next.entries)||!next.settings)throw Error('不是项目手记数据文件');if(await confirmAction('恢复全部数据',`将用文件中的 ${next.projects.length} 个项目、${next.entries.length} 条记录替换当前数据。当前数据会自动备份。`)){if(await commit(next)){currentProject=state.projects[0]?.id||null;toast('数据已恢复')}}}catch(err){toast(err.message,true)}finally{e.target.value=''}};$('#reload-data').onclick=async()=>{if(await confirmAction('重新载入','重新读取同步文件夹中的最新数据。未保存的编辑将丢弃。')){try{await load();$('#conflict-banner')?.remove()}catch(e){toast(e.message,true)}}};$('#quit').onclick=async()=>{if(!await leaveInspector()||!await leaveDirtyNote())return;if(!await window.journalFlush())return;if(await confirmAction('退出项目手记','数据已保存。退出后请等待坚果云完成同步，再在另一台电脑上打开。')){window.journalQuitting=true;await fetch('/api/quit',{method:'POST'});$('main').innerHTML='<section class="paper-panel"><h1>已退出</h1><p class="hint">数据已保存在本地，可以关闭窗口。</p></section>';$('#save-status').textContent='已退出';window.close()}};
window.addEventListener('beforeunload',e=>{for(const input of document.querySelectorAll('textarea'))input._markdownLive?.commit();if(weeklyUI.isDirty()||noteDirty||recordDirty||inspectorDirty||deadlineDraftDirty()||deadlineSavePromise||saving||conflict){e.preventDefault();e.returnValue=''}});window.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='s'){e.preventDefault();const input=document.activeElement?.closest('.markdown-editor')?.querySelector('textarea');if(input)window.journalSaveNote(input);else if($('#deadline-dialog').open)saveDeadline(false);else if($('#record-dialog').open)$('#record-form').requestSubmit();else flushDrafts()}});let syncTimer=null;function heartbeat(){clearTimeout(syncTimer);if(document.hidden)return;automationUI?.refreshBadge();fetch('/api/ping').catch(()=>{$('#save-status').textContent='连接已断开，请重新启动'});fetch('/api/sync-copies').then(r=>r.ok?r.json():syncCopies).then(copies=>{if(JSON.stringify(copies)!==JSON.stringify(syncCopies)){syncCopies=copies;renderSyncCopies()}}).catch(()=>{});syncTimer=setTimeout(heartbeat,60000)}document.addEventListener('visibilitychange',()=>{clearTimeout(syncTimer);if(!document.hidden)heartbeat()});syncTimer=setTimeout(heartbeat,60000);
async function leaveInspector(){return flushDrafts()}
function writeDaily(next,projectId,date,kind,hours,note){writeOtherEntry(next,projectId,date,kind,hours,note)}
function recordSaveStatus(text){renderDesktopSaveStatus($('#record-info'),text)}
function setNoteSaveStatus(text){renderDesktopSaveStatus($('#note-status'),text)}
function inspectorSaveStatus(text){for(const id of ['inspector-save-status','inspector-project-save-status']){renderDesktopSaveStatus($('#'+id),text)}}
function writeInspector(next){const p=next.projects.find(p=>p.id===inspectorProject);if(!p)return;if(inspectorTab==='note'){p.note=$('#inspector-project-note').value;return}const kind=$('#inspector-kind').value,hours=kind==='hours'?Number($('#inspector-hours').value):0;writeDaily(next,p.id,inspectorDate,kind,hours,$('#inspector-note').value)}
async function saveInspector(){try{const version=inspectorEditVersion,next=clone(state);writeInspector(next);const noteEdit={projectId:inspectorProject,date:inspectorTab==='note'?undefined:inspectorDate};if(await commit(next,noteEdit)){if(version===inspectorEditVersion){inspectorDirty=false;renderInspector(true);inspectorSaveStatus('已自动保存')}return true}}catch(e){toast(e.message,true)}inspectorSaveStatus('保存失败');return false}
function focusInspectorDate(date){if(selectedYearRange)setYearRange(null);selectedWeek=null;reviewDeselected=false;inspectedExplicit=true;inspectorDate=date;const recorded=orderedProjects().filter(p=>(!filterIds.size||filterIds.has(p.id))&&state.entries.some(e=>e.projectId===p.id&&e.date===date));if(recorded.length&&!recorded.some(p=>p.id===inspectorProject))inspectorProject=recorded[0].id;else if(!recorded.length&&filterIds.size===1)inspectorProject=[...filterIds][0];inspectorTab='daily'}
function renderDayTasks(){
 const rows=dayTasks(state.projects,inspectorDate).filter(({d})=>uiPreferences.flag('deadlineCancelled')||!d.cancelled),panel=$('#inspector-task-panel');
 panel.hidden=rows.length===0;
 const showDone=uiPreferences.flag('dayTasksDone'),toggle=$('#inspector-tasks-show-done');toggle.setAttribute('aria-pressed',String(showDone));toggle.textContent=showDone?'已完成':'已完成';setChecklistToggle(toggle,{show:showDone,count:rows.filter(x=>x.d.done).length,noun:'事项'});const activeTasks=rows.filter(x=>!x.d.cancelled),cancelledCount=rows.length-activeTasks.length;$('#inspector-task-count').textContent=(activeTasks.length?activeTasks.filter(x=>x.d.done).length+' / '+activeTasks.length+' 已完成':'')+(cancelledCount?(activeTasks.length?' · ':'')+cancelledCount+' 项已取消':'');
 panel.classList.toggle('all-done',activeTasks.length>0&&activeTasks.every(({d})=>d.done));
 mountChecklistMenu($('.daily-tasks-heading'),[$('#inspector-tasks-show-done'),$('#inspector-task-panel [data-show-cancelled-deadlines]')],{before:$('#inspector-add-task')});
 $('#inspector-tasks').innerHTML=rows.map(({p,d})=>`<div class="daily-task ${d.cancelled?'is-cancelled':d.done?'is-done':''}" data-task-id="${esc(d.id)}" data-project-id="${esc(p.id)}" ${d.done&&!showDone?'hidden':''}><input type="checkbox" data-deadline-check="${d.id}" data-project-id="${p.id}" ${d.done?'checked':''} ${d.cancelled?'disabled':''} aria-label="完成事项：${esc(d.name)}"><button type="button" class="daily-task-copy" data-edit-deadline="${d.id}" data-project-id="${p.id}" title="${esc(d.name+(d.note?' · '+d.note:''))}"><span class="task-title-line"><span class="task-name">${esc(d.name)}</span>${d.note?.trim()?`<small class="task-note">备注：${esc(d.note.trim().replace(/\s+/g,' '))}</small>`:''}${deadlineResultDetail(d)?`<small class="task-result" title="${esc(deadlineResultDetail(d))}">${esc(deadlineResultDetail(d))}</small>`:''}</span></button><small class="daily-task-project" title="${esc(projectLabel(p))}">${esc(p.name)}</small></div>`).join('');
}
function prioritySelect(id,scope){const selected=uiPreferences.deadlinePriority(scope)==='all'?'低':uiPreferences.deadlinePriority(scope);return `<select id="${id}" class="deadline-priority-filter ${selected==='低'?'':'active'}" aria-label="最低节点优先级" title="显示所选优先级及以上的节点">${[['低','全部'],['中','≥中'],['高','高']].map(([value,label])=>`<option value="${value}" ${selected===value?'selected':''}>${label}</option>`).join('')}</select>`}
function applyProjectDeadlineFilters(){
 const priority=uiPreferences.deadlinePriority('project');
 $$('#project-deadline-panel .deadline-card').forEach(el=>{const p={high:'高',medium:'中',low:'低'}[el.dataset.priority];el.hidden=(!projectDeadlineShowDone&&el.classList.contains('is-done'))||!priorityMatches({priority:p},priority)});
 const p=project(currentProject);if(p){setChecklistAvailability($('#project-show-done-deadlines'),p.deadlines.filter(d=>d.done&&priorityMatches(d,priority)).length);setChecklistAvailability($('#project-deadline-priority'),p.deadlines.length);setChecklistToggle($('#project-show-done-deadlines'),{show:projectDeadlineShowDone,count:p.deadlines.filter(d=>d.done&&priorityMatches(d,uiPreferences.deadlinePriority('project'))).length});if(isDesktopHost())refineDesktopProject(p);mountChecklistMenu($('#project-deadline-panel>summary'),[$('#project-deadline-priority'),$('#project-show-done-deadlines'),$('#project-deadline-panel [data-show-cancelled-deadlines]')],{before:$('#new-deadline')?.parentElement===$('#project-deadline-panel>summary')?$('#new-deadline'):null});paintCancelledToggles()}
}
function renderInspectorDayContext(){
 const m=summarize(reviewEntries().filter(e=>e.date===inspectorDate),estimates());
 $('#inspector-day-total').dataset.dayTotal=inspectorDate;$('#inspector-day-total').tabIndex=0;$('#inspector-day-total').innerHTML=`<span>${filterIds.size?'已选项目':excludedProjects(state).size?'计入投入':'所有项目'}</span><strong>${fmt(m.total)}<small>小时</small></strong>${m.missing?`<small class="inspector-total-pending" title="${m.missing} 条概括记录尚未配置估算">＋待配置</small>`:''}`;
 const rows=deadlineRows(state.projects,true).filter(x=>x.d.date===inspectorDate&&isCalendarDeadline(x.d));
 renderDayTasks();
 const completed=completionsOnDate(state.projects,inspectorDate);
 $('#inspector-completion-panel').hidden=!completed.length;
 $('#inspector-completions').innerHTML=completed.map(({p,d})=>`<button type="button" class="task-completion-row" data-edit-deadline="${esc(d.id)}" data-project-id="${esc(p.id)}"><span aria-hidden="true">✓</span><strong>${esc(d.name)}</strong><small>${esc(p.name)} · 原定 ${esc(d.date)}</small></button>`).join('');
 paintCancelledToggles();
 $('#inspector-ddl-panel').classList.toggle('all-done',rows.some(({d})=>d.done)&&rows.every(({d})=>d.done||d.cancelled));
 $('#inspector-ddl-panel').hidden=!rows.length;$('#inspector-ddl-count').textContent=rows.length+' 个';
 $('#inspector-deadlines').innerHTML=rows.map(({p,d})=>{
  const detail=deadlineResultDetail(d);
  return `<div class="inspector-due-item" style="--deadline-color:${esc(p.color)}">
   <input type="checkbox" data-deadline-check="${esc(d.id)}" data-project-id="${esc(p.id)}" ${d.done?'checked':''} ${d.cancelled?'disabled':''} aria-label="${esc(d.name)}标记完成">
   <button type="button" data-edit-deadline="${esc(d.id)}" data-project-id="${esc(p.id)}" class="inspector-due-row ${d.cancelled?'is-cancelled':d.done?'is-done':''}" title="${esc(projectLabel(p)+' · '+d.name+(d.note?' · '+d.note:''))}">
    <span class="inspector-node-copy"><strong>${esc(d.name)}</strong>${detail?`<small class="task-result" title="${esc(detail)}">${esc(detail)}</small>`:''}${d.note?.trim()?`<span>${esc(d.note.replace(/\s+/g,' '))}</span>`:''}</span>
    <small class="inspector-due-project"><i class="project-dot" aria-hidden="true"></i><span>${esc(p.name)}</span></small>
    ${d.cancelled&&!detail?'<small class="inspector-due-cancelled">已取消</small>':''}
   </button>
  </div>`;
 }).join('');
}
function renderInspectorProjectDeadlines(p){
 const all=deadlineRows([p],true),rows=all.filter(x=>(x.d.cancelled||inspectorDeadlineShowDone||!x.d.done)&&priorityMatches(x.d,uiPreferences.deadlinePriority('inspector'))),toggle=$('#inspector-show-done-deadlines');
 $('#inspector-project-ddl-panel').hidden=false;toggle.setAttribute('aria-pressed',String(inspectorDeadlineShowDone));setChecklistAvailability(toggle,(p.deadlines||[]).filter(d=>d.done&&priorityMatches(d,uiPreferences.deadlinePriority('inspector'))).length);toggle.classList.toggle('active',inspectorDeadlineShowDone);setChecklistToggle(toggle,{show:inspectorDeadlineShowDone,count:all.filter(x=>x.d.done&&priorityMatches(x.d,uiPreferences.deadlinePriority('inspector'))).length});
 $('#inspector-project-deadlines').innerHTML=rows.map(({p,d})=>`<div class="inspector-project-node ${d.cancelled?'is-cancelled':d.done?'is-done':''}" data-task-id="${esc(d.id)}" data-project-id="${esc(p.id)}"><time datetime="${d.date}" title="${d.date}">${d.date.slice(0,4)===inspectorDate.slice(0,4)?d.date.slice(5).replace('-','.'):d.date.replaceAll('-','.')}</time><button type="button" data-edit-deadline="${d.id}" data-project-id="${p.id}" title="${esc(d.name+(d.note?' · '+d.note:''))}"><strong>${esc(d.name)}</strong>${deadlineResultDetail(d)?`<small class="task-result" title="${esc(deadlineResultDetail(d))}">${esc(deadlineResultDetail(d))}</small>`:''}${d.note?.trim()?`<span>${esc(d.note.replace(/\s+/g,' '))}</span>`:''}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 8 5-5 1.5 1.5-5 5-2 .5zM7 4l1.5 1.5"/></svg></button><input type="checkbox" data-deadline-check="${d.id}" data-project-id="${p.id}" ${d.done?'checked':''} ${d.cancelled?'disabled':''} aria-label="${esc(d.name)}标记完成"></div>`).join('');
 const host=$('#inspector-deadline-priority-host');host.hidden=false;host.innerHTML=prioritySelect('inspector-deadline-priority','inspector');setChecklistAvailability($('#inspector-deadline-priority'),(p.deadlines||[]).length);$('#inspector-deadline-priority').onchange=e=>{uiPreferences.setDeadlinePriority('inspector',e.target.value);renderInspectorProjectDeadlines(p)};
 paintCancelledToggles();if(isDesktopHost())refineDesktopNodes(p);mountChecklistMenu($('.inspector-node-actions'),[$('#inspector-deadline-priority-host'),$('#inspector-show-done-deadlines'),$('.inspector-node-actions [data-show-cancelled-deadlines]')],{before:$('#inspector-add-deadline')});
}
$('#inspector-show-done-deadlines').onclick=()=>{inspectorDeadlineShowDone=!inspectorDeadlineShowDone;uiPreferences.setFlag('inspectorDone',inspectorDeadlineShowDone);const p=project(inspectorProject);if(p)renderInspectorProjectDeadlines(p)};
$('#inspector-add-deadline').onclick=async()=>{if(await leaveInspector())await openDeadline(inspectorProject,null,{defaultDate:inspectorDate})};
function renderInspector(force=false){closeIndex();syncWeekPanel();if(mode==='year'&&selectedYearRange&&!batch)return;if((mode==='month'||mode==='year')&&selectedWeek&&!batch)return;rememberView();if(inspectorDirty&&!force)return;if(force){const editor=$('#inspector-duration .inspector-time-editor');if(editor&&!isDesktopHost())editor.open=false}$('#month-inspector').classList.toggle('selection-dismissed',reviewDeselected);if(reviewDeselected){$$('[data-date].inspected').forEach(b=>b.classList.remove('inspected'));return}if(!project(inspectorProject))inspectorProject=currentProject||orderedProjects()[0]?.id;const p=project(inspectorProject),e=otherEntry(state,inspectorProject,inspectorDate);const dateObj=parseDate(inspectorDate),weekday=new Intl.DateTimeFormat('zh-CN',{weekday:'short'}).format(dateObj);$('#inspector-date-title').innerHTML=`<span class=selected-day-number>${dateObj.getDate()}</span><span class=selected-day-context><strong>${dateObj.getMonth()+1}月</strong><small>${dateObj.getFullYear()} · ${weekday}</small></span>`;$('#inspector-date-title').setAttribute('aria-label',inspectorDate+' '+weekday);renderInspectorDayContext();$('#inspector-empty').hidden=!!p;$('#inspector-content').hidden=!p;$$('[data-date]').forEach(b=>b.classList.toggle('inspected',!reviewDeselected&&b.dataset.date===inspectorDate));if(!p)return;$('#inspector-project').innerHTML=projectOptions();$('#inspector-project').value=p.id;renderProjectPicker('inspector',inspectorDate);$('#inspector-kind').value=e?.kind||'none';$('#inspector-hours').value=e?.kind==='none'||!e?'':e.hours;$('#inspector-note').value=e?.note||'';$('#inspector-project-note').value=p.note||'';$('#inspector-project-note').dataset.noteHeightKey='inspector-project-note:'+p.id;refreshMarkdownEditors($('#month-inspector'),{context:p.id+'/'+inspectorDate});syncDuration('inspector');$('#inspector-status').textContent='';$('#inspector-daily-fields').hidden=inspectorTab!=='daily';$('#inspector-project-fields').hidden=inspectorTab!=='note';$('#inspector-daily-tab').classList.toggle('active',inspectorTab==='daily');$('#inspector-note-tab').classList.toggle('active',inspectorTab==='note');inspectorSaveStatus('已保存');renderInspectorProjectDeadlines(p);if(isDesktopHost())refineDesktopInspector(p)}
async function switchInspector(id){if(!await leaveInspector()){$('#inspector-project').value=inspectorProject;return}inspectorProject=id;renderInspector(true)}
$('#inspector-note-save').onclick=flushDrafts;$('#inspector-project').onchange=()=>switchInspector($('#inspector-project').value);$('#inspector-save').onclick=flushDrafts;$('#inspector-create-project').onclick=()=>openProject();
for(const [id,tab] of [['inspector-daily-tab','daily'],['inspector-note-tab','note']])$('#'+id).onclick=async()=>{if(!await leaveInspector())return;inspectorTab=tab;renderInspector(true)};
for(const [id,n] of [['inspector-prev',-1],['inspector-next',1]])$('#'+id).onclick=async()=>{if(!await leaveInspector())return;focusInspectorDate(addDays(inspectorDate,n));if(mode==='time'){if(inspectorDate<timeReviewOptions.start||inspectorDate>timeReviewOptions.end){toast('已到所选日期范围的边界');inspectorDate=timeReviewOptions.selectedDate;return}timeReviewOptions.selectedDate=inspectorDate;renderReview(false)}else renderInspector(true)};
for(const id of ['inspector-kind','inspector-hours','inspector-note','inspector-project-note'])$('#'+id).addEventListener('input',()=>{inspectorDirty=true;inspectorEditVersion++;inspectorSaveStatus('保存中…');scheduleAutoSave();$('#inspector-hours-label').hidden=$('#inspector-kind').value!=='hours'});
$('#sort-projects').onclick=()=>{sortMode=!sortMode;renderProjectList()};
$('#project-sort').onchange=async()=>{const control=$('#project-sort'),value=control.value;if(!await leaveDirtyNote())return;sortMode=false;control.disabled=true;try{const next=clone(state);next.settings.projectSort=value;await commit(next)}finally{control.disabled=false;control.value=state.settings.projectSort||'manual'}};
const PALETTE=PROJECT_PALETTE;
function renderPalette(){const current=$('#project-color').value.toUpperCase();$('#project-palette').innerHTML=PALETTE.map((c,i)=>`<button type="button" data-palette="${c}" style="background:${c}" class="${c===current?'active':''}" aria-label="主题色 ${i+1}" aria-pressed="${c===current}"></button>`).join('');$$('[data-palette]').forEach(b=>b.onclick=()=>{$('#project-color').value=b.dataset.palette;renderPalette()})}
$('#project-color').oninput=renderPalette;
function renderProjectPicker(prefix,date){const entries=new Map(state.entries.filter(e=>e.date===date).map(e=>[e.projectId,e]));mountProjectSelect($('#'+prefix+'-project'),orderedProjects(),{groups:state.settings.projectGroups||[],pinnedIds:()=>new Set([...entries.values()].filter(e=>e.kind!=='none'&&(e.kind!=='hours'||e.hours>0)).map(e=>e.projectId)),entryFor:p=>entries.get(p.id),entryLabel:e=>e?entryLabel(e):''})}
function setupDuration(prefix){const select=$('#'+prefix+'-kind'),hours=$('#'+prefix+'-hours'),label=$('#'+prefix+'-hours-label'),old=select.parentElement,container=document.createElement('div');container.className='duration-control';container.id=prefix+'-duration';select.insertAdjacentHTML('beforeend','<option value=none>未填时长</option>');old.before(container);container.append(select);old.remove();container.insertAdjacentHTML('afterbegin',prefix==='batch'?'<div class=duration-heading>其他已记时间</div>':'<div class=duration-heading><span>其他已记时间</span></div><div class=duration-timeline><span>时间线已记</span><strong>0<small>小时</small></strong></div>');container.insertAdjacentHTML('beforeend',`<div class="rough-choices" aria-label="概括投入">${KINDS.map(k=>`<button type="button" data-duration-kind="${k}">${k}</button>`).join('')}</div><div class="hour-choice"></div>`);container.querySelector('.hour-choice').append(label);label.hidden=false;label.firstChild.textContent='小时';const slider=document.createElement('input');slider.type='range';slider.min=0;slider.max=24;slider.step=.25;slider.value=hours.value;slider.id=prefix+'-slider';slider.setAttribute('aria-label','滑动选择小时');container.querySelector('.hour-choice').append(slider);const clear=document.createElement('button');clear.type='button';clear.className='clear-icon duration-clear';clear.id=prefix+'-clear-time';clear.textContent='×';clear.title='清除其他已记时间，保留时间线与备注';clear.setAttribute('aria-label','清除其他已记时间');container.append(clear);clear.onclick=()=>{const sel=$('#'+prefix+'-kind');if(sel.disabled)return;sel.value='none';hours.value='';sel.dispatchEvent(new Event('change',{bubbles:true}));sel.dispatchEvent(new Event('input',{bubbles:true}));syncDuration(prefix)};container.querySelectorAll('[data-duration-kind]').forEach(b=>b.onclick=()=>{const sel=$('#'+prefix+'-kind');if(sel.disabled)return;sel.value=b.dataset.durationKind;sel.dispatchEvent(new Event('change',{bubbles:true}));sel.dispatchEvent(new Event('input',{bubbles:true}));syncDuration(prefix)});function activate(){const sel=$('#'+prefix+'-kind'),changed=sel.value!=='hours';sel.value='hours';sel.dispatchEvent(new Event('change',{bubbles:true}));if(changed)sel.dispatchEvent(new Event('input',{bubbles:true}));syncDuration(prefix)}hours.addEventListener('focus',activate);hours.addEventListener('input',()=>{activate();slider.value=hours.value});slider.oninput=()=>{hours.value=slider.value;activate();hours.dispatchEvent(new Event('input',{bubbles:true}))};if(prefix==='inspector'||prefix==='record'&&isDesktopHost()){
 const editor=document.createElement('details');editor.className='inspector-time-editor';
 editor.innerHTML='<summary title="点击调整其他已记时间"><span>其他已记</span><strong>0<small>小时</small></strong></summary><div class="inspector-time-popover"></div>';
 const panel=editor.querySelector('.inspector-time-popover'),heading=container.querySelector('.duration-heading');
 panel.append(heading,container.querySelector('.rough-choices'),container.querySelector('.hour-choice'),clear);
 const done=document.createElement('button');done.type='button';done.className='inspector-time-done';done.textContent='完成';done.onclick=()=>{editor.open=false;editor.querySelector('summary').focus({preventScroll:true})};heading.append(done);
 container.append(editor);
 document.addEventListener('click',e=>{if(editor.open&&!editor.contains(e.target))editor.open=false});
 }}
function renderTimeSources(prefix){if(prefix==='batch')return;const c=$('#'+prefix+'-duration');if(!c)return;const compact=prefix==='inspector'||prefix==='record'&&isDesktopHost(),summaryHost=compact?c:c.querySelector('.duration-heading');let summary=summaryHost.querySelector('.time-source-summary');if(!summary){summary=document.createElement('span');summary.className='time-source-summary';summaryHost.append(summary)}const pid=prefix==='record'?$('#record-project').value:inspectorProject,date=prefix==='record'?$('#record-date').value:inspectorDate,t=appliedHours(state,pid,date);summary.hidden=compact?false:!t;c.querySelector('.duration-timeline strong').innerHTML=fmt(t)+'<small>小时</small>';const k=$('#'+prefix+'-kind').value,h=entryHours({kind:k,hours:Number($('#'+prefix+'-hours').value)},estimates());summary.innerHTML=`<span>${prefix==='inspector'?'当前项目':'当日总计'} <strong>${h==null?'待配置估算':compact?fmt(h+t)+'<small>小时</small>':fmt(h+t)+' 小时'}</strong></span>`;if(compact){const value=c.querySelector('.inspector-time-editor>summary strong');if(value)value.innerHTML=h==null?'待配置':fmt(h)+'<small>小时</small>';if(isDesktopHost()){if(prefix==='record')refineDesktopRecord();else refineDesktopTime(c,inspectorProject+'/'+inspectorDate)}}}
function syncDuration(prefix){const kind=$('#'+prefix+'-kind'),container=$('#'+prefix+'-duration');if(!container)return;$('#'+prefix+'-hours-label').hidden=false;container.classList.toggle('using-hours',kind.value==='hours');container.classList.toggle('is-empty',kind.value==='none');container.querySelector('.duration-clear').disabled=kind.disabled;container.querySelectorAll('[data-duration-kind]').forEach(b=>{b.classList.toggle('active',b.dataset.durationKind===kind.value);b.setAttribute('aria-pressed',String(b.dataset.durationKind===kind.value));b.disabled=kind.disabled;const value=state?estimates()[b.dataset.durationKind]:null;b.title=value==null?'估算小时未设置':`估算 ${value} 小时`;b.style.background=value==null?'var(--l0)':`var(--l${level(value,estimates())})`;b.style.color=level(value,estimates())>=4?'#fff':'var(--ink)';b.classList.toggle('estimate-missing',value==null)});$('#'+prefix+'-slider').value=$('#'+prefix+'-hours').value||0;renderTimeSources(prefix)}
for(const prefix of ['record','inspector','batch'])setupDuration(prefix);
document.addEventListener('click',e=>{const path=e.composedPath();$$('.project-picker[open]').forEach(d=>{if(!path.includes(d))d.open=false});if(mode==='month')for(const id of ['distribution-panel','deadline-panel']){const d=$('#'+id);if(d.open&&!d.contains(e.target))d.open=false}});
function renderMonthSplit(){
 const wide=uiPreferences.flag('monthWide'),divider=$('#month-divider');
 divider.hidden=mode!=='month';
 divider.setAttribute('aria-pressed',String(wide));
 $('#page-review').classList.toggle('month-wide',mode==='month'&&wide);
}
function keepMonthPosition(update){
 const calendar=$('#month-calendar'),top=calendar.getBoundingClientRect().top;
 const row=[...calendar.querySelectorAll('.month-week')].find(week=>week.getBoundingClientRect().bottom>top);
 const offset=row?row.getBoundingClientRect().top-top:0;
 const week=row?.dataset.weekStart;
 hideTooltip();clearTimeout(scrollTimer);
 update();
 const next=week&&calendar.querySelector(`[data-week-start="${week}"]`);
 if(next)calendar.scrollTop+=next.getBoundingClientRect().top-calendar.getBoundingClientRect().top-offset;
 rememberView();
}
const monthDisplayButtons=[
 {id:'month-deadline-toggle',key:'monthDeadlines',field:'deadlines'},
 {id:'month-project-names',key:'monthProjects',field:'projects'}
];
function renderMonthDisplay(){
 $('#month-display-controls').hidden=mode!=='month';
 const display=monthDisplay();
 for(const {id,field} of monthDisplayButtons){
  const button=$('#'+id);
  button.classList.toggle('active',display[field]);
  button.setAttribute('aria-pressed',String(display[field]));
 }
 $('.ddl-legend-trigger').hidden=mode==='month'&&display.projects&&!display.deadlines;
}
for(const {id,key,field} of monthDisplayButtons){
 $('#'+id).onclick=()=>keepMonthPosition(()=>{
  uiPreferences.setFlag(key,!monthDisplay()[field]);
  renderMonthDisplay();
  rebuildDayIndex();
  renderMonths(false);
  renderBatch();
 });
}
function setMonthWide(wide){
 if(wide===uiPreferences.flag('monthWide'))return;
 keepMonthPosition(()=>{
  uiPreferences.setFlag('monthWide',wide);
  renderMonthSplit();
  sizeMonthViewport();
 });
}
const monthDivider=$('#month-divider');
let dividerStart=null;
monthDivider.onpointerdown=event=>{
 if(event.button!==0||!event.isPrimary)return;
 dividerStart=event.clientX;
 monthDivider.setPointerCapture(event.pointerId);
};
monthDivider.onpointerup=event=>{
 if(dividerStart===null)return;
 const movement=event.clientX-dividerStart;
 dividerStart=null;
 if(Math.abs(movement)>=8)setMonthWide(movement>0);
};
monthDivider.onlostpointercapture=()=>{dividerStart=null};
monthDivider.ondblclick=()=>setMonthWide(!uiPreferences.flag('monthWide'));
monthDivider.onclick=event=>{if(event.detail===0)setMonthWide(!uiPreferences.flag('monthWide'))};
monthDivider.onkeydown=event=>{
 if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
 event.preventDefault();
 setMonthWide(event.key==='ArrowRight');
};
for(const [button,field] of [['inspector-clear-note','inspector-note'],['inspector-clear-project-note','inspector-project-note'],['record-clear-note','record-note']])$('#'+button).onclick=()=>{$('#'+field).value='';$('#'+field).dispatchEvent(new Event('input',{bubbles:true}))};
function calendarDateAt(x,y){const el=document.elementFromPoint(x,y)?.closest('[data-date],[data-open-day-ddl],[data-project-date]');return el&&$('.calendar-surface').contains(el)?el.dataset.date||el.dataset.openDayDdl||el.dataset.projectDate:null}
function updateCalendarGesture(x,y){const g=calendarGesture;if(!g)return;if(Math.hypot(x-g.originX,y-g.originY)>4)g.moved=true;const date=calendarDateAt(x,y);if(date&&date!==g.lastDate){g.lastDate=date;selected=new Set(g.base);for(const d of dateRange(g.start,date)){if(g.erase)selected.delete(d);else selected.add(d)}}g.x=x;g.y=y;refreshBatchSelection()}
function calendarGestureFrame(){const g=calendarGesture;if(!g)return;const sc=$(mode==='year'?'#year-calendar':'#month-calendar'),r=sc.getBoundingClientRect();const beforeX=sc.scrollLeft,beforeY=sc.scrollTop;if(g.moved&&g.x>=r.left-10&&g.x<=r.right+10&&g.y>=r.top-10&&g.y<=r.bottom+10){if(mode==='month'){if(g.y<r.top+22)sc.scrollTop-=10;else if(g.y>r.bottom-22)sc.scrollTop+=10}else{if(g.x<r.left+30)sc.scrollLeft-=14;else if(g.x>r.right-25)sc.scrollLeft+=14}if(sc.scrollLeft!==beforeX||sc.scrollTop!==beforeY)updateCalendarGesture(g.x,g.y)}gestureFrame=requestAnimationFrame(calendarGestureFrame)}
function finishCalendarGesture(cancel=false){const g=calendarGesture;if(!g)return;calendarGesture=null;cancelAnimationFrame(gestureFrame);gestureFrame=null;try{$('.calendar-surface').releasePointerCapture(g.pointerId)}catch{}if(cancel){selected=new Set(g.base);refreshBatchSelection()}suppressCalendarClickUntil=performance.now()+350;return g}
$('.calendar-surface').addEventListener('pointerdown',e=>{if(e.button!==0||!e.isPrimary)return;if(!(batch||e.ctrlKey||e.metaKey||e.shiftKey)){suppressCalendarClickUntil=0;return}const el=e.target.closest('[data-date],[data-open-day-ddl],[data-project-date]');if(!el||saving||$('#confirm-dialog').open)return;const date=el.dataset.date||el.dataset.openDayDdl||el.dataset.projectDate;e.preventDefault();batch=true;const base=new Set(selected),start=e.shiftKey&&anchor?anchor:date,erase=!e.shiftKey&&selected.has(date);selected=new Set(base);for(const d of dateRange(start,date)){if(erase)selected.delete(d);else selected.add(d)}if(!e.shiftKey)anchor=date;calendarGesture={pointerId:e.pointerId,base,start,erase,lastDate:date,originX:e.clientX,originY:e.clientY,moved:false,x:e.clientX,y:e.clientY};renderBatch();hideTooltip();suppressCalendarClickUntil=performance.now()+350;$('.calendar-surface').setPointerCapture(e.pointerId);gestureFrame=requestAnimationFrame(calendarGestureFrame)});
$('.calendar-surface').addEventListener('pointermove',e=>{if(calendarGesture?.pointerId!==e.pointerId)return;e.preventDefault();try{updateCalendarGesture(e.clientX,e.clientY)}catch(err){finishCalendarGesture(true);toast(err.message,true)}});
$('.calendar-surface').addEventListener('pointerup',e=>{if(calendarGesture?.pointerId!==e.pointerId)return;updateCalendarGesture(e.clientX,e.clientY);finishCalendarGesture()});
$('.calendar-surface').addEventListener('pointercancel',()=>finishCalendarGesture(true));$('.calendar-surface').addEventListener('lostpointercapture',()=>{if(calendarGesture)finishCalendarGesture(true)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&calendarGesture){e.preventDefault();finishCalendarGesture(true)}else if(e.key==='Escape'&&batch&&!document.querySelector('dialog[open]')){$('#selection-clear').click()}});
window.addEventListener('blur',()=>finishCalendarGesture(true));
try{restoredView=await viewMemory.load();
workMemory.notes=restoredView.work?.notes!==false;
workMemory.recent=restoredView.work?.recent===true;
workMemory.opened=Object.fromEntries(Object.entries(restoredView.work?.opened||{}).filter(([,v])=>Number.isFinite(v)));
uiPreferences.restore(restoredView.ui);restoreUIPreferences();await load();restoreViewContext(restoredView);renderReview(true)}catch(e){document.documentElement.classList.remove('app-starting');$('#save-status').textContent='读取失败';$('#save-status').classList.add('error');const error=document.createElement('div');error.className='error-banner';error.innerHTML=`<h2>暂时无法读取数据</h2><p>${esc(e.message)}</p><p>原数据已保留。请检查数据文件或从“备份”文件夹恢复后重新启动。</p>`;for(const child of $('main').children)child.hidden=true;$('main').append(error)}
window.journalHasUnsaved=()=>weeklyUI.isDirty()||noteDirty||recordDirty||inspectorDirty||saving||conflict;
automationUI=state?setupAutomation({getRevision:()=>revision,initialView:restoredView.timeline||{},onViewChange:rememberView,getState:()=>state,flushMain:flushDrafts,applyEnvelope:(data,paint=true)=>{state=data.state;revision=data.revision;if(paint)renderAll();window.webkit?.messageHandlers?.journalNative?.postMessage({action:'refreshDaySummary'})},toast,esc,...(isDesktopHost()?{getSelectedDate:()=>inspectorDate,onSelectedDateChange:date=>{focusInspectorDate(date);viewYear=Number(date.slice(0,4));viewMonth=date.slice(0,7)}}:{})}):null;
if(automationUI){
 setupVision({projects:()=>state.projects,esc,toast});
 mcpSettings=setupMcpSettings({projects:()=>state.projects,flushDrafts,load,toast});
 $('#inspector-project').closest('label').insertAdjacentHTML('afterend',workTrigger('inspector'));
 const findNotes=setupQuickFind({
  state:()=>state,toast,flush:async()=>await flushDrafts()&&await automationUI.flush(),
  async open(row,hit){
   const kind=row.origin||row.kind,{pid,date,id,target,ordinal}=row;
   if(kind==='project')return setPage('projects',()=>{currentProject=pid});
   if(kind==='work')return work.open(pid,id);
   if(kind==='week'){
    if(!await setPage('review'))return;
    if(mode==='time')await changeMode('year');
    await openWeek(date,true);
    return locateNote('weekly-note',{hit,target,ordinal});
   }
   if(kind==='deadline'){
    if(!project(pid)?.deadlines.some(d=>d.id===id))return toast('找不到这个节点');
    await openDeadline(pid,id);
    return locateNote('deadline-note',{hit,target,ordinal});
   }
   await openNotebookLink(pid,date,{hit,target,ordinal});
  }
 });
 const work=setupWorkLinks({project,projects:()=>state.projects,toast,findNotes,
  projectId(input){
   if(input.id==='project-note')return currentProject;
   if(input.id.startsWith('inspector-'))return inspectorProject;
   if(input.id==='record-note')return $('#record-project').value;
   if(input.id==='deadline-note')return deadlineProject;
   return null;
  },automation:automationUI,esc,confirmAction,memory:workMemory,remember:()=>viewMemory.schedule(),
  async save(pid,change){
   if(!await flushDrafts())return false;
   const next=clone(state),p=next.projects.find(p=>p.id===pid);
   if(!p)return false;
   change(p.workLinks??=[]);
   if(!p.workLinks.length)delete p.workLinks;
   return commit(next);
  }
 });
}

// Native styles arrive separately from the shared page; settle them before layout restoration.
const startupStyleName=window.journalMacHost?'macos.css':window.journalWindowsHost?'windows.css':null;
const startupStyle=startupStyleName&&[...document.querySelectorAll('link[rel="stylesheet"]')].find(link=>link.getAttribute('href')===startupStyleName);
if(startupStyle&&!startupStyle.sheet)await new Promise(resolve=>{const done=()=>{clearTimeout(timer);startupStyle.removeEventListener('load',done);startupStyle.removeEventListener('error',done);resolve()},timer=setTimeout(done,3000);startupStyle.addEventListener('load',done,{once:true});startupStyle.addEventListener('error',done,{once:true})});
if(state){
 await automationUI.start();await setPage(restoredView.page||'review');
 // Native launch covers can suspend WebKit frame callbacks; readiness must still settle.
 await new Promise(resolve=>{const timer=setTimeout(resolve,200);requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timer);resolve()}))});
 if(page==='review'){$('#year-calendar').scrollLeft=restoredView.scroll?.year??$('#year-calendar').scrollLeft;$('#month-calendar').scrollTop=restoredView.scroll?.month??$('#month-calendar').scrollTop}
 $('main').scrollTop=restoredView.scroll?.main||0;
 viewMemory.enable();navigation.start();rememberView();
}
window.journalFlush=async()=>{if(!state)return true;const ok=window.journalQuitting||await flushDeadlineDraft()&&await flushDrafts()&&await automationUI.flush()&&await fetch('/api/auto/flush',{method:'POST'}).then(r=>r.ok);const viewSaved=await viewMemory.flush();if(!viewSaved){toast('界面偏好尚未保存，请重试关闭',true);return false}return ok};
window.journalOpenTimelineDate=async (date,range=null,queue=false)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;await setPage('auto');if(page!=='auto')return false;if(range&&(!Number.isInteger(range.start)||!Number.isInteger(range.end)||range.start<0||range.end>1440||range.start>=range.end))return false;return (await automationUI.openDate(date,range?{range}:{queue}))!==false};
window.journalViewReady=true;document.documentElement.classList.remove('app-starting');
if(window.journalSetProject||window.webkit?.messageHandlers?.journalNative){
 const dialogs=new MutationObserver(reportForegroundProject);
 for(const dialog of $$('dialog'))dialogs.observe(dialog,{attributes:true,attributeFilter:['open']});
 for(const event of ['focus','blur','focusin','focusout','visibilitychange','change']){
  window.addEventListener(event,()=>queueMicrotask(reportForegroundProject),true);
 }
 reportForegroundProject();
}
if(window.journalMacHost)window.webkit?.messageHandlers?.journalNative?.postMessage({action:'startupReady',page:document.querySelector('main>section:not([hidden])')?.id||'',pageMs:performance.now()});await notifyWindowsLaunchPainted();await finishWindowsLaunch();


function renderHistory(){const h=state?.history,ready=h&&h.versions?.length&&h.cursor>=0;$('#undo-action').disabled=saving||!ready||h.cursor===0;$('#redo-action').disabled=saving||!ready||h.cursor>=h.versions.length-1;$('#history-list').innerHTML=ready?[...h.versions].map((v,i)=>`<button type="button" class="history-version ${i===h.cursor?'current':''} ${i>h.cursor?'future':''}" data-history-cursor="${i}" ${i===h.cursor?'disabled':''}><span class="history-step">${i===h.cursor?'●':i===0?'○':i}</span><span><strong>${esc(v.label)}</strong><small>${esc(new Date(v.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}))}</small></span><em>${i===h.cursor?'当前':i>h.cursor?'重做至此':'恢复至此'}</em></button>`).reverse().join(''):'<p class="empty">下一次保存后，这里会出现操作记录。</p>';$$('[data-history-cursor]').forEach(b=>b.onclick=()=>restoreVersion(Number(b.dataset.historyCursor),true))}
async function restoreVersion(cursor,ask=false){if(saving||conflict||!state.history||cursor<0||cursor>=state.history.versions.length)return;if($('#record-dialog').open&&recordDirty){toast('请先保存或取消正在填写的记录。');return}if(inspectorDirty||noteDirty){toast('请先保存当前填写，再恢复历史。');return}if(ask&&!await confirmAction('恢复历史版本',`恢复到“${state.history.versions[cursor].label}”？之后的操作可通过重做恢复；在此基础上新增修改会替换后续分支。`))return;saving=true;renderHistory();try{const res=await fetch('/api/history',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,cursor})}),data=await res.json();if(!res.ok){if(res.status===409){conflict=true;showConflict()}throw Error(data.error||'恢复失败')}state=data.state;revision=data.revision;inspectorDirty=false;noteDirty=false;recordDirty=false;filterIds=new Set([...filterIds].filter(id=>project(id)));if(!project(currentProject))currentProject=orderedProjects()[0]?.id||null;if($('#record-dialog').open)$('#record-dialog').close();finishCalendarGesture(true);selected.clear();anchor=null;batch=false;renderAll();automationUI?.stateChanged();toast('已恢复：'+state.history.versions[cursor].label)}catch(e){toast(e.message,true)}finally{saving=false;renderHistory()}}
async function stepHistory(delta){if(await flushDrafts()&&state.history)await restoreVersion(state.history.cursor+delta)}
setupNoteVersions(()=>({state,id:page==='projects'?currentProject:inspectorProject}));
$('#undo-action').onclick=()=>stepHistory(-1);$('#redo-action').onclick=()=>stepHistory(1);$('#open-history').onclick=async()=>{if(!await flushDrafts())return;renderHistory();$('.sidebar-more').open=false;$('#history-dialog').showModal()};
window.addEventListener('keydown',e=>{if(!(e.ctrlKey||e.metaKey)||e.altKey)return;const edit=e.target.closest('input,textarea,[contenteditable=true]');if(edit||document.querySelector('dialog[open]'))return;const key=e.key.toLowerCase();if(key==='z'||key==='y'){e.preventDefault();if(!state?.history)return;stepHistory(key==='y'||e.shiftKey?1:-1)}});

document.addEventListener('click',e=>{const path=e.composedPath();$$('details[open]:not(.fold-panel):not(.auto-project-types):not([data-ui-panel])').forEach(d=>{if(!path.includes(d))d.open=false})});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]'))$$('details[open]:not(.fold-panel):not(.auto-project-types):not([data-ui-panel])').forEach(d=>d.open=false)});

document.addEventListener('click',async e=>{const time=e.target.closest('[data-clear-time]'),note=e.target.closest('[data-clear-note]');if(time){$('#'+time.dataset.clearTime+'-clear-time').click();flushDrafts()}if(note){const field=$('#'+note.dataset.clearNote);if(isDesktopHost()&&['inspector-note','record-note'].includes(field.id)){e.preventDefault();if(!await confirmAction('清除当日备注','将清除当前项目这一天的备注，已记录的时长会保留。'))return}field.value='';field.dispatchEvent(new Event('input',{bubbles:true}));flushDrafts()}});

window.journalStepHistory=stepHistory;

function groupRow(name=''){const count=state.projects.filter(p=>projectGroup(p)===name).length;return `<div class="group-edit-row" data-original="${esc(name)}"><input class="group-name-input" value="${esc(name)}" maxlength="60" aria-label="分组名称" placeholder="例如：科研、申报、报告"><small>${name?count+' 个项目':'新分组'}</small><label class="group-investment"><input type="checkbox" ${countsGroup(state.settings,name)?'checked':''}>计入投入</label><span class="group-order-buttons"><button type="button" class="quiet" data-group-move="-1" aria-label="上移分组">↑</button><button type="button" class="quiet" data-group-move="1" aria-label="下移分组">↓</button></span><button type="button" class="quiet remove-group" aria-label="移除分组">×</button></div>`}
function wireGroupRows(){const rows=$$('#groups-list .group-edit-row');rows.forEach((row,i)=>{const box=row.querySelector('[type=checkbox]'),input=row.querySelector('.group-name-input');
 box.onchange=()=>box.dataset.changed='1';
 input.oninput=()=>{if(!row.dataset.original&&!box.dataset.changed)box.checked=input.value.trim()!=='休闲'};
 row.querySelector('.remove-group').onclick=()=>{row.remove();wireGroupRows()};row.querySelectorAll('[data-group-move]').forEach(button=>{const delta=Number(button.dataset.groupMove);button.disabled=i+delta<0||i+delta>=rows.length;button.onclick=()=>{const target=rows[i+delta];if(delta<0)target.before(row);else target.after(row);wireGroupRows();row.querySelector('input').focus()}})})}
$('#manage-groups').onclick=async()=>{if(!await flushDrafts())return;$('#groups-list').innerHTML=projectGroups(state.projects,state.settings.projectGroups||[]).filter(Boolean).map(groupRow).join('')||groupRow();wireGroupRows();$('#groups-dialog').showModal()};
$('#add-group-row').onclick=()=>{$('#groups-list').insertAdjacentHTML('beforeend',groupRow());wireGroupRows();$$('#groups-list .group-name-input').at(-1).focus()};
$('#groups-form').onsubmit=async e=>{e.preventDefault();const names=[],investment=new Map(),rename=new Map();for(const row of $$('#groups-list .group-edit-row')){const name=row.querySelector('input').value.trim();if(!name)continue;if(names.includes(name)){toast('分组名称不能重复',true);return}names.push(name);const include=row.querySelector('[type=checkbox]').checked;if(!include||name==='休闲')investment.set(name,include);if(row.dataset.original)rename.set(row.dataset.original,name)}const next=clone(state);next.settings.projectGroups=names;if(investment.size)next.settings.groupInvestment=Object.fromEntries(investment);else delete next.settings.groupInvestment;for(const p of next.projects){if(projectGroup(p))p.group=rename.get(projectGroup(p))||''}if(await commit(next)){$('#groups-dialog').close();toast('分组已保存')}};

for(const id of ['distribution-by-group','deadline-by-group']){const button=$('#'+id);paintGroupingButton(id);button.onclick=async e=>{e.preventDefault();e.stopPropagation();const active=button.getAttribute('aria-pressed')!=='true';if(id==='distribution-by-group'){if(!await flushDrafts())return;const next=clone(state);next.settings[distributionGroupingKey()]=active;await commit(next)}else{uiPreferences.setFlag('deadlineGrouped',active);button.setAttribute('aria-pressed',String(active));button.classList.toggle('active',active);renderUpcoming()}}}

window.journalSaveNote=async input=>{input?._markdownLive?.commit();if(input?.id==='deadline-note')return saveDeadline(false);if(input?.classList.contains('auto-note'))return automationUI.flush();return flushDrafts()};
setupTaskMenu({
 find:(pid,id)=>project(pid)?.deadlines.find(d=>d.id===id),
 edit:async(pid,id,action)=>{
  if(!await leaveInspector())return;
  $('#day-dialog').close();await openDeadline(pid,id);
  if(action==='cancel'){$('#deadline-status').value='cancelled';paintDeadlineOutcome();$('#deadline-cancel-reason').focus()}
  else if(action==='done'){$('#deadline-status').value='done';$('#deadline-completed-date').value=today;paintDeadlineOutcome();$('#deadline-completed-date').focus()}
  else if(action==='date'){$('#deadline-completed-date').focus()}
 },
 restore:async(pid,id)=>{
  if(!await leaveInspector()||!await leaveDirtyNote())return;
  const next=clone(state),d=next.projects.find(p=>p.id===pid)?.deadlines.find(d=>d.id===id);if(!d)return;
  setDeadlineStatus(d,'pending');await commit(next);
 }
});
setupComfort({week:()=>weeklyUI.getView()});
setupSlash({
 projects:()=>state?.projects||[],entries:()=>state?.entries||[],
 open:(pid,date,section)=>openNotebookLink(pid,date,{section})
});
async function openNotebookLink(pid,date,locate){
  if(!project(pid)||date&&!state.entries.some(e=>e.projectId===pid&&e.date===date)){
   toast('找不到引用的笔记，原链接已保留');return;
  }
  const deadline=$('#deadline-dialog'),record=$('#record-dialog');
  if(deadline.open){
   if(!$('#deadline-id').value){toast('请先保存新节点，再打开引用');return}
   if(!await flushDeadlineDraft())return;
  }
  if(!await flushDrafts())return;
  if(deadline.open)deadline.close();
  if(record.open)record.close();
  if(date){await openRecord(date,pid);return locateNote('record-note',locate)}
  if(await setPage('projects',()=>{currentProject=pid})){
   const detail=$('#project-detail'),section=$('#project-note')?.closest('.project-detail-section');
   if(section)detail.scrollTop+=section.getBoundingClientRect().top-detail.getBoundingClientRect().top-12;
   await locateNote('project-note',locate);
  }
}
setupDatePickers();setupMarkdownEditors();

// Escape consumes one interaction layer, leaving saved records and drafts intact.
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||e.isComposing)return;
 if(document.querySelector('.work-suggest,#work-editor[open] #wl-icons:not([hidden])'))return;
 const imageViewer=document.querySelector('.note-image-viewer[open]');
 if(imageViewer){e.preventDefault();e.stopImmediatePropagation();imageViewer.close();return}
 const modal=document.querySelector('dialog[open]'),scope=modal||document;
 const menus=[...scope.querySelectorAll('details[open]:not(.fold-panel):not(.auto-project-types):not([data-ui-panel])')];
 const consume=()=>{e.preventDefault();e.stopImmediatePropagation()};
 if(closeTaskMenu()||cancelDatePicker()||cancelNoteTable()||cancelNotePaste()){consume();return}
 const viewMenu=window.journalWindowsHost&&scope.querySelector('.windows-inspector-view.is-open');
 if(viewMenu){consume();const trigger=viewMenu.querySelector('.windows-inspector-view-trigger');trigger.click();trigger.focus({preventScroll:true});return}
 if(menus.length){consume();const menu=menus.at(-1);menu.open=false;menu.querySelector('summary')?.focus({preventScroll:true});return}
 // Finish the current Markdown paragraph before Escape reaches page deselection.
 const paragraph=e.target.closest?.('textarea.md-paragraph-source,.markdown-live [contenteditable=true]');
 if(paragraph){consume();paragraph.closest('.markdown-editor')?.querySelector(':scope>textarea')?._markdownLive?.commit();return}
 // Keep each dialog's existing cancel/save handling and block underlying page handlers.
 if(modal){e.stopImmediatePropagation();return}
 if(calendarGesture){consume();finishCalendarGesture(true);return}
 if(page==='auto'){consume();automationUI?.cancelSelection();return}
 if(page==='review'&&selectedYearRange){consume();yearWeekRange.cancel();setYearRange(null);return}
 consume();yearWeekRange.cancel();hideTooltip();window.getSelection()?.removeAllRanges();document.activeElement?.blur();
 if(page==='review'){void(async()=>{if(!await leaveInspector())return;batch=false;selectedWeek=null;selected.clear();anchor=null;reviewDeselected=true;inspectedExplicit=false;if(mode==='time'){timeReviewOptions.selectedDate='';timeReview.hideTip();renderReview(false)}else{renderBatch();renderInspector(true)}})()}
 if(page==='projects'){void(async()=>{if(!await leaveDirtyNote())return;currentProject=null;sortMode=false;renderProjects()})()}
},true);

// Keep the legend preview identical in year/month views, including keyboard access.
setupEffortLegend($('.legend'),$('.calendar-surface'),()=>state?.settings?.estimates||{});
const deadlineLegend=$('.ddl-legend-trigger');
let deadlineLegendHovered=false;
function syncDeadlineLegendPreview(){ $('#page-review').classList.toggle('ddl-preview-active',deadlineLegendHovered||deadlineLegend.matches(':focus-visible')); }
deadlineLegend.addEventListener('pointerenter',()=>{deadlineLegendHovered=true;syncDeadlineLegendPreview()});
deadlineLegend.addEventListener('pointerleave',()=>{deadlineLegendHovered=false;syncDeadlineLegendPreview()});
deadlineLegend.addEventListener('focus',syncDeadlineLegendPreview);
deadlineLegend.addEventListener('blur',syncDeadlineLegendPreview);

$('#inspector-tasks-show-done').onclick=()=>{uiPreferences.setFlag('dayTasksDone',!uiPreferences.flag('dayTasksDone'));renderDayTasks()};

window.journalOpenTodayDeadlines=async()=>{
 if(!await flushDrafts())return false;
 await setPage('review');if(page!=='review')return false;
 dayClock.check();const date=dateKey(new Date());mode='month';filterIds.clear();batch=false;selected.clear();anchor=null;focusInspectorDate(date);
 const due=deadlineRows(state.projects,false).find(x=>x.d.date===date&&isCalendarDeadline(x.d));if(due)inspectorProject=due.p.id;
 viewYear=Number(date.slice(0,4));viewMonth=date.slice(0,7);renderReview(true);revealInspectorDate({fraction:2/3});return true;
};

if(state)setupCloud({load,revision:()=>revision,confirmAction,toast,refreshCopies:async()=>{const r=await fetch('/api/state');if(r.ok){syncCopies=(await r.json()).syncCopies||[];renderSyncCopies()}}});
