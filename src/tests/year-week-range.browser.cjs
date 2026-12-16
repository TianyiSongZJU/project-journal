const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-sync-review-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));

  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00+08:00'));
  await page.addInitScript(platform=>{const mac=platform==='mac';window.journalMacHost=mac;window.journalWindowsHost=!mac;addEventListener('DOMContentLoaded',()=>{
   document.documentElement.classList.add(mac?'native-mac':'native-windows');
   const css=document.createElement('link');css.rel='stylesheet';css.href=mac?'macos.css':'windows.css';document.head.append(css);
  })},process.env.JOURNAL_PLATFORM||'mac');
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  await page.evaluate(async()=>{
   const envelope=await(await fetch('/api/state')).json();
   envelope.state.projects=[{id:'p1',name:'论文研究',color:'#315c46',note:'',group:'科研',deadlines:[]},{id:'p2',name:'课程准备',color:'#778899',group:'教学',note:'',deadlines:[]}];
   envelope.state.entries=[
    {projectId:'p1',date:'2026-11-30',kind:'hours',hours:2,note:''},
    {projectId:'p1',date:'2026-12-07',kind:'hours',hours:3,note:''},
    {projectId:'p2',date:'2026-12-14',kind:'hours',hours:4,note:''},
    {projectId:'p1',date:'2026-12-21',kind:'hours',hours:5,note:''},
    {projectId:'p1',date:'2026-12-28',kind:'hours',hours:6,note:''},
    {projectId:'p2',date:'2027-01-04',kind:'hours',hours:7,note:''}
   ];
   const response=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(envelope)});
   if(!response.ok)throw Error(await response.text());
  });
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#windows-launch-surface').waitFor({state:'detached'});
  const year=page.locator('#year-calendar'),band=year.locator('.year-week-range'),panel=page.locator('#distribution-panel');
  // Check the actual rendered shares, including a repeat unit switch and reduced motion.
  await page.emulateMedia({reducedMotion:'no-preference'});
  await panel.evaluate(el=>el.open=true);
  await page.click('#mode-month');
  const share=page.locator('.allocation[data-project=p1] span').first();
  assert.equal(await share.evaluate(el=>el.style.getPropertyValue('--previous-share')),'80%');
  assert.equal(await share.evaluate(el=>getComputedStyle(el).animationName),'share-settle');
  for(const unit of ['天','小时']){
   const change=await page.evaluate(()=>{
    const button=document.querySelector('#total-unit-toggle');button.click();
    return [button.querySelector('small').textContent,button.querySelector('strong').getAnimations().length];
   });
   assert.deepEqual(change,[unit,0]);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.click('#mode-year');
  assert.equal(await share.evaluate(el=>getComputedStyle(el).animationName),'none');
  assert.equal(await page.locator('#total-unit-toggle strong').evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await panel.evaluate(el=>el.open=false);
  const cell=date=>year.locator('.heat-day[data-date="'+date+'"]');
  await cell('2026-11-30').scrollIntoViewIfNeeded();
  const drag=async(from,to)=>{
   const a=await cell(from).boundingBox(),b=await cell(to).boundingBox(),header=await band.boundingBox();
   const y=header.y+header.height/2;
   await page.mouse.move(a.x+a.width/2,y);await page.mouse.down();
   await page.mouse.move(b.x+b.width/2,y,{steps:6});await page.mouse.up();
  };
  await drag('2026-11-30','2026-12-14');
  assert.equal(await panel.getAttribute('data-range'),'2026-11-30/2026-12-20');
  assert(await panel.evaluate(el=>el.open));assert(await page.locator('#year-range-summary').isVisible());assert(!(await page.locator('#month-inspector').isVisible()));assert.equal(await page.locator('.year-range-bar').count(),3);assert.match(await page.locator('#year-range-summary').textContent(),/9/);
  assert(await year.locator('.heat-grid').evaluate(el=>el.classList.contains('has-range-highlight')));
  assert.equal(await page.locator('#distribution .distribution-row').count(),2);
  assert.match(await page.locator('#distribution').textContent(),/5h/);
  assert.match(await page.locator('#distribution').textContent(),/4h/);
  if(process.env.JOURNAL_UI_SHOTS){fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'year-range.png')});await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'year-range-dark.png')});await page.emulateMedia({colorScheme:'light'})}
  assert(!(await page.locator('#weekly-workspace').isVisible()));
  assert(!(await page.locator('#batch-bar').isVisible()));
  assert(!(await panel.isVisible()));
  await page.waitForTimeout(500);
  assert.equal(await panel.getAttribute('data-range'),'2026-11-30/2026-12-20');
  await cell('2026-12-28').scrollIntoViewIfNeeded();
  await drag('2027-01-04','2026-12-28');
  assert.equal(await panel.getAttribute('data-range'),'2026-12-28/2027-01-10');
  assert.match(await page.locator('#distribution').textContent(),/6h/);
  assert.match(await page.locator('#distribution').textContent(),/7h/);
  await band.press('ArrowLeft');
  assert.equal(await panel.getAttribute('data-range'),'2026-12-21/2027-01-03');
  await band.press('ArrowRight');
  assert.equal(await panel.getAttribute('data-range'),'2026-12-28/2027-01-10');
  await band.press('ArrowLeft');
  await band.press('Shift+ArrowRight');
  assert.equal(await panel.getAttribute('data-range'),'2026-12-21/2027-01-10');
  assert.equal(await page.locator('.year-range-bar').count(),3);
  await band.press('Escape');
  assert.equal(await panel.getAttribute('data-range'),'');
  assert(!(await year.locator('.heat-grid').evaluate(el=>el.classList.contains('has-range-highlight'))));
  await cell('2026-11-30').scrollIntoViewIfNeeded();
  await drag('2026-11-30','2026-12-14');
  await cell('2026-12-07').click();
  assert.equal(await panel.getAttribute('data-range'),'');assert(await page.locator('#month-inspector').isVisible());
  await page.locator('#inspector-day-total').hover();await page.locator('#tooltip .tooltip-entry').first().waitFor();assert.equal(await page.locator('#tooltip .tooltip-ddl').count(),0);
  await drag('2026-11-30','2026-12-14');
  await band.press('Escape');
  assert.equal(await panel.getAttribute('data-range'),'');assert.match(await page.locator('#inspector-date-title').getAttribute('aria-label'),/^2026-12-07/);
  await drag('2026-11-30','2026-12-14');
  const prior=await panel.getAttribute('data-range'),box=await year.boundingBox(),header=await band.boundingBox();
  const at=await cell('2026-12-07').boundingBox();
  await page.mouse.move(at.x+7,header.y+10);await page.mouse.down();
  const beforeScroll=await year.evaluate(el=>el.scrollLeft);
  await page.mouse.move(box.x+box.width-2,header.y+10);
  await page.waitForTimeout(450);
  assert((await year.evaluate(el=>el.scrollLeft))>beforeScroll);
  await year.dispatchEvent('pointercancel');
  await page.mouse.up();
  assert.equal(await panel.getAttribute('data-range'),prior);
  if(process.env.JOURNAL_WEEK_RANGE_SCREENSHOT)await year.screenshot({path:process.env.JOURNAL_WEEK_RANGE_SCREENSHOT});

  assert.deepEqual(errors,[]);
  console.log('PASS multi-week drag, reverse drag across year, grouped totals, keyboard, clearing, day selection, editor and batch untouched');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
