const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-sync-review-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1120,height:720},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));

  await page.addInitScript(()=>{window.journalMacHost=true;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add('native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href='macos.css';document.head.append(css)})});
  await page.addInitScript(()=>{
   window.__nativeHeaderRegions=[];window.webkit={messageHandlers:{journalNative:{postMessage(message){if(message.action==='headerRegions')window.__nativeHeaderRegions=message.rects}}}};
   // Model the native hit-test layer, which is outside WebKit's DOM/top layer.
   document.addEventListener('click',e=>{if(e.detail===0||e.clientY>=58)return;const excluded=window.__nativeHeaderRegions.some(r=>e.clientX>=r.x&&e.clientX<=r.x+r.width&&e.clientY>=r.y&&e.clientY<=r.y+r.height);if(!excluded){e.preventDefault();e.stopImmediatePropagation()}},true);
  });
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.projects=Array.from({length:30},(_,i)=>({id:'p'+i,name:'Project '+i,group:i%2?'Research':'Teaching',completed:i>10,color:'#799b98',note:'',deadlines:[]}));e.state.entries=[];const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())});await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#year-calendar [data-date="2026-12-08"]').click();await page.locator('#inspector-picker>summary').click();const picker=page.locator('#inspector-picker'),menu=picker.locator('.project-picker-menu');
  // A tall upward menu can put its search actions in the middle of the titlebar.
  await page.addStyleTag({content:'#inspector-picker .project-picker-menu{left:300px!important;top:12px!important;bottom:auto!important;width:360px!important;max-height:400px!important}'});await page.waitForTimeout(100);
  const status=picker.locator('.project-list-status-toggle'),group=picker.locator('.project-list-group-toggle'),point=await status.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}});assert(point.y<58);assert(point.x>350&&point.x<850);
  await status.click();assert.equal(await status.getAttribute('aria-pressed'),'false','Native title drag region swallowed the completion switch');await group.click();assert.equal(await group.getAttribute('aria-pressed'),'false','Native title drag region swallowed the grouping switch');
  await menu.evaluate(el=>el.scrollTop=300);await status.click();assert.equal(await status.getAttribute('aria-pressed'),'true');await group.click();assert.equal(await group.getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Escape');await page.waitForTimeout(100);assert(!(await picker.evaluate(el=>el.open)));assert(!(await page.evaluate(point=>window.__nativeHeaderRegions.some(r=>point.x>=r.x&&point.x<=r.x+r.width&&point.y>=r.y&&point.y<=r.y+r.height),point)),'Closing a popup must restore blank titlebar dragging');assert.deepEqual(errors,[]);console.log('PASS native header exclusions keep upward project-menu controls clickable, refresh after scroll and restore dragging after close');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
