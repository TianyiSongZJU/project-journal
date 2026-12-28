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
  await page.addInitScript(()=>{window.journalMacHost=true;addEventListener('DOMContentLoaded',()=>{
   document.documentElement.classList.add('native-mac');
   const css=document.createElement('link');css.rel='stylesheet';css.href='macos.css';document.head.append(css);
  })});
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  await page.evaluate(async()=>{
   const envelope=await(await fetch('/api/state')).json();
   envelope.state.projects=[{id:'p1',name:'论文研究',color:'#315c46',note:'',deadlines:[]},{id:'p2',name:'其他项目',color:'#7988a8',note:'',deadlines:[{id:'due2',name:'中期汇报总结',date:'2026-12-07',priority:'中',note:'准备汇报',done:false}]}];
   envelope.state.entries=[{projectId:'p1',date:'2026-12-07',kind:'hours',hours:2,note:''}];
   const response=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(envelope)});
   if(!response.ok)throw Error(await response.text());
  });
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#quick-add-task').click();
  const dialog=page.locator('#deadline-dialog'),date=page.locator('#deadline-date'),calendar=page.locator('.shared-calendar');
  assert.equal(await date.getAttribute('type'),'text');
  await date.fill('2026/12/9');await date.press('Tab');
  assert.equal(await date.inputValue(),'2026-12-09');
  assert.equal(await page.locator('#deadline-date-hint').textContent(),'大后天');
  // WebKit skips the calendar button on Tab when Full Keyboard Access is off.
  const inside=await date.evaluate(el=>el.closest('.shared-date-control').contains(document.activeElement));
  assert.equal(await calendar.isVisible(),inside);
  await date.click();
  assert(await calendar.isVisible());
  assert(await date.evaluate(el=>document.activeElement===el));
  await date.fill('2026-12-09');
  assert(await date.evaluate(el=>document.activeElement===el));
  const today=calendar.locator('[aria-current="date"]');
  assert.equal(await today.textContent(),'6今天');
  assert.equal(await today.evaluate(el=>getComputedStyle(el).fontWeight),'700');
  assert.match(await today.evaluate(el=>getComputedStyle(el).boxShadow),/inset/);
  assert.equal(await calendar.locator('.calendar-weekdays').textContent(),'一二三四五六日');
  assert.equal(await calendar.locator('.calendar-day-grid button').first().getAttribute('data-date'),'2026-11-30');
  await calendar.locator('[data-date="2026-12-09"]').focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.date),'2026-12-16');
  await page.keyboard.press('Escape');
  assert.equal(await calendar.count(),0);assert(await dialog.isVisible());
  await date.locator('..').locator('.date-picker-trigger').click();
  for(const scheme of ['light','dark']){
   await page.evaluate(scheme=>JournalAppearance.apply({scheme,accent:'fern'}),scheme);
   if(process.env.JOURNAL_DATE_SCREENSHOTS){fs.mkdirSync(process.env.JOURNAL_DATE_SCREENSHOTS,{recursive:true});await calendar.screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'calendar-'+scheme+'.png')})}
  }
  await calendar.locator('[data-date="2026-12-10"]').click();
  assert.equal(await date.inputValue(),'2026-12-10');
  assert.equal(await page.locator('#deadline-date-hint').textContent(),'下周四');
  assert.equal(await calendar.count(),0);
  await date.fill('下周四');await date.press('Tab');assert.equal(await date.inputValue(),'2026-12-10');
  await date.fill('2026-02-30');await date.press('Tab');
  assert(!(await date.evaluate(el=>el.checkValidity())));
  await date.fill('2027-01-04');await date.press('Tab');
  await date.click();
  await calendar.locator('.calendar-year').fill('2028');
  await calendar.locator('.calendar-month').fill('2');
  await calendar.locator('[data-date="2028-02-29"]').click();
  assert.equal(await date.inputValue(),'2028-02-29');
  await date.click();await date.fill('2026-12-10');
  await calendar.locator('[data-date="2026-12-11"]').click();
  assert.equal(await date.inputValue(),'2026-12-11');
  assert.equal(await calendar.count(),0);
  await dialog.locator('.close-dialog').first().click();
  await page.locator('#mode-month').click();
  await page.locator('#month-input').fill('2026/11');await page.locator('#month-input').press('Tab');
  assert.equal(await page.locator('#month-input').inputValue(),'2026-11');
  await page.locator('#month-input').click();
  assert.equal(await page.locator('#month-input').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.equal(await calendar.locator('.calendar-month-grid button').count(),12);
  await calendar.locator('[data-date="2026-12"]').click();
  assert.equal(await page.locator('#month-input').inputValue(),'2026-12');
  const numericStyle=el=>{const c=getComputedStyle(el);return [c.fontFamily,c.fontSize,c.fontWeight,c.letterSpacing]};
  const monthStyle=await page.locator('#month-input').evaluate(numericStyle);
  const rail=page.locator('.day-ddl-button[data-open-day-ddl="2026-12-07"]');
  for(const [deadlines,projects] of [[false,false],[false,true],[true,false],[true,true]]){
   for(const [id,wanted] of [['month-deadline-toggle',deadlines],['month-project-names',projects]]){
    const b=page.locator('#'+id);if((await b.getAttribute('aria-pressed')==='true')!==wanted)await b.click();
   }
   assert(await rail.isVisible(),'deadline rail must remain visible for '+deadlines+'/'+projects);
   const rect=await rail.boundingBox();assert(rect.width>0&&rect.height>10);
   if(process.env.JOURNAL_DATE_SCREENSHOTS)await rail.locator('..').screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'month-rail-'+deadlines+'-'+projects+'.png')});
  }
  await page.locator('#mode-year').click();
  assert.deepEqual(await page.locator('#year-input').evaluate(numericStyle),monthStyle);
  await page.locator('#mode-month').click();
  if(process.env.JOURNAL_DATE_SCREENSHOTS)await page.locator('.period-stepper').screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'month-navigation.png')});
  await page.locator('#mode-time').click();
  await page.locator('#tr-start').waitFor();
  assert.equal(await page.locator('#tr-start').getAttribute('type'),'text');
  assert.deepEqual(await page.locator('#tr-start').evaluate(numericStyle),monthStyle);
  assert.equal(await page.locator('#tr-start').evaluate(el=>getComputedStyle(el).opacity),'1');
  await page.locator('#tr-start').fill('2026-12-01');await page.locator('#tr-start').press('Tab');
  assert.equal(await page.locator('#tr-start').inputValue(),'2026-12-01');
  for(const width of [1240,1000,800,600]){
   await page.setViewportSize({width,height:850});
   for(const id of ['tr-start','tr-end'])assert(await page.locator('#'+id).evaluate(el=>{
    const cs=getComputedStyle(el),ctx=document.createElement('canvas').getContext('2d');ctx.font=cs.fontSize+' '+cs.fontFamily;
    const available=parseFloat(cs.width)-parseFloat(cs.borderLeftWidth)-parseFloat(cs.borderRightWidth)-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),needed=ctx.measureText(el.value).width;return available>=needed;
   }),id+' date must fit at '+width);
  }
  await page.setViewportSize({width:1240,height:850});
  await page.locator('#tr-start').press('Escape');
  if(process.env.JOURNAL_DATE_SCREENSHOTS)await page.locator('.tr-date-fields').screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'time-navigation.png')});
  await page.locator('#mode-year').click();
  await page.locator('.heat-day[data-date="2026-12-07"]').click();
  await page.locator('#inspector-deadlines [data-edit-deadline="due2"]').click();
  assert(await dialog.isVisible());
  assert.equal(await page.locator('#deadline-id').inputValue(),'due2');
  assert.equal(await page.locator('#deadline-name').inputValue(),'中期汇报总结');
  assert.equal(await page.locator('#deadline-date').inputValue(),'2026-12-07');
  await page.locator('#deadline-name').fill('中期汇报总结（调整）');
  await page.locator('#save-deadline').click();
  await page.waitForFunction(()=>!document.querySelector('#deadline-dialog').open);
  const saved=await page.evaluate(async()=>(await(await fetch('/api/state')).json()).state);
  assert.equal(saved.projects.find(p=>p.id==='p2').deadlines.find(d=>d.id==='due2').name,'中期汇报总结（调整）');
  assert.equal(saved.projects.find(p=>p.id==='p1').deadlines.length,0);
  const selectedDate=await page.locator('#inspector-date-title').getAttribute('aria-label');
  const year=page.locator('#year-calendar');
  const a=await year.locator('.heat-day[data-date="2026-12-07"]').boundingBox(),b=await year.locator('.heat-day[data-date="2026-12-14"]').boundingBox(),header=await year.locator('.year-week-range').boundingBox();
  await page.mouse.move(a.x+7,header.y+15);await page.mouse.down();await page.mouse.move(b.x+7,header.y+15,{steps:4});await page.mouse.up();
  assert.notEqual(await page.locator('#distribution-panel').getAttribute('data-range'),'');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#distribution-panel').getAttribute('data-range'),'');
  assert.equal(await page.locator('#inspector-date-title').getAttribute('aria-label'),selectedDate);
  assert(!(await page.locator('#month-inspector').evaluate(el=>el.classList.contains('selection-dismissed'))));
  assert.equal(await year.locator('.heat-day.inspected').getAttribute('data-date'),'2026-12-07');
  await page.locator('#auto-entry').click();
  await page.locator('#dt-date').waitFor();
  assert.equal(await page.locator('#dt-date').getAttribute('type'),'text');
  assert(await page.locator('#dt-date').isVisible());
  const historySummary=page.locator('summary').filter({hasText:'历史日期'}).first();
  if(await historySummary.count()){
   await historySummary.click();
   const month=page.locator('.dt-history-month [data-calendar-kind="month"]');
   assert(await month.isVisible());
   await page.locator('.dt-history-month .date-picker-trigger').click();
   assert(await calendar.isVisible());
   await calendar.locator('[data-step="-1"]').click();
   assert(await calendar.isVisible());
   assert(await historySummary.locator('..').evaluate(el=>el.open));
   await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS typed dates, Monday calendar, Esc layering, dates across years/leap days, month picker, unframed month navigation, readable time fields across window sizes, correct project deadline editing and week Esc preserving selected day');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
