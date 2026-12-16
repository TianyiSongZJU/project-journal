const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
function assertOpticalInset(el){const svg=el.querySelector('svg'),b=svg.querySelector('path').getBBox(),m=svg.getScreenCTM(),p=el.closest('.fold-panel,.node-section,#inspector-task-panel,#windows-project-nodes,#inspector-project-ddl-panel').getBoundingClientRect();return Math.abs((b.y*m.d+m.f-p.top)-(p.right-((b.x+b.width)*m.a+m.e)))<1}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-sync-review-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));

  await page.clock.setFixedTime(new Date('2026-12-08T12:00:00+08:00'));
  await page.addInitScript(platform=>{window[platform==='windows'?'journalWindowsHost':'journalMacHost']=true;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add(platform==='windows'?'native-windows':'native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href=platform==='windows'?'windows.css':'macos.css';document.head.append(css)})},process.env.JOURNAL_PLATFORM||'mac');
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'p',name:'Research project',color:'#799b98',note:'',deadlines:[{id:'d1',name:'Pending task',date:'2026-12-08',priority:'低',done:false},{id:'d2',name:'Completed task',date:'2026-12-08',priority:'低',done:true,completedDate:'2026-12-08'},{id:'d3',name:'Cancelled task',date:'2026-12-08',priority:'低',cancelled:true,cancelReason:'Cancelled',done:false},{id:'d4',name:'Medium task',date:'2026-12-08',priority:'中',done:false},{id:'d5',name:'High task',date:'2026-12-08',priority:'高',done:false}]}];e.state.entries=[{projectId:'p',date:'2026-12-08',kind:'hours',hours:1,note:''}];e.state.weekly={'2026-12-07':{title:'Weekly plan',note:'',goals:[{id:'g',text:'Completed goal',done:true}]}};const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())});
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('#year-calendar [data-date="2026-12-08"]').click();
  for(const mode of ['month','year']){
   await page.click('#mode-'+mode);await page.click('#period-today');
   await page.click('#'+mode+'-calendar [data-date="2026-12-10"]');
   await page.click('#inspector-add-deadline');
   await page.locator('#deadline-dialog').waitFor();
   assert.equal(await page.inputValue('#deadline-date'),'2026-12-10');
   await page.click('#deadline-dialog .dialog-heading .close-dialog');
  }
  await page.click('#year-calendar [data-date="2026-12-08"]');
  const tasks=page.locator('#inspector-task-panel');
  assert(await tasks.isVisible());
  await page.locator('#inspector-next').click();
  assert.equal(await tasks.boundingBox(),null);
  const editor=page.locator('#inspector-note').locator('..');
  const grip=editor.locator('.note-height-grip');
  await page.waitForFunction(()=>{
   const pane=document.querySelector('#month-inspector'),main=pane.closest('main');
   const bottom=main.getBoundingClientRect().bottom-parseFloat(getComputedStyle(main).paddingBottom);
   const box=pane.getBoundingClientRect();
   return box.bottom>=bottom-2&&pane.scrollTop===0&&pane.style.getPropertyValue('--year-pane-limit');
  });
  assert(await editor.evaluate(el=>el.closest('#month-inspector').scrollHeight-el.offsetHeight<el.getBoundingClientRect().top-el.closest('#month-inspector').getBoundingClientRect().top+60));
  const column=page.locator('.review-analytics');
  await column.evaluate(el=>{el.style.minHeight='1700px';el.closest('main').scrollTop=700});
  await page.waitForFunction(()=>{
   const pane=document.querySelector('#month-inspector'),main=pane.closest('main');
   const bottom=main.getBoundingClientRect().bottom-parseFloat(getComputedStyle(main).paddingBottom);
   return pane.getBoundingClientRect().top>=document.querySelector('.workspace-header').getBoundingClientRect().bottom&&Math.abs(pane.getBoundingClientRect().bottom-bottom)<2&&pane.scrollTop===0;
  });
  await column.evaluate(el=>{el.style.minHeight='';el.closest('main').scrollTop=0});
  await page.waitForFunction(()=>document.querySelector('#month-inspector').getBoundingClientRect().top>100);
  await grip.press('End');
  assert.equal(await grip.getAttribute('aria-valuenow'),'1200');
  await page.locator('#inspector-prev').click();
  assert(await tasks.isVisible());
  await page.waitForFunction(()=>document.querySelector('#inspector-note').parentElement.offsetHeight<1200);
  const daily=page.locator('.daily-tasks-heading>.checklist-menu');assert.equal(await daily.count(),1);await daily.locator('summary').click();await page.locator('#inspector-tasks-show-done').click();assert(await page.locator('.daily-task.is-done').isVisible());await page.locator('#inspector-task-panel [data-show-cancelled-deadlines]').click();assert(await page.locator('.daily-task.is-cancelled').isVisible());await daily.locator('[data-pending-filter=dayTasksPending]').click();assert(!(await page.locator('.daily-task:not(.is-done):not(.is-cancelled)').isVisible()));assert(await page.locator('.daily-task.is-done').isVisible());await page.keyboard.press('Escape');assert(!(await daily.evaluate(el=>el.open)));assert(await page.locator('#month-inspector').isVisible());
  assert(await page.locator('#inspector-add-deadline').evaluate(assertOpticalInset));
  const nodeCaption=page.locator('#windows-project-nodes .win-node-title');
  assert(await nodeCaption.locator('.checklist-symbol svg').isVisible());
  const gaps=await page.locator('#month-inspector .checklist-caption:visible').evaluateAll(labels=>labels.map(label=>{
   const icon=label.querySelector('svg'),box=icon.getBBox(),matrix=icon.getScreenCTM();
   const range=document.createRange();range.selectNodeContents(label.lastChild);
   return range.getBoundingClientRect().left-(matrix.e+matrix.a*(box.x+box.width));
  }));
  assert.equal(gaps.length,3);
  assert(Math.max(...gaps)-Math.min(...gaps)<0.5&&Math.max(...gaps)<8,JSON.stringify(gaps));
  const addTask=page.locator('#inspector-add-task');
  assert(await addTask.evaluate(assertOpticalInset));
  await addTask.click();
  assert.equal(await page.locator('#deadline-date').inputValue(),'2026-12-08');
  assert.equal(await page.locator('#deadline-priority').inputValue(),'低');
  assert.equal(await page.locator('#deadline-project').inputValue(),'p');
  await page.locator('#deadline-dialog .dialog-heading .close-dialog').click();
  const nodeMenu=page.locator('.inspector-node-actions>.checklist-menu');await nodeMenu.locator('summary').click();await nodeMenu.locator('[data-option=priority]').first().waitFor();assert(!(await page.locator('#inspector-deadline-priority').isVisible()));await nodeMenu.locator('[data-option=priority][data-value=高]').click();assert.deepEqual(await nodeMenu.locator('[data-option=priority]').evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-pressed'))),['true','false','false']);assert.equal(await page.locator('.inspector-project-node').count(),1);assert.match(await page.locator('#inspector-project-deadlines').textContent(),/High task/);await nodeMenu.locator('[data-option=priority][data-value=中]').click();assert.deepEqual(await nodeMenu.locator('[data-option=priority]').evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-pressed'))),['true','true','false']);assert.equal(await page.locator('.inspector-project-node').count(),2);await nodeMenu.locator('[data-option=priority][data-value=低]').click();assert.deepEqual(await nodeMenu.locator('[data-option=priority]').evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-pressed'))),['true','true','true']);assert.equal(await nodeMenu.locator('summary.has-selection').count(),0);assert.equal(await page.locator('#inspector-add-deadline').textContent(),'');await page.keyboard.press('Escape');
  await page.locator('[data-page="projects"]').click();await page.locator('[data-select-project="p"]').click();const projectMenu=page.locator('#project-deadline-panel>summary>.checklist-menu');await projectMenu.locator('summary').click();await page.locator('#project-show-done-deadlines').click();const options=await projectMenu.locator('[data-menu-section=visibility] .checklist-option-toggles>button').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {top:r.top,bottom:r.bottom}}));assert(Math.abs(options[1].top-options[0].top)<1);assert.equal(await page.locator('#project-show-done-deadlines').getAttribute('aria-pressed'),'true');await page.keyboard.press('Escape');
  const recordMenu=page.locator('#project-record-panel>summary>.checklist-menu');await recordMenu.locator('summary').click();await page.locator('#project-show-empty-records').click();assert.equal(await page.locator('#project-record-panel [data-edit-entry]').count(),0);assert.match(await page.locator('#project-record-panel .empty').textContent(),/备注/);await page.keyboard.press('Escape');
  assert.equal(await page.locator('#new-deadline').textContent(),'');assert.equal(await page.locator('#new-deadline').getAttribute('aria-label'),'添加节点');
  const layout=await projectMenu.locator('.checklist-option-section').evaluateAll(rows=>rows.map(row=>{const label=row.querySelector('.checklist-option-label').getBoundingClientRect(),group=row.querySelector('.checklist-option-segments,.checklist-option-toggles').getBoundingClientRect(),buttons=[...row.querySelectorAll('.checklist-option-segments>button,.checklist-option-toggles>button')].map(b=>b.getBoundingClientRect().width);return {center:Math.abs(label.y+label.height/2-group.y-group.height/2),gap:row.getBoundingClientRect().right-group.right,widths:buttons}}));layout.forEach(row=>{assert(row.center<1);assert(row.gap<2);assert(Math.max(...row.widths)-Math.min(...row.widths)<1)});const priorityWidth=await projectMenu.locator('[data-option=priority]').first().evaluate(el=>el.getBoundingClientRect().width);assert(priorityWidth<48);const background=await projectMenu.locator('[data-option=priority]').last().evaluate(el=>getComputedStyle(el).backgroundColor);assert(!['transparent','rgba(0, 0, 0, 0)'].includes(background));

  assert(await page.locator('#new-deadline').evaluate(assertOpticalInset));
  const alignment=await page.locator('#project-deadline-panel>summary').evaluate(el=>{const r=el.getBoundingClientRect(),menu=el.querySelector('.checklist-menu').getBoundingClientRect(),add=el.querySelector('#new-deadline').getBoundingClientRect();return {menu:menu.right,add:add.right,right:r.right}});assert(alignment.menu<=alignment.add&&alignment.right-alignment.add<20);
  if(process.env.JOURNAL_UI_SHOTS){fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});await projectMenu.locator('summary').click();await page.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'project-options.png')});await page.locator('.checklist-menu-popover:popover-open').screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'menu-light.png')});await page.emulateMedia({colorScheme:'dark'});await page.locator('.checklist-menu-popover:popover-open').screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'menu-dark.png')});await page.emulateMedia({colorScheme:'light'});await page.keyboard.press('Escape')}
  await page.locator('[data-page="review"]').click();await page.locator('#mode-year').click();await page.locator('#period-week').click();
  for(const mode of ['month','year']){
   await page.click('#mode-'+mode);await page.click('#period-prev');await page.click('#period-week');
   await page.locator('#weekly-workspace').waitFor();
   assert.equal(await page.inputValue('#weekly-title'),'Weekly plan');
   assert.equal(await page.locator('.weekly-goals-section .checklist-filter-empty:visible').count(),0);
   assert((await page.locator('.weekly-goals-section').boundingBox()).height<=46);
  }
  assert.equal(await page.locator('.weekly-section-heading .checklist-symbol svg').count(),1);
  const goalMenu=page.locator('.weekly-section-heading>.checklist-menu');await goalMenu.locator('summary').click();await page.locator('.weekly-show-done').click();assert(await page.locator('.weekly-goal.is-done').isVisible());await page.keyboard.press('Escape');assert(await page.locator('#weekly-workspace').isVisible());
  assert(await page.locator('.weekly-add-goal').evaluate(assertOpticalInset));
  assert.equal(await page.locator('.weekly-add-goal').textContent(),'');assert.deepEqual(errors,[]);console.log('PASS shared right-aligned menus for daily tasks, sidebar nodes, project nodes, daily records and weekly goals, working controls and layered Escape');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
