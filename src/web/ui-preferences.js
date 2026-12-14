import './manual-colors.js';
// Device-local presentation preferences. Never store editor contents or open menus here.
const listKeys=new Set(['project-list','filter-project-list','record-project','inspector-project','dt-default-project','timeline-project','project-picker']);
const flagKeys=new Set(['reviewPending','projectPending','inspectorPending','dayTasksPending','weeklyGoalsPending','rangeGrouped','deadlineCancelled','deadlineGrouped','reviewDone','reviewCompletedProjects','projectDone','projectEmptyRecords','inspectorDone','foldersGrouped','foldersCompleted','highlights','dayTasksDone','weeklyGoalsDone','monthDetails','monthDeadlines','monthProjects','monthWide']);
const panelKeys=new Set(['year.distribution','year.rangeDeadlines','year.rangeWeekly','year.deadlines','year.weekly','project.deadlines','project.records','auto.advanced','auto.history']);
const object=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
export const noteHeightRange={min:160,max:1200};
function validNoteHeight(key,height,ids){
 const scope=key.split(':',1)[0],project=key.slice(scope.length+1);
 const validKey=key==='weekly-note'||key==='record-note'||key==='inspector-note'||
  ['project-note','inspector-project-note'].includes(scope)&&!!project&&project.length<=160&&(!ids||ids.includes(project));
 return validKey&&Number.isInteger(height)&&height>=noteHeightRange.min&&height<=noteHeightRange.max;
}
export function sanitizeUIPreferences(raw={},ids){
 raw=object(raw);const out={lists:{},flags:{},panels:{}};
 if(Array.isArray(raw.recentProjects))out.recentProjects=[...new Set(raw.recentProjects.filter(id=>typeof id==='string'&&id&&id.length<=160&&(!ids||ids.includes(id))))].slice(0,12);
 for(const [key,value] of Object.entries(object(raw.lists))){
  if(!listKeys.has(key))continue;const v=object(value),item={};
  for(const field of ['grouped','completed','byCompletion','recent'])if(typeof v[field]==='boolean')item[field]=v[field];
  if(Array.isArray(v.folded))item.folded=[...new Set(v.folded.filter(x=>typeof x==='string'&&x.length<=160))].slice(0,32);
  out.lists[key]=item;
 }
 for(const [key,value] of Object.entries(object(raw.flags)))if(flagKeys.has(key)&&typeof value==='boolean')out.flags[key]=value;
 for(const [key,value] of Object.entries(object(raw.panels)))if(typeof value==='boolean'&&(panelKeys.has(key)||key.startsWith('folder.')&&key.length<=180&&(!ids||ids.includes(key.slice(7)))))out.panels[key]=value;
 if(raw.appearance&&typeof raw.appearance==='object')out.appearance={scheme:['system','light','dark'].includes(raw.appearance.scheme)?raw.appearance.scheme:'system',accent:['fern','slate','iris','clay','sand','rose','macaron','custom'].includes(raw.appearance.accent)?raw.appearance.accent:'fern',...((typeof raw.appearance.hue==='number'&&Number.isFinite(raw.appearance.hue)||raw.appearance.accent==='custom')?{hue:typeof raw.appearance.hue==='number'&&Number.isFinite(raw.appearance.hue)?Math.round(Math.max(0,Math.min(359,raw.appearance.hue))):148}:{})};
 if(out.appearance){const colors=globalThis.JournalManualColors.sanitize(raw.appearance.colors);if(Object.keys(colors).length)out.appearance.colors=colors}
 const priorities=object(raw.deadlinePriorities);for(const scope of ['project','inspector'])if(['all','高','中','低'].includes(priorities[scope])){out.deadlinePriorities??={};out.deadlinePriorities[scope]=priorities[scope]}
 for(const [key,height] of Object.entries(object(raw.noteHeights)))if(validNoteHeight(key,height,ids)){out.noteHeights??={};out.noteHeights[key]=height}
 return out;
}
export function createUIPreferences(){
 let value=sanitizeUIPreferences(),changed=()=>{};
 function write(section,key,next){if(JSON.stringify(value[section][key])===JSON.stringify(next))return;value[section][key]=next;changed()}
 return {
  restore(raw,ids){value=sanitizeUIPreferences(raw,ids)},onChange(callback){changed=callback},snapshot(){return structuredClone(value)},
  appearance(){return structuredClone(value.appearance||{scheme:'system',accent:'fern'})},
  setAppearance(next){const choice=sanitizeUIPreferences({appearance:next}).appearance;if(choice&&JSON.stringify(value.appearance)!==JSON.stringify(choice)){value.appearance=choice;changed()}},
  deadlinePriority(scope){return value.deadlinePriorities?.[scope]||'all'},setDeadlinePriority(scope,next){if(!['project','inspector'].includes(scope)||!['all','高','中','低'].includes(next))return;value.deadlinePriorities??={};if(value.deadlinePriorities[scope]!==next){value.deadlinePriorities[scope]=next;changed()}},
  noteHeight(key){return value.noteHeights?.[key]},setNoteHeight(key,height){if(validNoteHeight(key,height)){value.noteHeights??={};write('noteHeights',key,height)}},
  flag(key,fallback=false){return value.flags[key]??fallback},setFlag(key,next){if(flagKeys.has(key))write('flags',key,!!next)},
  panel(key,fallback=false){return value.panels[key]??fallback},setPanel(key,next){if(panelKeys.has(key)||key.startsWith('folder.'))write('panels',key,!!next)},
  recentProjects(){return [...(value.recentProjects||[])]},
  rememberProject(id){
   if(!id||typeof id!=='string'||id.length>160||value.recentProjects?.[0]===id)return;
   value.recentProjects=[id,...(value.recentProjects||[]).filter(other=>other!==id)].slice(0,12);
   changed();
  },
  list(key){const v=value.lists[key]||{};return {recent:v.recent??false,grouped:v.grouped??true,byCompletion:v.byCompletion??true,completed:v.completed??false,folded:new Set(v.folded||[])}},
  saveList(key,ui){if(!listKeys.has(key))return;const item=sanitizeUIPreferences({lists:{[key]:{recent:ui.recent,grouped:ui.grouped,byCompletion:ui.byCompletion,completed:ui.completed,folded:[...ui.folded]}}}).lists[key];write('lists',key,item)}
 };
}
export const uiPreferences=createUIPreferences();
export function bindPreferencePanel(element,key,fallback=false){
 if(!element)return;element.dataset.uiPanel=key;element.ontoggle=null;element.open=uiPreferences.panel(key,fallback);
 element.ontoggle=()=>uiPreferences.setPanel(key,element.open);
}
