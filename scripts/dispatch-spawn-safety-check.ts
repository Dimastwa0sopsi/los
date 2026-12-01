import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {Collision} from '../src/game/collision';
import {VEHICLES} from '../src/game/data';
import {trafficSpawnOverlap} from '../src/game/vehicles';
import {generateLayout,validRoadLink} from '../src/game/worldgen';
const nodes=[{id:0,x:120,z:0},{id:1,x:150,z:0},{id:2,x:120,z:20},{id:3,x:150,z:20}];
const edges=[{id:0,a:0,b:1,w:12,kind:'city'},{id:1,a:2,b:3,w:12,kind:'city'}];
const adj=[[{n:1,e:0}],[{n:0,e:0}],[{n:3,e:1}],[{n:2,e:1}]];
function setup(){
 const g=Object.create(Game.prototype) as any;const notices:string[]=[],added:any[]=[];
 Object.assign(g,{L:{nodes,edges,adj},px:0,pz:0,py:0,online:false,interior:null,inVeh:null,passenger:false,taxi:null,service:null,
 vehicles:added,peds:{peds:[]},col:new Collision([]),rng:{next:()=>0},isWater:()=>false,toast:(s:string)=>notices.push(s),
 addVehicle:(v:any)=>{added.push(v);return v;},roadSpotNear:()=>({x:0,z:0,a:0}),routeFor:()=>({mode:'route',onArrive:null})});
 return {g,added,notices};
}
const normal=setup();const initial=normal.g.findDispatchSpawn(0,0,90,200,VEHICLES.taxi);assert(initial);assert.equal(initial.from,0);assert.equal(initial.to,1);assert.equal(initial.x,129);assert.equal(initial.z,3);
// Block the first lane with several kinds of obstacle; another road is used.
for(const kind of ['vehicle','wall','ped','remote','water'] as const){
 const {g}=setup();
 const car={x:129,z:3,heading:Math.PI/2,spec:{len:5,wid:2},model:{group:{visible:true}}};
 if(kind==='vehicle')g.vehicles=[car];
 if(kind==='wall')g.col=new Collision([{x0:125,x1:133,z0:1,z1:5,y0:0,y1:4}]);
 if(kind==='ped')g.peds.peds=[{x:129,z:3,active:true,kind:'city',state:'walk'}];
 if(kind==='remote')g.nearbyRemotePedestrians=()=>[{x:129,z:3}];
 if(kind==='water')g.isWater=(x:number,z:number)=>x>125 && x<133 && z>1 && z<5;
 const alt=g.findDispatchSpawn(0,0,90,200,VEHICLES.taxi);assert(alt,`нет альтернативы ${kind}`);
 assert(!(alt.from===0 && alt.to===1),`не пропущено препятствие ${kind}`);
 assert(!trafficSpawnOverlap({x:alt.x,z:alt.z,heading:alt.a,len:VEHICLES.taxi.len,wid:VEHICLES.taxi.wid}, {x:129,z:3,heading:Math.PI/2,len:5,wid:2}),`выбрано место на препятствии ${kind}`);
}
// A narrow hazard inside the footprint was missed by the old center/corners check.
for(const kind of ['water-strip','uneven-support'] as const){
 const {g}=setup();const hazard=(x:number,z:number)=>x>129.4 && x<130.4 && z>2 && z<4;
 if(kind==='water-strip')g.isWater=hazard;
 else g.col.groundAt=(x:number,z:number)=>hazard(x,z)?.6:0;
 const alt=g.findDispatchSpawn(0,0,90,200,VEHICLES.taxi);
 assert(alt && !(alt.from===0 && alt.to===1),`не обнаружено ${kind} внутри кузова`);
}
{
 const {g}=setup();g.px=2820;g.pz=540;
 g.L={nodes:[{id:0,x:2835,z:540},{id:1,x:2865,z:540}],edges:[{id:0,a:0,b:1,w:12,kind:'city'}],adj:[[{n:1,e:0}],[{n:0,e:0}]]};
 assert.equal(g.findDispatchSpawn(2820,540,0,100,VEHICLES.taxi),null,'кузов не должен выходить за границу мира');
}
for(const type of ['taxi','police','ambulance'] as const) {
 const {g,added}=setup();if(type==='taxi')g.callTaxi();else g.callService(type);
 assert.equal(added.length,1,`${type} не создан на свободной дороге`);
 const v=added[0];assert.equal(v.x,129);assert.equal(v.z,3);assert.equal(v.heading,Math.PI/2);assert(v.ai);v.dispose();
}
// First free street belongs to a disconnected island; use a reachable one instead.
for(const type of ['taxi','police','ambulance'] as const){
 const {g,added}=setup();
 g.L={nodes:[{id:0,x:120,z:40},{id:1,x:150,z:40},{id:2,x:120,z:0},{id:3,x:150,z:0},{id:4,x:0,z:0}],
  edges:[{id:0,a:0,b:1,w:12,kind:'city'},{id:1,a:2,b:3,w:12,kind:'city'},{id:2,a:2,b:4,w:12,kind:'city'}],
  adj:[[{n:1,e:0}],[{n:0,e:0}],[{n:3,e:1},{n:4,e:2}],[{n:2,e:1}],[{n:2,e:2}]]};
 g.routeFor=(Game.prototype as any).routeFor;
 if(type==='taxi')g.callTaxi();else g.callService(type);
 assert.equal(added.length,1,`${type} не нашёл доступную альтернативу`);
 assert.equal(added[0].z,3);assert(added[0].ai.route.includes(4) || added[0].ai.route.includes(2));added[0].dispose();
}
for(const type of ['taxi','police','ambulance'] as const){
 const {g,added,notices}=setup();g.routeFor=()=>null;
 if(type==='taxi')g.callTaxi();else g.callService(type);
 assert.equal(added.length,0);assert.equal(g.taxi,null);assert.equal(g.service,null);assert(notices.length,'нет маршрута — нужен видимый отказ');
}
for(const type of ['taxi','police','ambulance'] as const){
 const {g,added,notices}=setup();g.isWater=()=>true;
 if(type==='taxi')g.callTaxi();else g.callService(type);
 assert.equal(added.length,0);assert.equal(g.taxi,null);assert.equal(g.service,null);assert(notices.length,'отказ должен быть виден игроку');
}
{
 const {g,added}=setup();g.state={wanted:1};g.lastSeen=null;g.noPoliceT=0;g.bustT=0;g.policeSees=()=>false;g.sound={sirenSound:()=>{}};
 g.updatePolice(.1);assert.equal(added.length,1);assert.equal(added[0].role,'police');assert.deepEqual(added[0].ai.route,[0,1]);added[0].dispose();
}
{
 const {g,added}=setup();let checks=0;g.state={wanted:1};g.lastSeen=null;g.noPoliceT=0;g.bustT=0;g.policeSees=()=>false;g.sound={sirenSound:()=>{}};g.isWater=()=>{checks++;return true;};
 g.updatePolice(.1);const first=checks;assert(first>0);for(let i=0;i<5;i++)g.updatePolice(.1);assert.equal(checks,first,'неудачный поиск нельзя повторять каждый кадр');
 g.updatePolice(.3);assert(checks>first,'повторная попытка должна произойти после паузы');assert.equal(added.length,0);
}
{
 const L=generateLayout();const g=Object.create(Game.prototype) as any;
 Object.assign(g,{L,px:0,pz:0,interior:null,online:false,vehicles:[],peds:{peds:[]},col:new Collision(L.colliders),rng:{next:()=>.25}});
 for(const [x,z] of [[540,540],[200,300],[1200,480]])for(const type of ['taxi','police','ambulance'] as const){
  g.px=x;g.pz=z;const spot=g.findDispatchSpawn(x,z,90,220,VEHICLES[type]);assert(spot,`нет места для ${type} на настоящей карте у ${x},${z}`);
  assert(L.adj[spot.from].some(link=>link.n===spot.to && validRoadLink(L,spot.from,link)));
 }
}
console.log('✓ такси, скорая и патруль: безопасный выбор дороги, отказ и ограничение повторов');
