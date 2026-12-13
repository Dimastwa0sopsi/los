'use strict';
// Capture named viewpoints from the real generated world in headless WebGL.
// These frames are for human inspection, not proof of physical-phone quality.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright-core');
const chrome=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/tmp/chromium']
  .find(p=>p&&fs.existsSync(p));
if(!chrome)throw Error('Chromium is required: set CHROME_BIN');
const out=process.env.VISUAL_OUT||'.check/beach-visual';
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
    for(const view of ['shore','pier','sports','lifeguard','cabin','market','road','promenade','umbrellas']){
      const info=await page.evaluate(name=>window.worldFixture.beachView(name),view);
      assert.equal(info.kind,view);
      await page.screenshot({path:path.join(out,view+'.png')});
      console.log('✓ пляж/WebGL:',view,JSON.stringify(info.from),'→',JSON.stringify(info.to));
    }
    assert.deepEqual(errors,[]);
    console.log('✓ снимки реального мира получены; изображения требуют визуального осмотра');
  }finally{if(browser)await browser.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
