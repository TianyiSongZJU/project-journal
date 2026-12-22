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
  await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'p',name:'Scrollbar fixture',color:'#799b98',note:'Long note\n\n'.repeat(100),deadlines:Array.from({length:30},(_,i)=>({id:'d'+i,name:'Deadline '+(i+1),date:'2026-12-09',priority:'中',done:false}))}];e.state.entries=[{projectId:'p',date:'2026-12-08',kind:'hours',hours:1,note:''}];const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())});await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#deadline-panel').evaluate(el=>el.open=true);const list=page.locator('#upcoming');await list.waitFor();
  const style=await page.evaluate(()=>{const thumb=selector=>getComputedStyle(document.querySelector(selector),'::-webkit-scrollbar-thumb'),bar=selector=>getComputedStyle(document.querySelector(selector),'::-webkit-scrollbar'),track=getComputedStyle(document.querySelector('#upcoming'),'::-webkit-scrollbar-track');return {width:bar('#upcoming').width,thumb:thumb('#upcoming').backgroundColor,radius:thumb('#upcoming').borderRadius,track:track.backgroundColor,main:bar('main').display}});assert.equal(style.width,'6px');assert.equal(style.radius,'8px');assert.equal(style.track,'rgba(0, 0, 0, 0)');assert.equal(style.main,'none');
  await page.locator('[data-page=projects]').click();await page.locator('[data-select-project=p]').click();const note=page.locator('#project-detail .markdown-live');await note.waitFor();const same=await note.evaluate(el=>({thumb:getComputedStyle(el,'::-webkit-scrollbar-thumb').backgroundColor,width:getComputedStyle(el,'::-webkit-scrollbar').width}));assert.equal(same.thumb,style.thumb);assert.equal(same.width,'6px');
  await page.locator('[data-page=review]').click();await page.locator('#deadline-panel').evaluate(el=>el.open=true);await list.evaluate(el=>el.scrollTop=120);assert((await list.evaluate(el=>el.scrollTop))>0);
  await page.locator('#year-calendar [data-date="2026-12-08"]').click();
  const nodes=page.locator('#inspector-project-deadlines');await nodes.waitFor();
  assert(await nodes.evaluate(el=>el.scrollHeight>el.clientHeight));
  await page.waitForFunction(()=>document.querySelector('#inspector-project-deadlines').classList.contains('is-overflowing'));
  assert(await nodes.evaluate(el=>{const card=el.closest('.inspector-card').getBoundingClientRect(),list=el.getBoundingClientRect();return card.right-list.right>=4}),'the complete track stays inside the card, clear of its edge');
  for(const width of [1240,980]){
   await page.setViewportSize({width,height:850});
   for(const offset of [0,180]){
    await nodes.evaluate((el,offset)=>el.scrollTop=offset,offset);
    await page.waitForFunction(()=>document.querySelector('#inspector-project-deadlines').classList.contains('is-overflowing'));
    const clear=await nodes.evaluate(el=>{
     const bounds=el.getBoundingClientRect(),bar=parseFloat(getComputedStyle(el,'::-webkit-scrollbar').width)||6;
     return [...el.querySelectorAll('input[type=checkbox]')].every(input=>{
      const r=input.getBoundingClientRect();if(r.bottom<=bounds.top||r.top>=bounds.bottom)return true;
      // The enlarged checkbox hit target must also stay clear of overlay scrollbars.
      return r.right+4<=bounds.right-bar-.25;
     });
    });assert(clear,'right-side checkbox and expanded hit target must clear the track at '+width);
   }
  }
  const alignment=await nodes.evaluate(el=>{
   const control=document.querySelector('#inspector-add-deadline').getBoundingClientRect();
   const input=el.querySelector('input[type=checkbox]').getBoundingClientRect();
   return Math.abs((control.left+control.width/2)-(input.left+input.width/2));
  });assert(alignment<=1,'checkbox and header plus share a centerline: '+alignment);
  await nodes.evaluate(el=>[...el.children].slice(2).forEach(row=>row.hidden=true));
  await page.waitForFunction(()=>!document.querySelector('#inspector-project-deadlines').classList.contains('is-overflowing'));
  const compact=await nodes.evaluate(el=>{
   const style=getComputedStyle(el),row=el.children[1],input=row.querySelector('input').getBoundingClientRect(),card=el.closest('.inspector-card').getBoundingClientRect(),plus=document.querySelector('#inspector-add-deadline').getBoundingClientRect();
   return {padding:style.paddingInlineEnd,gutter:style.scrollbarGutter,margin:style.marginInlineEnd,axis:Math.abs(input.x+input.width/2-plus.x-plus.width/2),corner:Math.abs((card.right-input.x-input.width/2)-(card.bottom-input.y-input.height/2))};
  });assert.equal(compact.padding,'0px');assert.equal(compact.margin,'0px');assert.equal(compact.gutter,'auto');assert(compact.axis<=1&&compact.corner<=1.5,JSON.stringify(compact));
  await nodes.evaluate(el=>[...el.children].forEach(row=>row.hidden=false));
  await page.waitForFunction(()=>document.querySelector('#inspector-project-deadlines').classList.contains('is-overflowing'));
  await page.setViewportSize({width:1240,height:850});
  const nodeMenu=page.locator('#windows-project-nodes .checklist-menu');await nodeMenu.locator('summary').click();
  await nodeMenu.locator('.checklist-menu-popover').waitFor({state:'visible'});
  if(process.env.JOURNAL_UI_SHOTS){fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});await page.locator('#windows-project-nodes').screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'node-scrollbar-clearance.png')})}
  await page.keyboard.press('Escape');
  if(process.env.JOURNAL_UI_SHOTS){fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});await page.locator('#deadline-panel').screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'shared-scrollbar.png')});await page.emulateMedia({colorScheme:'dark'});await page.locator('#deadline-panel').screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'shared-scrollbar-dark.png')})}
  assert.deepEqual(errors,[]);console.log('PASS shared thumb and transparent track across lists and editors, scrolling, hidden main bar and light/dark views');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
