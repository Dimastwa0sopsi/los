import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout,type Box} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {VEHICLES} from '../src/game/data';
import {AIDriver,laneOff,type AICtx} from '../src/game/vehicles';
const base=generateLayout();
const find=(i:number,j:number)=>{const n=base.nodes.find(n=>n.gi===i&&n.gj===j);assert(n);return n;};
const junction=find(3,3),ends=[find(2,3),find(3,2),find(4,3),find(3,4)];
const L={...base,nodes:base.nodes.map(n=>n.id===junction.id?{...n,light:false}:n)};
function setup(from:number,to:number,type:string,variant:'wall'|'upper'|'low'|'other-lane'|'distant'|'thin',angle=0) {
 const cos=Math.cos(angle),sin=Math.sin(angle);
 const world=angle===0?L:{...L,nodes:L.nodes.map(n=>{const x=n.x-junction.x,z=n.z-junction.z;return {...n,x:junction.x+x*cos-z*sin,z:junction.z+x*sin+z*cos};})};
 const a=world.nodes[ends[from].id],exit=world.nodes[ends[to].id],dx=junction.x-a.x,dz=junction.z-a.z,l=Math.hypot(dx,dz),ux=dx/l,uz=dz/l;
 const nx=exit.x-junction.x,nz=exit.z-junction.z,nl=Math.hypot(nx,nz),ex=nx/nl,ez=nz/nl;
 const edge=world.edges[world.adj[junction.id].find(x=>x.n===exit.id)!.e],off=laneOff(edge.kind);
 const driver:any={id:1,x:junction.x-ux*35-uz*3,y:0,z:junction.z-uz*35+ux*3,heading:Math.atan2(ux,uz),speed:7,steer:0,rpm:0,shock:0,spec:VEHICLES[type],model:{group:{visible:true}}};
 const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=[a.id,junction.id,exit.id];driver.ai=ai;
 const along=variant==='distant'?40:12,side=variant==='other-lane'?-off:off;
 const x=junction.x+ex*along-ez*side,z=junction.z+ez*along+ex*side;
 const width=variant==='thin'?.02:.3;
 const block:Box={x0:x-Math.abs(ex)*width-Math.abs(ez)*1,x1:x+Math.abs(ex)*width+Math.abs(ez)*1,z0:z-Math.abs(ez)*width-Math.abs(ex)*1,z1:z+Math.abs(ez)*width+Math.abs(ex)*1,y0:variant==='upper'?7:0,y1:variant==='upper'?9:variant==='low'?.4:3};
 const col=new Collision([]);col.dynamic=[block];
 const ctx:AICtx={L:world,vehicles:[driver],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};
 return {driver,ai,ctx,col,ux,uz};
}
let cases=0;
for(let from=0;from<4;from++)for(let to=0;to<4;to++)if(to!==from&&to!==(from+2)%4)for(const type of ['lada','bus','dalnoboy'])for(const dt of [1/30,.05])for(const variant of ['wall','thin'] as const){
 const s=setup(from,to,type,variant);let stopped=false,passed=false;
 for(let frame=0;frame<1600;frame++){
  if(frame===240)s.col.dynamic=[];
  s.ai.step(s.driver,dt,s.ctx);
  if(frame<240){const before=(junction.x-s.driver.x)*s.ux+(junction.z-s.driver.z)*s.uz;assert(before>6,`узел занят: ${JSON.stringify({from,to,type,dt,variant,frame,before})}`);if(s.driver.speed<.1)stopped=true;}
  else if(s.ai.k>=1&&Math.hypot(s.driver.x-junction.x,s.driver.z-junction.z)>20){passed=true;break;}
 }
 assert(stopped&&passed,`не остановился или не продолжил: ${JSON.stringify({from,to,type,dt,variant,stopped,passed})}`);cases++;
}
console.log(`✓ препятствие на выезде: ${cases} симуляций остановки и проезда после удаления`);
for(const variant of ['upper','low','other-lane','distant'] as const)for(let from=0;from<4;from++)for(const turn of [-1,1]){
 const s=setup(from,(from+turn+4)%4,'lada',variant);let entered=false;
 for(let frame=0;frame<800;frame++){s.ai.step(s.driver,.05,s.ctx);if(s.ai.k>=1){entered=true;break;}}
 assert(entered,`ложная блокировка ${variant}, направление ${from}/${turn}`);
}
console.log('✓ нет ложных препятствий выше, ниже, на другой полосе или вдали');
// Oblique roads: a thin AABB crossing the exit is detected, a separate lane is not.
for(const angle of [.3,Math.PI/4,1.1])for(let from=0;from<4;from++)for(const turn of [-1,1])for(const variant of ['thin','other-lane'] as const){
 const s=setup(from,(from+turn+4)%4,'lada',variant,angle);let stopped=false,entered=false;
 for(let frame=0;frame<700;frame++){
  s.ai.step(s.driver,.05,s.ctx);if(s.driver.speed<.1)stopped=true;if(s.ai.k>=1){entered=true;break;}
 }
 if(variant==='thin')assert(stopped&&!entered,`тонкое препятствие пропущено ${angle}/${from}/${turn}`);
 else assert(entered,`ложная блокировка косой полосы ${angle}/${from}/${turn}`);
}
console.log('✓ диагональные дороги: тонкие препятствия и соседние полосы');
// Compare with/without the generated city's real colliders at all sampled city-grid turns.
{
 const col=new Collision(base.colliders);let checked=0;
 for(const model of ['lada','bus','dalnoboy'])for(const b of base.nodes.filter(n=>n.gi>=1&&n.gi<=6&&n.gj>=1&&n.gj<=6))for(const first of base.adj[b.id])for(const second of base.adj[b.id]){
  if(first.n===second.n)continue;
  const a=base.nodes[first.n],c=base.nodes[second.n],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz),nx=c.x-b.x,nz=c.z-b.z,nlen=Math.hypot(nx,nz);
  if(len<45||nlen<30||Math.abs(dx*nz-dz*nx)/len/nlen<.5)continue;
  const off=laneOff(base.edges[first.e].kind),x=b.x-dx/len*30-dz/len*off,z=b.z-dz/len*30+dx/len*off;
  const run=(withCol:boolean)=>{
   const v:any={id:1,x,y:0,z,heading:Math.atan2(dx,dz),speed:8,steer:0,rpm:0,shock:0,spec:VEHICLES[model],model:{group:{visible:true}}};
   const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;
   const ctx:AICtx={L:base,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col:withCol?col:undefined};
   return ai.step(v,0,ctx).target;
  };
  assert.equal(run(true),run(false),`городской поворот ложно закрыт: ${model} ${a.id}/${b.id}/${c.id}`);checked++;
 }
 assert(checked>=800,`слишком мало городских поворотов: ${checked}`);
 console.log(`✓ реальные городские коллайдеры: ${checked} проверок без ложной остановки`);
}
// Static geometry, not just the dynamic list, blocks the exit across repeated steps.
{
 const s=setup(0,3,'bus','wall');const wall=s.col.dynamic[0];s.ctx.col=new Collision([wall]);
 let stopped=false;
 for(let frame=0;frame<500;frame++){
  s.ai.step(s.driver,.05,s.ctx);
  assert(junction.x-s.driver.x>6,`проехал через статический коллайдер, кадр ${frame}`);
  if(s.driver.speed<.1)stopped=true;
 }
 assert(stopped,'не остановился перед статической стеной');
}
console.log('✓ статическая геометрия сохраняет остановку');
// A gate can close while a car is still approaching, and can reopen without reloading the map.
for(const type of ['lada','bus','dalnoboy'])for(const delay of [0,20,40]){
 const s=setup(0,3,type,'wall'),gate=s.col.dynamic[0];s.col.dynamic=[];let stopped=false,passed=false;
 for(let frame=0;frame<1200;frame++){
  if(frame===delay)s.col.dynamic=[gate];
  if(frame===240)s.col.dynamic=[];
  s.ai.step(s.driver,.05,s.ctx);
  if(frame>=delay&&frame<240){
   assert(junction.x-s.driver.x>6,`ворота закрылись, а водитель занял узел: ${type}, delay=${delay}, кадр=${frame}`);
   if(s.driver.speed<.1)stopped=true;
  } else if(frame>=240&&s.ai.k>=1&&Math.hypot(s.driver.x-junction.x,s.driver.z-junction.z)>20){passed=true;break;}
 }
 assert(stopped&&passed,`динамические ворота: ${type}, delay=${delay}, ${stopped}/${passed}`);
}
console.log('✓ динамические ворота: закрытие при приближении и повторное открытие');
