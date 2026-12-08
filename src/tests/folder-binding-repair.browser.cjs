const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'journal-sync-review-'))),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));


  let original=path.join(dir,'教学资料'),other=path.join(original,'人工智能安全课程PPT','History'),replacement=path.join(dir,'重新绑定'),moved=path.join(dir,'移动后的资料'),recovered=path.join(dir,'其他项目新资料'),invalid=path.join(dir,'不存在的新路径');
  for(const folder of [original,other,replacement,recovered])fs.mkdirSync(folder,{recursive:true});
  await page.addInitScript(platform=>{window[platform==='windows'?'journalWindowsHost':'journalMacHost']=true;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add(platform==='windows'?'native-windows':'native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href=platform==='windows'?'windows.css':'macos.css';document.head.append(css)})},process.env.JOURNAL_PLATFORM||'mac');
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  await page.evaluate(async roots=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'p1',name:'助教',color:'#799b98',note:'保留总体笔记',deadlines:[]},{id:'p2',name:'课程资料',color:'#977b98',note:'另一个项目的笔记',deadlines:[]}];e.state.entries=[{projectId:'p1',date:'2026-12-08',kind:'hours',hours:2,note:'原有记录'}];let r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});if(!r.ok)throw Error(await r.text());const c=await(await fetch('/api/auto/status')).json();c.config.enabled=false;c.config.activity=false;c.config.bindings=[{projectId:'p1',path:roots[0]},{projectId:'p2',path:roots[1]}];r=await fetch('/api/auto/config',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:c.configRevision,config:c.config})});if(!r.ok)throw Error(await r.text())},[original,other]);
  fs.rmSync(other,{recursive:true});
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  const cfg=()=>page.evaluate(async()=>await(await fetch('/api/auto/status')).json());
  const state=()=>page.evaluate(async()=>(await(await fetch('/api/state')).json()).state);
  const before=await state();
  await page.locator('[data-page="projects"]').click();await page.locator('[data-select-project="p1"]').click();await page.locator('#project-folders').click();
  const dialog=page.locator('#auto-settings-dialog'),save=page.locator('#auto-save-config');await dialog.waitFor();
  assert.equal(await dialog.locator('.auto-binding-row').count(),1);assert.equal(await dialog.locator('.auto-binding-path').inputValue(),original);
  assert.equal(await dialog.locator('.auto-binding-issue:visible').count(),0);
  // The hidden missing binding is a descendant: parent relocation must not be blocked either.
  const parentTarget=path.join(dir,'教学资料移位');fs.renameSync(original,parentTarget);await page.evaluate(folder=>window.journalChooseFolder=async()=>[folder],parentTarget);
  await dialog.locator('.auto-relocate-binding').click();assert.match(await page.locator('#auto-settings-status').innerText(),/子资料夹/);await save.click();await dialog.waitFor({state:'hidden'});
  original=parentTarget;other=path.join(parentTarget,'人工智能安全课程PPT','History');const nested=await cfg();assert.equal(nested.config.bindings.find(b=>b.projectId==='p2').path,other);
  await page.locator('#project-folders').click();await dialog.waitFor();
  await dialog.locator('.auto-remove-binding').click();assert.equal(await dialog.locator('.auto-binding-row').count(),0);await save.click();await dialog.waitFor({state:'hidden'});
  let c=await cfg();assert.deepEqual(c.config.bindings.map(b=>[b.projectId,b.path]),[['p2',other]]);assert.equal(c.bindingIssues[0].projectId,'p2');
  await page.locator('#project-folders').click();await dialog.waitFor();await dialog.locator('[data-add-path="p1"]').click();await dialog.locator('.auto-binding-path').fill(replacement);await save.click();await dialog.waitFor({state:'hidden'});
  c=await cfg();assert.equal(c.config.bindings.find(b=>b.projectId==='p1').path,replacement);const added=c.config.bindings.find(b=>b.projectId==='p1').addedAt;
  fs.renameSync(replacement,moved);await page.evaluate(folder=>window.journalChooseFolder=async()=>[folder],moved);
  await page.locator('#project-folders').click();await dialog.waitFor();await dialog.locator('.auto-relocate-binding').click();assert.equal(await dialog.locator('.auto-binding-path').inputValue(),moved);await save.click();await dialog.waitFor({state:'hidden'});
  c=await cfg();assert.equal(c.config.bindings.find(b=>b.projectId==='p1').path,moved);assert.equal(c.config.bindings.find(b=>b.projectId==='p1').addedAt,added);assert.equal(c.config.bindings.find(b=>b.projectId==='p2').path,other);
  await page.locator('[data-select-project="p2"]').click();await page.locator('#project-folders .folder-warning').waitFor();await page.locator('#project-folders').click();await dialog.waitFor();
  assert.match(await dialog.locator('.auto-binding-issue').innerText(),/资料夹不存在/);assert.match(await dialog.locator('.auto-folder-project>header').innerText(),/不可用/);
  for(const scheme of ['light','dark']){await page.evaluate(scheme=>JournalAppearance.apply({scheme,accent:'fern'}),scheme);if(process.env.JOURNAL_DATE_SCREENSHOTS){fs.mkdirSync(process.env.JOURNAL_DATE_SCREENSHOTS,{recursive:true});await dialog.screenshot({path:path.join(process.env.JOURNAL_DATE_SCREENSHOTS,'folder-issue-'+scheme+'.png')})}}
  const oldRevision=c.configRevision;await dialog.locator('.auto-binding-path').fill(invalid);assert.equal(await dialog.locator('.auto-binding-issue:visible').count(),0);assert.doesNotMatch(await dialog.locator('.auto-folder-project>header').innerText(),/不可用/);await save.click();await page.waitForFunction(p=>document.querySelector('#auto-settings-status').textContent.includes(p),invalid);assert(await dialog.isVisible());assert.equal((await cfg()).configRevision,oldRevision);
  await dialog.locator('.auto-binding-path').fill(recovered);await save.click();await dialog.waitFor({state:'hidden'});c=await cfg();assert.equal(c.config.bindings.find(b=>b.projectId==='p2').path,recovered);assert.equal(c.bindingIssues.length,0);
  await page.locator('#project-folders').click();await dialog.waitFor();await dialog.locator('.auto-remove-binding').click();await save.click();await dialog.waitFor({state:'hidden'});
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);c=await cfg();assert.deepEqual(c.config.bindings.map(b=>[b.projectId,b.path]),[['p1',moved]]);const after=await state();assert.deepEqual(after.projects,before.projects);assert.deepEqual(after.entries,before.entries);
  assert.deepEqual(errors,[]);console.log('PASS scoped unbind/rebind/relocate with another project missing, per-project warnings, clearing stale path warnings, strict new-path validation, persisted removal and untouched notes/records');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
