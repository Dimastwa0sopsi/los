import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {AIDriver,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';

const base=generateLayout();
const at=(i:number,j:number)=>{const n=base.nodes.find(n=>n.gi===i&&n.gj===j);assert(n);return n;};
const a=at(2,2),b=at(3,2),c=at(4,2),d=at(3,1),e=at(3,3);
const L={...base,nodes:base.nodes.map(n=>n.id===b.id?{...n,light:false}:n)};
const car=(id:number,x:number,z:number,heading:number,y=0,speed=0)=>({id,x,y,z,heading,speed,steer:0,rpm:0,shock:0,
 spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9,hei:1.8},model:{group:{visible:true}}}) as any;
function pair(dist=20,y=0) {
 const east=car(1,b.x-dist,b.z+3,Math.PI/2,0,5),north=car(2,b.x-3,b.z-dist,0,y,5);
 const x=new AIDriver(),z=new AIDriver();x.mode=z.mode='route';x.route=[a.id,b.id,c.id];z.route=[d.id,b.id,e.id];x.obeyLights=z.obeyLights=false;east.ai=x;north.ai=z;
 const ctx:AICtx={L,vehicles:[east,north],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 return {east,north,x,z,ctx};
}
// Equal approaches have a stable order, rather than both treating the other as lower priority.
{
 const {east,north,x,z,ctx}=pair(16);east.speed=north.speed=0;
 const xTarget=(x as any).apply(east,0,east.heading,13,ctx).target;
 const zTarget=(z as any).apply(north,0,north.heading,13,ctx).target;
 assert.equal(xTarget,13);assert(zTarget<13,'второй водитель должен уступать при равной дистанции');
 east.id=4;north.id=2;
 assert((x as any).apply(east,0,east.heading,13,ctx).target<13);
 assert.equal((z as any).apply(north,0,north.heading,13,ctx).target,13);
}
// A vehicle which has advanced to its next segment still occupies the junction.
{
 const {east,north,x,z,ctx}=pair(16);east.x=b.x-3;east.z=b.z+3;x.k=1;
 assert((z as any).apply(north,0,north.heading,13,ctx).target<13,'машина посреди перекрёстка не исчезает из приоритета');
 north.y=7;assert.equal((z as any).apply(north,0,north.heading,13,ctx).target,13,'разные уровни не мешают друг другу');
}
// A stationary car at a red light before the intersection should not block green.
{
 const {east,north,x,z,ctx}=pair(16);const lit={...L,nodes:L.nodes.map(n=>n.id===b.id?{...n,light:true}:n)};
 east.speed=0;north.speed=0;x.obeyLights=z.obeyLights=true;east.id=1;north.id=2;
 ctx.L=lit;ctx.lightState=(_id,ew)=>ew?'red':'green';
 assert.equal((z as any).apply(north,0,north.heading,13,ctx).target,13);
 east.x=b.x-10;
 assert.equal((z as any).apply(north,0,north.heading,13,ctx).target,13,'у стоп-линии зелёный поток не ждёт обычную машину');
 east.spec.len=15;assert((z as any).apply(north,0,north.heading,13,ctx).target<13,'длинный кузов у перекрёстка нельзя игнорировать');
 east.spec.len=4.4;east.x=b.x-16;
 east.speed=3;assert((z as any).apply(north,0,north.heading,13,ctx).target<13,'движущийся нарушитель не игнорируется');
 east.speed=0;x.panicT=3;assert((z as any).apply(north,0,north.heading,13,ctx).target<13,'паникующий водитель не считается ожидающим на красный');
 x.panicT=0;(x as any).ignoreThisLight=true;assert((z as any).apply(north,0,north.heading,13,ctx).target<13,'нарушитель не игнорируется');
 (x as any).ignoreThisLight=false;ctx.lightState=()=> 'yellow';assert((z as any).apply(north,0,north.heading,13,ctx).target<13,'жёлтый сигнал не доказывает остановку');
 x.mode='idle';assert.equal((z as any).apply(north,0,north.heading,13,ctx).target,13,'стоящий вне перекрёстка транспорт не блокирует поток');
}
// Complete simulated approaches; check actual oriented bodies, not just target speed.
for(const sx of [-1,1]) for(const sz of [-1,1]) for(const swapOrder of [false,true]) for(const swapPriority of [false,true]) for(const speed of [0,5]) {
 const h=car(swapPriority?2:1,b.x-sx*25,b.z+sx*3,sx*Math.PI/2,0,speed);
 const v=car(swapPriority?1:2,b.x-sz*3,b.z-sz*25,sz===1?0:Math.PI,0,speed);
 const hAI=new AIDriver(),vAI=new AIDriver();hAI.mode=vAI.mode='route';hAI.obeyLights=vAI.obeyLights=false;
 hAI.route=sx===1?[a.id,b.id,c.id]:[c.id,b.id,a.id];vAI.route=sz===1?[d.id,b.id,e.id]:[e.id,b.id,d.id];h.ai=hAI;v.ai=vAI;
 const ctx:AICtx={L,vehicles:[h,v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 let crossedX=false,crossedZ=false;
 for(let i=0;i<1200;i++){
  const steps=swapOrder?[[vAI,v],[hAI,h]]:[[hAI,h],[vAI,v]];
  for(const [ai,vehicle] of steps as [AIDriver,any][])ai.step(vehicle,1/30,ctx);
  const overlap=trafficSpawnOverlap({x:h.x,z:h.z,heading:h.heading,len:4.4,wid:1.9},{x:v.x,z:v.z,heading:v.heading,len:4.4,wid:1.9},0);
  assert(!overlap,`кузова пересеклись: кадр ${i}, sx ${sx}, sz ${sz}, порядок ${swapOrder}, приоритет ${swapPriority}, скорость ${speed}`);
  if((h.x-b.x)*sx>12)crossedX=true;if((v.z-b.z)*sz>12)crossedZ=true;
  if(crossedX&&crossedZ)break;
 }
 assert(crossedX&&crossedZ,`водители не проехали: направления ${sx},${sz}; x=${h.x-b.x}, z=${v.z-b.z}`);
}
// Four-way arrivals exercise competing approaches and release after the first car passes.
for(const ids of [[1,2,3,4],[4,2,1,3],[3,4,2,1]]) for(const reverse of [false,true]) {
 const cars=[car(ids[0],b.x-25,b.z+3,Math.PI/2,0,4),car(ids[1],b.x+25,b.z-3,-Math.PI/2,0,4),
  car(ids[2],b.x-3,b.z-25,0,0,4),car(ids[3],b.x+3,b.z+25,Math.PI,0,4)];
 const routes=[[a.id,b.id,c.id],[c.id,b.id,a.id],[d.id,b.id,e.id],[e.id,b.id,d.id]];
 const drivers=cars.map((v,i)=>{const ai=new AIDriver();ai.mode='route';ai.obeyLights=false;ai.route=routes[i];v.ai=ai;return ai;});
 const ctx:AICtx={L,vehicles:cars,player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 for(let t=0;t<1800;t++){
  const order=reverse?[3,2,1,0]:[0,1,2,3];for(const i of order)drivers[i].step(cars[i],1/30,ctx);
  for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++){
   const box=(v:any)=>({x:v.x,z:v.z,heading:v.heading,len:4.4,wid:1.9});
   assert(!trafficSpawnOverlap(box(cars[i]),box(cars[j]),0),`четырёхсторонний перекрёсток: контакт ${i}/${j}, кадр ${t}, ids ${ids}`);
  }
  if(cars[0].x>b.x+12&&cars[1].x<b.x-12&&cars[2].z>b.z+12&&cars[3].z<b.z-12)break;
 }
 assert(cars[0].x>b.x+12&&cars[1].x<b.x-12&&cars[2].z>b.z+12&&cars[3].z<b.z-12,`пробка не разобралась: ids ${ids}`);
}
// Direct chase path can call apply before route validation; stale node IDs must not throw.
{
 const {east,x,ctx}=pair();x.mode='chase';x.chaseTarget=()=>({x:east.x+5,z:east.z});x.route=[a.id,999999];
 assert.doesNotThrow(()=>x.step(east,.03,ctx));
}
console.log('✓ перекрёстки: равный приоритет, занятый узел, светофор, разные уровни и движение без пересечения кузовов');
