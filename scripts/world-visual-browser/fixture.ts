// A deterministic renderer fixture: it uses the actual Game, world, characters
// and vehicle models. The render loop is paused so each captured frame has a
// known camera and elapsed time. This does not stand in for a physical phone.
import * as THREE from 'three';
import { Game } from '../../src/game/game';
import { defaultSettings } from '../../src/game/config';
import { newState } from '../../src/game/state';
import { wetClothingFlags, WET_CLOTHES_MS } from '../../src/game/beachClothes';
import { selectBuildingSigns, wallSign } from '../../src/game/roofSigns';
import { KIOSK_TYPES, VEHICLES } from '../../src/game/data';
import { Vehicle } from '../../src/game/vehicles';
import type { Character } from '../../src/game/character';
import { pedestrianObstacle, randomLook, type Ped, type PedestrianContext } from '../../src/game/npc';

const status = document.querySelector<HTMLElement>('#status')!;
// Optional deterministic initialization for repeatable multi-browser tests.
const savedRandom=Math.random, fixtureSeed=new URLSearchParams(location.search).get('fixtureSeed');
if (fixtureSeed && /^\d+$/.test(fixtureSeed)) {
  let seed=Number(fixtureSeed) >>> 0 || 1;
  Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/0x100000000;};
}
const game = new Game(document.querySelector<HTMLElement>('#game')!, {
  ...defaultSettings(), quality:'medium', control:'pc', drawDistance:220,
  autoQuality:false, renderScale:1, shadows:false, effects:false, peds:0, traffic:0, muted:true,
}, {
  onProgress:(_p,label) => { status.textContent=label; }, onHud:()=>{}, onPanel:()=>{}, onToast:()=>{},
  onIntroEnd:()=>{}, onError:e=>console.error('gameerror',e), onReady:()=>{},
});
const g = game as any;
await game.init({newGame:true, gender:'m'});
Math.random=savedRandom;
cancelAnimationFrame(g.raf);
game.state.customized=true;
game.state.gameTime=12*60;
game.skipIntro();
g.updateLights();

const camera = (x:number,y:number,z:number,tx:number,ty:number,tz:number) => {
  game.camera.position.set(x,y,z); game.camera.lookAt(tx,ty,tz);
  game.camera.updateMatrixWorld(true); g.updateChunks(); game.renderer.render(game.scene,game.camera);
};
const step = () => { g.update(1/30); };
/** Count rendered pixels that change when a particular visual is removed. */
const visibleDelta = (hide:()=>void, restore:()=>void) => {
  const gl=game.renderer.getContext(), size=game.renderer.getDrawingBufferSize(new THREE.Vector2());
  const capture=()=>{
    game.renderer.render(game.scene,game.camera);
    const pixels=new Uint8Array(size.x*size.y*4);
    gl.readPixels(0,0,size.x,size.y,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    return pixels;
  };
  const before=capture(); hide(); const after=capture(); restore(); game.renderer.render(game.scene,game.camera);
  let changed=0;
  for(let i=0;i<before.length;i+=4)
    if(Math.max(Math.abs(before[i]-after[i]),Math.abs(before[i+1]-after[i+1]),Math.abs(before[i+2]-after[i+2]))>8) changed++;
  return changed;
};
const cloth = (ch:Character) => {
  const parts:Record<string,{total:number;wet:number}> = {top:{total:0,wet:0},bottom:{total:0,wet:0}};
  ch.root.traverse(o=>{
    const mesh=o as THREE.Mesh, part=mesh.userData.clothingPart;
    if (!mesh.isMesh || !parts[part] || Array.isArray(mesh.material)) return;
    parts[part].total++; if (mesh.material.userData.wetClothing) parts[part].wet++;
  });
  return parts;
};
const setPosition = (x:number,z:number) => { game.px=x; game.pz=z; game.py=0; game.pvy=0; game.dip=0; };
let viewedSwimmer: Ped | undefined;
let dynamicBeachPed: Ped | undefined;
let dynamicBeachTime = 0;
const beachPedContext = (): PedestrianContext => ({
  px:game.px,pz:game.pz,py:0,playerVisible:false,lightState:()=>'',hitPlayer:()=>false,
  inside:false,viewDist:220,obstacles:(x,z,y)=>pedestrianObstacle(g.col,x,z,y),vehicles:[],
});
const riverZ=530, riverX=game.L.river.center(riverZ), dryX=riverX+game.L.river.half+8;
let remoteState:any;
const remote = (wet:number) => {
  const L=game.state.look;
  remoteState={x:dryX+1.2,y:0,z:riverZ,a:0,s:0,v:'',c:'',seat:0,i:'',hp:100,wet,
    l:[L.gender,L.skin,L.hair,L.hairColor,L.top,L.topColor,L.bottom,L.bottomColor,L.shoes]};
  const p={id:7,name:'Тест',nick:'Тест',color:'#60a5fa',x:remoteState.x,y:remoteState.z,rot:0,
    gender:L.gender,st:remoteState,stT:performance.now()};
  g.net={id:1,sessionReady:true,others:()=>[p]};
  g.updateRemotes(1/30);
  g.net=null;
  return g.remotes.get(7);
};
const viewCharacters = () => {
  game.player.root.visible=true;
  const r=g.remotes.get(7); if (r) r.tag.visible=false;
  g.updateEnvironment(); // daylight normally follows the player every 0.5 s
  camera(dryX+.6,1.45,riverZ+4.2,dryX+.6,1.05,riverZ);
};

(window as any).worldFixture={
  setup(gender:'m'|'f') {
    const look=newState(gender,{x:0,z:0,a:0}).look;
    game.state.look={...look,topColor:gender==='f'?'#d52b78':'#315fde',bottomColor:'#475569'};
    delete game.state.beachOutfit; delete game.state.wetClothes;
    game.player.setWet(0); game.player.setLook(game.state.look);
    setPosition(dryX,riverZ); game.pa=0; step();
    const r=remote(0); viewCharacters();
    return {depth:game.waterDepthAt(dryX,riverZ),local:cloth(game.player),remote:cloth(r.char)};
  },
  shallow() {
    setPosition(riverX+game.L.river.half-.5,riverZ); step();
    return {depth:game.waterDepthNow,flags:wetClothingFlags(game.state)};
  },
  wet() {
    setPosition(riverX,riverZ); step();
    const depth=game.waterDepthNow, flags=wetClothingFlags(game.state), until=game.state.wetClothes?.topUntil, recordedAt=Date.now();
    setPosition(dryX,riverZ); step();
    const r=remote(flags); viewCharacters();
    const visiblePixels=visibleDelta(()=>{game.player.setWet(0);r.char.setWet(0);},()=>{game.player.setWet(flags);r.char.setWet(flags);});
    // Hold the wet material, its darker diffuse color and the camera fixed;
    // turn off only the Phong specular term to measure an actual highlight.
    // Materials may be shared by the two characters, so restore each once.
    const wetMaterials=new Set<THREE.MeshPhongMaterial>();
    for (const character of [game.player,r.char] as Character[]) character.root.traverse(o=>{
      const mesh=o as THREE.Mesh, m=mesh.material as THREE.MeshPhongMaterial;
      if (mesh.isMesh && !Array.isArray(m) && m?.isMeshPhongMaterial && m.userData.wetClothing) wetMaterials.add(m);
    });
    const specular=[...wetMaterials].map(m=>[m,m.specular.clone()] as const);
    const glossPixels=visibleDelta(()=>specular.forEach(([m])=>m.specular.setHex(0)),
      ()=>specular.forEach(([m,color])=>m.specular.copy(color)));
    return {depth,flags,until,recordedAt,visiblePixels,glossPixels,local:cloth(game.player),remote:cloth(r.char)};
  },
  wetClockTick() {
    // Used by the optional real-time test: no clock substitution.
    setPosition(dryX,riverZ); step();
    const flags=wetClothingFlags(game.state), r=remote(flags); viewCharacters();
    return {now:Date.now(),flags,local:cloth(game.player),remote:cloth(r.char)};
  },
  expire() {
    // Same game loop, advancing the wall clock without a five-minute test delay.
    const old=Date.now; const start=old();
    try {
      Date.now=()=>start+WET_CLOTHES_MS+1000; step();
      const flags=wetClothingFlags(game.state), r=remote(flags); viewCharacters();
      return {flags,local:cloth(game.player),remote:cloth(r.char)};
    } finally { Date.now=old; }
  },
  boothToSwim() {
    // Reach the actual interaction point outside the generated booth.
    const cabin=game.L.props.find(p=>p.t==='cabin')!;
    setPosition(cabin.x,cabin.z-1.45); step();
    const prompt=g.findPrompt();
    if (!prompt?.text.includes('переодеться')) throw Error('booth prompt unavailable');
    prompt.act();
    const outfit={top:game.state.look.top,bottom:game.state.look.bottom,shoes:game.state.look.shoes};
    setPosition(riverX,riverZ); step(); const inWater=wetClothingFlags(game.state);
    setPosition(dryX,riverZ); step(); const r=remote(inWater); viewCharacters();
    return {outfit,inWater,local:cloth(game.player),remote:cloth(r.char)};
  },
  boothRestore() {
    const cabin=game.L.props.find(p=>p.t==='cabin')!;
    setPosition(cabin.x,cabin.z-1.45); step();
    const restore=g.findPrompt(); if (!restore?.text.includes('одежду')) throw Error('restore prompt unavailable');
    restore.act();
    return {top:game.state.look.top,bottom:game.state.look.bottom};
  },
  beachView(kind:'shore'|'pier'|'sports'|'lifeguard'|'cabin'|'market'|'road'|'promenade'|'umbrellas') {
    const prop = (t:string) => {const p=game.L.props.find(v=>v.t===t); if(!p) throw Error(`missing beach ${t}`); return p;};
    const J=prop('jetty'), V=prop('volleyball'), G=prop('lifeguard'), C=prop('cabin');
    const views:Record<string,{from:[number,number,number];to:[number,number,number]}>={
      shore:{from:[-218,19,506],to:[-249,0,490]},
      pier:{from:[J.x+11,8,J.z+12],to:[J.x-5,.2,J.z]},
      sports:{from:[V.x+15,9,V.z+16],to:[V.x,1,V.z+4]},
      lifeguard:{from:[G.x-11,5,G.z+10],to:[G.x,2,G.z]},
      cabin:{from:[C.x-9,5,C.z-11],to:[C.x,1,C.z]},
      market:{from:[-130,9,438],to:[-130,1,416]},
      road:{from:[-92,13,494],to:[-132,.2,456]},
      promenade:{from:[-161,8,545],to:[-181,1,525]},
      umbrellas:{from:[-224,5,476],to:[-242,.7,473]},
    };
    const v=views[kind]; if(!v) throw Error('unknown beach view');
    game.state.gameTime=12*60; setPosition(v.to[0],v.to[2]); g.updateEnvironment();
    game.player.root.visible=false;
    for (const r of g.remotes.values()) {r.char.root.visible=false; r.tag.visible=false;}
    camera(...v.from,...v.to);
    return {kind,from:v.from,to:v.to};
  },
  beachTurnSurfaceProbe() {
    // Probe the centre of one curved yellow marking, not just its source data:
    // all intersections show the actual generated meshes above the road.
    const x=-125-Math.SQRT1_2*(7-5*14/256), z=473+Math.SQRT1_2*(7-5*14/256);
    game.W.root.updateMatrixWorld(true);
    const ray=new THREE.Raycaster(new THREE.Vector3(x,20,z),new THREE.Vector3(0,-1,0));
    const hits=ray.intersectObject(game.W.root,true), marker=hits.find(hit=>hit.object.userData.matKey==='roadmark:#f5c518')?.object;
    const projected=new THREE.Vector3(x,.04,z).project(game.camera);
    const visiblePixels=marker ? visibleDelta(()=>{marker.visible=false;},()=>{marker.visible=true;}) : 0;
    const toPoint=new THREE.Vector3(x,.04,z).sub(game.camera.position).normalize();
    const sight=new THREE.Raycaster(game.camera.position,toPoint).intersectObject(game.W.root,true).slice(0,6);
    return {screen:{x:(projected.x+1)*innerWidth/2,y:(1-projected.y)*innerHeight/2},visiblePixels,
      normal:marker ? Array.from((marker as THREE.Mesh).geometry.getAttribute('normal').array).slice(0,3) : null,
      sight:sight.map(hit=>({key:hit.object.userData.matKey ?? '', y:hit.point.y})),
      hits:hits.slice(0,12).map(hit=>({key:hit.object.userData.matKey ?? '', y:hit.point.y, visible:hit.object.visible, parentVisible:hit.object.parent?.visible}))};
  },
  beachTurnDriveView(index:number) {
    // Fixed camera positions along a drive into the turn. This renders the
    // actual meshes at phone viewport sizes, not vehicle physics or a device.
    const views=[
      {from:[-105,4,483],to:[-125,.1,480]},
      {from:[-116,4,484],to:[-130,.1,475]},
      {from:[-128,4,483],to:[-132,.1,468]},
      {from:[-135,4,477],to:[-132,.1,455]},
    ] as const;
    const v=views[index]; if(!v) throw Error('unknown turn viewpoint');
    game.state.gameTime=12*60; setPosition(v.from[0],v.from[2]); g.updateEnvironment();
    game.player.root.visible=false; camera(...v.from,...v.to);
    return (window as any).worldFixture.beachTurnSurfaceProbe();
  },
  beachSportsStart(netIndex:0|1, side:-1|1, offset:number) {
    const nets=game.L.props.filter(p=>p.t==='volleyball').sort((a,b)=>a.z-b.z), net=nets[netIndex];
    if(nets.length!==2 || !net || ![-1,1].includes(side)) throw Error('sports test setup');
    if(game.panel) game.closePanel();
    game.input.releaseAll(); game.input.enabled=true; game.crouch=false;
    setPosition(net.x+offset,net.z+side*2);
    game.camYaw=side<0?0:Math.PI; game.pa=game.camYaw; game.state.gameTime=12*60;
    g.updateEnvironment();
    return {net:{x:net.x,z:net.z},player:{x:game.px,z:game.pz}};
  },
  beachSportsTicks(ticks:number) {
    if(!Number.isInteger(ticks) || ticks<1 || ticks>300) throw Error('invalid sports tick count');
    // These are the real Game.update and Input.endFrame calls, with a fixed
    // timestep and real browser key events. The requestAnimationFrame loop is
    // paused for repeatability, so this is not an end-to-end timing test.
    for(let i=0;i<ticks;i++) { g.update(1/30); game.input.endFrame(); }
    game.renderer.render(game.scene,game.camera);
    return {x:game.px,y:game.py,z:game.pz,crouch:game.crouch,heldRun:game.input.down('ShiftLeft'),
      heldW:game.input.down('KeyW'),heldA:game.input.down('KeyA'),heldD:game.input.down('KeyD')};
  },
  beachSportsView(netIndex:0|1) {
    const net=game.L.props.filter(p=>p.t==='volleyball').sort((a,b)=>a.z-b.z)[netIndex];
    if(!net) throw Error('sports net missing');
    game.player.root.visible=true;
    camera(net.x-3.2,2.5,net.z-5,net.x,1.15,net.z);
    const strands:THREE.Object3D[]=[];
    game.W.root.traverse(o=>{if(o.userData.matKey==='c:#d5dde5') strands.push(o);});
    const visibility=strands.map(o=>o.visible);
    const visiblePixels=visibleDelta(()=>strands.forEach(o=>{o.visible=false;}),
      ()=>strands.forEach((o,i)=>{o.visible=visibility[i];}));
    return {visiblePixels};
  },
  /** Test-only: connect this real Game to an explicitly local disposable server. */
  beachConnect(url:string,nick:string) {
    const target=new URL(url);
    if(target.protocol!=='ws:' || target.hostname!=='127.0.0.1' || !target.port) throw Error('test server must be loopback');
    localStorage.setItem('losgorod_server',url);
    g.openEditor=()=>{};
    game.enterOnline(nick,'m',false,false,{mode:'register',password:'temporary-beach-password'});
  },
  /** Test-only probes for real server → real Game admin commands. */
  adminSetVitals(health:number,food:number,water:number,energy:number) {
    Object.assign(game.state,{health,food,water,energy});
  },
  adminEnterInterior() {
    const b=game.L.buildings.find(b=>b.kind==='police' && b.enter && !b.removed);
    if(!b) throw Error('police interior missing');
    game.enterBuilding(b,true);
    if(!g.interior || !game.state.location) throw Error('failed to enter test interior');
    return {inside:!!g.interior,location:game.state.location};
  },
  adminState() {
    return {health:game.state.health,food:game.state.food,water:game.state.water,energy:game.state.energy,
      inventory:{...game.state.inventory},ammoBy:{...game.state.ammoBy},
      x:game.px,z:game.pz,location:game.state.location,inside:!!g.interior,worldVisible:g.W.root.visible,
      saved:!!g.net?.accountSaved};
  },
  beachOnlineStatus() {
    const people=g.peds.peds as Ped[];
    const local=people.filter(p=>p.kind==='beach' && p.active && p.state!=='gone' && Math.abs(p.x-game.px)+Math.abs(p.z-game.pz)<170);
    const copies=people.filter(p=>p.kind==='puppet'), beachCopies=copies.filter(p=>p.char.look.top==='swim');
    return {online:g.online,ready:!!g.net?.sessionReady,id:g.net?.id,players:g.net?.others().length ?? 0,peerCount:g.remotes.size,
      peerPackets:g.net?.others().map((r:any)=>({id:r.id,x:r.st?.x ?? r.x,z:r.st?.z ?? r.y})) ?? [],
      peerPositions:[...g.remotes.values()].map((r:any)=>({id:r.id,x:r.x,z:r.z,ikey:r.ikey})),
      local:local.length,copies:copies.length,beachCopies:beachCopies.length,visibleCopies:beachCopies.filter(p=>p.char.root.visible).length,
      swimmingCopies:beachCopies.filter(p=>p.state==='swim' && p.char.root.visible).length,
      copyDetails:beachCopies.map(p=>({uid:p.uid,owner:p.owner,pose:p.netPose,x:p.x,z:p.z,visible:p.char.root.visible,shoes:p.char.look.shoes}))};
  },
  beachOnlinePulse(day:boolean,ticks:number,position:{x:number;z:number}={x:-210,z:480}) {
    if(!g.online || !g.net?.sessionReady) throw Error('test game is not online');
    setPosition(position.x,position.z);game.state.customized=true;g.peds.setBeachDay(day);
    const ctx:PedestrianContext={...beachPedContext(),
      otherPlayers:g.nearbyRemotePedestrians(),
      observers:[...g.remotes.values()].filter((r:any)=>!r.ikey).map((r:any)=>({x:r.x,z:r.z})),
      ownerId:g.net?.sessionReady ? g.net.id ?? undefined : undefined,
      isOutdoorOwner:(id:number)=>g.isOutdoorBeachOwner(id),
      beachYieldOwner:(x:number,z:number)=>g.beachSuppressionOwner(x,z),
      suppress:(x,z)=>g.suppressed(x,z)};
    for(let i=0;i<ticks;i++)g.peds.update(.1,i*.1,ctx);
    g.updateNet(.3);
    return (window as any).worldFixture.beachOnlineStatus();
  },
  /** Controlled three-client beach scenario; all messages use the real Game network. */
  beachDynamicPrepare() {
    if(!g.online || !g.net?.sessionReady) throw Error('test game is not online');
    game.settings.drawDistance=160;g.qualityLevel=0;g.peds.setBeachDay(true);
    const people=g.peds.peds as Ped[], p=people.find(q=>q.kind==='beach' && q.spot===1);
    if(!p || pedestrianObstacle(g.col,-162,480,0)) throw Error('dynamic beach fixture unavailable');
    for(const other of [...people]) if(other.kind==='beach' && other!==p) g.peds.removePed(other);
    Object.assign(p,{x:-162,z:470,homeX:-162,homeZ:490,tx:-162,tz:490,state:'walk',timer:-1,active:true});
    g.peds.resetBeachRoute(p);dynamicBeachPed=p;dynamicBeachTime=0;
    return {uid:p.uid,drawDistance:game.drawDist()};
  },
  /** Controlled handover/arrival cases using the same real PedSystem and relay. */
  beachTransitionPrepare(mode:'departure'|'arrival', uidOffset=0, seed?:number) {
    (window as any).worldFixture.beachDynamicPrepare();
    const p=dynamicBeachPed;
    if(!p?.beachRoute) throw Error('transition visitor is unavailable');
    if(!Number.isSafeInteger(uidOffset) || (seed!==undefined && (!Number.isSafeInteger(seed) || seed<0 || seed>1_000_000))) throw Error('invalid transition identity');
    const home=mode==='arrival'?{x:-200,z:607}:{x:-162,z:490};
    if(pedestrianObstacle(g.col,home.x,home.z,0)) throw Error('transition home is blocked');
    Object.assign(p,{x:home.x,z:home.z,homeX:home.x,homeZ:home.z,state:'stand',timer:0,active:true,hp:100});
    p.uid+=uidOffset;
    if(seed!==undefined) {p.seed=seed;p.char.setLook(randomLook(true,seed));}
    g.peds.resetBeachRoute(p);
    if(mode==='arrival') {
      p.state='gone';p.active=false;p.char.root.visible=false;
      g.peds.setBeachDay(false);g.peds.setBeachDay(true);
    }
    return {uid:p.uid,seed:p.seed,home,exit:{...p.beachRoute.exit}};
  },
  beachDynamicSetDay(day:boolean) { g.peds.setBeachDay(day); },
  beachDynamicGameStep() {
    if(!dynamicBeachPed) throw Error('prepare the dynamic beach fixture first');
    // Real Game.update / updateWorldSystems; keep the fixture's staged clock
    // for this single tick and explicitly flush the network afterward.
    g.envT=0;g.update(.05);game.input.endFrame();g.updateNet(.3);
    return (window as any).worldFixture.beachDynamicStatus();
  },
  beachDynamicGameStepAt(position:{x:number;z:number}) {
    setPosition(position.x,position.z);
    return (window as any).worldFixture.beachDynamicGameStep();
  },
  beachDynamicStageVisitor(position:{x:number;z:number}) {
    if(!dynamicBeachPed || !Number.isFinite(position.x) || !Number.isFinite(position.z)) throw Error('invalid visitor position');
    dynamicBeachPed.x=position.x;dynamicBeachPed.z=position.z;
    return (window as any).worldFixture.beachDynamicStatus();
  },
  beachDynamicPlace(position:{x:number;z:number}) {
    setPosition(position.x,position.z);
    if(game.rideRemote) g.updateRideRemote();
    g.updateNet(.3);
    return (window as any).worldFixture.beachDynamicStatus();
  },
  beachDynamicDrive(position:{x:number;z:number},speed:number) {
    let v=game.inVeh;
    if(!v) { v=new Vehicle('lada','traffic','#ffffff');game.addVehicle(v);g.seat(v,false); }
    v.place(position.x,position.z,Math.PI/2,0);v.speed=speed;setPosition(position.x,position.z);
    g.updateNet(.3);
    return (window as any).worldFixture.beachDynamicStatus();
  },
  beachDynamicRide(driverId:number) {
    const r=g.remotes.get(driverId);
    if(!r?.veh || !r.veh.model.group.visible) throw Error('test driver vehicle not available');
    g.startRide(r);
    if(game.rideRemote?.id!==driverId) throw Error('test passenger did not board');
    return {driver:game.rideRemote.id,seat:game.rideRemote.seat};
  },
  beachDynamicStatus() {
    const cars=g.pedestrianVehicles();
    const actors=[...g.remotes.values()].map((r:any)=>({id:r.id,x:r.x,z:r.z,visible:r.visible,
      inVeh:r.inVeh,rideOwner:r.rideOwner,driving:r.driving,carVisible:r.veh?.model.group.visible ?? null,
      carInContext:!!r.veh && cars.some((v:any)=>v.x===r.veh.x && v.z===r.veh.z),
      carSpeed:r.veh?.speed ?? null}));
    const copies=(g.peds.peds as Ped[]).filter(p=>p.kind==='puppet').map(p=>({uid:p.uid,owner:p.owner,seed:p.seed,x:p.x,z:p.z,tx:p.tx2,tz:p.tz2,visible:p.char.root.visible}));
    const packets=g.net?.others().map((p:any)=>({id:p.id,x:p.st?.x ?? p.x,z:p.st?.z ?? p.y,rideOwner:p.st?.r ?? null,vehicle:p.st?.v ?? ''})) ?? [];
    const p=dynamicBeachPed;
    return {id:g.net?.id,actors,packets,otherPlayers:g.nearbyRemotePedestrians(),copies,handoverClaims:g.peds.beachClaims.size,
      handoverPending:g.peds.beachPending.size,
      handoverAcks:[...g.peds.beachClaims.values()].filter((c:any)=>c.missingAt!==undefined).length,
      player:{x:game.px,z:game.pz,rideOwner:game.rideRemote?.id ?? null},
      local:p?{uid:p.uid,seed:p.seed,x:p.x,z:p.z,state:p.state,timer:p.timer,active:p.active}:null};
  },
  beachDynamicStep(ticks:number) {
    if(!dynamicBeachPed) throw Error('prepare the dynamic beach fixture first');
    let minPlayer=Infinity,minCar=Infinity;
    for(let i=0;i<ticks;i++) {
      const ctx:PedestrianContext={...beachPedContext(),py:game.py,
        playerVisible:!game.inVeh && !game.rideRemote && game.state.health>0,viewDist:game.drawDist(),
        otherPlayers:g.nearbyRemotePedestrians(),vehicles:g.pedestrianVehicles(),
        observers:[...g.remotes.values()].filter((r:any)=>!r.ikey).map((r:any)=>({x:r.x,z:r.z})),
        ownerId:g.net?.sessionReady ? g.net.id ?? undefined : undefined,
        isOutdoorOwner:(id:number)=>g.isOutdoorBeachOwner(id),
        beachYieldOwner:(x:number,z:number)=>g.beachSuppressionOwner(x,z),
        suppress:(x,z)=>g.suppressed(x,z)};
      g.peds.update(.1,dynamicBeachTime,ctx);dynamicBeachTime+=.1;
      const p=dynamicBeachPed;
      for(const o of ctx.otherPlayers ?? []) minPlayer=Math.min(minPlayer,Math.hypot(p.x-o.x,p.z-o.z));
      for(const v of ctx.vehicles) if(v.heading!==undefined && v.length!==undefined && v.width!==undefined) {
        const dx=p.x-v.x,dz=p.z-v.z,fx=Math.sin(v.heading),fz=Math.cos(v.heading);
        minCar=Math.min(minCar,Math.hypot(Math.max(0,Math.abs(dx*fx+dz*fz)-v.length/2),
          Math.max(0,Math.abs(dx*fz-dz*fx)-v.width/2)));
      }
    }
    g.updateNet(.3);
    return {...(window as any).worldFixture.beachDynamicStatus(),minPlayer,minCar};
  },
  beachDynamicView(owner:number,uid:number) {
    const p=(g.peds.peds as Ped[]).find(q=>q.kind==='puppet' && q.owner===owner && q.uid===uid);
    if(!p?.char.root.visible) throw Error('dynamic network pedestrian is not visible');
    const playerVisible=game.player.root.visible;
    const remoteVisibility=[...g.remotes.values()].map((r:any)=>({r,char:r.char.root.visible,tag:r.tag.visible}));
    game.player.root.visible=false;
    for(const {r} of remoteVisibility) {r.char.root.visible=false;r.tag.visible=false;}
    try {
      camera(p.x+3,2.2,p.z+4,p.x,1,p.z);
      return {visiblePixels:visibleDelta(()=>{p.char.root.visible=false;},()=>{p.char.root.visible=true;})};
    } finally {
      game.player.root.visible=playerVisible;
      for(const {r,char,tag} of remoteVisibility) {r.char.root.visible=char;r.tag.visible=tag;}
    }
  },
  beachBoundaryPrepare() {
    // Isolate one corresponding NPC in each real Game so a missing or doubled
    // copy at the owner-distance boundary is unambiguous.
    const people=g.peds.peds as Ped[], p=people.find(q=>q.kind==='beach');
    if(!p || pedestrianObstacle(g.col,-225,480,0)) throw Error('boundary fixture cannot be placed');
    for(const other of [...people]) if(other.kind==='beach' && other!==p) g.peds.removePed(other);
    Object.assign(p,{x:-225,z:480,homeX:-225,homeZ:480,tx:-225,tz:480,state:'stand',timer:100,spot:1});
    return {uid:p.uid,x:p.x,z:p.z};
  },
  beachOnlineView() {
    const p=(g.peds.peds as Ped[]).find(q=>q.kind==='puppet' && q.state==='swim' && q.char.root.visible);
    if(!p)throw Error('no visible network swimmer');
    game.player.root.visible=false;
    for (const r of g.remotes.values()) {r.char.root.visible=false;r.tag.visible=false;}
    const fx=Math.sin(p.a),fz=Math.cos(p.a);
    camera(p.x+fx*2.2+fz*3,2.1,p.z+fz*2.2-fx*3,p.x,.38,p.z);
    const visiblePixels=visibleDelta(()=>{p.char.root.visible=false;},()=>{p.char.root.visible=true;});
    return {uid:p.uid,owner:p.owner,state:p.state,depth:game.L.river.depth(p.x,p.z),visiblePixels};
  },
  beachOnlineDisconnect() { g.net?.close(); },
  beachNpcView(stage:'day'|'night-water'|'night-shore') {
    if (stage==='day') {
      game.state.gameTime=12*60; g.updateEnvironment();
      viewedSwimmer=(g.peds.peds as Ped[]).find(p=>p.kind==='beach' && p.state==='swim');
      if (!viewedSwimmer) throw Error('no swimmer');
      setPosition(viewedSwimmer.x+4,viewedSwimmer.z+3);
    } else {
      if (!viewedSwimmer) throw Error('open the day view first');
      if (stage==='night-water') { game.state.gameTime=21*60; g.updateEnvironment(); }
    }
    const p=viewedSwimmer!, ctx=beachPedContext();
    if(stage==='night-shore') {
      let ticks=0;
      while(game.L.river.depth(p.x,p.z)>=.55 && p.state==='leave' && ticks++<1500) g.peds.update(.1,ticks*.1,ctx);
      if(game.L.river.depth(p.x,p.z)>=.55 || p.state!=='leave') throw Error('swimmer did not reach shore');
    } else g.peds.update(.1,0,ctx);
    game.player.root.visible=false;
    for (const r of g.remotes.values()) {r.char.root.visible=false;r.tag.visible=false;}
    const fx=Math.sin(p.a), fz=Math.cos(p.a), water=p.lastPose==='swim';
    camera(p.x+fx*2.2+fz*3,water ? 2.1 : 2.3,p.z+fz*2.2-fx*3,p.x,water ? .38 : 1,p.z);
    const visiblePixels=visibleDelta(()=>{p.char.root.visible=false;},()=>{p.char.root.visible=true;});
    return {stage,state:p.state,pose:p.lastPose,depth:game.L.river.depth(p.x,p.z),y:p.char.root.position.y,
      visiblePixels,x:p.x,z:p.z};
  },
  scooter(id:string) {
    const spec=VEHICLES[id]; if (!spec) throw Error('unknown scooter');
    for (const v of [...game.vehicles]) if ((v as any).__fixture) game.removeVehicle(v);
    game.player.root.visible=false;
    for (const r of g.remotes.values()) {r.char.root.visible=false; r.tag.visible=false;}
    const v=new Vehicle(id,'static','#20232b'); (v as any).__fixture=true;
    v.place(dryX,riverZ,0); game.addVehicle(v);
    camera(dryX+2,1.15,riverZ+2.4,dryX,.65,riverZ);
    return {name:spec.name,wheels:v.model.wheels.length};
  },
  sign(kind:'cityhall'|'apartment'|'kiosk') {
    let id:number,name:string,x:number,z:number,a:number,height:number,targetX:number,targetZ:number;
    if (kind==='kiosk') {
      const k=game.L.kiosks[0]; id=k.id; name=KIOSK_TYPES[k.type].name; a=k.a;
      x=k.x+Math.sin(a)*6; z=k.z+Math.cos(a)*6; height=3.3;
      targetX=k.x+Math.sin(a)*.9; targetZ=k.z+Math.cos(a)*.9;
    } else {
      const selected=selectBuildingSigns(game.L.buildings);
      const b=game.L.buildings.find(v=>v.kind===kind && selected.has(v.id) && (kind!=='apartment' || wallSign(v)))!;
      if(!b) throw Error('selected sign not found');
      id=b.id; name=b.name; a=b.door.a; height=wallSign(b)?b.h-2:b.h+1.8;
      // Stay between the facade and the neighboring block instead of placing
      // the camera through an intervening building.
      const dep=Math.abs(Math.cos(a))>.5?b.d:b.w, distance=kind==='cityhall'?28:16;
      x=b.x+Math.sin(a)*(dep/2+distance); z=b.z+Math.cos(a)*(dep/2+distance);
      const offset=wallSign(b)?dep/2+.32:dep/2-.25;
      targetX=b.x+Math.sin(a)*offset; targetZ=b.z+Math.cos(a)*offset;
    }
    setPosition(x,z); game.player.root.visible=false;
    camera(x,kind==='kiosk'?2.2:kind==='apartment'?1.7:height*.55,z,targetX,height,targetZ);
    let found:any=null, signMesh:THREE.Object3D|null=null;
    game.W.root.traverse(o=>{const ids=o.userData.roofSignIds, kinds=o.userData.roofSignKinds;
      if(ids?.some((v:number,i:number)=>v===id&&kinds[i]===(kind==='kiosk'?'kiosk':'building'))) {
        found={label:o.userData.roofSignLabel,visible:o.visible,parentVisible:o.parent?.visible}; signMesh=o;
      }
    });
    if(signMesh) {
      const sign=signMesh as THREE.Object3D;
      found.visiblePixels=visibleDelta(()=>{sign.visible=false;},()=>{sign.visible=true;});
    }
    return {id,name,found};
  },
};
status.remove();
