'use strict';
// Exercise the built isolated client, not a mocked component. This test only
// permits loopback origins and blocks any attempted external HTTP/WebSocket.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright-core');
const crypto = require('node:crypto');

const target = new URL(process.argv[2] || '');
if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || !target.port) {
  throw Error('Pass the isolated local server origin, e.g. http://127.0.0.1:12345');
}
const origin = target.origin;
const nick = process.env.LOS_BROWSER_NICK || 'Colab' + crypto.randomBytes(4).toString('hex');
const mode = process.env.LOS_BROWSER_MODE || 'register';
assert(/^[a-zA-Z0-9]{2,16}$/.test(nick));
assert(['register','login'].includes(mode));
const expected = mode === 'login' ? JSON.parse(fs.readFileSync(process.env.LOS_EXPECTED_ACCOUNT, 'utf8')) : null;
const chrome = [process.env.CHROME_BIN, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/tmp/chromium']
  .find(p => p && fs.existsSync(p));
if (!chrome) throw Error('Chromium is required: set CHROME_BIN');

(async () => {
  const browser = await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
  let page;
  try {
    const context = await browser.newContext({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
    const blocked = [], sockets = [], errors = [], frames = [];
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin) {
        blocked.push(url.origin); await route.abort();
      } else await route.continue();
    });
    // Refuse the connection before any handshake if a regression targets a
    // different server, even when ?srv or the cache is malicious.
    await context.addInitScript(() => {
      localStorage.setItem('losgorod_server','wss://production.invalid');
      localStorage.setItem('losgorod_live_v1',JSON.stringify({url:'wss://production.invalid',ts:Date.now()}));
      window.__blockedSockets = [];
      const Native = window.WebSocket;
      window.WebSocket = new Proxy(Native, {construct(Target,args) {
        const url = new URL(String(args[0]),location.href);
        const expected = location.protocol === 'https:' ? 'wss:' : 'ws:';
        if (url.host !== location.host || url.protocol !== expected) {
          window.__blockedSockets.push(url.origin); throw Error('Blocked external socket in isolated test');
        }
        return Reflect.construct(Target,args);
      }});
    });
    page = await context.newPage();
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('websocket',ws=>{
      sockets.push(ws.url());
      ws.on('framereceived',frame=>{
        try { const data=JSON.parse(frame.payload); if (data.type === 'login_success' || data.type === 'account_saved') frames.push(data); } catch { /* not JSON */ }
      });
    });
    const waitForFrame = async (type, from=0) => {
      const end=Date.now()+60000;
      while (Date.now()<end) {
        const frame=frames.slice(from).find(f=>f.type===type);
        if (frame) return frame;
        await page.waitForTimeout(100);
      }
      throw Error('Timed out waiting for '+type);
    };
    await page.goto(origin+'/play?srv=wss%3A%2F%2Fproduction.invalid',{waitUntil:'domcontentloaded'});
    await page.getByText('ТЕСТОВАЯ ВЕРСИЯ',{exact:false}).waitFor();
    // Older archived test packages still have the original single play button.
    await page.getByRole('button',{name:/^▶ Играть(?: онлайн)?$/}).click();
    // Slow software WebGL may take a while to build the real game world. The
    // intro can also finish naturally before this selector becomes visible.
    const skip = page.getByRole('button',{name:'Пропустить ⏭'});
    const nickField = page.getByPlaceholder('Ник от 2 до 16 символов');
    await skip.or(nickField).first().waitFor({state:'visible',timeout:120000});
    if (await skip.isVisible()) await skip.click();
    await nickField.waitFor({state:'visible',timeout:30000});
    if (mode==='register') await page.getByRole('button',{name:'Регистрация',exact:true}).click();
    await nickField.fill(nick);
    await page.locator('input[type=password]').first().fill('isolated-password-123');
    await page.getByRole('button',{name:mode==='register'?'Зарегистрироваться':'Подключиться',exact:true}).click();
    const login=await waitForFrame('login_success');
    assert.equal(login.player?.name,nick,'the isolated server must confirm the account');
    if (mode==='register') {
      await page.getByRole('heading',{name:'Создание персонажа'}).waitFor({state:'visible',timeout:60000});
      // Choose recognisable non-default features so a new default character
      // cannot accidentally pass the restart test.
      await page.locator('.ce-body').getByRole('button',{name:'#c68642',exact:true}).click();
      await page.locator('.ce-tabs').getByRole('button',{name:'Волосы',exact:true}).click();
      await page.locator('.ce-body').getByRole('button',{name:'Хвост',exact:true}).click();
      await page.locator('.ce-body').getByRole('button',{name:'#3b82f6',exact:true}).click();
      const before=frames.length;
      await page.getByRole('button',{name:'✔ Готово'}).click();
      await page.getByRole('heading',{name:'Создание персонажа'}).waitFor({state:'hidden'});
      assert((await waitForFrame('account_saved',before)).ok,'the server must acknowledge the account save');
    } else {
      // Compare the actual login packet with the exact snapshot read from the
      // stopped server's SQLite DB; the new browser has an empty profile.
      assert.deepEqual(login.accountState,expected.state,'the saved character must survive a server restart');
      assert.equal(login.accountRevision,expected.revision);
      assert.equal(login.player.money,expected.money,'admin balance must survive a server restart');
      assert.equal(login.cashEpoch,expected.cashEpoch);
      await page.waitForFunction(value=>{
        const text=document.querySelector('.hx-money')?.textContent || '';
        return Number(text.replace(/[^0-9]/g,''))===value && text.includes('$');
      },expected.money,{timeout:60000});
      await page.waitForTimeout(1200);
      assert.equal(await page.getByRole('heading',{name:'Создание персонажа'}).isVisible(),false,'a saved character must not reopen the new-character editor');
      assert((await waitForFrame('account_saved')).ok,'the restored session must be able to save again');
    }
    assert.equal(await page.locator('.lg-canvas-host canvas').count(),1);
    const assets = await page.evaluate(async () => {
      const decode = async url => {const image=new Image(); image.src=url; await image.decode(); return image.naturalWidth;};
      const monitor=await decode('./media/monitor-desktop.png'), picture=await decode('./1/images.jpg');
      const movie=await fetch('./media/home-tv.mp4',{headers:{Range:'bytes=0-99'}});
      return {monitor,picture,status:movie.status,type:movie.headers.get('content-type'),length:(await movie.arrayBuffer()).byteLength};
    });
    assert(assets.monitor>0 && assets.picture>0,'same-origin images must decode in the browser');
    assert.equal(assets.status,206); assert.equal(assets.type,'video/mp4'); assert.equal(assets.length,100);
    assert(sockets.some(s=>new URL(s).host===target.host),'own server WebSocket was not opened');
    assert.deepEqual(await page.evaluate(()=>window.__blockedSockets),[],'external WebSocket attempted');
    assert.deepEqual(blocked,[],'external HTTP attempted');
    assert.deepEqual(errors,[],'browser JavaScript errors');
    if (process.env.COLAB_SCREENSHOT) await page.screenshot({path:process.env.COLAB_SCREENSHOT});
    console.log(mode==='register'
      ? `✓ изолированный клиент: регистрация ${nick}, создание персонажа, сохранение и только собственный сервер`
      : `✓ новый браузер: вход ${nick} после перезапуска, восстановлены персонаж, баланс и повторное сохранение`);
  } catch (e) {
    if (page) console.error('Текущий экран:',(await page.locator('body').innerText().catch(()=>'' )).slice(0,600).replace(/\n/g,' | '));
    throw e;
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
