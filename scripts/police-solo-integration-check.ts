import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {Collision} from '../src/game/collision';
import {newState,migrate} from '../src/game/state';
const station={id:0,kind:'police',enter:true,door:{x:20,z:0},x:20,z:0};
const vehicle={x:1,z:0,y:0,heading:0,speed:0,spec:{len:4.4,wid:1.9,hei:1.8},role:'police',sirens:true,ai:{mode:'chase'} as any,hasDriver:true,model:{group:{visible:true}},addDummyDriver(){}};
let time=100000;const oldNow=Date.now;Date.now=()=>time;
try {
 const g=Object.create(Game.prototype) as any;
 Object.assign(g,{col:new Collision([]),online:false,state:{wanted:3,location:null},L:{buildings:[station]},vehicles:[vehicle],px:0,pz:0,py:0,pa:0,bustT:4,inVeh:null,rideRemote:null,rideOn:false,interior:null,
  routeFor:()=>({onArrive:null,obeyLights:false}),closePanel:()=>{},save:()=>{},toast:()=>{},seat(v:any,passenger:boolean){this.inVeh=v;this.passenger=passenger;},
  exitVehicle(){this.inVeh=null;},enterBuilding(){this.interior={doorSpots:{custody:{x:6000,z:6001,y:0,a:0}}};this.state.location={b:0};},
  exitInterior(){assert(!this.soloDetained());this.interior=null;this.state.location=null;}});
 // Trigger through the actual police update; clearing stars must not reset the patrol route in that same frame.
 Object.assign(g,{L:{buildings:[station],nodes:[]},peds:{peds:[]},lastSeen:null,noPoliceT:0,policeSees:()=>true,sound:{sirenSound:()=>{}}});
 g.updatePolice(0.1);assert.equal(g.state.soloCustody.phase,'transport');assert.equal(g.state.wanted,0);assert.equal(g.inVeh,vehicle);assert.equal(g.passenger,true);assert(vehicle.sirens);assert.equal(typeof vehicle.ai.onArrive,'function');
 const transporting=JSON.parse(JSON.stringify(g.state.soloCustody));
 const restored=Object.create(Game.prototype) as any;
 Object.assign(restored,{online:false,state:{soloCustody:transporting},L:{buildings:[station]},px:4,pz:5,pa:0,interior:null,vehicles:[],routeFor:()=>({onArrive:null}),addVehicle(v:any){this.vehicles.push(v);},seat(v:any,passenger:boolean){this.inVeh=v;this.passenger=passenger;},toast:()=>{}});
 restored.restoreSoloCustody();assert.equal(restored.inVeh.role,'police');assert.equal(restored.passenger,true);assert.equal(typeof restored.inVeh.ai.onArrive,'function');assert.equal(restored.state.soloCustody.phase,'transport');
 restored.inVeh.dispose();
 time+=20000;vehicle.ai.onArrive();assert.equal(g.state.soloCustody.phase,'jailed');assert.equal(g.state.soloCustody.releaseAt,time+60000);assert.equal(g.state.location.b,0);assert.equal(g.pz,6001);
 const save=newState('m',{x:0,z:0,a:0});save.soloCustody=g.state.soloCustody;
 assert.deepEqual(migrate(JSON.parse(JSON.stringify(save)))?.soloCustody,g.state.soloCustody);
 // A reload retains the same timestamp and puts the player back into the cell.
 g.interior=null;g.state.location=null;g.restoreSoloCustody();assert.equal(g.pz,6001);assert.equal(g.state.soloCustody.releaseAt,time+60000);
 time+=59999;g.updateSoloCustody(0.1);assert.equal(g.state.soloCustody.phase,'jailed');
 time++;g.updateSoloCustody(0.1);assert.equal(g.state.soloCustody.phase,'free');assert.equal(g.state.location,null);
 const noRoute=Object.create(Game.prototype) as any;Object.assign(noRoute,{col:new Collision([]),py:0,online:false,state:{wanted:3},L:{buildings:[station]},vehicles:[{...vehicle,sirens:true}],px:0,pz:0,rideRemote:null,rideOn:false,bustT:4,routeFor:()=>null,toast:()=>{}});
 assert(noRoute.startSoloCustody());assert.equal(noRoute.state.wanted,3);assert.equal(noRoute.state.soloCustody,undefined);assert.equal(noRoute.bustT,0);
 const retryVehicle={...vehicle,sirens:true,ai:{mode:'chase'}};g.state.wanted=3;g.vehicles=[retryVehicle];g.inVeh=null;g.custodyReplan=0;g.px=0;g.pz=0;
 assert(g.startSoloCustody());time+=121000;g.updateSoloCustody(121);assert.equal(g.state.soloCustody.phase,'jailed','застрявшая доставка не должна удерживать навсегда');
 assert.equal(g.state.soloCustody.releaseAt,time+60000);
 const taxiGame=Object.create(Game.prototype) as any, taxiVehicle={ai:{mode:'route'},speed:0};
 const patrol={...vehicle,sirens:true,ai:{mode:'chase'}};
 Object.assign(taxiGame,{col:new Collision([]),py:0,online:false,state:{wanted:3,money:100},L:{buildings:[station]},vehicles:[patrol],px:0,pz:0,bustT:4,rideRemote:null,rideOn:false,inVeh:taxiVehicle,passenger:true,taxi:{v:taxiVehicle,stage:'riding',dist:1000,t:0},routeFor:()=>({onArrive:null}),closePanel:()=>{},save:()=>{},toast:()=>{},seat(v:any){this.inVeh=v;},exitVehicle(){assert.equal(this.taxi.stage,'arrived');this.taxi.stage='leaving';this.inVeh=null;}});
 taxiGame.startSoloCustody();assert.equal(taxiGame.state.money,87);assert.equal(taxiGame.taxi.stage,'leaving');assert.equal(taxiGame.inVeh,patrol);assert(patrol.hasDriver);
 // Бессознательный, исчезнувший или неактивный полицейский не должен
 // видеть игрока, атаковать его или запускать задержание в игровом цикле.
 for (const [state,active,canAct] of [['walk',true,true],['knocked',true,false],['down',true,false],['gone',true,false],['walk',false,false]] as const) {
  const cop={role:'police',state,active,x:1,z:0,y:0,a:0,timer:0,attackCd:0};
  const farPatrols=Array.from({length:3},()=>({role:'police',sirens:true,x:100,z:100,speed:0,hasDriver:false,ai:null,model:{group:{visible:false}}}));
  let busted=0;
  const test=Object.create(Game.prototype) as any;
  Object.assign(test,{col:new Collision([]),py:0,online:false,state:{wanted:3},L:{nodes:[]},peds:{peds:[cop]},vehicles:farPatrols,px:0,pz:0,py:0,interior:null,inVeh:null,lastSeen:null,noPoliceT:0,bustT:3,policeSees:()=>true,sound:{sirenSound:()=>{}},busted:()=>{busted++;}});
  assert.equal(test.policeEyes().length,canAct?1:0,`неверный обзор для ${state}/${active}`);
  test.updatePolice(.1);
  assert.equal(busted,canAct?1:0,`неверное задержание для ${state}/${active}`);
  if(!canAct)assert.equal(cop.state,state,`неактивный полицейский начал преследование`);
 }
 for(const kind of ['valid','empty','hidden','noAI'] as const) {
  const car={...vehicle,x:1,z:0,speed:0,sirens:true,model:{group:{visible:kind!=='hidden'}},hasDriver:kind!=='empty',ai:kind==='noAI'?null:{mode:'chase'}};
  const far=[{...car,x:100,z:100},{...car,x:100,z:100}];let busted=0;
  const test=Object.create(Game.prototype) as any;
  Object.assign(test,{col:new Collision([]),py:0,online:false,state:{wanted:3},L:{nodes:[],buildings:[station]},peds:{peds:[]},vehicles:[car,...far],px:0,pz:0,interior:null,inVeh:null,lastSeen:null,noPoliceT:0,bustT:3,policeSees:()=>false,sound:{sirenSound:()=>{}},busted:()=>{busted++;},routeFor:()=>({}),toast:()=>{}});
  assert.equal(test.policeEyes().length,kind==='valid'?3:0,`неверный обзор патруля ${kind}`);
  test.updatePolice(.1);
  assert.equal(busted,kind==='valid'?1:0,`неверное задержание патрулём ${kind}`);
  if(kind!=='valid') assert(test.startSoloCustody() && !test.state.soloCustody,`неподходящий патруль ${kind} выбран для доставки`);
 }
 {
  const empty={...vehicle,sirens:true,hasDriver:false,ai:null,x:50,z:0,model:{group:{visible:true}}};
  const test=Object.create(Game.prototype) as any; const added:any[]=[];
  Object.assign(test,{col:new Collision([]),py:0,online:false,state:{wanted:1},L:{nodes:[{id:0,x:120,z:0},{id:1,x:130,z:0}],adj:[[{n:1,e:0}],[{n:0,e:0}]],edges:[{a:0,b:1,w:8}]},peds:{peds:[]},vehicles:[empty],px:0,pz:0,interior:null,inVeh:null,lastSeen:null,noPoliceT:0,bustT:0,policeSees:()=>false,sound:{sirenSound:()=>{}},rng:{next:()=>0},isWater:()=>false,addVehicle:(v:any)=>added.push(v)});
  test.updatePolice(.1);
  assert.equal(added.length,1,'пустой патруль ошибочно занял место экипажа погони');
  added[0].dispose();
 }
 {
  const make=(nodes:any[],adj:any[],wanted:number,vehicles:any[])=>{
   const added:any[]=[];const test=Object.create(Game.prototype) as any;
   Object.assign(test,{col:new Collision([]),py:0,online:false,state:{wanted},L:{nodes,adj,edges:[{a:1,b:2,w:8}]},peds:{peds:[]},vehicles,px:0,pz:0,interior:null,inVeh:null,lastSeen:null,noPoliceT:0,bustT:0,policeSees:()=>false,sound:{sirenSound:()=>{}},rng:{next:()=>0},isWater:()=>false,addVehicle:(v:any)=>added.push(v)});
   return {test,added};
  };
  const nodes=[{id:0,x:120,z:0},{id:1,x:130,z:0},{id:2,x:140,z:0}];
  const spawn=make(nodes,[[],[{n:999,e:99},{n:2,e:0}],[{n:1,e:0}]],1,[]);spawn.test.updatePolice(.1);
  assert.equal(spawn.added.length,1);assert.equal(spawn.added[0].ai.route[0],1,'патруль выбрал узел без дороги');spawn.added[0].dispose();
  const none=make(nodes,[[],[{n:999,e:99}],[]],1,[]);none.test.updatePolice(.1);assert.equal(none.added.length,0,'патруль появился без доступной дороги');
  for(const connected of [true,false]) {
   const patrol={...vehicle,x:120,z:0,sirens:true,hasDriver:true,ai:{mode:'chase',route:[],k:0},model:{group:{visible:true},sirens:()=>{},rebuild:()=>{}}};
   const finish=make(nodes,[[],connected?[{n:999,e:99},{n:2,e:0}]:[{n:999,e:99}],connected?[{n:1,e:0}]:[]],0,[patrol]);finish.test.updatePolice(.1);
   assert.equal(patrol.ai.mode,connected?'wander':'idle');
   assert.deepEqual(patrol.ai.route,connected?[1,2]:[]);
  }
 }
 for(const kind of ['pedestrian','patrol'] as const) for(const blocked of [true,false]) {
  const cop={role:'police',state:'walk',active:true,x:2,z:0,y:0,a:0,timer:0,attackCd:0};
  const car={...vehicle,x:2,z:0,y:0,speed:0,sirens:true,hasDriver:true,ai:{mode:'chase'},model:{group:{visible:true}}};
  const far={...car,x:100,z:100};let busted=0;
  const test=Object.create(Game.prototype) as any;
  Object.assign(test,{col:new Collision(blocked?[{x0:.8,x1:1.2,z0:-2,z1:2,y0:0,y1:3}]:[]),online:false,state:{wanted:3},L:{nodes:[]},peds:{peds:kind==='pedestrian'?[cop]:[]},vehicles:kind==='patrol'?[car,far,far]:[far,far,far],px:0,pz:0,py:0,interior:null,inVeh:null,lastSeen:null,noPoliceT:0,bustT:3,policeSees:()=>true,sound:{sirenSound:()=>{}},busted:()=>{busted++;}});
  test.updatePolice(.1);
  assert.equal(busted,blocked?0:1,`${kind}: неправильное задержание ${blocked?'через стену':'на открытом месте'}`);
  if(kind==='patrol' && blocked) {
   test.L.buildings=[station];test.routeFor=()=>({});test.toast=()=>{};
   assert(test.startSoloCustody());assert.equal(test.state.soloCustody,undefined,'доставка выбрала патруль за стеной');
  }
 }
 console.log('✓ стена не позволяет задержать игрока через препятствие');
 console.log('✓ пустой, скрытый или без NPC-водителя патруль не наблюдает, не задерживает и не занимает место экипажа погони');
 console.log('✓ патрули не выбирают изолированные узлы и не падают при отсутствии дороги');
 console.log('✓ одиночный арест: игровой цикл, восстановление поездки и камеры, срок, отсутствие маршрута, застрявшая машина и такси');
 console.log('✓ только активные полицейские в сознании видят и задерживают');
} finally {Date.now=oldNow;}
