import './domstub';
import { strict as assert } from 'node:assert';
import { Collision } from '../src/game/collision';
import { RNG } from '../src/game/config';
import { Game } from '../src/game/game';
import { NPC_OWNERSHIP_RADIUS, PED_SNAPSHOT_LIMIT, PedSystem, pedestrianObstacle, type PedestrianContext } from '../src/game/npc';
import { generateLayout } from '../src/game/worldgen';

const layout = generateLayout(), col = new Collision(layout.colliders);
const createPeds = (seed: number, cities: number) => {
  const system = new PedSystem(layout);
  (system as any).beachRandom = new RNG(seed);
  system.init(cities, -45, 480);
  for (const p of [...system.peds]) if (p.kind !== 'beach' && p.kind !== 'city') system.removePed(p);
  return system;
};
const context = (x: number, z: number): PedestrianContext => ({
  px:x, pz:z, py:0, playerVisible:false, lightState:()=>'', hitPlayer:()=>false,
  inside:false, viewDist:220, obstacles:(a,b,y)=>pedestrianObstacle(col,a,b,y), vehicles:[],
});

// Exercise the actual Game.updateNet snapshot call. Unrelated networking and
// rendering are stubs; the loopback server relay is checked separately.
function gameSnapshot(peds: PedSystem, x: number, z: number): number[][] {
  let result: number[][] | undefined;
  const net = {id:1, ready:true, setMoney:()=>{}, sendPeds:(rows:number[][])=>{result=rows;}, requestOfflineVehicles:()=>{}};
  const game: any = {
    settings:{voiceEnabled:false}, online:true, net, state:{money:0},
    netT:-10000, netMoveT:-10000, pedNetT:0, inVeh:null, rideRemote:null,
    px:x, pz:z, interior:null, vehicles:[], peds, remotes:new Map(), voice:{tick:()=>{}},
    updateCarPuppets:()=>{}, updateRemotes:()=>{}, updateOfflineParked:()=>{},
  };
  (Game.prototype as any).updateNet.call(game,.3);
  assert(result, 'the game did not send a pedestrian snapshot');
  return result;
}

// The sender and receiver have one NPC at the same known free position. Check
// both axes, the old 170–200 m gap, and both sides of the ownership boundary.
const owner=createPeds(101,0), guest=createPeds(202,0);
try {
  for (const system of [owner,guest]) {
    for (const p of [...system.peds].slice(1)) system.removePed(p);
    Object.assign(system.peds[0],{x:-225,z:480,homeX:-225,homeZ:480,state:'stand',timer:100,tx:-225,tz:480});
  }
  const point={x:-225,z:480};
  assert(!pedestrianObstacle(col,point.x,point.z,0));
  for (const [dx,dz] of [[0,0],[169.9,0],[170,0],[180,0],[199,0],[200,0],[200.1,0],[220,0],[100,99],[100,100],[100,100.1]]) {
    const x=point.x+dx, z=point.z+dz;
    const remote={online:true,net:{id:2},remotes:new Map([[1,{id:1,x,z,ikey:''}]])};
    const guestCtx={...context(point.x,point.z),suppress:(px:number,pz:number)=>(Game.prototype as any).suppressed.call(remote,px,pz)};
    owner.update(.1,0,context(x,z)); guest.update(.1,0,guestCtx);
    const sent=gameSnapshot(owner,x,z).some(row=>row[0]===owner.peds[0].uid);
    const locallyVisible=guest.peds[0].active;
    const belongsToOwner=dx+dz<=NPC_OWNERSHIP_RADIUS;
    assert.equal(sent,belongsToOwner,`wrong snapshot coverage at ${dx},${dz}`);
    assert.equal(locallyVisible,!belongsToOwner,`wrong local ownership at ${dx},${dz}`);
    assert.notEqual(sent,locallyVisible,`NPC disappeared or was duplicated at ${dx},${dz}`);
  }
  // Reverse the IDs: the nearby lower-ID guest, not the sender, owns the NPC.
  const lower={online:true,net:{id:2},remotes:new Map([[1,{id:1,x:point.x,z:point.z,ikey:''}]])};
  const ownerCtx={...context(point.x+180,point.z),suppress:(x:number,z:number)=>(Game.prototype as any).suppressed.call(lower,x,z)};
  owner.update(.1,1,ownerCtx); guest.update(.1,1,context(point.x,point.z));
  assert.equal(owner.peds[0].active,false);
  assert.equal(gameSnapshot(owner,point.x+180,point.z).length,0);
  assert(guest.peds[0].active);
} finally { owner.dispose(); guest.dispose(); }

// A maximum-setting city crowd plus the entire beach population used to be
// clipped at 36, dropping beach NPCs behind the earlier city entries. This is a
// synthetic cluster for the packet limit, not a performance or collision test.
const crowded=createPeds(303,30);
try {
  const original=crowded.peds;
  assert.equal(original.filter(p=>p.kind==='city').length,30);
  assert.equal(original.filter(p=>p.kind==='beach').length,26);
  for (let i=0;i<original.length;i++) Object.assign(original[i],{x:-220+i%10,z:480+Math.floor(i/10),active:true,state:'stand'});
  const rows=gameSnapshot(crowded,-210,480);
  assert.equal(rows.length,56);
  assert.equal(rows.filter(row=>row[7]===2).length,26);
  assert.equal(new Set(rows.map(row=>row[0])).size,rows.length);
  // More than the bound stays bounded; restore real objects before disposal.
  const extra=Array.from({length:20},(_,i)=>({...original[i],uid:1000+i}));
  let bounded: number[][];
  try { crowded.peds=[...original,...extra]; bounded=gameSnapshot(crowded,-210,480); }
  finally { crowded.peds=original; }
  assert.equal(bounded.length,PED_SNAPSHOT_LIMIT);
  const cars=Array.from({length:18},(_,i)=>[i,'volga','#ffffff',-210,480,0,60,0]);
  const payload='§LGN'+JSON.stringify({p:bounded,v:cars});
  assert(payload.length<20000,'packet would be truncated by the test server');
  console.log(`✓ сеть NPC: границы владения, смена ID и ${rows.length} человек; максимум ${PED_SNAPSHOT_LIMIT}, пакет ${Buffer.byteLength(payload)} байт`);
} finally { crowded.dispose(); }
