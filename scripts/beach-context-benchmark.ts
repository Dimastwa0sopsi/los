import './domstub';
import { performance } from 'node:perf_hooks';
import { Collision } from '../src/game/collision';
import { RNG } from '../src/game/config';
import { VEHICLES } from '../src/game/data';
import { Game } from '../src/game/game';
import { PedSystem, pedestrianObstacle } from '../src/game/npc';
import { generateLayout } from '../src/game/worldgen';

// Informational only: fixed pedestrian positions and Node, with no renderer,
// physics integration, real network or physical-phone performance claim.
const L=generateLayout(),col=new Collision(L.colliders),px=-210,pz=480;
const peds=new PedSystem(L);(peds as any).beachRandom=new RNG(101);peds.init(0,px,pz);
for(const p of [...peds.peds])if(p.kind!=='beach')peds.removePed(p);
peds.setBeachDay(false);
const vehicle=(x:number,z:number,heading:number,type:string,role:string,speed:number)=>({
  x,y:0,z,heading,speed,role,spec:VEHICLES[type] ?? VEHICLES.lada,
  model:{group:{visible:Math.abs(x-px)+Math.abs(z-pz)<(role==='parked'||role==='rental'||role==='deco'?120:160)}},
});
const vehicles=[...L.parked.map(p=>vehicle(p.x,p.z,p.a,p.type,'parked',0)),
  ...L.staticVehicles.map(p=>vehicle(p.x,p.z,p.a,p.type,'deco',0)),
  ...L.scooterDocks.flatMap(d=>[0,1,2].map(k=>vehicle(d.x-.9+k*.9,d.z,0,'scooter','rental',0))),
  ...peds.peds.filter((_p,i)=>i%3===0).map(p=>vehicle(p.x+4,p.z+4,Math.PI/2,'lada','remote',2))];
const remotes=new Map(Array.from({length:8},(_,i)=>{const x=px+20+i*7,z=pz+10+i*3;
  return [i+2,{id:i+2,x,y:0,z,ikey:'',visible:true,inVeh:false,hp:100,rideOwner:null,veh:null}];}));
const game=Object.create(Game.prototype) as any;
Object.assign(game,{online:true,net:{id:1},px,pz,interior:null,interiorKey:()=>'',peds,vehicles,remotes,inVeh:null,passenger:false});
const ctx={py:0,playerVisible:false,ownerId:1,observers:[...remotes.values()].map(r=>({x:r.x,z:r.z})),lightState:()=>'',hitPlayer:()=>false,
  inside:false,viewDist:160,obstacles:(x:number,z:number,y:number)=>pedestrianObstacle(col,x,z,y),
  suppress:(x:number,z:number)=>game.suppressed(x,z)};
const frames=(n:number)=>{
  const samples:number[]=[];
  for(let i=0;i<n;i++) {
    const start=performance.now(),starts=game.capturePedVehicleMotion();
    peds.update(0,i,{...ctx,px:game.px,pz:game.pz,vehicles:game.pedestrianVehicles(starts),otherPlayers:game.nearbyRemotePedestrians()});
    samples.push(performance.now()-start);
  }
  return samples.sort((a,b)=>a-b);
};
const measure=(label:string)=>{
  frames(100);const samples=frames(600),active=peds.peds.filter(p=>p.active && p.kind==='beach').length,
    copies=peds.peds.filter(p=>p.kind==='puppet').length;
  console.log(`  ${label}: ${active} активных, ${copies} сетевых копий, медиана ${samples[300].toFixed(3)} мс, p95 ${samples[570].toFixed(3)} мс`);
};
console.log(`✓ локальный замер: ${peds.peds.length} посетителей, ${vehicles.length} машин (${vehicles.filter(v=>v.speed).length} движутся), ${remotes.size} игроков`);
measure('ведущий рядом');
// A second independently laid-out crowd represents snapshots broadcast by a
// nearby peer. Build it before timing, not as part of the measured frame.
const peer=new PedSystem(L);(peer as any).beachRandom=new RNG(202);peer.init(0,px,pz);
for(const p of [...peer.peds])if(p.kind!=='beach')peer.removePed(p);
peer.setBeachDay(false);
peer.update(0,0,{...ctx,px,pz,vehicles:[],otherPlayers:[]});
const snapshot=peer.snapshot(px,pz,200).filter(r=>r[7]===2);peer.dispose();
peds.applySnapshot(2,snapshot);game.px=px+350;measure('ведущий далеко, пляж наблюдают');
console.log('  По 600 неподвижных тиков PedSystem и подготовки контекста в Node, без отрисовки, сетевых задержек и реального телефона.');
peds.dispose();
