'use strict';
/* Actual Game and React panels in Chromium/WebGL. Venue and truck placement are
 * deterministic teleports: this test does not simulate driving the route. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright-core');
const chrome = [process.env.CHROME_BIN, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/tmp/chromium']
  .find(p => p && fs.existsSync(p));
if (!chrome) { console.error('Chromium is required: set CHROME_BIN'); process.exit(1); }
(async () => {
  const {createServer} = await import('vite');
  const server = await createServer({configFile:'vite.config.ts', server:{host:'0.0.0.0', port:0, hmr:false, watch:{ignored:['**']}}, logLevel:'error'});
  let browser;
  try {
    await server.listen();
    const port=server.httpServer.address().port;
    browser=await chromium.launch({executablePath:chrome, headless:true, args:['--no-sandbox','--use-angle=swiftshader']});
    const context=await browser.newContext({viewport:{width:1000,height:700}, deviceScaleFactor:1, hasTouch:true});
    const page=await context.newPage(), errors=[];
    page.on('pageerror', error=>errors.push(String(error)));
    page.on('console', msg=>{if(msg.type()==='error')errors.push(msg.text());});
    await page.goto(`http://127.0.0.1:${port}/scripts/kiosk-browser/`,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.kioskFixture,null,{timeout:120000});
    const call=(name,...args)=>page.evaluate(([name,args])=>window.kioskFixture[name](...args),[name,args]);
    const details=await call('details');
    assert(details.price>0 && details.money>=details.price+1200);
    assert.match(await call('openKiosk'),/Ларёк/);
    await page.getByRole('button',{name:'Купить ларёк'}).click();
    await page.getByText(/Склад: 0 \/ 1000/).waitFor();
    let state=await call('snapshot');
    assert.equal(state.money,details.money-details.price);
    assert.equal(state.logistics.stock,0);
    const quantity=page.getByLabel('Количество для закупки');
    await quantity.fill('1001');
    assert(await page.getByRole('button',{name:/^Заказать/}).isDisabled());
    await quantity.fill('100');
    await page.getByRole('button',{name:/^Заказать 100 шт/}).click();
    await page.getByText('Ожидает доставки: 100 шт.',{exact:false}).waitFor();
    state=await call('snapshot');
    assert.equal(state.money,details.money-details.price-1000);
    assert.equal(state.logistics.pending.qty,100);
    await page.getByRole('button',{name:'Закрыть'}).click();
    assert.match(await call('dispatcher'),/Диспетчер/);
    await page.getByText('Для управления фурой нужна водительская лицензия из мэрии.').waitFor();
    await page.getByRole('button',{name:'Устроиться дальнобойщиком'}).click();
    const supply=page.locator('.lg-row.wrap').filter({hasText:'Товары для бизнеса · 100 шт.'});
    await supply.getByRole('button',{name:'Взять'}).waitFor();
    await call('grantDriver');
    await supply.getByRole('button',{name:'Взять'}).click();
    assert.equal((await call('board')).stage,'drive');
    state=await call('deliver');
    assert.equal(state.stage,'return');
    assert.equal(state.logistics.stock,100);
    assert.equal(state.logistics.pending,undefined);
    assert(state.money>details.money-details.price-1200,'driver received a payout');
    assert.equal((await call('snapshot')).logistics.stock,100);
    await call('openKiosk');
    await page.getByText(/Склад: 100 \/ 1000/).waitFor();
    const row=page.locator('.lg-modal .lg-row').filter({hasText:details.itemName});
    const previous=await call('snapshot');
    await row.getByRole('button',{name:'$'+details.itemPrice,exact:true}).click();
    await page.getByText(/Склад: 99 \/ 1000/).waitFor();
    state=await call('snapshot');
    assert.equal(state.money,previous.money-details.itemPrice);
    assert.equal(state.register,previous.register+details.itemPrice);
    assert.equal(state.inventory[details.item]||0,(previous.inventory[details.item]||0)+1);
    assert.equal(state.logistics.stock,99);
    // Reload the full world and check the actual local save, at a phone-sized
    // emulated viewport. No physical phone or driven route is claimed.
    await page.setViewportSize({width:390,height:844});
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.kioskFixture,null,{timeout:120000});
    assert.equal((await call('snapshot')).logistics.stock,99);
    await call('openKiosk');
    const stock=page.getByText(/Склад: 99 \/ 1000/);
    await stock.waitFor();
    const modal=await page.locator('.lg-modal').boundingBox();
    assert(modal && modal.x>=-1 && modal.x+modal.width<=391,'kiosk panel fits portrait viewport');
    assert.deepEqual(errors,[]);
    console.log('✓ Chromium/WebGL: buy kiosk, stock order, dispatcher, truck entry, staged delivery, sale and full reload');
    console.log('⚠ venue/truck positions were staged; no physical phone or real road trip was tested');
  } finally {
    if(browser)await browser.close();
    await server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
