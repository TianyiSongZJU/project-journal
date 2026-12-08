const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-sync-review-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));


  await page.clock.setFixedTime(new Date('2026-12-07T12:00:00+08:00'));
  await page.addInitScript(platform=>{const mac=platform==='mac';window.journalMacHost=mac;window.journalWindowsHost=!mac;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add(mac?'native-mac':'native-windows');const css=document.createElement('link');css.rel='stylesheet';css.href=mac?'macos.css':'windows.css';document.head.append(css)})},process.env.JOURNAL_PLATFORM||'mac');
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'p1',name:'人工智能安全课程PPT',color:'#977b98',note:'',deadlines:[{id:'low',name:'按照新要求简要梳理一下，给个初稿',date:'2026-12-07',priority:'低',done:false}]},{id:'empty',name:'空项目',color:'#798b7d',note:'',deadlines:[]},{id:'mixed',name:'研究项目',color:'#798b98',note:'',deadlines:[{id:'done',name:'已完成节点',date:'2026-12-07',priority:'中',done:true},{id:'cancel',name:'已取消节点',date:'2026-12-07',priority:'中',done:false,cancelled:true},{id:'pending',name:'待完成节点',date:'2026-12-07',priority:'高',done:false}]}];e.state.entries=[];const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())});
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('#mode-year').click();await page.locator('.heat-day[data-date="2026-12-07"]').click();
  const select=async id=>{await page.locator('#inspector-project').evaluate((el,id)=>{el.value=id;el.dispatchEvent(new Event('change',{bubbles:true}))},id);await page.waitForFunction(id=>document.querySelector('#windows-project-nodes').dataset.projectId===id,id)};
  await select('p1');const priority=page.locator('#inspector-deadline-priority'),done=page.locator('#inspector-show-done-deadlines'),cancel=page.locator('#windows-project-nodes [data-show-cancelled-deadlines]');
  await priority.selectOption('低');
  assert(await page.locator('#inspector-project-deadlines [data-task-id="low"]').isVisible());
  assert.match(await page.locator('#windows-project-nodes .win-node-count').innerText(),/1 个待完成/);
  assert(await priority.isVisible()&&await priority.isEnabled());assert(await done.isVisible()&&await done.isDisabled());assert(await cancel.isVisible()&&await cancel.isDisabled());
  await priority.selectOption('中');assert.equal(await page.locator('#inspector-project-deadlines .inspector-project-node').count(),0);assert.equal(await page.locator('#windows-project-nodes .win-node-count').innerText(),'当前筛选无节点');assert(await priority.isVisible()&&await priority.isEnabled());
  await priority.selectOption('低');assert(await page.locator('#inspector-project-deadlines [data-task-id="low"]').isVisible());
  if(process.env.JOURNAL_DATE_SCREENSHOTS){fs.mkdirSync(process.env.JOURNAL_DATE_SCREENSHOTS,{recursive:true});await page.locator('#windows-project-nodes').screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'low-project.png')})}
  await select('empty');assert.equal(await page.locator('#windows-project-nodes .win-node-count').innerText(),'未设置');for(const b of [priority,done,cancel])assert(await b.isVisible()&&await b.isDisabled());assert(await page.locator('#inspector-add-deadline').isEnabled());
  await select('mixed');assert(await done.isEnabled()&&await cancel.isEnabled());await done.click();assert(await page.locator('#inspector-project-deadlines [data-task-id="done"]').isVisible());await cancel.click();assert(await page.locator('#inspector-project-deadlines [data-task-id="cancel"]').isVisible());
  await page.locator('[data-page="projects"]').click();await page.locator('[data-select-project="p1"]').click();
  const pdone=page.locator('#project-show-done-deadlines'),pcancel=page.locator('#project-deadline-panel [data-show-cancelled-deadlines]');
  assert(await pdone.isVisible()&&await pdone.isDisabled());assert(await page.locator('#project-deadline-priority').isVisible());
  if(await pcancel.getAttribute('aria-pressed')==='true')await pcancel.click();assert(await pcancel.isVisible()&&await pcancel.isDisabled());
  await page.locator('[data-select-project="empty"]').click();for(const b of [pdone,pcancel,page.locator('#project-deadline-priority')])assert(await b.isVisible()&&await b.isDisabled());
  assert.deepEqual(errors,[]);console.log('PASS low-priority project nodes shown by All, threshold filtering, accurate empty/filter summaries, always visible priority/completion/cancellation controls, disabled empty controls, switching projects and active filters');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
