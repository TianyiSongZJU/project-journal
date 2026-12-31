import {uiPreferences,bindPreferencePanel} from './ui-preferences.js';
import {sortProjects} from './model.js';
import {projectLabel,projectGroup,projectGroups,mountProjectSelect} from './projects.js';
import {quarterDecision} from './suggestion-history.js';
import {setupDayTimeline} from './day-timeline.js';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
export function setupAutomation({getState,getRevision,flushMain,applyEnvelope,toast,esc,getSelectedDate,onSelectedDateChange,initialView={},onViewChange}){
 let data=null,active=false,loading=false,refreshPromise=null,refreshTimer=null,config=null,settingsProject='',foldersGrouped=uiPreferences.flag('foldersGrouped',true),foldersCompleted=uiPreferences.flag('foldersCompleted');
 const orderedAutoProjects=()=>sortProjects(getState().projects,getState().settings.projectSort||'manual',getState().entries);
 const requests=new Map();window.journalNativeReply=(id,result)=>{requests.get(id)?.(result);requests.delete(id)};
 async function native(action,extra={}){if(window.webkit?.messageHandlers?.journalNative){return new Promise(resolve=>{const id=crypto.randomUUID();requests.set(id,resolve);window.webkit.messageHandlers.journalNative.postMessage({action,id,...extra})})}if(action==='folders'&&window.journalChooseFolder)return {paths:await window.journalChooseFolder()};return {unsupported:true}}
 if(window.journalMacHost&&window.webkit?.messageHandlers?.journalNative){
  window.journalVisionApp=()=>native('visionApp');
  window.journalVisionPermission=(check='status')=>native('visionPermission',{check});
  window.journalLoadHiddenClients=async()=>{const value=await native('loadClientView');if(!value.ok)throw Error(value.error||'客户端偏好暂时无法读取');return value.hiddenClients||[]};
  window.journalSaveHiddenClients=async hiddenClients=>{const value=await native('saveClientView',{hiddenClients});if(!value.ok)throw Error(value.error||'客户端偏好尚未保存，请重试')};
 }
 const timelineUI=setupDayTimeline({getState,flushMain,applyEnvelope,toast,esc,getSelectedDate,onSelectedDateChange,initialView,onViewChange});
 async function api(path,body,method='POST'){const res=await fetch('/api/auto'+path,{method,headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),value=await res.json();if(!res.ok)throw Error(value.error||'自动记录暂时不可用');return value}
 let processing=false;
 // Avoid re-rendering a live editor. A deferred tick remains due in the collector.
 const occupied=()=>timelineUI.isBusy()||window.journalHasUnsaved?.()||window.journalQuitting||
  document.querySelector('dialog[open]')||document.hasFocus()&&document.activeElement?.matches('textarea,input:not([type=checkbox]),[contenteditable=true]');
 window.journalRunQuarter=async()=>{
  if(processing||occupied())return;
  processing=true;
  try{
   const res=await fetch('/api/auto/quarter',{cache:'no-store'});
   if(!res.ok||res.status===204)return;
   const job=await res.json();
   if(occupied()||job.revision!==getRevision())return;
   const update=await fetch('/api/auto/quarter',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(quarterDecision(job))});
   if(update.ok&&update.status!==204){
    const saved=await update.json();
    if(getRevision()===job.revision){
     applyEnvelope(saved,!occupied());
     await timelineUI.stateChanged();
    }
   }
  }catch(error){console.warn('自动记录将在下一次检查时重试',error)}
  finally{processing=false}
 };
 if(window.journalWindowsHost)setInterval(window.journalRunQuarter,60000);
 const flush=()=>timelineUI.flush();
 const draftConfig=value=>{const draft=structuredClone(value);draft.bindings.forEach(b=>b._savedPath=b.path);return draft};
 window.addEventListener('journal-timeline-change',()=>badge());
 function badge(){const count=Object.values(getState()?.timelineDays||{}).filter(d=>(d.blocks||[]).some(b=>!b.projectId)).length;$('#auto-entry').setAttribute('aria-label',count?'记录 · '+count+' 天待分配':'记录');$('#auto-count').textContent=count>99?'99+':count;$('#auto-count').hidden=!count}
 async function refresh(render=true,force=false){if(!getState())return;if(loading){await refreshPromise;if(force)return refresh(render,true);if(render&&active&&!timelineUI.isBusy())draw();return true}loading=true;refreshPromise=(async()=>{try{data=await api('/status',undefined,'GET');timelineUI.setRules(data.config);await timelineUI.refresh();badge();folderWarning();if(render&&active&&!timelineUI.isBusy())draw();return true}catch(e){toast(e.message,true);return false}})();try{return await refreshPromise}finally{loading=false;refreshPromise=null}}

 function scheduleRefresh(){clearTimeout(refreshTimer);if(active&&!document.hidden)refreshTimer=setTimeout(async()=>{await refresh();scheduleRefresh()},data?.stats?.status?.startsWith('正在')?3000:60000)}
 function draw(){if(!data)return;$('#auto-state').textContent=data.stats.error?'监听需要检查':data.stats.status;$('#auto-state').classList.toggle('auto-error',!!data.stats.error);$('#auto-state').classList.toggle('paused',!data.config.enabled);$('#auto-error').textContent=data.stats.error||'';timelineUI.render();badge();scheduleRefresh()}
 async function openSettings(projectId=''){if(!await flush())return;await refresh(false,true);if(!data)return;config=draftConfig(data.config);settingsProject=projectId;config.projectExtensions??={};for(const p of getState().projects)config.projectExtensions[p.id]??=['ppt','pptx','pptm','doc','docx','docm','md','markdown','pdf','txt','tex','xls','xlsx'];renderSettings(projectId);$('#auto-settings-dialog').showModal();$('#auto-settings-dialog').scrollTop=0}
 const suggestionRuleOptions=[
  ['项目归属',[
   ['vision','窗口识别','按识别到的项目关联应用活跃时间。'],
   ['journal','手记内当前项目','在项目页和项目编辑窗口内直接归属。'],
   ['majority','混合时优先多数','同一分钟优先采用明确多数，并列时待核对。'],
   ['interpolate','连接连续识别','同一应用前后项目相同，遇到窗口变化或中断就停止。'],
   ['crossApp','跨应用关联','相邻 5 分钟内同项目反复命中，可关联中间的手记和截图工具。只计活跃时间，证据中等。'],
   ['context','未匹配时延续项目','仅关联有窗口识别的应用活跃时间。遇休闲、空闲或其他项目停止，推测不再向后延伸。',false],
   ['carry','累计活跃余秒','短时间内同项目的零散秒数合计满一分钟再建议。'],
   ['gap','短间隔关联','旧版汇总可连接有活跃记录的短间隔。']]],
  ['文件线索',[
   ['files','参考文件修改','只参考有前台活动的时间。缺少独立项目线索时仅给弱建议。'],
   ['fileBack','向保存前追溯','连续保存按文件关联间隔回看，遇空闲或明确的其他项目停止。'],
   ['ignoreBulk','过滤批量变化','排除复制、同步等成批修改。']]],
  ['采纳与同步',[
   ['batchStrong','批量采纳强证据','整组和全天采纳时纳入。'],
   ['batchMedium','批量采纳中等证据','点击采纳时纳入有可用时长的中等建议，包括旧版估算。'],
   ['batchLow','批量采纳弱证据','包含根据文件修改推测的活跃时间，建议逐段核对。',false],
   ['autoStrong','自动记录强证据','每 15 分钟处理一段，等待后续识别、文件和空闲回扣后计入。关闭主窗口仍生效。',false],
   ['autoMedium','自动记录中等证据','同样在后台生效。仅采纳开启后完整刻钟的分钟建议，跳过旧版估算和待核对项。',false],
   ['shareMatches','同步视觉归属摘要','随新采集的前台记录加密同步项目、分钟、次数及置信度，不含截图或原文。']]]
 ];
 function ruleSettings(){
  return suggestionRuleOptions.map(([title,rows])=>`<details class="dt-rule-list"><summary>${title}<small></small></summary>${rows.map(([key,name,description,on=true])=>`<label class="auto-suggestion-rule"><span><strong>${name}</strong><small>${description}</small></span><input type="checkbox" class="auto-switch" data-suggestion-rule="${key}" ${(config.suggestionRules?.[key]??on)?'checked':''}></label>${key==='context'?`<div class="context-limits"><label>单向延续 <select id="auto-context" aria-label="单向延续分钟">${[1,2,3,5,8,10,15].map(n=>`<option value="${n}" ${n===(config.contextMinutes||5)?'selected':''}>${n} 分钟</option>`).join('')}</select></label><label>前后同项目 <select id="auto-context-bridge" aria-label="前后同项目分钟">${[3,5,10,15,20,30].map(n=>`<option value="${n}" ${n===(config.contextBridge||15)?'selected':''}>${n} 分钟</option>`).join('')}</select></label></div>`:''}`).join('')}</details>`).join('');
 }
 function ruleCounts(){
  $('.context-limits').hidden=!$('[data-suggestion-rule=context]').checked;
  for(const list of $$('.dt-rule-list'))list.querySelector('summary small').textContent=list.querySelectorAll('input:checked').length+' / '+list.querySelectorAll('input').length+' 开启';
 }
 const extensionGroups=[['PPT',['ppt','pptx','pptm']],['Word',['doc','docx','docm']],['Markdown',['md','markdown']],['PDF',['pdf']],['表格',['xls','xlsx','xlsm','csv']],['文本 / LaTeX',['txt','tex']],['Python / 科研',['py','ipynb','r','jl']],['网页 / 脚本',['js','jsx','ts','tsx','html','css','scss','vue','svelte']],['代码',['go','rs','c','h','cpp','hpp','java','kt','swift','m','mm']],['配置 / 数据',['json','yaml','yml','toml','xml','sql','sh']],['图像 / 设计',['png','jpg','jpeg','svg','webp','psd','ai']]];
 const extensionValues=value=>[...new Set(value.split(/[，,、\s]+/).map(s=>s.trim().toLowerCase().replace(/^\*?\./,'')).filter(Boolean))];
 const bindingIssue=b=>(data?.bindingIssues||[]).find(issue=>issue.projectId===b.projectId&&issue.path===b.path);
 function paintBindingIssue(row,b){
  const issue=bindingIssue(b),hint=row.querySelector('.auto-binding-issue');
  row.classList.toggle('is-unavailable',!!issue);hint.hidden=!issue;hint.textContent=issue?issue.message+' · 可重新定位或移除绑定':'';
 }
 function folderWarning(){const b=$('#project-folders');if(!b)return;const p=getState().projects.find(p=>p.id===b.dataset.projectId),missing=p&&!p.completed&&!data?.config.bindings.some(x=>x.projectId===p.id),unavailable=(data?.bindingIssues||[]).some(issue=>issue.projectId===p?.id);b.querySelector('.folder-warning')?.remove();if(missing||unavailable)b.insertAdjacentHTML('beforeend','<span class="folder-warning" aria-label="'+(missing?'未绑定资料夹':'资料夹不可用')+'">!</span>');b.title=missing?'尚未绑定本机资料夹':unavailable?'部分资料夹不可用，可重新定位或移除绑定':'项目资料夹'}
 function renderFolders(){const projects=orderedAutoProjects().filter(p=>settingsProject?p.id===settingsProject:foldersCompleted||!p.completed),groups=foldersGrouped&&!settingsProject?projectGroups(projects,getState().settings.projectGroups||[]):[null];
  const card=p=>{const bindings=config.bindings.map((b,i)=>({...b,index:i})).filter(b=>b.projectId===p.id),values=config.projectExtensions[p.id]||[],types=`<details class="auto-project-types"><summary>检测文件类型 <small>${values.length} 种</small></summary><p class="extension-guide">选择类型可批量调整后缀，虚线表示仅选了部分后缀。</p><div class="auto-extension-presets">${extensionGroups.map(([name,exts],i)=>`<button type="button" data-types="${esc(p.id)}" data-type-index="${i}" title="${esc(exts.join(', '))}" class="${exts.every(x=>values.includes(x))?'active':exts.some(x=>values.includes(x))?'partial':''}" aria-pressed="${exts.every(x=>values.includes(x))?'true':exts.some(x=>values.includes(x))?'mixed':'false'}">${name}</button>`).join('')}</div><label class="auto-custom-extensions">检测后缀<small>可直接编辑，用逗号分隔</small><input data-project-extensions="${esc(p.id)}" aria-label="${esc(p.name)}的检测后缀" value="${esc(values.join(', '))}" placeholder="例如 py, pptx, docx" autocomplete="off"></label></details>`;
  return `<section class="auto-folder-project" data-folder-project="${esc(p.id)}"><header><strong><i style="background:${esc(p.color)}"></i>${esc(p.name)}</strong><span>${bindings.length?bindings.length+(settingsProject?' 个':' 个资料夹')+(bindings.some(bindingIssue)?' · <b class="folder-warning">!</b> 资料夹不可用':''):p.completed?'未绑定':'<b class="folder-warning">!</b> 尚未绑定'}</span></header><div class="auto-folder-paths">${bindings.map(b=>`<div class="auto-binding-row" data-binding-index="${b.index}"><input class="auto-binding-path" aria-label="${esc(p.name)}的资料夹路径" placeholder="资料夹完整路径" value="${esc(b.path)}"><button type="button" class="auto-relocate-binding quiet" title="重新选择位置，保存后衔接原有记录">重新定位</button><button type="button" class="auto-remove-binding quiet" aria-label="移除绑定">×</button><small class="auto-binding-issue" hidden></small></div>`).join('')}</div><div class="auto-add-binding"><button data-choose-folders="${esc(p.id)}">＋ 选择资料夹</button><button data-add-path="${esc(p.id)}" class="quiet">填写路径</button></div>${bindings.some(b=>b.relocateFrom)?'<p class="auto-relocate-hint">位置已调整，保存后生效；原有文件记录保留。</p>':''}${types}</section>`};
  $('#auto-binding-list').innerHTML=groups.map(group=>{const ps=group===null?projects:projects.filter(p=>projectGroup(p)===group);return ps.length?`${group===null?'':`<h4 class="auto-folder-group">${esc(group||'未分组')}</h4>`}${ps.map(card).join('')}`:''}).join('')||'<p class="empty">暂无项目资料夹</p>';
  $('#auto-binding-list').querySelectorAll('[data-folder-project]').forEach(card=>{
   bindPreferencePanel(card.querySelector('details'),'folder.'+card.dataset.folderProject,false);
   if(settingsProject){
    const header=card.querySelector('header');
    const title=document.createElement('h3');title.textContent='本机资料夹';header.prepend(title);
    header.append(card.querySelector('.auto-add-binding'));
   }
  });
  $('#auto-binding-list').querySelectorAll('[data-binding-index]').forEach(row=>{const current=config.bindings[Number(row.dataset.bindingIndex)];paintBindingIssue(row,current);row.querySelector('input').oninput=e=>{current.path=e.target.value;paintBindingIssue(row,current);const card=row.closest('[data-folder-project]'),bindings=config.bindings.filter(b=>b.projectId===current.projectId);card.querySelector('header>span').innerHTML=bindings.length+(settingsProject?' 个':' 个资料夹')+(bindings.some(bindingIssue)?' · <b class="folder-warning">!</b> 资料夹不可用':'')};row.querySelector('.auto-remove-binding').onclick=()=>{config.bindings.splice(Number(row.dataset.bindingIndex),1);renderFolders();settingChanged()};row.querySelector('.auto-relocate-binding').onclick=async()=>{const binding=config?.bindings[Number(row.dataset.bindingIndex)];if(!binding)return;try{const result=await native('folders',{initial:binding.path,single:true,prompt:'重新定位资料夹'});if(!config)return;if(result.unsupported){if(binding._savedPath)binding.relocateFrom=binding._savedPath;row.querySelector('input').focus();$('#auto-settings-status').textContent='填写同一资料夹的新完整路径，保存后生效';return}if(!result.paths?.length)return;if(result.paths.length!==1){toast('重新定位时请选择一个资料夹',true);return}if(!binding._savedPath){binding.path=result.paths[0];renderFolders();settingChanged();return}const from=binding.relocateFrom||binding._savedPath,to=result.paths[0],windows=data.platform==='windows',clean=p=>p.replaceAll('\\','/').replace(/\/$/,''),root=clean(from),key=p=>windows?clean(p).toLowerCase():clean(p);let changed=0;for(const b of config.bindings){const origin=b===binding?from:(b.relocateFrom||b.path);if(key(origin)!==key(root)&&!key(origin).startsWith(key(root)+'/'))continue;const suffix=clean(origin).slice(root.length);b.path=(clean(to)+suffix);if(windows)b.path=b.path.replaceAll('/','\\');if(b._savedPath)b.relocateFrom=b._savedPath;changed++}renderFolders();settingChanged();$('#auto-settings-status').textContent=changed>1?'已重新选择位置，并衔接 '+(changed-1)+' 个子资料夹 · 保存后生效':'已重新选择位置 · 保存后衔接原有记录'}catch(e){toast(e.message,true)}}});
  $('#auto-binding-list').querySelectorAll('[data-project-extensions]').forEach(el=>el.oninput=()=>{config.projectExtensions[el.dataset.projectExtensions]=extensionValues(el.value);const card=el.closest('.auto-folder-project');card.querySelectorAll('[data-types]').forEach(b=>{const on=extensionGroups[Number(b.dataset.typeIndex)][1].every(x=>config.projectExtensions[el.dataset.projectExtensions].includes(x));const partial=!on&&extensionGroups[Number(b.dataset.typeIndex)][1].some(x=>config.projectExtensions[el.dataset.projectExtensions].includes(x));b.classList.toggle('active',on);b.classList.toggle('partial',partial);b.setAttribute('aria-pressed',on?'true':partial?'mixed':'false')});card.querySelector('summary small').textContent=config.projectExtensions[el.dataset.projectExtensions].length+' 种';settingChanged()});
  $('#auto-binding-list').querySelectorAll('[data-types]').forEach(b=>b.onclick=()=>{const pid=b.dataset.types,list=new Set(config.projectExtensions[pid]),exts=extensionGroups[Number(b.dataset.typeIndex)][1],remove=exts.every(x=>list.has(x));exts.forEach(x=>remove?list.delete(x):list.add(x));config.projectExtensions[pid]=[...list];const open=b.closest('details').open;renderFolders();if(open)$('#auto-binding-list').querySelector(`[data-folder-project="${CSS.escape(pid)}"] details`).open=true;settingChanged()});
  $('#auto-binding-list').querySelectorAll('[data-add-path]').forEach(b=>b.onclick=()=>addFolder(b.dataset.addPath,''));
  $('#auto-binding-list').querySelectorAll('[data-choose-folders]').forEach(b=>b.onclick=async()=>{try{const pid=b.dataset.chooseFolders,result=await native('folders');if(result.unsupported){addFolder(pid,'');return}for(const path of result.paths||[])if(!config.bindings.some(x=>x.path===path))config.bindings.push({projectId:pid,path});renderFolders();settingChanged()}catch(e){toast(e.message,true)}});
 }
 function addFolder(pid,path){config.bindings.push({projectId:pid,path});renderFolders();settingChanged();$('#auto-binding-list').querySelector(`[data-folder-project="${CSS.escape(pid)}"] .auto-binding-row:last-child input`)?.focus()}
 function settingChanged(){$('#auto-config-live-state').textContent=$('#auto-enabled').checked!==data.config.enabled?($('#auto-enabled').checked?'待保存后开启':'待保存后暂停'):'当前：'+data.stats.status;$('#auto-settings-status').textContent=(settingsProject?'有未保存的改动 · 保存后重新核对本项目线索':'有未保存的改动 · 保存后生效');$('#auto-enabled').closest('.auto-option-card').classList.toggle('is-on',$('#auto-enabled').checked);$('#auto-activity').disabled=!$('#auto-enabled').checked;$('#auto-activity-options').hidden=!$('#auto-activity').checked;$('#auto-activity').closest('.auto-option-card').classList.toggle('is-on',$('#auto-activity').checked&&$('#auto-enabled').checked)}
 function renderSettings(projectId){$('#auto-folder-grouped').classList.toggle('active',foldersGrouped);$('#auto-folder-grouped').setAttribute('aria-pressed',String(foldersGrouped));$('#auto-folder-completed').checked=foldersCompleted;const platform=data.platform==='windows'?'Windows':'Mac';$('#auto-suggestion-rules').innerHTML=ruleSettings();ruleCounts();$('#auto-suggestion-rules').onchange=ruleCounts;$('#auto-enabled').checked=config.enabled;$('#auto-activity').checked=config.activity;$('#auto-device').value=config.deviceName;$('#auto-history-since').value=config.historySince;$('#auto-idle').value=config.idleMinutes;$('#auto-display-gap').value=config.displayGapMinutes??10;$('#auto-file-gap').value=config.fileGapMinutes??15;$('#auto-burst-window').value=config.burstWindowSeconds??30;$('#auto-burst-count').value=config.burstFiles??12;$('#auto-excludes').value=config.excludes.join('，');renderFolders();$('#auto-settings-dialog').classList.toggle('project-scoped',!!projectId);$('#auto-settings-dialog .auto-settings-heading h2').textContent=projectId?getState().projects.find(p=>p.id===projectId)?.name+' · 资料夹':'记录设置';$('#auto-settings-dialog .auto-eyebrow').textContent=projectId?'项目文件线索':'这台电脑的记录方式';$('#auto-folders-toolbar').hidden=!!projectId;$('#auto-device-context').textContent=projectId?`本机 · ${config.deviceName}`:`当前设备 · ${config.deviceName}（${platform}）`;$('#auto-folder-context').textContent=`这里绑定 ${platform} 上的实际路径。另一台电脑单独绑定同一项目、相同层级的对应资料夹，不会混用路径。`;$('#auto-config-live-state').textContent='当前：'+data.stats.status;$('#auto-diagnostics').textContent=`本次运行：检查 ${data.stats.filesChecked} 个文件 · 核对 ${data.stats.scans} 次 · 写盘 ${data.stats.writes} 次`;$('#auto-title-permission').hidden=!window.webkit?.messageHandlers?.journalNative;$('.auto-permission-row').hidden=!window.webkit?.messageHandlers?.journalNative;$('#auto-title-permission').textContent=data.stats.titleAccess?'前台窗口权限已开启':'允许定位前台窗口';settingChanged();$('#auto-settings-status').textContent=projectId?'仅对本机生效，其他设备需单独绑定。':'设置仅对本机生效 · 改动需保存';folderWarning()}

 function readConfig(){return {...config,contextMinutes:+$('#auto-context').value,contextBridge:+$('#auto-context-bridge').value,suggestionRules:Object.fromEntries($$('[data-suggestion-rule]').map(el=>[el.dataset.suggestionRule,el.checked])),enabled:$('#auto-enabled').checked,activity:$('#auto-activity').checked,deviceName:$('#auto-device').value.trim(),historySince:$('#auto-history-since').value,idleMinutes:Number($('#auto-idle').value),displayGapMinutes:Number($('#auto-display-gap').value),fileGapMinutes:Number($('#auto-file-gap').value),burstWindowSeconds:Number($('#auto-burst-window').value),burstFiles:Number($('#auto-burst-count').value),excludes:$('#auto-excludes').value.split(/[，,\n]/).map(s=>s.trim()).filter(Boolean),bindings:config.bindings.filter(b=>b.path.trim()).map(b=>({...b,path:b.path.trim()}))}}
 function bindingRescanProjects(previous,next,preferred){
  const ids=new Set(next.bindings.map(b=>b.projectId));
  const paths=(c,id)=>JSON.stringify(c.bindings.filter(b=>b.projectId===id).map(b=>b.path).sort());
  return [...ids].filter(id=>id===preferred||paths(previous,id)!==paths(next,id));
 }
 async function saveConfig(close=true,rescan=true){for(const id of ['auto-display-gap','auto-file-gap','auto-burst-window','auto-burst-count'])if(!$('#'+id).reportValidity())return false;try{const previous=data.config,preferred=settingsProject;const value=await api('/config',{config:readConfig(),revision:data.configRevision},'PUT');const rescanProjects=bindingRescanProjects(previous,value.config,preferred);Object.assign(data,value);config=draftConfig(value.config);const result=await native('refreshAuto');if(result.ok===false)throw Error('设置已保存，但监听未启动：'+(result.error||'请重新打开软件'));if(rescan&&rescanProjects.length){try{await api('/scan',{projectIds:rescanProjects})}catch(error){toast('设置已保存，文件线索核对暂未完成：'+error.message,true)}}if(close)$('#auto-settings-dialog').close();await refresh(true,true);$('#auto-settings-status').textContent='已保存';$('#auto-config-live-state').textContent='当前：'+data.stats.status;return true}catch(e){$('#auto-settings-status').textContent=e.message;toast(e.message,true);return false}}
 $('#auto-reset-rules').onclick=()=>{$('#auto-display-gap').value=10;$('#auto-file-gap').value=15;$('#auto-burst-window').value=30;$('#auto-burst-count').value=12;settingChanged()};$('#auto-open-settings').onclick=()=>openSettings();$('#auto-refresh').onclick=async()=>{if(await flush()){await window.journalRunQuarter();await refresh();draw()}};$('#auto-save-config').onclick=()=>saveConfig();$('#auto-title-permission').onclick=()=>native('titlePermission');$('#auto-scan-history').onclick=async()=>{if(!await saveConfig(false,false))return;try{await api('/scan',{replaceRunning:true});toast('正在核对文件日期，完成后将按日期列出待确认记录');$('#auto-settings-dialog').close();await refresh();draw()}catch(e){toast(e.message,true)}};
 $('#auto-settings-dialog').addEventListener('input',e=>{if(!e.target.classList.contains('project-search')&&e.target.id!=='auto-folder-completed')settingChanged()});$('#auto-enabled').onchange=settingChanged;$('#auto-activity').onchange=settingChanged;
 $('#auto-folder-grouped').onclick=()=>{foldersGrouped=!foldersGrouped;uiPreferences.setFlag('foldersGrouped',foldersGrouped);$('#auto-folder-grouped').classList.toggle('active',foldersGrouped);$('#auto-folder-grouped').setAttribute('aria-pressed',String(foldersGrouped));renderFolders()};$('#auto-folder-completed').onchange=e=>{foldersCompleted=e.target.checked;uiPreferences.setFlag('foldersCompleted',foldersCompleted);renderFolders()};
 window.addEventListener('focus',()=>{if(!timelineUI.isBusy())refresh(active);scheduleRefresh()});document.addEventListener('visibilitychange',()=>{if(!document.hidden&&active)refresh();scheduleRefresh()});$('#auto-settings-dialog').addEventListener('close',()=>{config=null});
 return {native,workRoots:pid=>(data?.config?.bindings||[]).filter(b=>b.projectId===pid),openDate:(date,options)=>timelineUI.openDate(date,options),getView:()=>timelineUI.getView(),cancelSelection:()=>timelineUI.cancelSelection(),async pageChanged(value){active=value==='auto';if(active){if(await flush()){await refresh(false);await timelineUI.setActive(true);draw()}}else{clearTimeout(refreshTimer);await timelineUI.setActive(false)}},flush,openBindings:openSettings,refreshFolderWarning:folderWarning,async start(){await refresh(false)},async refreshBadge(){if(!active&&!document.hidden)await refresh(false)},async stateChanged(){await timelineUI.stateChanged();if(active)await refresh()}};
}
