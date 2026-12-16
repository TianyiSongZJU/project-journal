import {toolbarIcon} from './toolbar-icons.js';
import {setChecklistToggle,mountChecklistMenu} from './checklist-controls.js';
import {uiPreferences} from './ui-preferences.js';
import {renderDesktopSaveStatus} from './desktop-icons.js';
import {addDays,dateKey,parseDate,summarize,fmt} from './model.js';
export function weekStart(date){const d=parseDate(date);return addDays(date,-(d.getDay()+6)%7)}
export function weekNumber(date){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+3);const year=d.getUTCFullYear(),first=new Date(Date.UTC(year,0,4,12));first.setUTCDate(first.getUTCDate()-(first.getUTCDay()+6)%7);return {year,number:Math.round((d-first)/604800000)+1}}
export function weekRange(date){const end=addDays(date,6),month=Number(date.slice(5,7)),day=Number(date.slice(8));return `${date.slice(0,4)}年${month}月${day}日 — ${end.slice(0,4)!==date.slice(0,4)?end.slice(0,4)+'年':''}${end.slice(0,7)!==date.slice(0,7)?Number(end.slice(5,7))+'月':''}${Number(end.slice(8))}日`}
// Align the visible numeral and date glyphs, including old-style numeral descenders.
function alignWeekHeader(host){
 const context=host.querySelector('.weekly-week-context');
 if(!context?.getClientRects().length)return;
 const canvas=document.createElement('canvas').getContext('2d');if(!canvas)return;
 const ink=element=>{const text=element.textContent,style=getComputedStyle(element);canvas.font=[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');const metrics=canvas.measureText(text),probe=document.createElement('span');probe.style.cssText='display:inline-block;width:0;height:0;padding:0;border:0;vertical-align:baseline';element.append(probe);const baseline=probe.getBoundingClientRect().top;probe.remove();return {top:baseline-metrics.actualBoundingBoxAscent,bottom:baseline+metrics.actualBoundingBoxDescent}};
 const dateInk=ink(host.querySelector('.weekly-range-dates time')),number=host.querySelector('.weekly-week-number'),numberStyle=getComputedStyle(number);
 canvas.font=[numberStyle.fontStyle,numberStyle.fontWeight,numberStyle.fontSize,numberStyle.fontFamily].join(' ');
 const numberInk=canvas.measureText(number.textContent),outer=host.getBoundingClientRect(),inset=number.getBoundingClientRect().left-numberInk.actualBoundingBoxLeft-outer.left;
 const correction=inset-(dateInk.top-outer.top+host.scrollTop);
 if(Math.abs(correction)>.25)host.style.setProperty('--weekly-top-inset',`${Math.round((parseFloat(getComputedStyle(host).paddingTop)+correction)*2)/2}px`);
 number.style.transform='none';
 const year=ink(host.querySelector('.weekly-range-year')),digits=ink(number);
 const dateTop=ink(host.querySelector('.weekly-range-dates time')).top;
 const offset=(dateTop+year.bottom-digits.top-digits.bottom)/2+1;
 number.style.transform=`translateY(${Math.round(offset*2)/2}px)`;
 const summary=host.querySelector('.weekly-summary'),stepper=host.querySelector('.weekly-stepper');
 if(summary){
  summary.style.transform='none';
  const parts=[...summary.querySelectorAll('.weekly-hours-number,small,.weekly-estimate-hint')].filter(el=>el.getClientRects().length).map(ink);
  if(parts.length){
   const top=Math.min(...parts.map(part=>part.top)),bottom=Math.max(...parts.map(part=>part.bottom)),target=year.bottom;
   summary.style.transform=`translateY(${Math.round((target-bottom)*2)/2}px)`;
   if(stepper){stepper.style.transform='none';const box=stepper.getBoundingClientRect();stepper.style.transform=`translateY(${Math.round((target-(bottom-top)/2-box.top-box.height/2)*2)/2}px)`}
  }
 }

}
const empty=()=>({title:'',goals:[],note:''}),copy=(value={})=>({title:value?.title||'',goals:structuredClone(value?.goals||[]),note:value?.note||''});
export function createWeekly(host,{getState,commit,flush,schedule,onViewChange,onSelect,esc,today=dateKey(new Date())}){
 const current=weekStart(today);let selected=current,dirty=false,version=0,draft=empty(),loaded='',rendered='';
 host.innerHTML=`<article class="weekly-page paper-panel"><header class="weekly-page-heading"><div class="weekly-period-row weekly-heading inspector-heading"><div class="weekly-date-title"><strong class="weekly-week-number selected-day-number"></strong><div class="weekly-week-context"><span class="weekly-range"></span></div></div><div class="weekly-summary" aria-label="本周投入摘要"></div><div class="weekly-stepper button-row"><button type="button" data-week-step="-1" aria-label="上一周">‹</button><button type="button" data-week-step="1" aria-label="下一周">›</button></div></div><div class="weekly-title-row"><label class="weekly-title-label"><span class="sr-only">每周标题</span><input id="weekly-title" maxlength="120" placeholder="给这一周起个名字" autocomplete="off"></label></div></header><section class="weekly-goals-section node-section inspector-card"><div class="weekly-section-heading win-node-heading"><h2 class="win-node-title checklist-caption"><i class="checklist-symbol" aria-hidden="true">${toolbarIcon('target')}</i>本周目标</h2><small class="weekly-goal-count win-node-count"></small><button type="button" class="checklist-visibility-toggle weekly-show-done checklist-show-done" aria-pressed="false">已完成</button><button type="button" class="weekly-add-goal quiet win-node-add"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg><span>添加目标</span></button></div><div class="weekly-goals"></div></section><section class="weekly-note-section"><label class="editor-label journal-note-editor" for="weekly-note"><span class="editor-heading"><strong>本周手记</strong><span class="weekly-save-status" role="status" aria-live="polite"></span></span><textarea id="weekly-note" rows="12" maxlength="200000" placeholder="这一周的进展、感受，或下一步的想法…"></textarea></label></section></article>`;
 window.addEventListener('resize',()=>alignWeekHeader(host));document.fonts?.ready.then(()=>alignWeekHeader(host));
 const $=s=>host.querySelector(s),status=text=>{const el=$('.weekly-save-status');renderDesktopSaveStatus(el,text);const label=document.createElement('span');label.className='sr-only';label.textContent=text;el.append(label)};
 function changed(){dirty=true;version++;status('保存中…');schedule();updateGoalCount()}
 function applyGoalVisibility(){const show=uiPreferences.flag('weeklyGoalsDone'),button=$('.weekly-show-done');button.setAttribute('aria-pressed',String(show));setChecklistToggle(button,{show,count:draft.goals.filter(g=>g.done).length,noun:'目标'});mountChecklistMenu($('.weekly-section-heading'),[button],{before:$('.weekly-add-goal')});host.querySelectorAll('.weekly-goal').forEach(row=>row.hidden=row.classList.contains('is-done')&&!show)}
 function updateGoalCount(){applyGoalVisibility();const goals=draft.goals.filter(g=>g.text.trim());$('.weekly-goal-count').textContent=goals.length?`${goals.filter(g=>g.done).length} / ${goals.length} 已完成`:'未设置'}
 function renderGoals(){
  $('.weekly-goals').innerHTML=draft.goals.map(g=>`<div class="weekly-goal ${g.done?'is-done':''}" data-goal="${g.id}"><input type="checkbox" aria-label="完成目标：${esc(g.text||'新目标')}" ${g.done?'checked':''}><input type="text" aria-label="周目标" maxlength="300" placeholder="写下一件想做的事" value="${esc(g.text)}"><button type="button" class="quiet" aria-label="删除目标"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8"/></svg></button></div>`).join('');
  $('.weekly-goals').querySelectorAll('[data-goal]').forEach(row=>{const goal=draft.goals.find(g=>g.id===row.dataset.goal);row.querySelector('[type=text]').oninput=e=>{goal.text=e.target.value;row.querySelector('[type=checkbox]').setAttribute('aria-label','完成目标：'+(goal.text||'新目标'));changed()};row.querySelector('[type=checkbox]').onchange=e=>{goal.done=e.target.checked;row.classList.toggle('is-done',goal.done);changed()};row.querySelector('button').onclick=()=>{draft.goals=draft.goals.filter(g=>g.id!==goal.id);changed();renderGoals()}});updateGoalCount();$('.weekly-add-goal').disabled=draft.goals.length>=100;
 }
 function render(){
  const state=getState();if(!state)return;const stored=copy(state.weekly?.[selected]);
  if(loaded!==selected||!dirty&&JSON.stringify(stored)!==rendered){draft=stored;loaded=selected;rendered=JSON.stringify(stored);$('#weekly-title').value=draft.title;$('#weekly-note').value=draft.note;$('#weekly-note')._markdownResetMode?.();renderGoals();status(state.weekly?.[selected]?'已保存':'输入后自动保存')}
  const {year,number}=weekNumber(selected);$('.weekly-week-number').textContent=number;$('.weekly-date-title').setAttribute('aria-label',`${year} 年第 ${number} 周`);const end=addDays(selected,6),startLabel=`${Number(selected.slice(5,7))}月${Number(selected.slice(8))}日`,endLabel=`${Number(end.slice(5,7))}月${Number(end.slice(8))}日`,years=selected.slice(0,4)===end.slice(0,4)?selected.slice(0,4):selected.slice(0,4)+'—'+end.slice(0,4);$('.weekly-range').innerHTML=`<span class="weekly-range-dates"><time datetime="${selected}" aria-label="开始日期：${selected}">${startLabel}</time><span aria-hidden="true">—</span><time datetime="${end}" aria-label="结束日期：${end}">${endLabel}</time></span><span class="weekly-range-year">${years}</span>`;


  const rows=state.entries.filter(e=>e.date>=selected&&e.date<=addDays(selected,6)),summary=summarize(rows,state.settings.estimates||{});
  $('.weekly-summary').innerHTML=`<span>投入 <strong><span class="weekly-hours-number">${fmt(summary.total)}</span><small>小时</small></strong>${summary.estimated?'<small>含估算</small>':''}</span>${summary.missing?`<span class="weekly-estimate-hint">${summary.missing} 条记录待配置估算</span>`:''}`;
  alignWeekHeader(host);
  host.querySelectorAll('[data-week-step]').forEach(b=>b.disabled=addDays(selected,Number(b.dataset.weekStep)*7)<'1900-01-01'||addDays(selected,Number(b.dataset.weekStep)*7)>'2200-12-31');
 }
 async function select(date){if(!await flush())return false;selected=weekStart(date);render();onViewChange();return true}

 $('#weekly-title').oninput=e=>{draft.title=e.target.value;changed()};$('#weekly-note').addEventListener('input',e=>{draft.note=e.target.value;changed()});
 $('.weekly-show-done').onclick=()=>{uiPreferences.setFlag('weeklyGoalsDone',!uiPreferences.flag('weeklyGoalsDone'));applyGoalVisibility()};
 $('.weekly-add-goal').onclick=()=>{
  if(!uiPreferences.flag('weeklyGoalsPending',true))uiPreferences.setFlag('weeklyGoalsPending',true);
  draft.goals.push({id:crypto.randomUUID(),text:'',done:false});renderGoals();changed();$('.weekly-goal:last-child [type=text]')?.focus()};
 host.querySelectorAll('[data-week-step]').forEach(button=>button.onclick=()=>onSelect(addDays(selected,Number(button.dataset.weekStep)*7)));
 return {render,select,writeDraft(next){if(!dirty)return;next.weekly??={};next.weekly[selected]=copy(draft)},isDirty:()=>dirty,getView:()=>selected,restore(date){if(/^\d{4}-\d{2}-\d{2}$/.test(date||''))selected=weekStart(date)},async save(){if(!dirty)return true;const edit=version,key=selected,value=copy(draft),next=structuredClone(getState());next.weekly??={};if(value.title.trim()||value.note.trim()||value.goals.length)next.weekly[key]=value;else delete next.weekly[key];status('保存中…');const ok=await commit(next);if(ok&&version===edit){dirty=false;rendered=JSON.stringify(value);status('已保存')}else if(!ok)status('保存失败，内容仍保留在这里');return ok}};
}
