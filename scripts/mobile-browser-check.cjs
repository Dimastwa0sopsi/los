'use strict';
/* Real Chromium pointer-capture/multitouch regression fixture. Install a local
 * Chromium and set CHROME_BIN if it is not on PATH; no real phone is implied. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright-core');
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const chrome = [process.env.CHROME_BIN, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/tmp/chromium'].find(p=>p && fs.existsSync(p));
if (!chrome) { console.error('Chromium is required: set CHROME_BIN to its executable'); process.exit(1); }
(async()=>{
  const {createServer}=await import('vite');
  const server=await createServer({configFile:'vite.config.ts',server:{host:'0.0.0.0',port:0},logLevel:'error'});
  let browser;
  try {
    await server.listen();
    const port=server.httpServer.address().port;
    browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const context=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
    const page=await context.newPage();
    const errors=[]; page.on('pageerror', e=>errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${port}/scripts/mobile-browser/`,{waitUntil:'networkidle'});
    await page.waitForFunction(()=>!!window.mobileFixture);
    // CDP may acknowledge cancellation before Chromium dispatches the DOM
    // event. Wait for it rather than checking the state too early.
    await page.evaluate(()=>{
      window.__touchCancels=0;window.__touchesAfterCancel=0;
      window.addEventListener('touchcancel',e=>{window.__touchCancels++;window.__touchesAfterCancel=e.touches.length;},true);
    });
    const cdp=await context.newCDPSession(page);
    const pts=new Map();
    const data=()=>[...pts].map(([id,p])=>({id,x:p.x,y:p.y,radiusX:2,radiusY:2,force:1}));
    const start=async(id,x,y)=>{pts.set(id,{x,y});await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:data()});};
    const move=async(id,x,y)=>{pts.set(id,{x,y});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:data()});await sleep(35);};
    // CDP touchEnd lists the points being released, not those remaining.
    const end=async(id)=>{const p=pts.get(id);assert(p,`unknown touch ${id}`);pts.delete(id);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[{id,x:p.x,y:p.y,radiusX:2,radiusY:2,force:1}]});};
    const cancel=async()=>{
      const hadTouches=pts.size>0,before=await page.evaluate(()=>window.__touchCancels);pts.clear();
      await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
      if(hadTouches)await page.waitForFunction(n=>window.__touchCancels>n&&window.__touchesAfterCancel===0,before,{timeout:3000});
    };
    const at=async(locator)=>{const r=await locator.boundingBox();assert(r,'element missing: '+locator);return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};};
    const named=async(name)=>at(page.getByRole('button',{name,exact:true}));
    const snap=()=>page.evaluate(()=>window.mobileFixture.snapshot());
    const scene=async(s)=>{await page.evaluate(s=>window.mobileFixture.scene(s),s);await sleep(100);};
    const clear=async()=>{if(pts.size)await cancel();await page.evaluate(()=>window.mobileFixture.reset());await sleep(40);};
    const tap=async(id,p,wait=40)=>{await start(id,p.x,p.y);await sleep(wait);await end(id);await sleep(40);};
    let count=0;
    const check=async(name,fn)=>{await fn();console.log(`✓ ${++count}. ${name}`);};

    await check('joystick uses pointer capture and releases after dragging outside',async()=>{
      await clear();let p=await at(page.locator('.mui-stick'));await start(1,p.x,p.y);await move(1,p.x+150,p.y);assert((await snap()).joy.x>0.9);await end(1);assert.deepEqual((await snap()).joy,{x:0,y:0});
    });
    await check('a second finger cannot steal the joystick',async()=>{
      await clear();let p=await at(page.locator('.mui-stick'));await start(1,p.x+20,p.y);await start(2,p.x-20,p.y);await end(2);assert((await snap()).joy.x>0);await end(1);assert.equal((await snap()).joy.x,0);
    });
    await check('held block stops on a touch cancellation',async()=>{
      await clear();let p=await named('Блок: удерживать');await start(1,p.x,p.y);assert((await snap()).held.includes('block'));await cancel();assert(!(await snap()).held.includes('block'));
    });
    await check('courier action is held, supports two fingers, and cancels cleanly',async()=>{
      await clear();await page.evaluate(()=>{const f=window.mobileFixture;f.hud.prompt='Удерживайте E — вручить заказ';f.hud.promptKeys=['E'];f.hud.promptHold=true;f.refresh();});
      await page.getByRole('button',{name:'Удерживать для вручения заказа'}).waitFor();
      let p=await named('Удерживать для вручения заказа');await start(1,p.x-5,p.y);await start(2,p.x+5,p.y);
      assert((await snap()).held.includes('interact'));assert(!(await snap()).taps.includes('interact'));
      await end(1);assert((await snap()).held.includes('interact'));await cancel();assert(!(await snap()).held.includes('interact'));
      await start(3,p.x,p.y);assert((await snap()).held.includes('interact'));
      await page.evaluate(()=>{const f=window.mobileFixture;f.hud.promptHold=false;f.refresh();});await sleep(100);
      assert(!(await snap()).held.includes('interact'),'changing the prompt unmounts and releases the hold');await end(3);
      await tap(4,await named('Действие'));assert((await snap()).taps.includes('interact'),'ordinary action remains a tap');
      await page.evaluate(()=>{const f=window.mobileFixture;f.hud.prompt=null;f.hud.promptKeys=[];f.hud.promptHold=false;f.refresh();});
    });
    await check('scooter prompts expose separate E, F and R touch actions',async()=>{
      await clear();await scene('foot');
      await page.evaluate(()=>{const f=window.mobileFixture;f.hud.prompt='F — сесть · E — взять';f.hud.promptKeys=['F','E'];f.refresh();});
      await tap(1,await named('Сесть в транспорт'));assert((await snap()).taps.includes('enter'));
      await tap(2,await named('Действие'));assert((await snap()).taps.includes('interact'));
      await page.evaluate(()=>{const f=window.mobileFixture;f.hud.prompt='E — взять · R — зарядить';f.hud.promptKeys=['E','R'];f.refresh();});
      await tap(3,await named('Дополнительное действие R'));assert((await snap()).taps.includes('work'));
      await page.evaluate(()=>{const f=window.mobileFixture;f.hud.prompt='E — выйти';f.hud.promptKeys=['E'];f.hud.carryingScooter=true;f.refresh();});
      await tap(4,await named('Поставить самокат'));assert((await snap()).taps.includes('enter'));
      await page.evaluate(()=>{const f=window.mobileFixture;f.hud.prompt=null;f.hud.promptKeys=[];f.hud.carryingScooter=false;f.refresh();});
    });
    await check('opening the menu releases an active joystick and attack',async()=>{
      await clear();let j=await at(page.locator('.mui-stick')),a=await named('Атака'),m=await named('Меню');await start(1,j.x+25,j.y);await start(2,a.x,a.y);await start(3,m.x,m.y);await end(3);let s=await snap();assert.equal(s.joy.x,0);assert(!s.held.includes('attack'));await end(1);await end(2);await page.getByRole('button',{name:'Меню',exact:true}).dispatchEvent('pointerdown',{pointerId:50,pointerType:'touch',button:0});
    });
    await check('blur releases held buttons and direction',async()=>{
      await clear();let a=await named('Атака');await start(1,a.x,a.y);await page.evaluate(()=>window.dispatchEvent(new Event('blur')));assert(!(await snap()).held.includes('attack'));await end(1);
    });
    await check('pagehide releases held controls',async()=>{
      await clear();let a=await named('Блок: удерживать');await start(1,a.x,a.y);await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));assert(!(await snap()).held.includes('block'));await end(1);
    });
    await check('hidden page releases active touches',async()=>{
      await clear();let a=await named('Атака');await start(1,a.x,a.y);await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});assert(!(await snap()).held.includes('attack'));await page.evaluate(()=>{delete document.hidden;});await end(1);
    });
    await check('foot-to-driver transition releases attack and joystick',async()=>{
      await clear();let a=await named('Атака'),j=await at(page.locator('.mui-stick'));await start(1,a.x,a.y);await start(2,j.x+20,j.y);await scene('drive');let s=await snap();assert(!s.held.includes('attack'));assert.equal(s.joy.x,0);await end(1);await end(2);
    });
    await check('turning the phone releases a held pedal even if no pointerup arrives',async()=>{
      await clear();const gas=await named('Газ');await start(1,gas.x,gas.y);assert((await snap()).held.includes('gas'));
      await page.evaluate(()=>window.dispatchEvent(new Event('orientationchange')));assert(!(await snap()).held.includes('gas'));
      await end(1);
    });
    await check('gas and brake keep independent pointer ownership',async()=>{
      await clear();let a=await named('Газ'),b=await named('Тормоз');await start(1,a.x,a.y);await start(2,b.x,b.y);assert((await snap()).held.includes('gas')&&(await snap()).held.includes('brake'));await end(1);let s=await snap();assert(!s.held.includes('gas')&&s.held.includes('brake'));await end(2);assert(!(await snap()).held.includes('brake'));
    });
    await check('two fingers on gas: releasing one does not release the other',async()=>{
      await clear();let a=await named('Газ');await start(1,a.x-8,a.y);await start(2,a.x+8,a.y);await end(1);assert((await snap()).held.includes('gas'));await end(2);assert(!(await snap()).held.includes('gas'));
    });
    await check('driver to passenger releases steering and pedals',async()=>{
      await clear();let a=await named('Газ'),b=await named('Руль влево');await start(1,a.x,a.y);await start(2,b.x,b.y);await scene('passenger');let s=await snap();assert(!s.held.includes('gas')&&!s.held.includes('steerL'));await end(1);await end(2);
    });
    await check('unmount cancels held controls',async()=>{
      await scene('drive');await clear();let a=await named('Газ');await start(1,a.x,a.y);await scene('empty');assert(!(await snap()).held.includes('gas'));await end(1);
    });
    await check('keyboard focus in text fields does not drive the player',async()=>{
      await clear();await page.locator('#text-input').focus();await page.keyboard.down('w');assert.equal(await page.evaluate(()=>window.mobileFixture.input.down('KeyW')),false);await page.keyboard.up('w');
    });
    await check('switching from fists to a gun clears the old attack highlight',async()=>{
      await scene('foot');await clear();const attack=await named('Атака');await start(1,attack.x,attack.y);assert((await snap()).held.includes('attack'));
      await page.evaluate(()=>{window.mobileFixture.hud.gun={mag:1,reserve:1,aiming:false,spread:0,reloading:false,name:'Пистолет',ammoName:'p',driveBy:false};window.mobileFixture.refresh();});
      await sleep(100);assert(!(await snap()).held.includes('attack'));assert.equal(await page.getByRole('button',{name:'Атака',exact:true}).getAttribute('aria-pressed'),'false');
      await end(1);await page.evaluate(()=>{window.mobileFixture.hud.gun=null;window.mobileFixture.refresh();});
    });
    await check('a single jump happens only after the double-tap window',async()=>{
      await scene('foot');await clear();let a=await named('Прыжок');await tap(1,a);assert.deepEqual((await snap()).taps,[]);await sleep(300);assert.deepEqual((await snap()).taps,['jump']);
    });
    await check('quick double-tap crouches without a jump',async()=>{
      await clear();let a=await named('Прыжок');await tap(1,a,30);await tap(2,a,30);await sleep(330);assert.deepEqual((await snap()).taps,['crouch']);
    });
    await check('pending jump is cancelled by pause',async()=>{
      await clear();let a=await named('Прыжок');await tap(1,a,30);await page.evaluate(()=>window.mobileFixture.input.releaseAll());await sleep(320);assert.deepEqual((await snap()).taps,[]);
    });
    await check('held weapon button opens a central wheel and selects an owned weapon on release',async()=>{
      await clear();let a=await named('Выбор оружия: удерживать');await start(1,a.x,a.y);await sleep(280);assert.equal(await page.getByRole('dialog',{name:'Колесо оружия'}).count(),1);let r=await at(page.locator('.mui-wheel'));assert(Math.abs(r.x-422)<2&&Math.abs(r.y-195)<2);await move(1,522,195);await end(1);assert.deepEqual((await snap()).equips,['pistol']);assert.equal(await page.getByRole('dialog',{name:'Колесо оружия'}).count(),0);
    });
    await check('starting the weapon wheel cancels a delayed jump',async()=>{
      await clear();
      // Dispatch these pointer events in one browser task: separate CDP round
      // trips can exceed the 260ms double-tap window on a busy CI runner.
      await page.evaluate(()=>{
        const j=document.querySelector('[aria-label="Прыжок"]'),w=document.querySelector('[aria-label="Выбор оружия: удерживать"]');
        const fire=(el,type,id)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:id,pointerType:'touch',button:0}));
        fire(j,'pointerdown',101);fire(j,'pointerup',101);fire(w,'pointerdown',102);
      });
      await page.getByRole('dialog',{name:'Колесо оружия'}).waitFor({state:'visible',timeout:5000});
      await sleep(100);assert.deepEqual((await snap()).taps,[]);
      await page.evaluate(()=>window.dispatchEvent(new PointerEvent('pointercancel',{pointerId:102,pointerType:'touch',bubbles:true})));
    });
    await check('weapon-wheel cancellation does not equip',async()=>{
      await clear();let a=await named('Выбор оружия: удерживать');await start(1,a.x,a.y);await sleep(280);await move(1,522,195);await cancel();assert.deepEqual((await snap()).equips,[]);assert.equal(await page.getByRole('dialog',{name:'Колесо оружия'}).count(),0);
    });
    await check('weapon wheel releases other active touches',async()=>{
      await clear();let j=await at(page.locator('.mui-stick')),a=await named('Выбор оружия: удерживать');await start(1,j.x+30,j.y);assert((await snap()).joy.x>0);await start(2,a.x,a.y);await sleep(280);assert.equal((await snap()).joy.x,0);await cancel();
    });
    await check('minimap controls and navigation reset remain clickable above touch layer',async()=>{
      await clear();let before=await page.evaluate(()=>window.mobileFixture.game.settings.minimapZoom);await tap(1,await named('Приблизить'));let after=await page.evaluate(()=>window.mobileFixture.game.settings.minimapZoom);assert(after>before);await tap(2,await named('Сбросить маршрут'));assert.equal(await page.evaluate(()=>window.mobileFixture.game.destination),null);assert.deepEqual((await snap()).panels,[]);
    });
    await check('combat buttons are adjacent, same size; mobile HUD omits weapon and online indicators',async()=>{
      let a=await named('Атака'),j=await named('Прыжок');assert.equal(a.w,j.w);assert.equal(a.h,j.h);assert(a.x>j.x&&Math.abs(a.y-j.y)<1);assert.equal(await page.locator('.hx-weapon,.hx-online,.hx-hotbar').count(),0);
      // An old saved layout may still contain the removed cover button.
      await page.evaluate(()=>{window.mobileFixture.game.settings.padFoot=['cover'];window.mobileFixture.refresh();});await sleep(80);
      assert(!(await page.locator('body').innerText()).includes('🧱'));
      await page.evaluate(()=>window.mobileFixture.mobile(false));await sleep(80);assert.equal(await page.locator('.hx-weapon').count(),1);assert.equal(await page.locator('.hx-online').count(),1);assert(!(await page.locator('body').innerText()).includes('🧱'));
      await page.evaluate(()=>{window.mobileFixture.game.settings.padFoot=[];window.mobileFixture.mobile(true);});await sleep(80);
    });
    await check('landscape shortcuts do not overlap the status bars',async()=>{
      const a=await page.locator('.mui-top').boundingBox(), b=await page.locator('.hx-stats').boundingBox();assert(a&&b);assert(a.x>=b.x+b.width || b.x>=a.x+a.width || a.y>=b.y+b.height || b.y>=a.y+a.height);
    });
    await check('portrait rotation hint close button is tappable',async()=>{
      await page.evaluate(()=>localStorage.removeItem('los.rotate.hint'));await scene('empty');await page.setViewportSize({width:390,height:844});await scene('foot');await page.locator('.mui-rot-x').waitFor();await tap(1,await at(page.locator('.mui-rot-x')));assert.equal(await page.locator('.mui-rot-x').count(),0);await page.setViewportSize({width:844,height:390});
    });
    await check('camera drag ignores a second finger and ends on cancellation',async()=>{
      await scene('camera');await clear();await start(1,300,180);await start(2,400,180);await move(2,450,180);assert.equal((await snap()).lookDX,0);await move(1,330,180);assert((await snap()).lookDX>0);await cancel();await page.evaluate(()=>{window.mobileFixture.input.lookDX=0;});await move(2,460,180).catch(()=>{});pts.clear();assert.equal((await snap()).lookDX,0);
    });
    await check('two-finger map tap and cancellation do not place a waypoint',async()=>{
      await scene('map');await clear();await start(1,300,190);await start(2,500,190);await end(1);await end(2);assert.equal((await snap()).map.length,0);await start(3,300,190);await cancel();assert.equal((await snap()).map.length,0);
    });
    await check('pinching the map keeps scale finite and permits a subsequent tap',async()=>{
      await clear();await start(1,300,190);await start(2,500,190);await move(2,550,190);await end(2);await end(1);await sleep(100);assert(Number.isFinite(await page.evaluate(()=>window.mobileFixture.game.lastMap.scale)));assert.equal((await snap()).map.length,0);await tap(3,{x:400,y:200});assert.equal((await snap()).map.length,1);
    });
    await check('editor rotation tracks its first finger only',async()=>{
      await scene('editor');await clear();let r=await page.locator('.ce-rotate').boundingBox();assert(r);let y=r.y+Math.min(r.height/2,80);await start(1,r.x+50,y);let before=(await snap()).yaw;await start(2,r.x+90,y);await move(2,r.x+120,y);assert.equal((await snap()).yaw,before);await move(1,r.x+75,y);assert((await snap()).yaw>before);await cancel();
    });
    await check('test drive uses actual vehicle physics and keeps gas held by the second finger',async()=>{
      await scene('testdrive');await page.locator('.td-canvas canvas').waitFor({timeout:12000});assert.equal(await page.locator('.td-error').count(),0);
      const speed=async()=>Number((await page.locator('.td-bar span').textContent()).match(/(\d+) км\/ч/)[1]);
      const speedAbove=async value=>page.waitForFunction(n=>Number(document.querySelector('.td-bar span').textContent.match(/(\d+) км\/ч/)[1])>n,value,{timeout:15000});
      const speedBelow=async value=>page.waitForFunction(n=>Number(document.querySelector('.td-bar span').textContent.match(/(\d+) км\/ч/)[1])<n,value,{timeout:15000});
      const button=page.getByRole('button',{name:'ГАЗ',exact:true}),gas=await at(button);
      await start(1,gas.x-10,gas.y);await start(2,gas.x+10,gas.y);await speedAbove(4);const first=await speed();
      await end(1);assert.equal(await button.getAttribute('aria-pressed'),'true');await speedAbove(first);const second=await speed();assert(second>first);
      await end(2);assert.equal(await button.getAttribute('aria-pressed'),'false');await sleep(400);const coast=await speed();assert(coast>0);await speedBelow(coast);
      // A device rotation may drop pointerup; test-drive controls must reset too.
      await start(3,gas.x,gas.y);assert.equal(await button.getAttribute('aria-pressed'),'true');
      await page.evaluate(()=>window.dispatchEvent(new Event('orientationchange')));assert.equal(await button.getAttribute('aria-pressed'),'false');await end(3);
      await start(4,gas.x,gas.y);assert.equal(await button.getAttribute('aria-pressed'),'true');await end(4);
      await scene('foot');assert.equal(await page.locator('.td-canvas').count(),0);
    });
    assert.deepEqual(errors,[],`browser exceptions: ${errors.join('\n')}`);
    console.log(`\n${count} real Chromium scenarios passed (emulated touch; not physical-phone testing).`);
    await context.close();
  } finally { await browser?.close(); await server.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
