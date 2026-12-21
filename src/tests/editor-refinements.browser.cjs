const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict'),{spawn}=require('child_process');
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'journal-rich-md-')),data=path.join(temp,'data'),local=path.join(temp,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sf=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;!fs.existsSync(sf)&&i<100;i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sf));
  browser=await (process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));const page=await browser.newPage({viewport:{width:1320,height:960}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='warning')console.log('BROWSER',m.text())});
  await page.addInitScript(platform=>{window.journalMacHost=platform==='mac';window.journalWindowsHost=platform!=='mac';addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add(platform==='mac'?'native-mac':'native-windows');const link=document.createElement('link');link.rel='stylesheet';link.href=platform==='mac'?'macos.css':'windows.css';document.head.append(link)})},process.env.JOURNAL_PLATFORM||'mac');
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  const original='# 研究手记\n\n第一段 **重点**。\n\n第二段 $E=mc^2$。\n\n$$\n\\sum_{i=1}^n i=\\frac{n(n+1)}2\n$$\n\n- [ ] 整理实验\n- [x] 阅读论文';
  await page.evaluate(async original=>{const d=await(await fetch('/api/state')).json();d.state.projects=[{id:'a',name:'实时手记',color:'#7b9f9b',note:original,deadlines:[]},{id:'b',name:'另一个项目',color:'#a47f85',note:'另一个项目的笔记',deadlines:[]}];d.state.entries=[];await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:d.revision,state:d.state})})},original);
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('[data-page="projects"]').click();await page.locator('[data-select-project="a"]').click();
  const source=page.locator('#project-note'),wrap=source.locator('..'),live=wrap.locator('.markdown-live'),editor=live.locator('.milkdown>.ProseMirror'),code=page.locator('#project-detail .markdown-source-toggle');
  async function readSource(){await page.waitForTimeout(340);return source.inputValue()}
  async function waitReady(id){await page.waitForFunction(id=>document.querySelector(id).parentElement.querySelector('.markdown-live')?.dataset.ready==='true',id)}
  await waitReady('#project-note');assert.equal(await readSource(),original,'opening must not rewrite existing Markdown');await editor.locator('.journal-task-box').first().check();assert((await readSource()).includes('[x] 整理实验'));await editor.locator('.journal-task-box').first().uncheck();await page.waitForFunction(()=>document.querySelector('#project-note').parentElement.querySelectorAll('.katex').length===2);
  async function setDoc(value){await code.click();await source.fill(value);await code.click();await editor.focus();await editor.press('ControlOrMeta+End')}
  async function selectAll(){await editor.press('ControlOrMeta+a')}

  for(const [typed,result] of [['->','→'],['<-','←'],['<->','↔']]){
   await setDoc('');await editor.pressSequentially(typed);assert.equal((await editor.textContent()).trim(),result);
   await editor.press('Backspace');assert.equal((await editor.textContent()).trim(),typed==='<->'?'←>':typed,'input rule undo restores preceding typed form');
  }
  await setDoc('`abcdef`');await editor.locator('code').click();await editor.pressSequentially('->');assert((await editor.locator('code').textContent()).includes('->'));
  await setDoc('');await editor.pressSequentially('" 引文 **重点**');
  assert.equal(await editor.locator('blockquote[data-journal-quotation=true]').count(),1);
  const quoted=await readSource();assert(quoted.startsWith('" '),quoted);assert(quoted.includes('**重点**'));
  await code.click();assert((await source.inputValue()).startsWith('" '));await code.click();
  assert.equal(await editor.locator('blockquote[data-journal-quotation=true]').count(),1);
  const quoteCSS=await editor.locator('blockquote').evaluate(el=>({border:getComputedStyle(el).borderLeftWidth,mark:getComputedStyle(el,'::before').content,font:getComputedStyle(el.querySelector('p')).fontFamily}));
  assert.equal(quoteCSS.border,'0px');assert(quoteCSS.mark.includes('“'));assert(quoteCSS.font.includes('Georgia'));
  await setDoc('> 原引用');assert.equal(await editor.locator('blockquote:not([data-journal-quotation])').count(),1);
  assert.equal(await editor.locator('blockquote').evaluate(el=>getComputedStyle(el).borderLeftWidth),'2px');
  await setDoc('```text\n" 代码\n```');assert.equal(await editor.locator('blockquote').count(),0);
  await setDoc('# AI 之下，行业如何发展？\n\n## GPU 与人\n\n### Test 标题');
  assert(await editor.locator('h1').evaluate(el=>getComputedStyle(el).fontFamily.startsWith('Georgia')));
  for(const el of [editor,editor.locator('h1'),editor.locator('h2')]){assert.equal(await el.evaluate(el=>getComputedStyle(el).cursor),'text')}
  await setDoc(Array.from({length:12},(_,i)=>'段落'+i).join('\n\n'));await editor.locator('p').nth(8).click();await editor.press('End');
  const caret=await editor.evaluate(el=>{const range=document.getSelection().getRangeAt(0);const r=range.getClientRects()[0];return {left:r.left,top:r.top,bottom:r.bottom}});
  await editor.evaluate(el=>{const transfer=new DataTransfer();transfer.setData('text/plain','粘贴');transfer.setData('text/html','<b>粘贴</b>');el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}))});
  const menu=wrap.locator('.note-paste-menu');await menu.waitFor({state:'visible'});const menuBox=await menu.boundingBox();assert(Math.abs(menuBox.x-caret.left)<20,JSON.stringify({menuBox,caret}));assert(Math.abs(menuBox.y-caret.bottom)<50,JSON.stringify({menuBox,caret}));await menu.getByRole('button',{name:'纯文本'}).click();
  console.log('CHECK Image upload');
  // Image upload, drag-resize, persistence, captions and alt-text retention.
  await setDoc('图片');const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=320;c.height=180;const g=c.getContext('2d');g.fillStyle='#b6c8bd';g.fillRect(0,0,320,180);return c.toDataURL('image/png').split(',')[1]});
  await wrap.locator('input[type=file]').setInputFiles({name:'实验图片.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});await editor.locator('.milkdown-image-block img').waitFor();await page.waitForFunction(()=>document.querySelector('#project-note').value.includes('/api/note-images/'));
  const preview=page.locator('.note-image-viewer[open]'),picture=preview.locator('img');
  const originalImage=await readSource();
  await editor.locator('.milkdown-image-block .image-wrapper').dblclick();
  await preview.waitFor();
  const initial=await picture.boundingBox();
  await page.mouse.move(660,480);await page.mouse.wheel(0,-100);
  await page.waitForFunction(w=>document.querySelector('.note-image-viewer img').getBoundingClientRect().width>w,initial.width);
  for(let i=0;i<4;i++)await preview.getByRole('button',{name:'放大'}).click();
  const zoomed=await picture.boundingBox();
  await page.mouse.move(660,480);await page.mouse.down();await page.mouse.move(720,480,{steps:5});await page.mouse.up();
  assert((await picture.boundingBox()).x>zoomed.x+40);
  await preview.getByRole('button',{name:'适应窗口'}).click();
  assert.equal((await picture.boundingBox()).width,initial.width);
  await page.keyboard.press('Escape');await preview.waitFor({state:'hidden'});
  assert.equal(await readSource(),originalImage);
  assert(await editor.locator('.milkdown-image-block img').isVisible(),'original image survives Escape');
  assert(await editor.locator('.milkdown-image-block img').evaluate(el=>el.naturalWidth>0));
  await editor.locator('.milkdown-image-block .image-wrapper').dblclick();await preview.waitFor();await page.keyboard.press('Escape');await preview.waitFor({state:'hidden'});
  assert(await editor.locator('.milkdown-image-block img').isVisible());
  const img=editor.locator('.milkdown-image-block img');await editor.locator('.milkdown-image-block .image-wrapper').hover();const handle=editor.locator('.image-resize-handle');await handle.waitFor({state:'visible'});const oldWidth=await img.evaluate(el=>el.getBoundingClientRect().width),box=await handle.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x-80,box.y-45,{steps:12});await page.mouse.up();await page.waitForTimeout(100);assert((await img.evaluate(el=>el.getBoundingClientRect().width))<oldWidth-20);assert((await readSource()).includes('zoom:'));assert((await readSource()).includes('实验图片'));
  await editor.focus();await editor.press('ControlOrMeta+z');assert(!(await readSource()).includes('zoom:'));await editor.press('ControlOrMeta+Shift+z');assert((await readSource()).includes('zoom:'));const saved=await readSource();assert(await page.evaluate(()=>window.journalFlush()));await page.locator('[data-select-project="b"]').click();await page.waitForFunction(()=>document.querySelector('#project-note').value==='另一个项目的笔记');await page.locator('[data-select-project="a"]').click();await waitReady('#project-note');assert.equal(await readSource(),saved);await img.waitFor({timeout:5000});assert((await img.evaluate(el=>el.getBoundingClientRect().width))<oldWidth-20);

  await setDoc('# AI gjy 之下，行业如何发展？\n\n## Typography gjy 与中文\n\n### gjy Agjpqy 标题\n\n" 引用的内容，**需要强调**。\n\n> 原有引用仍保留。');
  await page.locator('.project-heading').click();await page.screenshot({path:'/private/tmp/journal-editor-polish-light.png'});
  await page.evaluate(()=>{window.JournalAppearance.apply({scheme:'dark',accent:'sage'})});await page.screenshot({path:'/private/tmp/journal-editor-polish-dark.png'});
  assert.deepEqual(errors,[]);console.log('PASS arrow typing/undo, quote persistence, heading/cursor styles, paste anchoring and image preview Escape');
 }finally{await browser?.close();server.kill()}
})().catch(error=>{console.error(error);process.exitCode=1});
