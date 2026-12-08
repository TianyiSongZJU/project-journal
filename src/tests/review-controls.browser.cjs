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
   const e=await(await fetch('/api/state')).json();
   e.state.projects=Array.from({length:30},(_,i)=>({id:'p'+i,name:i?'Project '+i:'Research project',group:'Research',note:'',color:'#799b98',deadlines:[]}));
   e.state.entries=[{date:'2026-12-08',projectId:'p0',kind:'hours',hours:6.5,note:'A paragraph before heading.\n\n## Heading\n\nA paragraph after heading.'}];
   e.state.timelineDays={'2026-12-08':{blocks:[{id:'b1',projectId:'p0',start:600,end:660}],applied:[{id:'b1',projectId:'p0',start:600,end:660}]}};
   const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text());
  });
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#quick-add-task').click();
  const status=page.locator('#deadline-note-status');assert.equal(await status.getAttribute('data-state'),'pending');assert.equal(await status.locator('svg').count(),1);
  await page.locator('#deadline-name').fill('New task');await page.locator('#deadline-note').evaluate(input=>{input.value='Task note';input.dispatchEvent(new Event('input',{bubbles:true}))});
  await page.locator('#deadline-project').evaluate(input=>{input.value='p0';input.dispatchEvent(new Event('change',{bubbles:true}))});
  await page.route('**/api/state',async route=>{if(route.request().method()==='PUT')await new Promise(r=>setTimeout(r,350));await route.continue()});
  const saved=page.waitForResponse(r=>r.url().endsWith('/api/state')&&r.request().method()==='PUT');
  await page.evaluate(()=>{window.taskSave=window.journalSaveNote(document.querySelector('#deadline-note'))});await page.waitForFunction(()=>document.querySelector('#deadline-note-status').dataset.state==='saving');await page.evaluate(()=>window.taskSave);
  await saved;assert.equal(await status.getAttribute('data-state'),'saved');
  await page.locator('#deadline-dialog .close-dialog').first().click();
  await page.locator('#year-calendar .heat-day[data-date="2026-12-08"]').click();
  await page.locator('#inspector-day-total').hover();await page.locator('#tooltip .tooltip-note').waitFor();
  const flow=await page.locator('#tooltip .tooltip-note').evaluate(el=>({display:getComputedStyle(el).display,children:[...el.children].map(x=>({tag:x.tagName,y:x.getBoundingClientRect().top}))}));
  assert.equal(flow.display,'block');assert.deepEqual(flow.children.map(x=>x.tag),['P','H2','P']);assert(flow.children[0].y<flow.children[1].y&&flow.children[1].y<flow.children[2].y);
  assert((await page.locator('#tooltip .tooltip-heading>b').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)))>=20);
  if(process.env.JOURNAL_UI_SHOTS){fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'daily-detail.png')})}
  await page.locator('#project-filter>summary').click();await page.waitForTimeout(100);assert((await page.locator('#filter-options').boundingBox()).height>500);
  await page.locator('#project-filter>summary').click();await page.locator('#mode-month').click();
  async function gap(selector){return page.locator(selector).evaluate(input=>{const c=document.createElement('canvas').getContext('2d'),s=getComputedStyle(input);c.font=s.fontWeight+' '+s.fontSize+' '+s.fontFamily;const text=c.measureText(input.value).width,r=input.getBoundingClientRect(),icon=input.parentNode.querySelector('.date-picker-trigger').getBoundingClientRect();return icon.left-r.left-parseFloat(s.paddingLeft)-text})}
  const monthGap=await gap('#month-input');assert(monthGap>=0&&monthGap<14,'month icon gap '+monthGap);
  await page.locator('#mode-time').click();const rangeGap=await gap('#tr-start');assert(rangeGap>=0&&rangeGap<14,'range icon gap '+rangeGap);
  await page.locator('#auto-entry').click();await page.locator('#dt-date').waitFor();const dayGap=await gap('#dt-date');assert(dayGap>=0&&dayGap<14,'day icon gap '+dayGap);
  const panelLayout=await page.locator('.dt-allocations').evaluate(el=>{const box=el.getBoundingClientRect(),head=el.querySelector('.dt-list-heading').getBoundingClientRect(),count=el.querySelector('#dt-count').getBoundingClientRect(),total=el.querySelector('#dt-selected-total').getBoundingClientRect();return {top:count.y-head.y,totalTop:total.top,headingBottom:head.bottom,bottom:box.bottom-total.bottom,right:box.right-total.right}});assert(panelLayout.top<8);assert(panelLayout.totalTop>panelLayout.headingBottom+100);assert(panelLayout.bottom<24&&panelLayout.bottom>=0);assert(panelLayout.right<24&&panelLayout.right>=0);
  assert.equal(await page.locator('.dt-project-group .dt-project-breakdown,.dt-day-equation .dt-other-time').count(),0);
  assert.equal(await page.locator('#dt-project-totals').textContent(),'');
  if(process.env.JOURNAL_UI_SHOTS){fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'timeline.png')});}
  assert.equal(await page.locator('.dt-settlement-line').count(),0);assert(!(await page.locator('#dt-project-totals').isVisible()));assert(!(await page.locator('.dt-apply-row').isVisible()));
  assert.deepEqual(errors,[]);console.log('PASS shared note state, task save, vertical Markdown details, larger total, tall project filter, compact date icons and unchanged timeline totals');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
