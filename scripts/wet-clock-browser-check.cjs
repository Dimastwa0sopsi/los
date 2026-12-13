'use strict';
// Optional five-real-minute test of the actual Game/WebGL clothing timer.
// Unlike the fast visual suite this never replaces Date.now().
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright-core');
const chrome = [process.env.CHROME_BIN, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/tmp/chromium']
  .find(p => p && fs.existsSync(p));
if (!chrome) throw Error('Chromium is required: set CHROME_BIN');
const waitUntil = async time => {
  const delay = time - Date.now();
  if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
};
const checkClothing = (parts, isWet) => {
  for (const key of ['top','bottom']) {
    assert(parts[key].total > 0);
    assert.equal(parts[key].wet, isWet ? parts[key].total : 0, `${key} material`);
  }
};
(async () => {
  const {createServer} = await import('vite');
  const server = await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:0,hmr:false,watch:{ignored:['**']}},logLevel:'error'});
  let browser;
  try {
    await server.listen();
    const port = server.httpServer.address().port;
    browser = await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const page = await browser.newPage({viewport:{width:800,height:500}}), errors=[];
    page.on('pageerror', e=>errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${port}/scripts/world-visual-browser/`,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.worldFixture,null,{timeout:120000});
    const call=(name,...args)=>page.evaluate(([n,a])=>window.worldFixture[n](...a),[name,args]);
    await call('setup','m');
    const wet = await call('wet');
    assert.equal(wet.flags,3);
    assert(wet.until-wet.recordedAt>=299000 && wet.until-wet.recordedAt<=300000);
    checkClothing(wet.local,true); checkClothing(wet.remote,true);
    console.log('Одежда намокла. Жду почти пять реальных минут, часы не подменяются.');
    await waitUntil(wet.until-10000);
    const near = await call('wetClockTick');
    assert(near.now < wet.until, 'the pre-expiry check must run before the deadline');
    assert.equal(near.flags,3); checkClothing(near.local,true); checkClothing(near.remote,true);
    console.log('✓ за несколько секунд до окончания одежда всё ещё мокрая у обоих персонажей');
    await waitUntil(wet.until+1000);
    const after = await call('wetClockTick');
    assert(after.now>=wet.until); assert.equal(after.flags,0);
    checkClothing(after.local,false); checkClothing(after.remote,false);
    assert.deepEqual(errors,[]);
    console.log(`✓ после ${Math.round((after.now-wet.recordedAt)/1000)} реальных секунд одежда высохла без подмены часов`);
  } finally {if(browser)await browser.close(); await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
