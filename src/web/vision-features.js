// A recommendation is never a prompt feature until explicitly selected and saved.
export function featureEditor(panel,projects,esc,toast){
 const root=panel.querySelector('#vision-features');
 const find=s=>root.querySelector(s),project=find('select'),input=find('input[type=text]'),opt=find('input[type=checkbox]');
 const description=find('#vision-description'),limit=80;
 let terms=new Map(),descriptions=new Map(),recommendations={};
 function counts(){
  const count=new Set([...terms.keys(),...descriptions.keys()]).size;
  find('summary small').textContent=count?count+' 个项目':'可选';
  find('[data-description-count]').textContent=Array.from(description.value).length+' / '+limit+' 字';
 }
 function updateDescription(){
  const chars=Array.from(description.value);
  if(chars.length>limit){
   description.value=chars.slice(0,limit).join('');
   toast('每个项目最多 80 字，已保留前 80 字',true);
  }
  const value=description.value.trim();
  if(project.value&&value)descriptions.set(project.value,value);
  else descriptions.delete(project.value);
  counts();
  changed();
 }
 description.oninput=e=>{if(!e.isComposing)updateDescription()};
 description.addEventListener('compositionend',updateDescription);
 function draw(){
  const id=project.value,words=terms.get(id)||[];
  const ranked=Object.entries(recommendations[id]||{}).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))
   .filter(([word])=>!words.some(w=>w.toLowerCase()===word.toLowerCase())).slice(0,8);
  counts();
  find('[data-limit]').textContent='本项目 '+words.length+' 个词，最多 5 个';
  find('[data-words]').innerHTML=words.map((w,i)=>`<span><button class="quiet" type="button" data-edit="${i}" title="修改识别词">${esc(w)}</button><button class="quiet" type="button" data-delete="${i}" aria-label="删除 ${esc(w)}">×</button></span>`).join('');
  find('[data-ranking]').innerHTML=ranked.length?ranked.map(([w,n])=>`<button type="button" class="quiet" data-add="${esc(w)}" title="加入识别词">${esc(w)} <small>${n} 次</small> ＋</button>`).join(''):'<small>还没有推荐词</small>';
  find('[data-ranking]').hidden=!opt.checked;
  find('[data-enter]').disabled=!id||words.length>=5&&input.dataset.index==null;
  find('[data-enter]').textContent=input.dataset.index==null?'添加':'更新';
 }
 function changed(){root.dispatchEvent(new Event('featureschanged',{bubbles:true}))}
 function reset(){input.value='';delete input.dataset.index;draw();changed()}
 function selectProject(){
  description.disabled=!project.value;
  description.value=descriptions.get(project.value)||'';
  reset();
 }
 function add(value,index){
  const word=value.trim(),id=project.value,words=[...(terms.get(id)||[])];
  if(!id||index==null&&words.length>=5)return toast('每个项目最多 5 个识别词',true);
  if(!/^[\p{Script=Han}a-zA-Z0-9][\p{Script=Han}a-zA-Z0-9 +_-]{0,16}[\p{Script=Han}a-zA-Z0-9+]$/u.test(word)||/\d{5}|^sk[-_]|密码|密钥|令牌|验证码|token|secret|password|api.?key|ignore|指令|忽略|^\d+$/i.test(word))return toast('请使用 2 至 18 字的项目短词，避免敏感信息',true);
  if(words.some((w,i)=>i!==index&&w.toLowerCase()===word.toLowerCase()))return toast('该识别词已添加',true);
  words[index??words.length]=word;terms.set(id,words);reset();
 }
 project.onchange=selectProject;opt.onchange=draw;
 input.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Enter'){e.preventDefault();find('[data-enter]').click()}
  if(e.key==='Escape'){e.preventDefault();reset()}
 };
 root.onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  const words=terms.get(project.value)||[],d=b.dataset;
  if('edit' in d){input.value=words[d.edit];input.dataset.index=d.edit;input.select();draw()}
  if('delete' in d){words.splice(+d.delete,1);if(!words.length)terms.delete(project.value);reset()}
  if('enter' in d)add(input.value,input.dataset.index==null?null:+input.dataset.index);
  if('add' in d)add(d.add);
 };
 return {
  load(data){
   const prev=project.value;
   const ids=new Set(projects().map(p=>p.id));
   descriptions=new Map(Object.entries(data.config.descriptions||{}).filter(([id])=>ids.has(id)));
   terms=new Map(Object.entries(data.config.features||{}));
   recommendations=data.recommendations||{};
   opt.checked=!!data.config.suggestFeatures;
   project.innerHTML=projects().map(p=>`<option value="${esc(p.id)}">${esc([p.group,p.name].filter(Boolean).join(' / '))}</option>`).join('');
   if(projects().some(p=>p.id===prev))project.value=prev;
   selectProject();
  },
  config:()=>({descriptions:Object.fromEntries(descriptions),features:Object.fromEntries(terms),suggestFeatures:opt.checked})
 };
}
