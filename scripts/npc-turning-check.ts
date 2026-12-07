import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {AIDriver,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';
const base=generateLayout();
const node=(i:number,j:number)=>{const n=base.nodes.find(n=>n.gi===i&&n.gj===j);assert(n);return n;};
const center=node(3,3), ends=[node(2,3),node(3,2),node(4,3),node(3,4)];
const L={...base,nodes:base.nodes.map(n=>n.id===center.id?{...n,light:false}:n)};
const box=(v:any)=>({x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid});
let scenarios=0;
for(let from=0;from<4;from++) for(let to=0;to<4;to++) if(to!==from) for(let other=0;other<4;other++) if(other!==from) for(let otherTo=0;otherTo<4;otherTo++) if(otherTo!==other) for(const order of [false,true]) for(const speed of [0,4,8]) for(const invert of [false,true]) {
 const make=(input:number,output:number,id:number)=>{
  const source=ends[input], dx=center.x-source.x,dz=center.z-source.z,len=Math.hypot(dx,dz),ux=dx/len,uz=dz/len;
  const v:any={id,x:center.x-ux*25-uz*3,y:0,z:center.z-uz*25+ux*3,heading:Math.atan2(ux,uz),speed,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9,hei:1.8},model:{group:{visible:true}}};
  const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=[source.id,center.id,ends[output].id];v.ai=ai;return {v,ai};
 };
 const one=make(from,to,invert?2:1),two=make(other,otherTo,invert?1:2);
 const ctx:AICtx={L,vehicles:[one.v,two.v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 let collision=false,complete=false;
 for(let t=0;t<1500;t++){
  for(const p of order?[two,one]:[one,two])p.ai.step(p.v,1/30,ctx);
  if(trafficSpawnOverlap(box(one.v),box(two.v),0)){collision=true;break;}
  if(one.ai.k>=1&&two.ai.k>=1&&Math.hypot(one.v.x-center.x,one.v.z-center.z)>17&&Math.hypot(two.v.x-center.x,two.v.z-center.z)>17){complete=true;break;}
 }
 assert(!collision,`контакт: ${JSON.stringify({from,to,other,otherTo,order,speed,invert})}`);
 assert(complete,`не проехали: ${JSON.stringify({from,to,other,otherTo,order,speed,invert,xy:[one.v.x-center.x,one.v.z-center.z,two.v.x-center.x,two.v.z-center.z]})}`);
 scenarios++;
}
console.log(`✓ повороты на перекрёстке: ${scenarios} симуляций без контакта и блокировки`);
// Queue on one approach and an opposing turning car: each must clear the node.
for(const order of [false,true]) for(const opposingTurn of [false,true]) {
 const make=(x:number,z:number,heading:number,id:number,route:number[])=>{
  const v:any={id,x,y:0,z,heading,speed:3,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9,hei:1.8},model:{group:{visible:true}}};
  const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=route;v.ai=ai;return {v,ai};
 };
 const [west,south,east,north]=ends;
 const cars=[make(center.x-28,center.z+3,Math.PI/2,1,[west.id,center.id,east.id]),
  make(center.x-43,center.z+3,Math.PI/2,3,[west.id,center.id,east.id]),
  make(center.x+28,center.z-3,-Math.PI/2,2,[east.id,center.id,(opposingTurn?north:west).id])];
 const ctx:AICtx={L,vehicles:cars.map(c=>c.v),player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 let done=false;
 for(let t=0;t<2100;t++){
  for(const c of order?[...cars].reverse():cars)c.ai.step(c.v,1/30,ctx);
  for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++)assert(!trafficSpawnOverlap(box(cars[i].v),box(cars[j].v),0),`очередь: столкновение ${i}/${j} кадр ${t}, порядок ${order}, поворот ${opposingTurn}`);
  if(cars.every(c=>c.ai.k>=1&&Math.hypot(c.v.x-center.x,c.v.z-center.z)>17)){done=true;break;}
 }
 assert(done,`очередь не проехала: порядок ${order}, поворот ${opposingTurn}`);
}
console.log('✓ очередь на перекрёстке и встречный поворот');
