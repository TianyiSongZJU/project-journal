// One top-layer preview for rendered notes, including editors inside dialogs.
import {toolbarIcon} from './toolbar-icons.js';

export function setupNoteImageViewer(){
 let viewer;
 document.addEventListener('dblclick',event=>{
  const target=event.target;
  if(target.closest('.image-resize-handle,button'))return;
  const image=target.closest('.markdown-live img,.markdown-preview img,img.md-image')
   ||target.closest('.markdown-live .image-wrapper')?.querySelector('img');
  if(!image?.naturalWidth||!image.currentSrc)return;
  event.preventDefault();
  event.stopPropagation();
  viewer??=createViewer();
  viewer(image);
 },true);
}

function createViewer(){
 const dialog=document.createElement('dialog');
 dialog.className='note-image-viewer';
 dialog.setAttribute('aria-label','图片预览');
 dialog.innerHTML=`<img draggable="false" referrerpolicy="no-referrer">
  <div class="note-image-tools">
   <button type="button" aria-label="缩小">−</button>
   <button type="button" title="适应窗口" aria-label="适应窗口"></button>
   <button type="button" aria-label="放大">+</button>
   <button type="button" aria-label="关闭图片" autofocus>${toolbarIcon('close')}</button>
  </div>`;
 document.body.append(dialog);
 const img=dialog.querySelector('img'),[minus,fit,plus,close]=dialog.querySelectorAll('button');
 let width,height,naturalWidth,naturalHeight,scale,x,y,drag;
 function render(){
  const limit=(offset,size,viewport)=>{
   const max=Math.max(0,(size*scale-viewport)/2);
   return Math.max(-max,Math.min(max,offset));
  };
  x=limit(x,width,dialog.clientWidth);
  y=limit(y,height,dialog.clientHeight);
  img.style.transform=`translate(${x}px,${y}px) scale(${scale})`;
  img.style.cursor=drag?'grabbing':width*scale>dialog.clientWidth||height*scale>dialog.clientHeight?'grab':'zoom-in';
  fit.textContent=Math.round(scale*100)+'%';
  minus.disabled=scale<=.25;
  plus.disabled=scale>=6;
 }
 function reset(){scale=1;x=y=0;render()}
 function zoom(factor,dx=0,dy=0){
  const next=Math.max(.25,Math.min(6,scale*factor));
  x=dx+(x-dx)*next/scale;
  y=dy+(y-dy)*next/scale;
  scale=next;
  render();
 }
 function layout(){
  if(!dialog.open)return;
  const ratio=Math.min(2,(dialog.clientWidth-40)/naturalWidth,(dialog.clientHeight-100)/naturalHeight);
  img.style.width=naturalWidth*ratio+'px';
  img.style.height=naturalHeight*ratio+'px';
  width=img.offsetWidth;
  height=img.offsetHeight;
  reset();
 }
 window.addEventListener('resize',layout);
 minus.onclick=()=>zoom(1/1.25);
 plus.onclick=()=>zoom(1.25);
 fit.onclick=reset;
 close.onclick=()=>dialog.close();
 dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
 img.ondblclick=()=>scale===1?zoom(2):reset();
 dialog.addEventListener('wheel',e=>{
  e.preventDefault();
  const delta=e.deltaY*(e.deltaMode?16:1);
  zoom(Math.exp(-Math.max(-100,Math.min(100,delta))*.003),e.clientX-dialog.clientWidth/2,e.clientY-dialog.clientHeight/2);
 },{passive:false});
 img.onpointerdown=e=>{
  if(e.button!==0||drag)return;
  img.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,left:e.clientX-x,top:e.clientY-y};
 };
 img.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  x=e.clientX-drag.left;y=e.clientY-drag.top;render();
 };
 img.onlostpointercapture=()=>{drag=null;render()};
 dialog.addEventListener('cancel',event=>{event.preventDefault();event.stopPropagation();dialog.close()});
 dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();dialog.close()}});
 dialog.onclose=()=>{drag=null};
 return source=>{
  img.src=source.currentSrc;
  img.alt=source.alt||'笔记图片';
  naturalWidth=source.naturalWidth;naturalHeight=source.naturalHeight;
  dialog.showModal();
  layout();
 };
}
