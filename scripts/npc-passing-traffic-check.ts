import {strict as assert} from 'node:assert';
import {VEHICLES} from '../src/game/data';
import {generateLayout} from '../src/game/worldgen';
import {AIDriver,laneOff,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';

// A long road without an intersection, rotated for each scenario. Distances
// below are measured along the road, not on a particular world axis.
function road(heading:number){
 const ux=Math.sin(heading),uz=Math.cos(heading),nx=-uz,nz=ux;
 const point=(along:number,side:number)=>({x:ux*along+nx*side,z:uz*along+nz*side});
 const nodes=[-150,400,600,-350].map((n,id)=>({id,...point(n,0)}));
 const edges=[{id:0,a:0,b:1,w:12,kind:'city'},{id:1,a:1,b:2,w:12,kind:'city'},{id:2,a:0,b:3,w:12,kind:'city'}];
 const adj=[[{e:0,n:1},{e:2,n:3}],[{e:0,n:0},{e:1,n:2}],[{e:1,n:1}],[{e:2,n:0}]];
 const L={nodes,edges,adj} as unknown as AICtx['L'];
 const progress=(o:{x:number;z:number})=>o.x*ux+o.z*uz;
 return {L,point,progress};
}
const shape=(v:any)=>({x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid});
function vehicle(id:number,point:{x:number;z:number},heading:number,speed:number,type='lada'){
 return {id,...point,y:0,heading,speed,steer:0,rpm:0,shock:0,spec:VEHICLES[type],model:{group:{visible:true}}} as any;
}
function setup(heading:number,type='lada',mode:'wander'|'route'='route'){
 const r=road(heading);
 const v=vehicle(1,r.point(0,3),heading,6,type),parked=vehicle(2,r.point(25,3),heading,0);
 const ai=new AIDriver();ai.mode=mode;ai.route=[0,1,2];ai.obeyLights=false;v.ai=ai;
 const ctx:AICtx={L:r.L,vehicles:[v,parked],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 return {...r,v,parked,ai,ctx};
}

// A vehicle can be well outside the old fixed 65m / 18m corridor but still
// reach the passing lane before the driver has finished the manoeuvre.
let simulations=0;
for(const kind of ['oncoming-ai','oncoming-constant','rear-constant'] as const)
for(const type of ['lada','bus'])for(const speed of [13,22,30])
for(const heading of [0,.43,Math.PI/2])for(const dt of [1/30,.05])for(const order of [0,1]){
 const s=setup(heading,type,order?'wander':'route');
 const front=kind!=='rear-constant',distance=front?(speed===13?95:speed===22?110:140):-(speed===13?45:speed===22?70:95);
 const other=vehicle(3,s.point(distance,-3),heading+(front?Math.PI:0),speed);
 s.ctx.vehicles.push(other);
 let otherAI:AIDriver|null=null;
 if(kind==='oncoming-ai'){
  otherAI=new AIDriver();otherAI.mode='route';otherAI.route=[1,0,3];otherAI.obeyLights=false;otherAI.speedMul=speed/13;other.ai=otherAI;
 }
 const advanceOther=()=>{
  if(otherAI)otherAI.step(other,dt,s.ctx);
  else {other.x+=Math.sin(other.heading)*speed*dt;other.z+=Math.cos(other.heading)*speed*dt;}
 };
 let passed=false,started=false;
 for(let frame=0;frame<2200;frame++){
  if(order)advanceOther();
  s.ai.step(s.v,dt,s.ctx);
  if(!order)advanceOther();
  const tag=`${kind}/${type}/${speed}/${heading}/${dt}/${order}/frame=${frame}`;
  if(frame===0)assert(Math.abs((s.ai as any).passingOffset)<1e-8,`выезд перед приближающейся машиной: ${tag}`);
  if(!started && (s.ai as any).passingOffset<-.1){
   const relative=s.progress(other)-s.progress(s.v);
   assert(front?relative< -18:relative>65,`начал объезд, пока встречная или задняя машина ещё рядом: ${tag}, f=${relative}`);
   started=true;
  }
  assert(!trafficSpawnOverlap(shape(s.v),shape(s.parked),0),`столкновение со стоящей машиной: ${tag}`);
  assert(!trafficSpawnOverlap(shape(s.v),shape(other),0),`столкновение с движущейся машиной: ${tag}`);
  if(s.progress(s.v)>s.progress(s.parked)+12){passed=true;break;}
 }
 assert(started&&passed,`не дождался проезда и не объехал препятствие: ${kind}/${type}/${speed}/${heading}/${dt}/${order}`);
 simulations++;
}
console.log(`✓ скорость и направление движения при объезде: ${simulations} симуляций с встречными и приближающимися сзади машинами`);

// A new oncoming vehicle may become visible after the manoeuvre has started.
// These examples still leave enough space to brake before it reaches the lane.
for(const kind of ['ai','constant'] as const)for(const speed of [13,22])for(const heading of [0,.43,Math.PI/2])for(const dt of [1/30,.05]){
 const s=setup(heading);
 for(let elapsed=0;elapsed<1-1e-8;elapsed+=dt)s.ai.step(s.v,dt,s.ctx);
 assert((s.ai as any).passingOffset<-.5,'манёвр ещё не начался');
 const other=vehicle(3,s.point(s.progress(s.v)+(speed===13?80:100),-3),heading+Math.PI,speed);
 const otherAI=new AIDriver();otherAI.mode='route';otherAI.route=[1,0,3];otherAI.obeyLights=false;otherAI.speedMul=speed/13;other.ai=otherAI;
 s.ctx.vehicles.push(other);
 let passed=false;
 for(let frame=0;frame<2200;frame++){
  const result=s.ai.step(s.v,dt,s.ctx);
  if(frame===0)assert.equal(result.target,0,`не заметил появившуюся встречную: ${kind}/${speed}/${heading}/${dt}`);
  if(kind==='ai')otherAI.step(other,dt,s.ctx);
  else {other.x+=Math.sin(other.heading)*speed*dt;other.z+=Math.cos(other.heading)*speed*dt;}
  const tag=`${kind}/${speed}/${heading}/${dt}/frame=${frame}`;
  assert(!trafficSpawnOverlap(shape(s.v),shape(s.parked),0),`наезд на стоящую машину: ${tag}`);
  assert(!trafficSpawnOverlap(shape(s.v),shape(other),0),`наезд на появившуюся встречную: ${tag}`);
  if(s.progress(s.v)>s.progress(s.parked)+12){passed=true;break;}
 }
 assert(passed,`не продолжил объезд после проезда встречной: ${kind}/${speed}/${heading}/${dt}`);
}
console.log('✓ торможение при появлении встречной во время объезда и продолжение после её проезда');

// If the oncoming driver appears after the car is already alongside the
// obstruction, both can wait. Once that traffic is removed, motion resumes.
for(const speed of [13,22])for(const dt of [1/30,.05]){
 const s=setup(Math.PI/2);
 for(let elapsed=0;elapsed<2-1e-8;elapsed+=dt)s.ai.step(s.v,dt,s.ctx);
 const other=vehicle(3,s.point(s.progress(s.v)+65,-3),-Math.PI/2,speed);
 const otherAI=new AIDriver();otherAI.mode='route';otherAI.route=[1,0,3];otherAI.obeyLights=false;otherAI.speedMul=speed/13;other.ai=otherAI;s.ctx.vehicles.push(other);
 let stopped=false,passed=false;
 for(let frame=0;frame<1800;frame++){
  if(frame===Math.round(15/dt))s.ctx.vehicles=s.ctx.vehicles.filter(v=>v!==other);
  s.ai.step(s.v,dt,s.ctx);
  if(s.ctx.vehicles.includes(other)){
   otherAI.step(other,dt,s.ctx);
   assert(!trafficSpawnOverlap(shape(s.v),shape(other),0),'столкновение при позднем появлении встречной');
   if(s.v.speed<.1)stopped=true;
  }
  assert(!trafficSpawnOverlap(shape(s.v),shape(s.parked),0),'наезд на припаркованную машину');
  if(s.progress(s.v)>s.progress(s.parked)+12){passed=true;break;}
 }
 assert(stopped&&passed,'не затормозил или не продолжил после освобождения дороги');
}
console.log('✓ поздняя встречная: остановка и продолжение после освобождения полосы');

// The longer look-ahead must not make unrelated traffic prohibit a pass.
for(const variant of ['free','distant','behind-away','rear-stationary','front-away','other-level','outside-lane','hidden','puppet-unknown','reverse-oncoming','unknown-speed'] as const){
 const s=setup(Math.PI/2);
 const along=variant==='distant'?400:variant==='behind-away'||variant==='rear-stationary'?-55:100;
 const side=variant==='outside-lane'?-18:-3;
 const other=vehicle(3,s.point(along,side),Math.PI/2+(variant==='behind-away'||variant==='distant'||variant==='other-level'||variant==='hidden'||variant==='puppet-unknown'||variant==='unknown-speed'?Math.PI:0),22);
 if(variant==='rear-stationary')other.speed=0;
 if(variant==='reverse-oncoming')other.speed=-22;
 if(variant==='unknown-speed')other.speed=NaN;
 if(variant==='other-level'||variant==='puppet-unknown')other.y=8;
 if(variant==='hidden')other.model.group.visible=false;
 if(variant==='puppet-unknown')other.role='npcpuppet';
 if(variant!=='free')s.ctx.vehicles.push(other);
 s.ai.step(s.v,.1,s.ctx);
 const blocked=['puppet-unknown','reverse-oncoming','unknown-speed'].includes(variant);
 assert.equal((s.ai as any).passingOffset<-.01,!blocked,`неверное решение для ${variant}`);
}
console.log('✓ дальние, разъезжающиеся, невидимые и разноуровневые машины; неизвестная скорость и обратный ход');

// The in-progress check also respects direction, visibility and height.
for(const variant of ['approaching','far','behind','away','other-level','outside-lane','hidden','puppet-unknown','reverse-oncoming','unknown-speed','panic'] as const){
 const s=setup(Math.PI/2);
 Object.assign(s.v,s.point(0,1));(s.ai as any).passingOffset=-2;(s.ai as any).passingT=2;
 const along=variant==='far'?400:variant==='behind'?-55:100,side=variant==='outside-lane'?-18:-3;
 const other=vehicle(3,s.point(along,side),Math.PI/2+(['away','reverse-oncoming'].includes(variant)?0:Math.PI),22);
 if(variant==='reverse-oncoming')other.speed=-22;
 if(variant==='unknown-speed')other.speed=NaN;
 if(variant==='other-level'||variant==='puppet-unknown')other.y=8;
 if(variant==='hidden')other.model.group.visible=false;
 if(variant==='puppet-unknown')other.role='npcpuppet';
 if(variant==='panic')s.ai.panic(s.v.x,s.v.z,5);
 s.ctx.vehicles.push(other);
 const result=s.ai.step(s.v,.1,s.ctx);
 const blocked=['approaching','puppet-unknown','reverse-oncoming','unknown-speed','panic'].includes(variant);
 assert.equal(result.target===0,blocked,`неверное торможение во время объезда: ${variant}`);
}
console.log('✓ во время манёвра: направление, паника, видимость, другие уровни и неизвестная скорость');

// Use actual roads in both directions as well as synthetic rotated layouts.
// A clear control must be able to start, then a fast approaching vehicle in the
// intended passing corridor must prevent the same manoeuvre.
{
 const L=generateLayout();let count=0;
 for(const kind of ['city','avenue','highway','village'] as const){
  const roads=L.edges.filter(e=>e.kind===kind&&Math.hypot(L.nodes[e.a].x-L.nodes[e.b].x,L.nodes[e.a].z-L.nodes[e.b].z)>55).slice(0,3);
  assert(roads.length>0,`нет проверочных дорог типа ${kind}`);
  for(const edge of roads)for(const [from,to] of [[edge.a,edge.b],[edge.b,edge.a]]){
   const a=L.nodes[from],b=L.nodes[to],len=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/len,uz=(b.z-a.z)/len,nx=-uz,nz=ux;
   const point=(along:number,side:number)=>({x:a.x+ux*along+nx*side,z:a.z+uz*along+nz*side});
   const heading=Math.atan2(ux,uz),off=laneOff(kind),passDistance=kind==='village'?2*off:4.5;
   const decision=(withTraffic:boolean)=>{
    const v=vehicle(1,point(4,off),heading,6),parked=vehicle(2,point(25,off),heading,0);
    const ai=new AIDriver();ai.mode='route';ai.route=[from,to];ai.obeyLights=false;v.ai=ai;
    const vehicles=[v,parked];if(withTraffic)vehicles.push(vehicle(3,point(104,off-passDistance),heading+Math.PI,22));
    const ctx:AICtx={L,vehicles,player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
    ai.step(v,.05,ctx);return (ai as any).passingOffset<-.01;
   };
   assert(decision(false),`контрольный объезд не начался: ${kind}/${from}->${to}`);
   assert(!decision(true),`пропущена встречная машина: ${kind}/${from}->${to}`);
   count++;
  }
 }
 console.log(`✓ ${count} направлений на реальных дорогах: город, проспект, шоссе и деревня`);
}

// Optional diagnostic for the known, not-yet-fixed late rear-approach case.
// It reports the current result without making CI require a collision.
if(process.argv.includes('--diagnose-late-rear')){
 const s=setup(Math.PI/2),dt=.05;
 for(let i=0;i<10;i++)s.ai.step(s.v,dt,s.ctx);
 const other=vehicle(3,s.point(s.progress(s.v)-50,-3),Math.PI/2,22);s.ctx.vehicles.push(other);
 let contact=-1;
 for(let frame=0;frame<500;frame++){
  s.ai.step(s.v,dt,s.ctx);other.x+=22*dt;
  if(trafficSpawnOverlap(shape(s.v),shape(other),0)){contact=frame;break;}
  if(s.progress(other)>s.progress(s.v)+20 && s.progress(s.v)>s.progress(s.parked)+50)break;
 }
 console.log(contact<0?'Диагностика поздней машины сзади: контакта не обнаружено':'Диагностика поздней машины сзади: обнаружен контакт на кадре '+contact+' — сценарий ещё требует исправления');
}
