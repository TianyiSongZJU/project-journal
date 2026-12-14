import {dateKey,heatLevelRanges} from './model.js';
// Filtering only changes emphasis; records, date selection and totals remain intact.
export function setupEffortLegend(legend,calendar,getEstimates){
 const selected=new Set(),buttons=[];let tip=null,frame=0;
 let preview=null;
 function paintDays(){
  const today=dateKey(new Date());
  for(const day of calendar.querySelectorAll('[data-date][data-level]')){
   const target=day.closest('.month-day-wrap')||day,level=Number(day.dataset.level);
   target.classList.toggle('effort-preview',preview===level&&day.dataset.date<=today);
   target.classList.toggle('effort-muted',selected.size>0&&!selected.has(level));
  }
 }
 function hide(){
  if(tip)tip.hidden=true;
  if(preview!==null){preview=null;paintDays()}
 }
 function show(button){
  if(button.disabled){hide();return}
  preview=Number(button.dataset.effortLevel);
  paintDays();
  if(!tip){tip=document.createElement('div');tip.className='effort-legend-tip';tip.setAttribute('role','tooltip');document.body.append(tip)}
  tip.textContent=button.dataset.rangeLabel;tip.hidden=false;
  const r=button.getBoundingClientRect(),box=tip.getBoundingClientRect();tip.style.left=Math.max(12,Math.min(innerWidth-box.width-12,r.left+r.width/2-box.width/2))+'px';tip.style.top=Math.max(12,r.top-box.height-7)+'px';
 }
 function refresh(){
  const ranges=heatLevelRanges(getEstimates());
  for(const button of buttons){const range=ranges[Number(button.dataset.effortLevel)];button.setAttribute('aria-label',range.label);button.dataset.rangeLabel=range.shortLabel;button.setAttribute('aria-pressed',String(selected.has(range.level)));button.disabled=range.empty;}
  paintDays();
 }
 for(const chip of legend.querySelectorAll('i[data-level]')){
  const button=document.createElement('button');button.type='button';button.className='effort-legend-level';button.dataset.effortLevel=chip.dataset.level;chip.replaceWith(button);button.append(chip);chip.setAttribute('aria-hidden','true');buttons.push(button);
  button.onclick=()=>{preview=null;const value=Number(button.dataset.effortLevel);selected.has(value)?selected.delete(value):selected.add(value);refresh()};
  button.onpointerenter=e=>{if(e.pointerType!=='touch')show(button)};
  button.onfocus=()=>show(button);
  button.onblur=()=>{if(preview===Number(button.dataset.effortLevel)||!legend.matches(':hover'))hide()};
 }
 legend.addEventListener('pointerleave',hide);
 legend.addEventListener('pointerover',e=>{if(!e.target.closest('.effort-legend-level')&&e.target!==legend)hide()});
 const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(refresh)};
 new MutationObserver(schedule).observe(calendar,{childList:true,subtree:true});window.addEventListener('resize',hide);document.addEventListener('scroll',hide,true);
 refresh();return {refresh};
}
