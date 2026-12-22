import {setNotePreview} from './note-header.js';

// Only the narrow rail handles input. A nearby pointer reveals a muted hint.
export function setupOutlineIndex({read,jump}){
 const host=document.createElement('div');
 host.className='note-index';
 host.hidden=true;
 host.innerHTML='<div class="index-rail" aria-hidden="true"></div><div class="index-pages daily-outline" aria-label="记录大纲"><div></div></div>';
 document.body.append(host);
 const [rail,pages]=host.children,track=pages.firstElementChild;
 const note=document.getElementById('inspector-note');
 const pitch=8,reach=36,entryMargin=4,holdMargin=7;
 const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
 let dates=[],first=0,index=-1,slots=0,offset=0,delay,center,top;
 function dismiss(){
  clearTimeout(delay);delay=null;
  if(host.classList.contains('previewing')){
   host.classList.remove('previewing');
   setNotePreview(note,null);
  }
  rail.classList.remove('active');
  index=-1;offset=0;
 }
 function close(){
  if(host.hidden)return;
  dismiss();host.hidden=true;
 }
 function paint(){
  const start=Math.max(0,index-3);
  track.innerHTML=dates.slice(start,index+4).map(d=>d.html).join('');
  const current=track.children[index-start];
  for(const [j,row] of [...track.children].entries()){
   row.style.opacity=[1,.63,.4,.22][Math.abs(j+start-index)];
  }
  current.setAttribute('aria-current','date');
  // Align the first line, even at the ends or with mixed heading counts.
  track.style.transform='translateY('+(Math.round(pages.clientHeight*.36)-current.offsetTop)+'px)';
 }
 function show(i){
  if(index===i)return;
  index=i;
  attract(index-first);
  rail.classList.add('active');
  if(host.classList.contains('previewing'))paint();
  else if(!delay)delay=setTimeout(()=>{
   delay=null;
   setNotePreview(note,'记录大纲');
   host.classList.add('previewing');
   paint();
  },120);
 }
 function attract(peak){
  for(const [j,tick] of [...rail.children].entries()){
   const weight=Math.exp(-.5*((j-peak)/1.15)**2);
   tick.style.setProperty('--pull',weight.toFixed(3));
  }
 }
 function open(rect,height,width){
  const {items,date}=read();
  if(!items.length)return;
  dates=items;
  slots=Math.min(items.length,23,Math.floor((height-8)/pitch));
  const inset=Math.round((height-slots*pitch)/2);
  top=rect.top+inset;
  center=rect.left-width/2;
  Object.assign(host.style,{top:rect.top+'px',height:height+'px',left:(rect.left-width)+'px',width:(rect.width+width)+'px'});
  host.style.setProperty('--rail',width+'px');
  rail.style.setProperty('--inset',rect.inset+'px');
  rail.style.setProperty('--hold-margin',holdMargin+'px');
  rail.style.height=slots*pitch+'px';
  rail.style.top=inset+'px';
  rail.innerHTML='<i></i>'.repeat(slots);
  const near=dates.findIndex(d=>d.date>=date);
  first=clamp((near<0?items.length-1:near)-Math.floor(slots/2),0,items.length-slots);
  host.hidden=false;
 }
 const slotAt=y=>clamp(Math.floor((y-top)/pitch),0,slots-1);
 document.addEventListener('pointermove',e=>{
  if(e.pointerType==='touch'||e.buttons)return;
  const x=e.clientX,y=e.clientY;
  if(host.hidden){
   if(!e.target.closest('#month-inspector,#review-bottom,#page-review'))return;
   const editor=note.closest('.markdown-editor');
   if(!editor||!editor.getClientRects().length)return;
   const box=editor.getBoundingClientRect();
   if(x<box.left-reach-11||x>box.left+reach||y<box.top||y>box.bottom)return;
   if(document.querySelector('dialog[open],.checklist-menu[open],.project-picker[open]'))return;
   const panel=editor.closest('#month-inspector').getBoundingClientRect();
   const width=Math.min(20,box.left-panel.left),start=Math.max(box.top,panel.top,0);
   const height=Math.min(box.bottom,panel.bottom,innerHeight)-start;
   if(width<10||height<60)return;
   open({left:box.left,top:start,width:box.width,inset:box.left-panel.left},height,width);
   if(host.hidden)return;
  }
  const dx=Math.abs(x-center),dy=Math.max(top-y,y-top-slots*pitch,0);
  if(dx>reach||dy>reach)return close();
  // A slightly wider release zone prevents small sideways movements closing the preview.
  const margin=host.classList.contains('previewing')?holdMargin:entryMargin;
  if(!dy&&dx<=rail.offsetWidth/2+margin){
   const next=first+slotAt(y);
   if(index<0||(e.movementY&&index!==next)){offset=0;show(next)}
  }else{
   if(index>=0)dismiss();
   rail.style.opacity=String(.1+.19*(1-Math.max(dx,dy)/reach));
  }
 },{passive:true});
 rail.addEventListener('wheel',e=>{
  if(e.ctrlKey||index<0)return;
  e.preventDefault();e.stopPropagation();
  offset+=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?pages.clientHeight:1);
  const step=Math.trunc(offset/32);
  if(!step)return;
  offset-=step*32;
  const next=clamp(index+step,0,dates.length-1);
  first=clamp(next-slotAt(e.clientY),0,dates.length-slots);
  show(next);
 },{passive:false});
 rail.onclick=()=>{
  if(index<0)return;
  const date=dates[index].date;
  close();void jump(date);
 };
 document.addEventListener('pointerdown',e=>{if(!rail.contains(e.target))close()},true);
 document.addEventListener('keydown',e=>{
  if(index>=0&&e.key==='Escape'){e.stopImmediatePropagation();e.preventDefault()}
  close();
 },true);
 document.addEventListener('scroll',e=>{if(!host.hidden&&!host.contains(e.target))close()},true);
 window.addEventListener('blur',close);
 window.addEventListener('resize',close);
 document.addEventListener('pointerleave',close);
 return close;
}
