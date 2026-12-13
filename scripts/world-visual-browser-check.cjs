'use strict';
// Full WebGL Game fixture in desktop Chromium; not a substitute for a phone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');
const chrome = [process.env.CHROME_BIN, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/tmp/chromium']
  .find(p=>p && fs.existsSync(p));
if (!chrome) { console.error('Chromium is required: set CHROME_BIN to its executable'); process.exit(1); }
const out = process.env.VISUAL_OUT || '.check/world-visual';
fs.mkdirSync(out,{recursive:true});
const cloth = (parts, wet) => {
  for (const key of ['top','bottom']) {
    assert(parts[key].total>0, `missing ${key} mesh`);
    assert.equal(parts[key].wet,wet ? parts[key].total : 0, `${key} material`);
  }
};
(async()=>{
  const {createServer}=await import('vite');
  const server=await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:0,hmr:false,watch:{ignored:['**']}},logLevel:'error'});
  let browser;
  try {
    await server.listen();
    const port=server.httpServer.address().port;
    browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const page=await browser.newPage({viewport:{width:1200,height:760}});
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.goto(`http://127.0.0.1:${port}/scripts/world-visual-browser/`,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.worldFixture,null,{timeout:120000});
    const call=(name,...args)=>page.evaluate(([n,a])=>window.worldFixture[n](...a),[name,args]);
    const screenshot=name=>page.screenshot({path:path.join(out,name+'.png')});
    for (const gender of ['m','f']) {
      const dry=await call('setup',gender); assert.equal(dry.depth,0); cloth(dry.local,false); cloth(dry.remote,false);
      await screenshot(gender+'-dry');
      const shallow=await call('shallow'); assert(shallow.depth<.55); assert.equal(shallow.flags,0);
      const wet=await call('wet'); assert(wet.depth>=.55); assert.equal(wet.flags,3);
      assert(wet.until-wet.recordedAt>=299000 && wet.until-wet.recordedAt<=300000, 'wet timer must start at five minutes');
      assert(wet.visiblePixels>200,'wet material must visibly change the rendered characters');
      assert(wet.glossPixels>30,'the wet Phong specular term must produce a visible highlight');
      cloth(wet.local,true); cloth(wet.remote,true);
      await screenshot(gender+'-wet');
      const expired=await call('expire'); assert.equal(expired.flags,0); cloth(expired.local,false); cloth(expired.remote,false);
      const swimming=await call('boothToSwim');
      assert.deepEqual(swimming.outfit,{top:'swim',bottom:'swim',shoes:'@barefoot'}); assert.equal(swimming.inWater,0);
      await screenshot(gender+'-swim');
      const restored=await call('boothRestore'); assert.notEqual(restored.top,'swim'); assert.notEqual(restored.bottom,'swim');
      console.log(`✓ ${gender}: вода и кабинка, мокрая одежда локального/сетевого персонажей; пикселей с бликом: ${wet.glossPixels}`);
    }
    for(const id of ['dualtron_mini','dualtron_victor','dualtron_thunder','dualtron_x200']){
      const v=await call('scooter',id); assert(v.wheels>=2); await screenshot(id); console.log('✓ WebGL:',v.name);
    }
    for(const kind of ['cityhall','apartment','kiosk']){
      const v=await call('sign',kind);
      assert(v.found?.visible && v.found?.parentVisible && v.found?.visiblePixels>30,`sign is missing or occluded: ${kind}`);
      await screenshot('sign-'+kind); console.log('✓ WebGL:',v.name,'→',v.found.label);
    }
    assert.deepEqual(errors,[],'browser must not report JavaScript or WebGL errors');
    console.log('✓ настоящий Game/WebGL, генерация мира, кадры вывесок, самокатов и одежды без ошибок браузера');
  } finally { if(browser)await browser.close(); await server.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
