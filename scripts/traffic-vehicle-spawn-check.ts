import './domstub';
import { strict as assert } from 'node:assert';
import { Game } from '../src/game/game';
import { Collision } from '../src/game/collision';
import { trafficSpawnOverlap } from '../src/game/vehicles';

const base={x:0,z:0,heading:0,len:12,wid:2.5};
assert(trafficSpawnOverlap(base,{x:0,z:15,heading:0,len:22,wid:2.5}),'длинные машины должны учитываться по кузову');
assert(trafficSpawnOverlap(base,{x:0,z:4,heading:Math.PI/2,len:12,wid:2.5}),'повёрнутую машину не заметили');
assert(!trafficSpawnOverlap(base,{x:5,z:0,heading:0,len:12,wid:2.5}),'соседнюю свободную полосу ошибочно заняли');
const L={nodes:[{id:0,x:100,z:0},{id:1,x:130,z:0}],adj:[[{n:1,e:0}]],edges:[{id:0,a:0,b:1,kind:'city',w:12}]};
for (const scenario of ['long','rotated','parallel','hidden'] as const) {
 const g=Object.create(Game.prototype) as any;
 const other={x:scenario==='long'?124:109,z:scenario==='parallel'?7:3,heading:scenario==='rotated'?0:Math.PI/2,spec:{len:22,wid:2.5},model:{group:{visible:scenario!=='hidden'}}};
 Object.assign(g,{col:new Collision([]),L,px:0,pz:0,vehicles:[other],peds:{peds:[]},nearbyRemotePedestrians:()=>[],rng:{next:()=>0},suppressed:()=>false,pickTrafficType:()=> 'semi',addVehicle:(v:any)=>v});
 const car=g.spawnTraffic(true);
 if(scenario==='long'||scenario==='rotated') assert.equal(car,null,`машина создана поверх другой: ${scenario}`);
 else { assert(car,`свободное место ошибочно занято: ${scenario}`);car.dispose(); }
}
console.log('✓ появление трафика: размеры и повороты кузовов, свободная соседняя полоса');
for (const scenario of ['wall','front','low','overhead','side'] as const) {
 const g=Object.create(Game.prototype) as any;
 const box=scenario==='front'?{x0:114,x1:114.2,z0:2,z1:4,y0:0,y1:3}
  :scenario==='side'?{x0:108,x1:110,z0:7,z1:8,y0:0,y1:3}
  :{x0:108,x1:110,z0:2,z1:4,y0:scenario==='overhead'?5:0,y1:scenario==='low'?.3:scenario==='overhead'?6:3};
 Object.assign(g,{L,col:new Collision([box]),px:0,pz:0,vehicles:[],peds:{peds:[]},nearbyRemotePedestrians:()=>[],rng:{next:()=>0},suppressed:()=>false,pickTrafficType:()=> 'semi',addVehicle:(v:any)=>v});
 const car=g.spawnTraffic(true);
 if(scenario==='wall'||scenario==='front')assert.equal(car,null,`появление в препятствии ${scenario}`);
 else {assert(car,`препятствие ${scenario} не должно мешать`);car.dispose();}
}
console.log('✓ появление трафика: стены, низкие и удалённые объекты');
