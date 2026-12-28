const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict'),{spawn}=require('child_process');
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'journal-note-position-')),data=path.join(temp,'data'),local=path.join(temp,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sf=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;!fs.existsSync(sf)&&i<100;i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sf));
  browser=await (process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));const page=await browser.newPage({viewport:{width:1320,height:960},deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='warning')console.log('BROWSER',m.text())});
  await page.addInitScript(platform=>{window.journalMacHost=platform==='mac';window.journalWindowsHost=platform!=='mac';addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add(platform==='mac'?'native-mac':'native-windows');const link=document.createElement('link');link.rel='stylesheet';link.href=platform==='mac'?'macos.css':'windows.css';document.head.append(link)})},process.env.JOURNAL_PLATFORM||'mac');
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
  page.setDefaultTimeout(4000);
  const dates=await page.evaluate(async()=>{
   const now=new Date(),first=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-07',second=first.slice(0,8)+'08';
   const obj=await(await fetch('/api/state')).json(),note='段落内容足够长。\n\n'.repeat(130).trim();
   obj.state.projects=['a','b'].map(id=>({id,name:'项目'+id,color:'#799b98',note,deadlines:[]}));
   now.setDate(now.getDate()-(now.getDay()+6)%7);
   const monday=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
   obj.state.weekly={[monday]:{title:'本周',goals:[],note}};
   obj.state.projects[0].deadlines=[{id:'task',name:'整理结果',date:first,note,priority:'低'}];
   obj.state.entries=[first,second].map(date=>({projectId:'a',kind:'hours',hours:1,date,note}));
   const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)});
   if(!r.ok)throw Error(await r.text());
   return [first,second];
  });
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  async function position(id,set){
   return page.locator('#'+id).evaluate(async(input,value)=>{
    const controller=input._markdownLive;await controller.ready;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const view=controller.view,live=view.dom.closest('.markdown-live');
    if(value){
     const {selection,doc,tr}=view.state;
     view.dispatch(tr.setSelection(selection.constructor.near(doc.resolve(value))).setMeta('addToHistory',false));
     live.scrollTop=value;
    }
    return {head:view.state.selection.head,top:live.scrollTop,focus:view.hasFocus()};
   },set)
  }
  await page.click('#mode-month');
  const day=date=>page.locator('#month-calendar [data-date="'+date+'"]').click();
  await day(dates[0]);
  const first=await position('inspector-note',240);
  assert(first.top>0);
  await day(dates[1]);
  const second=await position('inspector-note');
  assert.equal(second.top,0);assert.notEqual(second.head,first.head);
  await position('inspector-note',365);
  await day(dates[0]);
  assert.deepEqual(await position('inspector-note'),first);
  const task='#inspector-tasks [data-edit-deadline=task]';
  await page.locator(task+' .note-clipped').waitFor();
  await page.click(task);
  const deadline=await position('deadline-note',210);
  assert(deadline.top>0);
  await page.locator('#deadline-dialog .close-dialog').first().click();
  await page.click(task);
  assert.deepEqual(await position('deadline-note'),deadline);
  await page.locator('#deadline-dialog .close-dialog').first().click();
  await page.click('#inspector-note-tab');
  const overall=await position('inspector-project-note',150);
  assert(overall.top>0);
  await day(dates[1]);
  if(await page.isHidden('#inspector-project-fields'))await page.click('#inspector-note-tab');
  assert.deepEqual(await position('inspector-project-note'),overall);
  await page.click('#period-week');
  const weekly=await position('weekly-note',190);
  assert(weekly.top>0);
  await page.click('[data-week-step="-1"]');
  await page.waitForFunction(()=>!document.querySelector('#weekly-note').value);
  await page.click('[data-week-step="1"]');
  await page.waitForFunction(()=>document.querySelector('#weekly-note').value);
  assert.deepEqual(await position('weekly-note'),weekly);
  await page.click('[data-page=projects]');
  await page.click('[data-select-project=a]');
  const before=await position('project-note',290);
  assert(before.top>0);
  await page.click('[data-select-project=b]');
  assert.equal((await position('project-note')).top,0);
  await page.click('[data-select-project=a]');
  assert.deepEqual(await position('project-note'),before);
  const openRecord=date=>page.click('[data-edit-entry="'+date+'"]');
  await openRecord(dates[0]);
  const record=await position('record-note',350);
  assert(record.top>0);
  await page.click('#record-dialog .close-dialog');
  await openRecord(dates[1]);
  assert.equal((await position('record-note')).top,0);
  await page.click('#record-dialog .close-dialog');
  await openRecord(dates[0]);
  assert.deepEqual(await position('record-note'),record);
  await page.click('#record-dialog .close-dialog');
  await page.click('#delete-project');
  await page.click('#confirm-dialog button[value=ok]');
  await page.click('#toast button');
  await page.waitForSelector('[data-select-project=a]');
  const restored=await page.evaluate(async date=>(await (await fetch('/api/state')).json()).state.entries.find(e=>e.projectId==='a'&&e.date===date),dates[0]);
  assert.equal(restored.hours,1);
  assert(restored.note.length>350);
  assert.deepEqual(errors,[]);
  console.log('PASS session note position across dates and remounted projects');
 }finally{await browser?.close();server.kill();fs.rmSync(temp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
