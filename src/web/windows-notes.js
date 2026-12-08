let imageViewer;
function showImage(event){
 const target=event.target;
 const image=target.closest('.markdown-live img,.markdown-preview img')
  ||target.closest('.milkdown-image-block,.milkdown-image-inline,.image-wrapper')?.querySelector('img');
 if(!image?.currentSrc)return;
 event.preventDefault();
 event.stopPropagation();
 if(!imageViewer){
  imageViewer=document.createElement('dialog');
  imageViewer.className='windows-image-viewer';
  const preview=document.createElement('img');
  const close=document.createElement('button');
  close.type='button';close.textContent='×';
  close.setAttribute('aria-label','关闭图片');
  close.onclick=()=>imageViewer.close();
  imageViewer.append(preview,close);
  imageViewer.setAttribute('aria-label','查看图片');
  imageViewer.addEventListener('click',event=>{
   if(event.target===imageViewer)imageViewer.close();
  });
  document.body.append(imageViewer);
 }
 const preview=imageViewer.querySelector('img');
 preview.src=image.currentSrc;
 preview.alt=image.alt||'图片';
 if(!imageViewer.open)imageViewer.showModal();
}
document.addEventListener('dblclick',showImage,true);
document.addEventListener('click',event=>{
 if(event.detail===2)showImage(event);
},true);
