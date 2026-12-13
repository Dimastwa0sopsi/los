'use strict';
// The real Game is advanced at a fixed timestep using browser keyboard events.
// This is a local Chromium/WebGL fixture, not a physical-device playtest.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const chrome = [process.env.CHROME_BIN, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/tmp/chromium']
  .find(p => p && fs.existsSync(p));
if (!chrome) throw Error('Chromium is required: set CHROME_BIN');
const out = process.env.VISUAL_OUT || '.check/beach-sports';
fs.mkdirSync(out, { recursive: true });

(async () => {
  const { createServer } = await import('vite');
  const server = await createServer({ configFile: 'vite.config.ts', server: { host: '127.0.0.1', port: 0, hmr: false, watch: { ignored: ['**'] } }, logLevel: 'error' });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--use-angle=swiftshader'] });
    const page = await browser.newPage({ viewport: { width: 1200, height: 760 } }), errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text() + (m.location().url ? ` · ${m.location().url}` : '')); });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/world-visual-browser/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.worldFixture, null, { timeout: 120000 });
    const call = (name, ...args) => page.evaluate(([n, a]) => window.worldFixture[n](...a), [name, args]);
    const hold = async (key, ticks) => {
      await page.keyboard.down(key);
      const result = await call('beachSportsTicks', ticks);
      await page.keyboard.up(key);
      return result;
    };

    // Running at one side of a net and crouch-walking into the other must
    // stop at the same visible mesh. Keys go through the real Input listeners.
    const first = await call('beachSportsStart', 0, -1, -1.85);
    await page.keyboard.down('Shift');
    await page.keyboard.down('w');
    const sprint = await call('beachSportsTicks', 5);
    assert(sprint.heldW && sprint.heldRun && !sprint.crouch && sprint.z - first.player.z > .9, 'run input or speed was not applied');
    const running = await call('beachSportsTicks', 40);
    await page.keyboard.up('w');
    await page.keyboard.up('Shift');
    assert(Math.abs(running.x - first.player.x) < .01 && Math.abs(running.z - (first.net.z - .48)) < .03, 'running crossed the first net');
    const view = await call('beachSportsView', 0);
    assert(view.visiblePixels > 100, `net is not visible in WebGL: ${view.visiblePixels}`);
    await page.screenshot({ path: path.join(out, 'net-player.png') });

    const second = await call('beachSportsStart', 1, 1, 1.85);
    await page.keyboard.press('c');
    await page.keyboard.down('w');
    const lowStart = await call('beachSportsTicks', 10);
    assert(lowStart.heldW && lowStart.crouch && Math.abs(second.player.z - lowStart.z - .5) < .03, 'crouch input or speed was not applied');
    const crouching = await call('beachSportsTicks', 90);
    await page.keyboard.up('w');
    assert(Math.abs(crouching.x - second.player.x) < .01 && Math.abs(crouching.z - (second.net.z + .48)) < .03, 'crouching crossed the second net');

    for (const side of [-1, 1]) {
      // First walk the whole corridor beside both barriers.
      const start = await call('beachSportsStart', 0, -1, side * 4.5);
      const corridor = await hold('w', 140);
      assert(corridor.heldW && Math.abs(corridor.x - start.player.x) < .03, 'corridor deviated');
      assert(corridor.z > start.net.z + 9.8, `corridor ${side} is blocked`);

      // Then walk around the same end into the court, without teleporting
      // between legs, and verify the opposite net stops the character.
      await call('beachSportsStart', 0, -1, side * 4.5);
      const around = await hold('w', 50);
      assert(around.z > start.net.z + 1.5 && around.z < start.net.z + 3, 'did not round the net');
      const inward = await hold(side < 0 ? 'a' : 'd', 50);
      assert(Math.abs(inward.x - start.net.x) < .3 && Math.abs(inward.z - around.z) < .03, 'did not enter the court');
      const stopped = await hold('w', 90);
      assert(Math.abs(stopped.z - (start.net.z + 8 - .48)) < .03, 'opposite net did not stop player in the court');
      console.log(`✓ Game/WebGL: проход вокруг ${side < 0 ? 'левого' : 'правого'} края и вход на площадку`);
    }
    assert.deepEqual(errors, [], 'browser errors');
    console.log(`✓ настоящий игровой цикл: бег и присед у сеток; видимых пикселей сетки ${view.visiblePixels}. Тики постановочные.`);
  } finally {
    if (browser) await browser.close();
    await server.close();
  }
})().catch(e => {
  console.error(e);
  // Surface the useful assertion or browser error in the GitHub check, even
  // when the raw job log is inaccessible. This does not change the exit code.
  if (process.env.GITHUB_ACTIONS) {
    const detail = String(e?.stack || e).slice(0, 4000).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    console.error(`::error title=Beach sports browser check::${detail}`);
  }
  process.exitCode = 1;
});
