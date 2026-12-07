import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {AIDriver,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';
const L=generateLayout();
const car=(id:number,x:number,speed:number,len=4.4)=>({id,x,y:0,z:0,heading:Math.PI/2,speed,steer:0,rpm:0,shock:0,spec:{maxSpeed:32,accel:3.2,len,wid:1.9,hei:1.8},model:{group:{visible:true}}}) as any;
const box=(v:any)=>({x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid});
for(const initial of [8,13,22,28]) for(const len of [4.4,12]) for(const dt of [1/60,1/30,.05]) {
 const v=car(1,0,initial),obstacle=car(2,70,0,len),ai=new AIDriver();v.ai=ai;ai.mode='route';
 const ctx:AICtx={L,vehicles:[v,obstacle],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 let stopped=false;
 for(let i=0;i<1000;i++){
  (ai as any).apply(v,dt,v.heading,initial,ctx);
  assert(!trafficSpawnOverlap(box(v),box(obstacle),0),`контакт с неподвижной машиной: ${initial}, ${len}, dt=${dt}, x=${v.x}`);
  if(v.speed<.01){stopped=true;break;}
 }
 assert(stopped,`не остановился: ${initial}, ${len}, dt=${dt}`);
}
console.log('✓ остановка перед стоящей машиной: разная скорость, длина, длительность кадра');
// Leader brakes from cruise: follow it frame by frame, checking real body overlap.
for(const initial of [8,13,22,28]) for(const distance of [15,25,40]) for(const dt of [1/30,.05]) {
 const follower=car(1,0,initial),leader=car(2,distance,initial),ai=new AIDriver();follower.ai=ai;ai.mode='route';
 const ctx:AICtx={L,vehicles:[follower,leader],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 for(let i=0;i<250;i++){
  leader.speed=Math.max(0,leader.speed-9*dt);leader.x+=leader.speed*dt;
  (ai as any).apply(follower,dt,follower.heading,initial,ctx);
  assert(!trafficSpawnOverlap(box(follower),box(leader),0),`торможение впереди: скорость=${initial}, дистанция=${distance}, dt=${dt}, кадр=${i}, gap=${leader.x-follower.x}`);
 }
}
console.log('✓ резкое торможение впереди');
// Full route following: a queue brakes, then accelerates once the road clears.
for(const dt of [1/30,.05]) for(const reverse of [false,true]) {
 const a=L.nodes.find(n=>n.gi===2&&n.gj===2)!,b=L.nodes.find(n=>n.gi===3&&n.gj===2)!,c=L.nodes.find(n=>n.gi===4&&n.gj===2)!;
 const lead=car(1,a.x+45,10),middle=car(2,a.x+29,10),tail=car(3,a.x+13,10);
 for(const v of [lead,middle,tail])v.z=a.z+3;
 const drivers=[middle,tail].map(v=>{const ai=new AIDriver();ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;v.ai=ai;return ai;});
 // Occupied opposite lane prevents passing during the braking phase.
 const ctx:AICtx={L,vehicles:[lead,middle,tail],player:{x:1e6,z:1e6,inVehicle:null},pedestrians:[{x:a.x+35,z:a.z-3}],lightState:()=> 'green',rand:()=>.5};
 let slowed=false,resumed=false;
 for(let i=0;i<600;i++){
  if(i<50) lead.speed=Math.max(0,lead.speed-9*dt); else if(i>160) lead.speed=Math.min(10,lead.speed+3*dt);
  lead.x+=lead.speed*dt;
  for(const index of reverse?[1,0]:[0,1])drivers[index].step(index===0?middle:tail,dt,ctx);
  for(const [u,v] of [[lead,middle],[middle,tail]] as any[])assert(!trafficSpawnOverlap(box(u),box(v),0),`контакт в очереди: ${dt}, ${reverse}, кадр=${i}`);
  if(i>50 && i<160 && middle.speed<1 && tail.speed<1)slowed=true;
  if(i>160 && slowed && middle.speed>3 && tail.speed>3){resumed=true;break;}
 }
 assert(slowed && resumed,`очередь не остановилась или не возобновила движение: dt=${dt}, reverse=${reverse}, slowed=${slowed}, resumed=${resumed}`);
}
console.log('✓ движение по маршруту: остановка очереди и продолжение движения');
// Red signal controls a real queue until green, rather than only changing its target.
for(const dt of [1/30,.05]) {
 const a=L.nodes.find(n=>n.gi===2&&n.gj===2)!,b=L.nodes.find(n=>n.gi===3&&n.gj===2)!,c=L.nodes.find(n=>n.gi===4&&n.gj===2)!;
 const world={...L,nodes:L.nodes.map(n=>n.id===b.id?{...n,light:true}:n)};
 const lead=car(1,b.x-35,8),tail=car(2,b.x-51,8);lead.z=tail.z=b.z+3;
 const drivers=[lead,tail].map(v=>{const ai=new AIDriver();ai.mode='route';ai.route=[a.id,b.id,c.id];v.ai=ai;return ai;});
 let green=false;
 const ctx:AICtx={L:world,vehicles:[lead,tail],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=>green?'green':'red',rand:()=>.5};
 let stopped=false,passed=false;
 for(let i=0;i<1200;i++) {
  if(i===200)green=true;
  for(let j=0;j<2;j++)drivers[j].step([lead,tail][j],dt,ctx);
  assert(!trafficSpawnOverlap(box(lead),box(tail),0),`красный свет: контакт ${dt}, кадр ${i}`);
  if(!green){assert(lead.x<b.x-5,`пересекли красный сигнал ${dt}`);if(lead.speed<.1 && tail.speed<.1)stopped=true;}
  if(green && tail.x>b.x+12){passed=true;break;}
 }
 assert(stopped&&passed,`очередь у светофора не остановилась или не проехала: dt=${dt}, ${stopped}/${passed}`);
}
console.log('✓ очередь на красном и движение на зелёный');
for(const kind of ['player','pedestrian'] as const) for(const speed of [13,22,28]) for(const dt of [1/30,.05]) {
 const v=car(1,0,speed),ai=new AIDriver();v.ai=ai;ai.mode='route';
 const person={x:70,z:0,y:0};
 const ctx:AICtx={L,vehicles:[v],player:kind==='player'?{...person,inVehicle:null}:{x:1e6,z:1e6,inVehicle:null},pedestrians:kind==='pedestrian'?[person]:[],lightState:()=> 'green',rand:()=>.5};
 let stopped=false;
 for(let i=0;i<1000;i++){
  (ai as any).apply(v,dt,v.heading,speed,ctx);
  assert(v.x+v.spec.len/2+0.5<person.x,`наезд на ${kind}: скорость=${speed}, dt=${dt}`);
  if(v.speed<.01){stopped=true;break;}
 }
 assert(stopped,`не остановился перед ${kind}`);
}
console.log('✓ остановка перед игроком и пешеходом');
