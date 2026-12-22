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
  await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'p1',name:'论文研究',color:'#315c46',note:'',deadlines:[{id:'legacy',name:'最终论文修改',date:'2026-12-05',priority:'低',done:true,note:'除基金外'},{id:'same',name:'梳理问题与方法',date:'2026-12-05',priority:'低',done:true,completedDate:'2026-12-05'},{id:'late',name:'整理实验',date:'2026-12-05',priority:'低',done:true,completedDate:'2026-12-07'},{id:'cancelled',name:'暂缓实验',date:'2026-12-05',priority:'低',done:false,cancelled:true,cancelReason:'计划调整'},{id:'high',name:'中期汇报',date:'2026-12-05',priority:'高',done:true},{id:'cancel-high',name:'汇报取消',date:'2026-12-05',priority:'高',cancelled:true,done:false}]}];e.state.entries=[];e.state.weekly={'2026-11-30':{title:'本周研究',note:'',goals:[{id:'g',text:'整理材料',done:true}]}};const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())});
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#mode-year').click();await page.locator('.heat-day[data-date="2026-12-05"]').click();
  const settle=async()=>{
   await page.mouse.move(0,0);
   await page.evaluate(async()=>{await new Promise(requestAnimationFrame);await Promise.allSettled([...document.querySelectorAll('.checklist-menu button')].flatMap(b=>b.getAnimations().map(a=>a.finished)))});
  };
  const style=el=>{const c=getComputedStyle(el);return Object.fromEntries(['height','minHeight','padding','borderWidth','borderRadius','backgroundColor','color','fontSize','fontFamily','fontWeight','lineHeight','boxShadow'].map(k=>[k,c[k]]))};
  const showFilters=async control=>{
   const menu=control.locator('xpath=ancestor::details[contains(@class,"checklist-menu")][1]');
   if(!await menu.evaluate(el=>el.open))await menu.locator('summary').click();
  };
  const done=page.locator('#inspector-tasks-show-done'),cancel=page.locator('#inspector-task-panel [data-show-cancelled-deadlines]');
  await showFilters(done);
  if(await done.getAttribute('aria-pressed')!=='true')await done.click();if(await cancel.getAttribute('aria-pressed')!=='true')await cancel.click();
  assert.equal(await page.locator('.daily-task[data-task-id="legacy"] .task-result').count(),0);
  assert.equal(await page.locator('.daily-task[data-task-id="same"] .task-result').count(),0);
  assert.match(await page.locator('.daily-task[data-task-id="late"] .task-result').innerText(),/晚2天/);
  for(const id of ['late','cancelled']){
   const row=page.locator('.daily-task[data-task-id="'+id+'"]');
   assert(await row.evaluate(el=>{const a=el.querySelector('.task-name').getBoundingClientRect(),b=el.querySelector('.task-result').getBoundingClientRect();return a.top<b.bottom&&b.top<a.bottom}),'outcome detail must share the title line');
   assert(await row.locator('.task-result').getAttribute('title'));
  }
  assert.match(await page.locator('.daily-task[data-task-id="legacy"]').innerText(),/备注：除基金外/);
  for(const scheme of ['light','dark']){
   await page.evaluate(scheme=>JournalAppearance.apply({scheme,accent:'fern'}),scheme);
   await settle();assert.deepEqual(await done.evaluate(style),await cancel.evaluate(style),'daily active toggle styles '+scheme);
   if(process.env.JOURNAL_DATE_SCREENSHOTS){fs.mkdirSync(process.env.JOURNAL_DATE_SCREENSHOTS,{recursive:true});await page.locator('#inspector-task-panel').screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'daily-'+scheme+'.png')})}
   await done.click();await cancel.click();await settle();assert.deepEqual(await done.evaluate(style),await cancel.evaluate(style),'daily inactive toggle styles '+scheme);
   await done.click();await cancel.click();
  }
  await showFilters(page.locator('#inspector-show-done-deadlines'));await page.locator('#inspector-show-done-deadlines').click();await settle();
  assert.deepEqual(await page.locator('#inspector-show-done-deadlines').evaluate(style),await page.locator('#windows-project-nodes [data-show-cancelled-deadlines]').evaluate(style),'inspector node toggle styles');
  await page.locator('[data-page="projects"]').click();await page.locator('[data-select-project="p1"]').click();
  await showFilters(page.locator('#project-show-done-deadlines'));await page.locator('#project-show-done-deadlines').click();await settle();
  const projectDone=page.locator('#project-show-done-deadlines'),projectCancel=page.locator('#project-deadline-panel [data-show-cancelled-deadlines]');
  assert.deepEqual(await projectDone.evaluate(style),await projectCancel.evaluate(style),'project toggle styles');
  const d=await projectDone.boundingBox(),c=await projectCancel.boundingBox(),a=await page.locator('#new-deadline').boundingBox();assert(d.x+d.width<=c.x&&c.x+c.width<=a.x,'project actions stay grouped and ordered');
  if(process.env.JOURNAL_DATE_SCREENSHOTS)await page.locator('#project-deadline-panel>summary').screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'project-actions.png')});
  assert.equal(await page.locator('#project-deadline-panel [data-task-id="high"] .task-result').count(),0);
  const expectedActive=await projectDone.evaluate(style);
  await page.locator('[data-page="review"]').click();await page.locator('#mode-year').click();
  await page.locator('#deadline-panel').evaluate(el=>el.open=true);
  const reviewDone=page.locator('#show-done-deadlines');await showFilters(reviewDone);if(await reviewDone.getAttribute('aria-pressed')!=='true')await reviewDone.click();await settle();
  assert.deepEqual(await reviewDone.evaluate(style),await page.locator('#deadline-panel [data-show-cancelled-deadlines]').evaluate(style),'overview toggle styles');
  await page.locator('#mode-month').click();await page.locator('[data-open-week="2026-11-30"]').evaluate(el=>el.click());
  const weeklyDone=page.locator('.weekly-show-done');await showFilters(weeklyDone);if(await weeklyDone.getAttribute('aria-pressed')!=='true')await weeklyDone.click();await settle();
  assert.deepEqual(await weeklyDone.evaluate(style),expectedActive,'weekly uses the same visibility control');
  assert.deepEqual(errors,[]);console.log('PASS consistent active/inactive completion/cancellation controls across daily, inspector and project views in both themes; compact task rows preserve notes and late-completion details');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
