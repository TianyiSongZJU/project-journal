const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-sync-review-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));

  await page.addInitScript(platform=>{window[platform==='windows'?'journalWindowsHost':'journalMacHost']=true;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add(platform==='windows'?'native-windows':'native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href=platform==='windows'?'windows.css':'macos.css';document.head.append(css)})},process.env.JOURNAL_PLATFORM||'mac');
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  await page.evaluate(async()=>{const e=await(await fetch('/api/state')).json();e.state.projects=[{id:'p',name:'Project',color:'#799b98',note:'',deadlines:[]}];const d=new Date(),date=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;e.state.entries=[{projectId:'p',date,kind:'hours',hours:2.5,note:''}];await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(e)})});await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#mode-month').click();
  async function geometry(label){const rows=await page.locator('.month-week').evaluateAll(rows=>rows.map(row=>{const r=row.getBoundingClientRect(),cells=[...row.querySelectorAll('.month-day-wrap')].map(cell=>cell.getBoundingClientRect());return {height:r.height,cell:Math.max(...cells.map(c=>c.height)),width:cells[0].width}}));assert(rows.every(row=>Math.abs(row.height-row.cell)<1),label+': stale row height leaves blank space below day cells');return rows[10].width}
  for(const details of [false,true]){
  if(details){await page.locator('#month-deadline-toggle').click();await page.locator('#month-project-names').click()}
  const before=await geometry('initial');
  for(let i=0;i<3;i++){
   await page.locator('#month-divider').dblclick();await page.waitForFunction(()=>document.querySelector('#page-review').classList.contains('month-wide'));await geometry('wide');
   await page.locator('#month-divider').dblclick();await page.waitForFunction(()=>!document.querySelector('#page-review').classList.contains('month-wide'));const after=await geometry('narrow again');assert(Math.abs(after-before)<1);
  }
  }
  await page.locator('#month-deadline-toggle').click();
  const total=page.locator('.split-day:has([data-day-project="p"]) .day-top em').first();assert.equal(await total.innerText(),'2.5h');assert(await total.isVisible());const pos=await total.evaluate(el=>{const t=el.getBoundingClientRect(),d=el.closest('.day-top').querySelector('b').getBoundingClientRect();return t.left>d.right&&Math.abs(t.top-d.top)<4&&t.top-el.closest('.split-day').getBoundingClientRect().top<10});assert(pos,'daily total beside date');
  assert.deepEqual(errors,[]);console.log('PASS repeated monthly split double-clicks keep rows fitted to visible cells');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
