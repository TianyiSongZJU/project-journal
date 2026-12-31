process.env.TZ='Asia/Shanghai';
const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-rail-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2,timezoneId:'Asia/Shanghai'}),errors=[];page.on('pageerror',e=>errors.push(e.message));

  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+08:00'));
  await page.addInitScript(()=>{window.journalMacHost=true;window.journalSetProject=id=>window.lastJournalProject=id;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add('native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href='macos.css';document.head.append(css)})});
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);

  const day='2026-12-10';
  await page.evaluate(async()=>{
   const data=await(await fetch('/api/state')).json();
   data.state.projects=['a','b','c'].map((id,i)=>({id,name:'项目 '+id.toUpperCase(),color:['#67948c','#c3a372','#9685af'][i],note:'',deadlines:[]}));
   data.state.entries=[];data.state.timelineDays={};
   data.state.settings.appAliases=[{name:'Microsoft Edge',aliases:['msedge','BrowserAlias']}];
   const res=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   if(!res.ok)throw Error(await res.text());
  });
  const part=names=>{
   const minutes=Array.from(names,(project,at)=>({project,at,count:1})).filter(m=>m.project!=='-');
   const ids=new Set(minutes.map(m=>m.project));
   return {minutes,count:minutes.length,project:ids.size===1?minutes[0].project:'',conflict:ids.size>1};
  };
  const base=Date.parse(day+'T11:00:00+08:00')/1000;
  const activity=(offset,parts)=>({id:'app/'+offset,date:day,deviceId:'one',deviceName:'Mac',kind:'activity',app:'ChatGPT',
   bucketStart:base+offset*60,seconds:850,visionClues:parts.map(part)});
  const evidence=[activity(-15,['-----','----c','---a-']),activity(0,['--a-b','-----','---c-']),activity(15,[])];
  await page.route('**/api/auto/timeline',async route=>{
   if(route.request().method()!=='GET')return route.continue();
   const response=await route.fetch(),json=await response.json();
   json.evidence=evidence;
   json.unmatchedVision={deviceId:'one',days:{[day]:evidence.length>1?[656,660,662,667,682]:[656,660,667,682]}};
   await route.fulfill({response,json});
  });
  await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  page.setDefaultTimeout(5500);
  const panel=page.locator('.dt-match-panel'),ticks=page.locator('.dt-match-tick');
  const goto=async(index,m)=>{
   const tick=ticks.nth(index);
   await tick.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   await page.waitForTimeout(100);
   const box=await tick.boundingBox();
   await page.mouse.move(box.x+box.width-3,box.y+box.height*(m+.5)/15);
   await panel.waitFor();
   await page.waitForTimeout(230);
  };
  const shot=async name=>{
   if(process.env.JOURNAL_UI_SHOTS)await page.locator('.dt-workspace').screenshot({scale:'css',path:path.join(process.env.JOURNAL_UI_SHOTS,name+'.png')});
  };
  const heading=()=>page.locator('.dt-client-picker summary>span').first().innerText();
  const dot=minute=>panel.locator('.dt-unmatched[data-minute="'+minute+'"]');
  const checkDot=async()=>{
   const ring=dot(667);
   assert(await ring.isVisible());
   const solid=panel.locator('.dt-match-label').filter({hasText:'11:04'}).locator('i');
   const a=await ring.boundingBox(),b=await solid.boundingBox();
   assert(Math.abs(a.x+a.width/2-b.x-b.width/2)<1,'hollow and solid dots share the left axis');
   const twoMinutes=await dot(660).boundingBox();
   const earlier=await panel.locator('.dt-match-label').filter({hasText:'10:58'}).locator('i').boundingBox();
   assert(twoMinutes.y>earlier.y+earlier.height,'a wrapped label must not push its dot into the next minute');
   assert.equal(a.width,5);
   assert.equal(a.height,5);
   assert(await ring.evaluate(el=>{
    const s=getComputedStyle(el);
    return s.borderTopWidth==='1px'&&s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.boxShadow==='none'&&Number(s.opacity)>.2&&Number(s.opacity)<.5;
   }));
   assert.equal(await heading(),'识别时段');
  };
  for(const scheme of ['light','dark']){
   await page.emulateMedia({colorScheme:scheme,reducedMotion:'reduce'});
   await goto(1,7);
   await shot('unmatched-'+scheme);
   await checkDot();
   assert.equal(await panel.locator('.dt-match-row.is-current').count(),0);
   assert.equal(await dot(662).count(),0,'a simultaneous project takes priority');
   assert.equal(await dot(668).count(),0,'no sample leaves the minute empty');
   assert.equal(await ticks.nth(2).locator('i').count(),0);
   assert.equal(await panel.locator('.dt-match-row').count(),5);
   await goto(1,1);
   await shot('nearby-'+scheme);
   for(const time of ['11:02','11:04']){
    assert(await panel.locator('.dt-match-label').filter({hasText:time}).evaluate(el=>Number(getComputedStyle(el).opacity)>.15));
   }
   assert.equal(await heading(),'识别时段');
   await goto(1,4);
   assert.equal(await panel.locator('.is-current strong').innerText(),'项目 B');
   assert.equal(await heading(),'识别时段');
   await goto(2,7);
   assert(await dot(682).isVisible());
   assert.equal(await heading(),'识别时段');
   await page.mouse.move(0,0);
   await panel.waitFor({state:'hidden'});
  }
  await page.setViewportSize({width:940,height:710});
  await page.waitForTimeout(400);
  await goto(1,7);
  await shot('narrow');
  await checkDot();
  await page.addStyleTag({content:'.dt-match-panel{max-width:210px}'});
  await goto(1,7);
  await checkDot();
  await shot('compact');
  await page.mouse.move(0,0);
  evidence.splice(0,evidence.length,activity(0,[]));
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('#auto-entry').click();
  await ticks.nth(1).waitFor();
  await page.waitForFunction(()=>!document.querySelector('.dt-match-row')&&document.querySelectorAll('.dt-unmatched').length===4);
  await goto(1,7);
  assert.equal(await panel.locator('.dt-match-row').count(),0);
  assert(await dot(667).isVisible());
  assert.equal(await page.locator('.dt-suggestion').count(),0);
  await page.keyboard.press('Escape');
  await page.mouse.move(0,0);
  await panel.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
  console.log('PASS empty, matched, unmatched and unmatched-only quarters, nearby labels, dark/light and narrow');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
