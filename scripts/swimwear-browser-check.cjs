'use strict';
// Actual Game + WebGL in a disposable Chromium session. Camera and poses are
// staged for repeatability; the mobile viewport is emulated, not a real phone.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const chrome=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/tmp/chromium']
  .find(p=>p&&fs.existsSync(p));
if(!chrome)throw Error('Chromium is required: set CHROME_BIN');
const out=process.env.VISUAL_OUT||'.check/swimwear-visual';fs.mkdirSync(out,{recursive:true});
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
    await page.evaluate(()=>window.worldFixture.setup('f'));
    const outfit=await page.evaluate(()=>window.worldFixture.boothToSwim());
    assert.deepEqual(outfit.outfit,{top:'swim',bottom:'swim',shoes:'@barefoot'});
    for(const [name,angle,pose,minTop,minBottom] of [
      ['front',0,'idle',500,500],['side',Math.PI/2,'idle',60,60],['back',Math.PI,'idle',100,500],
      ['walk',Math.PI/4,'walk',300,100],['swim',Math.PI/4,'swim',50,100],
    ]){
      const result=await page.evaluate(args=>window.worldFixture.swimwearView(...args),[angle,pose,2.8]);
      assert(result.top.meshes>0 && result.bottom.meshes>0,`${name}: missing garment mesh`);
      assert(result.top.visiblePixels>minTop && result.bottom.visiblePixels>minBottom,`${name}: garment did not render`);
      await page.screenshot({path:path.join(out,name+'.png')});
      console.log(`✓ female Game/WebGL ${name}: top ${result.top.visiblePixels}, bottom ${result.bottom.visiblePixels} pixels`);
    }
    const water=await page.evaluate(()=>window.worldFixture.swimwearWaterView());
    assert(water.depth>=.55 && water.pose==='swim' && water.flags===0 && water.visiblePixels>40,'player should swim in the river without wetting swimwear');
    await page.screenshot({path:path.join(out,'water.png')});
    // Skin tones are staged; colours use the Game method behind the existing
    // wardrobe palette. No new dedicated swimsuit colour UI has been added.
    for(const [name,skin,top,bottom] of [
      ['blue','#734320','#1d4ed8','#0891b2'],['white','#f5d3b3','#ffffff','#ffffff'],['dark','#e0ac69','#111827','#111827'],
    ]) {
      await page.evaluate(args=>window.worldFixture.swimwearColors(...args),[skin,top,bottom]);
      const result=await page.evaluate(()=>window.worldFixture.swimwearView(0,'idle',2.8));
      assert.equal(result.look.topColor,top);assert.equal(result.look.bottomColor,bottom);assert.equal(result.look.skin,skin);
      assert(result.top.visiblePixels>300 && result.bottom.visiblePixels>300,`${name}: fabric is not visible`);
      await page.screenshot({path:path.join(out,'color-'+name+'.png')});
      console.log(`✓ female Game/WebGL ${name}: ${result.top.visiblePixels}/${result.bottom.visiblePixels} pixels`);
    }
    const accessories=await page.evaluate(()=>window.worldFixture.swimwearAccessories());
    assert.equal(accessories.look.acc,'cat_ears');assert(accessories.look.wings && accessories.visiblePixels>100,'accessories should remain visible');
    await page.screenshot({path:path.join(out,'accessories.png')});
    const longHair=await page.evaluate(()=>window.worldFixture.swimwearAccessories('long','#db2777'));
    assert.equal(longHair.look.hair,'long');assert.equal(longHair.look.hairColor,'#db2777');
    assert.equal(longHair.look.acc,'cat_ears');assert(longHair.look.wings && longHair.visiblePixels>100,'long hair and accessories should remain visible');
    await page.screenshot({path:path.join(out,'accessories-long.png')});
    const restored=await page.evaluate(()=>window.worldFixture.boothRestore());
    assert.notEqual(restored.top,'swim');assert.notEqual(restored.bottom,'swim');
    assert.deepEqual(errors,[]);await page.close();

    const mobile=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true}),mobileErrors=[];
    mobile.on('pageerror',e=>mobileErrors.push(String(e)));mobile.on('console',m=>{if(m.type()==='error')mobileErrors.push(m.text());});
    await mobile.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/world-visual-browser/?fixtureSeed=321`,{waitUntil:'domcontentloaded'});
    await mobile.waitForFunction(()=>!!window.worldFixture,null,{timeout:120000});
    await mobile.evaluate(()=>window.worldFixture.setup('f'));await mobile.evaluate(()=>window.worldFixture.boothToSwim());
    const phone=await mobile.evaluate(()=>window.worldFixture.swimwearView(0,'idle',2.8));
    assert(phone.top.visiblePixels>80 && phone.bottom.visiblePixels>80,'swimwear missing at emulated phone resolution');
    await mobile.screenshot({path:path.join(out,'mobile.png')});assert.deepEqual(mobileErrors,[]);
    console.log('✓ actual booth and Game renderer, appearance variants and emulated mobile viewport (not a physical phone)');
  }finally{if(browser)await browser.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
