'use strict';
// Full App + real WebGL and a disposable local WebSocket/SQLite server.
// Only loopback is permitted. Mobile checks emulate a screen, not a phone.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');
const WebSocket = require('ws');
const chrome = [process.env.CHROME_BIN, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/tmp/chromium'].find(p => p && fs.existsSync(p));
if (!chrome) throw Error('Chromium is required: set CHROME_BIN');
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer(); s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const port = s.address().port; s.close(() => resolve(port)); });
});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const value = await fn(); if (value) return value; await delay(60); }
  throw Error('Timeout: ' + label);
}
async function seedServerAd(port) {
  // Use the actual server protocol and an isolated account, not direct SQL.
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const timer = setTimeout(() => { ws.terminate(); reject(Error('seed ad timeout')); }, 15000);
    ws.on('error', error => { clearTimeout(timer); reject(error); });
    ws.on('message', raw => {
      const m = JSON.parse(String(raw));
      if (m.type === 'hello') ws.send(JSON.stringify({ type: 'login', mode: 'register', name: 'AdSeeder', gender: 'm', password: 'local-seeder-password' }));
      if (m.type === 'login_success') ws.send(JSON.stringify({ type: 'ad', id: 'city1', text: 'Серверный щит', tag: 'biz' }));
      if (m.type === 'error') { clearTimeout(timer); ws.terminate(); reject(Error(`seed login: ${m.text}`)); }
      if (m.type === 'ad_result') {
        clearTimeout(timer); ws.close();
        if (m.ok) resolve(); else reject(Error(`seed ad: ${m.error}`));
      }
    });
  });
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'los-solo-browser-'));
  const serverDir = path.join(dir, 'server');
  fs.cpSync(path.join(process.cwd(), 'server'), serverDir, { recursive: true });
  fs.writeFileSync(path.join(serverDir, 'package.json'), '{"type":"commonjs"}');
  const gamePort = await freePort();
  const env = { PATH: process.env.PATH, HOME: dir, LANG: 'C.UTF-8',
    NODE_PATH: [path.join(process.cwd(), 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
    PORT: String(gamePort), HOST: '127.0.0.1', DB_FILE: path.join(dir, 'game.db'),
    ADMIN_TOKEN: 'local-solo-browser-token', GH_TOKEN: '' };
  const proc = spawn(process.execPath, [path.join(serverDir, 'server.js')], { cwd: dir, env });
  let log = '', browser, vite, page;
  proc.stdout.on('data', d => { log += String(d); }); proc.stderr.on('data', d => { log += String(d); });
  try {
    await waitFor(async () => { try { return (await fetch(`http://127.0.0.1:${gamePort}/version`)).ok; } catch { return false; } }, 'local game server ' + log);
    await seedServerAd(gamePort);
    const { createServer } = await import('vite');
    vite = await createServer({ configFile: 'vite.config.ts', server: { host: '127.0.0.1', port: 0, hmr: false, watch: { ignored: ['**'] } }, logLevel: 'error' });
    await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--use-angle=swiftshader'] });
    const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
    const errors = [], blocked = [], serverSockets = [], serverFrames = [];
    await context.route('**/*', async route => {
      const u = new URL(route.request().url());
      if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== origin) { blocked.push(u.origin); return route.abort(); }
      await route.continue();
    });
    await context.addInitScript(({ allowedHost, viteHost }) => {
      localStorage.setItem('losgorod_settings', JSON.stringify({ quality: 'low', control: 'pc', effects: false,
        shadows: false, drawDistance: 180, traffic: 0.2, peds: 0.2, autoQuality: false, muted: true }));
      window.__forceGameDown = false;
      window.__blockedSockets = [];
      const Native = window.WebSocket;
      window.WebSocket = new Proxy(Native, { construct(Target, args) {
        const u = new URL(String(args[0]), location.href);
        if (u.host === allowedHost && u.protocol === 'ws:') {
          if (window.__forceGameDown) throw Error('Local test: server unavailable');
          return Reflect.construct(Target, args);
        }
        if (u.host === viteHost && u.protocol === 'ws:') return Reflect.construct(Target, args);
        window.__blockedSockets.push(u.origin); throw Error('Blocked external socket');
      } });
    }, { allowedHost: `127.0.0.1:${gamePort}`, viteHost: new URL(origin).host });
    page = await context.newPage();
    page.on('pageerror', e => errors.push(String(e)));
    page.on('websocket', ws => {
      if (new URL(ws.url()).port !== String(gamePort)) return;
      const socket = serverSockets.push(ws.url()) - 1;
      ws.on('framereceived', frame => {
        try { const m = JSON.parse(frame.payload); serverFrames.push({ socket, type: m.type, state: m.type === 'login_success' ? m.accountState : undefined }); } catch { /* not JSON */ }
      });
    });
    await page.goto(origin + '/?srv=' + encodeURIComponent(`ws://127.0.0.1:${gamePort}`), { waitUntil: 'domcontentloaded' });
    const soloButton = page.getByRole('button', { name: '🎮 Одиночная игра', exact: true });
    await soloButton.waitFor({ timeout: 30000 });
    // Observe actual billboard application, without changing its behaviour.
    await page.evaluate(async () => {
      const { AdsSystem } = await import('/src/game/ads.ts');
      window.__billboardEvents = [];
      const apply = AdsSystem.prototype.applyRemote, setMode = AdsSystem.prototype.setMode;
      AdsSystem.prototype.applyRemote = function (ads) {
        apply.call(this, ads);
        window.__billboardEvents.push({ kind: 'remote', incoming: ads.city1?.text, active: this.ad('city1')?.text });
      };
      AdsSystem.prototype.setMode = function (mode) {
        setMode.call(this, mode);
        window.__billboardEvents.push({ kind: mode, active: this.ad('city1')?.text });
      };
    });
    // Seed a real, recognisable previous save in this test browser.
    await page.evaluate(async () => {
      const { newState } = await import('/src/game/state.ts');
      const s = newState('f', { x: 516, z: 491.5, a: Math.PI });
      s.money = 765432; s.inventory.water = 8; s.localBank = 1234; s.quest = { step: 1 }; s.customized = true;
      localStorage.setItem('losgorod_save', JSON.stringify(s));
      localStorage.setItem('losgorod_save_owner', 'alice');
      localStorage.setItem('losgorod_save_acc_alice', 'old account slot');
      localStorage.setItem('losgorod_ads', JSON.stringify({ city1: { text: 'Локальный щит', who: 'Соло', tag: 'biz', until: Date.now() + 86_400_000 } }));
    });
    const savedAds = await page.evaluate(() => localStorage.getItem('losgorod_ads'));
    const startPlay = async () => {
      const skip = page.getByRole('button', { name: 'Пропустить ⏭' });
      const hud = page.locator('.hx-money');
      await skip.or(hud).first().waitFor({ state: 'visible', timeout: 120000 });
      if (await skip.isVisible()) await skip.click();
    };
    const expectCash = async amount => page.waitForFunction(value => {
      const text = document.querySelector('.hx-money')?.textContent || '';
      return text.includes('$') && Number(text.replace(/[^0-9]/g, '')) === value;
    }, amount, { timeout: 60000 });
    const openSettings = async () => {
      await page.keyboard.press('Escape');
      await page.getByRole('heading', { name: 'Пауза · Настройки' }).waitFor({ timeout: 30000 });
    };
    const toMenu = async () => {
      await openSettings();
      await page.getByRole('button', { name: '← В главное меню', exact: true }).click();
      await soloButton.waitFor({ state: 'visible', timeout: 30000 });
    };

    await soloButton.click();
    await startPlay(); await expectCash(765432);
    assert.equal(serverSockets.length, 0, 'solo must not open the game server');
    assert.equal(await page.locator('.lg-canvas-host canvas').count(), 1);
    assert.match(await page.locator('.hx-task.quest').innerText(), /купите бутылку воды/i);
    await toMenu();
    const soloBeforeOnline = await page.evaluate(() => localStorage.getItem('losgorod_save'));
    assert.equal(JSON.parse(soloBeforeOnline).inventory.water, 8);
    assert.equal(JSON.parse(soloBeforeOnline).localBank, 1234);

    await page.getByRole('button', { name: '▶ Играть онлайн', exact: true }).click();
    const skipOnline = page.getByRole('button', { name: 'Пропустить ⏭' });
    const nick = page.getByPlaceholder('Ник от 2 до 16 символов');
    await skipOnline.or(nick).first().waitFor({ state: 'visible', timeout: 120000 });
    if (await skipOnline.isVisible()) await skipOnline.click();
    await nick.waitFor({ state: 'visible', timeout: 30000 });
    await page.getByRole('button', { name: 'Регистрация', exact: true }).click();
    await nick.fill('SoloBrowser');
    await page.locator('input[type=password]').first().fill('local-test-password');
    await page.getByRole('button', { name: 'Зарегистрироваться', exact: true }).click();
    await page.getByRole('heading', { name: 'Создание персонажа' }).waitFor({ state: 'visible', timeout: 60000 });
    await page.locator('.ce-body').getByRole('button', { name: '#c68642', exact: true }).click();
    await page.locator('.ce-tabs').getByRole('button', { name: 'Волосы', exact: true }).click();
    await page.locator('.ce-body').getByRole('button', { name: 'Хвост', exact: true }).click();
    await page.getByRole('button', { name: '✔ Готово' }).click();
    await page.getByRole('heading', { name: 'Создание персонажа' }).waitFor({ state: 'hidden', timeout: 30000 });
    await expectCash(20000);
    await page.waitForFunction(() => !!localStorage.getItem('losgorod_save_online_solobrowser'), null, { timeout: 30000 });
    await page.waitForFunction(() => window.__billboardEvents.some(e => e.kind === 'remote' && e.incoming === 'Серверный щит' && e.active === 'Серверный щит'), null, { timeout: 30000 });
    assert(serverSockets.length >= 2, 'availability and actual online login use the local server');
    const loginFrame = serverFrames.findIndex(f => f.type === 'login_success');
    assert(loginFrame >= 0 && serverFrames.slice(loginFrame + 1).some(f => f.socket === serverFrames[loginFrame].socket && f.type === 'ads'),
      'the real server sends its billboard snapshot after successful login');
    assert.equal(await page.evaluate(() => localStorage.getItem('losgorod_save')), soloBeforeOnline);
    assert.equal(await page.evaluate(() => localStorage.getItem('losgorod_save_acc_alice')), 'old account slot');
    assert.equal(await page.evaluate(() => localStorage.getItem('losgorod_save_owner')), 'alice');
    assert.equal(await page.evaluate(() => localStorage.getItem('losgorod_ads')), savedAds);
    await toMenu();
    assert.equal(await page.evaluate(() => localStorage.getItem('losgorod_save')), soloBeforeOnline);

    await soloButton.click(); await startPlay(); await expectCash(765432);
    // Connect from inside an already running solo world, then return to it
    // after the real server acknowledges the online account snapshot.
    const remoteBefore = await page.evaluate(() => window.__billboardEvents.filter(e => e.kind === 'remote' && e.active === 'Серверный щит').length);
    await page.keyboard.press('Backquote');
    const inGameNick = page.getByPlaceholder('Ник от 2 до 16 символов');
    await inGameNick.waitFor({ state: 'visible', timeout: 30000 });
    await inGameNick.fill('SoloBrowser');
    await page.locator('input[type=password]').first().fill('local-test-password');
    await page.getByRole('button', { name: 'Подключиться', exact: true }).click();
    await expectCash(20000);
    await page.locator('.hx-online').waitFor({ state: 'visible', timeout: 30000 });
    await page.waitForFunction(n => window.__billboardEvents.filter(e => e.kind === 'remote' && e.active === 'Серверный щит').length > n, remoteBefore, { timeout: 30000 });
    const whileOnline = JSON.parse(await page.evaluate(() => localStorage.getItem('losgorod_save')));
    assert.equal(whileOnline.money, 765432);
    assert.equal(whileOnline.inventory.water, 8);
    assert.equal(whileOnline.localBank, 1234);
    assert.equal(whileOnline.quest.step, 1);
    await page.keyboard.press('Backquote');
    await expectCash(765432);
    await page.locator('.hx-online').waitFor({ state: 'hidden', timeout: 30000 });
    assert(await page.evaluate(() => window.__billboardEvents.some(e => e.kind === 'solo' && e.active === 'Локальный щит')),
      'returning from real online restores the local billboard in memory');
    assert.equal(await page.evaluate(() => localStorage.getItem('losgorod_ads')), savedAds);
    await toMenu();
    const beforeWalk = await page.evaluate(() => localStorage.getItem('losgorod_save'));
    const onlineLook = JSON.parse(await page.evaluate(() => localStorage.getItem('losgorod_save_online_solobrowser'))).look;
    await page.evaluate(() => { window.__forceGameDown = true; });
    await page.getByRole('button', { name: '▶ Играть онлайн', exact: true }).click();
    const down = page.getByRole('dialog');
    await down.getByRole('button', { name: '🚗 Прогуляться офлайн' }).waitFor({ timeout: 15000 });
    assert(await down.getByRole('button', { name: '🎮 Одиночная игра' }).isVisible());
    await down.getByRole('button', { name: '🚗 Прогуляться офлайн' }).click();
    await page.locator('.walk-bar').waitFor({ state: 'visible', timeout: 120000 });
    await page.getByRole('button', { name: /Действия/ }).click();
    await page.getByRole('button', { name: '🔑 Настроить автовход' }).click();
    await page.locator('#walk-nick').fill('SoloBrowser');
    await page.locator('#walk-password').fill('local-test-password');
    await page.getByRole('button', { name: 'Сохранить для автовхода' }).click();
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('local-test-password')), false, 'walk credentials stay in memory');
    assert.equal(await page.evaluate(() => localStorage.getItem('losgorod_save')), beforeWalk);
    await page.getByRole('button', { name: /Действия/ }).click();
    const reconnect = page.getByRole('button', { name: '🔄 Переподключиться' });
    await waitFor(() => reconnect.isEnabled(), 'walk availability check idle');
    await reconnect.evaluate(button => { window.__forceGameDown = false; button.click(); });
    await page.locator('.walk-bar').waitFor({ state: 'hidden', timeout: 120000 });
    await expectCash(20000);
    await page.locator('.hx-online').waitFor({ state: 'visible', timeout: 120000 });
    const restoredLogin = serverFrames.filter(f => f.type === 'login_success').at(-1);
    assert(restoredLogin?.state?.customized, 'walk return must load the existing server account');
    assert.deepEqual(restoredLogin.state.look, onlineLook, 'walk must restore the server character, not its temporary avatar');
    assert.equal(await page.evaluate(() => localStorage.getItem('losgorod_save')), beforeWalk);
    assert.equal(await page.evaluate(() => localStorage.getItem('losgorod_ads')), savedAds);
    await toMenu();
    assert.equal(await page.evaluate(() => localStorage.getItem('losgorod_save')), beforeWalk);
    assert.deepEqual(await page.evaluate(() => window.__blockedSockets), []);
    assert.deepEqual(blocked, []);
    assert.deepEqual(errors, []);
    console.log('✓ Chromium/WebGL + реальный локальный сервер/SQLite: соло без сокета, продолжение, онлайн-вход и возврат с сохранением всех слотов');
    console.log('✓ реклама сервера и соло изолированы, реальный сервер присылает щиты после авторизации');
    console.log('✓ временная прогулка → настоящий онлайн: автовход и серверный персонаж, одиночный слот не изменён');
    await context.close();

    // A completely new player must get the real solo character editor, and a
    // browser lifecycle event must persist the live world before a reload.
    const fresh = await browser.newContext({ viewport: { width: 1100, height: 700 } });
    const freshBlocked = [], freshErrors = [];
    await fresh.route('**/*', async route => {
      const url = new URL(route.request().url());
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin) { freshBlocked.push(url.origin); return route.abort(); }
      await route.continue();
    });
    await fresh.addInitScript(() => {
      localStorage.setItem('losgorod_settings', JSON.stringify({ quality: 'low', control: 'pc', effects: false,
        shadows: false, drawDistance: 180, traffic: 0.2, peds: 0.2, autoQuality: false, muted: true }));
      window.__gameSockets = [];
      const Native = window.WebSocket;
      window.WebSocket = new Proxy(Native, { construct(Target, args) {
        const url = new URL(String(args[0]), location.href);
        if (url.host !== location.host) { window.__gameSockets.push(url.origin); throw Error('Blocked game socket in solo'); }
        return Reflect.construct(Target, args);
      } });
    });
    const freshPage = await fresh.newPage();
    freshPage.on('pageerror', error => freshErrors.push(String(error)));
    await freshPage.goto(origin, { waitUntil: 'domcontentloaded' });
    await freshPage.evaluate(async () => {
      const { Game } = await import('/src/game/game.ts');
      const init = Game.prototype.init;
      Game.prototype.init = function (...args) { window.__freshGame = this; return init.apply(this, args); };
    });
    await freshPage.getByRole('button', { name: '🎮 Одиночная игра', exact: true }).click();
    const firstSkip = freshPage.getByRole('button', { name: 'Пропустить ⏭' });
    const editor = freshPage.getByRole('heading', { name: 'Создание персонажа' });
    await firstSkip.or(editor).first().waitFor({ state: 'visible', timeout: 120000 });
    if (await firstSkip.isVisible()) await firstSkip.click();
    await editor.waitFor({ state: 'visible', timeout: 60000 });
    await freshPage.getByRole('button', { name: '👩 Женский', exact: true }).click();
    await freshPage.locator('.ce-body').getByRole('button', { name: '#c68642', exact: true }).click();
    await freshPage.getByRole('button', { name: '✔ Готово' }).click();
    await editor.waitFor({ state: 'hidden', timeout: 30000 });
    let freshSave = JSON.parse(await freshPage.evaluate(() => localStorage.getItem('losgorod_save')));
    assert.equal(freshSave.look.gender, 'f'); assert.equal(freshSave.look.skin, '#c68642'); assert(freshSave.customized);
    await freshPage.evaluate(() => {
      window.__freshGame.state.money = 98765;
      window.__freshGame.state.inventory.water = 13;
      window.dispatchEvent(new Event('pagehide'));
    });
    freshSave = JSON.parse(await freshPage.evaluate(() => localStorage.getItem('losgorod_save')));
    assert.equal(freshSave.money, 98765); assert.equal(freshSave.inventory.water, 13);
    await freshPage.reload({ waitUntil: 'domcontentloaded' });
    await freshPage.getByRole('button', { name: '🎮 Одиночная игра', exact: true }).click();
    const secondSkip = freshPage.getByRole('button', { name: 'Пропустить ⏭' });
    const freshHud = freshPage.locator('.hx-money');
    await secondSkip.or(freshHud).first().waitFor({ state: 'visible', timeout: 120000 });
    if (await secondSkip.isVisible()) await secondSkip.click();
    await freshPage.waitForFunction(() => Number((document.querySelector('.hx-money')?.textContent || '').replace(/[^0-9]/g, '')) === 98765, null, { timeout: 60000 });
    assert.equal(await editor.isVisible(), false, 'a restored character does not reopen the editor');
    freshSave = JSON.parse(await freshPage.evaluate(() => localStorage.getItem('losgorod_save')));
    assert.equal(freshSave.look.gender, 'f'); assert.equal(freshSave.inventory.water, 13);
    assert.deepEqual(await freshPage.evaluate(() => window.__gameSockets), []);
    assert.deepEqual(freshBlocked, []); assert.deepEqual(freshErrors, []);
    await fresh.close();
    console.log('✓ новый одиночный персонаж: редактор, сохранение при pagehide и восстановление после перезагрузки');

    // Check the two main choices at small portrait and landscape viewports.
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      const mobile = await browser.newContext({ viewport, isMobile: true, hasTouch: true });
      const mobilePage = await mobile.newPage();
      await mobilePage.goto(origin, { waitUntil: 'domcontentloaded' });
      for (const name of ['▶ Играть онлайн', '🎮 Одиночная игра']) {
        const button = mobilePage.getByRole('button', { name, exact: true });
        await button.scrollIntoViewIfNeeded();
        const box = await button.boundingBox();
        assert(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1,
          `mobile button ${name} does not fit ${viewport.width}x${viewport.height}: ${JSON.stringify(box)}`);
      }
      await mobile.close();
    }
    console.log('✓ эмуляция мобильного меню: обе кнопки помещаются в портретном и альбомном положениях');
  } catch (e) {
    if (page) console.error('Текущий экран:', (await page.locator('body').innerText().catch(() => '')).slice(0, 700).replace(/\n/g, ' | '));
    throw e;
  } finally {
    if (browser) await browser.close();
    if (vite) await vite.close();
    if (proc.exitCode === null && proc.signalCode === null) { const done = new Promise(resolve => proc.once('exit', resolve)); proc.kill('SIGTERM'); await done; }
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
