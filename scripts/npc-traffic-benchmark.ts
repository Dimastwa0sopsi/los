import './domstub';
import {strict as assert} from 'node:assert';
import {performance} from 'node:perf_hooks';
import {generateLayout} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {VEHICLES} from '../src/game/data';
import {AIDriver,laneOff,type AICtx} from '../src/game/vehicles';
const L=generateLayout(),col=new Collision(L.colliders);
const roads:{a:number;b:number;c:number}[]=[];
for(const b of L.nodes.filter(n=>n.gi>=1&&n.gi<=8&&n.gj>=1&&n.gj<=8)){
 const links=L.adj[b.id]??[];
 for(const i of links)for(const j of links){
  if(i.n===j.n)continue;const a=L.nodes[i.n],c=L.nodes[j.n],dx=b.x-a.x,dz=b.z-a.z,nx=c.x-b.x,nz=c.z-b.z;
  if(Math.hypot(dx,dz)>45&&Math.hypot(nx,nz)>30&&Math.abs(dx*nz-dz*nx)/Math.hypot(dx,dz)/Math.hypot(nx,nz)>.5){roads.push({a:a.id,b:b.id,c:c.id});break;}
 }
}
assert(roads.length>=50);
const drivers=roads.slice(0,50).map((r,i)=>{
 const a=L.nodes[r.a],b=L.nodes[r.b],dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz),edge=L.edges[L.adj[r.a].find(n=>n.n===r.b)!.e],off=laneOff(edge.kind);
 const v:any={id:i+1,x:b.x-dx/l*28-dz/l*off,y:0,z:b.z-dz/l*28+dx/l*off,heading:Math.atan2(dx,dz),speed:8,steer:0,rpm:0,shock:0,spec:VEHICLES[['lada','bus','dalnoboy'][i%3]],model:{group:{visible:true}}};
 const ai=new AIDriver();ai.mode='route';ai.route=[r.a,r.b,r.c];ai.obeyLights=false;v.ai=ai;return {v,ai};
});
const vehicles=drivers.map(x=>x.v);
const pedestrians=drivers.slice(0,40).map(({v})=>({x:v.x+20,y:0,z:v.z+12}));
const ctx:AICtx={L,vehicles,player:{x:1e6,z:1e6,inVehicle:null},pedestrians,lightState:()=> 'green',rand:()=>.5,col};
function frames(iterations:number,allowAllStopped=false){const samples:number[]=[];let sum=0;for(let frame=0;frame<iterations;frame++){
 const start=performance.now();for(const {v,ai} of drivers)sum+=ai.step(v,0,ctx).target;samples.push(performance.now()-start);
 }assert(Number.isFinite(sum)&&(allowAllStopped?sum>=0:sum>0));return samples;}
frames(100);
const samples=frames(500).sort((a,b)=>a-b);
ctx.col=undefined;frames(100);const without=frames(500).sort((a,b)=>a-b);
console.log(`✓ локальный замер: 50 водителей, 40 пешеходов, 500 неподвижных кадров; с коллайдерами медиана ${samples[250].toFixed(3)} мс, p95 ${samples[475].toFixed(3)} мс; без коллайдеров медиана ${without[250].toFixed(3)} мс, p95 ${without[475].toFixed(3)} мс на кадр`);
console.log('  Только расчёт AIDriver.step в Node, без рендеринга, движения и реального телефона; это не гарантия FPS.');
// Worst-case synthetic lane-changing workload; dt=0 keeps all 50 manoeuvres active.
ctx.col=col;
for(const {ai} of drivers){(ai as any).passingOffset=-2;(ai as any).passingT=2;}
// This deliberately crowded synthetic scene may make every driver brake once
// the longer oncoming-traffic check is active. Zero is a valid speed target.
frames(100,true);
const passing=frames(500,true).sort((a,b)=>a-b);
console.log(`✓ синтетический замер: 50 водителей в режиме перестроения (могут все тормозить), медиана ${passing[250].toFixed(3)} мс, p95 ${passing[475].toFixed(3)} мс на кадр`);
// Close-range pursuit uses the direct-path wall check on each tick.
for(const {v,ai} of drivers){ai.mode='chase';ai.chaseTarget=()=>({x:v.x+25*Math.sin(v.heading),z:v.z+25*Math.cos(v.heading)});}
frames(100);const chase=frames(500).sort((a,b)=>a-b);
console.log(`✓ синтетический замер: 50 близких погонь, медиана ${chase[250].toFixed(3)} мс, p95 ${chase[475].toFixed(3)} мс на кадр`);
