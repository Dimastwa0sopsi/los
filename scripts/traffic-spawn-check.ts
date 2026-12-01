import './domstub';
import { strict as assert } from 'node:assert';
import { Game } from '../src/game/game';
import { Collision } from '../src/game/collision';

const node={id:0,x:100,z:0};
const edge={id:0,a:0,b:1,kind:'city',w:12};
const cases=[
 {name:'empty',nodes:[],adj:[],edges:[]},
 {name:'isolated',nodes:[node],adj:[[]],edges:[]},
 {name:'missing destination',nodes:[node],adj:[[{n:5,e:0}]],edges:[edge]},
 {name:'missing road',nodes:[node,{id:1,x:130,z:0}],adj:[[{n:1,e:3}]],edges:[]},
 {name:'zero length',nodes:[node,{id:1,x:100,z:0}],adj:[[{n:1,e:0}]],edges:[edge]},
 {name:'invalid coordinates',nodes:[node,{id:1,x:NaN,z:0}],adj:[[{n:1,e:0}]],edges:[edge]},
 {name:'wrong endpoints',nodes:[node,{id:1,x:130,z:0}],adj:[[{n:1,e:0}]],edges:[{...edge,a:3}]},
 {name:'zero width',nodes:[node,{id:1,x:130,z:0}],adj:[[{n:1,e:0}]],edges:[{...edge,w:0}]},
 {name:'invalid width',nodes:[node,{id:1,x:130,z:0}],adj:[[{n:1,e:0}]],edges:[{...edge,w:NaN}]},
 {name:'null link',nodes:[node,{id:1,x:130,z:0}],adj:[[null]],edges:[edge]},
];
for(const L of cases){
 const g=Object.create(Game.prototype) as any;
 Object.assign(g,{col:new Collision([]),L,px:0,pz:0,vehicles:[],rng:{next:()=>0},suppressed:()=>false});
 assert.equal(g.spawnTraffic(true),null,`ошибка в сценарии ${L.name}`);
}
{
 const L={nodes:[node,{id:1,x:130,z:0}],adj:[[{n:1,e:99},{n:1,e:0}]],edges:[edge]};
 const g=Object.create(Game.prototype) as any;
 Object.assign(g,{col:new Collision([]),L,px:0,pz:0,vehicles:[],peds:{peds:[]},nearbyRemotePedestrians:()=>[],rng:{next:()=>0},suppressed:()=>false,pickTrafficType:()=> 'lada',addVehicle:(v:any)=>v});
 const car=g.spawnTraffic(true);
 assert(car);assert(Number.isFinite(car.x)&&Number.isFinite(car.z));assert.deepEqual(car.ai.route,[0,1]);car.dispose();
}
console.log('✓ появление NPC-транспорта: пустые, повреждённые и нулевые дороги; нормальный маршрут');

for(const kind of ['pedestrian','down','remote','player','clear'] as const) {
 const L={nodes:[node,{id:1,x:130,z:0}],adj:[[{n:1,e:0}]],edges:[edge]};
 const g=Object.create(Game.prototype) as any;
 // Машина создаётся в x=109, z=3; для грузовика проверяем и край кузова.
 const p={x:112,z:3,active:true,kind:'city',state:kind==='down'?'down':'walk'};
 Object.assign(g,{col:new Collision([]),L,px:kind==='player'?p.x:0,pz:kind==='player'?p.z:0,vehicles:[],peds:{peds:kind==='pedestrian'||kind==='down'?[p]:[]},nearbyRemotePedestrians:()=>kind==='remote'?[p]:[],rng:{next:()=>0},suppressed:()=>false,pickTrafficType:()=> 'semi',addVehicle:(v:any)=>v});
 const car=g.spawnTraffic(true);
 if(kind==='clear'){assert(car,'не появилась машина на свободном участке');car.dispose();}
 else assert.equal(car,null,`машина появилась поверх ${kind}`);
}
console.log('✓ NPC-транспорт не появляется поверх игрока или пешехода, включая длинный грузовик');
