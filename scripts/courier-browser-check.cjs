'use strict';
/* Real Chromium checks for the courier UI plus WebGL snapshots. These use an
 * isolated fixture and emulated touch; they are not tests on a physical phone. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright-core');
const chrome=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/tmp/chromium'].find(p=>p&&fs.existsSync(p));
if(!chrome){console.error('Chromium is required: set CHROME_BIN');process.exit(1);}
(async()=>{
  const {createServer}=await import('vite');
  const server=await createServer({configFile:'vite.config.ts',server:{host:'0.0.0.0',port:0,hmr:false,watch:{ignored:['**']}},logLevel:'error'});
  let browser;
  try{
    await server.listen();const port=server.httpServer.address().port;
    browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const context=await browser.newContext({viewport:{width:1000,height:650},deviceScaleFactor:1,hasTouch:true});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.goto(`http://127.0.0.1:${port}/scripts/courier-browser/`,{waitUntil:'networkidle'});
    await page.waitForFunction(()=>!!window.courierFixture?.show);
    const show=async name=>{await page.evaluate(name=>window.courierFixture.show(name),name);};
    await page.getByRole('button',{name:'Ракета Экспресс'}).click();
    await page.getByLabel('У продавца внутри магазина').check();
    await page.getByLabel('В подъезде у нужной двери удерживать действие').check();
    await page.getByLabel('Ехать по встречной полосе').check();
    await page.getByRole('button',{name:'Закончить собеседование'}).click();
    assert.equal(await page.evaluate(()=>!!window.courierFixture.game.state.courier),false,'wrong answers cannot hire');
    assert((await page.evaluate(()=>window.courierFixture.messages)).some(x=>x.includes('ошибка в ответах')));
    await page.getByLabel('Соблюдать правила, пешком или на транспорте').check();
    await page.getByRole('button',{name:'Закончить собеседование'}).click();
    await page.getByText('Собеседование закончено').waitFor();
    assert.equal(await page.evaluate(()=>window.courierFixture.game.state.courier.company),'raketa');

    await show('store');
    const app=page.locator('.tb-card').filter({hasText:'Курьер Доставка'});
    await app.getByRole('button',{name:'Скачать'}).click();
    await app.getByRole('button',{name:'Открыть'}).waitFor({timeout:8000});
    assert(await page.evaluate(()=>window.courierFixture.game.hasApp('courier')));
    await app.getByRole('button',{name:'Открыть'}).click();
    const add=page.getByRole('button',{name:/Получить заказ/});await add.waitFor();
    for(let i=0;i<5;i++){await add.click();await page.waitForFunction(n=>window.courierFixture.game.state.courier.orders.length===n,i+1);}
    await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.includes('5/5')&&b.disabled));
    assert.equal(await page.locator('.tb-card').filter({hasText:'Забрать у продавца'}).count(),5);
    await page.getByRole('button',{name:'Снять форму и сумку'}).click();
    await page.getByRole('button',{name:'Надеть форму и сумку'}).waitFor();
    assert.equal(await page.evaluate(()=>window.courierFixture.game.state.courier.wearing),false);
    await page.getByRole('button',{name:'Надеть форму и сумку'}).click();
    await page.getByRole('button',{name:'Снять форму и сумку'}).waitFor();

    await show('inventory');
    const bag=page.getByRole('button',{name:'Открыть курьерскую сумку'});await bag.waitFor();
    assert.equal(await bag.getAttribute('aria-expanded'),'false');await bag.click();
    assert.equal(await bag.getAttribute('aria-expanded'),'true');
    const slots=page.getByLabel('Пять слотов курьерской сумки').locator('button');assert.equal(await slots.count(),5);
    const first=await page.evaluate(()=>window.courierFixture.game.state.courier.orders[0].id);
    await slots.nth(0).click();assert.equal(await page.evaluate(()=>window.courierFixture.game.state.courier.selected),first);
    await page.setViewportSize({width:390,height:844});
    const box=await bag.boundingBox();assert(box&&box.x>=0&&box.x+box.width<=390,'bag button fits a portrait viewport');
    await page.setViewportSize({width:1000,height:650});
    console.log('✓ real Chromium: interview, app installation, five orders, uniform and clickable bag slots');

    // Capture individual WebGL frames so changes in door/parcel/bag and both
    // scooter silhouettes can also be reviewed visually during development.
    await show('stage');await page.waitForFunction(()=>typeof window.courierFixture.draw==='function');
    fs.mkdirSync('.check',{recursive:true});
    const draw=async(kind,param,file)=>{
      const result=await page.evaluate(({kind,param})=>window.courierFixture.draw(kind,param),{kind,param});
      await page.screenshot({path:'.check/'+file,timeout:60000});return result;
    };
    assert.equal((await draw('cutscene',0,'courier-cutscene-start.png')).parcel,false);
    const handoff=await draw('cutscene',3.6,'courier-cutscene-handoff.png');assert(handoff.parcel&&handoff.lid < -1);
    await draw('cutscene',4.4,'courier-cutscene-client.png');
    await draw('bag',{gender:'f'},'courier-bag.png');
    await draw('beach',{gender:'f'},'courier-beach-f.png');await draw('beach',{gender:'m'},'courier-beach-m.png');
    await draw('vehicle','s_ess','courier-scooter-small.png');await draw('vehicle','dualtron_x200','courier-scooter-large.png');
    console.log('✓ Chromium WebGL: rendered door opening, bag lid and parcel; clothing and scooters for visual review');

    // Exercise the real Game and its frame update, not just the UI fixture.
    // The fixture teleports between venues, so this is not a road-travel test.
    await page.goto(`http://127.0.0.1:${port}/scripts/courier-browser/game.html`,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.courierGameFixture,null,{timeout:120000});
    const gameCall=(name,...args)=>page.evaluate(([name,args])=>window.courierGameFixture[name](...args),[name,args]);
    const hired=await gameCall('interview');assert(hired.hired&&hired.accepted&&hired.bag);
    assert.equal((await gameCall('pickup')).stage,'drop');
    const hall=await gameCall('hall');assert(hall.hold&&hall.prompt.includes('квартира'));
    let state=await gameCall('hold',35);assert(state.active&&!state.input&&state.hud);assert.equal(state.panel,null,'HUD cannot open a panel during the scene');assert.equal(state.money,hall.money);
    state=await gameCall('advance',65);assert(state.active&&state.t>=3);
    await page.screenshot({path:'.check/courier-full-game-handoff.png',timeout:60000});
    state=await gameCall('advance',65);assert(!state.active&&state.input&&!state.hud);
    assert.equal(state.money,hall.money+hall.pay);assert.equal(state.orders,0);assert.equal(state.completed,1);
    const persisted=await gameCall('snapshot');assert.equal(persisted.money,state.money);assert.equal(persisted.orders,0);assert.equal(persisted.completed,1);
    const disposed=await gameCall('dispose');assert.equal(disposed.saved,disposed.expected,'disposing a solo world still saves its last changes');
    assert.deepEqual(errors,[]);
    console.log('✓ full Game/WebGL in Chromium: actual interiors, held input, frame updates, payout, local reload and disposal');
  }finally{if(browser)await browser.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
