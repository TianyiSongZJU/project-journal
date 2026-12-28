import {dateKey,parseDate,addDays} from './model.js';
const offsets=new Map([['前天',-2],['昨天',-1],['今天',0],['明天',1],['后天',2],['大后天',3]]);
export function normalizeCalendarValue(value,kind='date',today){
 const text=value.trim().replace(/[/.]/g,'-');
 if(kind==='date'&&/^[前昨今明后大本这上下]/.test(text)){
  const base=today||dateKey(new Date());
  if(offsets.has(text))return addDays(base,offsets.get(text));
  const week=text.match(/^([本这上下])(?:周|星期)([一二三四五六日天])$/);
  if(week){
   const shift=week[1]==='下'?7:week[1]==='上'?-7:0;
   const day='一二三四五六日'.indexOf(week[2].replace('天','日'));
   return addDays(base,shift+day-(parseDate(base).getDay()+6)%7);
  }
 }
 const compact=kind==='month'?/^(\d{4})(\d{2})$/:/^(\d{4})(\d{2})(\d{2})$/;
 const match=text.match(kind==='month'?/^(\d{4})-(\d{1,2})$/:/^(\d{4})-(\d{1,2})-(\d{1,2})$/)||text.match(compact);
 if(!match)return '';
 const month=match[1]+'-'+match[2].padStart(2,'0');
 const full=month+'-'+(kind==='month'?'01':match[3].padStart(2,'0'));
 const date=parseDate(full);
 return Number.isFinite(date.getTime())&&dateKey(date)===full?(kind==='month'?month:full):'';
}
export function calendarMonthDays(month){
 const first=month+'-01',weekday=(parseDate(first).getDay()+6)%7;
 return Array.from({length:42},(_,index)=>addDays(first,index-weekday));
}
const icon='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 3v3m9-3v3M3.5 8h13M5 4.5h10a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 15 17.5H5A1.5 1.5 0 0 1 3.5 16V6A1.5 1.5 0 0 1 5 4.5Z"/><path d="M6.5 11h.01m3.49 0h.01m3.49 0h.01M6.5 14h.01m3.49 0h.01"/></svg>';
let active=null,suppressFocusOpen=false;
export function cancelDatePicker(restoreFocus=true){
 if(!active)return false;
 const {panel,trigger}=active;
 active=null;
 if(typeof panel.hidePopover==='function'&&panel.matches(':popover-open'))panel.hidePopover();
 panel.remove();trigger.setAttribute('aria-expanded','false');
 if(restoreFocus&&trigger.isConnected)trigger.focus({preventScroll:true});
 return true;
}
export function setupDatePickers(root=document){
 const nativeValue=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');
 const valueOf=input=>nativeValue.get.call(input);
 function validate(input,commit=false){
  const value=valueOf(input),normalized=normalizeCalendarValue(value,input.dataset.calendarKind);
  let message='';
  if(value&&!normalized)message=input.dataset.calendarKind==='month'?'请输入年月，例如 2026-12':'请输入日期，例如 2026-12-06';
  else if(normalized&&((input.min&&normalized<input.min)||(input.max&&normalized>input.max)))message='日期超出可选范围';
  input.setCustomValidity(message);
  if(commit){input.setAttribute('aria-invalid',String(!!message));if(normalized&&!message)nativeValue.set.call(input,normalized)}
  return !message;
 }
 function enhance(input){
  if(input.dataset.calendarKind)return;
  // WebKit reports unsupported month inputs as "text"; preserve the declared kind.
  const kind=input.getAttribute('type');
  input.dataset.calendarKind=kind;input.type='text';input.inputMode=kind==='month'?'numeric':'text';
  if(kind==='date'&&!input.title)input.title='可输入日期、今天、明天或下周五等';
  input.autocomplete='off';input.spellcheck=false;input.placeholder ||= kind==='month'?'YYYY-MM':'YYYY-MM-DD';
  input.classList.add('shared-date-input');
  const control=document.createElement('span');control.className='shared-date-control';
  input.before(control);control.append(input);
  const trigger=document.createElement('button');trigger.type='button';trigger.className='date-picker-trigger';
  trigger.setAttribute('aria-label',kind==='month'?'打开月份选择':'打开日历');
  trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-expanded','false');
  trigger.innerHTML=icon;control.append(trigger);
  Object.defineProperty(input,'value',{configurable:true,get(){return normalizeCalendarValue(nativeValue.get.call(this),kind)||nativeValue.get.call(this)},set(value){
   const normalized=normalizeCalendarValue(String(value),kind);
   nativeValue.set.call(this,normalized||value);validate(this);
  }});
  input.addEventListener('input',()=>{validate(input);if(active?.input===input)active.refresh();if(input.getAttribute('aria-invalid')==='true'&&input.validity.valid)input.removeAttribute('aria-invalid')});
  const reveal=()=>{
   if(!suppressFocusOpen&&!input.disabled&&!input.readOnly)open(input,trigger,false);
  };
  input.addEventListener('focus',reveal);
  input.addEventListener('click',reveal);
  input.addEventListener('keydown',event=>{
   if(event.key==='ArrowDown'&&event.altKey){event.preventDefault();open(input,trigger)}
   if(event.isComposing)return;
   if(event.key==='Enter'&&!validate(input,true)){event.preventDefault();input.reportValidity()}
  });
  trigger.onclick=()=>{
   if(input.disabled||input.readOnly)return;
   if(active?.input===input){cancelDatePicker();return}
   open(input,trigger);
  };
  validate(input);
 }
 function open(input,trigger,focusCalendar=true){
  if(active?.input===input){
   if(focusCalendar)active.panel.querySelector('[aria-pressed=true],.calendar-year')?.focus({preventScroll:true});
   return;
  }
  cancelDatePicker(false);
  const kind=input.dataset.calendarKind,today=dateKey(new Date());
  let view=(normalizeCalendarValue(valueOf(input),kind)||today).slice(0,7);
  const lower=(input.min||'1900-01-01').slice(0,7),upper=(input.max||'2200-12-31').slice(0,7);
  view=view<lower?lower:view>upper?upper:view;
  const panel=document.createElement('div');panel.className='shared-calendar';
  panel.setAttribute('role','dialog');panel.setAttribute('aria-label',kind==='month'?'选择月份':'选择日期');
  panel.setAttribute('popover','manual');
  (input.closest('dialog')||document.body).append(panel);
  panel.addEventListener('click',event=>event.stopPropagation());
  panel.addEventListener('pointerdown',event=>{
   event.stopPropagation();
   // Keep a pending field change from replacing the pressed calendar button.
   if(event.button===0&&event.target.closest('button'))event.preventDefault();
  });
  panel.addEventListener('keydown',event=>{
   const day=event.target.closest('.calendar-day-grid [data-date]');
   if(!day||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
   event.preventDefault();
   const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];
   const next=addDays(day.dataset.date,delta);
   if((input.min&&next<input.min)||(input.max&&next>input.max))return;
   if(!next.startsWith(view)){view=next.slice(0,7);draw()}
   panel.querySelector('[data-date="'+next+'"]')?.focus({preventScroll:true});
  });
  active={input,trigger,panel,refresh:()=>{
   const value=normalizeCalendarValue(valueOf(input),kind);
   if(value){view=value.slice(0,7);view=view<lower?lower:view>upper?upper:view;draw();}
  }};
  trigger.setAttribute('aria-expanded','true');
  function choose(value){
   cancelDatePicker(false);
   suppressFocusOpen=true;
   try{
    input.value=value;
    input.removeAttribute('aria-invalid');
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
    if(input.isConnected)input.focus({preventScroll:true});
   }finally{suppressFocusOpen=false}
  }

  function draw(keepHeader=false){
   const year=Number(view.slice(0,4)),month=Number(view.slice(5));
   if(keepHeader)panel.querySelectorAll('.calendar-weekdays,.calendar-day-grid,.calendar-month-grid,.calendar-footer').forEach(el=>el.remove());
   else panel.innerHTML='<div class="calendar-navigation"><button type="button" data-step="-1" aria-label="上一'+(kind==='month'?'年':'月')+'">‹</button><div><input class="calendar-year" type="number" aria-label="年份" min="'+lower.slice(0,4)+'" max="'+upper.slice(0,4)+'" value="'+year+'"><span>年</span>'+(kind==='date'?'<input class="calendar-month" type="number" aria-label="月份" min="1" max="12" value="'+month+'"><span>月</span>':'')+'</div><button type="button" data-step="1" aria-label="下一'+(kind==='month'?'年':'月')+'">›</button></div>';
   if(kind==='date'){
    const weekdays=document.createElement('div');weekdays.className='calendar-weekdays';
    weekdays.innerHTML=[...'一二三四五六日'].map(day=>'<span>'+day+'</span>').join('');
    panel.append(weekdays);
   }
   const grid=document.createElement('div');grid.className=kind==='month'?'calendar-month-grid':'calendar-day-grid';
   const values=kind==='month'?Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0')):calendarMonthDays(view);
   for(const value of values){
    const day=document.createElement('button');day.type='button';
    day.dataset.date=value;day.setAttribute('aria-label',value);
    const selected=value===normalizeCalendarValue(valueOf(input),kind);
    day.setAttribute('aria-pressed',String(selected));
    day.textContent=kind==='month'?Number(value.slice(5))+' 月':Number(value.slice(-2));
    day.classList.toggle('outside-month',kind==='date'&&!value.startsWith(view));
    const isToday=value===(kind==='month'?today.slice(0,7):today);
    day.classList.toggle('is-today',isToday);
    if(isToday){
     day.setAttribute('aria-current','date');
     if(kind==='date')day.innerHTML='<span>'+day.textContent+'</span><small class="calendar-today-label">今天</small>';
    }
    day.disabled=!!((input.min&&value<input.min)||(input.max&&value>input.max));
    day.onclick=()=>choose(value);grid.append(day);
   }
   panel.append(grid);
   const footer=document.createElement('div');footer.className='calendar-footer';
   const current=document.createElement('button');current.type='button';current.textContent=kind==='month'?'本月':'今天';
   const currentValue=kind==='month'?today.slice(0,7):today;
   current.disabled=!!((input.min&&currentValue<input.min)||(input.max&&currentValue>input.max));
   current.onclick=()=>choose(currentValue);footer.append(current);
   if(!input.required){
    const clear=document.createElement('button');clear.type='button';clear.textContent='清除';clear.onclick=()=>choose('');footer.append(clear);
   }
   panel.append(footer);
   const yearInput=panel.querySelector('.calendar-year');
   yearInput.oninput=event=>{
    const y=event.target.value;
    if(!/^\d{4}$/.test(y)||Number(y)<Number(lower.slice(0,4))||Number(y)>Number(upper.slice(0,4)))return;
    view=y+'-'+view.slice(5);view=view<lower?lower:view>upper?upper:view;draw(true);
   };
   yearInput.onchange=event=>{
    const y=Number(event.target.value);
    if(!Number.isInteger(y)||y<Number(lower.slice(0,4))||y>Number(upper.slice(0,4))){draw();return}
    view=String(y)+'-'+view.slice(5);view=view<lower?lower:view>upper?upper:view;draw(true);
   };
   const monthSelect=panel.querySelector('.calendar-month');
   if(monthSelect)monthSelect.oninput=event=>{
    const next=Number(event.target.value);
    if(!Number.isInteger(next)||next<1||next>12)return;
    view=year+'-'+String(next).padStart(2,'0');view=view<lower?lower:view>upper?upper:view;draw(true);
   };
   if(monthSelect)monthSelect.onchange=event=>{
    const next=Number(event.target.value);
    if(!Number.isInteger(next)||next<1||next>12){draw();return}
    view=year+'-'+String(next).padStart(2,'0');view=view<lower?lower:view>upper?upper:view;draw(true);
   };
   for(const button of panel.querySelectorAll('[data-step]')){
    const d=parseDate(view+'-01');d.setMonth(d.getMonth()+Number(button.dataset.step)*(kind==='month'?12:1));
    const next=dateKey(d).slice(0,7);button.disabled=next<lower||next>upper;
    button.onclick=()=>{view=next;draw()};
   }
  }
  draw();
  if(typeof panel.showPopover==='function')panel.showPopover();
  const r=trigger.closest('.shared-date-control').getBoundingClientRect(),p=panel.getBoundingClientRect();
  const width=Math.min(280,innerWidth-24);
  panel.style.width=width+'px';
  panel.style.left=Math.max(12,Math.min(r.left,innerWidth-width-12))+'px';
  panel.style.top=Math.max(12,r.bottom+p.height+6<innerHeight?r.bottom+6:r.top-p.height-6)+'px';
  if(focusCalendar)panel.querySelector('.calendar-day-grid [aria-pressed=true],.calendar-month-grid [aria-pressed=true],.calendar-year')?.focus({preventScroll:true});
 }
 function scan(scope){
  if(scope.matches?.('input[type=date],input[type=month]'))enhance(scope);
  scope.querySelectorAll?.('input[type=date],input[type=month]').forEach(enhance);
 }
 scan(root);
 new MutationObserver(changes=>{
  if(active&&!active.input.isConnected)cancelDatePicker();
  for(const change of changes)for(const node of change.addedNodes)if(node.nodeType===1)scan(node);
 }).observe(root,{childList:true,subtree:true});
 root.addEventListener('change',event=>{
  if(event.target.matches?.('.shared-date-input')&&!validate(event.target,true)){event.stopImmediatePropagation();event.preventDefault();event.target.reportValidity()}
 },true);
 root.addEventListener('pointerdown',event=>{
  if(active&&!active.panel.contains(event.target)&&!active.trigger.closest('.shared-date-control').contains(event.target))cancelDatePicker();
 },true);
 root.addEventListener('focusin',event=>{
  if(active&&!active.panel.contains(event.target)&&!active.trigger.closest('.shared-date-control').contains(event.target))cancelDatePicker(false);
 });
 root.addEventListener('click',event=>{
  if(active?.input.closest('dialog')&&!active.input.closest('dialog').open)cancelDatePicker();
 });
 window.addEventListener('resize',()=>cancelDatePicker());
 return {refresh:()=>scan(root)};
}
