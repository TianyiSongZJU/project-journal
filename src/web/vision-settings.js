import {featureEditor} from './vision-features.js';
import {setupToday} from './vision-today.js';
import {setupVisionTest} from './vision-test.js';
import {mountProjectList,projectLabel} from './projects.js';
const issues={overflow:'候选项目超过 60 项，已暂停',auth:'密钥或模型权限无效，已关闭',model:'模型不可用，已关闭',service:'服务异常，稍后重试',limit:'服务限流，稍后重试',network:'网络异常，稍后重试',invalid:'结果无效，已跳过',config:'请检查密钥及候选项目',storage:'本机设置读写失败，已暂停'};
export function setupVision({projects,esc,toast}){
 const panel=document.querySelector('#vision-panel'),find=s=>panel.querySelector(s);
 const details=find('#vision-options'),form=find('form'),field=name=>form.elements.namedItem(name);
 const features=featureEditor(panel,projects,esc,toast);
 const list=find('#vision-projects'),picker=find('#vision-picker'),all=find('#vision-all');
 let selected=new Set(),data,busy=false,timer;
 const candidates=()=>projects().filter(p=>selected.has(p.id)||p.id===field("leisure").value||p.id===field("daily").value||(field('unfinished').checked&&!p.completed));
 const interval=field('interval'),seconds=field('intervalSeconds');
 function toggleInterval(){
  seconds.disabled=find('#vision-custom-interval').hidden=interval.value!=='custom';
  if(seconds.disabled)seconds.value=interval.value
 }
 function showInterval(value){
  interval.value=String(value);
  if(!interval.value)interval.value='custom';
  seconds.value=value;toggleInterval()
 }
 interval.onchange=toggleInterval;
 field('unfinished').onchange=caption;
 const promptPanel=find('#vision-prompt'),editor=field('instructions'),payload=find('#vision-payload');
 let previewVersion=0,previewTimer,view='prompt';
 function preview(){
  clearTimeout(previewTimer);
  const version=++previewVersion;
  if(!data)return;
  promptPanel.querySelector('summary small').textContent=editor.value.trim()&&editor.value.trim()!==data.defaultInstructions?'已自定义':'默认规则';
  if(!promptPanel.open)return;
  payload.textContent='正在生成…';
  previewTimer=setTimeout(async()=>{
   try{
    const draft=configuration(false);
    const response=await fetch('/api/auto/vision/settings?preview=1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft)});
    const result=await response.json();
    if(version!==previewVersion)return;
    if(!response.ok)throw Error(result.error||'无法生成预览');
    payload.textContent=view==='body'?JSON.stringify(result.payload,null,2):result.payload.messages[0].content;
   }catch(error){if(version===previewVersion)payload.textContent=error.message}
  },160)
 }
 promptPanel.ontoggle=preview;
 editor.oninput=preview;
 find('[data-prompt-reset]').onclick=()=>{editor.value=data.defaultInstructions;preview()};
 for(const b of form.querySelectorAll('[data-prompt-view]'))b.onclick=()=>{
  view=b.dataset.promptView;
  for(const other of form.querySelectorAll('[data-prompt-view]'))other.setAttribute('aria-pressed',String(other===b));
  preview()
 };
 form.addEventListener('featureschanged',preview);
 form.addEventListener('change',e=>{if(e.target!==field('key'))preview()});
 for(const key of ['leisure','daily'])field(key).onchange=caption;
 setupToday(find,projects,()=>sync(null,true));
 function caption(){
  const names=projects().filter(p=>selected.has(p.id)).map(p=>p.name);
  picker.querySelector('summary span').textContent=names.length?'固定 · '+names.join('、'):'选择固定项目';
  picker.querySelector('summary small').textContent=names.length+' / '+projects().length;
  const personal=[field('leisure').value,field('daily').value].filter(Boolean);
  find('#vision-personal summary small').textContent=personal.length?personal.length+' 项已指定':'未设置';
  const count=candidates().length;
  preview();
  find('#vision-count').textContent=count>60?'超出 60 项上限，暂停识别':'合计 '+count+' 项';
  find('#vision-rule-note').hidden=!field('unfinished').checked
 }
 function toggle(rows){
  const remove=rows.every(p=>selected.has(p.id));
  if(!remove&&new Set([...selected,...rows.map(p=>p.id)]).size>60)return toast('最多选择 60 个项目',true);
  for(const p of rows)if(remove)selected.delete(p.id);else selected.add(p.id);
  renderList();
 }
 function renderList(){
  const items=projects();
  mountProjectList(list,items,{searchId:'vision-query',selection:{has:id=>selected.has(id),toggle},
   row:(p,{label})=>'<label class="project-filter-row"><input type="checkbox" value="'+esc(p.id)+'" '+(selected.has(p.id)?'checked':'')+'><span>'+label(list._projectList.grouped&&!list._projectList.recent?p.name:projectLabel(p))+'</span></label>',
   bind:root=>{
    const rows=[];
    for(const box of root.querySelectorAll('.project-filter-row input')){
     const p=items.find(p=>p.id===box.value);if(!p)continue;rows.push(p);box.onchange=()=>toggle([p])
    }
    const count=rows.filter(p=>selected.has(p.id)).length;
    all.disabled=!rows.length;all.checked=!!rows.length&&count===rows.length;all.indeterminate=!!count&&count<rows.length;all.onchange=()=>toggle(rows);
   }});
  list.querySelector('.project-search-wrap').after(find('#vision-bulk'));caption()
 }
 const resetTest=setupVisionTest(find,field,()=>sync(null,true));
 let allowed,blocked,apps;
 const custom=()=>field('provider').value==='custom',exclude=()=>field('scope').value==='block';
 function service(){
  for(const el of form.querySelectorAll('[data-custom],[data-qwen]')){
   el.hidden=el.hasAttribute('data-custom')!==custom();
   for(const input of [el,...el.querySelectorAll('input')])input.disabled=el.hidden;
  }
  field('key').value='';
  const known=custom()?field('endpoint').value===data.config.endpoint:!data.config.endpoint;
  field('key').placeholder=known&&data.ready?'已安全保存，输入新密钥可替换':'当前服务的 API Key';
  resetTest()
 }
 field('provider').onchange=field('endpoint').oninput=service;
 function renderApps(){
  const current=exclude()?blocked:allowed;
  find('#vision-consent').hidden=!exclude();
  find('#vision-apps').replaceChildren();
  for(const [id,name] of Object.entries(apps).sort((a,b)=>a[1].localeCompare(b[1]))){
   const label=document.createElement('label'),box=document.createElement('input');
   box.type='checkbox';box.value=id;box.checked=current.has(id);label.title=id;
   box.onchange=()=>{if(box.checked)current.add(id);else current.delete(id);field('consent').checked=false};
   label.append(box,name);find('#vision-apps').append(label)
  }
 }
 field('scope').onchange=()=>{field('consent').checked=false;renderApps()};
 function addApp(value,name){
  const id=value.trim();
  if(!(data.platform==='windows'?/^[^\\/:*?"<>|]+\.exe$/i:/^[\w-]+(?:\.[\w-]+)+$/).test(id))return toast('请检查应用标识',true);
  const key=Object.keys(apps).find(k=>k.toLowerCase()===id.toLowerCase())||id;
  apps[key] ||= name||id;
  (exclude()?blocked:allowed).add(key);
  field('appID').value='';find('#vision-manual').hidden=true;renderApps()
 }
 find('#vision-add').onclick=async()=>{
  if(window.journalVisionApp){
   const r=await window.journalVisionApp();if(r.bundle)addApp(r.bundle,r.name);
  }else{
   const row=find('#vision-manual');row.hidden=!row.hidden;if(!row.hidden)field('appID').focus()
  }
 };
 find('#vision-apply').onclick=()=>addApp(field('appID').value);
 field('appID').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();find('#vision-apply').click()}};
 function show(result){
  data=result;
  const c=data.config;
  editor.value=c.instructions||data.defaultInstructions||'';
  for(const key of ['leisure','daily']){
   const select=field(key);
   select.innerHTML='<option value="">不识别此类活动</option>'+projects().map(p=>`<option value="${esc(p.id)}">${esc(projectLabel(p))}${p.completed?'（已完成）':''}</option>`).join('');
   select.value=projects().some(p=>p.id===c[key])?c[key]:'';
  }
  features.load(result);
  field('unfinished').checked=!!c.unfinished;
  field('maxWidth').value=c.maxWidth||1440;
  field('quality').value=c.quality||78;
  field('keepToday').checked=!!c.keepToday;
  selected=new Set((c.projects||[]).filter(id=>projects().some(p=>p.id===id)));
  showInterval(c.interval);
  field('settleSeconds').value=c.settleSeconds||5;
  field('budget').value=c.budget;
  field('provider').value=c.endpoint?'custom':'qwen';
  field('endpoint').value=c.endpoint||'';
  field('modelID').value=c.endpoint?c.model:'';
  if(!c.endpoint)field('model').value=c.model;
  field('limit').value=c.limit||3000;service();
  field('scope').value=c.exclude?'block':'allow';
  field('consent').checked=!!(c.exclude&&c.enabled);
  field('appID').placeholder=data.platform==='windows'?'进程名，如 Obsidian.exe':'Bundle ID，如 md.obsidian';
  allowed=new Set(c.apps);blocked=new Set(c.blocked);
  apps={...data.apps};for(const id of [...allowed,...blocked])apps[id] ||= id;
  renderApps();
  find('#vision-permissions').hidden=data.platform!=='darwin'||!window.journalVisionPermission;
  find('#vision-save').textContent=c.enabled?'保存更改':'保存设置';
  find('#vision-enable').textContent=c.enabled?'立即暂停':'保存并开启';
  find('#vision-enable').classList.toggle('primary',!c.enabled);
  find('#vision-enable').classList.toggle('quiet',c.enabled);
  form.hidden=false;renderList();status(result)
 }
 function status(r){
  const state=issues[r.issue]||(!r.config.enabled?'未开启':r.budgetReached?'已到预算':!r.activity?'请先开启前台应用记录':r.accessibility===false?'等待辅助功能权限':r.permission===false?'等待屏幕录制权限':'已开启');
  find('#vision-status').textContent=state;
  find('#vision-status').classList.toggle('enabled',state==='已开启');
  const cost=r.config.endpoint?'自定义 '+r.customCalls+' / '+r.config.limit+' 次':'千问 '+(r.calls-r.customCalls)+' 次 · 约 ¥'+r.spend.toFixed(4);
  const usage=find('#vision-usage');
  const values=['本月请求 '+r.calls,'匹配 '+r.recognized,r.config.endpoint?'自定义 '+r.customCalls+' / '+r.config.limit:'约 ¥'+r.spend.toFixed(4)];
  usage.replaceChildren(...values.map(text=>{const item=document.createElement('span');item.textContent=text;return item}));
  usage.title=cost;
  const stats=r.resources,n=stats?.samples;
  find('#vision-resource').hidden=r.platform!=='darwin';
  find('#vision-samples').textContent=n?'今日开销 · '+n+' 次自动识别':'今日开销 · 等待首次自动识别';
  find('#vision-resource dl').hidden=find('#vision-resource small:last-child').hidden=!n;
  if(n){
   const ms=v=>(v/n).toFixed(1)+' ms';
   const values=[ms(stats.captureMs),ms(stats.cpuMs),stats.maxRSSBytes?(stats.maxRSSBytes/1048576).toFixed(1)+' MiB':'—',ms(stats.modelMs)];
   find('#vision-resource').querySelectorAll('dd').forEach((el,i)=>el.textContent=values[i])
  }
 }
 async function sync(payload,quiet=false){
  if(busy){if(!quiet&&!payload)setTimeout(()=>sync(),150);return}
  busy=true;find("#vision-save").disabled=find("#vision-enable").disabled=true;
  try{
   const response=await fetch('/api/auto/vision/settings',payload?{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{});
   const result=await response.json();if(!response.ok)throw Error(result.error||'设置读取失败');
   if(result.platform==='darwin'&&window.journalVisionPermission){
    const p=await window.journalVisionPermission();
    result.accessibility=p.accessibility;result.permission=p.granted;permissions(p)
   }
   if(quiet)status(result);else show(result);
   if(payload)toast(result.config.enabled?'已保存识别规则':'已保存，窗口识别关闭')
  }catch(e){find('#vision-status').textContent=e.message;if(!quiet)toast(e.message,true)}finally{busy=false;find("#vision-save").disabled=find("#vision-enable").disabled=false}
 }
 function configuration(enabled){
  const interval=field('interval').value==='custom'?Number(field('intervalSeconds').value):Number(field('interval').value);
  return {...features.config(),instructions:editor.value.trim()===data.defaultInstructions?'':editor.value.trim(),leisure:field('leisure').value,daily:field('daily').value,enabled,settleSeconds:+field('settleSeconds').value,maxWidth:+field("maxWidth").value,quality:+field("quality").value,unfinished:field('unfinished').checked,keepToday:field('keepToday').checked,apps:[...allowed],blocked:[...blocked],exclude:exclude(),endpoint:custom()?field('endpoint').value.trim():'',limit:+field('limit').value,projects:[...selected],model:custom()?field('modelID').value.trim():field('model').value,interval,budget:+field('budget').value};
 }
 function save(enabled){
  if(!form.reportValidity())return;
  const config=configuration(enabled);
  if(config.daily&&config.daily===config.leisure){find('#vision-personal').open=true;return toast('娱乐和日常请选择不同项目',true)}
  if(enabled&&exclude()&&!field('consent').checked)return toast('请确认排除模式的截图范围',true);
  if(enabled&&candidates().length>60)return toast('候选项目合计不能超过 60 项',true);
  if(enabled&&((!config.unfinished&&!config.projects.length&&!config.leisure&&!config.daily)||(!exclude()&&!config.apps.length)))return toast('请先选择允许识别的应用和项目',true);
  const key=field('key').value.trim();field('key').value='';
  sync({config,key})
 }
 form.onsubmit=e=>{e.preventDefault();save(data.config.enabled)};
 find('#vision-enable').onclick=()=>data.config.enabled?sync({config:{...data.config,enabled:false}}):save(true);
 find('#vision-default').onclick=()=>{
  field('maxWidth').value=1440;field('quality').value=78;resetTest()
 };
 function permissions(p){
  for(const [id,label,allowed] of [['#vision-access','辅助功能',p.accessibility],['#vision-permission','屏幕录制',p.granted]]){
   const button=find(id);button.textContent=label+(allowed?' · 已允许':' · 去授权');button.disabled=!!allowed
  }
 }
 for(const [id,check] of [['#vision-access','accessibility'],['#vision-permission','screen']]){
  find(id).onclick=async()=>{
   const r=await window.journalVisionPermission(check);permissions(r);
   if(!r.supported)toast('需要 macOS 14 或更高版本',true);
   else if(!r.granted||!r.accessibility)toast('请在系统设置中允许当前版本的项目手记，必要时退出并重新打开')
  }
 }
 form.addEventListener('invalid',e=>{const group=e.target.closest('#vision-advanced');if(group)group.open=true},true);
 window.addEventListener('focus',()=>{if(details.open&&panel.getClientRects().length)sync(null,true)});
 details.ontoggle=()=>{
  clearInterval(timer);
  if(details.open){sync();timer=setInterval(()=>{if(panel.getClientRects().length)sync(null,true)},30000)}
  else {field('key').value='';resetTest()}
 };
 document.querySelector('[data-section=vision-panel]').addEventListener('click',()=>{details.open=true});
 new IntersectionObserver(entries=>{if(entries[0].isIntersecting&&!details.open)sync(null,true)}).observe(panel);
}
