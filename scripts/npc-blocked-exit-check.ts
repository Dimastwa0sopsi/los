import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {VEHICLES} from '../src/game/data';
import {AIDriver,laneOff,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';
const base=generateLayout();
const find=(i:number,j:number)=>{const n=base.nodes.find(n=>n.gi===i&&n.gj===j);assert(n);return n;};
const junction=find(3,3),ends=[find(2,3),find(3,2),find(4,3),find(3,4)];
const L={...base,nodes:base.nodes.map(n=>n.id===junction.id?{...n,light:false}:n)};
const box=(v:any)=>({x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid});
const car=(id:number,x:number,z:number,h:number,type:string,speed=0,y=0)=>({id,x,y,z,heading:h,speed,steer:0,rpm:0,shock:0,spec:VEHICLES[type],model:{group:{visible:true}}}) as any;
let cases=0;
for(let from=0;from<4;from++)for(let to=0;to<4;to++)if(to!==from && to!==(from+2)%4) for(const type of ['lada','bus','dalnoboy']) for(const dt of [1/30,.05]) {
 const entry=ends[from],exit=ends[to],dx=junction.x-entry.x,dz=junction.z-entry.z,d=Math.hypot(dx,dz),ux=dx/d,uz=dz/d;
 const ox=exit.x-junction.x,oz=exit.z-junction.z,ol=Math.hypot(ox,oz),vx=ox/ol,vz=oz/ol;
 const edge=L.edges[L.adj[junction.id].find(x=>x.n===exit.id)!.e],lane=laneOff(edge.kind);
 const driver=car(1,junction.x-ux*35-uz*3,junction.z-uz*35+ux*3,Math.atan2(ux,uz),type,8);
 const obstacle=car(2,junction.x+vx*12-vz*lane,junction.z+vz*12+vx*lane,Math.atan2(vx,vz),'titan');
 const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=[entry.id,junction.id,exit.id];driver.ai=ai;
 const ctx:AICtx={L,vehicles:[driver,obstacle],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 let stopped=false,passed=false;
 for(let frame=0;frame<1500;frame++){
  if(frame===240)ctx.vehicles=[driver];
  ai.step(driver,dt,ctx);
  if(frame<240){
   assert(!trafficSpawnOverlap(box(driver),box(obstacle),0),`контакт при занятом выезде ${JSON.stringify({from,to,type,dt,frame})}`);
   const before=(junction.x-driver.x)*ux+(junction.z-driver.z)*uz;
   assert(before>6,`занял перекрёсток при заблокированном выезде ${JSON.stringify({from,to,type,dt,frame,before})}`);
   if(driver.speed<.1)stopped=true;
  } else if(ai.k>=1&&Math.hypot(driver.x-junction.x,driver.z-junction.z)>20){passed=true;break;}
 }
 assert(stopped&&passed,`не остановился или не продолжил ${JSON.stringify({from,to,type,dt,stopped,passed})}`);cases++;
}
console.log(`✓ заблокированный выезд на повороте: ${cases} симуляций остановки и возобновления движения`);
// A waiting car must not prevent a different stream from using the junction.
{
 const a=ends[0],exit=ends[3],crossFrom=ends[1],crossTo=ends[3];
 const driver=car(1,junction.x-35,junction.z+3,Math.PI/2,'lada',6);
 const obstacle=car(3,junction.x-3,junction.z+12,0,'titan');
 const cross=car(2,junction.x-3,junction.z-35,0,'lada',0);
 const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=[a.id,junction.id,exit.id];driver.ai=ai;
 const crossAI=new AIDriver();crossAI.mode='route';crossAI.obeyLights=false;crossAI.route=[crossFrom.id,junction.id,crossTo.id];cross.ai=crossAI;
 // Cross stream takes the opposite exit to avoid the stationary obstruction.
 crossAI.route=[crossFrom.id,junction.id,ends[2].id];
 const ctx:AICtx={L,vehicles:[driver,obstacle,cross],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 let passed=false;
 for(let frame=0;frame<1200;frame++){
  ai.step(driver,.05,ctx); if(frame>=200)crossAI.step(cross,.05,ctx);
  assert(!trafficSpawnOverlap(box(driver),box(cross),0),`поперечный поток столкнулся, кадр=${frame}`);
  if(frame>=200 && crossAI.k>=1 && Math.hypot(cross.x-junction.x,cross.z-junction.z)>20){passed=true;break;}
 }
 assert(passed,`водитель у занятого выезда заблокировал поперечный поток: x=${cross.x-junction.x}, z=${cross.z-junction.z}`);
}
console.log('✓ поток с другого направления проходит, пока выезд занят');
// Obstacles on another level, opposite lane, or outside the exit corridor must not cause a permanent stop.
for(const variant of ['different-level','hidden','opposite-lane','distant','moving'] as const){
 const start=ends[0],finish=ends[3],driver=car(1,junction.x-35,junction.z+3,Math.PI/2,'lada',6);
 const obstacle=car(2,junction.x+(variant==='opposite-lane'?3:-3),junction.z+(variant==='distant'?38:12),0,'lada',variant==='moving'?5:0,variant==='different-level'?7:0);
 if(variant==='hidden')obstacle.model.group.visible=false;
 const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=[start.id,junction.id,finish.id];driver.ai=ai;
 const ctx:AICtx={L,vehicles:[driver,obstacle],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 let entered=false;
 for(let frame=0;frame<1000;frame++){
  if(variant==='moving')obstacle.z+=obstacle.speed*.05;
  ai.step(driver,.05,ctx);
  if(ai.k>=1){entered=true;break;}
 }
 assert(entered,`ложная блокировка выезда: ${variant}`);
}
console.log('✓ нет ложной блокировки из-за другой полосы, высоты или удалённых машин');
