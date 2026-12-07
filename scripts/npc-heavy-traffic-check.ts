import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {VEHICLES} from '../src/game/data';
import {AIDriver,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';
const base=generateLayout();
const n=(i:number,j:number)=>{const found=base.nodes.find(x=>x.gi===i&&x.gj===j);assert(found);return found;};
const center=n(3,3),ends=[n(2,3),n(3,2),n(4,3),n(3,4)];
const L={...base,nodes:base.nodes.map(node=>node.id===center.id?{...node,light:false}:node)};
const box=(v:any)=>({x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid});
function make(from:number,to:number,id:number,model:string,speed:number,distance=30) {
 const source=ends[from],dx=center.x-source.x,dz=center.z-source.z,l=Math.hypot(dx,dz),ux=dx/l,uz=dz/l;
 const v:any={id,x:center.x-ux*distance-uz*3,y:0,z:center.z-uz*distance+ux*3,heading:Math.atan2(ux,uz),speed,steer:0,rpm:0,shock:0,spec:VEHICLES[model],model:{group:{visible:true}}};
 const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=[source.id,center.id,ends[to].id];v.ai=ai;return {v,ai};
}
let cases=0;
for(const models of [['lada','bus'],['semi','lada'],['bus','semi'],['titan','titan'],['dalnoboy','lada'],['dalnoboy','semi']])
 for(let from=0;from<4;from++) for(let to=0;to<4;to++) if(to!==from)
 for(let other=0;other<4;other++) if(other!==from) for(let otherTo=0;otherTo<4;otherTo++) if(otherTo!==other)
 for(const invert of [false,true]) for(const speed of [0,8,13]) {
  const one=make(from,to,invert?2:1,models[0],speed),two=make(other,otherTo,invert?1:2,models[1],speed);
  const ctx:AICtx={L,vehicles:[one.v,two.v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
  let done=false;
  for(let i=0;i<1500;i++){
   for(const p of invert?[two,one]:[one,two])p.ai.step(p.v,.05,ctx);
   assert(!trafficSpawnOverlap(box(one.v),box(two.v),0),`контакт: ${JSON.stringify({models,from,to,other,otherTo,invert,speed,frame:i,one:{x:one.v.x-center.x,z:one.v.z-center.z,h:one.v.heading,k:one.ai.k,sp:one.v.speed},two:{x:two.v.x-center.x,z:two.v.z-center.z,h:two.v.heading,k:two.ai.k,sp:two.v.speed}})}`);
   if(one.ai.k>=1&&two.ai.k>=1&&Math.hypot(one.v.x-center.x,one.v.z-center.z)>20&&Math.hypot(two.v.x-center.x,two.v.z-center.z)>20){done=true;break;}
  }
  assert(done,`не проехали: ${JSON.stringify({models,from,to,other,otherTo,invert,speed})}`);cases++;
 }
console.log(`✓ крупный транспорт: ${cases} симуляций поворотов и пересечения потоков`);
// A long vehicle stopped at red must not occupy or deadlock a green cross flow.
for(const model of ['bus','semi','titan','dalnoboy']) for(const horizontal of [false,true]) {
 const stopped=make(horizontal?0:1,horizontal?2:3,1,model,8,45);
 const moving=make(horizontal?1:0,horizontal?3:2,2,'lada',0,32);
 stopped.ai.obeyLights=moving.ai.obeyLights=true;
 const lit={...L,nodes:L.nodes.map(node=>node.id===center.id?{...node,light:true}:node)};
 let green=false;
 const ctx:AICtx={L:lit,vehicles:[stopped.v,moving.v],player:{x:1e6,z:1e6,inVehicle:null},lightState:(_id,ew)=>ew===horizontal?'red':green?'green':'red',rand:()=>.5};
 let stop=false,passed=false;
 for(let t=0;t<1200;t++) {
  if(t===240)green=true;
  stopped.ai.step(stopped.v,.05,ctx);moving.ai.step(moving.v,.05,ctx);
  assert(!trafficSpawnOverlap(box(stopped.v),box(moving.v),0),`контакт на светофоре ${model}/${horizontal} кадр ${t}`);
  if(!green && Math.abs(stopped.v.speed)<.1)stop=true;
  if(green&&moving.ai.k>=1&&Math.hypot(moving.v.x-center.x,moving.v.z-center.z)>20){passed=true;break;}
 }
 assert(stop&&passed,`длинный транспорт блокирует зелёный: ${model}/${horizontal}, остановка=${stop}, проезд=${passed}`);
}
console.log('✓ автобус, тягач и грузовик на красном не блокируют зелёный поток');
// Heavy followers and heavy leaders braking in the same lane.
for(const followerType of ['lada','bus','semi','titan','dalnoboy']) for(const leaderType of ['lada','bus','semi','titan','dalnoboy']) for(const speed of [8,13,22]) for(const dt of [1/30,.05]) {
 const follower=make(0,2,2,followerType,speed,70),leader=make(0,2,1,leaderType,speed,40);
 const ctx:AICtx={L,vehicles:[follower.v,leader.v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 // Apply only longitudinal AI control so passing or intersections cannot mask following behaviour.
 for(let frame=0;frame<250;frame++) {
  leader.v.speed=Math.max(0,leader.v.speed-9*dt);leader.v.x+=leader.v.speed*dt;
  (follower.ai as any).apply(follower.v,dt,follower.v.heading,speed,ctx);
  assert(!trafficSpawnOverlap(box(follower.v),box(leader.v),0),`торможение: ${followerType}/${leaderType}, ${speed}, dt=${dt}, кадр=${frame}`);
 }
}
console.log('✓ торможение в смешанной очереди легковых, автобусов и грузовиков');
// Mixed four-way traffic with no signals; every car must clear the node.
for(const models of [['dalnoboy','lada','bus','titan'],['bus','semi','lada','dalnoboy']]) for(const reverse of [false,true]) {
 const cars=models.map((model,i)=>make(i,(i+2)%4,i+1,model,4,35));
 const ctx:AICtx={L,vehicles:cars.map(c=>c.v),player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 let done=false;
 for(let frame=0;frame<2000;frame++) {
  for(const p of reverse?[...cars].reverse():cars)p.ai.step(p.v,.05,ctx);
  for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++)
   assert(!trafficSpawnOverlap(box(cars[i].v),box(cars[j].v),0),`тяжёлый поток: столкновение ${i}/${j} кадр=${frame}, ${models}`);
  if(cars.every(c=>c.ai.k>=1&&Math.hypot(c.v.x-center.x,c.v.z-center.z)>24)){done=true;break;}
 }
 assert(done,`тяжёлый поток: пробка не разобралась, ${models}, reverse=${reverse}`);
}
console.log('✓ четырёхсторонний смешанный поток проходит перекрёсток');
