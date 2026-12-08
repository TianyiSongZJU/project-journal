const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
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
  await page.evaluate(async()=>{
   const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'a',name:'Alpha research',group:'Research',color:'#799b98',note:'',deadlines:[{id:'d1',name:'In-range task',date:'2026-12-09',priority:'低',done:false},{id:'d2',name:'Outside task',date:'2026-10-01',priority:'高',done:false},{id:'d3',name:'Completed task',date:'2026-12-10',priority:'中',done:true,completedDate:'2026-12-10'}]},{id:'b',name:'Beta research',group:'Research',color:'#789a99',note:'',deadlines:[]},{id:'c',name:'Teaching project',group:'Teaching',color:'#8b7a99',note:'',deadlines:[]}];
   e.state.entries=[{projectId:'a',date:'2026-12-07',kind:'hours',hours:3,note:''},{projectId:'b',date:'2026-12-08',kind:'hours',hours:2,note:''},{projectId:'c',date:'2026-12-14',kind:'hours',hours:4,note:''}];
   e.state.weekly={'2026-12-07':{title:'In-range journal',note:'Weekly progress',goals:[]},'2026-10-05':{title:'Outside journal',note:'Old notes',goals:[]}};
   const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text());
  });
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  const cell=date=>page.locator('#year-calendar .heat-day[data-date="'+date+'"]');await cell('2026-12-07').scrollIntoViewIfNeeded();
  await cell('2026-12-07').click();const oldDate=await page.locator('#inspector-date-title').getAttribute('aria-label');
  const a=await cell('2026-12-07').boundingBox(),b=await cell('2026-12-14').boundingBox(),band=await page.locator('.year-week-range').boundingBox();await page.mouse.move(a.x+7,band.y+band.height/2);await page.mouse.down();await page.mouse.move(b.x+7,band.y+band.height/2,{steps:4});await page.mouse.up();
  const range=page.locator('#year-range-summary');await range.waitFor();assert.equal(await range.locator('.range-slice').count(),3);
  assert(await page.locator('#deadline-panel').evaluate(el=>el.open));assert(await page.locator('#weekly-overview').evaluate(el=>el.open));
  assert.match(await page.locator('#upcoming').textContent(),/In-range task/);assert(!/Outside task/.test(await page.locator('#upcoming').textContent()));
  assert.match(await page.locator('#weekly-overview-list').textContent(),/In-range journal/);assert(!/Outside journal/.test(await page.locator('#weekly-overview-list').textContent()));
  const ring=await range.locator('.year-range-ring svg').boundingBox();await page.mouse.move(ring.x+ring.width*117/140,ring.y+ring.height*62/140);assert.match(await range.locator('.range-chart-tip').textContent(),/Teaching project/);
  await range.locator('.year-range-legend [data-range-item="0"]').hover();await page.waitForFunction(()=>document.querySelector('#year-range-summary').classList.contains('range-chart-active'),{},{timeout:3000}).catch(async e=>{console.log(await page.evaluate(()=>[...document.querySelectorAll(':hover')].map(el=>el.tagName+'.'+el.className)));await page.screenshot({path:'/private/tmp/range-hover-failure.png'});throw e});assert.equal(await range.locator('.range-slice.range-chart-match').count(),1);assert.equal(await range.locator('.year-range-bar button.range-chart-match').count(),1);assert.match(await range.locator('.range-chart-tip').textContent(),/Teaching project/);assert.match(await range.locator('.range-ring-center').textContent(),/44/);assert.equal(await range.locator('.range-ring-label').textContent(),'Teaching project');assert(!/Teaching/.test(await range.locator('.range-ring-center').textContent()));
  await range.locator('.year-range-bar button[data-range-item="0"]').focus();assert.match(await range.locator('.range-chart-tip').textContent(),/12-14/);
  await range.locator('.range-total-unit').click();assert.equal(await range.locator('.range-total-unit small').textContent(),'天');assert.match(await range.locator('.year-range-legend').textContent(),/天/);await range.locator('.range-total-unit').click();assert.equal(await range.locator('.range-total-unit small').textContent(),'小时');
  await range.locator('[data-range-grouped="true"]').click();assert.equal(await range.locator('.range-slice').count(),2);assert.match(await range.locator('.year-range-legend').textContent(),/Research/);assert.match(await range.locator('.year-range-legend').textContent(),/5h/);
  await range.locator('.year-range-legend button').first().hover();assert.match(await range.locator('.range-chart-tip').textContent(),/Research/);
  await range.locator('[data-range-grouped="false"]').click();assert.equal(await range.locator('.range-slice').count(),3);
  const menu=page.locator('#deadline-panel>summary>.checklist-menu');await menu.locator('summary').click();await page.locator('#show-done-deadlines').waitFor();
  const done=page.locator('#show-done-deadlines');assert.equal(await done.textContent(),'已完成');await done.click();assert.match(await page.locator('#upcoming').textContent(),/Completed task/);assert.equal(await done.textContent(),'已完成');assert.equal(await done.getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Escape');assert(!(await menu.evaluate(el=>el.open)));assert(await range.isVisible());
  const title=page.locator('#deadline-panel>summary>span').first();assert.equal(await title.evaluate(el=>getComputedStyle(el).whiteSpace),'nowrap');
  if(process.env.JOURNAL_UI_SHOTS){fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'refined-range.png')});await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'refined-range-dark.png')});await page.emulateMedia({colorScheme:'light'})}
  await range.locator('.year-range-legend button').first().focus();await page.keyboard.press('Escape');assert(!(await range.isVisible()));assert.equal(await page.locator('#inspector-date-title').getAttribute('aria-label'),oldDate);assert.match(await page.locator('#upcoming').textContent(),/Outside task/);assert.match(await page.locator('#weekly-overview-list').textContent(),/Outside journal/);
  assert.deepEqual(errors,[]);console.log('PASS linked chart hover/focus, project/group aggregation, range-scoped tasks and journals, concise toggles, restored all-year context and selected date');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
