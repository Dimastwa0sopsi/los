import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {VEHICLES} from '../src/game/data';
import {AIDriver,laneOff,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';
const base=generateLayout();
const find=(i:number,j:number)=>{const n=base.nodes.find(n=>n.gi===i&&n.gj===j);assert(n);return n;};
const node=find(3,3),ends=[find(2,3),find(3,2),find(4,3),find(3,4)];
const L={...base,nodes:base.nodes.map(n=>n.id===node.id?{...n,light:false}:n)};
const car=(id:number,x:number,z:number,h:number,type:string,speed=0)=>({id,x,y:0,z,heading:h,speed,steer:0,rpm:0,shock:0,spec:VEHICLES[type],model:{group:{visible:true}}}) as any;
const box=(v:any)=>({x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid});
let cases=0;
for(let from=0;from<4;from++)for(let to=0;to<4;to++)if(to!==from&&to!==(from+2)%4) for(const type of ['lada','bus','dalnoboy']) for(const kind of ['pedestrian','player','slow'] as const) for(const dt of [1/30,.05]){
 const a=ends[from],end=ends[to],dx=node.x-a.x,dz=node.z-a.z,dl=Math.hypot(dx,dz),ux=dx/dl,uz=dz/dl;
 const nx=end.x-node.x,nz=end.z-node.z,nl=Math.hypot(nx,nz),ex=nx/nl,ez=nz/nl;
 const edge=L.edges[L.adj[node.id].find(x=>x.n===end.id)!.e],off=laneOff(edge.kind);
 const driver=car(1,node.x-ux*35-uz*3,node.z-uz*35+ux*3,Math.atan2(ux,uz),type,7);
 const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=[a.id,node.id,end.id];driver.ai=ai;
 const x=node.x+ex*12-ez*off,z=node.z+ez*12+ex*off;
 const slow=car(2,x,z,Math.atan2(ex,ez),'titan',.2);
 const person={x,z,y:0};
 const ctx:AICtx={L,vehicles:kind==='slow'?[driver,slow]:[driver],player:kind==='player'?{...person,inVehicle:null}:{x:1e6,z:1e6,inVehicle:null},pedestrians:kind==='pedestrian'?[person]:[],lightState:()=> 'green',rand:()=>.5};
 let stopped=false,passed=false;
 for(let frame=0;frame<1500;frame++){
  if(kind==='slow'){if(frame>=240)slow.speed=8;slow.x+=ex*slow.speed*dt;slow.z+=ez*slow.speed*dt;}
  if(frame===240 && kind==='pedestrian')ctx.pedestrians=[];
  if(frame===240 && kind==='player')ctx.player={x:1e6,z:1e6,inVehicle:null};
  ai.step(driver,dt,ctx);
  if(frame<240){
   const before=(node.x-driver.x)*ux+(node.z-driver.z)*uz;
   assert(before>6,`занят узел: ${JSON.stringify({from,to,type,kind,dt,frame,before})}`);
   if(kind==='slow')assert(!trafficSpawnOverlap(box(driver),box(slow),0),`контакт: ${type}/${dt}`);
   if(driver.speed<.1)stopped=true;
  } else if(ai.k>=1&&Math.hypot(driver.x-node.x,driver.z-node.z)>20){passed=true;break;}
 }
 assert(stopped&&passed,`нет остановки или движения: ${JSON.stringify({from,to,type,kind,dt,stopped,passed})}`);cases++;
}
console.log(`✓ медленная очередь и люди на выезде: ${cases} симуляций остановки и продолжения`);
// Two actual AIs queue at an obstructed turn and both move again after clearance.
for(const from of [0,1,2,3])for(const turn of [-1,1])for(const reverse of [false,true])for(const leaderType of ['bus','dalnoboy'])for(const swapIds of [false,true]){
 const to=(from+turn+4)%4,a=ends[from],end=ends[to],dx=node.x-a.x,dz=node.z-a.z,d=Math.hypot(dx,dz),ux=dx/d,uz=dz/d;
 const ox=end.x-node.x,oz=end.z-node.z,ol=Math.hypot(ox,oz),ex=ox/ol,ez=oz/ol;
 const edge=L.edges[L.adj[node.id].find(x=>x.n===end.id)!.e],off=laneOff(edge.kind);
 const vehicles=[car(swapIds?2:1,node.x-ux*35-uz*3,node.z-uz*35+ux*3,Math.atan2(ux,uz),leaderType,6),car(swapIds?1:2,node.x-ux*58-uz*3,node.z-uz*58+ux*3,Math.atan2(ux,uz),'lada',6)];
 const ais=vehicles.map(v=>{const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=[a.id,node.id,end.id];v.ai=ai;return ai;});
 const person={x:node.x+ex*12-ez*off,z:node.z+ez*12+ex*off,y:0};
 const ctx:AICtx={L,vehicles,player:{x:1e6,z:1e6,inVehicle:null},pedestrians:[person],lightState:()=> 'green',rand:()=>.5};
 let stopped=false,passed=false;
 for(let frame=0;frame<1600;frame++){
  if(frame===300)ctx.pedestrians=[];
  for(const i of reverse?[1,0]:[0,1])ais[i].step(vehicles[i],.05,ctx);
  assert(!trafficSpawnOverlap(box(vehicles[0]),box(vehicles[1]),0),`контакт в очереди ${JSON.stringify({from,to,reverse,frame,one:{x:vehicles[0].x-node.x,z:vehicles[0].z-node.z,h:vehicles[0].heading,s:vehicles[0].speed,k:ais[0].k},two:{x:vehicles[1].x-node.x,z:vehicles[1].z-node.z,h:vehicles[1].heading,s:vehicles[1].speed,k:ais[1].k}})}`);
  if(frame<300){
   for(const v of vehicles)assert((node.x-v.x)*ux+(node.z-v.z)*uz>6,`перекрёсток занят при очереди ${from}/${to}/${frame}`);
   if(vehicles.every(v=>v.speed<.1))stopped=true;
  } else if(vehicles.every((v,i)=>ais[i].k>=1&&Math.hypot(v.x-node.x,v.z-node.z)>20)){passed=true;break;}
 }
 assert(stopped&&passed,`очередь не остановилась или не тронулась ${JSON.stringify({from,to,reverse,stopped,passed})}`);
}
console.log('✓ очередь из крупной и легковой машины: остановка без контакта и возобновление');
// Unknown pedestrian height is treated conservatively, but another level and an occupied player are not.
for(const kind of ['unknown','upper','occupied','other-lane','far'] as const){
 const driver=car(1,node.x-35,node.z+3,Math.PI/2,'lada',6),ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=[ends[0].id,node.id,ends[3].id];driver.ai=ai;
 const person={x:node.x+(kind==='other-lane'?3:-3),z:node.z+(kind==='far'?40:12),y:kind==='upper'?7:kind==='unknown'?undefined:0};
 const ctx:AICtx={L,vehicles:[driver],player:kind==='occupied'?{...person,inVehicle:driver}:{x:1e6,z:1e6,inVehicle:null},pedestrians:kind==='occupied'?[]:[person],lightState:()=> 'green',rand:()=>.5};
 let stopped=false,entered=false;
 for(let frame=0;frame<700;frame++){
  ai.step(driver,.05,ctx);
  if(driver.speed<.1)stopped=true;if(ai.k>=1){entered=true;break;}
 }
 if(kind==='unknown')assert(stopped&&!entered,'неизвестная высота должна считаться помехой');
 else assert(entered,`ложная остановка из-за ${kind}`);
}
console.log('✓ люди: неизвестная высота, другие уровни и полосы, игрок в автомобиле');
// Slowly moving traffic eventually clears naturally without deletion or teleportation.
for(const speed of [.3,1,1.49])for(const type of ['lada','bus','dalnoboy']){
 const driver=car(1,node.x-35,node.z+3,Math.PI/2,type,7),slow=car(2,node.x-3,node.z+12,0,'titan',speed);
 const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=[ends[0].id,node.id,ends[3].id];driver.ai=ai;
 const ctx:AICtx={L,vehicles:[driver,slow],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 let passed=false;
 for(let frame=0;frame<2400;frame++){
  slow.z+=slow.speed*.05;ai.step(driver,.05,ctx);
  assert(!trafficSpawnOverlap(box(driver),box(slow),0),`контакт с медленной очередью ${speed}/${type}, кадр ${frame}`);
  if(ai.k>=1&&Math.hypot(driver.x-node.x,driver.z-node.z)>20){passed=true;break;}
 }
 assert(passed,`застрял за движущейся очередью ${speed}/${type}`);
}
console.log('✓ медленная очередь самостоятельно освобождает выезд');
