import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {nearestRoadPoint,generateLayout,type WorldLayout} from '../src/game/worldgen';

const nodes=[{id:0,x:0,z:0},{id:1,x:10,z:0},{id:2,x:0,z:10},{id:3,x:10,z:10}];
const edges=[{id:0,a:0,b:1,w:8,kind:'city'},{id:1,a:2,b:3,w:8,kind:'city'}];
const adj=[[{n:1,e:0}],[{n:0,e:0}],[{n:3,e:1}],[{n:2,e:1}]];
const make=(changes:any={})=>({nodes,edges,adj,...changes}) as WorldLayout;
assert.equal(nearestRoadPoint(make(),5,1).e,0);
const variants=[
 make({edges:[undefined,edges[1]]}),
 make({edges:[{...edges[0],a:99},edges[1]]}),
 make({edges:[{...edges[0],w:0},edges[1]]}),
 make({edges:[{...edges[0],id:1},edges[1]]}),
 make({nodes:[{...nodes[0],x:NaN},...nodes.slice(1)]}),
 make({adj:[[],...adj.slice(1)]}),
 make({adj:[adj[0],[],...adj.slice(2)]}),
 make({nodes:[nodes[0],{...nodes[1],x:0},...nodes.slice(2)]}),
];
for(const w of variants)assert.equal(nearestRoadPoint(w,5,1).e,1,'ближайшая неисправная дорога должна пропускаться');
const duplicates=make({adj:[[{n:1,e:99},null,...adj[0]],adj[1],adj[2],adj[3]]});
assert.equal(nearestRoadPoint(duplicates,5,1).e,0);
const empty=make({nodes:[],edges:[],adj:[],bounds:{x0:-100,x1:100,z0:-100,z1:100}});
assert.equal(nearestRoadPoint(empty,0,0).e,-1);assert.equal(nearestRoadPoint(make(),Infinity,0).e,-1);
assert(Number.isFinite(nearestRoadPoint(make(),Number.MAX_VALUE,0).d));
const game=Object.create(Game.prototype) as any;game.L=empty;
const car={x:0,z:0,forward:()=>({x:1,z:0})};
assert.equal(game.roadSpotNear(0,0),null);assert.equal(game.routeFor(car,{x:5,z:0}),null);
let notices:string[]=[],closed=0;Object.assign(game,{toast:(s:string)=>notices.push(s),closePanel:()=>closed++,destination:null});
game.mapClick(1,1,'waypoint');assert.equal(game.destination,null);assert.equal(closed,0);assert.match(notices.at(-1)!,/нет дорог/);
game.mapClick(NaN,1,'waypoint');assert.match(notices.at(-1)!,/вне карты/);
Object.assign(game,{gpsTarget:()=>({x:1,z:1}),playerWorldPos:()=>({x:0,z:0}),inVeh:null,gpsRoute:[{x:1,z:1}],gpsKey:'old'});
game.updateGps();assert.equal(game.gpsRoute,null);assert.equal(game.gpsKey,'');
// A damaged live AI route must not break the HUD or draw a fake route.
game.L=make();game.inVeh={ai:{mode:'route',route:[0,999],k:0,final:null}};game.autopilot=true;game.gpsRoute=[{x:1,z:1}];
game.updateGps();assert.equal(game.gpsRoute,null);
// A truck contract must not spawn a truck or change the job when no road exists.
game.L=empty;game.state={trucker:true};game.job=null;game.vehicles=[];let add=0;game.addVehicle=()=>{add++;};
game.takeTruckOrder({x:0,z:0,cargo:'x',name:'x'});assert.equal(add,0);assert.equal(game.job,null);assert.match(notices.at(-1)!,/недоступен/);
const real=generateLayout();for(const [x,z] of [[0,0],[300,300],[1400,600],[-200,800]]){
 const r=nearestRoadPoint(real,x,z);assert(r.e>=0 && Number.isFinite(r.d));const e=real.edges[r.e];assert(real.adj[e.a].some(a=>a.n===e.b&&a.e===r.e));assert(real.adj[e.b].some(a=>a.n===e.a&&a.e===r.e));
}
console.log('✓ привязка к дороге: повреждённые участки, пустая карта, GPS, автопилот и заказ фуры');
