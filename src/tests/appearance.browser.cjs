const {chromium}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict'),{spawn}=require('child_process');
(async()=>{const temp=fs.mkdtempSync(path.join(os.tmpdir(),'journal-ranking-browser-')),data=path.join(temp,'data'),local=path.join(temp,'local');fs.mkdirSync(data);fs.mkdirSync(local);const server=spawn(process.env.JOURNAL_CORE,['--ui-only','--no-open','--data-dir',data,'--auto-home',local],{stdio:'ignore'});let browser;try{
 const sf=path.join(os.tmpdir(),'project-journal-'+crypto.createHash('sha256').update(data).digest('hex').slice(0,24)+'.json');for(let i=0;!fs.existsSync(sf)&&i<100;i++)await new Promise(r=>setTimeout(r,100));const session=JSON.parse(fs.readFileSync(sf));browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1360,height:940},timezoneId:'Asia/Shanghai'}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(platform=>{const mac=platform==='mac';window.journalMacHost=mac;window.journalWindowsHost=!mac;addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.add(mac?'native-mac':'native-windows');const link=document.createElement('link');link.rel='stylesheet';link.href=mac?'macos.css':'windows.css';document.head.append(link)})},process.env.JOURNAL_PLATFORM||'mac');
 await page.goto(session.url+'/?token='+session.token);await page.waitForFunction(()=>window.journalViewReady);
 await page.evaluate(async()=>{const d=await(await fetch('/api/state')).json();d.state.projects=[{id:'research',name:'方向探索',group:'科研',color:'#7b9f9b',note:'## 本周推进\n整理研究思路，核对实验结果。',deadlines:[{id:'draft',name:'完成初稿',date:'2026-11-04',priority:'高',done:false,note:'先整理关键结论'}]}];d.state.entries=[];await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:d.revision,state:d.state})})});
 const date='2026-11-01',base=Date.parse(date+'T00:00:00+08:00')/1000;fs.mkdirSync(path.join(data,'activity'),{recursive:true});
 for(const [device,rows]of [['mac',[['ChatGPT',960,600],['Typora',960,300],['ChatGPT',975,300],['Word',990,900],['微信',1020,900]]],['win',[['ChatGPT.exe',960,480]]]]){const evidence={};rows.forEach(([app,at,seconds],i)=>{const id=device+'/'+i;evidence[id]={id,date,projectId:'research',kind:'activity',app,name:app,bucketStart:base+at*60,seconds,stamp:String(seconds),at:new Date((base+at*60)*1000).toISOString()}});fs.writeFileSync(path.join(data,'activity',device+'.json'),JSON.stringify({version:1,deviceId:device,deviceName:device==='mac'?'Mac':'Windows',evidence}))}
 await page.reload();await page.waitForFunction(()=>window.journalViewReady);await page.locator('#auto-entry').click();await page.locator('#dt-date').fill(date);await page.locator('#dt-date').dispatchEvent('change');await page.locator('.dt-app-run').first().waitFor();
 const original=await page.evaluate(async()=>(await(await fetch('/api/state')).json()).state);
 // The timeline, review filters and project badges share the same control palette.
 const controls=await page.evaluate(()=>{
  const saved=JournalAppearance.get(),button=document.querySelector('#dt-full-day');
  const probe=document.createElement('span');document.body.append(probe);
  const sample=choice=>{
   JournalAppearance.apply(choice,{cache:false});
   probe.style.color='var(--green)';
   const fills=['rest','hover','selected'].map(state=>{
    probe.style.backgroundColor='var(--control-'+state+')';
    return getComputedStyle(probe).backgroundColor;
   });
   return {ink:getComputedStyle(button).color,accent:getComputedStyle(probe).color,fills};
  };
  try{
   return ['light','dark'].map(scheme=>{
    const fern=sample({scheme,accent:'fern'});
    const variants=['slate','iris','clay','sand','rose','macaron','custom'].map(accent=>sample({scheme,accent,hue:215}));
    variants.push(sample({scheme,accent:'fern',colors:{fern:{[scheme]:{accent:'#956ea1'}}}}));
    return {fern,variants};
   });
  }finally{probe.remove();JournalAppearance.apply(saved,{cache:false})}
 });
 for(const {fern,variants} of controls)for(const variant of variants){
  assert.equal(variant.ink,variant.accent);
  assert.equal(new Set(variant.fills).size,3);
  variant.fills.forEach((fill,index)=>assert.notEqual(fill,fern.fills[index]));
 }
 await page.locator('.sidebar-more>summary').click();await page.locator('[data-page="settings"]').first().click();
 for(const scheme of ['light','dark'])for(const accent of ['fern','slate','iris','clay','sand','rose','macaron']){
  await page.locator(`[data-scheme="${scheme}"][role="radio"]`).click();await page.locator(`[data-accent="${accent}"][role="radio"]`).click();
  assert.equal(await page.locator('html').getAttribute('data-scheme'),scheme);assert.equal(await page.locator('html').getAttribute('data-accent'),accent);if(accent!=='fern')assert.equal(await page.locator('button.primary').first().evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
  if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/${scheme}-${accent}.png`});
 }
 if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS){const saved=await page.evaluate(()=>JournalAppearance.get());await page.locator('[data-page="projects"]').click();await page.locator('[data-select-project="research"]').click();await page.evaluate(()=>JournalAppearance.apply({scheme:'light',accent:'fern'}));const statusColor=await page.locator('#project-deadline-panel .deadline-state b').evaluate(el=>getComputedStyle(el).color);for(const scheme of ['light','dark'])for(const accent of ['fern','slate','iris','clay','sand','rose','macaron']){await page.evaluate(value=>JournalAppearance.apply(value),{scheme,accent});if(scheme==='light')assert.equal(await page.locator('#project-deadline-panel .deadline-state b').evaluate(el=>getComputedStyle(el).color),statusColor);await page.screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/${scheme}-${accent}-project.png`})}await page.evaluate(value=>JournalAppearance.apply(value),saved);await page.locator('[data-page="settings"]').first().evaluate(el=>el.click())}
 await page.locator('[data-page="review"]').first().click();await page.evaluate(()=>JournalAppearance.apply({scheme:'light',accent:'slate'}));
 for(const selector of ['.workspace-nav','#page-review>.toolbar>.segmented','.period-stepper','#period-today']){const rgb=await page.locator(selector).first().evaluate(el=>getComputedStyle(el).backgroundColor);const [r,g,b]=rgb.match(/[\d.]+/g).map(Number);assert(b>g&&g>=r,`${selector} still cyan: ${rgb}`)}
 const numberColor=await page.locator('.primary-stat strong').first().evaluate(el=>getComputedStyle(el).color);
 const expectedNumber=await page.evaluate(()=>{const el=document.createElement('span');el.style.color=JournalAppearance.numberInk(JournalAppearance.get());document.body.append(el);const color=getComputedStyle(el).color;el.remove();return color});assert.equal(numberColor,expectedNumber);
 if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/blue-review-controls.png`});
 for(const scheme of ['light','dark'])for(const accent of ['fern','slate','iris','clay','sand','rose','macaron']){await page.evaluate(choice=>JournalAppearance.apply(choice),{scheme,accent});const values=await page.locator('.primary-stat strong').first().evaluate(el=>({actual:getComputedStyle(el).color,green:getComputedStyle(document.documentElement).getPropertyValue('--green')}));if(accent==='fern'){const expected=await page.evaluate(()=>{const el=document.createElement('span');el.style.color='var(--green)';document.body.append(el);const c=getComputedStyle(el).color;el.remove();return c});assert.equal(values.actual,expected)}if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/numbers-${scheme}-${accent}.png`})}

 await page.locator('[data-page="settings"]').first().evaluate(el=>el.click());
 const paletteSnapshot=()=>page.evaluate(()=>{const style=getComputedStyle(document.documentElement),keys=[...Object.keys(JournalThemeColors),'--accent-solid','--green','--paper','--panel','--ink','--muted','--line','--editor-bg',...Array.from({length:6},(_,i)=>'--l'+i)];return Object.fromEntries(keys.map(key=>[key,style.getPropertyValue(key)]))});
 for(const accent of ['rose','macaron']){await page.locator(`[data-accent="${accent}"][role="radio"]`).click();await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);assert.equal(await page.evaluate(()=>JournalAppearance.get().accent),accent)}
 const choice=await page.evaluate(()=>JournalAppearance.get());for(const scheme of ['light','dark']){await page.evaluate(scheme=>JournalAppearance.apply({scheme,accent:'fern'}),scheme);const reference=await paletteSnapshot();await page.evaluate(scheme=>JournalAppearance.apply({scheme,accent:'custom',hue:148}),scheme);assert.deepEqual(await paletteSnapshot(),reference);for(const accent of ['slate','iris','clay','sand','rose','macaron']){await page.evaluate(({scheme,accent})=>JournalAppearance.apply({scheme,accent}),{scheme,accent});const actual=await paletteSnapshot(),expected=await page.evaluate(({scheme,accent})=>JournalAppearance.manualDefaults({scheme,accent}),{scheme,accent});assert.equal(actual['--panel'],expected.panel);assert.equal(actual['--green'],expected.accent);for(let i=0;i<6;i++)assert.equal(actual['--l'+i],expected['heat'+i])}}await page.evaluate(choice=>JournalAppearance.apply(choice),choice);
 await page.locator('[data-accent="custom"][role="radio"]').click();assert(await page.locator('.appearance-custom-hue').isVisible());await page.locator('#theme-hue-value').fill('203');assert.equal(await page.locator('#theme-hue-range').inputValue(),'203');assert.equal(await page.evaluate(()=>JournalAppearance.get().hue),203);assert(await page.evaluate(()=>JournalAppearance.launchColor(220,232,211).startsWith('hsl('+(document.documentElement.dataset.scheme==='dark'?203:Math.round(JournalAppearance.rotateHue(JournalAppearance.parse('#dce8d3').h,203)))+' ')));
 await page.locator('#theme-hue-range').focus();await page.keyboard.press('Home');assert.equal(await page.evaluate(()=>JournalAppearance.get().hue),0);await page.keyboard.press('End');assert.equal(await page.evaluate(()=>JournalAppearance.get().hue),359);await page.keyboard.press('ArrowLeft');assert.equal(await page.evaluate(()=>JournalAppearance.get().hue),358);
 await page.locator('#theme-hue-value').fill('203');await page.locator('[data-scheme="light"][role="radio"]').click();if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/custom-light.png`});await page.locator('[data-scheme="dark"][role="radio"]').click();await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);assert.equal(await page.evaluate(()=>JournalAppearance.get().accent),'custom');assert.equal(await page.evaluate(()=>JournalAppearance.get().hue),203);assert.equal(await page.locator('#theme-hue-value').inputValue(),'203');if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/custom-dark.png`});await page.locator('[data-accent="fern"][role="radio"]').click();assert(!await page.locator('.appearance-custom-hue').isVisible());await page.locator('[data-accent="custom"][role="radio"]').click();assert.equal(await page.locator('#theme-hue-value').inputValue(),'203');
 await page.locator('[data-scheme="system"][role="radio"]').click();await page.emulateMedia({colorScheme:'light'});await page.waitForTimeout(80);assert.equal(await page.locator('html').getAttribute('data-scheme'),'light');await page.emulateMedia({colorScheme:'dark'});await page.waitForTimeout(80);assert.equal(await page.locator('html').getAttribute('data-scheme'),'dark');
 await page.locator('[data-scheme="light"][role="radio"]').click();await page.emulateMedia({colorScheme:'dark'});await page.waitForTimeout(80);assert.equal(await page.locator('html').getAttribute('data-scheme'),'light');
 await page.locator('[data-accent="fern"][role="radio"]').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.locator('html').getAttribute('data-accent'),'slate');
 await page.locator('[data-scheme="dark"][role="radio"]').click();await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);assert.equal(await page.locator('html').getAttribute('data-scheme'),'dark');assert.equal(await page.locator('html').getAttribute('data-accent'),'slate');
 for(const target of ['review','projects','auto']){
  await page.locator(`[data-page="${target}"]`).first().click();if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/dark-${target}.png`});
 }
 await page.locator('#dt-date').fill(date);await page.locator('#dt-date').dispatchEvent('change');await page.locator('.dt-area-name').first().hover();await page.locator('.dt-activity-evidence-tip').waitFor();
 const metrics=page.locator('.dt-activity-evidence-tip .dt-report-metrics');assert(await metrics.evaluate(el=>Math.abs(el.lastElementChild.getBoundingClientRect().right-el.getBoundingClientRect().right)<1));
 if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/dark-report.png`});
 await page.locator('[data-page="settings"]').first().evaluate(el=>el.click());
 await page.locator('[data-scheme="light"][role="radio"]').click();await page.locator('[data-accent="slate"][role="radio"]').click();
 await page.locator('.appearance-palette-editor>summary').click();assert.equal(await page.locator('[data-color]').count(),18);
 const setHex=async(key,value)=>{await page.locator(`[data-hex="${key}"]`).fill(value);await page.locator(`[data-hex="${key}"]`).blur()};
 const rootColor=key=>page.evaluate(key=>getComputedStyle(document.documentElement).getPropertyValue(key).trim(),key);
 await setHex('panel','#f7f1e8');assert.equal(await rootColor('--panel'),'#f7f1e8');
 await setHex('focus','#112233');assert.equal(await rootColor('--tone-line-99ac91'),'#112233');
 await setHex('button','#ffdd99');await setHex('heat3','#ffdddd');assert.equal(await rootColor('--l3'),'#ffdddd');
 assert.equal(await page.locator('[data-color="button"]').inputValue(),'#ffdd99');
 assert.equal(await page.locator('button.primary').first().evaluate(el=>getComputedStyle(el).color),'rgb(31, 31, 31)');
 await page.locator('[data-scheme="dark"][role="radio"]').click();assert.notEqual(await rootColor('--panel'),'#f7f1e8');await setHex('panel','#222b36');
 await page.locator('[data-accent="fern"][role="radio"]').click();assert.notEqual(await rootColor('--panel'),'#222b36');
 await page.locator('[data-accent="slate"][role="radio"]').click();assert.equal(await rootColor('--panel'),'#222b36');
 await page.evaluate(()=>window.journalFlush());await page.reload();await page.waitForFunction(()=>window.journalViewReady);assert.equal(await rootColor('--panel'),'#222b36');
 await page.locator('.appearance-palette-editor>summary').click();
 if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.locator('#appearance-controls').screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/manual-dark.png`});
 await page.locator('[data-scheme="light"][role="radio"]').click();assert.equal(await rootColor('--panel'),'#f7f1e8');
 await page.locator('[data-reset-color="button"]').click();assert.notEqual(await rootColor('--accent-solid'),'#ffdd99');assert.equal(await rootColor('--panel'),'#f7f1e8');
 await page.locator('[data-hex="panel"]').fill('bad');await page.locator('[data-hex="panel"]').blur();assert.equal(await page.locator('[data-hex="panel"]').inputValue(),'#f7f1e8');
 if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.locator('#appearance-controls').screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/manual-light.png`});
 await page.locator('[data-reset-palette]').click();assert.notEqual(await rootColor('--panel'),'#f7f1e8');assert.equal(await page.evaluate(()=>JournalAppearance.get().colors.slate.dark.panel),'#222b36');
 await page.locator('[data-load-preset]').click();assert.equal(await rootColor('--panel'),'#fafaf6');assert.equal(await rootColor('--green'),'#315c46');
 await page.locator('[data-scheme="dark"][role="radio"]').click();const recommendedDark=await page.evaluate(()=>JournalManualColors.preset().dark);assert.equal(await rootColor('--panel'),recommendedDark.panel);assert.equal(await rootColor('--green'),recommendedDark.accent);
 if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.locator('#appearance-controls').screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/recommended-dark.png`});
 await page.locator('[data-scheme="light"][role="radio"]').click();
 if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS)await page.locator('#appearance-controls').screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/recommended-light.png`});
 if(process.env.JOURNAL_APPEARANCE_SCREENSHOTS){await page.locator('[data-page="projects"]').click();for(const scheme of ['light','dark']){await page.evaluate(scheme=>JournalAppearance.apply({...JournalAppearance.get(),scheme}),scheme);await page.screenshot({path:`${process.env.JOURNAL_APPEARANCE_SCREENSHOTS}/recommended-${scheme}-project.png`})}await page.locator('[data-page="settings"]').first().evaluate(el=>el.click())}
 await page.setViewportSize({width:580,height:940});assert(await page.locator('.palette-row').first().evaluate(el=>el.scrollWidth<=el.clientWidth));
 assert.deepEqual(await page.evaluate(async()=>(await(await fetch('/api/state')).json()).state),original);assert.deepEqual(errors,[]);
 console.log('PASS 14 preset palettes, system/manual mode, keyboard, reload, right-aligned metrics, unchanged records');
}finally{if(browser)await browser.close();server.kill();await new Promise(resolve=>server.once('exit',resolve))}})().catch(e=>{console.error(e);process.exit(1)});
