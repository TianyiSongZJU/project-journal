let active=null;
export function closeTaskMenu(){if(!active)return false;active.remove();active=null;return true}
export function setupTaskMenu({find,edit,restore}){
 document.addEventListener('contextmenu',event=>{
  const node=event.target.closest('[data-task-id],[data-edit-deadline],[data-deadline-check],[data-month-deadline]');
  if(!node)return;
  const pid=node.dataset.projectId||node.dataset.deadlineProject,id=node.dataset.taskId||node.dataset.editDeadline||node.dataset.deadlineCheck||node.dataset.monthDeadline;
  const task=find(pid,id);if(!task)return;
  event.preventDefault();closeTaskMenu();
  const menu=document.createElement('div');menu.className='task-context-menu';menu.setAttribute('role','menu');menu.setAttribute('popover','manual');
  const actions=task.cancelled?[['restore','恢复待完成']]:task.done?[['date','修改完成日期'],['restore','恢复待完成'],['cancel','取消任务']]:[['edit','编辑任务'],['done','标记完成'],['cancel','取消任务']];
  for(const [action,label] of actions){const button=document.createElement('button');button.type='button';button.setAttribute('role','menuitem');button.textContent=label;button.dataset.taskAction=action;
   button.onclick=async()=>{closeTaskMenu();if(action==='restore')await restore(pid,id);else await edit(pid,id,action)};menu.append(button)}
  (event.target.closest('dialog')||document.body).append(menu);active=menu;menu.showPopover?.();
  const r=menu.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(event.clientX,innerWidth-r.width-8))+'px';menu.style.top=Math.max(8,Math.min(event.clientY,innerHeight-r.height-8))+'px';menu.firstElementChild.focus();
  menu.onkeydown=e=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;e.preventDefault();const buttons=[...menu.children],i=buttons.indexOf(document.activeElement);buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus()};
 });
 document.addEventListener('pointerdown',event=>{if(active&&!active.contains(event.target))closeTaskMenu()},true);
 window.addEventListener('resize',closeTaskMenu);
}
