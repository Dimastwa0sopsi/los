import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {AIDriver,type AICtx} from '../src/game/vehicles';
import {Game} from '../src/game/game';
const L=generateLayout(),a=L.nodes.find(n=>n.gi===2&&n.gj===2)!,b=L.nodes.find(n=>n.gi===3&&n.gj===2)!,c=L.nodes.find(n=>n.gi===4&&n.gj===2)!;
const make=(x:number,z:number,y:number|undefined=0,heading=Math.PI/2)=>({x,z,y,heading,speed:0,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9,hei:1.8},model:{group:{visible:true}}}) as any;
const setup=()=>{
 const v=make(a.x+4,a.z+3);v.speed=6;const ai=new AIDriver();ai.route=[a.id,b.id,c.id];ai.mode='route';ai.obeyLights=false;
 const cx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,y:0,inVehicle:null},lightState:()=> 'green',rand:()=>.5};return {v,ai,cx};
};
// Acceleration/braking in front of vehicles, player and pedestrians.
for(const kind of ['car','ped','player'] as const) {
 const target=(y:number|undefined)=>{const {v,ai,cx}=setup();
  if(kind==='car') {const other=make(v.x+6,v.z,y);other.y=y;cx.vehicles.push(other);}
  else if(kind==='ped') cx.pedestrians=[{x:v.x+6,z:v.z,y}];
  else cx.player={x:v.x+6,z:v.z,y,inVehicle:null};
  return ai.step(v,.05,cx).target;
 };
 const same=target(0),above=target(6),below=target(-6),unknown=target(undefined),margin=target(2);
 assert(same<above,`${kind}: не тормозит на одном уровне`);
 assert.equal(above,below,`${kind}: разные уровни обрабатываются несимметрично`);
 assert.equal(unknown,same,`${kind}: при неизвестной высоте нужна осторожность`);
 assert.equal(margin,same,`${kind}: слишком малый запас по высоте`);
}
// NPC car snapshots do not transmit height; their placeholder y is not proof.
{
 const {v,ai,cx}=setup();v.y=6;const other=make(v.x+6,v.z,0);other.role='npcpuppet';cx.vehicles.push(other);
 assert.equal(ai.step(v,.05,cx).target,0,'копия сетевого трафика с неизвестной высотой не должна игнорироваться');
}
// Passing starts only for a vehicle on the same level and is blocked only by
// a same-level oncoming obstacle; unknown heights remain conservative.
for(const y of [0,6,undefined]) {
 const {v,ai,cx}=setup(),parked=make(v.x+21,v.z,y);parked.y=y;cx.vehicles.push(parked);
 ai.step(v,.5,cx);
 assert.equal((ai as any).passingOffset<-.1,y!==6,`объезд: высота припаркованной машины ${y}`);
}
for(const kind of ['car','ped','player'] as const) for(const y of [0,6,undefined]) {
 const {v,ai,cx}=setup();cx.vehicles.push(make(v.x+21,v.z));
 if(kind==='car') {const other=make(v.x+25,a.z-1.5,y,-Math.PI/2);other.y=y;other.speed=8;cx.vehicles.push(other);}
 else if(kind==='ped') cx.pedestrians=[{x:v.x+15,z:a.z+.75,y}];
 else cx.player={x:v.x+15,z:a.z+.75,y,inVehicle:null};
 ai.step(v,.5,cx);
 assert.equal((ai as any).passingOffset<-.1,y===6,`начало объезда: ${kind} высота ${y}`);
}
// An obstacle appearing after the manoeuvre has begun still forces braking.
for(const kind of ['car','ped','player'] as const) for(const y of [0,6,undefined]) {
 const {v,ai,cx}=setup();(ai as any).passingOffset=-2;(ai as any).passingT=2;
 if(kind==='car'){const other=make(v.x+15,a.z-1.5,y,-Math.PI/2);other.y=y;other.speed=8;cx.vehicles.push(other);}
 else if(kind==='ped')cx.pedestrians=[{x:v.x+15,z:a.z-1.5,y}];
 else cx.player={x:v.x+15,z:a.z-1.5,y,inVehicle:null};
 const result=ai.step(v,.05,cx);
 assert.equal(result.target===0,y!==6,`опасность во время объезда: ${kind}, высота ${y}`);
}
for(const kind of ['car','ped','player'] as const) for(const y of [0,6,undefined]) {
 const {v,ai,cx}=setup(),lane=(ai as any).lanePt(L,a.id,b.id,false);
 v.z=lane.z-4.5;(ai as any).passingOffset=-4.5;(ai as any).passingT=0;
 if(kind==='car'){const other=make(v.x+3,lane.z,y);other.y=y;cx.vehicles.push(other);}
 else if(kind==='ped')cx.pedestrians=[{x:v.x+3,z:lane.z,y}];
 else cx.player={x:v.x+3,z:lane.z,y,inVehicle:null};
 ai.step(v,.1,cx);
 assert.equal((ai as any).passingOffset>-4.5,y===6,`возврат: ${kind} высота ${y}`);
}
// Context carries the actual player, local NPC and remote heights, but puppet
// pedestrian snapshots have no height and must not be treated as ground truth.
{
 const g=Object.create(Game.prototype) as any;
 Object.assign(g,{L,vehicles:[],px:0,py:7,pz:0,inVeh:null,interior:null,online:true,interiorKey:()=>'',rng:{next:()=>.5},
 peds:{onlineMode:true,peds:[{kind:'police',active:true,state:'walk',role:'police',x:1,y:4,z:2},{kind:'puppet',active:true,state:'walk',x:2,y:.15,z:3}]},
 remotes:new Map([[1,{x:3,y:9,z:4,ikey:'',visible:true,inVeh:false,hp:100}]])});
 const ctx=g.aiCtx();assert.equal(ctx.player.y,7);assert.deepEqual(ctx.pedestrians.map((p:any)=>p.y),[4,undefined,9]);
}
console.log('✓ водители: машины и люди на разных уровнях, перестроение и неизвестная высота');
