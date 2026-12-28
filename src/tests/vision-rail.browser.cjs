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
  await page.addInitScript(()=>{window.journalMacHost=true;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add('native-mac');const css=document.createElement('link');css.rel='stylesheet';css.href='macos.css';document.head.append(css)})});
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
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('#auto-entry').click();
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
  assert.match(await preview.innerText(),/09:00–09:30\s*可计入 30 分钟/);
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
  assert.equal(await tip.locator('.dt-match-row').count(),7);
  assert.match(await tip.locator('.dt-match-row').first().getAttribute('aria-label'),/09:00至09:30/);
  assert.match(await tip.locator('.is-unknown').innerText(),/09:32/);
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
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  await page.locator('#dt-visible-hours').evaluate(el=>{el.value='4';el.dispatchEvent(new Event('change'))});
  const combo=page.locator('.dt-suggestion.is-group').first();
  await combo.hover({position:{x:7,y:12}});
  const nBox=await combo.locator('.dt-suggestion-more').boundingBox(),plusBox=await combo.locator('[data-adopt-suggestion]').boundingBox();
  assert(plusBox.x-nBox.x-nBox.width>=5);
  assert(Math.abs(nBox.y+nBox.height/2-plusBox.y-plusBox.height/2)<1);
  await preview.waitFor();
  assert.match(await preview.innerText(),/可计入 10 分钟/);
  assert.equal(await preview.locator('[data-group-adopt]:visible').count(),2);
  await shot('combo');
  const quarter=await combo.boundingBox();
  await combo.hover({position:{x:quarter.width*.53,y:quarter.height/2}});
  assert.equal(await combo.locator('.dt-bands i:visible').count(),2);
  await shot('combo-parts');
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
  await more.click();
  const panel=page.locator('.dt-frame-tip');
  const checks=panel.locator('[data-frame-part]');
  await panel.waitFor();
  assert.equal(await checks.count(),2);
  await shot('details');
  await checks.first().uncheck();
  assert.match(await page.locator('#dt-selected-total').innerText(),/^5 *分/);
  assert.equal(await allocation.locator('div>span').innerText(),'项目 B');
  await page.waitForFunction(()=>document.querySelector('#dt-inline-save').textContent.includes('已保存'));
  await checks.first().check();
  assert.match(await page.locator('#dt-selected-total').innerText(),/^10 *分/);
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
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
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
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
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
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
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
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
  assert.match(await hover.innerText(),/09:05–09:10\s*探索 \/ 项目 B/);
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
  assert.match(await hover.innerText(),/09:00–09:15/);
  assert.match(await hover.innerText(),/09:05–09:10/);
  await merged.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>a.animationName==='dt-unfold').map(a=>a.finished)));
  await shot('quarter-split');
  await merged.hover({position:{x:rect.width*.55,y:rect.height*.65}});
  assert.match(await hover.innerText(),/09:30–09:45/);
  assert.match(await hover.innerText(),/10 分钟/);
  await single.hover();
  assert.equal(await dots.evaluate(el=>getComputedStyle(el).opacity),'1');
  assert.equal(await merged.locator('.dt-bands:visible').count(),0);
  await dots.click();await panel.waitFor();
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
  assert.equal(await cell.locator('.tr-exact i:visible').count(),3);
  assert.match(await page.locator('#time-review-tip .tr-quarter').innerText(),/项目 B\s*5 分钟/);
  if(process.env.JOURNAL_UI_SHOTS)await page.locator('.tr-paper').screenshot({scale:'css',path:path.join(process.env.JOURNAL_UI_SHOTS,'quarter-day.png')});
  const legend=page.locator('[data-tr-highlight=b]');
  await legend.hover();
  const original=cell.locator('.tr-exact [data-tr-project=b]');
  await original.waitFor();
  const cbox=await cell.boundingBox(),bBox=await original.boundingBox();
  assert(Math.abs(bBox.x-cbox.x-cbox.width/3)<1&&Math.abs(bBox.width-cbox.width/3)<1);
  assert.match(await page.locator('.tr-summary-total').innerText(),/0\.08/);
  if(process.env.JOURNAL_UI_SHOTS)await page.locator('.tr-paper').screenshot({scale:'css',path:path.join(process.env.JOURNAL_UI_SHOTS,'legend.png')});
  await page.mouse.move(0,0);
  await original.waitFor({state:'hidden'});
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
  await page.reload();await page.waitForFunction(()=>window.journalViewReady);
  await page.locator('#auto-entry').click();
  const old=page.locator('.dt-allocation[data-block=old1140]'),multi=page.locator('.dt-allocation.dt-combo');
  await page.locator('.dt-app-area').first().waitFor();
  await old.scrollIntoViewIfNeeded();
  await page.mouse.move(0,0);
  await old.hover({position:{x:9,y:25}});
  await hover.waitFor();
  assert.match(await hover.innerText(),/19:00–20:30\s*1 小时 25 分钟/);
  assert.match(await hover.innerText(),/19:00–20:25/);
  await shot('evening');
  const corner=async el=>{
   const r=await el.boundingBox(),c=await el.locator('[data-cancel-block]').boundingBox();
   assert(Math.abs(c.y-r.y+4)<1.5&&Math.abs(c.x+c.width-r.x-r.width-4)<1.5);
  };
  await corner(old);
  await multi.hover({position:{x:9,y:12}});
  await corner(multi);
  assert.match(await hover.innerText(),/17:45–18:15\s*25 分钟/);
  assert.match(await hover.innerText(),/17:50–18:10/);
  await shot('evening-combo');
  assert.equal((await readDay()).blocks[2].end,1225);
  assert.deepEqual(errors,[]);
  console.log('PASS guide, quarter overview/detail hit testing, exact rail clicks, aligned headers and controls, full-day adoption and undo, legend spans, light/dark and keyboard');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
