import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout,type Box} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {VEHICLES} from '../src/game/data';
import {AIDriver,laneOff,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';
const L=generateLayout(),a=L.nodes.find(n=>n.gi===2&&n.gj===2)!,b=L.nodes.find(n=>n.gi===3&&n.gj===2)!,c=L.nodes.find(n=>n.gi===4&&n.gj===2)!;
const box=(x:number,z:number,y0=0,y1=3):Box=>({x0:x-.05,x1:x+.05,z0:z-1.4,z1:z+1.4,y0,y1});
const edge=L.edges[L.adj[a.id].find(x=>x.n===b.id)!.e],off=laneOff(edge.kind);
for(const type of ['lada','bus','dalnoboy'])for(const speed of [5,10,13])for(const dt of [1/30,.05]){
 const v:any={id:1,x:a.x+5,y:0,z:a.z+off,heading:Math.PI/2,speed,steer:0,rpm:0,shock:0,spec:VEHICLES[type],model:{group:{visible:true}}};
 const wall=box(a.x+42,v.z),col=new Collision([]);col.dynamic=[wall];
 const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.obeyLights=false;ai.route=[a.id,b.id,c.id];
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};let stopped=false,passed=false;
 for(let frame=0;frame<1600;frame++){
  if(frame===300)col.dynamic=[];
  ai.step(v,dt,ctx);
  if(frame<300){assert(v.x+v.spec.len/2<wall.x0,`машина проехала стену: ${type}/${speed}/${dt}/${frame}`);if(v.speed<.1)stopped=true;}
  else if(v.x>wall.x1+v.spec.len/2+5){passed=true;break;}
 }
 assert(stopped&&passed,`нет остановки и последующего проезда: ${type}/${speed}/${dt}, ${stopped}/${passed}`);
}
console.log('✓ прямая дорога: остановка перед стеной и продолжение движения');
// Offset and heights: the opposite lane, floor and overpass are not obstructions.
for(const kind of ['other-lane','upper','low','behind','after-node'] as const){
 const v:any={id:1,x:a.x+5,y:0,z:a.z+off,heading:Math.PI/2,speed:5,steer:0,rpm:0,shock:0,spec:VEHICLES.lada,model:{group:{visible:true}}};
 const wall=kind==='other-lane'?box(a.x+35,a.z-off):kind==='upper'?box(a.x+35,v.z,6,9):kind==='low'?box(a.x+35,v.z,0,.4):kind==='behind'?box(a.x-5,v.z):box(b.x+9,v.z);
 const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.obeyLights=false;ai.route=[a.id,b.id,c.id];
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col:new Collision([wall])};
 let progressed=false;
 for(let frame=0;frame<500;frame++){ai.step(v,.05,ctx);if(v.x>a.x+35){progressed=true;break;}}
 assert(progressed,`ложная остановка: ${kind}, x=${v.x-a.x}`);
}
console.log('✓ прямая дорога: другая полоса, уровень, пол, препятствие за узлом и позади');
// A wall on the outbound continuation must not stop the approach across the node.
{
 const v:any={id:1,x:a.x+5,y:0,z:a.z+off,heading:Math.PI/2,speed:6,steer:0,rpm:0,shock:0,spec:VEHICLES.lada,model:{group:{visible:true}}};
 const wall=box(b.x+20,v.z),ai=new AIDriver();ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;v.ai=ai;
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col:new Collision([wall])};
 let entered=false,stopped=false;for(let frame=0;frame<1000;frame++){ai.step(v,.05,ctx);if(ai.k>=1)entered=true;if(entered&&v.speed<.1){stopped=true;break;}}
 assert(entered&&stopped,'должен проехать узел и остановиться перед стеной на следующем участке');
 assert(v.x+v.spec.len/2<wall.x0,'пересёк стену на следующем участке');
}
console.log('✓ препятствие за узлом учитывается после перехода на следующий участок');
// Angled roads and both travel directions; check oriented vehicle body against a thin AABB.
for(const angle of [0,.3,Math.PI/4,1.1])for(const reverse of [false,true])for(const type of ['lada','bus']){
 const co=Math.cos(angle),si=Math.sin(angle),world={...L,nodes:L.nodes.map(n=>{const x=n.x-a.x,z=n.z-a.z;return {...n,x:a.x+x*co-z*si,z:a.z+x*si+z*co};})};
 const start=world.nodes[reverse?c.id:a.id],end=world.nodes[b.id],last=world.nodes[reverse?a.id:c.id],dx=end.x-start.x,dz=end.z-start.z,len=Math.hypot(dx,dz),ux=dx/len,uz=dz/len;
 const wallX=start.x+ux*42-uz*off,wallZ=start.z+uz*42+ux*off;
 const wall:Box={x0:wallX-.15,x1:wallX+.15,z0:wallZ-.15,z1:wallZ+.15,y0:0,y1:3};
 const v:any={id:1,x:start.x+ux*5-uz*off,y:0,z:start.z+uz*5+ux*off,heading:Math.atan2(ux,uz),speed:8,steer:0,rpm:0,shock:0,spec:VEHICLES[type],model:{group:{visible:true}}};
 const col=new Collision([]);col.dynamic=[wall];const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.obeyLights=false;ai.route=[start.id,end.id,last.id];
 const ctx:AICtx={L:world,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};let stopped=false,passed=false;
 for(let frame=0;frame<1200;frame++){
  if(frame===240)col.dynamic=[];ai.step(v,.05,ctx);
  const progress=(v.x-start.x)*ux+(v.z-start.z)*uz;
  if(frame<240){assert(progress+v.spec.len/2<41.7,`наезд на узкое препятствие ${angle}/${reverse}/${type}`);if(v.speed<.1)stopped=true;}
  else if(progress>50){passed=true;break;}
 }
 assert(stopped&&passed,`не остановился или не проехал: ${angle}/${reverse}/${type}`);
}
console.log('✓ узкие препятствия на диагональных дорогах и при движении в обе стороны');
// At higher speed, use a longer approach so braking is physically possible.
for(const speed of [18,22,28])for(const dt of [1/60,1/30,.05]){
 const v:any={id:1,x:a.x+2,y:0,z:a.z+off,heading:Math.PI/2,speed,steer:0,rpm:0,shock:0,spec:VEHICLES.lada,model:{group:{visible:true}}};
 const wall=box(a.x+65,v.z),col=new Collision([wall]);const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.obeyLights=false;ai.route=[a.id,b.id,c.id];
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};let stopped=false;
 for(let frame=0;frame<1000;frame++){ai.step(v,dt,ctx);assert(v.x+v.spec.len/2<wall.x0,`позднее торможение ${speed}/${dt}/${frame} x=${v.x-a.x} wall=${wall.x0-a.x} node=${b.x-a.x} k=${ai.k} v=${v.speed}`);if(v.speed<.1){stopped=true;break;}}
 assert(stopped,`не остановился ${speed}/${dt}`);
}
console.log('✓ торможение перед стеной при разных скоростях и длительности кадра');
// A wall just before a junction is still part of the current road.
for(const turn of [false,true])for(const type of ['lada','bus']){
 const next=turn?L.nodes.find(n=>n.gi===3&&n.gj===3)!:c;
 const v:any={id:1,x:a.x+8,y:0,z:a.z+off,heading:Math.PI/2,speed:8,steer:0,rpm:0,shock:0,spec:VEHICLES[type],model:{group:{visible:true}}};
 const wall=box(b.x-3,v.z),col=new Collision([wall]),ai=new AIDriver();ai.mode='route';ai.route=[a.id,b.id,next.id];ai.obeyLights=false;v.ai=ai;
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};let stopped=false;
 for(let frame=0;frame<800;frame++){ai.step(v,.05,ctx);assert(v.x+v.spec.len/2<wall.x0,`пересёк стену перед узлом ${turn}/${type}/${frame}`);if(v.speed<.1){stopped=true;break;}}
 assert(stopped,`не остановился перед стеной у узла ${turn}/${type}`);
}
console.log('✓ тонкая стена перед узлом на прямом и поворотном маршруте');
// Two drivers stop at a barrier without rear-ending, then resume after it opens.
for(const reverse of [false,true])for(const leader of ['lada','bus']){
 const make=(id:number,x:number,type:string)=>({id,x,y:0,z:a.z+off,heading:Math.PI/2,speed:5,steer:0,rpm:0,shock:0,spec:VEHICLES[type],model:{group:{visible:true}}}) as any;
 const first=make(1,a.x+14,leader),second=make(2,a.x-5,'lada'),vehicles=[first,second],wall=box(a.x+43,a.z+off),col=new Collision([]);col.dynamic=[wall];
 const ais=vehicles.map(v=>{const ai=new AIDriver();ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;v.ai=ai;return ai;});
 const ctx:AICtx={L,vehicles,player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};let stopped=false,passed=false;
 const shape=(v:any)=>({x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid});
 for(let frame=0;frame<1600;frame++){
  if(frame===300)col.dynamic=[];
  for(const index of reverse?[1,0]:[0,1])ais[index].step(vehicles[index],.05,ctx);
  assert(!trafficSpawnOverlap(shape(first),shape(second),0),`столкновение в очереди ${leader}/${reverse}/${frame}`);
  if(frame<300){assert(first.x+first.spec.len/2<wall.x0,`передний проехал стену ${leader}/${reverse}`);if(vehicles.every(v=>v.speed<.1))stopped=true;}
  else if(second.x>wall.x1+8){passed=true;break;}
 }
 assert(stopped&&passed,`очередь не остановилась или не тронулась ${leader}/${reverse}, ${stopped}/${passed}`);
}
console.log('✓ очередь перед барьером: остановка и возобновление без контакта');
