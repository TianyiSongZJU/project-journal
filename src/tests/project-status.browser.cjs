const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-sync-review-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));

  await page.addInitScript(()=>{window.journalMacHost=true;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add('native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href='macos.css';document.head.append(css)})});
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'a',name:'Active project',updatedAt:'2020-12-10T14:00:00Z',group:'Research',completed:false,color:'#799b98',note:'',deadlines:[]},{id:'b',name:'Completed project',updatedAt:'2020-12-11T12:00:00Z',group:'Research',completed:true,color:'#799b98',note:'',deadlines:[]}];e.state.entries=[];const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())});await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#project-filter>summary').click();const root=page.locator('#filter-project-list'),status=root.locator('.project-list-status-toggle'),group=root.locator('.project-list-group-toggle');
  assert.equal(await status.getAttribute('aria-pressed'),'true');assert.equal(await root.locator('.project-completed-toggle').count(),1);assert(!(await root.locator('input[value=b]').isVisible()));
  await status.click();assert.equal(await status.getAttribute('aria-pressed'),'false');assert.equal(await root.locator('.project-completed-toggle').count(),0);assert(await root.locator('input[value=b]').isVisible());assert.equal(await root.locator('.project-group-heading').count(),1);
  await root.locator('[data-select-project-group]').check();assert(await root.locator('input[value=a]').isChecked());assert(await root.locator('input[value=b]').isChecked());assert.equal(await status.getAttribute('aria-pressed'),'false');
  await group.click();assert.equal(await root.locator('.project-group-heading').count(),0);assert.equal(await root.locator('.project-filter-row:visible').count(),2);await group.click();
  await root.locator('.project-search').fill('Completed');assert.equal(await root.locator('.project-filter-row:visible').count(),1);await root.locator('.project-search').fill('');await status.click();assert.equal(await root.locator('.project-completed-toggle').count(),1);assert(!(await root.locator('input[value=b]').isVisible()));await status.click();
  await status.click();await page.mouse.move(0,0);
  for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});const metrics=await root.locator('.project-list-layout-toggles').evaluate(el=>{const [a,b]=el.children,ar=a.getBoundingClientRect(),br=b.getBoundingClientRect(),input=el.parentElement.querySelector('input'),ir=input.getBoundingClientRect();return {classes:[a.className,b.className],pressed:[a.getAttribute('aria-pressed'),b.getAttribute('aria-pressed')],gap:br.left-ar.right,height:ar.height-otherHeight(b),right:el.parentElement.getBoundingClientRect().right-br.right,fill:getComputedStyle(a).backgroundColor,otherFill:getComputedStyle(b).backgroundColor,overlap:ir.right-el.getBoundingClientRect().left};function otherHeight(e){return e.getBoundingClientRect().height}});assert(metrics.gap>=3&&metrics.gap<=5);assert.equal(metrics.height,0);assert(metrics.right>=4);assert(metrics.overlap<=0);assert.equal(metrics.fill,metrics.otherFill);if(scheme==='light'&&process.env.JOURNAL_STATUS_SCREENSHOT)await page.locator('#filter-options').screenshot({path:process.env.JOURNAL_STATUS_SCREENSHOT})}
  await status.click();assert(await page.evaluate(()=>window.journalFlush()));await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('#project-filter>summary').click();assert.equal(await page.locator('#filter-project-list .project-list-status-toggle').getAttribute('aria-pressed'),'false');assert.equal(await page.locator('#filter-project-list .project-completed-toggle').count(),0);
  await page.locator('#project-filter>summary').click();await page.locator('[data-page=projects]').click();assert.equal(await page.locator('#project-list .project-list-status-toggle').getAttribute('aria-pressed'),'true');await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.projects.push(...Array.from({length:25},(_,i)=>({id:'x'+i,name:'Project '+i,completed:i%2===0,color:'#799b98',note:'',deadlines:[]})));const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text())});await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('[data-page=review]').click();await page.locator('#year-calendar [data-date="2026-12-08"]').click();await page.locator('#inspector-picker>summary').click();const picker=page.locator('#inspector-picker'),pickerStatus=picker.locator('.project-list-status-toggle');assert.equal(await pickerStatus.getAttribute('aria-pressed'),'true');await pickerStatus.click();assert.equal(await pickerStatus.getAttribute('aria-pressed'),'false');assert(await picker.locator('[data-picker-id=b]').isVisible());await picker.locator('[data-picker-id=b]').click();await page.locator('#inspector-picker>summary').click();await picker.locator('.project-picker-menu').evaluate(el=>el.scrollTop=300);await pickerStatus.click();assert.equal(await pickerStatus.getAttribute('aria-pressed'),'true');await picker.locator('.project-completed-toggle').click();assert(await picker.locator('[data-picker-id=b]').isVisible());await page.keyboard.press('Escape');
  // Restore the picker with the completed section folded. A hidden first
  // match must never be accepted by Enter, even after a long keyboard scroll.
  await picker.locator('summary').click();
  const search=picker.locator('.project-search');
  const size=await picker.locator('.project-picker-menu').evaluate(el=>({width:el.offsetWidth,overflow:el.scrollWidth-el.clientWidth}));
  assert(size.width<=288&&size.overflow===0,JSON.stringify(size));
  if(await picker.locator('.project-completed-toggle').getAttribute('aria-expanded')==='true')await picker.locator('.project-completed-toggle').click();
  await search.fill('[');
  assert.equal(await picker.locator('[data-picker-id]').count(),0);
  await search.fill('research active');
  assert.equal(await picker.locator('[data-picker-id] mark').innerText(),'Active');
  assert.equal(await picker.locator('[data-picker-id]:visible').count(),1);
  await search.dispatchEvent('keydown',{key:'Enter',isComposing:true});
  assert(await search.isVisible());
  await search.fill('');
  await search.press('ArrowUp');
  const last=picker.locator('[data-picker-id]:visible').last();
  assert.equal(await picker.locator('.keyboard-target').getAttribute('data-picker-id'),await last.getAttribute('data-picker-id'));
  await search.press('ArrowUp');
  const chosen=await picker.locator('.keyboard-target').getAttribute('data-picker-id');
  await search.press('Enter');
  assert.equal(await page.locator('#inspector-project').inputValue(),chosen);
  await page.locator('[data-page=projects]').click();
  const sidebar=page.locator('#project-list'),recent=sidebar.locator('.project-list-recent-toggle');
  const pressed=()=>sidebar.locator('.project-list-layout-toggles button').evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-pressed')==='true'));
  const fold=sidebar.locator('[data-fold-group=Research]').first();
  await fold.click();
  assert.equal(await fold.getAttribute('aria-expanded'),'false');
  const results=sidebar.locator('.project-results');
  const top=await results.evaluate(el=>{el.style.maxHeight='160px';el.scrollTop=100;return el.scrollTop});
  assert(top>0);
  const normal=await sidebar.locator('[data-select-project]').evaluateAll(items=>items.map(b=>b.dataset.selectProject));
  await recent.click();
  assert.deepEqual(await pressed(),[false,false,true]);
  assert.equal(await sidebar.locator('.project-group-heading,.project-completed-toggle').count(),0);
  assert.equal(await sidebar.locator('[data-select-project]:visible').count(),27);
  assert.equal(await sidebar.locator('.recent-completed').count(),14);
  assert.notEqual(chosen,'b');
  assert.deepEqual(await sidebar.locator('[data-select-project]').evaluateAll(items=>items.slice(0,2).map(b=>b.dataset.selectProject)),['b','a']);
  await recent.click();
  assert.equal(await results.evaluate(el=>el.scrollTop),top);
  assert.deepEqual(await sidebar.locator('[data-select-project]').evaluateAll(items=>items.map(b=>b.dataset.selectProject)),normal);
  assert.deepEqual(await pressed(),[true,true,false]);
  assert.equal(await fold.getAttribute('aria-expanded'),'false');
  for(const key of ['group','status','group','status']){
   await sidebar.locator('.project-list-'+key+'-toggle').click();
   const saved=await pressed();
   await recent.click();
   assert.deepEqual(await pressed(),[false,false,true]);
   await recent.click();
   assert.deepEqual(await pressed(),saved);
  }
  await recent.click();
  await sidebar.locator('.project-list-group-toggle').click();
  assert.deepEqual(await pressed(),[false,true,false]);
  await recent.click();
  await sidebar.locator('[data-select-project="x1"]').click();
  const firstId=()=>sidebar.locator('[data-select-project]').first().getAttribute('data-select-project');
  assert.equal(await firstId(),'b');
  // Changing only project status must preserve recency in both directions.
  for(const done of [true,false]){
   await page.click('#complete-project');
   await page.click('[data-project-completed="'+done+'"]');
   await page.waitForFunction(done=>document.querySelector('#complete-project').dataset.completed===String(done),done);
   const saved=await page.evaluate(async()=>(await(await fetch('/api/state')).json()).state.projects.find(p=>p.id==='x1'));
   assert.equal(saved.completed,done);assert.ok(!saved.updatedAt);
   assert.equal(await firstId(),'b');
  }
  await page.locator('#project-detail .markdown-source-toggle').click();
  await page.locator('#project-note').fill('Edited project note');
  assert(await page.evaluate(()=>window.journalFlush()));
  assert.equal(await firstId(),'x1');
  assert.deepEqual(errors,[]);console.log('PASS independent completion/grouping switches, mixed group selection, search, persisted preferences and shared light/dark button style');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
