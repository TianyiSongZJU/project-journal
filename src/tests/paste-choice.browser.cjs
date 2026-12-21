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


  const menu=wrap.locator('.note-paste-menu');
  async function paste(plain,html){await editor.evaluate((el,{plain,html})=>{const data=new DataTransfer();data.setData('text/plain',plain);if(html)data.setData('text/html',html);el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))},{plain,html})}
  for(const [plain,html] of [
   ['文字','<p>文字</p>'],['文字','<div><span>文字</span></div>'],
   ['文字','<meta charset="utf-8"><span style="color:rgb(0,0,0);font-size:16px;font-family:Arial">文字</span>'],
   ['文字','<b style="font-weight:normal">文字</b>'],
   ['第一行\n第二行','<div>第一行</div><div>第二行</div>'],
   ['纯文本','']
  ]){await setDoc('');await paste(plain,html);assert.equal(await menu.isVisible(),false,'equivalent clipboard must paste immediately: '+html);assert((await editor.textContent()).includes(plain.split('\n')[0]))}
  for(const [plain,html,selector] of [
   ['加粗','<b>加粗</b>','strong'],['链接','<a href="https://example.com">链接</a>','a'],
   ['标题','<h2>标题</h2>','h2'],['清单','<ul><li>清单</li></ul>','li'],
   ['正文','<blockquote>正文</blockquote>','blockquote'],['原文字','<p>另一个内容</p>','p']
  ]){await setDoc('');await paste(plain,html);assert(await menu.isVisible(),'different clipboard needs a choice: '+html);assert.equal((await editor.textContent()).trim(),'','comparison never mutates the note');await menu.getByRole('button',{name:'保留格式'}).click();assert(await editor.locator(selector).count());await editor.press('ControlOrMeta+z');assert.equal((await editor.textContent()).trim(),'')}
  // A fresh ordinary paste also clears a previously open chooser.
  await setDoc('');await paste('加粗','<b>加粗</b>');assert(await menu.isVisible());await editor.focus();await paste('普通','<span>普通</span>');assert.equal(await menu.isVisible(),false);assert((await editor.textContent()).includes('普通'));
  for(const formatted of [false,true]){
   await setDoc('');await editor.evaluate((el,formatted)=>{
    const data=new DataTransfer();data.setData('text/plain','文字');data.setData('text/html',formatted?'<b>文字</b>':'<span>文字</span>');
    data.items.add(new File([new Uint8Array([1,2,3])],'picture.png',{type:'image/png'}));
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
   },formatted);
   assert(await menu.isVisible());assert.equal(await menu.locator('button').count(),formatted?3:2);
   assert.equal(await menu.getByRole('button',{name:'图片',exact:true}).count(),1);await menu.getByRole('button',{name:'纯文本'}).click();
   assert.equal((await editor.textContent()).trim(),'文字');
  }
  assert.deepEqual(errors,[]);console.log('PASS equivalent clipboard direct paste, meaningful formatting choices, no comparison edits and undo');
 }finally{await browser?.close();server.kill()}
})().catch(error=>{console.error(error);process.exitCode=1});
