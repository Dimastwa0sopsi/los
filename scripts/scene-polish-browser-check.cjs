'use strict';
// Real Game/WebGL views of the earlier beach, vehicle and casino polish.
// Cameras, time of day and placements are staged; this is not a phone test.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const chrome=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/tmp/chromium']
  .find(p=>p&&fs.existsSync(p));
if(!chrome)throw Error('Chromium is required: set CHROME_BIN');
const out=process.env.VISUAL_OUT||'.check/scene-polish';fs.mkdirSync(out,{recursive:true});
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
    for(const surface of ['road','parking']) {
      const result=await page.evaluate(s=>window.worldFixture.polishNeonView(s),surface);
      await page.screenshot({path:path.join(out,`neon-${surface}.png`)});
      console.log(`✓ Game/WebGL ${surface}: neon delta ${result.visiblePixels} pixels at y=${result.vehicleY}+${result.neonY}`);
      assert(result.visiblePixels>100,`vehicle underglow is hidden by the ${surface} surface`);
    }
    const street=await page.evaluate(()=>window.worldFixture.polishStreetSlotView());
    await page.screenshot({path:path.join(out,'slot-street.png')});
    assert(street.visiblePixels>10 && street.symbolPixels>30 && street.sevenPixels>20 && street.starPixels>10,
      `street slot sign or coloured glyphs are not visible: ${JSON.stringify(street)}`);
    assert(street.prompt?.includes('Игровой автомат'));assert.deepEqual(street.panel,{type:'svc',kind:'slot'});
    const casino=await page.evaluate(()=>window.worldFixture.polishCasinoSlotView());
    await page.screenshot({path:path.join(out,'slot-casino.png')});
    assert(casino.visiblePixels>10 && casino.symbolPixels>30 && casino.sevenPixels>20 && casino.starPixels>10,
      `casino slot sign or coloured glyphs are not visible: ${JSON.stringify(casino)}`);
    assert(casino.results.length>=2);
    for(const a of casino.results) {
      assert(a.displacement<.01,`slot interaction blocked: ${JSON.stringify(a)}`);
      assert(a.prompt?.includes('игровой автомат'));assert.deepEqual(a.panel,{type:'svc',kind:'slot'});
    }
    assert.deepEqual(errors,[]);
    console.log(`✓ Game/WebGL street and ${casino.results.length} casino slots: reachable menus, coloured glyph pixels ${street.sevenPixels}/${street.starPixels} and ${casino.sevenPixels}/${casino.starPixels}`);
    console.log('✓ real Game/WebGL with staged viewpoints; images still need human review');
  }finally{if(browser)await browser.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
