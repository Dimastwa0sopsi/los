import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {VEHICLES} from '../src/game/data';
import {AIDriver,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';
const L=generateLayout(),a=L.nodes.find(n=>n.gi===2&&n.gj===2)!,b=L.nodes.find(n=>n.gi===3&&n.gj===2)!,c=L.nodes.find(n=>n.gi===4&&n.gj===2)!;
const make=(id:number,x:number,z:number,model:string,y:number)=>({id,x,y,z,heading:Math.PI/2,speed:0,steer:0,rpm:0,shock:0,spec:VEHICLES[model],model:{group:{visible:true}}}) as any;
for(const mode of ['start','return'] as const)for(const model of ['lada','bus','dalnoboy'])for(const ground of [0,5])for(const block of ['body','above','below','ground'] as const){
 const v=make(1,a.x+4,a.z+3,model,ground);v.speed=6;
 const parked=make(2,a.x+25,a.z+3,'lada',ground);const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;
 if(mode==='return'){v.z=a.z-1.5;(ai as any).passingOffset=-4.5;(ai as any).passingT=0;}
 const height=v.spec.hei, y0=block==='body'?ground+height-.4:block==='above'?ground+height+.2:block==='below'?ground-4:ground;
 const y1=block==='body'?ground+height+.4:block==='above'?ground+height+2:block==='below'?ground-1:ground+.3;
 const wall={x0:v.x+5,x1:v.x+6,z0:a.z+.45,z1:a.z+.75,y0,y1};
 if(mode==='return'){wall.x0=v.x-.3;wall.x1=v.x+.3;}
 const ctx:AICtx={L,vehicles:mode==='start'?[v,parked]:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col:new Collision([wall])};
 ai.step(v,.1,ctx);const passing=(ai as any).passingOffset;
 const blocked=block==='body';
 if(mode==='start') assert.equal(passing<-.01,!blocked,`начало ${model}/${ground}/${block}, offset=${passing}`);
 else assert.equal(passing===-4.5,blocked,`возврат ${model}/${ground}/${block}, offset=${passing}`);
}
console.log('✓ габарит по высоте при объезде и возврате на полосу');
// Full motion: an overhead beam blocks a bus from pulling out; after removal it can pass.
for(const model of ['bus','titan'])for(const dt of [1/30,.05]){
 const v=make(1,a.x+3,a.z+3,model,0);v.speed=4;const parked=make(2,a.x+27,a.z+3,'lada',0);
 const beam={x0:a.x+13,x1:a.x+15,z0:a.z-2,z1:a.z+1,y0:2.1,y1:3.8};
 const col=new Collision([]);col.dynamic=[beam];const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;
 const ctx:AICtx={L,vehicles:[v,parked],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};let waiting=false,passed=false;
 for(let frame=0;frame<1600;frame++){
  if(frame===200)col.dynamic=[];ai.step(v,dt,ctx);
  const body=(o:any)=>({x:o.x,z:o.z,heading:o.heading,len:o.spec.len,wid:o.spec.wid});
  assert(!trafficSpawnOverlap(body(v),body(parked),0),`контакт со стоящей машиной ${model}/${dt}/${frame}`);
  if(frame<200){
   const beamBody={x:(beam.x0+beam.x1)/2,z:(beam.z0+beam.z1)/2,heading:0,len:beam.z1-beam.z0,wid:beam.x1-beam.x0};
   assert(!trafficSpawnOverlap(body(v),beamBody,0),`кузов под балкой ${model}/${dt}/${frame}`);
   assert((ai as any).passingOffset>-.1,`начал перестроение под балку ${model}/${dt}/${frame}`);if(v.speed<.2)waiting=true;
  }
  else if(v.x>parked.x+v.spec.len/2+8){passed=true;break;}
 }
 assert(waiting&&passed,`не дождался открытия или не проехал ${model}/${dt}: ${waiting}/${passed}`);
}
console.log('✓ автобус и грузовик ожидают снятия балки и затем объезжают машину');
// A beam appears after the overtake starts, still far enough ahead to brake.
for(const model of ['lada','bus'])for(const dt of [1/30,.05]){
 const v=make(1,a.x+3,a.z+3,model,0);v.speed=5;const parked=make(2,a.x+26,a.z+3,'lada',0);
 const col=new Collision([]),ai=new AIDriver();v.ai=ai;ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;
 const ctx:AICtx={L,vehicles:[v,parked],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};let added=false,slowed=false,passed=false;
 for(let frame=0;frame<1600;frame++){
  if(!added&&(ai as any).passingOffset<-.2){col.dynamic=[{x0:v.x+15,x1:v.x+16,z0:a.z-2,z1:a.z+.5,y0:1,y1:4}];added=true;}
  if(added&&frame===220)col.dynamic=[];
  ai.step(v,dt,ctx);
  const body=(o:any)=>({x:o.x,z:o.z,heading:o.heading,len:o.spec.len,wid:o.spec.wid});
  assert(!trafficSpawnOverlap(body(v),body(parked),0),`контакт припаркованной ${model}/${dt}/${frame}`);
  if(added&&frame<220){
   const wall=col.dynamic[0],w={x:(wall.x0+wall.x1)/2,z:(wall.z0+wall.z1)/2,heading:0,len:wall.z1-wall.z0,wid:wall.x1-wall.x0};
   assert(!trafficSpawnOverlap(body(v),w,0),`наезд на новую балку ${model}/${dt}/${frame}`);
   if(v.speed<.5)slowed=true;
  }
  if(frame>220&&v.x>parked.x+v.spec.len/2+8){passed=true;break;}
 }
 assert(added&&slowed&&passed,`не остановился или не продолжил ${model}/${dt}, ${added}/${slowed}/${passed}`);
}
console.log('✓ торможение при появлении препятствия во время объезда');
// A new obstacle on another level, behind or beyond the corridor is not an emergency.
for(const variant of ['above','below','behind','side','ahead'] as const)for(const model of ['lada','bus'])for(const panic of [false,true]){
 const v=make(1,a.x+8,a.z+1.5,model,0);v.speed=5;const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;
 (ai as any).passingOffset=-1.5;(ai as any).passingT=3;if(panic)ai.panic(v.x,v.z,5);
 const wall={x0:v.x+(variant==='behind'?-10:18),x1:v.x+(variant==='behind'?-9:19),z0:a.z+(variant==='side'?10:-2),z1:a.z+(variant==='side'?11:-1),y0:variant==='above'?6:variant==='below'?-4:0,y1:variant==='above'?8:variant==='below'?-1:4};
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col:new Collision([wall])};
 const result=ai.step(v,.05,ctx);
 assert.equal(result.target===0,variant==='ahead',`новый объект ${variant}/${model}/panic=${panic}: ${result.target}`);
}
console.log('✓ новые препятствия при объезде: высота, положение, паника');
// Exercise the in-progress corridor on rotated layouts and in both directions.
for(const angle of [0,.3,Math.PI/4,1.1])for(const reverse of [false,true])for(const model of ['lada','bus'])for(const elevated of [false,true]){
 const co=Math.cos(angle),si=Math.sin(angle),world={...L,nodes:L.nodes.map(n=>{const x=n.x-a.x,z=n.z-a.z;return {...n,x:a.x+x*co-z*si,z:a.z+x*si+z*co};})};
 const start=world.nodes[reverse?c.id:a.id],end=world.nodes[b.id],last=world.nodes[reverse?a.id:c.id],dx=end.x-start.x,dz=end.z-start.z,l=Math.hypot(dx,dz),ux=dx/l,uz=dz/l;
 const v=make(1,start.x+ux*8-uz*1.5,start.z+uz*8+ux*1.5,model,0);v.heading=Math.atan2(ux,uz);v.speed=5;
 const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.route=[start.id,end.id,last.id];ai.obeyLights=false;(ai as any).passingOffset=-1.5;(ai as any).passingT=3;
 const x=start.x+ux*27+uz*1.5,z=start.z+uz*27-ux*1.5,wall={x0:x-.5,x1:x+.5,z0:z-.5,z1:z+.5,y0:elevated?6:0,y1:elevated?8:4};
 const ctx:AICtx={L:world,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col:new Collision([wall])};
 const result=ai.step(v,.05,ctx);assert.equal(result.target===0,!elevated,`коридор повёрнутой дороги ${angle}/${reverse}/${model}/${elevated}`);
}
console.log('✓ появившаяся стена: направления и диагональные полосы');
