import './domstub';
import { strict as assert } from 'node:assert';
import { Collision } from '../src/game/collision';
import { RNG } from '../src/game/config';
import { Game } from '../src/game/game';
import { PedSystem, pedestrianObstacle, type PedVehicle } from '../src/game/npc';
import { generateLayout } from '../src/game/worldgen';

const L=generateLayout(), col=new Collision(L.colliders), center={x:-162,z:480};
const system=new PedSystem(L);(system as any).beachRandom=new RNG(101);system.init(0,0,0);
const ped=system.peds.find(p=>p.kind==='beach' && p.spot===1)!;
for(const p of [...system.peds])if(p!==ped)system.removePed(p);
const reset=(speed=1.4,seed=42)=>{
  Object.assign(ped,{x:center.x,y:0,z:center.z-10,homeX:center.x,homeZ:center.z+10,
    tx:center.x,tz:center.z+10,state:'walk',timer:-1,speed,seed,hp:100,active:true,
    steerT:0,steerA:undefined,steerSide:undefined,stuckT:0});
  (system as any).resetBeachRoute(ped);
};
const base={px:center.x+180,pz:center.z,py:0,playerVisible:false,otherPlayers:[],
  lightState:()=>'',hitPlayer:()=>false,inside:false,viewDist:160,
  obstacles:(x:number,z:number,y:number)=>pedestrianObstacle(col,x,z,y)};
const clearance=(v:PedVehicle)=>{
  const fx=Math.sin(v.heading!),fz=Math.cos(v.heading!),dx=ped.x-v.x,dz=ped.z-v.z;
  return Math.hypot(Math.max(0,Math.abs(dx*fx+dz*fz)-v.length!/2),
    Math.max(0,Math.abs(dx*fz-dz*fx)-v.width!/2));
};

// Previously the NPC entered the body of this car even though its position
// was already supplied. Exercise both local and interpolated network vehicles
// via the actual Game context, not only the steering function in isolation.
for(const role of ['traffic','remote','npcpuppet'] as const) {
  reset();
  const game=Object.create(Game.prototype) as any;
  const v={x:-178,y:0,z:480,heading:Math.PI/2,speed:2,role,
    spec:{len:4,wid:2,hei:2},model:{group:{visible:false}}};
  Object.assign(game,{online:true,net:{id:1},px:center.x+180,pz:center.z,interior:null,interiorKey:()=>'',
    remotes:new Map(),vehicles:[v],inVeh:null,passenger:false});
  let min=Infinity;
  for(let i=0;i<1200 && ped.timer===-1;i++) {
    v.x=-178+2*i*.05;
    const vehicles=game.pedestrianVehicles();assert.equal(vehicles.length,1);
    assert.equal(vehicles[0].canHit,role==='traffic');
    system.update(.05,i*.05,{...base,vehicles});min=Math.min(min,clearance(vehicles[0]));
    assert(!pedestrianObstacle(col,ped.x,ped.z,ped.y),'prediction pushed NPC through world geometry');
  }
  assert(min>0 && ped.state==='stand',`${role}: moving crossing failed, clearance ${min}`);
}

// Cars on another level must not influence the prediction. A car that appears
// already overlapping the visitor still permits an eventual escape.
{
  reset();
  const elevated:PedVehicle={x:-178,y:6,z:480,heading:Math.PI/2,speed:2,r:2,length:4,width:2,height:2,canHit:false};
  let maxOffset=0;
  for(let i=0;i<1200 && ped.timer===-1;i++) {
    elevated.x=-178+2*i*.05;system.update(.05,i*.05,{...base,vehicles:[elevated]});
    maxOffset=Math.max(maxOffset,Math.abs(ped.x-center.x));
  }
  assert.equal(ped.state,'stand');assert(maxOffset<1e-6,'car on a different level deflected visitor');
  reset();ped.z=480;
  const overlapping:PedVehicle={x:-162,y:0,z:480,heading:Math.PI/2,speed:2,r:2,length:4,width:2,height:2,canHit:false};
  for(let i=0;i<1200 && ped.timer===-1;i++) {
    overlapping.x=-162+2*i*.05;system.update(.05,i*.05,{...base,vehicles:[overlapping]});
    assert(!pedestrianObstacle(col,ped.x,ped.z,ped.y));
  }
  assert.equal(ped.state,'stand','visitor failed to resume after an overlapping car moved away');
}

// Synthetic trajectories in an open beach passage. The grid varies approach
// direction, forward/reverse, speed, body length, walker speed and steering
// side. Initial overlaps are excluded, and contact is sampled each 0.05 s.
// The remaining body overlaps are reported, not presented as a safety guarantee.
let samples=0,skipped=0,overlaps=0,notArrived=0;
for(const speed of [1,2,3,5,10,-1,-2,-3,-5,-10])
for(const time of [5,6,7,8,9,10])
for(const angle of [0,Math.PI/4,Math.PI/2,3*Math.PI/4,Math.PI,-Math.PI/4,-Math.PI/2])
for(const length of [2,4,8])
for(const walkSpeed of [1.2,1.6])
for(const seed of [42,43]) {
  reset(walkSpeed,seed);
  const fx=Math.sin(angle),fz=Math.cos(angle);
  const v:PedVehicle={x:center.x-fx*speed*time,y:0,z:center.z-fz*speed*time,
    heading:angle,speed,r:length/2,length,width:2,height:2,canHit:false};
  if(clearance(v)<=.45){skipped++;continue;}samples++;
  let overlap=false;
  for(let i=0;i<1200 && ped.timer===-1;i++) {
    v.x=center.x+fx*speed*(i*.05-time);v.z=center.z+fz*speed*(i*.05-time);
    system.update(.05,i*.05,{...base,vehicles:[v]});
    if(clearance(v)<.001) overlap=true;
  }
  if(overlap)overlaps++;
  if(ped.state!=='stand')notArrived++;
}
assert.equal(samples,4912);assert.equal(skipped,128);assert.equal(notArrived,0);
// This is a regression ceiling, not a claim that all cases are safe.
assert(overlaps<=50,`too many body overlaps in the fixed trajectory grid: ${overlaps}`);
console.log(`✓ прогноз пляжных NPC: ${samples} проб, ${overlaps} пересечений кузова остаются, все дошли; ${skipped} стартов уже пересекались и исключены`);
system.dispose();
