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
  page.setDefaultTimeout(4000);
  page.on('pageerror',e=>console.error(e.message));
  await page.evaluate(async()=>{
   const e=await(await fetch('/api/state')).json();
   e.state.projects=[{id:'p',name:'科研进展',color:'#799b98',note:'',deadlines:[]}];
   e.state.entries=Array.from({length:99},(_,i)=>({
    projectId:'p',date:new Date(Date.UTC(2026,11,8-i)).toISOString().slice(0,10),
    kind:'hours',hours:1,note:i%3===1?'仅正文':i%3===2?'# 实验设计\n## 整理数据\n### 对照组':'# 阶段汇报\n## 调整实验对比图\n# 下一步计划'
   }));
   const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});
   if(!r.ok)throw Error(await r.text());
  });
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.click('#year-calendar [data-date="2026-12-08"]');
  const editor=page.locator('#inspector-daily-fields .markdown-editor').first();
  await editor.scrollIntoViewIfNeeded();await page.waitForTimeout(300);
  const box=await editor.boundingBox(),rail=page.locator('.index-rail'),selected=page.locator('.index-pages [aria-current=date] time');
  const x=box.x-9,y=box.y+box.height/2;
  const header=page.locator('#inspector-daily-fields .note-header');
  const label=header.locator('.note-header-label');
  await page.mouse.move(x+24,y);
  await page.waitForTimeout(200);
  assert(await rail.isVisible());
  assert.equal(await label.textContent(),'当日备注');
  const widths=()=>rail.locator('i').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().width));
  assert.equal(new Set(await widths()).size,1);
  const short=await rail.locator('i').first().boundingBox();
  const panel=await page.locator('#month-inspector').boundingBox();
  assert(Math.abs(short.x+short.width/2-(panel.x+box.x)/2)<1);
  const originalLabel=await label.boundingBox();
  await page.mouse.move(box.x+3,y);
  await page.locator('.note-index.previewing').waitFor();
  await page.mouse.move(box.x+6,y);
  assert.equal(await label.textContent(),'记录大纲');
  await page.mouse.move(box.x+9,y);
  assert.equal(await label.textContent(),'当日备注');
  const left=(await rail.boundingBox()).x;
  await page.mouse.move(left-3,y);
  await page.locator('.note-index.previewing').waitFor();
  await page.mouse.move(left-6,y);
  assert.equal(await label.textContent(),'记录大纲');
  await page.mouse.move(x,y);
  const first=await selected.getAttribute('datetime'),pos=await rail.boundingBox();
  assert(pos.x+pos.width<=box.x+1);
  assert.equal(await label.textContent(),'记录大纲');
  assert(!(await header.locator('.markdown-mode').isVisible()));
  const w=await widths(),mid=w.indexOf(Math.max(...w));
  assert(w[mid]>w[mid+1]&&w[mid+1]>w[mid+2]&&w[mid+2]>w[mid+3]);
  const tick=await rail.locator('i').nth(mid).boundingBox();
  assert(tick.width>pos.width&&tick.x+tick.width<(await selected.boundingBox()).x);
  assert(await header.locator('.note-preview-icon svg').isVisible());
  assert.equal((await label.boundingBox()).x,originalLabel.x);
  const center=tick.y+tick.height/2;
  for(const dy of [-3,3]){
   await page.mouse.move(x,center+dy);
   assert.deepEqual(await widths(),w);
   assert.equal(await selected.getAttribute('datetime'),first);
  }
  await page.mouse.move(x,center+5);
  assert.equal((await widths())[mid+1],w[mid]);
  assert.notEqual(await selected.getAttribute('datetime'),first);
  await page.mouse.move(x,y);
  const baseline=(await selected.boundingBox()).y;
  const scroll=()=>page.evaluate(()=>[document.querySelector('main').scrollTop,document.querySelector('#month-inspector').scrollTop]);
  const before=await scroll();
  await page.mouse.wheel(0,-96);await page.waitForTimeout(300);
  const date=await selected.getAttribute('datetime');
  assert(date<first);assert.deepEqual(await scroll(),before);
  const days=await page.locator('.index-pages time').evaluateAll(els=>els.map(e=>e.dateTime));
  assert.equal(days.length,7);
  if(process.env.JOURNAL_UI_SHOTS)await page.locator('#month-inspector').screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'index.png')});
  if(process.env.JOURNAL_UI_SHOTS){
   await page.evaluate(()=>JournalAppearance.apply({scheme:'dark',accent:'fern'},{cache:false}));
   await page.waitForTimeout(250);
   await page.locator('#month-inspector').screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'index-dark.png')});
  }
  assert.equal((await selected.boundingBox()).y,baseline);
  assert.equal(await page.locator('.index-pages button').count(),0);
  await page.mouse.move(x+90,y);
  assert(!(await rail.isVisible()));
  assert.equal(await label.textContent(),'当日备注');
  assert(await header.locator('.markdown-mode').isVisible());
  await page.mouse.move(x,y);
  await page.locator('.note-index.previewing').waitFor();
  await page.mouse.wheel(0,-96);await page.waitForTimeout(200);
  await page.mouse.click(box.x+3,y);
  const wait=d=>page.locator('#inspector-day-total[data-day-total="'+d+'"]').waitFor();
  await wait(date);await page.waitForTimeout(220);
  await editor.locator('.ProseMirror').focus();
  await page.keyboard.press('Meta+ArrowLeft');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('#inspector-day-total').getAttribute('data-day-total'),date);
  await page.evaluate(()=>document.activeElement.blur());
  await page.keyboard.press('Meta+ArrowLeft');
  await wait('2026-12-08');await page.waitForTimeout(220);
  assert.deepEqual(await scroll(),before);
  const side=button=>page.evaluate(button=>document.body.dispatchEvent(new MouseEvent('mousedown',{button,bubbles:true})),button);
  await side(4);await wait(date);await page.waitForTimeout(200);
  await page.click('[data-page=projects]');await page.waitForTimeout(200);
  await side(3);await wait(date);await page.waitForTimeout(200);
  await side(4);await page.locator('#page-projects').waitFor();
  await page.waitForTimeout(200);
  await page.click('[data-select-project="p"]');await page.waitForTimeout(200);
  await page.click('[data-page=auto]');await page.locator('#page-auto').waitFor();await page.waitForTimeout(400);
  await side(3);await page.locator('#project-record-panel').waitFor();await page.waitForTimeout(200);
  await side(4);await page.locator('#page-auto').waitFor();await page.waitForTimeout(250);
  await page.locator('[data-page=settings]').evaluate(b=>b.click());
  await page.locator('#page-settings').waitFor();await page.waitForTimeout(250);
  await side(3);await page.locator('#page-auto').waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS outline, wheel, jumps, navigation');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
