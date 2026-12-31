const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-mcp-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  page.setDefaultTimeout(4000);
  await page.evaluate(async()=>{
   const data=await(await fetch('/api/state')).json();
   data.state.projects=[{id:'demo',group:'科研',name:'研究进展',color:'#799b98',note:'总体目标',deadlines:[]},{id:'demo2',group:'科研',name:'论文',color:'#799b98',deadlines:[]},{id:'demo3',group:'项目',name:'旧项目',completed:true,color:'#799b98',deadlines:[]}];
   data.state.entries=[];
   const res=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   if(!res.ok)throw Error(await res.text());
  });
  if(process.env.JOURNAL_BROWSER==='webkit')await page.waitForLoadState('networkidle');
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('[data-page=settings]').first().evaluate(el=>el.click());
  const serviceHeadings=page.locator(':is(#mcp-options,#vision-options)>summary h2');
  assert.equal(await serviceHeadings.count(),2);
  assert.equal(await serviceHeadings.locator('svg').count(),0);
  const reference=await page.locator('#alias-panel>h2').boundingBox();
  for(const heading of await serviceHeadings.all())assert(Math.abs((await heading.boundingBox()).x-reference.x)<1);

  await page.evaluate(()=>{window.journalVisionPermission=async check=>({supported:true,accessibility:check==='accessibility',granted:true})});
  await page.route('**/api/auto/vision/settings',async route=>{
   const response=await route.fetch(),data=await response.json();
   await route.fulfill({response,json:{...data,recommendations:{demo:{'推理加速':2,'协同训练':5}},resources:{samples:4,captureMs:192,cpuMs:46,maxRSSBytes:125468672,modelMs:2350}}})
  });
  await page.click('[data-section=vision-panel]');
  await page.waitForSelector('#vision-options form:visible').catch(async e=>{console.log(errors,await page.locator('#vision-panel').innerText());throw e});
  assert.equal(await page.locator('#vision-enable').innerText(),'保存并开启');
  assert.equal(await page.locator('#vision-key').inputValue(),'');
  await page.waitForSelector('#vision-access:visible');
  assert.equal(await page.isDisabled('#vision-permission'),true);
  assert.match(await page.innerText('#vision-access'),/去授权/);
  await page.click('#vision-access');
  await page.waitForFunction(()=>document.querySelector('#vision-access').disabled);
  assert.equal(await page.isChecked('[name=keepToday]'),false);
  assert.equal(await page.inputValue('[name=quality]'),'78');
  assert.equal(await page.inputValue('[name=maxWidth]'),'1440');
  assert.equal(await page.isDisabled('[name=intervalSeconds]'),true);
  assert.equal(await page.inputValue('[name=interval]'),'180');
  assert.equal(await page.inputValue('[name=settleSeconds]'),'5');
  for(const invalid of ['0','61','1.5']){
   await page.fill('[name=settleSeconds]',invalid);
   assert.equal(await page.locator('[name=settleSeconds]').evaluate(el=>el.validity.valid),false);
  }
  await page.fill('[name=settleSeconds]','12');
  await page.selectOption('[name=interval]','custom');
  await page.fill('[name=intervalSeconds]','76');
  assert.equal(await page.locator('[name=intervalSeconds]').evaluate(el=>el.validity.valid),false);
  await page.fill('[name=intervalSeconds]','75');
  await page.click('#vision-advanced>summary');
  await page.selectOption('[name=maxWidth]','1920');
  await page.fill('[name=quality]','85');
  await page.check('[name=unfinished]');
  await page.check('[name=keepToday]');
  assert.equal(await page.innerText('#vision-count'),'合计 2 项');
  await page.click('#vision-picker summary');
  await page.fill('#vision-query','科研');
  await page.check('#vision-all');
  assert.equal(await page.locator('#vision-picker summary small').innerText(),'2 / 3');
  await page.fill('#vision-query','旧项目');
  await page.check('#vision-all');
  assert.equal(await page.innerText('#vision-count'),'合计 3 项');
  await page.uncheck('[name=unfinished]');
  await page.uncheck('#vision-all');
  await page.check('[name=unfinished]');
  assert.equal(await page.innerText('#vision-count'),'合计 2 项');
  await page.check('#vision-apps input:first-of-type >> nth=0');
  const features=page.locator('#vision-features');
  await features.locator('summary').click();
  await features.locator('select').selectOption('demo');
  const description=features.locator('#vision-description');
  const demoDescription='追踪观测数据、整理实验结果，准备研究进展汇报。';
  await description.fill('测'.repeat(79)+'🌿尾');
  assert.equal(await description.inputValue(),'测'.repeat(79)+'🌿');
  assert.equal(await features.locator('[data-description-count]').innerText(),'80 / 80 字');
  await description.fill(demoDescription);
  await features.locator('select').selectOption('demo2');
  assert.equal(await description.inputValue(),'');
  await description.fill('草稿');
  await description.fill('  ');
  await features.locator('select').selectOption('demo');
  assert.equal(await description.inputValue(),demoDescription);
  await features.locator('input[type=checkbox]').check();
  assert.match(await features.locator('[data-add]').first().innerText(),/协同训练/);
  await features.locator('[data-add]').first().click();
  await features.locator('[data-edit]').click();
  await features.locator('input[type=text]').fill('云端训练');
  await features.locator('[data-enter]').click();
  if(process.env.JOURNAL_UI_SHOTS)await features.screenshot({path:process.env.JOURNAL_UI_SHOTS+'/features.png'});
  assert.match(await features.locator('[data-limit]').innerText(),/本项目 1 个词，最多 5 个/);
  await features.locator('summary').click();
  await page.click('#vision-personal>summary');
  await page.selectOption('[name=leisure]','demo3');
  assert.equal(await page.innerText('#vision-count'),'合计 3 项');
  await page.click('#vision-prompt>summary');
  await page.fill('#vision-instructions','先看当前选中的文档标题。');
  await page.waitForFunction(()=>document.querySelector('#vision-payload').textContent.includes('先看当前选中'));
  await page.click('[data-prompt-view=body]');
  await page.waitForFunction(()=>document.querySelector('#vision-payload').textContent.includes('data:image/jpeg'));
  const preview=JSON.parse(await page.innerText('#vision-payload'));
  assert.equal(preview.messages[1].content[1].image_url.url,'data:image/jpeg;base64,…');
  const candidates=JSON.parse(preview.messages[1].content[0].text);
  assert.deepEqual(candidates.features,{'1':['云端训练']});
  assert.deepEqual(candidates.descriptions,{'1':demoDescription});
  assert.deepEqual(candidates.personal,{'娱乐':3});
  assert.equal(JSON.stringify(preview).includes('协同训练'),false);
  await page.click('[data-prompt-view=prompt]');
  await page.click('[data-prompt-reset]');
  await page.waitForFunction(()=>document.querySelector('#vision-payload').textContent.includes('【定位当前活动】'));
  const finalPrompt=await page.innerText('#vision-payload');
  assert.match(finalPrompt,/【匹配项目】[\s\S]*features[\s\S]*【判断个人活动】[\s\S]*娱乐：[\s\S]*【无法确定】[\s\S]*【输出】/);
  assert(!finalPrompt.includes('日常'));
  assert(finalPrompt.includes('没有完整名称时'));
  assert(finalPrompt.includes('多条线索相互印证'));
  for(const [scheme,width] of [['light',1240],['dark',830]]){
   await page.setViewportSize({width,height:860});
   await page.evaluate(scheme=>window.JournalAppearance.apply({accent:'iris',scheme}),scheme);
   await features.locator('summary').click();
   assert(await features.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   if(process.env.JOURNAL_UI_SHOTS)await features.screenshot({path:process.env.JOURNAL_UI_SHOTS+'/description-'+scheme+'.png',scale:'css'});
   await features.locator('summary').click();
   if(process.env.JOURNAL_UI_SHOTS)await page.locator('#vision-prompt').screenshot({path:process.env.JOURNAL_UI_SHOTS+'/prompt-'+scheme+'.png',scale:'css'});
   assert(await page.locator('#vision-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await page.setViewportSize({width:1240,height:850});
  await page.click('#vision-prompt>summary');
  await page.selectOption('[name=leisure]','');
  await page.click('#vision-personal>summary');
  await page.click('#vision-save');
  await page.waitForFunction(async()=>(await (await fetch('/api/auto/vision/settings')).json()).config.projects?.length===2);
  await page.waitForFunction(()=>!document.querySelector('#vision-save').disabled);
  assert.deepEqual(await page.evaluate(async()=>(await (await fetch('/api/auto/vision/settings')).json()).config.features),{demo:['云端训练']});
  assert.deepEqual(await page.evaluate(async()=>(await (await fetch('/api/auto/vision/settings')).json()).config.descriptions),{demo:demoDescription});
  assert.equal(await description.inputValue(),demoDescription);
  assert.equal(await page.inputValue('[name=interval]'),'custom');
  assert.equal(await page.inputValue('[name=intervalSeconds]'),'75');
  assert.equal(await page.evaluate(async()=>(await fetch('/api/auto/vision/native',{headers:{'X-Journal-Token':'bad'}})).status),403);
  if(process.env.JOURNAL_SHOTS){
   for(const [accent,scheme,w] of [['slate','light',1190],['iris','dark',1050],['rose','light',830]]){
    await page.setViewportSize({width:w,height:860});
    await page.evaluate(([accent,scheme])=>window.JournalAppearance.apply({accent,scheme}),[accent,scheme]);
    await page.click('[data-section=vision-panel]');
    await page.waitForTimeout(300);
    await page.locator('#vision-panel').screenshot({path:process.env.JOURNAL_SHOTS+'/'+accent+'.png',scale:'css'});
    assert(await page.locator('#vision-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   }
  }
  await page.click('#vision-test>summary');
  let sent=0;
  await page.route('**/api/auto/vision/test',route=>{
   const body=route.request().postDataJSON();
   if(!body.confirm)return route.continue();
   sent++;return route.fulfill({json:{reply:'{"choice":1}',status:'ok',decision:'星桥手记',ms:113}})
  });
  for(const mode of ['same','none','focus']){
   await page.selectOption('[name=scenario]',mode);
   await page.click('#vision-preview');
   await page.waitForSelector('#vision-request:visible');
   assert.match(await page.locator('#vision-request pre').textContent(),/星桥手记/);
   assert(!(await page.locator('#vision-request pre').textContent()).includes(demoDescription));
   assert.equal(sent,0)
  }
  if(process.env.JOURNAL_SHOTS)await page.locator('#vision-test').screenshot({path:process.env.JOURNAL_SHOTS+'/preview.png',scale:'css'});
  await page.click('#vision-send');
  await page.waitForFunction(()=>document.querySelector('#vision-test output').textContent.includes('choice'));
  assert.equal(sent,1);
  const sample=await page.locator('#vision-request img').getAttribute('src');
  await page.selectOption('[name=scenario]','file');
  await page.setInputFiles('[name=sample]',{name:'fixture.jpg',mimeType:'image/jpeg',buffer:Buffer.from(sample.split(',')[1],'base64')});
  await page.click('#vision-preview');
  await page.waitForSelector('#vision-request:visible').catch(async e=>{console.log(await page.locator('#vision-test output').textContent(),errors);throw e});
  assert.match(await page.locator('#vision-request pre').textContent(),/研究进展/);
  assert((await page.locator('#vision-request pre').textContent()).includes(demoDescription));
  assert.equal(sent,1);
  await page.fill('[name=quality]','60');
  await page.click('#vision-preview');
  await page.waitForSelector('#vision-request:visible');
  assert.match(await page.innerText('#vision-target'),/Q60/);
  await page.fill('[name=quality]','85');
  await page.click('#vision-test>summary');
  assert.deepEqual(await page.evaluate(async()=>(await(await fetch('/api/auto/vision/today')).json()).rows),[]);
  let clears=0;
  await page.route('**/api/auto/vision/today*',route=>{
   if(route.request().method()==='DELETE'){clears++;return route.fulfill({status:204})}
   if(route.request().url().includes('?id='))return route.fulfill({body:Buffer.from(sample.split(',')[1],'base64'),contentType:'image/jpeg'});
   const rows=[{ID:'2026-12-28_165147_000000000.frame',MaxWidth:1920,Quality:85,Cost:0.00048,Input:1900,Output:50,Width:900,Height:280,Bytes:21000,Model:'demo-vision',Reason:'已采纳为线索',Choice:'科研 / 研究进展',Reply:'mock',App:'Demo',Project:'demo',Status:'ok',Confidence:95},{ID:'2026-12-28_165013_000000000.frame',MaxWidth:1920,Quality:85,Cost:0.00048,Input:1900,Output:50,Width:900,Height:280,Bytes:21000,Model:'demo-vision',Reason:'已采纳为线索',Choice:'科研 / 研究进展',Reply:'mock',App:'Demo',Project:'',Status:'ok'}];
   for(let i=49;i>=20;i--)rows.push({...rows[0],ID:'2026-12-28_16'+i+'13_000000000.frame',App:'Demo '+i});
   return route.fulfill({json:{rows:clears?[]:rows}})
  });
  await page.click('#vision-today>summary');
  await page.waitForFunction(()=>document.querySelector('.vision-history img').naturalWidth>0);
  assert.match(await page.innerText('#vision-resource'),/11.5 ms/);
  assert.match(await page.innerText('#vision-resource'),/587.5 ms/);
  const layout=()=>page.locator('.vision-history').evaluate(el=>{
   const list=el.firstElementChild,preview=el.lastElementChild;
   return {same:Math.abs(list.clientHeight-preview.clientHeight)<=1,scroll:list.scrollHeight>list.clientHeight,stack:preview.offsetTop>=list.offsetTop+list.offsetHeight,overflow:el.scrollWidth>el.clientWidth+1}
  });
  await page.setViewportSize({width:1240,height:850});
  assert.deepEqual(await layout(),{same:true,scroll:true,stack:false,overflow:false});
  // A row must not inherit the global quiet-button inset shadow on press or release.
  const history=page.locator('.vision-history>div'),row=history.locator('button').nth(1);
  await row.hover();await page.mouse.down();
  assert.equal(await row.evaluate(el=>getComputedStyle(el).boxShadow),'none');
  await page.mouse.up();
  assert.equal(await row.getAttribute('aria-pressed'),'true');
  assert.equal(await row.evaluate(el=>el.getAnimations().some(a=>a.transitionProperty==='box-shadow')),false);
  await history.locator('button').first().click();
  await page.click('.vision-history section summary');
  assert.equal((await layout()).same,true);
  await page.click('.vision-history section summary');
  await page.setViewportSize({width:480,height:800});
  assert.deepEqual(await layout(),{same:false,scroll:true,stack:true,overflow:false});
  await page.setViewportSize({width:1240,height:850});
  await page.click('#vision-assess button[value=yes]');
  assert.match(await page.innerText('#vision-comparison'),/100%/);
  assert.match(await page.innerText('#vision-comparison'),/0.000480/);
  if(process.env.JOURNAL_SHOTS)await page.locator('#vision-today').screenshot({path:process.env.JOURNAL_SHOTS+'/today.png',scale:'css'});
  if(process.env.JOURNAL_SHOTS){
   await page.evaluate(()=>window.JournalAppearance.apply({accent:'iris',scheme:'dark'}));
   await page.locator('#vision-today').screenshot({path:process.env.JOURNAL_SHOTS+'/today-dark.png',scale:'css'});
  }
  await page.click('#vision-scale');
  assert.equal(await page.locator('.vision-history img').evaluate(img=>img.clientWidth===img.naturalWidth),true);
  await page.click('#vision-scale');
  await page.click('#vision-clear');assert.equal(clears,0);
  await page.click('#vision-clear');await page.waitForSelector('.vision-history',{state:'hidden'});assert.equal(clears,1);
  await page.click('#vision-today>summary');
  await page.selectOption('[name=scope]','block');
  assert.equal(await page.locator('#vision-apps :checked').count(),0);
  await page.click('#vision-add');await page.fill('[name=appID]','md.obsidian');await page.click('#vision-apply');
  await page.selectOption('[name=provider]','custom');
  await page.fill('#vision-url','https://example.org/v1');await page.fill('[name=modelID]','demo-vision');
  await page.click('#vision-save');
  await page.waitForFunction(async()=>(await(await fetch('/api/auto/vision/settings')).json()).config.model==='demo-vision');
  const c=await page.evaluate(async()=>(await(await fetch('/api/auto/vision/settings')).json()).config);
  assert.equal(c.settleSeconds,12);assert.equal(c.interval,75);assert.deepEqual(c.blocked,['md.obsidian']);assert.equal(c.apps.length,1);assert.equal(c.exclude,true);assert.equal(c.keepToday,true);assert.equal(c.quality,85);assert.equal(c.maxWidth,1920);assert.equal(c.unfinished,true);
  await page.waitForFunction(()=>!document.querySelector('#vision-save').disabled);
  await page.click('#vision-enable');
  assert.equal(await page.locator('#vision-enable').innerText(),'保存并开启');
  if(process.env.JOURNAL_SHOTS){
   if(await page.locator('#vision-picker').evaluate(el=>el.open))await page.click('#vision-picker summary');
   await page.waitForTimeout(1800);
   await page.locator('#vision-panel').screenshot({path:process.env.JOURNAL_SHOTS+'/custom.png',scale:'css'});
  }
  await page.click('#vision-default');
  assert.equal(await page.inputValue('[name=quality]'),'78');
  await page.selectOption('[name=scope]','allow');
  assert.equal(await page.locator('#vision-apps :checked').count(),1);
  await page.fill('#vision-key','fake-test-value');
  await page.fill('#vision-url','https://example.net/v1');
  assert.equal(await page.inputValue('#vision-key'),'');
  assert.deepEqual(errors,[]);
  console.log('PASS vision settings');
 }finally{await browser?.close();server.kill();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(err=>{console.error(err);process.exitCode=1});
