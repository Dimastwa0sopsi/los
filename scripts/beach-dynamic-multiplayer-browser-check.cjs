'use strict';
// Three real Game/WebGL instances with a disposable loopback relay. Movement
// and time are deliberately staged; this is not a WAN or physical-phone test.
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
  const dir=fs.mkdtempSync(path.join(tmpdir(),'los-beach-dynamic-browsers-'));
  const serverDir=path.join(dir,'server');fs.cpSync(path.join(process.cwd(),'server'),serverDir,{recursive:true});
  fs.writeFileSync(path.join(serverDir,'package.json'),'{"type":"commonjs"}');
  const port=await unusedPort();
  const env={...process.env,NODE_PATH:[path.join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
    PORT:String(port),DB_FILE:path.join(dir,'game.db'),ADMIN_TOKEN:'isolated-test',LOS_TEST_MODE:'1',
    GH_TOKEN:'',PUBLIC_URL:'',LOS_TEST_PUBLIC_URL_FILE:'',GAME_SITE:'http://127.0.0.1/play'};
  const proc=spawn(process.execPath,[path.join(serverDir,'server.js')],{cwd:dir,env});
  let browser,vite;
  try {
    await new Promise((resolve,reject)=>{
      let text='';const timer=setTimeout(()=>reject(Error('server startup timeout: '+text)),12000);
      const data=d=>{text+=d.toString();if(text.includes('Los-Gorod server on')){clearTimeout(timer);resolve();}};
      proc.stdout.on('data',data);proc.stderr.on('data',data);
      proc.once('exit',code=>{clearTimeout(timer);reject(Error('test server exited '+code+': '+text));});
    });
    const {createServer}=await import('vite'),vitePort=await unusedPort();
    vite=await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:vitePort,strictPort:true,hmr:{clientPort:vitePort},watch:{ignored:['**']}},logLevel:'error'});
    await vite.listen();
    const origin=`http://127.0.0.1:${vite.httpServer.address().port}`,socket=`ws://127.0.0.1:${port}`;
    browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const pages=[],errors=[],blocked=[],lateFar={x:188,z:490};
    let lateOwnerSetup;
    for(let i=0;i<3;i++) {
      const ctx=await browser.newContext({viewport:{width:900,height:600}});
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
      await page.goto(origin+`/scripts/world-visual-browser/?fixtureSeed=${101+i*101}`,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>!!window.worldFixture,null,{timeout:120000});
      await page.evaluate(([url,nick])=>window.worldFixture.beachConnect(url,nick),[socket,`DynamicBeach${i}`]);
      await page.waitForFunction(()=>window.worldFixture.beachOnlineStatus().ready,null,{timeout:30000});
      if(i===0) {
        // The first client experiences sunset alone and already retires its
        // visitor before either of the other real clients has logged in.
        await page.evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),lateFar);
        lateOwnerSetup=await page.evaluate(()=>window.worldFixture.beachTransitionPrepare('departure'));
        await page.evaluate(()=>window.worldFixture.beachDynamicSetDay(false));
        const s=await page.evaluate(()=>window.worldFixture.beachDynamicStep(1));
        assert.equal(s.local.state,'gone');
      }
    }
    const [owner,walker,driver]=pages;
    await Promise.all(pages.map(p=>p.waitForFunction(()=>window.worldFixture.beachOnlineStatus().players===2,null,{timeout:15000})));
    const ownerPos={x:28,z:480},walkPos={x:-162,z:480},otherPos={x:-153,z:480};
    const lateWalkerPos={x:-155,z:495},lateDriverPos={x:-150,z:495};
    for(const [p,pos] of [[owner,lateFar],[walker,lateWalkerPos],[driver,lateDriverPos]])
      await p.evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),pos);
    for(const p of pages) await p.waitForFunction(()=>window.worldFixture.beachDynamicStatus().packets.length===2 &&
      window.worldFixture.beachDynamicStatus().packets.every(q=>q.z>=489 && q.z<=496),null,{timeout:15000});
    for(const [p,pos] of [[owner,lateFar],[walker,lateWalkerPos],[driver,lateDriverPos]])
      await p.evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),pos);
    const initial=await Promise.all(pages.map(p=>p.evaluate(()=>window.worldFixture.beachDynamicStatus())));
    const [ownerId,walkerId,driverId]=initial.map(s=>s.id);
    assert(ownerId<walkerId && walkerId<driverId);
    const ids=[ownerId,walkerId,driverId];
    // Position messages and remote interpolation use the real Game network;
    // moving the actors and advancing the simulation are deliberately staged.
    const placeAll=async positions=>{
      for(let i=0;i<pages.length;i++) await pages[i].evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),positions[i]);
      for(let i=0;i<pages.length;i++) {
        const peers=ids.map((id,j)=>({id,...positions[j]})).filter(q=>q.id!==ids[i]);
        await pages[i].waitForFunction(peers=>peers.every(want=>window.worldFixture.beachDynamicStatus().packets.some(got=>
          got.id===want.id && Math.abs(got.x-want.x)<.02 && Math.abs(got.z-want.z)<.02)),peers,{timeout:15000});
      }
      for(let i=0;i<pages.length;i++) await pages[i].evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),positions[i]);
    };
    const waitCopy=async (page,id,uid,absentId,absentUid)=>page.waitForFunction(({id,uid,absentId,absentUid})=>{
      const copies=window.worldFixture.beachDynamicStatus().copies;
      return copies.some(q=>q.owner===id && q.uid===uid) &&
        (absentId===undefined || !copies.some(q=>q.owner===absentId && q.uid===absentUid));
    },{id,uid,absentId,absentUid},{timeout:15000});

    // Both observers actually joined after the first client's staged sunset.
    // Their local UID and appearance deliberately differ from the first
    // client's retired slot, as they can with different game settings.
    const lateGuest=await walker.evaluate(()=>window.worldFixture.beachTransitionPrepare('departure',1000,918273));
    await driver.evaluate(()=>window.worldFixture.beachTransitionPrepare('departure',2000,812345));
    assert.notEqual(lateGuest.uid,lateOwnerSetup.uid);
    for(const p of [walker,driver])await p.evaluate(()=>window.worldFixture.beachDynamicSetDay(false));
    let lateLocal=await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    const lateOther=await driver.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    assert(lateLocal.local.active && lateLocal.local.state==='leave');
    assert.equal(lateOther.local.active,false);
    await waitCopy(owner,walkerId,lateGuest.uid);
    let lateOld=await owner.evaluate(()=>window.worldFixture.beachDynamicGameStep());
    assert.equal(lateOld.local.state,'gone');
    await placeAll([{x:28,z:490},lateWalkerPos,lateDriverPos]);
    let lateNew=await owner.evaluate(()=>window.worldFixture.beachDynamicGameStep());
    assert(lateNew.local.active && lateNew.local.state==='leave','late observer saw the visitor disappear');
    assert.equal(lateNew.local.seed,lateGuest.seed,'appearance changed during late handover');
    assert(Math.hypot(lateNew.local.x-lateLocal.local.x,lateNew.local.z-lateLocal.local.z)<1,'late handover jumped');
    assert(!lateNew.copies.some(q=>q.owner===walkerId && q.uid===lateGuest.uid),'previous network model was not transferred');
    lateLocal=await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    assert.equal(lateLocal.local.active,false);
    await waitCopy(walker,ownerId,lateOwnerSetup.uid);
    await waitCopy(driver,ownerId,lateOwnerSetup.uid,walkerId,lateGuest.uid);
    await owner.waitForFunction(()=>window.worldFixture.beachDynamicStatus().handoverAcks>0,null,{timeout:15000});
    // The render loop is paused here. Advance wall time and an actual Game
    // tick to check that the short replay guard is eventually cleaned up.
    await owner.waitForTimeout(800);
    assert.equal((await owner.evaluate(()=>window.worldFixture.beachDynamicGameStep())).handoverClaims,0);
    await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    const lateView=await walker.evaluate(([id,uid])=>window.worldFixture.beachDynamicView(id,uid),[ownerId,lateOwnerSetup.uid]);
    assert(lateView.visiblePixels>30);
    console.log(`✓ три Game/WebGL: поздний вход после заката, передача NPC с другой внешностью и UID (${lateView.visiblePixels} пикселей)`);

    // Repeat with the difficult message order: the old owner's NPC moves
    // slightly since its last snapshot and is suppressed before the new
    // owner's next Game.update. The empty packet really goes through the
    // relay; only the positions and tick order are deliberately staged.
    await placeAll([lateFar,{x:240,z:490},{x:260,z:490}]);
    const raceOwner=await owner.evaluate(()=>window.worldFixture.beachTransitionPrepare('departure',0,111111));
    await owner.evaluate(()=>window.worldFixture.beachDynamicSetDay(false));
    assert.equal((await owner.evaluate(()=>window.worldFixture.beachDynamicGameStep())).local.state,'gone');
    await placeAll([lateFar,lateWalkerPos,lateDriverPos]);
    const raceGuest=await walker.evaluate(()=>window.worldFixture.beachTransitionPrepare('departure',0,222222));
    await driver.evaluate(()=>window.worldFixture.beachTransitionPrepare('departure',0,333333));
    for(const p of [walker,driver])await p.evaluate(()=>window.worldFixture.beachDynamicSetDay(false));
    assert((await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1))).local.active);
    await driver.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    await owner.waitForFunction(({id,uid,seed})=>window.worldFixture.beachDynamicStatus().copies.some(q=>q.owner===id && q.uid===uid && q.seed===seed),
      {id:walkerId,uid:raceGuest.uid,seed:raceGuest.seed},{timeout:15000});
    const raceSource=(await owner.evaluate(()=>window.worldFixture.beachDynamicStatus())).copies.find(q=>q.owner===walkerId && q.uid===raceGuest.uid && q.seed===raceGuest.seed);
    const raceOutside={x:raceSource.tx+200.1,z:raceSource.tz};
    await placeAll([raceOutside,lateWalkerPos,lateDriverPos]);
    assert.equal((await owner.evaluate(()=>window.worldFixture.beachDynamicGameStep())).local.state,'gone');
    const suppressed=await walker.evaluate(position=>{
      window.worldFixture.beachDynamicStageVisitor(position);
      return window.worldFixture.beachDynamicStep(1);
    },{x:raceSource.tx+.5,z:raceSource.tz});
    assert.equal(suppressed.local.active,false);
    await owner.waitForFunction(()=>window.worldFixture.beachDynamicStatus().handoverPending>0,null,{timeout:15000});
    const raceEdge={x:raceSource.tx+200,z:raceSource.tz};
    const raceNew=await owner.evaluate(position=>window.worldFixture.beachDynamicGameStepAt(position),raceEdge);
    assert(raceNew.local.active && raceNew.local.state==='leave' && raceNew.local.seed===raceGuest.seed,
      'early empty packet erased the late visitor');
    assert(Math.abs(raceNew.local.x-raceEdge.x)+Math.abs(raceNew.local.z-raceEdge.z)>200,'visitor did not step beyond the boundary');
    for(const p of [walker,driver])await p.waitForFunction(({id,uid,seed,oldId,oldUid})=>{
      const copies=window.worldFixture.beachDynamicStatus().copies;
      return copies.some(q=>q.owner===id && q.uid===uid && q.seed===seed) && !copies.some(q=>q.owner===oldId && q.uid===oldUid);
    },{id:ownerId,uid:raceOwner.uid,seed:raceGuest.seed,oldId:walkerId,oldUid:raceGuest.uid},{timeout:15000});
    console.log('✓ три Game/WebGL: пустой снимок до тика, сохранённый NPC и передача сразу за 200 м');

    // A lower-ID future owner is initially beyond 220 m. Two actual clients
    // watch a departure, then ownership moves to the approaching player and
    // back. This previously discarded the distant owner's visitor at night.
    const farNight={x:63,z:490},nearNight={x:28,z:490},nightWalker={x:-155,z:495},nightDriver={x:-150,z:495};
    await placeAll([farNight,nightWalker,nightDriver]);
    const departures=await Promise.all(pages.map(p=>p.evaluate(()=>window.worldFixture.beachTransitionPrepare('departure'))));
    for(const p of pages)await p.evaluate(()=>window.worldFixture.beachDynamicSetDay(false));
    let localWalker=await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    let localDriver=await driver.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    let distantOwner=await owner.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    assert(localWalker.local.active && localWalker.local.state==='leave');
    assert.equal(localDriver.local.active,false);
    assert(distantOwner.local.active && distantOwner.local.state==='leave','distant future owner discarded a watched departure');
    await waitCopy(driver,walkerId,departures[1].uid);
    await placeAll([nearNight,nightWalker,nightDriver]);
    localWalker=await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    distantOwner=await owner.evaluate(()=>window.worldFixture.beachDynamicStep(2));
    assert.equal(localWalker.local.active,false,'old owner did not suppress its departing visitor');
    assert(distantOwner.local.active && distantOwner.local.state==='leave');
    await waitCopy(walker,ownerId,departures[0].uid);
    await waitCopy(driver,ownerId,departures[0].uid,walkerId,departures[1].uid);
    await placeAll([farNight,nightWalker,nightDriver]);
    await owner.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    localWalker=await walker.evaluate(()=>window.worldFixture.beachDynamicStep(2));
    assert(localWalker.local.active && localWalker.local.state==='leave','nearby player did not resume departure');
    await waitCopy(driver,walkerId,departures[1].uid,ownerId,departures[0].uid);
    // Sunrise during the route turns both simulations around before another
    // owner change, rather than creating an empty snapshot at the boundary.
    for(const p of pages)await p.evaluate(()=>window.worldFixture.beachDynamicSetDay(true));
    localWalker=await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    distantOwner=await owner.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    assert(localWalker.local.active && distantOwner.local.active);
    await placeAll([nearNight,nightWalker,nightDriver]);
    localWalker=await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    await owner.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    assert.equal(localWalker.local.active,false);
    await waitCopy(driver,ownerId,departures[0].uid,walkerId,departures[1].uid);
    console.log('✓ три Game/WebGL: наблюдаемый ночной уход и рассвет при передаче NPC через 200 м');

    // Home is close to the owner but the entrance is >220 m away. A hidden
    // player blocks the entrance; after they move, the arrival starts there
    // rather than teleporting directly to a home outside the observers' view.
    const arrivals=await Promise.all(pages.map(p=>p.evaluate(()=>window.worldFixture.beachTransitionPrepare('arrival'))));
    const exit=arrivals[0].exit;
    assert(arrivals.every(a=>a.exit.x===exit.x && a.exit.z===exit.z));
    const homeOwner={x:arrivals[0].home.x+210,z:arrivals[0].home.z};
    const entryWalker={x:exit.x+4,z:exit.z},blockedEntry={x:exit.x,z:exit.z},openEntry={x:exit.x+10,z:exit.z};
    assert(Math.abs(homeOwner.x-exit.x)+Math.abs(homeOwner.z-exit.z)>220);
    await placeAll([homeOwner,entryWalker,blockedEntry]);
    let arrival=await owner.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    assert.equal(arrival.local.state,'gone','hidden player failed to block distant entrance');
    assert(arrival.otherPlayers.some(p=>Math.hypot(p.x-exit.x,p.z-exit.z)<.02),'distant entrance player missing from physical context');
    await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    await placeAll([homeOwner,entryWalker,openEntry]);
    arrival=await owner.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    localWalker=await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    assert.equal(arrival.local.state,'walk');
    assert(Math.hypot(arrival.local.x-exit.x,arrival.local.z-exit.z)<1,'arrival teleported away from visible entrance');
    assert.equal(localWalker.local.state,'walk');
    const nearEntry={x:exit.x+190,z:exit.z};
    await placeAll([nearEntry,entryWalker,openEntry]);
    localWalker=await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    await owner.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    assert.equal(localWalker.local.active,false);
    await waitCopy(walker,ownerId,arrivals[0].uid);
    console.log('✓ три Game/WebGL: занятый дальний вход, освобождение и передача возвращающегося NPC');

    // Restore the original positions for the moving-player/car scenarios.
    await placeAll([ownerPos,walkPos,otherPos]);
    const ready=await Promise.all(pages.map(p=>p.evaluate(()=>window.worldFixture.beachDynamicPrepare())));
    assert(ready.every(r=>r.drawDistance===160));const ownerUid=ready[0].uid;
    for(const p of [walker,driver]) {
      const r=await p.evaluate(()=>window.worldFixture.beachDynamicStep(1));
      assert.equal(r.local.active,false,'nearby guests must suppress their local visitor');
    }

    // Both remote observers are outside the owner's render distance. One
    // stands directly on the visitor's route; both receive its real snapshot.
    let minPlayer=Infinity,host;
    for(let i=0;i<80;i++) {
      host=await owner.evaluate(()=>window.worldFixture.beachDynamicStep(5));
      minPlayer=Math.min(minPlayer,host.minPlayer??Infinity);
      if(i===0) {
        for(const p of [walker,driver]) await p.waitForFunction(({id,uid})=>
          window.worldFixture.beachDynamicStatus().copies.some(q=>q.owner===id && q.uid===uid),{id:ownerId,uid:ownerUid},{timeout:15000});
      }
      await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
      await driver.evaluate(()=>window.worldFixture.beachDynamicStep(1));
      if(host.local.timer!==-1)break;
    }
    assert.equal(host.local.state,'stand','owner did not complete the route around the player');
    assert(minPlayer>=.84,`owner walked into the hidden player: ${minPlayer}`);
    for(const id of [walkerId,driverId])assert.equal(host.actors.find(a=>a.id===id).visible,false);
    for(const p of [walker,driver]) {
      const s=await p.evaluate(()=>window.worldFixture.beachDynamicStep(2));
      assert.equal(s.local.active,false);assert(s.copies.some(q=>q.owner===ownerId && q.uid===ownerUid && q.visible));
    }
    const view=await walker.evaluate(([id,uid])=>window.worldFixture.beachDynamicView(id,uid),[ownerId,ownerUid]);
    assert(view.visiblePixels>30);
    console.log(`✓ три Game/WebGL: два наблюдателя за пределами 160 м, сетевой NPC виден (${view.visiblePixels} пикселей), минимум до игрока ${minPlayer.toFixed(3)} м`);

    // The third client drives slowly across the route; the second boards its
    // actual vehicle. On the owner the car is culled, so visual seating is
    // unresolved, but the real passenger state still refers to the driver.
    let position={x:-168,z:480};
    await driver.evaluate(([pos,speed])=>window.worldFixture.beachDynamicDrive(pos,speed),[position,.5]);
    await walker.waitForFunction(id=>window.worldFixture.beachDynamicStatus().packets.some(p=>p.id===id && p.vehicle==='lada'),driverId,{timeout:15000});
    await walker.evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),{x:-168,z:478});
    await walker.evaluate(id=>window.worldFixture.beachDynamicRide(id),driverId);
    await walker.evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),position);
    await owner.waitForFunction(({passenger,host})=>window.worldFixture.beachDynamicStatus().packets.some(p=>p.id===passenger && p.rideOwner===host),{passenger:walkerId,host:driverId},{timeout:15000});
    await owner.evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),ownerPos);
    const actors=await owner.evaluate(()=>window.worldFixture.beachDynamicStatus());
    const d=actors.actors.find(a=>a.id===driverId), rider=actors.actors.find(a=>a.id===walkerId);
    assert(d.driving && !d.carVisible && d.carInContext && d.carSpeed===.5);
    assert.equal(rider.rideOwner,driverId);assert.equal(rider.inVeh,false);
    assert.deepEqual(actors.otherPlayers,[],'hidden seated passenger was treated as a second pedestrian');

    await Promise.all(pages.map(p=>p.evaluate(()=>window.worldFixture.beachDynamicPrepare())));
    for(const p of [walker,driver]) {
      const r=await p.evaluate(()=>window.worldFixture.beachDynamicStep(1));
      assert.equal(r.local.active,false);
    }
    let minCar=Infinity,steps=0;
    for(let i=0;i<110;i++) {
      position={x:-168+.5*i*.5,z:480};
      await driver.evaluate(([pos,speed])=>window.worldFixture.beachDynamicDrive(pos,speed),[position,.5]);
      await owner.waitForFunction(({id,x})=>window.worldFixture.beachDynamicStatus().packets.some(p=>p.id===id && Math.abs(p.x-x)<.02),{id:driverId,x:position.x},{timeout:10000});
      await walker.evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),position);
      await walker.evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),position);
      await owner.evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),ownerPos);
      host=await owner.evaluate(()=>window.worldFixture.beachDynamicStep(5));
      const actor=host.actors.find(a=>a.id===driverId);
      assert(actor && !actor.carVisible && actor.carInContext,'moving hidden car dropped from context');
      minCar=Math.min(minCar,host.minCar??Infinity);steps++;
      await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
      await driver.evaluate(()=>window.worldFixture.beachDynamicStep(1));
      if(host.local.timer!==-1)break;
    }
    assert.equal(host.local.state,'stand','visitor did not get past the moving car');
    assert(minCar>0,`visitor entered the moving car body: ${minCar}`);
    for(const p of [walker,driver]) {
      const s=await p.evaluate(()=>window.worldFixture.beachDynamicStep(2));
      assert.equal(s.local.active,false);assert(s.copies.some(q=>q.owner===ownerId && q.uid===ownerUid));
    }
    console.log(`✓ скрытая движущаяся машина и пассажир: ${steps} постановочных этапов, минимальный зазор до кузова ${minCar.toFixed(3)} м`);

    // The passenger, whose client has the next ID, takes over after owner exit.
    await owner.evaluate(()=>window.worldFixture.beachOnlineDisconnect());
    await Promise.all([walker,driver].map(p=>p.waitForFunction(()=>window.worldFixture.beachOnlineStatus().players===1,null,{timeout:15000})));
    for(const p of [walker,driver]) await p.evaluate(pos=>window.worldFixture.beachDynamicPlace(pos),position);
    await walker.evaluate(()=>window.worldFixture.beachDynamicStep(1));
    const next=await walker.evaluate(()=>window.worldFixture.beachDynamicStep(2));
    const guest=await driver.evaluate(()=>window.worldFixture.beachDynamicStep(2));
    assert(next.local.active,'passenger client did not take ownership');
    assert.equal(guest.local.active,false,'driver client failed to suppress its duplicate');
    await driver.waitForFunction(({id,uid})=>window.worldFixture.beachDynamicStatus().copies.some(q=>q.owner===id && q.uid===uid),
      {id:walkerId,uid:next.local.uid},{timeout:15000});
    console.log('✓ после выхода ведущего управление получил клиент пассажира, водитель видит его сетевую копию');
    for(const p of pages)assert.deepEqual(await p.evaluate(()=>window.__blockedSockets),[]);
    assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
  } finally {
    if(browser)await browser.close();if(vite)await vite.close();
    if(proc.exitCode===null && proc.signalCode===null){const stopped=new Promise(resolve=>proc.once('exit',resolve));proc.kill();await stopped;}
    fs.rmSync(dir,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
