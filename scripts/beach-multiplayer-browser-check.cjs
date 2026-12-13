'use strict';
// Two actual Game instances in isolated Chromium contexts, communicating over
// a disposable loopback WebSocket/SQLite server. Time-of-day and pedestrian
// ticks are accelerated in the fixture; this is not a Colab or phone test.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const {createServer:netServer}=require('node:net');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {chromium}=require('playwright-core');
const chrome=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/tmp/chromium'].find(p=>p&&fs.existsSync(p));
if(!chrome)throw Error('Chromium is required: set CHROME_BIN');
const unusedPort=()=>new Promise((resolve,reject)=>{const s=netServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port));});});
(async()=>{
  const dir=fs.mkdtempSync(path.join(tmpdir(),'los-beach-browsers-'));
  const serverDir=path.join(dir,'server');fs.cpSync(path.join(process.cwd(),'server'),serverDir,{recursive:true});
  fs.writeFileSync(path.join(serverDir,'package.json'),'{"type":"commonjs"}');
  const port=await unusedPort();
  const env={...process.env,NODE_PATH:[path.join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
    PORT:String(port),DB_FILE:path.join(dir,'game.db'),ADMIN_TOKEN:'isolated-test',LOS_TEST_MODE:'1',
    GH_TOKEN:'',PUBLIC_URL:'',LOS_TEST_PUBLIC_URL_FILE:'',GAME_SITE:'http://127.0.0.1/play'};
  const proc=spawn(process.execPath,[path.join(serverDir,'server.js')],{cwd:dir,env});
  let browser,vite;
  try{
    await new Promise((resolve,reject)=>{
      let text='';const timer=setTimeout(()=>reject(Error('server startup timeout: '+text)),12000);
      const data=d=>{text+=d.toString();if(text.includes('Los-Gorod server on')){clearTimeout(timer);resolve();}};
      proc.stdout.on('data',data);proc.stderr.on('data',data);proc.once('exit',code=>{clearTimeout(timer);reject(Error('test server exited '+code+': '+text));});
    });
    const {createServer}=await import('vite');
    const vitePort=await unusedPort();
    vite=await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:vitePort,strictPort:true,hmr:{clientPort:vitePort},watch:{ignored:['**']}},logLevel:'error'});
    await vite.listen();
    const origin=`http://127.0.0.1:${vite.httpServer.address().port}`,socket=`ws://127.0.0.1:${port}`;
    browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const pages=[],contexts=[],errors=[],blocked=[];
    for(let i=0;i<2;i++){
      const ctx=await browser.newContext({viewport:{width:900,height:600}});contexts.push(ctx);
      await ctx.route('**/*',async route=>{
        const url=new URL(route.request().url());
        if((url.protocol==='http:'||url.protocol==='https:')&&url.origin!==origin){blocked.push(url.origin);return route.abort();}
        await route.continue();
      });
      await ctx.addInitScript(allowed=>{
        window.__blockedSockets=[];const Native=window.WebSocket;
        window.WebSocket=new Proxy(Native,{construct(Target,args){
          const u=new URL(String(args[0]),location.href);
          if(u.protocol!=='ws:' || !allowed.includes(u.host)){window.__blockedSockets.push(u.origin);throw Error('Blocked external WebSocket');}
          return Reflect.construct(Target,args);
        }});
      },[`127.0.0.1:${port}`,`127.0.0.1:${vitePort}`]);
      const page=await ctx.newPage();pages.push(page);
      page.on('pageerror',e=>errors.push(String(e)));
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
      await page.goto(origin+`/scripts/world-visual-browser/?fixtureSeed=${i===0?101:202}`,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>!!window.worldFixture,null,{timeout:120000});
      await page.evaluate(([url,nick])=>window.worldFixture.beachConnect(url,nick),[socket,i===0?'BrowserBeachA':'BrowserBeachB']);
      await page.waitForFunction(()=>window.worldFixture.beachOnlineStatus().ready,{timeout:30000});
    }
    const [a,b]=pages;
    await Promise.all(pages.map(p=>p.waitForFunction(()=>window.worldFixture.beachOnlineStatus().players===1,{timeout:15000})));
    // Broadcast each position, then consume the other player's state.
    await a.evaluate(()=>window.worldFixture.beachOnlinePulse(true,2));
    await b.evaluate(()=>window.worldFixture.beachOnlinePulse(true,2));
    await Promise.all(pages.map(p=>p.waitForFunction(()=>window.worldFixture.beachOnlineStatus().peerPackets.some(r=>Math.abs(r.x+210)<1 && Math.abs(r.z-480)<1),{timeout:15000})));
    await a.evaluate(()=>window.worldFixture.beachOnlinePulse(true,2));
    await b.evaluate(()=>window.worldFixture.beachOnlinePulse(true,2));
    let host=await a.evaluate(()=>window.worldFixture.beachOnlineStatus());
    let guest=await b.evaluate(()=>window.worldFixture.beachOnlineStatus());
    assert(host.id<guest.id);assert.equal(host.peerCount,1);assert.equal(guest.peerCount,1);
    assert(Math.abs(guest.peerPositions[0].x+210)<1 && Math.abs(guest.peerPositions[0].z-480)<1,'guest has not received host position');
    await a.evaluate(()=>window.worldFixture.beachOnlinePulse(true,10));
    await b.waitForFunction(()=>window.worldFixture.beachOnlineStatus().beachCopies>5,{timeout:15000});
    await b.evaluate(()=>window.worldFixture.beachOnlinePulse(true,3));
    guest=await b.evaluate(()=>window.worldFixture.beachOnlineStatus());
    assert.equal(guest.local,0,'the second browser must suppress local beach duplicates');
    assert(guest.visibleCopies>5 && guest.swimmingCopies>0);
    assert(guest.copyDetails.every(p=>p.owner===host.id && p.shoes==='@barefoot'));
    const view=await b.evaluate(()=>window.worldFixture.beachOnlineView());
    assert.equal(view.state,'swim');assert(view.depth>=.55 && view.visiblePixels>30);
    fs.mkdirSync('.check/beach-npc-visual',{recursive:true});await b.screenshot({path:'.check/beach-npc-visual/network-swimmer.png'});
    console.log(`✓ два браузера: ${guest.beachCopies} сетевых пляжных NPC, ${guest.swimmingCopies} видимых пловцов, ${view.visiblePixels} пикселей персонажа`);

    // A staged time transition runs the real PedSystem in the owner Game.
    await b.evaluate(()=>window.worldFixture.beachOnlinePulse(false,1));
    host=await a.evaluate(()=>window.worldFixture.beachOnlinePulse(false,3000));
    assert.equal(host.local,0,'owner still has visible beach visitors after night');
    await b.waitForFunction(()=>window.worldFixture.beachOnlineStatus().beachCopies===0,{timeout:15000});
    await b.evaluate(()=>window.worldFixture.beachOnlinePulse(true,1));
    host=await a.evaluate(()=>window.worldFixture.beachOnlinePulse(true,4000));
    assert(host.local>5,'owner did not repopulate beach');
    await b.waitForFunction(()=>window.worldFixture.beachOnlineStatus().beachCopies>5,{timeout:15000});
    await b.evaluate(()=>window.worldFixture.beachOnlinePulse(true,3));
    guest=await b.evaluate(()=>window.worldFixture.beachOnlineStatus());assert.equal(guest.local,0);

    // Stage the same person in each Game, then move the lower-ID owner across
    // the 200 m ownership boundary. Relay and player positions are real; the
    // teleports and simulation ticks are controlled by this fixture.
    await Promise.all(pages.map(p=>p.evaluate(()=>window.worldFixture.beachBoundaryPrepare())));
    const guestPosition={x:-225,z:480};
    for(const distance of [180,199,200,200.1,210]){
      const ownerPosition={x:guestPosition.x+distance,z:guestPosition.z}, owned=distance<=200;
      await a.evaluate(pos=>window.worldFixture.beachOnlinePulse(true,1,pos),ownerPosition);
      await b.waitForFunction(pos=>window.worldFixture.beachOnlineStatus().peerPackets.some(r=>Math.abs(r.x-pos.x)<.02 && Math.abs(r.z-pos.z)<.02),ownerPosition,{timeout:15000});
      await b.evaluate(pos=>window.worldFixture.beachOnlinePulse(true,1,pos),guestPosition);
      await b.waitForFunction(count=>window.worldFixture.beachOnlineStatus().beachCopies===count,owned?1:0,{timeout:15000});
      await b.evaluate(pos=>window.worldFixture.beachOnlinePulse(true,1,pos),guestPosition);
      guest=await b.evaluate(()=>window.worldFixture.beachOnlineStatus());
      assert.equal(guest.local,owned?0:1,`incorrect local ownership at ${distance} m`);
      assert.equal(guest.beachCopies,owned?1:0,`missing or duplicated copy at ${distance} m`);
      if(owned)assert.equal(guest.visibleCopies,1,`network NPC not rendered at ${distance} m`);
    }
    console.log('✓ два Game/WebGL: передача NPC через прежний разрыв и обе стороны границы 200 м');

    await a.evaluate(()=>window.worldFixture.beachOnlineDisconnect());
    await b.waitForFunction(()=>window.worldFixture.beachOnlineStatus().players===0,{timeout:15000});
    await b.evaluate(pos=>window.worldFixture.beachOnlinePulse(true,1,pos),guestPosition);
    await b.evaluate(pos=>window.worldFixture.beachOnlinePulse(true,3,pos),guestPosition);
    guest=await b.evaluate(()=>window.worldFixture.beachOnlineStatus());
    assert.equal(guest.beachCopies,0);assert.equal(guest.local,1,'second browser did not resume its own NPC after the owner left');
    for(const p of pages)assert.deepEqual(await p.evaluate(()=>window.__blockedSockets),[]);
    assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
    console.log('✓ два реальных Game/WebGL: сетевые снимки, ночь/день и смена владельца; сервер и база временные');
  }finally{
    if(browser)await browser.close();if(vite)await vite.close();
    if(proc.exitCode===null&&proc.signalCode===null){const stopped=new Promise(resolve=>proc.once('exit',resolve));proc.kill();await stopped;}
    fs.rmSync(dir,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
