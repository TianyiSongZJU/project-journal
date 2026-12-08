// Keep related controls in place when a project or filter has no matching tasks.
export function setChecklistAvailability(control,count){
 if(!control)return;
 control.hidden=false;
 control.disabled=!count&&control.getAttribute('aria-pressed')!=='true';
}
