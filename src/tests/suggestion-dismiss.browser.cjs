process.env.TZ='Asia/Shanghai';
const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-sync-review-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2,timezoneId:'Asia/Shanghai'}),errors=[];page.on('pageerror',e=>errors.push(e.message));

  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+08:00'));
  await page.addInitScript(()=>{window.journalMacHost=true;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add('native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href='macos.css';document.head.append(css)})});
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);

  const day='2026-12-10';
  await page.evaluate(async day=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'p',name:'Project',color:'#799b98',note:'',deadlines:[]}];e.state.entries=[{projectId:'p',date:day,kind:'hours',hours:2,note:'Keep note'}];e.state.timelineDays={};const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())},day);
  const evidence={};for(const hour of [9,10]){const id='fixture/'+hour,at=Date.parse(day+'T'+hour.toString().padStart(2,'0')+':00:00+08:00')/1000;evidence[id]={id,date:day,projectId:'p',kind:'activity',name:'Editor',app:'Editor',bucketStart:at,seconds:900,attribution:{document:900},at:day+'T02:00:00Z'}}
  fs.mkdirSync(path.join(data,'activity'),{recursive:true});const fixture=path.join(data,'activity','fixture.json');fs.writeFileSync(fixture,JSON.stringify({version:1,deviceId:'fixture',deviceName:'Fixture',evidence}));
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('#auto-entry').click();await page.locator('#dt-date').evaluate((el,day)=>{el.value=day;el.dispatchEvent(new Event('change',{bubbles:true}))},day);
  await page.waitForFunction(()=>document.querySelectorAll('.dt-suggestion').length===2);
  const pending=async()=>{const payload=await page.evaluate(async()=>await(await fetch('/api/auto/timeline?reminders=2026-12-11')).json());return JSON.parse(JSON.stringify(require('node:vm').runInNewContext(payload.engine+';pendingSuggestionDays(payload)',{payload})))};
  assert.equal((await pending())[0].count,2);
  const first=page.locator('.dt-suggestion:not(.is-dismissed)').first();await page.mouse.move(0,0);assert.equal(await first.locator('[data-dismiss-suggestion]').evaluate(el=>getComputedStyle(el).opacity),'0');await first.hover();await page.waitForFunction(()=>getComputedStyle(document.querySelector('.dt-suggestion [data-dismiss-suggestion]')).opacity==='1');assert.equal(await first.locator('[data-dismiss-suggestion]').evaluate(el=>getComputedStyle(el).position),'absolute');assert(await first.evaluate(el=>{const frame=el.getBoundingClientRect(),close=el.querySelector('[data-dismiss-suggestion]'),r=close.getBoundingClientRect(),adopt=el.querySelector('[data-adopt-suggestion]'),plus=adopt.getBoundingClientRect(),radius=parseFloat(getComputedStyle(el).borderTopRightRadius),dx=r.x+r.width/2-(frame.right-radius),dy=frame.top+radius-(r.y+r.height/2);return dx>0&&dy>0&&Math.abs(dx-dy)<.5&&r.width<=plus.width&&r.height<=plus.height&&r.top<frame.top&&r.bottom>frame.top&&r.right<=el.closest('.dt-scroll').getBoundingClientRect().right&&getComputedStyle(adopt).marginRight==='0px'}));if(process.env.JOURNAL_UI_SHOTS){fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'close-hover.png')})}const id=await first.getAttribute('data-suggestion');await first.locator('[data-dismiss-suggestion]').click();await page.waitForFunction(()=>document.querySelectorAll('.dt-suggestion:not(.is-dismissed)').length===1);
  await page.mouse.move(0,0);const ghost=page.locator('.dt-suggestion.is-dismissed');assert.equal(await ghost.count(),1);await page.waitForFunction(()=>getComputedStyle(document.querySelector('.dt-suggestion.is-dismissed>span')).opacity==='0');assert.equal(await ghost.locator('[data-dismiss-suggestion]').count(),0);await ghost.hover();await page.waitForFunction(()=>getComputedStyle(document.querySelector('.dt-suggestion.is-dismissed>span')).opacity==='1');await page.locator('.dt-evidence-tip:not([hidden])').waitFor();
  for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.mouse.move(0,0);await page.waitForFunction(()=>getComputedStyle(document.querySelector('.dt-suggestion.is-dismissed>span')).opacity==='0');if(process.env.JOURNAL_UI_SHOTS){fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});await page.locator('.dt-select-lane').screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'ignored-'+scheme+'.png')})}}await page.emulateMedia({colorScheme:'light'});
  let st=await page.evaluate(async()=>(await(await fetch('/api/state')).json()).state);assert.equal(st.timelineDays[day].dismissed.length,1);assert.equal((st.timelineDays[day].blocks||[]).length,0);assert.equal(st.entries[0].hours,2);assert.equal(st.entries[0].note,'Keep note');assert.equal((await pending())[0].count,1);
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('#auto-entry').click();await page.locator('#dt-date').evaluate((el,day)=>{el.value=day;el.dispatchEvent(new Event('change',{bubbles:true}))},day);await page.waitForFunction(()=>document.querySelectorAll('.dt-suggestion:not(.is-dismissed)').length===1);assert.notEqual(await page.locator('.dt-suggestion:not(.is-dismissed)').getAttribute('data-suggestion'),id);
  // The same endpoint used by the menu updates the live page and reminder engine.
  await page.evaluate(async day=>{const e=await(await fetch('/api/state')).json(),r=await fetch('/api/auto/timeline/dismiss',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:e.revision,date:day,start:600,end:615,projectId:'p'})});if(!r.ok)throw Error(await r.text());window.dispatchEvent(new Event('journal-suggestions-changed'))},day);
  await page.waitForFunction(()=>document.querySelectorAll('.dt-suggestion:not(.is-dismissed)').length===0);assert.deepEqual(await pending(),[]);
  await page.locator('#undo-action').click();await page.waitForFunction(()=>document.querySelectorAll('.dt-suggestion:not(.is-dismissed)').length===1);assert.equal((await pending())[0].count,1);
  st=await page.evaluate(async()=>(await(await fetch('/api/state')).json()).state);assert.equal(st.entries[0].hours,2);assert.equal(st.entries[0].note,'Keep note');assert.equal(Object.keys(JSON.parse(fs.readFileSync(fixture)).evidence).length,2);assert.deepEqual(errors,[]);console.log('PASS dismiss individual suggestion, persistence, menu engine parity, live refresh, undo and unchanged evidence/hours/notes');
  await page.locator('.dt-suggestion:not(.is-dismissed) [data-adopt-suggestion]').first().click();
  const adopted=page.locator('.dt-allocation[data-sweep=adopt]');
  const sweep=await adopted.evaluate(el=>({name:getComputedStyle(el,'::before').animationName,
   x:parseFloat(el.style.getPropertyValue('--sweep-x')),image:getComputedStyle(el,'::before').backgroundImage}));
  assert.equal(sweep.name,'dt-sweep');assert.match(sweep.image,/radial-gradient/);
  assert.ok(sweep.x>50,'glow starts at the suggestion button');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await adopted.evaluate(el=>getComputedStyle(el,'::before').animationName),'none');
  // Supply only the device-local part of the response. All saves and reminders use the real demo server.
  await page.waitForFunction(()=>document.querySelector('#dt-inline-save').textContent.includes('已保存'));
  await page.route('**/api/auto/timeline*',async route=>{
   if(route.request().method()!=='GET')return route.continue();
   const response=await route.fetch(),json=await response.json();
   const item=json.evidence.find(x=>x.id==='fixture/9');
   if(item)Object.assign(item,{projectId:'',attribution:{},visionClues:[{},{project:'p',count:2,first:60,last:240},{}]});
   await route.fulfill({response,json});
  });
  await page.evaluate(()=>window.dispatchEvent(new Event('journal-suggestions-changed')));
  const thin=page.locator('.dt-suggestion.is-dismissed[data-start="540"]:has([data-part-start="545"])');
  await thin.waitFor({timeout:5000});
  assert.match(await thin.getAttribute('aria-label'),/09:00至09:15/);
  assert.match(await thin.locator('[data-adopt-suggestion]').getAttribute('aria-label'),/恢复并计入/);
  // A refresh can detach the old grid after locator resolution. Read the
  // live grid and its suggestion together, then check the full quarter height.
  const dimensions=await page.waitForFunction(()=>{
   const el=document.querySelector('.dt-suggestion.is-dismissed[data-start="540"]:has([data-part-start="545"])');
   const grid=el?.closest('.dt-grid');
   if(!grid?.getBoundingClientRect().height)return false;
   return [el.getBoundingClientRect().height,15*Number(grid.dataset.scale)];
  },null,{timeout:5000});
  const [actual,expected]=await dimensions.jsonValue();
  assert(Math.abs(actual-expected)<1);
  await thin.hover();
  if(process.env.JOURNAL_UI_SHOTS)await page.locator('.dt-workspace').screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'five.png')});
  await thin.locator('[data-adopt-suggestion]').click();
  const row=page.locator('.dt-block-row.focused');
  await page.waitForFunction(()=>document.querySelector('.dt-block-row.focused [data-field=start]')?.value==='545'&&document.querySelector('#dt-inline-save').textContent.includes('已保存'));
  assert.equal(await row.locator('[data-field=end]').inputValue(),'550');
  const readState=()=>page.evaluate(async()=>(await(await fetch('/api/state')).json()).state);
  st=await readState();
  assert(Math.abs(st.entries[0].hours-(2+20/60))<1e-8);
  assert.equal(st.entries[0].note,'Keep note');
  assert.deepEqual(await pending(),[]);
  await row.locator('[data-delete]').click();
  await thin.waitFor();
  await page.waitForFunction(()=>document.querySelector('#dt-inline-save').textContent.includes('已保存'));
  assert.equal((await readState()).entries[0].hours,2.25);
  const pt=await page.locator('.dt-grid').evaluate(grid=>{
   const lane=grid.querySelector('.dt-select-lane').getBoundingClientRect();
   return {x:lane.left+lane.width/2,y:lane.top+(575-Number(grid.dataset.start))*Number(grid.dataset.scale)};
  });
  await page.mouse.click(pt.x,pt.y);
  await page.waitForFunction(()=>document.querySelector('.dt-block-row.focused [data-field=start]')?.value==='570');
  assert.equal(await row.locator('[data-field=end]').inputValue(),'585');
  assert.deepEqual(errors,[]);
  console.log('PASS five-minute suggestion, precise start/end and accounting, removal, manual 15-minute selection');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
