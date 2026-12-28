const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
async function checkLineSpacing(chip){
 const heights=await chip.evaluate(el=>{
  // Measure a copy outside the live ProseMirror document.
  const probe=el.closest('.ProseMirror').cloneNode(false);
  probe.style.cssText='position:fixed;visibility:hidden;width:480px;pointer-events:none';
  probe.innerHTML='<p>上一行<br>正文<span>引用</span><br>下一行</p>';
  el.closest('.ProseMirror').after(probe);
  try{
   const p=probe.firstChild,plain=p.getBoundingClientRect().height;
   p.querySelector('span').replaceWith(el.cloneNode(true));
   return [plain,p.getBoundingClientRect().height];
  }finally{probe.remove()}
 });
 assert(heights[0]>0&&Math.abs(heights[0]-heights[1])<0.1,'行高发生变化 '+heights);
}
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
   e.state.projects=[{id:'p',name:'科研进展',color:'#799b98',note:'',deadlines:[]},{id:'q',name:'另一个项目',color:'#799b98',note:'',deadlines:[],workLinks:[{id:'ref',kind:'web',name:'Other',address:'https://example.org/',added:1}]}];
   e.state.entries=Array.from({length:99},(_,i)=>({
    projectId:'p',date:new Date(Date.UTC(2026,11,8-i)).toISOString().slice(0,10),
    kind:'hours',hours:1,note:i%3===1?'仅正文':i%3===2?'# 实验设计\n## 整理数据\n### 对照组':'# 阶段汇报\n## 调整实验对比图\n# 下一步计划'
   }));
   const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)});
   if(!r.ok)throw Error(await r.text());
  });
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.click('#year-calendar [data-date="2026-12-08"]');
  const modal=page.locator('#work-links'),editor=page.locator('#work-editor'),click=action=>(['close','back','choose'].includes(action)?editor:modal).locator('[data-action="'+action+'"]').first().click();
  await page.click('[data-work=inspector]');
  assert.notEqual(await page.evaluate(()=>document.activeElement?.matches('#work-links .wl-open')),true);
  async function paste(text){
   await modal.evaluate((d,value)=>{const clipboardData=new DataTransfer();clipboardData.setData('text/plain',value);d.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true}))},text);
  }
  const title=editor.locator('[name=title]');
  await page.evaluate(()=>{
   window.browseCount=0;
   window.journalChooseFolder=async()=>{window.browseCount++;return []};
  });
  if(process.env.JOURNAL_PLATFORM!=='windows'){
   await page.evaluate(()=>{
    window.webkit={messageHandlers:{journalNative:{postMessage({id,action}){
     if(action==='workChoose'){window.browseCount++;setTimeout(()=>window.journalNativeReply(id,{}),0)}
     if(action==='workClipboard')setTimeout(()=>window.journalNativeReply(id,{value:window.mockWorkClipboard}),10);
    }}}};
   });
   await click('add');
   await page.waitForTimeout(80);
   assert.equal(await editor.locator('[name=address]').inputValue(),'');
   await click('back');
   await page.evaluate(()=>window.mockWorkClipboard='https://chatgpt.com/c/demo');
   await click('add');
   await page.waitForFunction(()=>document.querySelector('#wl-address')?.value==='https://chatgpt.com/c/demo');
   await click('back');
  }
  await page.evaluate(()=>window.mockWorkClipboard='');
  await click('add');
  await click('back');
  await click('add');
  await click('close');
  assert.equal(await page.evaluate(()=>window.browseCount),0);
  assert.equal(await modal.isVisible(),true);
  await click('add');
  await click('choose');
  assert.equal(await page.evaluate(()=>window.browseCount),1);
  await click('back');
  if(process.env.JOURNAL_PLATFORM!=='windows')await page.evaluate(()=>delete window.webkit);
  await paste('[研究笔记](https://chatgpt.com/c/demo)');
  assert.equal(await title.inputValue(),'研究笔记');
  const icon=editor.locator('.wl-icon-choice');
  assert.equal(await icon.getAttribute('data-icon'),'chat');
  await icon.click();
  await page.keyboard.press('Escape');
  assert.equal(await icon.getAttribute('aria-expanded'),'false');
  await icon.click();
  await editor.locator('#wl-icons [aria-label=Markdown]').click();
  assert.equal(await icon.getAttribute('data-icon'),'markdown');
  await editor.locator('[name=progress]').fill('完成数据整理，下一步核对图表');
  await editor.locator('[name=pin]').check();
  await editor.locator('[type=submit]').click();
  await modal.locator('.wl-row').waitFor();
  await paste('https://example.com/docs');await title.fill('第二项');await editor.locator('[type=submit]').click();
  await modal.locator('.wl-row').nth(1).waitFor();
  assert.equal(await modal.locator('.wl-name>span').first().textContent(),'研究笔记');
  await paste('https://example.com/third');await title.fill('第三项');await editor.locator('[type=submit]').click();
  const entries=modal.locator('.wl-row');
  await entries.nth(2).waitFor();
  await entries.nth(1).dragTo(entries.nth(2));
  await page.waitForFunction(()=>document.querySelectorAll('#work-links .wl-name')[1]?.textContent==='第二项');
  const recent=modal.getByRole('button',{name:'最近使用',exact:true});
  assert.equal(await recent.getAttribute('aria-pressed'),'false');
  await recent.click();
  assert.equal(await recent.getAttribute('aria-pressed'),'true');
  assert.equal(await modal.locator('header>div.sliding-choice').count(),0);
  await recent.click();
  assert.equal(await recent.getAttribute('aria-pressed'),'false');
  assert.equal(await modal.locator('.wl-name>span').nth(1).textContent(),'第二项');
  await recent.click();
  await click('menu');await click('edit');await title.fill('研究方向');await editor.locator('[type=submit]').click();
  await modal.getByText('研究方向',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.click('[data-page=projects]');await page.click('[data-select-project=p]');await page.click('[data-work=project]');
  await click('menu');await click('done');await modal.locator('.wl-fold').waitFor();
  assert.equal(await modal.locator('.wl-row').count(),2);
  await click('fold');await modal.locator('.wl-row').last().locator('[data-action=menu]').click();await click('done');
  await modal.locator('.wl-fold').waitFor({state:'hidden'});
  await modal.locator('.checklist-menu summary').click();
  const toggleNotes=modal.getByText('显示备注',{exact:true});
  await toggleNotes.waitFor();
  const heights=await modal.locator('.checklist-menu-popover button:visible').evaluateAll(buttons=>buttons.map(b=>b.offsetHeight));
  assert.equal(new Set(heights).size,1,heights.join(','));
  await toggleNotes.click();
  assert.equal(await modal.locator('.wl-name small').count(),0);
  await toggleNotes.click();
  assert.equal(await modal.locator('.wl-name small').count(),1);
  await modal.locator('[data-kind=chat]').click();
  await page.waitForFunction(()=>{
   const menu=document.querySelector('#work-links .checklist-menu'),button=menu.querySelector('summary').getBoundingClientRect(),panel=menu.querySelector('.checklist-menu-popover').getBoundingClientRect();
   return Math.abs(panel.top-button.bottom-7)<1;
  });
  assert.equal(await modal.locator('.wl-row').count(),1);
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.click('[data-page=projects]');await page.click('[data-select-project=p]');await page.click('[data-work=project]');
  assert.equal(await modal.locator('.wl-row').count(),3);
  assert.equal(await modal.locator('[type=search]').isVisible(),false);
  const menuBox=await modal.boundingBox();
  await click('add');
  assert.equal(await editor.isVisible(),true);
  assert.deepEqual(await modal.boundingBox(),menuBox);
  assert.equal(await modal.locator('.wl-heading strong').textContent(),'工作入口');
  assert.equal(await entries.count(),3);
  await click('back');
  await click('search');
  await modal.locator('[type=search]').fill('核对图表');
  assert.equal(await entries.count(),1);
  await modal.locator('[type=search]').fill('');
  await page.evaluate(()=>window.JournalAppearance.apply({scheme:'dark',accent:'iris'}));
  await page.setViewportSize({width:940,height:710});
  assert.equal(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth),true);
  await page.keyboard.press('Escape');
  const source=page.locator('#project-note'),rich=source.locator('..').locator('.markdown-live .milkdown>.ProseMirror');
  await rich.click();await page.keyboard.type('@');
  const suggest=page.locator('.work-suggest');
  await suggest.waitFor();
  await page.keyboard.press('Escape');
  await suggest.waitFor({state:'hidden'});
  await page.keyboard.press('Backspace');
  await page.keyboard.type('@');
  assert.equal(await suggest.getByText('Other').count(),0);
  await suggest.getByText('全部项目').click();
  await page.keyboard.type('oth');
  await suggest.getByText('Other').click();
  const chip=rich.locator('.work-mention');
  await chip.waitFor();
  assert.equal(await chip.getAttribute('contenteditable'),'false');
  await page.keyboard.type(' @');
  await page.keyboard.insertText('研究');
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.querySelector('#project-note').value.includes('#journal-work/p/'));
  const raw=await source.inputValue();
  assert(raw.includes('[@](#journal-work/q/ref)')&&!raw.includes('Other'),raw);
  const code=page.locator('#project-detail .markdown-source-toggle');
  await code.click();await code.click();
  await chip.first().waitFor();
  assert.equal(await chip.count(),2);
  assert.equal(await chip.first().getAttribute('title'),'另一个项目 · Other');
  assert.equal(await chip.last().getAttribute('data-kind'),'markdown');
  await chip.last().hover();
  await checkLineSpacing(chip.last());
  assert.equal(await chip.last().getAttribute('title'),'科研进展 · 研究方向\n完成数据整理，下一步核对图表');
  await page.evaluate(()=>{window.journalWorkOpen=async url=>{window.openedWorkURL=url;return true}});
  await chip.first().click();
  assert.equal(await page.evaluate(()=>window.openedWorkURL),'https://example.org/');
  await page.click('[data-work=project]');await click('menu');await click('edit');
  assert.equal(await icon.getAttribute('data-icon'),'markdown');
  await icon.click();
  await editor.locator('#wl-icons [aria-label=自动识别]').click();
  assert.equal(await icon.getAttribute('data-icon'),'chat');
  await title.fill('改名后');await editor.locator('[type=submit]').click();
  await modal.getByText('改名后',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await rich.locator('.work-mention').getByText('改名后').waitFor();
  await page.click('[data-work=project]');await click('menu');await click('edit');
  await editor.locator('[name=progress]').fill('图表已核对\n下一步补实验');
  await editor.locator('[type=submit]').click();
  await editor.waitFor({state:'hidden'});
  await page.keyboard.press('Escape');
  await chip.last().hover();
  assert.equal(await chip.last().getAttribute('title'),'科研进展 · 改名后\n图表已核对\n下一步补实验');
  assert.equal(await source.inputValue(),raw);
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.click('[data-page=projects]');await page.click('[data-select-project=p]');
  await chip.getByText('改名后').waitFor();
  assert.equal(await chip.count(),2);
  await page.click('#project-add-record');
  const daily=page.locator('#record-note').locator('..').locator('.markdown-live .milkdown>.ProseMirror');
  await daily.click();await page.keyboard.type('@');
  await suggest.getByText('改名后').click();
  await daily.locator('.work-mention').getByText('改名后').waitFor();
  await checkLineSpacing(daily.locator('.work-mention'));
  assert.equal(await daily.locator('.work-mention').getAttribute('title'),'科研进展 · 改名后\n图表已核对\n下一步补实验');
  await page.click('[data-work=record]');
  assert.equal(await entries.count(),3);
  await page.evaluate(()=>{window.journalWorkOpen=async url=>{window.openedWorkURL=url;return true}});
  await click('open');
  assert.equal(await page.evaluate(()=>window.openedWorkURL),'https://chatgpt.com/c/demo');
  assert.deepEqual(errors,[]);
  console.log('PASS work links');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
