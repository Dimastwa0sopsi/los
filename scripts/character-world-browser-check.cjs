'use strict';
// Actual Game, world lighting and WebGL with a staged camera/pose. This is not
// a physical phone test; the separate fixture checks every style in isolation.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const chrome=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/tmp/chromium'].find(p=>p&&fs.existsSync(p));
if(!chrome)throw Error('Chromium is required: set CHROME_BIN');
const out=process.env.VISUAL_OUT||'.check/character-world';fs.mkdirSync(out,{recursive:true});
(async()=>{
  const {createServer}=await import('vite');
  const server=await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:0,hmr:false,watch:{ignored:['**']}},logLevel:'error'});
  let browser;
  try{
    await server.listen();
    browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const page=await browser.newPage({viewport:{width:1000,height:800}}),errors=[];
    page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/world-visual-browser/?fixtureSeed=321`,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.worldFixture,null,{timeout:120000});
    const view=args=>page.evaluate(args=>window.worldFixture.characterView(...args),args);
    for(const [gender,hair] of [['f','long'],['m','short']]) for(const hour of [12,19,1]) {
      const result=await view([gender,hair,0,hour,{},'idle']);
      assert(result.hairPixels>50,`${gender}/${hour}: hair is not visible (${result.hairPixels})`);
      assert(result.facePixels>20,`${gender}/${hour}: face is not visible (${result.facePixels})`);
      await page.screenshot({path:path.join(out,`${gender}-${hour}.png`)});
    }
    for(const [gender,hair] of [['f','braid'],['m','side']]) for(const pose of ['walk','run']) {
      const result=await view([gender,hair,.3,12,{},pose]);
      assert(result.hairPixels>50 && result.facePixels>20,`${gender}/${pose}: appearance missing`);
      await page.screenshot({path:path.join(out,`${gender}-${pose}.png`)});
    }
    for(const acc of ['cat_ears','crown','halo','cap','los_cap','phones']) {
      const r=await view(['f','long',0,12,{acc},'idle']);
      assert(r.accessoryPixels>10,`${acc}: head accessory not visible in Game (${r.accessoryPixels})`);
    }
    assert.deepEqual(errors,[]);
    console.log('✓ actual Game/WebGL: both genders, day/evening/night, moving poses and six head accessories');
  }finally{if(browser)await browser.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
