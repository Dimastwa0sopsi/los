import './domstub';
import {strict as assert} from 'node:assert';
import {PedSystem,pedestrianVehicleHit,type PedVehicle} from '../src/game/npc';
import {generateLayout} from '../src/game/worldgen';
import {Game} from '../src/game/game';
const person={x:0,y:0,z:0};
const car:PedVehicle={x:0,y:0,z:5,heading:0,speed:200,r:1,length:2,width:1,height:1.5,mine:true,previous:{x:0,y:0,z:-5,heading:0,speed:200}};
assert(pedestrianVehicleHit(person,car,.05),'машина перескочила через пешехода за кадр');
assert(!pedestrianVehicleHit({...person,x:3},car,.05),'промах сбоку');
assert(!pedestrianVehicleHit({...person,y:6},car,.05),'разные уровни');
assert(!pedestrianVehicleHit(person,{...car,previous:{...car.previous!,z:-100}},.05),'телепорт не становится наездом');
assert(!pedestrianVehicleHit(person,{...car,previous:undefined},.05),'без начальной позиции не придумываем путь');
assert(!pedestrianVehicleHit(person,{...car,speed:0},.05),'медленная машина не наносит наезд');
assert(pedestrianVehicleHit(person,{...car,previous:{...car.previous!,y:undefined}},.05),'неизвестная высота не отменяет проверку');
assert(pedestrianVehicleHit(person,{...car,previous:undefined,z:0},.05),'контакт в конечной позиции всегда проверяется');
assert(!pedestrianVehicleHit(person,{...car,z:0,canHit:false},.05),'сетевая копия не доказывает наезд даже в конечной точке');
assert(!pedestrianVehicleHit(person,car,1),'большой или некорректный кадр не создаёт неограниченную работу');
// The real pedestrian update calls the sweep once and reports the driver.
{
 const sys=new PedSystem(generateLayout()),p=(sys as any).make('village',undefined,42);Object.assign(p,{x:0,y:0,z:0,state:'stand',hp:100});let count=0;
 sys.onDeath=(_ped,mine)=>{assert.equal(mine,true);count++;};
 const ctx={px:20,pz:20,py:0,playerVisible:false,lightState:()=>'',hitPlayer:()=>false,inside:false,viewDist:100,obstacles:()=>false,vehicles:[car]};
 sys.update(.05,0,ctx);sys.update(.05,0,ctx);assert.equal(p.state,'down');assert.equal(count,1);sys.dispose();
}
// Game captures an immutable starting position for local vehicles, regardless
// of rendering; interpolated network copies still cannot establish a sweep.
{
 const g=Object.create(Game.prototype) as any;
 const make=(role:string,visible=true)=>({x:1,y:2,z:3,heading:.5,speed:9,role,model:{group:{visible}}});
 const owned=make('owned'),ai=make('traffic'),remote=make('remote'),puppet=make('npcpuppet'),hidden=make('traffic',false);
 g.vehicles=[owned,ai,remote,puppet,hidden];const starts=g.capturePedVehicleMotion();owned.x=50;
 assert.equal(starts.size,3);assert.equal(starts.get(owned).x,1);assert(starts.has(ai));
 assert(!starts.has(remote)&&!starts.has(puppet)&&starts.has(hidden));
}
// The game passes network copies as obstacles, not damage sources. Check the
// real context mapping and a pedestrian update, including online police.
for(const role of ['owned','traffic','remote','npcpuppet'] as const){
 const g=Object.create(Game.prototype) as any;
 const v={x:0,y:0,z:0,heading:0,speed:10,role,spec:{len:4,wid:2,hei:2},model:{group:{visible:true}}};
 Object.assign(g,{vehicles:[v],px:0,pz:0,interior:null,inVeh:role==='owned'?v:null,passenger:false});
 const starts=g.capturePedVehicleMotion(),vehicles=g.pedestrianVehicles(starts);
 assert.equal(vehicles.length,1);assert.equal(vehicles[0].canHit,role==='owned'||role==='traffic');
 assert.equal(vehicles[0].mine,role==='owned');
 const sys=new PedSystem(generateLayout()),p=(sys as any).make('village',undefined,42);Object.assign(p,{x:0,y:0,z:0,state:'stand',hp:100,role:'police'});sys.onlineMode=true;
 let deaths=0;sys.onDeath=()=>deaths++;
 sys.update(.05,0,{px:20,pz:20,py:0,playerVisible:false,lightState:()=>'',hitPlayer:()=>false,inside:false,viewDist:100,obstacles:()=>false,vehicles});
 assert.equal(deaths,role==='owned'||role==='traffic'?1:0,role);
 assert.equal(p.state,role==='owned'||role==='traffic'?'down':'stand',role);sys.dispose();
}
// Verify actual frame ordering passes the pre-driving snapshot into world update.
{
 const g=Object.create(Game.prototype) as any;
 const v={x:0,y:0,z:-5,heading:0,speed:200,role:'owned',model:{group:{visible:true}}};let worldCalled=false;
 Object.assign(g,{vehicles:[v],economyLabPaused:false,onlineExitPending:false,onlineRequired:false,online:false,
 state:{playTime:0,gameTime:0,look:{top:'tshirt',bottom:'jeans'}},player:{setWet:()=>{}},panel:null,intro:false,lying:false,interior:null,saveT:0,
 ensureOwnedMask:()=>{},soloDetained:()=>false,survival:()=>{},handleInput:()=>{},
 updatePlayer:()=>{v.z=5;},updateSoloCustody:()=>{},enforceWorldBounds:()=>{},updateGates:()=>{},updateCamera:()=>{},updateUnderwater:()=>{},emitHud:()=>{},save:()=>{},
 updateWorldSystems:(_dt:number,starts:Map<any,any>)=>{worldCalled=true;assert.equal(starts.get(v).z,-5);assert.equal(v.z,5);}});
 g.update(.05);assert(worldCalled);
}
console.log('✓ локальный путь машины между кадрами, высота, телепорты и защита от сетевых копий');
