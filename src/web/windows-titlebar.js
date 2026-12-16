const header=document.querySelector('.workspace-header');
const identity=document.createElement('div');
identity.className='windows-title-identity';
const icon=document.createElement('img');
icon.src='app-icon.png';icon.alt='';identity.append(icon);
identity.append('项目手记');
header.prepend(identity);

const drag=document.createElement('div');
drag.className='windows-title-drag';
drag.setAttribute('aria-hidden','true');
header.append(drag);
for(const region of [identity,drag]){
 region.addEventListener('pointerdown',event=>{
  if(event.button===0&&event.detail<2)window.journalWindowAction('drag');
 });
 region.addEventListener('dblclick',()=>window.journalWindowAction('maximize'));
}

const controls=document.createElement('div');
controls.className='windows-title-controls';
for(const [action,label,path] of [
 ['minimize','最小化','M3 7h8'],
 ['maximize','最大化或还原','M3 3h8v8H3z'],
 ['close','关闭窗口','m3 3 8 8m0-8-8 8'],
]){
 const button=document.createElement('button');
 button.type='button';button.dataset.windowAction=action;
 button.title=label;button.setAttribute('aria-label',label);
 button.innerHTML=`<svg viewBox="0 0 14 14" width="14" height="14" fill="none" stroke="currentColor" aria-hidden="true"><path d="${path}"/></svg>`;
 button.onclick=()=>window.journalWindowAction(action);
 controls.append(button);
}
header.append(controls);
header.classList.add('windows-titlebar');
// Note image previews use the shared viewer installed by app.js.
