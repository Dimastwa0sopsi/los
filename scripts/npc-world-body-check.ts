import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {VEHICLES} from '../src/game/data';
import {AIDriver,laneOff,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';
const L=generateLayout(),col=new Collision(L.colliders);let cases=0,frames=0;
for(const model of ['lada','bus','dalnoboy'])for(const wanted of ['city','avenue','village','industrial','dirt','highway'] as const){
 let tested=0;
 outer:for(const b of L.nodes)for(const i of L.adj[b.id]??[])for(const j of L.adj[b.id]??[]){
  if(i.n===j.n||L.edges[i.e]?.kind!==wanted)continue;
  const a=L.nodes[i.n],c=L.nodes[j.n],dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz),nx=c.x-b.x,nz=c.z-b.z,nl=Math.hypot(nx,nz);
  if(l<50||nl<35||Math.abs(dx*nz-dz*nx)/l/nl<.5)continue;
  const off=laneOff(wanted),v:any={id:1,x:b.x-dx/l*30-dz/l*off,y:0,z:b.z-dz/l*30+dx/l*off,heading:Math.atan2(dx,dz),speed:5,steer:0,rpm:0,shock:0,spec:VEHICLES[model],model:{group:{visible:true}}};
  const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.route=[a.id,b.id,c.id];ai.obeyLights=false;
  const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};
  let passed=false;
  for(let t=0;t<1200;t++){
   const body={x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid};
   const candidates=col.query(v.x,v.z,Math.hypot(v.spec.len,v.spec.wid)/2);
   for(const q of candidates){
    if(q.y1<=v.y+.5||q.y0>=v.y+v.spec.hei)continue;
    const obstacle={x:(q.x0+q.x1)/2,z:(q.z0+q.z1)/2,heading:0,len:q.z1-q.z0,wid:q.x1-q.x0};
    assert(!trafficSpawnOverlap(body,obstacle,0),`кузов пересёк коллайдер: ${model}, ${wanted}, ${a.id}/${b.id}/${c.id}, кадр ${t}`);
   }
   if(ai.k>=1&&Math.hypot(v.x-b.x,v.z-b.z)>15){passed=true;break;}
   ai.step(v,.05,ctx);assert(Number.isFinite(v.x)&&Number.isFinite(v.z)&&Number.isFinite(v.speed));frames++;
  }
  assert(passed,`маршрут не пройден: ${model}, ${wanted}, ${a.id}/${b.id}/${c.id}`);
  cases++;if(++tested>=250)break outer;
 }
 assert(tested>0,`нет подходящих маршрутов ${wanted}/${model}`);
}
console.log(`✓ ${cases} маршрутов, ${frames} кадров: реальные коллайдеры и габариты легковой, автобуса и тягача`);
