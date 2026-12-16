'use strict';
// Staged real Game/WebGL: verify the restored textured facades and both halls.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright-core');
const chrome=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/tmp/chromium'].find(p=>p&&fs.existsSync(p));
if(!chrome)throw Error('Chromium is required: set CHROME_BIN');
(async()=>{
  const {createServer}=await import('vite');
  const server=await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:0,hmr:false,watch:{ignored:['**']}},logLevel:'error'});
  let browser;
  try{
    await server.listen();browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const page=await browser.newPage({viewport:{width:1100,height:740}}), errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/world-visual-browser/?fixtureSeed=321`,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.worldFixture,null,{timeout:150000});
    const view=(method,...args)=>page.evaluate(([method,args])=>window.worldFixture[method](...args),[method,args]);
    const out='.check/residential-browser';fs.mkdirSync(out,{recursive:true});
    for(const kind of ['apartment','comfort']){
      const r=await view('windowView',kind,12,0);assert(r.facades>0 && r.pixels>500,`${kind}: textured facade is not visible`);
      await page.screenshot({path:`${out}/${kind}.png`,timeout:120000});
    }
    for(const [name,luxury,floor] of [['hall',false,0],['stairs',false,1],['hall-lux',true,0]]){
      const r=await view('hallView',luxury,floor);assert.equal(r.comfort,luxury);assert(r.acts>=10);
      await page.screenshot({path:`${out}/${name}.png`,timeout:120000});
    }
    assert.deepEqual(errors,[]);console.log('✓ real WebGL: 2D apartment/comfort facades and three-storey standard/luxury halls');
  }finally{if(browser)await browser.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
