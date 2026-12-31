process.env.TZ='Asia/Shanghai';
const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'journal-rail-')),data=path.join(dir,'data'),local=path.join(dir,'local');fs.mkdirSync(data);fs.mkdirSync(local);
 const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;
 try{
  const sessionFile=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;i<150&&!fs.existsSync(sessionFile);i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sessionFile));
  browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'msedge',headless:true}));
  const page=await browser.newPage({viewport:{width:1240,height:850},deviceScaleFactor:2,timezoneId:'Asia/Shanghai'}),errors=[];page.on('pageerror',e=>errors.push(e.message));

  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+08:00'));
  await page.addInitScript(()=>{window.journalMacHost=true;window.journalSetProject=id=>window.lastJournalProject=id;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add('native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href='macos.css';document.head.append(css)})});
  await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);

  const day='2026-12-10';
  await page.evaluate(async()=>{
   const data=await(await fetch('/api/state')).json();
   data.state.projects=['a','b','c'].map((id,i)=>({id,name:'项目 '+id.toUpperCase(),color:['#67948c','#c3a372','#9685af'][i],note:'',deadlines:[]}));
   data.state.entries=[];data.state.timelineDays={};
   data.state.settings.appAliases=[{name:'Microsoft Edge',aliases:['msedge','BrowserAlias']}];
   const res=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   if(!res.ok)throw Error(await res.text());
  });
  const part=names=>{
   const minutes=Array.from(names,(project,at)=>({project,at,count:1})).filter(m=>m.project!=='-');
   const ids=new Set(minutes.map(m=>m.project));
   return {minutes,count:minutes.length,project:ids.size===1?minutes[0].project:'',conflict:ids.size>1};
  };
  const evidence=Array.from({length:8},(_,i)=>({
   id:'app/'+i,date:day,deviceId:'one',deviceName:'Mac',kind:'activity',app:i%2?'Word':'ChatGPT',
   bucketStart:Date.parse(day+'T09:00:00+08:00')/1000+i*900,seconds:i===2?780:900,
   visionClues:i===2?['aa--b','bbbcc','aaaaa'].map(part):[{project:'a',count:2},{project:'a',count:1},{project:'a',count:2}]
  }));
  await page.route('**/api/auto/timeline',async route=>{
   if(route.request().method()!=='GET')return route.continue();
   const response=await route.fetch(),json=await response.json();json.evidence=evidence;
   await route.fulfill({response,json});
  });
  if(process.env.JOURNAL_BROWSER==="webkit")await page.waitForLoadState("networkidle");
  await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('#auto-entry').click();
  const ticks=page.locator('.dt-match-tick'),tick=ticks.nth(2);
  await tick.waitFor();assert.equal(await ticks.count(),8);
  assert.equal(await page.locator('.dt-app-area .dt-vision-mark').count(),0);
  const shot=async name=>{
   if(!process.env.JOURNAL_UI_SHOTS)return;
   fs.mkdirSync(process.env.JOURNAL_UI_SHOTS,{recursive:true});
   await page.locator('.dt-workspace').screenshot({scale:"css",path:path.join(process.env.JOURNAL_UI_SHOTS,name+'.png')});
  };
  await shot('rest');
  await page.locator('.dt-app-area').first().hover();
  await page.locator('.dt-distribution:visible').waitFor();
  const distribution=await page.locator('.dt-distribution').innerText();
  assert.match(distribution,/预估项目时间/);
  assert.doesNotMatch(distribution,/≈|秒/);
  await shot('distribution');
  await page.mouse.move(0,0);
  const suggestion=page.locator('.dt-suggestion').first();
  await suggestion.hover();
  const preview=page.locator('.dt-suggestion-tip:visible');
  await preview.waitFor();
  assert((await preview.boundingBox()).x>=(await suggestion.boundingBox()).x+(await suggestion.boundingBox()).width);
  await shot('suggestion-preview');
  assert(await preview.locator('.dt-breakdown > .dt-group-segment').first().isVisible());
  assert.match(await preview.innerText(),/09:00–11:00\s*可计入 117 分钟/);
  const parts=preview.locator('.dt-subparts').first();
  await parts.locator('summary').click();
  assert(await parts.locator('button').count()>=2);
  await parts.locator('summary').click();
  await preview.locator('[data-group-adopt]').first().waitFor();
  await page.mouse.move(0,0);
  await preview.waitFor({state:'hidden'});
  const width=()=>tick.evaluate(el=>Math.max(...[...el.children].map(x=>x.getBoundingClientRect().width)));
  const idle=await width();
  await tick.hover();
  const tip=page.locator('.dt-match-tip:not([hidden])');
  await tip.waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('.dt-match-tick i')].some(m=>m.getBoundingClientRect().width>12));
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.dt-client-column')).opacity==='0');
  await shot('rail');
  assert.equal(await tip.locator('.is-current .dt-match-time').innerText(),'09:34');
  const band=await page.locator('.dt-match-range').boundingBox();
  assert(Math.abs(band.height-(await tick.boundingBox()).height*4/15)<1);
  const checkCursor=async()=>{
   const line=page.locator('.dt-match-cursor');
   const r=await line.boundingBox(),lane=await page.locator('.dt-select-lane').boundingBox();
   const readout=await page.locator('.dt-match-readout').boundingBox();
   assert(Math.abs(r.x-(await tip.boundingBox()).x)<1);
   assert(Math.abs(r.x+r.width-lane.x-lane.width)<1);
   assert.equal(r.height,1);
   assert(Math.abs(r.y+r.height/2-readout.y-readout.height/2)<1);
   assert.equal(await line.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
  };
  await checkCursor();
  assert.equal(Math.round((await tip.locator('.is-current').boundingBox()).height),34);
  await ticks.first().hover();
  await tip.locator('.is-current .dt-app-tracks').waitFor();const firstTick=await ticks.first().boundingBox();
  const anchored=tip.locator('.is-current strong');
  const before=await anchored.boundingBox();
  await page.mouse.move(firstTick.x+2,firstTick.y+firstTick.height*.8);
  await page.waitForTimeout(180);
  assert((await anchored.boundingBox()).y<before.y-3);
  const bars=tip.locator('.is-current .dt-app-tracks i');
  assert.equal(await bars.count(),2);
  assert.equal((await bars.last().boundingBox()).y-(await bars.first().boundingBox()).y,126);
  await ticks.nth(1).hover();
  await page.waitForTimeout(170);
  assert((await anchored.boundingBox()).y<before.y-35);
  const appName=await bars.first().locator('b').boundingBox(),appTime=await bars.first().locator('time').boundingBox();
  assert(appTime.y>=appName.y+appName.height);
  const checkAppLines=async()=>{
   const title=await anchored.boundingBox();
   const lines=await bars.evaluateAll(items=>items.map(el=>{
    const line=getComputedStyle(el,'::before');
    return {width:line.width,fill:line.backgroundImage,top:el.getBoundingClientRect().top+parseFloat(line.top),
     textTop:el.querySelector('b').getBoundingClientRect().top};
   }));
   for(const line of lines){
    assert.equal(line.width,'1px');
    assert.match(line.fill,/linear-gradient/);
    assert(Math.min(line.top,line.textTop)>=title.y+title.height+2);
   }
   assert.equal(new Set(lines.map(line=>line.fill)).size,2);
  };
  await checkAppLines();
  assert.deepEqual(await bars.first().locator('b').evaluate(el=>[getComputedStyle(el).fontSize,getComputedStyle(el).fontWeight]),['9px','500']);
  assert.match(await tip.evaluate(e=>getComputedStyle(e,'::before').clipPath),/^path/);
  await shot('apps');
  assert.match(await tip.locator('.is-current').innerText(),/ChatGPT\s*09:00–09:15/);
  assert.match(await tip.locator('.is-current').innerText(),/Word\s*09:15–09:30/);
  // This merged 75-minute run extends beyond the cursor's fade on both sides.
  await ticks.nth(5).hover();
  const longRun=tip.locator('.dt-match-row.is-current[data-start]').filter({hasText:'09:45'});
  await longRun.waitFor();
  const lineStyle=row=>row.evaluate(el=>{
   const line=getComputedStyle(el,'::before');
   return {mask:line.maskImage,opacity:Number(line.opacity),height:parseFloat(line.height)};
  });
  const activeLine=await lineStyle(longRun);
  assert(activeLine.height>360);
  await shot('long-run');
  assert.equal(activeLine.mask,'none');
  const originalName=await anchored.innerText();
  await anchored.evaluate(el=>{el.textContent='跨应用工作记录与窗口识别的长项目标题'.repeat(2)});
  await ticks.nth(4).hover();
  await page.waitForFunction(()=>{
   const row=document.querySelector('.dt-match-row.is-current');
   return row.querySelector('strong').offsetHeight>15&&parseFloat(row.querySelector('.dt-app-tracks i').style.getPropertyValue('--title-inset'))>15;
  });
  await checkAppLines();
  await shot('wrapped-title');
  await anchored.evaluate((el,name)=>{el.textContent=name},originalName);
  await tick.hover();
  await page.waitForFunction(()=>document.querySelector('.dt-match-row.is-current strong')?.textContent==='项目 B');
  const outsideLine=await lineStyle(tip.locator('.dt-match-row').last());
  assert.match(outsideLine.mask,/linear-gradient/);
  assert(outsideLine.opacity<activeLine.opacity);
  await page.waitForFunction(()=>[...document.querySelectorAll('.dt-match-tick.is-evidence-active i')].some(m=>m.getBoundingClientRect().width>12));
  assert.equal(await tip.locator('.dt-match-row').count(),6);
  assert.match(await tip.locator('.dt-match-row').first().getAttribute('aria-label'),/09:00至09:30/);
  assert.equal(await tip.locator('.is-unknown').count(),0);
  assert.match(await tip.locator('.is-current').innerText(),/项目 B/);
  assert((await tip.boundingBox()).x>(await tick.boundingBox()).x);
  const guideBox=await page.locator('.dt-guides').boundingBox(),tickBox=await tick.boundingBox();
  await page.mouse.move(tickBox.x+tickBox.width-3,tickBox.y+tickBox.height/2);
  await page.waitForFunction(idle=>[...document.querySelectorAll('.dt-match-tick i')].some(mark=>mark.getBoundingClientRect().width>idle+1),idle);

  assert(Math.abs((await tip.boundingBox()).x-guideBox.x)<1);
  await page.mouse.move(0,0);await tip.waitFor({state:'hidden'});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.waitForFunction(()=>matchMedia('(prefers-color-scheme: dark)').matches);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  await tick.focus();await tip.waitFor();await shot('dark-rail');
  await page.keyboard.press('ArrowDown');await page.waitForFunction(()=>document.activeElement===document.querySelectorAll('.dt-match-tick')[3]);
  await page.keyboard.press('Escape');await tip.waitFor({state:'hidden'});
  await page.locator('#dt-visible-hours').evaluate(el=>{el.value='16';el.dispatchEvent(new Event('change'))});
  await page.waitForFunction(()=>document.querySelectorAll('.dt-match-tick i').length===8);
  await tick.hover();await tip.waitFor();await shot('overview');
  await page.locator('.dt-suggestion b').first().waitFor();
  await page.setViewportSize({width:940,height:700});
  await tick.hover();await tip.waitFor();
  await page.locator('.dt-scroll').evaluate(el=>{el.scrollTop+=25});
  await page.waitForFunction(()=>Math.abs(document.querySelector('.dt-match-panel').getBoundingClientRect().top-document.querySelector('.dt-scroll').getBoundingClientRect().top)<2);
  await shot('narrow');
  await checkCursor();
  await page.setViewportSize({width:1120,height:720});
  evidence.splice(0,evidence.length,{...evidence[0],seconds:600,visionClues:[part('aaaaa'),part('bbbbb'),{}]});
  if(process.env.JOURNAL_BROWSER==="webkit")await page.waitForLoadState("networkidle");
  await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  await page.locator('#dt-visible-hours').evaluate(el=>{el.value='4';el.dispatchEvent(new Event('change'))});
  const combo=page.locator('.dt-suggestion.is-group').first();
  await combo.hover({position:{x:7,y:12}});
  const nBox=await combo.locator('.dt-suggestion-more').boundingBox(),plusBox=await combo.locator('[data-adopt-suggestion]').boundingBox();
  assert(plusBox.x-nBox.x-nBox.width>=5);
  assert(Math.abs(nBox.y+nBox.height/2-plusBox.y-plusBox.height/2)<1);
  const overview=page.locator('.dt-drag-tip:visible');
  assert.match(await overview.innerText(),/可计入 10 分钟/);
  assert.equal(await overview.locator('.dt-share').count(),2);
  await shot('combo');
  const quarter=await combo.boundingBox();
  await combo.hover({position:{x:quarter.width*.53,y:quarter.height/2}});
  assert.equal(await combo.locator('.dt-bands i:visible').count(),2);
  await preview.waitFor();
  assert.equal(await preview.locator('[data-group-adopt]:visible').count(),2);
  await shot('combo-parts');
  // From a pending block the right side asks before allocating. Its
  // empty third must not fall through to the manual 15-minute gesture.
  const quickReview=()=>page.locator('dialog.qr [data-quick]').click({timeout:3000});
  const edit=page.locator('.dt-frame-tip'),check=edit.locator('[data-frame-part]');
  const point=async (el,x,y)=>{
   await el.hover();
   const rect=await el.boundingBox();
   await el.click({position:{x:rect.width*x,y:rect.height*y},timeout:3500});
  };
  await point(combo,.52,.84);
  assert.equal(await edit.count(),0);
  assert.equal(await page.locator('.dt-block-row').count(),0);
  await point(combo,.52,.5);await quickReview();
  await edit.waitFor({timeout:3000});
  assert.equal(await check.count(),1);
  assert.equal(await check.isChecked(),false);
  assert.match(await edit.innerText(),/09:05–09:10/);
  assert(await edit.locator('[data-skip-part]').isVisible());
  await page.keyboard.press('Escape');
  await combo.locator('[data-frame-details]').click();await quickReview();
  assert.equal(await check.count(),2);
  await page.keyboard.press('Escape');
  await combo.hover({position:{x:quarter.width*.53,y:quarter.height/2}});
  await preview.locator('[data-group-adopt]:visible').first().click();
  const allocation=page.locator('.dt-allocation.dt-precise');
  await allocation.waitFor();
  await page.waitForFunction(()=>document.querySelector('#dt-inline-save').textContent.includes('已保存'));
  assert(Math.abs((await allocation.boundingBox()).height-quarter.height)<3);
  assert.match(await page.locator('#dt-selected-total').innerText(),/^5 *分/);
  assert.equal(await page.locator('.dt-remainder>span').isVisible(),false);
  await shot('partial');
  assert(await preview.isVisible());
  assert.equal(await preview.locator('[data-group-adopt]:disabled').innerText(),'✓');
  assert.equal(await allocation.locator('time').isVisible(),false);
  if(process.env.JOURNAL_BROWSER==='webkit'){
   await page.mouse.move(0,0);
   await preview.waitFor({state:'hidden'});
   await allocation.hover();
   await preview.waitFor();
   assert.equal(await preview.locator('[data-group-adopt]:enabled').count(),1);
  }
  await preview.locator('[data-group-adopt]:enabled').click();
  await page.waitForFunction(()=>document.querySelectorAll('.dt-block-row').length===2&&document.querySelector('#dt-inline-save').textContent.includes('已保存'));
  assert.equal(await allocation.count(),1);
  assert.match(await page.locator('#dt-selected-total').innerText(),/^10 *分/);
  await allocation.hover();await shot('combined');
  const more=allocation.locator('[data-frame-details]');
  assert.equal(await allocation.locator('div>span').innerText(),'项目 A');
  assert.equal(await more.innerText(),'+1');
  await more.click();await quickReview();
  const panel=page.locator('.dt-frame-tip');
  const checks=panel.locator('[data-frame-part]');
  await panel.waitFor();
  assert.equal(await checks.count(),2);
  const alignedRows=()=>panel.locator('.dt-minute-line:visible').evaluateAll(lines=>lines.length>0&&lines.every(line=>{
   const popup=line.closest('.dt-frame-tip'),box=popup.getBoundingClientRect();
   for(const el of [popup,...popup.querySelectorAll('.dt-evidence-body,.dt-breakdown,.dt-minute-form')]){
    if(el.scrollWidth>el.clientWidth+1)return false;
   }
   if(box.left<0||box.top<0||box.right>innerWidth+1||box.bottom>innerHeight+1)return false;
   const cols=['.dt-group-segment small','[data-frame-part]','.dt-minute-edit'];
   if(cols.some(s=>Math.abs(line.querySelector(s).getBoundingClientRect().right-lines[0].querySelector(s).getBoundingClientRect().right)>1))return false;
   const rect=s=>line.querySelector(s).getBoundingClientRect(),center=s=>rect(s).top+rect(s).height/2;
   const y=['.dt-group-segment small','[data-frame-part]','.dt-minute-edit'].map(center);
   return Math.max(...y)-Math.min(...y)<=1&&rect('.dt-group-segment small').right+5<=rect('[data-frame-part]').left&&
    rect('[data-frame-part]').right+5<=rect('.dt-minute-edit').left&&line.scrollWidth<=line.clientWidth+1;
  }));
  assert(await alignedRows());
  if(process.env.JOURNAL_UI_SHOTS)await panel.screenshot({scale:'css',path:path.join(process.env.JOURNAL_UI_SHOTS,'details-panel.png')});
  await shot('details');
  await checks.first().uncheck();
  assert.match(await page.locator('#dt-selected-total').innerText(),/^5 *分/);
  assert.equal(await allocation.locator('div>span').innerText(),'项目 B');
  await page.waitForFunction(()=>document.querySelector('#dt-inline-save').textContent.includes('已保存'));
  await checks.first().check();
  assert.match(await page.locator('#dt-selected-total').innerText(),/^10 *分/);
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  const savedUI=()=>page.waitForFunction(()=>document.querySelector('#dt-inline-save').textContent.includes('已保存'));
  await savedUI();
  await point(allocation,.51,.5);await quickReview();
  await panel.waitFor({timeout:3000});
  assert.equal(await checks.count(),1);
  assert.match(await panel.innerText(),/09:05–09:10/);
  assert(await checks.isChecked());
  await shot('edit-one');
  await checks.uncheck();
  await savedUI();
  await page.keyboard.press('Escape');
  await allocation.hover();
  assert.equal(await allocation.locator('.dt-bands .is-pending:visible').count(),1);
  assert.equal(await allocation.locator('.dt-bands .is-pending').evaluate(i=>getComputedStyle(i,'::before').borderLeftStyle),'none');
  assert.equal(await page.locator('.dt-block-row').count(),1);
  await shot('pending-one');
  await more.click();await quickReview();
  assert.equal(await checks.count(),2);
  assert(await checks.first().isChecked());
  assert(!await checks.last().isChecked());
  await page.keyboard.press('Escape');
  await point(allocation,.51,.5);await quickReview();
  await panel.locator('[data-skip-part]').click();
  await panel.waitFor({state:'hidden',timeout:4000});
  await allocation.hover();
  assert.equal(await allocation.locator('.dt-bands .is-skipped:visible').count(),1);
  const declined=await page.evaluate(async date=>(await(await fetch('/api/state')).json()).state.timelineDays[date],day);
  assert.deepEqual(declined.dismissed,[{start:545,end:550,projectId:'b'}]);
  assert.equal(declined.blocks.length,1);
  await page.locator('#undo-action').click();
  await page.waitForFunction(()=>!document.querySelector('.dt-allocation .is-skipped')&&document.querySelector('.dt-allocation .is-pending:not(.is-review)'));
  await point(allocation,.51,.5);await quickReview();
  await checks.check();
  await savedUI();
  await page.keyboard.press('Escape');
  assert.match(await page.locator('#dt-selected-total').innerText(),/^10 *分/);
  await allocation.hover();
  await allocation.locator('[data-cancel-block]').click();
  assert.equal(await allocation.count(),0);
  await page.waitForFunction(()=>document.querySelector('#dt-inline-save').textContent.includes('已保存'));
  assert.equal(await page.locator('.dt-suggestion.is-group').count(),1);
  await page.locator('.dt-suggestion.is-group [data-adopt-suggestion]').click();
  await page.waitForFunction(()=>document.querySelectorAll('.dt-block-row').length===2&&document.querySelector('#dt-inline-save').textContent.includes('已保存'));
  await page.mouse.move(0,0);
  evidence.splice(0,evidence.length,
   {...evidence[0],app:'ChatGPT',seconds:300,visionClues:[part('aaaaa'),{},{}]},
   {...evidence[0],app:'VSCode',id:'app/second',seconds:600,visionClues:[part('aaaaa'),part('aaaaa'),{}]});
  if(process.env.JOURNAL_BROWSER==='webkit')await page.waitForLoadState('networkidle');
  await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  await ticks.first().hover({position:{x:4,y:5}});
  await tip.locator('.is-current.with-lanes').waitFor({timeout:4500});
  await page.waitForTimeout(220);
  await shot('parallel-apps');
  const short=await bars.first().boundingBox(),long=await bars.last().boundingBox();
  assert.equal(short.y,long.y);
  assert.equal(long.height,short.height*2);
  evidence.push({...evidence[0],app:'BROWSERALIAS.exe',id:'app/third',seconds:60,visionClues:[part('----a'),{},{}]},
   {...evidence[0],app:'msedge',id:'app/fourth',seconds:60,visionClues:[part('----a'),{},{}]});
  await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  await ticks.first().hover({position:{x:4,y:5}});
  await bars.nth(2).waitFor();
  await shot('three-apps');
  const titles=await bars.locator('span').evaluateAll(labels=>labels.map(label=>{
   const {left,right,top,bottom}=label.getBoundingClientRect();
   return {left,right,top,bottom};
  }));
  assert.equal(titles.length,3);
  for(const [i,a] of titles.entries())for(const b of titles.slice(i+1))
   assert(a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top);
  assert.match(await bars.last().innerText(),/Microsoft Edge\s*09:04–09:05/);
  // One dominant project spans four quarters with two switches and an idle gap.
  await page.evaluate(async day=>{
   const d=await(await fetch('/api/state')).json();
   d.state.settings.projectGroups=['探索'];
   d.state.projects.forEach(p=>p.group='探索');
   const blocks=[['a',540,545],['b',545,550],['a',550,575],['a',580,600],['c',615,620],['c',625,630]]
    .map(([projectId,start,end])=>({projectId,start,end,id:'saved'+start}));
   d.state.timelineDays={[day]:{blocks,applied:blocks,dismissed:[{start:660,end:675,projectId:'a'}]}};
   d.state.entries=d.state.projects.map(({id})=>({date:day,projectId:id,kind:'hours',hours:blocks.filter(b=>b.projectId===id).reduce((n,b)=>n+b.end-b.start,0)/60}));
   const res=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
   if(!res.ok)throw Error(await res.text());
  },day);
  const base=Date.parse(day+'T00:00:00+08:00')/1000;
  evidence.splice(0,evidence.length,...[420,540,645,660,675,735].map(start=>({
   id:'slot/'+start,date:day,deviceId:'one',deviceName:'Mac',kind:'activity',app:'Word',seconds:900,bucketStart:base+start*60,
   visionClues:Array.from({length:3},()=>start===675?{count:3,conflict:true}:part('aaaaa'))
  })));
  if(process.env.JOURNAL_BROWSER==='webkit')await page.waitForLoadState('networkidle');
  await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  await page.locator('.dt-blocks .dt-combo').first().waitFor();
  const merged=page.locator('.dt-allocation').first(),single=page.locator('.dt-allocation').last();
  assert.equal(await page.locator('.dt-allocation').count(),2);
  assert.equal(await merged.locator('div>span').innerText(),'探索 / 项目 A');
  const dots=single.locator('[data-frame-details]');
  await page.mouse.move(0,0);
  await page.waitForFunction(()=>{const b=document.querySelector('.dt-more-parts');return b&&getComputedStyle(b).opacity==='0'});
  assert.equal(await page.locator('.dt-allocation time:visible').count(),0);
  assert.equal(await page.locator('.dt-project-run:has([data-segment=saved540]) button').count(),3);
  await page.mouse.move(0,0);
  const count=merged.locator('[data-frame-details]');
  const buttonStyle=()=>count.evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.match(await buttonStyle(),/^(rgba\(0, 0, 0, 0\)|transparent)$/);
  await shot('quarter-rest');
  await merged.hover({position:{x:8,y:12}});
  const hover=page.locator('.dt-drag-tip:visible');
  await hover.waitFor();
  assert.match(await hover.innerText(),/09:00–10:00\s*55 分钟/);
  assert.doesNotMatch(await hover.innerText(),/09:05/);
  assert.equal(await hover.locator('.dt-share').count(),2);
  assert.match(await hover.innerText(),/探索 \/ 项目 A\s*50 分钟/);
  assert.match(await hover.innerText(),/探索 \/ 项目 B\s*5 分钟/);
  assert.equal(await merged.locator('.dt-bands:visible').count(),0);
  assert.notEqual(await buttonStyle(),'rgba(0, 0, 0, 0)');
  await shot('quarter-hover');
  const rect=await merged.boundingBox();
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'no-preference'});
  const peek=merged.locator('.dt-peek');
  const firstWidth=(await peek.boundingBox()).width;
  await page.mouse.move(rect.x+rect.width*.29,rect.y+12);
  assert((await peek.boundingBox()).width>firstWidth);
  assert.match(await hover.innerText(),/向右移动查看分段/);
  assert.equal(await peek.locator('i').count(),0);
  const initialBox=await count.boundingBox();
  for(const fraction of [.38,.29,.36,.30,.51]){
   await page.mouse.move(rect.x+rect.width*fraction,rect.y+12);
   assert.equal(await merged.locator('.dt-bands').isVisible(),fraction>1/3);
   assert(await hover.isVisible());
   assert.deepEqual(await count.boundingBox(),initialBox);
   assert(await merged.evaluate((el,fraction)=>{
    const r=el.getBoundingClientRect();
    return document.elementFromPoint(r.x+r.width*fraction,r.y+12)===el;
   },fraction));
  }
  await merged.hover({position:{x:rect.width*.55,y:12}});
  assert.equal(await merged.locator('.dt-bands [data-quarter]:visible').count(),4);
  assert.equal(await merged.locator('.dt-bands .is-current i').count(),3);
  assert.match(await merged.locator('.dt-bands .is-current').evaluate(el=>getComputedStyle(el,'::after').boxShadow),/inset/);
  assert.equal(await merged.locator('.dt-bands .is-pointed').getAttribute('data-part-start'),'545');
  await page.mouse.move(rect.x+rect.width*.55,rect.y+rect.height/24);
  assert.equal(await merged.locator('.dt-bands .is-pointed').getAttribute('data-part-start'),'540');
  assert.equal(await merged.locator('.dt-bands .is-current i').first().evaluate(el=>getComputedStyle(el).fontSize),'7px');
  assert.match(await hover.innerText(),/09:00–09:15/);
  assert.match(await hover.innerText(),/09:05–09:10/);
  await merged.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>['dt-unfold','dt-sweep'].includes(a.animationName)).map(a=>a.finished)));
  await shot('quarter-split');
  await merged.hover({position:{x:rect.width*.55,y:rect.height*.65}});
  assert.match(await hover.innerText(),/09:30–09:45/);
  assert.match(await hover.innerText(),/10 分钟/);
  await single.hover();
  assert.equal(await dots.evaluate(el=>getComputedStyle(el).opacity),'1');
  assert.equal(await merged.locator('.dt-bands:visible').count(),0);
  await dots.click();await quickReview();await panel.waitFor();
  assert.equal(await checks.count(),2);
  await page.keyboard.press('Escape');
  const run=page.locator('.dt-project-run:has([data-segment=saved540])');
  for(const button of await run.locator('button').all()){
   const box=await button.boundingBox();
   assert(box.width>0);
   await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
   const tip=page.locator('.dt-time-tip:visible');
   await tip.waitFor();
   assert.equal(await tip.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
   assert.match(await tip.innerText(),/09:00–10:00\s*50 分钟/);
  }
  await shot('run-hover');
  for(const id of ['saved540','saved550','saved580']){
   const button=page.locator('[data-segment='+id+']');
   await button.click({timeout:3000});
   await page.locator('[data-row='+id+']:visible').waitFor();
  }
  const adoptDay=page.locator('[data-history-adopt]');
  assert(!await adoptDay.isVisible());
  await page.locator('.dt-history summary').click();
  await page.locator('[data-history-view=list]').click();
  await page.keyboard.press('Escape');
  await adoptDay.waitFor();
  if(process.env.JOURNAL_UI_SHOTS)await page.locator('.auto-overview').screenshot({scale:'css',path:path.join(process.env.JOURNAL_UI_SHOTS,'history.png')});
  await page.locator('#dt-toggle-suggestions').click();
  const readDay=()=>page.evaluate(async date=>(await(await fetch('/api/state')).json()).state.timelineDays[date],day);
  const saved=await readDay();
  page.setDefaultTimeout(6000);
  await adoptDay.click();
  await page.waitForFunction(()=>document.querySelectorAll('.dt-block-row').length===8&&document.querySelector('#dt-inline-save').textContent.includes('已保存')).catch(async e=>{console.log(errors,await page.locator('#toast').textContent(),await readDay());throw e});
  const after=await readDay();
  assert.deepEqual(after.blocks.filter(b=>b.id.startsWith('saved')),saved.blocks);
  assert.deepEqual(after.blocks.filter(b=>!b.id.startsWith('saved')).map(b=>[b.start,b.end]),[[420,435],[645,660]]);
  assert.deepEqual(after.dismissed,saved.dismissed);
  await adoptDay.click();
  assert.deepEqual(await readDay(),after);
  await page.locator('#undo-action').click();
  await page.waitForFunction(()=>document.querySelectorAll('.dt-block-row').length===6);
  assert.deepEqual((await readDay()).blocks,saved.blocks);
  await page.locator('.workspace-nav [data-page=review]').click();
  await page.locator('#mode-time').click();
  if(await page.locator('#tr-by-project').getAttribute('aria-pressed')!=='true')await page.locator('#tr-by-project').click();
  const cell=page.locator(`[data-tr-row="${day}"] .tr-cell[data-tr-cell="4"]`);
  await cell.waitFor();
  assert(await cell.evaluate(el=>el.classList.contains('joins-after')));
  assert.equal(await cell.locator('i:visible').count(),1);
  if(process.env.JOURNAL_UI_SHOTS)await page.locator('#toast').waitFor({state:'hidden'});
  await cell.hover();
  assert.equal(await cell.locator('i:visible').count(),1);
  const dayTip=page.locator('#time-review-tip');
  assert.match(await dayTip.innerText(),/项目 B\s*5 分钟/);
  assert.doesNotMatch(await dayTip.innerText(),/09:00–09:15/);
  const dayText=await dayTip.innerText();
  await cell.locator('..').locator('[data-tr-cell="5"]').hover();
  assert.equal(await dayTip.innerText(),dayText);
  if(process.env.JOURNAL_UI_SHOTS)await page.locator('.tr-paper').screenshot({scale:'css',path:path.join(process.env.JOURNAL_UI_SHOTS,'quarter-day.png')});
  const legend=page.locator('[data-tr-highlight=b]');
  await legend.hover();
  const original=cell.locator('[data-tr-project=b]');
  await original.waitFor();
  const cbox=await cell.boundingBox(),bBox=await original.boundingBox();
  assert(Math.abs(bBox.x-cbox.x)<2&&Math.abs(bBox.width-cbox.width)<=2);
  assert(!await cell.evaluate(el=>el.classList.contains('joins-after')));
  assert.match(await page.locator('.tr-summary-total').innerText(),/0\.08/);
  if(process.env.JOURNAL_UI_SHOTS)await page.locator('.tr-paper').screenshot({scale:'css',path:path.join(process.env.JOURNAL_UI_SHOTS,'legend.png')});
  await page.mouse.move(0,0);
  await original.waitFor({state:'hidden'});
  assert(await cell.evaluate(el=>el.classList.contains('joins-after')));
  assert.equal(await cell.locator('i:visible').count(),1);
  // An existing, manually confirmed 85 min allocation stays intact after upgrade.
  await page.emulateMedia({colorScheme:'light'});
  await page.evaluate(async day=>{
   const d=await(await fetch('/api/state')).json();
   const blocks=[['b',1065,1070],['a',1070,1090],['c',1140,1225]]
    .map(([projectId,start,end])=>({projectId,start,end,id:'old'+start}));
   d.state.timelineDays={[day]:{blocks,applied:blocks}};
   d.state.entries=blocks.map(b=>({date:day,projectId:b.projectId,kind:'hours',hours:(b.end-b.start)/60}));
   const res=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
   if(!res.ok)throw Error(await res.text());
  },day);
  if(process.env.JOURNAL_BROWSER==='webkit')await page.waitForLoadState('networkidle');
  await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  const old=page.locator('.dt-allocation[data-block=old1140]'),multi=page.locator('.dt-allocation.dt-combo');
  await page.locator('.dt-app-area').first().waitFor();
  await old.scrollIntoViewIfNeeded();
  await page.mouse.move(0,0);
  await old.hover({position:{x:9,y:25}});
  await hover.waitFor();
  assert.match(await hover.innerText(),/19:00–20:30\s*1 小时 25 分钟/);
  assert.doesNotMatch(await hover.innerText(),/20:25/);
  await shot('evening');
  const corner=async el=>{
   const r=await el.boundingBox(),c=await el.locator('[data-cancel-block]').boundingBox();
   assert(Math.abs(c.y-r.y+4)<1.5&&Math.abs(c.x+c.width-r.x-r.width-4)<1.5);
  };
  await corner(old);
  await multi.hover({position:{x:9,y:12}});
  await corner(multi);
  assert.match(await hover.innerText(),/17:45–18:15\s*25 分钟/);
  assert.doesNotMatch(await hover.innerText(),/17:50–18:10/);
  assert.match(await hover.innerText(),/项目 A\s*20 分钟/);
  await shot('evening-combo');
  assert.equal((await readDay()).blocks[2].end,1225);
  // Clear the pointed five-minute cell of an old manual block, save, and put it back.
  await point(old,.55, .42);await quickReview();
  await panel.waitFor();
  assert.match(await panel.innerText(),/19:30–19:45/);
  await checks.uncheck();await savedUI();
  const evening=async()=> (await readDay()).blocks.filter(b=>b.projectId==='c');
  assert.deepEqual((await evening()).map(b=>[b.start,b.end]),[[1140,1175],[1180,1225]]);
  assert(!await panel.locator('[data-skip-part]').isVisible());
  await checks.check();await savedUI();
  assert.deepEqual(await evening(),[{id:'old1140',projectId:'c',start:1140,end:1225}]);
  await page.keyboard.press('Escape');
  // Legacy mixed clues, including a 4-vs-1 win and an unbroken lower bound.
  evidence.splice(0,evidence.length,...[
   ['ChatGPT',408,[{project:'a',count:4},{project:'a',count:1},{count:4,conflict:true}]],
   ['PowerPoint',175,[{},{project:'b',count:4},{project:'b',count:4}]],
   ['Other',263,[]]
  ].map(([app,seconds,visionClues])=>({id:'sample/'+app,date:day,deviceId:'one',deviceName:'Mac',kind:'activity',app,seconds,visionClues,bucketStart:base+540*60})));
  await page.evaluate(async day=>{
   const d=await(await fetch('/api/state')).json();
   d.state.projects[0].name='项目手记';
   d.state.projects[1].name='星桥端边云协同组';
   const blocks=[{id:'existing',projectId:'a',start:540,end:545}];
   d.state.timelineDays={[day]:{blocks,applied:blocks}};
   d.state.entries=[{date:day,projectId:'a',kind:'hours',hours:5/60}];
   const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
   if(!r.ok)throw Error(await r.text());
  },day);
  await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  const toggle=page.locator('#dt-toggle-suggestions');
  if(await toggle.getAttribute('aria-pressed')!=='true')await toggle.click();
  const sample=page.locator('.dt-allocation[data-block=existing]');
  await sample.locator('.is-review').waitFor({state:'attached'});
  await sample.scrollIntoViewIfNeeded();
  await ticks.first().hover();
  await tip.waitFor();
  assert.equal(await tip.locator('.dt-match-row.is-current').count(),2);
  assert(await page.locator('.dt-match-panel').evaluate(el=>parseFloat(getComputedStyle(el,'::after').height)>0));
  await shot('overlapping');
  await sample.hover();
  await hover.waitFor();
  assert.match(await hover.innerText(),/已计入 5 分钟/);
  assert.match(await hover.innerText(),/前台 14 分 6 秒/);
  await shot('mixed');
  await sample.locator('[data-frame-details]').click();await quickReview();
  await panel.waitFor();
  assert.equal(await checks.count(),3);
  await shot('pending-review');

  assert(await alignedRows());
  await panel.locator('[aria-label="下一段"]:visible').click();
  assert.match(await panel.innerText(),/仅供参考/);
  assert.match(await panel.innerText(),/PowerPoint[\s\S]*4 次/);
  assert.match(await panel.textContent(),/中等/);
  assert(await panel.locator('.dt-vote-basis').evaluateAll(rows=>rows.length>=2&&rows.every(r=>r.scrollWidth<=r.clientWidth+1)));
  assert.match(await panel.innerText(),/剩余前台时间不足/);
  await shot('mixed-basis');
  await page.emulateMedia({colorScheme:'dark'});
  await shot('mixed-dark');
  await page.emulateMedia({colorScheme:'light'});
  await panel.locator('[aria-label="上一段"]:visible').click();
  assert.equal(await panel.locator('[data-candidate]:visible').count(),2);
  await panel.locator('[data-candidate=a]:visible').click();
  assert.equal(await panel.locator('select').inputValue(),'a');
  assert(await alignedRows());
  await panel.locator('.dt-minute-edit[aria-expanded=true]').click();
  assert.equal(await panel.locator('[data-candidate=b]:visible').getAttribute('aria-pressed'),'true');
  assert.match(await panel.locator('[data-accept-frame]').innerText(),/5 分钟/);
  await checks.nth(1).check();await savedUI();
  assert.match(await page.locator('#dt-selected-total').innerText(),/^10 *分/);
  await panel.locator('[aria-label="下一段"]:visible').click();
  await checks.nth(2).check();await savedUI();
  assert.match(await page.locator('#dt-selected-total').innerText(),/^15 *分/);
  assert.deepEqual((await readDay()).applied.map(b=>[b.projectId,b.start,b.end]),[['a',540,545],['b',545,550],['b',550,555]]);
  await page.keyboard.press('Escape');
  await page.mouse.move(0,0);
  await shot('mixed-saved');
  await page.locator('.workspace-nav [data-page=review]').click();
  await page.locator('#mode-time').click();
  await cell.locator('[data-tr-project=b]').waitFor();
  await page.locator('[data-tr-highlight=a]').hover();
  await cell.locator('[data-tr-project=a]').waitFor();
  assert.match(await page.locator('.tr-summary-cell[data-tr-cell="4"]').getAttribute('aria-label'),/累计 5 分钟/);
  await page.mouse.move(0,0);
  await cell.locator('[data-tr-project=b]').waitFor();
  assert.match(await page.locator('.tr-summary-cell[data-tr-cell="4"]').getAttribute('aria-label'),/累计 15 分钟/);
  // Reproduce a legacy quarter with one confirmed cell and a 3:1 majority.
  const legacy=base+540*60;
  evidence.splice(0,evidence.length,...[
   ['ChatGPT',538,[6,3,3].map(count=>({count,project:'a'}))],
   ['Code',55,[{},{},{count:1,project:'b'}]],['Other',266,[]]
  ].map(([app,seconds,visionClues])=>({id:'old/'+app,date:day,deviceId:'one',deviceName:'Mac',kind:'activity',app,seconds,visionClues,bucketStart:legacy})));
  await page.evaluate(async day=>{
   const d=await(await fetch('/api/state')).json();
   const blocks=[{id:'existing',projectId:'a',start:540,end:545}];
   d.state.timelineDays={[day]:{blocks,applied:blocks}};
   d.state.entries=[{date:day,projectId:'a',kind:'hours',hours:5/60}];
   const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
   if(!r.ok)throw Error(await r.text());
  },day);
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  await sample.hover();await sample.locator('[data-frame-details]').click();await quickReview();
  await panel.waitFor();
  const candidate=panel.locator('[data-candidate]:visible');
  assert.equal(await candidate.count(),2);
  assert.equal(await candidate.first().getAttribute('data-candidate'),'a');
  assert.match(await panel.innerText(),/9 分 53 秒/);
  assert.match(await panel.innerText(),/采纳建议 4 分钟/);
  assert.match(await panel.innerText(),/09:10–09:14/);
  assert.equal(await panel.locator('[aria-expanded=true]').count(),0);
  assert(await alignedRows());
  async function shotPanel(name){
   if(process.env.JOURNAL_UI_SHOTS)await panel.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,name+'.png')});
  }
  await shotPanel('majority');
  await page.emulateMedia({colorScheme:'dark'});
  await shotPanel('majority-dark');
  await page.emulateMedia({colorScheme:'light'});
  await candidate.last().click();
  assert.equal(await panel.locator('select').inputValue(),'b');
  assert.equal(await panel.locator('[data-accept-frame]').isVisible(),false);
  assert(await alignedRows());
  await shotPanel('majority-edit');
  await panel.locator('[aria-label="结束时间提前一分钟"]').click();
  await candidate.first().click();
  assert.equal(await panel.locator('[aria-label="结束时间"]').inputValue(),'09:13');
  await panel.locator('.dt-minute-edit[aria-expanded=true]').click();
  assert.equal((await readDay()).applied.length,1);
  await panel.locator('[data-accept-frame]').click();await savedUI();
  assert.deepEqual((await readDay()).applied.map(b=>[b.projectId,b.start,b.end]),[['a',540,545],['a',550,554]]);
  const retained=page.locator('.dt-allocation').first();
  await retained.hover();await retained.locator('[data-frame-details]').click();await quickReview();
  await panel.waitFor();
  assert.equal(await panel.locator('[data-accept-frame]').isVisible(),false);
  await panel.locator('[aria-label="下一段"]').click();
  await candidate.last().click();
  await panel.locator('button[type=submit]').click();await savedUI();
  assert.deepEqual((await readDay()).applied.map(b=>[b.projectId,b.start,b.end]),[['a',540,545],['b',550,554]]);
  // A previously saved five minutes and a new medium-confidence segment
  // share a quarter. Check both the reason and the stored five-minute delta.
  const q=base+540*60;
  const app={date:day,kind:'activity',deviceId:'one',deviceName:'Mac',bucketStart:q};
  evidence.splice(0,evidence.length,
   {...app,id:'screen',app:'Editor',seconds:450,visionClues:[part('aaa'),part('aaa'),part('aaa')]},
   {...app,id:'tool',app:'项目手记',seconds:200},
   {...app,id:'chat',app:'Other',seconds:250},
   {date:day,kind:'file',id:'file',name:'changes.txt',projectId:'a',deviceId:'one',deviceName:'Mac',
    touches:[{at:q+60,stamp:'one'},{at:q+360,stamp:'two'}]});
  await page.evaluate(async day=>{
   const d=await(await fetch('/api/state')).json();
   const blocks=[{id:'saved',projectId:'a',start:540,end:545}];
   d.state.timelineDays={[day]:{blocks,applied:blocks}};
   d.state.entries=[{date:day,projectId:'a',kind:'hours',hours:5/60}];
   const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
   if(!r.ok)throw Error(await r.text());
  },day);
  await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  const savedFrame=page.locator('.dt-allocation[data-block=saved]');
  await savedFrame.hover();
  await savedFrame.locator('[data-frame-details]').click();await quickReview();
  await panel.waitFor();
  assert.equal(await checks.count(),2);
  assert.match(await panel.innerText(),/中等/);
  assert.match(await panel.innerText(),/同名应用/);
  await shot('carry-basis');
  await checks.nth(1).check();await savedUI();
  assert.equal((await readDay()).applied.reduce((n,b)=>n+b.end-b.start,0),10);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.dt-suggestion').count(),0);
  evidence.splice(0,evidence.length,...['a','b','c'].map((projectId,i)=>{
   const minuteSeconds=Array.from('aa--bbbbccaaaaa',id=>id===projectId?60:0);
   const seconds=minuteSeconds.reduce((n,v)=>n+v,0);
   return {id:'app'+i,date:day,deviceId:'one',deviceName:'Mac',kind:'activity',app:'项目手记',projectId,seconds,attribution:{journal:seconds},bucketStart:base+540*60,minuteSeconds,cellSeconds:[0,5,10].map(t=>minuteSeconds.slice(t,t+5).reduce((n,v)=>n+v,0))};
  }));
  await page.evaluate(async()=>{
   const d=await(await fetch('/api/state')).json();
   d.state.timelineDays={};d.state.entries=[];
   d.state.projects[1].name='星桥端边云协同组与移动设备的跨平台应用验证项目';
   const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
   if(!r.ok)throw Error(await r.text());
  });
  await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  const minGroup=page.locator('.dt-suggestion.is-group');
  await minGroup.waitFor({timeout:5500});
  assert.equal(await minGroup.locator('[data-frame-details]').innerText(),'+2');
  await minGroup.hover({position:{x:48,y:12}});
  assert.equal(await minGroup.locator('.dt-bands i').count(),3);
  assert.deepEqual(await minGroup.locator('.dt-bands i strong').allTextContents(),['2分','3分','5分']);
  assert(await minGroup.evaluate(el=>{
   const x=el.querySelector('[data-frame-details]').getBoundingClientRect().left;
   return [...el.querySelectorAll('.dt-bands em')].every(n=>n.getBoundingClientRect().right+5<=x);
  }));
  await shot('minute-bands');
  await point(minGroup,.53,.14);await quickReview();await panel.waitFor();
  assert.equal(await checks.count(),2);
  await shot('minute-cell');
  await page.keyboard.press('Escape');
  await minGroup.locator('[data-frame-details]').click();await quickReview();
  assert.equal(await panel.locator('.dt-minute-project').count(),3);
  await shot('minute-summary');
  const rail=panel.locator('.dt-minute-rail').first();
  assert.equal(await rail.locator('button').count(),2);
  await rail.locator('button').last().click();
  assert.equal(await panel.locator('[aria-label="开始时间"]').inputValue(),'09:10');
  await shot('minute-edit');
  assert(await alignedRows());
  await page.keyboard.press('Escape');
  await minGroup.locator('[data-adopt-suggestion]').click();
  await savedUI();
  assert.equal((await readDay()).applied.reduce((n,b)=>n+b.end-b.start,0),13);
  await page.emulateMedia({colorScheme:'light'});
  await page.setViewportSize({width:940,height:710});
  const narrow=page.locator('.dt-allocation [data-frame-details]');
  await narrow.click();await quickReview();await panel.waitFor();
  await panel.locator('.dt-minute-edit:visible').nth(1).click();
  const form=panel.locator('form');
  const choose=form.locator('[aria-label="分配项目"]');
  await choose.selectOption('c');
  assert.match(await form.locator('.dt-minute-choice>span').textContent(),/项目 C/);
  await choose.selectOption('b');
  const handle=panel.locator('.dt-minute-draft span').last();
  const endBox=await handle.boundingBox(),track=await panel.locator('.dt-minute-rail').nth(1).boundingBox();
  const x=endBox.x+endBox.width-2,y=endBox.y+endBox.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x-track.width/15,y,{steps:4});await page.mouse.up();
  const endInput=form.locator('[aria-label="结束时间"]');
  assert.equal(await endInput.inputValue(),'09:07');
  await form.locator('[aria-label="结束时间推后一分钟"]').click();
  assert.equal(await endInput.inputValue(),'09:08');
  await endInput.press('ArrowDown');
  assert.equal(await endInput.inputValue(),'09:07');
  assert.equal((await readDay()).applied.reduce((n,b)=>n+b.end-b.start,0),13);
  assert(await alignedRows());
  if(process.env.JOURNAL_UI_SHOTS)await panel.screenshot({scale:'css',path:path.join(process.env.JOURNAL_UI_SHOTS,'minute-light-panel.png')});
  await shot('minute-light');
  assert(await alignedRows());
  await form.locator('[type=submit]').click();await savedUI();
  assert.equal((await readDay()).applied.reduce((n,b)=>n+b.end-b.start,0),12);
  await page.locator('[data-page="projects"]').first().click();
  await page.locator('[data-select-project="b"]').click();
  await page.waitForFunction(()=>window.lastJournalProject==='b',null,{timeout:3500});
  await page.locator('[data-select-project="a"]').click();
  await page.waitForFunction(()=>window.lastJournalProject==='a',null,{timeout:3500});
  await page.locator('#auto-entry').click();
  await page.waitForFunction(()=>window.lastJournalProject==='',null,{timeout:3500});
  await page.locator('#auto-open-settings').click();
  const settings=page.locator('#auto-settings-dialog');
  await settings.waitFor();
  const rules=settings.locator('.dt-rule-list');
  assert.equal(await rules.count(),3);
  assert.equal(await settings.locator('[data-suggestion-rule=autoStrong]').isChecked(),false);
  assert.equal(await settings.locator('[data-suggestion-rule=autoMedium]').isChecked(),false);
  await rules.last().locator('summary').click();
  await settings.locator('[data-suggestion-rule=autoMedium]').check();
  await rules.last().locator('summary').click();
  assert.equal(await settings.locator('[data-suggestion-rule=batchLow]').isChecked(),false);
  await rules.nth(1).locator('summary').click();
  await rules.nth(1).evaluate(el=>el.closest('section').scrollIntoView({block:'start'}));
  if(process.env.JOURNAL_UI_SHOTS)await settings.screenshot({scale:'css',path:path.join(process.env.JOURNAL_UI_SHOTS,'minute-settings.png')});
  assert.equal(await settings.locator('[data-suggestion-rule=fileOnly]').count(),0);
  await rules.first().locator('summary').click();
  await settings.locator('[data-suggestion-rule=crossApp]').uncheck();
  await settings.locator('#auto-display-gap').fill('7');
  await settings.locator('#auto-save-config').click();
  await settings.waitFor({state:'hidden',timeout:5000});
  const config=await page.evaluate(async()=>(await(await fetch('/api/auto/status')).json()).config);
  assert.equal(config.suggestionRules.crossApp,false);
  assert.equal(config.displayGapMinutes,7);
  assert.equal(config.suggestionRules.autoMedium,true);
  let includeMedium=false;
  // Simulated host and clock, without enabling the real system observer.
  await page.route('**/api/auto/status',async route=>{
   const response=await route.fetch(),json=await response.json();
   Object.assign(json.config,{enabled:true,activity:true,idleMinutes:5});
   json.config.suggestionRules.autoStrong=true;
   json.config.suggestionRules.autoMedium=includeMedium;
   await route.fulfill({response,json});
  });
  evidence.push({...evidence[0],id:'after-opt-in',bucketStart:base+720*60});
  // Fake only the clock/collector handoff. PUT still goes to the real timeline
  // store so revision checks, undo and the window refresh run end to end.
  let minute=0,job;
  const due=[720,750,765];
  await page.route('**/api/auto/quarter',async route=>{
   const start=due[0],end=start+15;
   if(!due.length||minute<end+26)return route.fulfill({status:204});
   if(route.request().method()==='GET'){
    const live=await (await route.fetch({url:new URL('/api/state',route.request().url()).href})).json();
    job={start,end,nowEnd:minute,date:day,revision:live.revision,configRevision:'v1',projectIds:['a','b','c'],
     day:live.state.timelineDays[day],rules:{autoStrong:true,autoMedium:includeMedium},evidence};
    return route.fulfill({json:job});
   }
   const {additions,revision}=route.request().postDataJSON();
   assert.equal(revision,job.revision);
   due.shift();
   if(!additions.length)return route.fulfill({status:204});
   const blocks=[...job.day.blocks,...additions.map(({start,end,projectId})=>({start,end,projectId,id:crypto.randomUUID()}))];
   const response=await route.fetch({url:new URL('/api/auto/timeline',route.request().url()).href,
    postData:JSON.stringify({date:day,revision,blocks,apply:true})});
   await route.fulfill({response});
  });
  const refreshAt=async time=>{
   const [hour,min]=time.split(':').map(Number);
   minute=hour*60+min;
   await page.clock.setFixedTime(new Date('2026-12-10T'+time+':00+08:00'));
   await page.locator('#auto-refresh').evaluate(el=>el.onclick());
  };
  const total=async()=>(await readDay()).applied.reduce((n,b)=>n+b.end-b.start,0);
  await refreshAt('12:00');
  await refreshAt('12:40');
  assert.equal(await total(),12);
  await refreshAt('12:41');
  assert.equal(await total(),19);
  await page.locator('#undo-action').click();
  await page.waitForFunction(()=>document.querySelector('#dt-selected-total')?.textContent.includes('12'));
  await refreshAt('12:42');
  assert.equal(await total(),12);
  {
  // Two isolated one-minute suggestions share one rail and never fill the gap.
  const oneMinute=Array.from('-----------a--a',id=>id==='a'?60:0);
  evidence.splice(0,evidence.length,{...evidence[0],id:'short',seconds:120,minuteSeconds:oneMinute,cellSeconds:[0,0,120],attribution:{journal:120},bucketStart:base+600*60});
  await refreshAt('12:43');
  const short=page.locator('.dt-suggestion[data-start="600"]');
  await short.hover();
  assert.equal(await short.locator('.dt-bands i strong').innerText(),'2分');
  await point(short,.55,.86);await quickReview();
  await panel.waitFor();
  assert.equal(await panel.locator('.dt-minute-rail').count(),1);
  const pieces=panel.locator('.dt-minute-rail button');
  assert.equal(await pieces.count(),2);
  await pieces.last().click();
  assert.equal(await panel.locator('[aria-label="开始时间"]').inputValue(),'10:14');
  assert(await alignedRows());
  const h=panel.locator('.dt-minute-draft span').first(),handleBox=await h.boundingBox();
  const px=(await panel.locator('.dt-minute-rail').boundingBox()).width/15;
  await page.mouse.move(handleBox.x+3,handleBox.y+10);
  await page.mouse.down();await page.mouse.move(handleBox.x+3-px,handleBox.y+10,{steps:3});await page.mouse.up();
  assert.equal(await panel.locator('[aria-label="开始时间"]').inputValue(),'10:13');
  assert.equal(await panel.locator('.dt-minute-line:visible time').innerText(),'10:13–10:15');
  if(process.env.JOURNAL_UI_SHOTS){
   for(const scheme of ['light','dark']){
    await page.emulateMedia({colorScheme:scheme});
    await panel.screenshot({path:path.join(process.env.JOURNAL_UI_SHOTS,'minute-short-'+scheme+'.png')});
   }
  }
  await panel.locator('.dt-minute-edit:visible').click();
  assert.equal(await panel.locator('.dt-minute-line:visible time').innerText(),'10:14–10:15');
  await page.keyboard.press('Escape');
  assert.equal(await total(),12);
  }
  // Explicit opt-in is prospective. A legacy majority is never auto-recorded.
  includeMedium=true;
  evidence.splice(0,evidence.length,{date:day,deviceId:'one',deviceName:'Mac',kind:'activity',app:'ChatGPT',id:'medium',
   bucketStart:base+750*60,seconds:60,minuteSeconds:[60,...Array(14).fill(0)],cellSeconds:[60,0,0],visionClues:[part('a'),{},{}]},
   {date:day,deviceId:'one',deviceName:'Mac',kind:'activity',app:'Code',id:'old-medium',bucketStart:base+765*60,seconds:300,visionClues:[part('aab'),{},{}]});
  await refreshAt('12:44');
  await refreshAt('13:10');
  assert.equal(await total(),12);
  await page.locator('[data-page="projects"]').first().click();
  minute=791;
  await page.evaluate(async()=>{
   const dialog=document.createElement('dialog');
   document.body.append(dialog);dialog.showModal();
   await window.journalRunQuarter();
   dialog.close();dialog.remove();
  });
  assert.equal(due[0],750,'writing during editing');
  await page.evaluate(()=>window.journalRunQuarter());
  await page.locator('#auto-entry').click();
  assert.equal(await total(),13);
  await refreshAt('13:26');
  assert.equal(due.length,0);
  assert.equal(await total(),13);
  assert.deepEqual(errors,[]);
  console.log('PASS guide, quarter overview/detail hit testing, exact rail clicks, aligned headers and controls, full-day adoption and undo, legend spans, light/dark and keyboard');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
