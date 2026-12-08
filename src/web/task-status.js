import {parseDate} from './model.js';
export const deadlineClosed=d=>!!(d.done||d.cancelled);
export const deadlineStatus=d=>d.cancelled?'cancelled':d.done?'done':'pending';
export function setDeadlineStatus(d,status,date=''){
 if(!['pending','done','cancelled'].includes(status))throw Error('未知任务状态');
 const previous=deadlineStatus(d);
 d.done=status==='done';d.cancelled=status==='cancelled';
 if(d.done){if(date)d.completedDate=date;else if(previous!=='done')delete d.completedDate}
 else delete d.completedDate;
 if(!d.cancelled)delete d.cancelReason;
 return d;
}
export function deadlineResultText(d){
 if(d.cancelled)return '已取消'+(d.cancelReason?' · '+d.cancelReason:'');
 if(!d.done)return '';
 if(!d.completedDate||d.completedDate===d.date)return '已完成';
 const date=parseDate(d.completedDate),days=Math.round((date-parseDate(d.date))/86400000);
 return `${date.getMonth()+1}月${date.getDate()}日完成 · ${days>0?'晚'+days+'天':'提前'+Math.abs(days)+'天'}`;
}
export function completionsOnDate(projects,date){
 return projects.flatMap(p=>(p.deadlines||[]).filter(d=>d.done&&!d.cancelled&&d.completedDate===date&&d.date!==date).map(d=>({p,d})));
}

// Compact rows already express the outcome through the checkmark and text treatment.
export function deadlineResultDetail(d){
 if(d.cancelled)return d.cancelReason?'已取消 · '+d.cancelReason:'';
 if(!d.done||!d.completedDate||d.completedDate===d.date)return '';
 return deadlineResultText(d);
}
