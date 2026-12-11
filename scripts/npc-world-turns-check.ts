import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {VEHICLES} from '../src/game/data';
import {AIDriver,laneOff,type AICtx} from '../src/game/vehicles';
const L=generateLayout(),col=new Collision(L.colliders),counts=new Map<string,number>();
let checked=0;
for(const b of L.nodes) for(const i of L.adj[b.id]??[]) for(const j of L.adj[b.id]??[]) {
 if(i.n===j.n)continue;
 const a=L.nodes[i.n],c=L.nodes[j.n],incoming=L.edges[i.e],outgoing=L.edges[j.e];
 if(!a||!c||!incoming||!outgoing)continue;
 const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz),nx=c.x-b.x,nz=c.z-b.z,nlen=Math.hypot(nx,nz);
 if(len<35||nlen<25||Math.abs(dx*nz-dz*nx)/len/nlen<.5)continue;
 const off=laneOff(incoming.kind),x=b.x-dx/len*28-dz/len*off,z=b.z-dz/len*28+dx/len*off;
 const kind=incoming.kind+'/'+outgoing.kind;counts.set(kind,(counts.get(kind)??0)+1);
 for(const model of ['lada','bus','dalnoboy']) {
  const run=(withCollision:boolean)=>{
   const v:any={id:1,x,y:0,z,heading:Math.atan2(dx,dz),speed:8,steer:0,rpm:0,shock:0,spec:VEHICLES[model],model:{group:{visible:true}}};
   const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;
   const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col:withCollision?col:undefined};
   return ai.step(v,0,ctx).target;
  };
  assert.equal(run(true),run(false),`снижение скорости из-за коллайдера: ${model} ${kind} ${a.id}/${b.id}/${c.id}`);checked++;
 }
}
assert(checked>7000,`слишком мало проверок: ${checked}`);
for(const road of ['city','avenue','highway','village','industrial','dirt'])assert([...counts.keys()].some(k=>k.split('/').includes(road)),`нет покрытия дороги ${road}`);
console.log(`✓ карта: ${checked} сравнений на поворотах, ${counts.size} сочетаний типов дорог`);
console.log([...counts.entries()].map(([k,v])=>`${k}: ${v}`).join(', '));
// Run representative turns in the real map with static collision geometry, not only a target snapshot.
{
 let simulated=0;
 for(const wanted of ['city','avenue','village','industrial','dirt'] as const){
  let tested=0;
  outer: for(const b of L.nodes)for(const i of L.adj[b.id]??[])for(const j of L.adj[b.id]??[]){
   if(i.n===j.n||L.edges[i.e]?.kind!==wanted)continue;
   const a=L.nodes[i.n],c=L.nodes[j.n],dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz),nx=c.x-b.x,nz=c.z-b.z,nl=Math.hypot(nx,nz);
   if(l<50||nl<35||Math.abs(dx*nz-dz*nx)/l/nl<.5)continue;
   const off=laneOff(wanted),v:any={id:1,x:b.x-dx/l*30-dz/l*off,y:0,z:b.z-dz/l*30+dx/l*off,heading:Math.atan2(dx,dz),speed:5,steer:0,rpm:0,shock:0,spec:VEHICLES.lada,model:{group:{visible:true}}};
   const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;
   const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};
   let passed=false;
   for(let frame=0;frame<1200;frame++){ai.step(v,.05,ctx);assert(Number.isFinite(v.x)&&Number.isFinite(v.z)&&Number.isFinite(v.speed));if(ai.k>=1&&Math.hypot(v.x-b.x,v.z-b.z)>15){passed=true;break;}}
   assert(passed,`реальный маршрут не пройден: ${wanted} ${a.id}/${b.id}/${c.id}`);
   simulated++;if(++tested>=50)break outer;
  }
  assert(tested>=4,`мало маршрутов ${wanted}: ${tested}`);
 }
 console.log(`✓ ${simulated} маршрутов на реальной карте: водители проходят повороты с коллайдерами`);
}
