import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {AIDriver,trafficCrash,type AICtx} from '../src/game/vehicles';
const L=generateLayout(),a=L.nodes.find(n=>n.gi===2&&n.gj===2)!,b=L.nodes.find(n=>n.gi===3&&n.gj===2)!,c=L.nodes.find(n=>n.gi===4&&n.gj===2)!,turn=L.nodes.find(n=>n.gi===3&&n.gj===3)!;
const car=(x:number,z:number,speed:number,heading=Math.PI/2)=>({x,y:0,z,heading,speed,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9,hei:1.8},model:{group:{visible:true}}}) as any;
function setup(mode:'free'|'cross'|'person'|'red'|'turn'|'oncoming'|'wall'){
 const v=car(a.x+35,a.z+3,5),parked=car(a.x+55,a.z+3,0),ai=new AIDriver();ai.route=[a.id,b.id,mode==='turn'?turn.id:c.id];ai.obeyLights=true;v.ai=ai;
 const vehicles=[v,parked];if(mode==='cross')vehicles.push(car(b.x,b.z+15,8,Math.PI));if(mode==='oncoming')vehicles.push(car(b.x+12,b.z-3,8,-Math.PI/2));
 const ctx:AICtx={L,vehicles,player:{x:1e6,z:1e6,inVehicle:null},pedestrians:mode==='person'?[{x:b.x,z:b.z}]:[],lightState:()=>mode==='red'?'red':'green',rand:()=>.5,
  col:mode==='wall'?{query:()=>[{y0:0,y1:3}]} as any:undefined};
 return {v,parked,ai,ctx};
}
for(const mode of ['free','cross','person','red','turn','oncoming','wall'] as const){
 const s=setup(mode);s.ai.step(s.v,.1,s.ctx);
 assert.equal(s.ai.passingT>0,mode==='free',`неверное решение на перекрёстке: ${mode}`);
}
{
 const s=setup('free');let crashed=false,min=Infinity;
 for(let i=0;i<1200;i++){s.ai.step(s.v,1/30,s.ctx);min=Math.min(min,Math.hypot(s.v.x-s.parked.x,s.v.z-s.parked.z));if(trafficCrash(s.v,s.parked))crashed=true;if(s.v.x>s.parked.x+10)break;}
 assert(!crashed,`наезд при проезде перекрёстка, расстояние ${min}`);assert(s.v.x>s.parked.x+10,`не объехал машину на перекрёстке: ${s.v.x-a.x},${s.v.z-a.z}`);
}
for(const hazard of ['cross','person','red'] as const){
 const s=setup('free');s.ai.step(s.v,.1,s.ctx);assert(s.ai.passingT>0);
 if(hazard==='cross')s.ctx.vehicles.push(car(b.x,b.z+10,8,Math.PI));
 if(hazard==='person')s.ctx.pedestrians=[{x:b.x,z:b.z}];
 if(hazard==='red')s.ctx.lightState=()=> 'red';
 assert.equal(s.ai.step(s.v,.1,s.ctx).target,0,`не затормозил при новой опасности: ${hazard}`);
}
console.log('✓ объезд припаркованной машины у перекрёстка при свободном прямом пути');
