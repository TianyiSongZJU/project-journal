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
  await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'p1',name:'论文研究',color:'#315c46',note:'',deadlines:[{id:'low',name:'整理实验记录',date:'2026-12-05',priority:'低',done:false},{id:'high',name:'中期汇报总结',date:'2026-12-05',priority:'高',done:false},{id:'legacy',name:'旧的已完成任务',date:'2026-12-04',priority:'中',done:true},{id:'cancelled',name:'已取消实验',date:'2026-12-07',priority:'高',done:false,cancelled:true,cancelReason:'计划调整'}]}];e.state.entries=[];const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())});
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  const getTask=id=>page.evaluate(async id=>(await(await fetch('/api/state')).json()).state.projects[0].deadlines.find(d=>d.id===id),id);
  const choose=async date=>{await page.locator('#mode-year').click();await page.locator('.heat-day[data-date="'+date+'"]').click()};
  const dialog=page.locator('#deadline-dialog');
  await choose('2026-12-05');
  await page.locator('#inspector-tasks [data-deadline-check="low"]').check();
  await page.waitForFunction(async()=>(await(await fetch('/api/state')).json()).state.projects[0].deadlines.find(d=>d.id==='low').done);
  assert.equal((await getTask('low')).completedDate,'2026-12-07');assert.equal((await getTask('low')).date,'2026-12-05');
  const toggleChecklistOption=async option=>{
   const menu=option.locator('xpath=ancestor::details[contains(@class,"checklist-menu")][1]');
   if(!await option.isVisible())await menu.locator('summary').click();
   await option.click();
   if(await option.isVisible())await page.keyboard.press('Escape');
  };
  const showDone=page.locator('#inspector-tasks-show-done');if(await showDone.getAttribute('aria-pressed')!=='true')await toggleChecklistOption(showDone);
  assert.match(await page.locator('#inspector-tasks').innerText(),/12月7日完成 · 晚2天/);
  await choose('2026-12-07');assert.match(await page.locator('#inspector-completions').innerText(),/整理实验记录/);
  assert.match(await page.locator('#inspector-day-total').innerText(),/0\s*小时/);
  assert.equal(await page.evaluate(async()=>(await(await fetch('/api/state')).json()).state.entries.length),0);
  await page.locator('#inspector-completions [data-edit-deadline="low"]').click();
  assert.equal(await page.locator('#deadline-status').inputValue(),'done');assert.equal(await page.locator('#deadline-completed-date').inputValue(),'2026-12-07');
  // Status belongs above the note separator, with the same segmented surface as priority.
  for(const status of ['pending','cancelled','done']){
   await page.locator('#deadline-status-options [data-task-status="'+status+'"]').click();
   assert.equal(await page.locator('#deadline-status').inputValue(),status);
   assert.equal(await page.locator('#deadline-status-options [aria-pressed="true"]').getAttribute('data-task-status'),status);
   const layout=await page.locator('.deadline-outcome-fields').evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect(),buttons=el.querySelector('#deadline-status-options').getBoundingClientRect();return {top:s.borderTopWidth,bottom:s.borderBottomWidth,buttonsAbove:buttons.bottom<r.bottom,belowMetadata:r.top>=document.querySelector('.deadline-properties').getBoundingClientRect().bottom}});
   assert.equal(layout.top,'0px');assert.equal(layout.bottom,'1px');assert(layout.buttonsAbove&&layout.belowMetadata);
  }
  const segmentStyle=el=>{const c=getComputedStyle(el);return [c.height,c.borderRadius,c.backgroundColor,c.padding]};
  assert.deepEqual(await page.locator('#deadline-status-options').evaluate(segmentStyle),await page.locator('#deadline-priority-options').evaluate(segmentStyle));
  // The checkbox path fills one normalized, unrotated viewBox on both themes.
  for(const scheme of ['light','dark']){
   await page.evaluate(scheme=>JournalAppearance.apply({scheme,accent:'fern'}),scheme);
   const mark=await page.locator('#deadline-done').evaluate(el=>{const s=getComputedStyle(el,'::after');return {transform:s.transform,border:s.borderTopWidth,mask:s.webkitMaskImage||s.maskImage}});
   assert.equal(mark.transform,'none');assert.equal(mark.border,'0px');assert.match(mark.mask,/svg/);
   if(process.env.JOURNAL_DATE_SCREENSHOTS){fs.mkdirSync(process.env.JOURNAL_DATE_SCREENSHOTS,{recursive:true});await dialog.screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'task-done-'+scheme+'.png')})}
  }
  await page.locator('#deadline-completed-date').fill('2026-12-06');await page.keyboard.press('Escape');await page.locator('#save-deadline').click();await dialog.waitFor({state:'hidden'});
  assert.equal((await getTask('low')).completedDate,'2026-12-06');
  await choose('2026-12-06');assert.match(await page.locator('#inspector-completions').innerText(),/整理实验记录/);
  await choose('2026-12-05');
  await page.locator('#inspector-deadlines [data-edit-deadline="high"]').click({button:'right'});
  await page.locator('.task-context-menu [data-task-action="cancel"]').click();
  assert.equal(await page.locator('#deadline-status').inputValue(),'cancelled');
  await page.locator('#deadline-cancel-reason').fill('汇报安排已调整');await page.locator('#save-deadline').click();await dialog.waitFor({state:'hidden'});
  const cancelled=await getTask('high');assert(cancelled.cancelled);assert(!cancelled.done);assert(!cancelled.completedDate);assert.equal(cancelled.cancelReason,'汇报安排已调整');
  assert.equal(await page.locator('#inspector-deadlines [data-edit-deadline="high"]').count(),0);
  assert.equal(await page.locator('#review-deadline-count').isVisible(),false);
  await page.locator('[data-page="projects"]').click();await page.locator('[data-select-project="p1"]').click();
  await toggleChecklistOption(page.locator('#project-deadline-panel [data-show-cancelled-deadlines]'));
  assert.equal(await page.locator('#project-deadline-panel .is-cancelled').count(),2);
  const high=page.locator('#project-deadline-panel [data-edit-deadline="high"]');assert(await high.isVisible());
  assert.match(await high.locator('..').innerText(),/已取消 · 汇报安排已调整/);
  if(process.env.JOURNAL_DATE_SCREENSHOTS)await page.locator('#project-deadline-panel').screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'task-cancelled.png')});
  await high.click({button:'right'});await page.locator('.task-context-menu [data-task-action="restore"]').click();
  await page.waitForFunction(async()=>!(await(await fetch('/api/state')).json()).state.projects[0].deadlines.find(d=>d.id==='high').cancelled);
  const restored=await getTask('high');assert(!restored.cancelled&&!restored.done&&!restored.cancelReason);
  // Legacy completed tasks must not acquire invented dates when simply edited.
  await toggleChecklistOption(page.locator('#project-show-done-deadlines'));
  await page.locator('#project-deadline-panel [data-edit-deadline="legacy"]').click();
  assert.equal(await page.locator('#deadline-completed-date').inputValue(),'');await page.locator('#save-deadline').click();await dialog.waitFor({state:'hidden'});
  assert(!(await getTask('legacy')).completedDate);
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);assert.equal((await getTask('low')).completedDate,'2026-12-06');assert((await getTask('cancelled')).cancelled);
  // The late-completion projection appears on its actual day in monthly details.
  await page.locator('[data-page="review"]').click();await page.locator('#mode-month').click();await page.locator('#month-input').fill('2026-12');await page.locator('#month-input').press('Tab');await page.keyboard.press('Escape');
  const detail=page.locator('#month-deadline-toggle');if(await detail.getAttribute('aria-pressed')!=='true')await detail.click();
  assert.equal(await page.locator('[data-open-day-ddl="2026-12-06"][data-month-deadline="low"][data-task-completion="true"]').count(),1);
  await page.locator('#quick-add-task').click();
  assert.equal(await page.locator('#deadline-status').inputValue(),'pending');
  if(process.env.JOURNAL_DATE_SCREENSHOTS)await dialog.screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'quick-task-layout.png')});
  await dialog.locator('.close-dialog').first().click();
  assert.deepEqual(errors,[]);console.log('PASS completion dates, backdating, linked daily/monthly completion records, cancellation/reason, pending reminder exclusion, cancelled visibility, restoration, legacy unknown dates, SVG checkmark and persisted reload');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
