const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'journal-sync-review-'))),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));


  const correct=path.join(dir,'正确课程资料'),wrong=path.join(correct,'History'),other=path.join(dir,'其他项目');fs.mkdirSync(wrong,{recursive:true});fs.mkdirSync(other);
  const wrongFile=path.join(wrong,'错误目录线索.pptx'),correctFile=path.join(correct,'正确课件.pptx'),otherFile=path.join(other,'不应补扫.pptx');
  for(const file of [wrongFile,correctFile,otherFile]){fs.writeFileSync(file,'test');const old=new Date(Date.now()-2*3600000);fs.utimesSync(file,old,old)}
  await page.addInitScript(platform=>{window[platform==='windows'?'journalWindowsHost':'journalMacHost']=true;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add(platform==='windows'?'native-windows':'native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href=platform==='windows'?'windows.css':'macos.css';document.head.append(css)})},process.env.JOURNAL_PLATFORM||'mac');
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  await page.evaluate(async roots=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'p1',name:'课程项目',color:'#799b98',note:'保留笔记',deadlines:[]},{id:'p2',name:'其他项目',color:'#977b98',note:'',deadlines:[]}];const d=new Date(),date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');e.state.entries=[{projectId:'p1',date,kind:'hours',hours:2,note:'保留当日备注'}];e.state.timelineDays={[date]:{blocks:[{id:'saved',projectId:'p1',start:540,end:600}],applied:[{id:'saved',projectId:'p1',start:540,end:600}]}};let r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text());const c=await(await fetch('/api/auto/status')).json();c.config.enabled=false;c.config.activity=false;c.config.bindings=[{projectId:'p1',path:roots[0]},{projectId:'p2',path:roots[1]}];r=await fetch('/api/auto/config',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:c.configRevision,config:c.config})});if(!r.ok)throw Error(await r.text());r=await fetch('/api/auto/scan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectId:'p1'})});if(!r.ok)throw Error(await r.text())},[wrong,other]);
  await page.waitForFunction(async()=>(await(await fetch('/api/auto/timeline')).json()).evidence.some(e=>e.name==='错误目录线索.pptx'));
  const state=()=>page.evaluate(async()=>(await(await fetch('/api/state')).json()).state);
  const evidence=()=>page.evaluate(async()=>(await(await fetch('/api/auto/timeline')).json()).evidence.filter(e=>e.name?.endsWith('.pptx')));
  const before=await state();fs.rmSync(wrong,{recursive:true});await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  const scanRequests=[];page.on('request',request=>{if(request.url().endsWith('/api/auto/scan'))scanRequests.push(request.postDataJSON())});
  await page.locator('[data-page="projects"]').click();await page.locator('[data-select-project="p1"]').click();await page.locator('#project-folders').click();
  const dialog=page.locator('#auto-settings-dialog');await dialog.waitFor();await dialog.locator('.auto-binding-path').fill(correct);await page.locator('#auto-save-config').click();await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(async()=>(await(await fetch('/api/auto/timeline')).json()).evidence.some(e=>e.name==='正确课件.pptx'));
  let clues=await evidence();assert(clues.some(e=>e.path===correctFile&&e.projectId==='p1'));assert(!clues.some(e=>e.name==='错误目录线索.pptx'));assert(!clues.some(e=>e.name==='不应补扫.pptx'));assert(scanRequests.some(r=>JSON.stringify(r.projectIds)==='["p1"]'));
  const ids=clues.map(e=>e.id).sort();await page.locator('#project-folders').click();await dialog.waitFor();await page.locator('#auto-save-config').click();await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(async()=>!(await(await fetch('/api/auto/status')).json()).stats.status.startsWith('正在'));assert.deepEqual((await evidence()).map(e=>e.id).sort(),ids,'resaving must not duplicate clues');
  await page.locator('#auto-entry').click();await page.locator('[data-file-project="p1"]').first().waitFor();const cards=await page.locator('[data-file-project="p1"] [data-evidence]').evaluateAll(nodes=>nodes.map(n=>n.dataset.evidence).join(' '));assert(cards.includes('正确课件.pptx'));assert(!cards.includes('错误目录线索.pptx'));
  if(process.env.JOURNAL_DATE_SCREENSHOTS){fs.mkdirSync(process.env.JOURNAL_DATE_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'corrected-clues.png')})}
  // Recording new modifications still follows the corrected binding.
  await page.evaluate(async()=>{const c=await(await fetch('/api/auto/status')).json();c.config.enabled=true;const r=await fetch('/api/auto/config',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:c.configRevision,config:c.config})});if(!r.ok)throw Error(await r.text())});fs.writeFileSync(correctFile,'new actual modification');
  await page.evaluate(async file=>{const r=await fetch('/api/auto/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paths:[file]})});if(!r.ok)throw Error(await r.text())},correctFile);
  clues=await evidence();assert(clues.some(e=>e.name==='正确课件.pptx'&&e.projectId==='p1'&&e.touches?.length));const after=await state();assert.deepEqual(after.entries,before.entries);assert.deepEqual(after.projects,before.projects);assert.deepEqual(after.timelineDays,before.timelineDays);
  // Global settings can correct several projects together without scans cancelling each other.
  const ga=path.join(dir,'全局更正A'),gb=path.join(dir,'全局更正B');fs.mkdirSync(ga);fs.mkdirSync(gb);fs.writeFileSync(path.join(ga,'A正确文件.pptx'),'a');fs.writeFileSync(path.join(gb,'B正确文件.pptx'),'b');
  await page.locator('#auto-open-settings').click();await dialog.waitFor();
  await dialog.locator('[data-folder-project="p1"] .auto-binding-path').fill(ga);await dialog.locator('[data-folder-project="p2"] .auto-binding-path').fill(gb);await page.locator('#auto-save-config').click();await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(async()=>{const e=(await(await fetch('/api/auto/timeline')).json()).evidence;return e.some(x=>x.name==='A正确文件.pptx'&&x.projectId==='p1')&&e.some(x=>x.name==='B正确文件.pptx'&&x.projectId==='p2')});
  assert(scanRequests.some(r=>r.projectIds?.includes('p1')&&r.projectIds?.includes('p2')));
  const final=await state();assert.deepEqual(final.entries,before.entries);assert.deepEqual(final.timelineDays,before.timelineDays);
  assert.deepEqual(errors,[]);console.log('PASS wrong History binding corrected to parent, old wrong clues hidden, new folder dates rescanned automatically, scoped scan, idempotence, updated file tracks, future modifications and confirmed records preserved');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
