// Local fixtures never use the user's notes, projects or active window.
async function sampleImage(mode,file,width,quality){
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 if(mode==='file'){
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>16*1024*1024)throw Error('请选择 16 MB 以内的 JPEG、PNG 或 WebP 图片');
  const img=new Image();
  const url=await new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('图片读取失败'));
   reader.readAsDataURL(file)
  });
  try{
   img.src=url;await img.decode();
   const scale=Math.min(1,width/img.width,(width*2/3)/img.height);
   canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
   ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height)
  }catch{throw Error('无法解码图片，请更换文件')}
 }else{
  canvas.width=900;canvas.height=280;
  ctx.fillStyle='#fafbf9';ctx.fillRect(0,0,900,280);
  ctx.fillStyle='#e9eee7';ctx.fillRect(0,0,210,280);
  ctx.fillStyle='#667565';ctx.font='20px system-ui';
  ['最近打开','端云推理','中期答辩'].forEach((t,i)=>ctx.fillText(t,24,54+i*60));
  ctx.fillStyle='#294638';ctx.font='bold 28px system-ui';
  const [title,text]={
   focus:['星桥手记 / 调整搜索','改进多关键词匹配，检查项目筛选结果。'],
   same:['中期答辩','检查讲稿和实验数据，更新第 3 页。'],
   none:['周末计划','周六上午去公园，下午去图书馆。']
  }[mode];
  ctx.fillText(title,252,62);ctx.font='22px system-ui';ctx.fillText(text,252,130);
 }
 const image=canvas.toDataURL('image/jpeg',quality/100).split(',')[1];
 if(image.length>8000000)throw Error('图片超过 6 MB，请降低分辨率或质量');
 return {image,tag:canvas.width+' × '+canvas.height+' · Q'+quality+' · '+Math.round(image.length*0.75/1024)+' KiB'}
}

export function setupVisionTest(find,field,refresh){
 const test=find('#vision-test'),request=find('#vision-request'),out=find('output');
 const preview=find('#vision-preview'),send=find('#vision-send'),file=field('sample'),mode=field('scenario');
 let pending,version=0,tag;
 const trials=find('#vision-trials');
 function reset(){
  version++;pending=null;request.hidden=true;out.textContent='';
  request.querySelector('img').removeAttribute('src');request.querySelector('pre').textContent='';
  preview.disabled=false;send.disabled=true
 }
 async function post(body){
  const response=await fetch('/api/auto/vision/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const r=await response.json();if(!response.ok)throw Error(r.error||'请求无效');return r
 }
 mode.onchange=()=>{trials.replaceChildren();reset();file.value='';file.hidden=mode.value!=='file'};
 document.addEventListener('click',e=>{file.dataset.choosing=e.target===file?'yes':'no'},true);
 file.onchange=()=>{trials.replaceChildren();reset()};
 test.closest('form').addEventListener('input',e=>{if(!test.contains(e.target))reset()});
 test.ontoggle=()=>{if(!test.open){trials.replaceChildren();file.value='';reset()}};
 preview.onclick=async()=>{
  reset();const current=version;preview.disabled=true;
  try{
   if(!field('quality').reportValidity())return;
   const sample=await sampleImage(mode.value,file.files[0],+field('maxWidth').value,+field('quality').value);
   const body={demo:mode.value!=='file',image:sample.image};
   if(version!==current)return;
   const r=await post(body);if(version!==current)return;
   request.querySelector('img').src='data:image/jpeg;base64,'+body.image;
   tag=r.payload.model+' · '+sample.tag;
   find('#vision-target').textContent=tag+' · '+r.url;
   request.querySelector('pre').textContent=JSON.stringify(r.payload,null,2);
   pending={...body,confirm:r.digest};request.hidden=false;send.disabled=false
  }catch(e){if(version===current)out.textContent=e.message}
  finally{if(version===current)preview.disabled=false}
 };
 send.onclick=async()=>{
  if(!pending)return;
  const current=version;send.disabled=preview.disabled=true;out.textContent='等待模型回复…';
  try{
   const r=await post(pending);if(version!==current)return;
   const usage=r.usage?.prompt_tokens?' · 输入 '+r.usage.prompt_tokens+' / 输出 '+r.usage.completion_tokens+' tokens':'';
   const cost=r.cost!=null?' · 估算 ¥'+r.cost.toFixed(6):'';
   if(r.status==='ok'){
    const row=document.createElement('small');row.textContent=tag+' · '+r.decision+usage+cost;trials.prepend(row);
    if(trials.children.length>12)trials.lastChild.remove()
   }
   const reason={auth:'请检查密钥或权限',limit:'请求受限',network:'网络错误',model:'模型不可用',invalid:'响应格式无效',service:'服务异常'};
   out.textContent=(r.status==='ok'?'识别结果 · '+r.decision:reason[r.status]||r.status)+' · '+r.ms+' ms'+usage+cost+'\n模型原文\n'+(r.reply||'未收到有效回复')
  }catch(e){if(version===current)out.textContent=e.message}
  finally{if(version===current){preview.disabled=false;pending=null}refresh()}
 };
 return reset
}
