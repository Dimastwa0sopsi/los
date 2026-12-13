'use strict';
// Staged real Game/WebGL + disposable server. Checks actual application of
// admin messages; not a Google Colab, WAN, or physical-phone test.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');
const WebSocket = require('ws');
const Database = require('better-sqlite3');
const chrome = [process.env.CHROME_BIN, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/tmp/chromium'].find(p => p && fs.existsSync(p));
if (!chrome) throw Error('Chromium is required: set CHROME_BIN');
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer(); s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const port = s.address().port; s.close(() => resolve(port)); });
});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn, label, timeout=10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const value = await fn(); if (value) return value; await delay(40); }
  throw Error('Timeout: ' + label);
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'los-admin-browser-'));
  const serverDir = path.join(dir, 'server'), db = path.join(dir, 'game.db');
  fs.cpSync(path.join(process.cwd(), 'server'), serverDir, { recursive:true });
  fs.writeFileSync(path.join(serverDir, 'package.json'), '{"type":"commonjs"}');
  const port = await freePort(), token = 'local-admin-browser-test';
  const env = {PATH:process.env.PATH, HOME:dir, LANG:'C.UTF-8',
    NODE_PATH:[path.join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
    PORT:String(port), DB_FILE:db, ADMIN_TOKEN:token, LOS_TEST_MODE:'1', GAME_SITE:'http://127.0.0.1/play'};
  const proc = spawn(process.execPath, [path.join(serverDir,'server.js')], {cwd:dir,env});
  let log='',browser,vite,target;
  proc.stdout.on('data',d=>{log+=String(d);}); proc.stderr.on('data',d=>{log+=String(d);});
  const base=`http://127.0.0.1:${port}`, headers={'x-admin-token':token,'content-type':'application/json'};
  async function state() { return (await fetch(base+'/admin/state',{headers})).json(); }
  async function admin(action,name,extra={}) {
    const r=await (await fetch(base+'/admin/action',{method:'POST',headers,body:JSON.stringify({action,name,...extra})})).json();
    assert(r.ok, JSON.stringify(r)); return r;
  }
  try {
    await waitFor(async()=>{try{return (await fetch(base+'/version')).ok;}catch{return false;}},'server '+log);
    // A real second player supplies the destination's server-side position.
    const messages=[]; target=new WebSocket(`ws://127.0.0.1:${port}`);
    target.on('message',raw=>{try{messages.push(JSON.parse(String(raw)));}catch{}});
    await waitFor(()=>messages.find(m=>m.type==='hello'),'target hello');
    target.send(JSON.stringify({type:'login',mode:'register',name:'AdminTarget',password:'local-test-password'}));
    const other=await waitFor(()=>messages.find(m=>m.type==='login_success'),'target login');
    target.send(JSON.stringify({type:'move',x:-210,z:480,rot:0}));
    await waitFor(async()=>(await state()).players.some(p=>p.name==='AdminTarget'&&p.pos_x===-210),'target position');

    const {createServer}=await import('vite'),vitePort=await freePort();
    vite=await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:vitePort,strictPort:true,hmr:{clientPort:vitePort},watch:{ignored:['**']}},logLevel:'error'});
    await vite.listen();
    const origin=`http://127.0.0.1:${vite.httpServer.address().port}`, socket=`ws://127.0.0.1:${port}`;
    browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const ctx=await browser.newContext({viewport:{width:900,height:600}}),blocked=[],errors=[];
    await ctx.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if((url.protocol==='http:'||url.protocol==='https:')&&url.origin!==origin){blocked.push(url.origin);return route.abort();}
      await route.continue();
    });
    await ctx.addInitScript(allowed=>{
      window.__blockedSockets=[];const Native=window.WebSocket;
      window.WebSocket=new Proxy(Native,{construct(Target,args){
        const u=new URL(String(args[0]),location.href);
        if(u.protocol!=='ws:'||!allowed.includes(u.host)){window.__blockedSockets.push(u.origin);throw Error('Blocked external WebSocket');}
        return Reflect.construct(Target,args);
      }});
    },[`127.0.0.1:${port}`,`127.0.0.1:${vitePort}`]);
    const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
    await page.goto(origin+'/scripts/world-visual-browser/?fixtureSeed=333',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.worldFixture,null,{timeout:120000});
    await page.evaluate(url=>window.worldFixture.beachConnect(url,'BrowserAdmin'),socket);
    await page.waitForFunction(()=>window.worldFixture.beachOnlineStatus().ready,null,{timeout:30000});
    const me=await waitFor(async()=>(await state()).players.find(p=>p.name==='BrowserAdmin'),'browser player');
    const send=(action,extra={})=>admin(action,'BrowserAdmin',{playerId:me.id,...extra});

    await page.evaluate(()=>window.worldFixture.adminSetVitals(25,10,20,15));
    await send('player_heal');
    await page.waitForFunction(()=>{const s=window.worldFixture.adminState();return s.health===100&&s.energy>=60&&s.food===10;},null,{timeout:10000});
    await send('player_starve');
    await page.waitForFunction(()=>{const s=window.worldFixture.adminState();return s.food<=4&&s.water<=4&&s.energy<=8;},null,{timeout:10000});
    await send('player_feed');
    await page.waitForFunction(()=>{const s=window.worldFixture.adminState();return s.food===100&&s.water===100&&s.energy===100&&s.health===100;},null,{timeout:10000});
    await send('item_give',{item:'bread',qty:200});
    await page.waitForFunction(()=>window.worldFixture.adminState().inventory.bread===200,null,{timeout:10000});
    await send('item_give',{item:'ammo',qty:1});
    await page.waitForFunction(()=>window.worldFixture.adminState().ammoBy.p===30,null,{timeout:10000});
    // Wait for the client's actual account snapshot to be acknowledged and stored.
    await waitFor(()=>{
      const connection=new Database(db,{readonly:true});
      try {
        const row=connection.prepare('SELECT state_json FROM accounts WHERE login_key=?').get('browseradmin');
        const s=row?.state_json && JSON.parse(row.state_json);
        return s && s.inventory?.bread===200 && s.ammoBy?.p===30;
      } finally { connection.close(); }
    },'saved item and ammunition snapshot');

    const inside=await page.evaluate(()=>window.worldFixture.adminEnterInterior());
    assert(inside.inside && inside.location);
    await send('tp_player',{target:'AdminTarget',targetId:other.player.id});
    await page.waitForFunction(()=>{const s=window.worldFixture.adminState();return !s.inside&&!s.location&&s.x===-210&&s.z===480&&s.worldVisible;},null,{timeout:10000});
    assert((await page.evaluate(()=>window.worldFixture.adminEnterInterior())).inside);
    await send('player_respawn');
    await page.waitForFunction(()=>{const s=window.worldFixture.adminState();return !s.inside&&!s.location&&s.x===516&&s.z===491.5&&s.health===100&&s.worldVisible;},null,{timeout:10000});
    await send('player_kill');
    await page.waitForFunction(()=>window.worldFixture.adminState().health===0,null,{timeout:10000});
    assert.deepEqual(await page.evaluate(()=>window.__blockedSockets),[]);
    assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
    console.log('✓ реальная игра/WebGL + сервер: лечение, сытость, голод, убийство, 200 предметов, патроны и телепорт из интерьера');
    console.log('✓ клиент сохранил выданные предметы и боезапас в отдельной SQLite-базе');
  } finally {
    if(target) target.terminate();
    if(browser) await browser.close(); if(vite) await vite.close();
    if(proc.exitCode===null&&proc.signalCode===null){const stopped=new Promise(resolve=>proc.once('exit',resolve));proc.kill();await stopped;}
    fs.rmSync(dir,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
