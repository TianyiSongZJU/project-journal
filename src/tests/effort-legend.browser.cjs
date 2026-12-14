const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-sync-review-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));

  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+08:00'));
  await page.addInitScript(platform=>{window[platform==='windows'?'journalWindowsHost':'journalMacHost']=true;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add(platform==='windows'?'native-windows':'native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href=platform==='windows'?'windows.css':'macos.css';document.head.append(css)})},process.env.JOURNAL_PLATFORM||'mac');
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);

  await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'p',name:'Project',group:'科研',color:'#799b98',note:'Keep project note',deadlines:[]}];e.state.entries=[{projectId:'p',date:'2026-12-10',kind:'hours',hours:2,note:'Keep daily note'}];const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())});await page.reload();await page.waitForFunction(()=>window.journalViewReady);

  await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.entries=[0,1,3,5,8,12].map((hours,i)=>({projectId:'p',date:'2026-12-'+String(i+5).padStart(2,'0'),kind:'hours',hours,note:''}));e.state.settings.estimates={很短:1,短:2,中:4,长:7,很长:10};const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())});await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  const before=await page.evaluate(async()=>await(await fetch('/api/state')).json());
  const chip=n=>page.locator('[data-effort-level="'+n+'"]');
  const muted=async date=>page.locator('.calendar-surface [data-date="'+date+'"][data-level]:visible').evaluate(el=>(el.closest('.month-day-wrap')||el).classList.contains('effort-muted'));
  await page.locator('[data-effort-level]').first().waitFor();assert.equal(await page.locator('[data-effort-level]').count(),6);
  const previewed=date=>page.locator(`.calendar-surface [data-date="${date}"][data-level]:visible`).evaluate(el=>(el.closest('.month-day-wrap')||el).classList.contains('effort-preview'));
  await chip(0).hover();
  assert(await previewed('2026-12-04'));
  assert(!await previewed('2026-12-11'));
  await chip(5).hover();
  assert(await previewed('2026-12-10'));
  await page.mouse.move(1,1);
  const colors=()=>page.locator('.heat-day:visible').evaluateAll(days=>days.map(day=>getComputedStyle(day).backgroundColor));
  for(const scheme of ['dark','light']){
   await page.evaluate(scheme=>JournalAppearance.apply({scheme,accent:'fern'}),scheme);
   await page.waitForTimeout(300);
   const original=await colors();
   await chip(1).hover();
   assert.deepEqual(await colors(),original);
   assert.equal(await page.locator('.heat-day.effort-preview:visible').count(),1);
   assert.equal(await page.locator('.heat-day.effort-preview:visible').getAttribute('data-level'),'1');
   await page.mouse.move(1,1);
   assert.equal(await page.locator('.effort-preview').count(),0);
  }
  await chip(1).hover();
  assert.equal(await muted('2026-12-08'),false);
  assert.equal(await muted('2026-12-06'),false);
  assert.equal(await chip(1).getAttribute('aria-pressed'),'false');
  await page.mouse.move(1,1);
  assert.equal(await muted('2026-12-08'),false);
  await chip(1).hover();assert.match(await page.locator('.effort-legend-tip').innerText(),/^0-2h$/);await chip(1).click();assert.equal(await chip(1).getAttribute('aria-pressed'),'true');assert.equal(await muted('2026-12-06'),false);assert.equal(await muted('2026-12-08'),true);assert(await page.locator('.heat-day.effort-muted').evaluateAll(els=>new Set(els.map(el=>getComputedStyle(el).backgroundColor)).size===1),'unselected levels have one uniform background');
  await chip(3).click();assert.equal(await muted('2026-12-08'),false);assert.equal(await muted('2026-12-07'),true);assert.equal(await chip(1).getAttribute('aria-pressed'),'true');
  await page.locator('#mode-month').click();await page.waitForTimeout(100);assert.equal(await muted('2026-12-08'),false);assert.equal(await muted('2026-12-10'),true);
  await chip(0).hover();
  assert(await previewed('2026-12-04'));
  assert(!await previewed('2026-12-11'));
  assert.equal(await muted('2026-12-08'),false);
  assert.equal(await muted('2026-12-10'),true);
  assert(await page.locator('.month-day-wrap.effort-preview:visible').count()>0);
  await page.mouse.move(1,1);
  assert.equal(await muted('2026-12-08'),false);
  assert.equal(await muted('2026-12-10'),true);
  await page.locator('#month-project-names').click();await page.waitForTimeout(100);assert.equal(await muted('2026-12-10'),true,'project rows inherit whole-day dimming');
  await chip(1).click();assert.equal(await muted('2026-12-06'),true);await chip(3).click();assert.equal(await page.locator('.calendar-surface .effort-muted').count(),0);
  await chip(5).focus();assert.match(await page.locator('.effort-legend-tip').innerText(),/^10h\+$/);await page.keyboard.press('Space');assert.equal(await chip(5).getAttribute('aria-pressed'),'true');await page.keyboard.press('Space');assert.equal(await chip(5).getAttribute('aria-pressed'),'false');
  await page.locator('#mode-year').click();await page.locator('#review-more>summary').click();assert(await page.locator('#review-stats-breakdown').isVisible());assert(await page.locator('#review-more .usage-help p').isVisible());
  if(process.env.JOURNAL_UI_SHOTS){fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'more-menu.png')})}
  const after=await page.evaluate(async()=>await(await fetch('/api/state')).json());assert.deepEqual(after.state,before.state);assert.equal(after.revision,before.revision);assert.deepEqual(errors,[]);console.log('PASS effort legend hover bounds, multi-select, year/month and project display, keyboard, clearing, static menu sections and unchanged records');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
