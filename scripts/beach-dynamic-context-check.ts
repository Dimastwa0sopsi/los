import './domstub';
import { strict as assert } from 'node:assert';
import * as THREE from 'three';
import { Collision } from '../src/game/collision';
import { RNG } from '../src/game/config';
import { Game } from '../src/game/game';
import { COURIER_COMPANIES } from '../src/game/courier';
import { NPC_SIMULATION_RADIUS, PedSystem, pedestrianObstacle, type PedestrianContext } from '../src/game/npc';
import { Vehicle } from '../src/game/vehicles';
import { generateLayout } from '../src/game/worldgen';

const layout = generateLayout(), col = new Collision(layout.colliders);
const center = {x:-162,z:480};
const makeSystem = () => {
  const system = new PedSystem(layout);
  (system as any).beachRandom = new RNG(101);
  system.init(0,0,0);
  const p = system.peds.find(q => q.kind === 'beach' && q.spot === 1)!;
  for (const other of [...system.peds]) if (other !== p) system.removePed(other);
  return {system,p};
};
const car = (role:string, x:number, z:number, visible=false) => ({
  x, y:0, z, heading:0, speed:0, role,
  spec:{len:4,wid:2,hei:2}, model:{group:{visible}},
});
const remote = (id:number, x:number, z:number, extra:Record<string,unknown>={}) => ({
  id,x,y:0,z,ikey:'',visible:false,inVeh:false,hp:100,veh:null,rideOwner:null,...extra,
});
const gameAt = (x:number,z:number) => {
  const game = Object.create(Game.prototype) as any;
  Object.assign(game,{online:true,net:{id:1},px:x,pz:z,interior:null,interiorKey:()=>'',
    remotes:new Map(),vehicles:[],inVeh:null,passenger:false});
  return game;
};
const context = (game:any):PedestrianContext => ({
  px:game.px,pz:game.pz,py:0,playerVisible:false,
  otherPlayers:game.nearbyRemotePedestrians(),
  observers:[...game.remotes.values()].filter((r:any)=>!r.ikey).map((r:any)=>({x:r.x,z:r.z})),
  lightState:()=>'',hitPlayer:()=>false,inside:false,viewDist:160,
  obstacles:(x,z,y)=>pedestrianObstacle(col,x,z,y),vehicles:game.pedestrianVehicles(),
});

// Rendering is deliberately disabled for actors in the outer ring. Their
// positions still affect a locally owned pedestrian sent to another player.
for (const kind of ['player','remote','parked','npcpuppet'] as const) {
  for (const distance of [150,160,180,190,199]) {
    const {system,p}=makeSystem(), game=gameAt(center.x+distance,center.z);
    Object.assign(p,{x:center.x,z:center.z-10,homeX:center.x,homeZ:center.z+10,
      tx:center.x,tz:center.z+10,state:'walk',timer:-1});
    if (kind==='player') game.remotes.set(2,remote(2,center.x,center.z,{visible:distance<160}));
    else game.vehicles.push(car(kind,center.x,center.z,distance<160));
    let minimum=Infinity;
    for(let i=0;i<500 && p.timer===-1;i++) {
      system.update(.1,i*.1,context(game));
      assert(!pedestrianObstacle(col,p.x,p.z,p.y),'route crossed world geometry');
      if(kind==='player') {
        minimum=Math.min(minimum,Math.hypot(p.x-center.x,p.z-center.z));
        assert(minimum>=.84,`${kind} walked through a player at ${distance} m (${minimum})`);
      } else {
        const dx=Math.max(0,Math.abs(p.x-center.x)-1),dz=Math.max(0,Math.abs(p.z-center.z)-2);
        minimum=Math.min(minimum,Math.hypot(dx,dz));
        assert(!(Math.abs(p.x-center.x)<1.44 && Math.abs(p.z-center.z)<2.44),`${kind} walked through a car at ${distance} m`);
      }
    }
    assert.equal(p.state,'stand',`${kind}: visitor did not reach the other side at ${distance} m`);
    system.dispose();
  }
}

// Two observers on different sides, a dead player and an interior player. A
// passenger with a known car is not an extra walking obstacle even if its host
// is hidden; with no host snapshot the point is kept as a conservative fallback.
{
  const game=gameAt(0,0), host=car('remote',190,0);
  game.vehicles=[host];
  game.remotes=new Map([
    [2,remote(2,160,0)],[3,remote(3,-199,0)],
    [4,remote(4,5,0,{hp:0})],[5,remote(5,6,0,{ikey:'12::'})],
    [6,remote(6,190,0,{inVeh:true,veh:host})],
    [7,remote(7,190,0,{inVeh:false,rideOwner:6})],
    [8,remote(8,175,2,{inVeh:false,rideOwner:99})],
  ]);
  assert.deepEqual(game.nearbyRemotePedestrians(),[
    {x:160,y:0,z:0},{x:-199,y:0,z:0},{x:175,y:0,z:2},
  ]);
  assert.equal(game.pedestrianVehicles().length,1);
  assert.equal(host.model.group.visible,false,'physics must not force an off-screen car to render');
  host.x=120;
  assert(game.nearbyRemotePedestrians().some((p:any)=>p.x===190),'a stale, distant host erased the passenger obstacle');
  host.x=190;
  game.interior={};assert.deepEqual(game.pedestrianVehicles(),[],'street cars do not obstruct interiors');
  game.interior=null;
  // A driver's actual car in another interior must not become a street ghost.
  game.remotes.get(6).ikey='12::';
  assert.equal(game.pedestrianVehicles().length,0);
  game.online=false;assert.deepEqual(game.nearbyRemotePedestrians(),[]);
}

// Boundary coverage includes a pedestrian just beyond the simulation radius
// and the full footprint of a long, diagonally oriented vehicle at that edge.
{
  const game=gameAt(0,0);
  game.remotes=new Map([[2,remote(2,NPC_SIMULATION_RADIUS+2,0)],
    [3,remote(3,NPC_SIMULATION_RADIUS+2.01,0)]]);
  assert.deepEqual(game.nearbyRemotePedestrians(),[{x:NPC_SIMULATION_RADIUS+2,y:0,z:0}]);
  const long=car('remote',115.5,115.5);long.heading=Math.PI/4;long.spec.len=16;long.spec.wid=3;
  const distant=car('remote',250,0),approaching=car('remote',250,1),tooFar=car('remote',300,0);
  approaching.speed=10;tooFar.speed=10;game.vehicles=[long,distant,approaching,tooFar];
  assert(Math.abs(long.x)+Math.abs(long.z)>NPC_SIMULATION_RADIUS);
  const selected=game.pedestrianVehicles();
  assert.deepEqual(selected.map((v:any)=>[v.x,v.z]),[[115.5,115.5],[250,1]],'body or moving lookahead clipped at the simulation edge');
}

// A blocked entrance stays empty at dawn, including when the obstacle is not
// rendered for the owner. A second observer prevents the distant-home shortcut.
for(const kind of ['player','remote','parked'] as const) {
  const {system,p}=makeSystem(), far=gameAt(500,500);
  system.setBeachDay(false);system.update(.1,0,context(far));system.setBeachDay(true);
  const exit=p.beachRoute!.exit, game=gameAt(exit.x+180,exit.z);
  game.remotes.set(3,remote(3,p.homeX,p.homeZ));
  if(kind==='player') game.remotes.set(2,remote(2,exit.x,exit.z));
  else game.vehicles.push(car(kind,exit.x,exit.z));
  system.update(.1,.1,context(game));
  assert.equal(p.state,'gone',`${kind} did not block the off-screen entrance`);
  game.remotes.delete(2);game.vehicles=[];
  system.update(.1,.2,context(game));
  assert.equal(p.state,'walk',`${kind} did not release the entrance`);
  system.dispose();
}

// A car actually moves across the visitor's path, with the owner 180 m away.
// These are controlled, slow crossings, not a guarantee for arbitrary motion.
for(const [speed,x0] of [[.5,-168],[1,-170]] as const) {
  for(const role of ['remote','traffic'] as const) {
    const {system,p}=makeSystem(), game=gameAt(center.x+180,center.z);
    Object.assign(p,{x:center.x,z:center.z-10,homeX:center.x,homeZ:center.z+10,
      tx:center.x,tz:center.z+10,state:'walk',timer:-1});
    const v=car(role,x0,center.z);v.heading=Math.PI/2;v.speed=speed;game.vehicles=[v];
    let min=Infinity;
    for(let i=0;i<500 && p.timer===-1;i++) {
      v.x=x0+speed*i*.1;
      system.update(.1,i*.1,context(game));
      const dx=Math.max(0,Math.abs(p.x-v.x)-2),dz=Math.max(0,Math.abs(p.z-v.z)-1);
      min=Math.min(min,Math.hypot(dx,dz));
      assert(min>.40,`${role} overlap during crossing at ${speed} m/s (${min})`);
    }
    assert.equal(p.state,'stand',`${role} pedestrian never resumed the route`);
    system.dispose();
  }
}

// A walking remote observer also moves across the route. This particular slow
// crossing remains separated; other timings can still put the moving player
// inside the NPC's radius because the game cannot control the player's path.
{
  const {system,p}=makeSystem(), game=gameAt(center.x+180,center.z), watcher=remote(2,-167,center.z);
  Object.assign(p,{x:center.x,z:center.z-10,homeX:center.x,homeZ:center.z+10,
    tx:center.x,tz:center.z+10,state:'walk',timer:-1});
  game.remotes.set(2,watcher);let min=Infinity;
  for(let i=0;i<500 && p.timer===-1;i++) {
    watcher.x=-167+.5*i*.1;
    system.update(.1,i*.1,context(game));
    min=Math.min(min,Math.hypot(p.x-watcher.x,p.z-watcher.z));
  }
  assert(min>=.85 && p.state==='stand',`moving observer crossing failed (${min})`);
  system.dispose();
}

// A locally simulated vehicle sweeping completely through a beach visitor in
// one tick produces one hit; an interpolated network copy is avoidance-only.
for(const role of ['traffic','remote','npcpuppet'] as const) {
  const {system,p}=makeSystem(), game=gameAt(center.x+180,center.z);
  Object.assign(p,{x:center.x,y:0,z:center.z,state:'stand',hp:100});
  const v=car(role,center.x,center.z-1.5);v.speed=30;v.spec.len=2;v.spec.wid=1;game.vehicles=[v];
  let deaths=0;system.onDeath=()=>deaths++;
  const starts=game.capturePedVehicleMotion();v.z=center.z+1.5;
  const vehicles=game.pedestrianVehicles(starts);
  assert.equal(vehicles.length,1,`${role} omitted from physics`);
  const ctx={...context(game),vehicles};system.update(.1,0,ctx);system.update(.1,.1,ctx);
  assert.equal(deaths,role==='traffic'?1:0,`${role} sweep hit count`);
  assert.equal(p.state,role==='traffic'?'down':'stand',`${role} sweep state`);
  system.dispose();
}

// Decode the actual passenger state with Game.updateRemotes: the host is culled
// from the renderer at 180 m, but the passenger is still riding that car.
{
  const scene=new THREE.Scene(), vehicle=new Vehicle('lada','remote','#ffffff');
  const makeChar=()=>({root:new THREE.Group(),blob:new THREE.Group(),item:'none',courierBag:null as string|null,
    setWet(){},setCourierBag(color:string|null){this.courierBag=color;},setItem(item:string){this.item=item;},pose(){},dispose(){}});
  const makeR=(id:number,name:string)=>({id,name,tagName:name,char:makeChar(),tag:new THREE.Object3D(),
    veh:null as Vehicle|null,vehKey:'',plate:'',x:180,y:0,z:0,a:0,phase:0,lookKey:'',color:'#ffffff',
    spd:0,flinch:0,inVeh:false,ikey:'',visible:false,weapon:0,hp:100,crouch:false,listings:[],listKey:'[]',
    props:[],taxi:false,driving:false,vehSeat:0,vehIdle:0,rideOwner:null as number|null});
  const driver=makeR(2,'driver'),passenger=makeR(3,'passenger');
  driver.veh=vehicle;driver.vehKey='lada|#ffffff';scene.add(driver.char.root,passenger.char.root);
  const state=(overrides:Record<string,unknown>={})=>({x:180,y:0,z:0,a:0,s:0,v:'',c:'',seat:0,i:'',hp:100,...overrides});
  const packets=[{id:2,name:'driver',nick:'driver',gender:'m',st:state({v:'lada',c:'#ffffff',cb:'raketa'}),stT:performance.now()},
    {id:3,name:'passenger',nick:'passenger',gender:'m',st:state({r:2,seat:1}),stT:performance.now()}];
  const game=gameAt(0,0);
  Object.assign(game,{scene,player:{root:new THREE.Group()},net:{id:1,others:()=>packets},
    remotes:new Map([[2,driver],[3,passenger]]),vehicles:[vehicle],remoteSmokeT:new Map(),drawDist:()=>160,
    updateParkedInscribed:()=>{},spawnSmoke:()=>{},col:{groundAt:()=>0}});
  game.updateRemotes(.1);
  assert.equal(driver.char.courierBag,COURIER_COMPANIES.raketa.color,'valid remote courier bag was not applied');
  assert.equal(passenger.char.courierBag,null,'absent bag should stay hidden');
  assert.equal(vehicle.model.group.visible,false);
  assert.equal(passenger.inVeh,false,'fixture should reproduce the hidden-host seating path');
  assert.equal(passenger.rideOwner,2,'passenger state lost when the host is not rendered');
  assert.deepEqual(game.nearbyRemotePedestrians(),[],'a seated passenger was mistaken for a pedestrian');
  assert.equal(game.pedestrianVehicles().length,1,'hidden driven car was dropped from pedestrian physics');
  Object.assign(packets[0].st,{cb:'unknown-company'});
  Object.assign(packets[1].st,{r:undefined,seat:0});game.updateRemotes(.1);
  assert.equal(driver.char.courierBag,null,'invalid remote bag should be hidden');
  assert.equal(passenger.rideOwner,null,'passenger flag was not cleared after exit');
  assert.deepEqual(game.nearbyRemotePedestrians(),[{x:180,y:0,z:0}]);
  vehicle.dispose();
}
console.log('✓ пляжные NPC: невидимые игроки и транспорт, занятые входы, два наблюдателя, пассажир и движущиеся машины');
