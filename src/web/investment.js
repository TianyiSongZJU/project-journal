// Exclusions apply to summaries only. Explicit review filters always win.
export function countsGroup(settings,name){
 const values=settings?.groupInvestment;
 return values&&Object.hasOwn(values,name)?values[name]:name!=='休闲';
}
export function excludedProjects(state){
 return new Set(state.projects.filter(p=>!countsGroup(state.settings,p.group?.trim()||'')).map(p=>p.id));
}
export function reviewIncludes(state,selection){
 if(selection.size)return id=>selection.has(id);
 const excluded=excludedProjects(state);
 return id=>!excluded.has(id);
}
