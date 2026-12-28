// Isolated layout probe; no application profile or server required.
const {chromium,webkit}=require(process.env.JOURNAL_PLAYWRIGHT_MODULE||'playwright');
const path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await(process.env.JOURNAL_BROWSER==='webkit'?webkit.launch():chromium.launch({channel:'msedge'}));
 try{
  const page=await browser.newPage({reducedMotion:'no-preference'});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.setContent('<style>.fold-content{padding:12px}.fold-content div{height:140px}</style><div id="page-projects"><details class="fold-panel"><summary>记录</summary><div class="fold-content"><div>内容</div></div></details><div id="project-list"></div></div>');
  const file=name=>path.join(__dirname,'../web',name);
  await page.addStyleTag({path:file('refined-motion.css')});
  await page.addStyleTag({content:':root{--motion-settle:cubic-bezier(.2,.78,.26,1)}'});
  await page.addScriptTag({path:file('refined-motion.js'),type:'module'});
  const panel=page.locator('details'),height=async()=>Math.round((await panel.boundingBox()).height);
  const closed=await height();
  await page.locator('summary').click();
  await page.waitForTimeout(270);
  assert.equal(await height(),closed+164);
  await page.locator('summary').click();
  await page.waitForTimeout(48);
  await page.locator('summary').click();
  await page.waitForTimeout(260);
  assert.equal(await height(),closed+164);
  await page.locator('summary').click();
  await page.waitForTimeout(260);
  assert.equal(await height(),closed);
  for(const reduced of [false,true]){
   await page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
   await page.waitForFunction(value=>matchMedia('(prefers-reduced-motion: reduce)').matches===value,reduced,{timeout:2000});
   const count=await page.locator('#project-list').evaluate(async el=>{
    const draw=ids=>el.innerHTML=ids.map(id=>'<div class="project-list-row"><button data-sort-id="'+id+'" data-select-project="'+id+'">'+id+'</button></div>').join('');
    draw(['a','b']);
    el.querySelector('button').click();
    draw(['b','a']);
    await Promise.resolve();
    return el.getAnimations({subtree:true}).length;
   });
   assert.equal(count,reduced?0:2);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS disclosure, reorder and reduced motion');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
