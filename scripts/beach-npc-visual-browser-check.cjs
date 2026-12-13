'use strict';
// Real Game and WebGL, with the swimmer advanced by deterministic pedestrian
// ticks. This is not a physical phone or a live multiplayer test.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright-core');
const chrome=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/tmp/chromium']
  .find(p=>p&&fs.existsSync(p));
if(!chrome)throw Error('Chromium is required: set CHROME_BIN');
const out=process.env.VISUAL_OUT||'.check/beach-npc-visual';
fs.mkdirSync(out,{recursive:true});
(async()=>{
  const {createServer}=await import('vite');
  const server=await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:0,hmr:false,watch:{ignored:['**']}},logLevel:'error'});
  let browser;
  try{
    await server.listen();
    browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const page=await browser.newPage({viewport:{width:1200,height:760}}),errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/world-visual-browser/`,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.worldFixture,null,{timeout:120000});
    for(const stage of ['day','night-water','night-shore']){
      const result=await page.evaluate(name=>window.worldFixture.beachNpcView(name),stage);
      if(stage==='day'){assert.equal(result.state,'swim');assert.equal(result.pose,'swim');assert(result.depth>=.55);}
      if(stage==='night-water'){assert.equal(result.state,'leave');assert.equal(result.pose,'swim');assert(result.depth>=.55);}
      if(stage==='night-shore'){assert.equal(result.state,'leave');assert.equal(result.pose,'walk');assert(result.depth<.55);}
      assert(result.visiblePixels>30,`swimmer is not visible in ${stage}: ${result.visiblePixels}`);
      await page.screenshot({path:path.join(out,stage+'.png')});
      console.log(`✓ Game/WebGL ${stage}: поза ${result.pose}, глубина ${result.depth.toFixed(2)}, видимых пикселей ${result.visiblePixels}`);
    }
    assert.deepEqual(errors,[],'browser errors');
    console.log('✓ визуальная проверка использует реальный игровой рендер и постановочные тики NPC');
  }finally{if(browser)await browser.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
