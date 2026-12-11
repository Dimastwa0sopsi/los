import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {Collision} from '../src/game/collision';
import {generateLayout} from '../src/game/worldgen';
import {VEHICLES} from '../src/game/data';
import {AIDriver,type AICtx} from '../src/game/vehicles';

function setup(){
 const g=Object.create(Game.prototype) as any, notices:string[]=[],removed:any[]=[];
 let saves=0,rebuilds=0;
 const v={x:0,y:0,z:0,speed:0,role:'service',sirens:false,ai:null as any,spec:{len:5,wid:2,body:'sedan'},model:{group:{visible:true},rebuild:()=>rebuilds++}};
 const ai={arrived:false,mode:'route',onArrive:null as null|(()=>void)};
 Object.assign(g,{L:{nodes:[],adj:[],edges:[]},col:new Collision([]),px:0,py:0,pz:0,interior:null,inVeh:null,passenger:false,service:null,taxi:null,vehicles:[],state:{money:500,health:40,documents:{}},
  prepareDispatch:()=>({v,ai}),addVehicle:(car:any)=>g.vehicles.push(car),removeVehicle:(car:any)=>{removed.push(car);g.vehicles=g.vehicles.filter((x:any)=>x!==car);},
  toast:(s:string)=>notices.push(s),save:()=>saves++,sound:{coin:()=>{}},routeFor:()=>({mode:'route',onArrive:null})});
 return {g,v,ai,notices,removed,get saves(){return saves;},get rebuilds(){return rebuilds;}};
}
{
 const s=setup();s.g.callService('ambulance');assert(s.ai.onArrive);s.ai.onArrive();
 assert.equal(s.g.state.health,100);assert.equal(s.g.state.money,250);assert.equal(s.saves,1);assert.equal(s.rebuilds,1);assert.equal(s.v.sirens,false);
 s.ai.onArrive();assert.equal(s.g.state.money,250);assert.equal(s.saves,1);assert.equal(s.rebuilds,1);
 s.ai.arrived=true;s.g.updateService(8.1);assert(s.g.service.done);s.g.updateService(20.1);assert.equal(s.g.service,null);assert.equal(s.removed.length,1);
 s.ai.onArrive();assert.equal(s.g.state.money,250,'завершённый вызов не должен повторно списывать деньги');
}
for(const mode of ['distance','floor','interior','stale','replaced-ai'] as const){
 const s=setup();s.g.callService('ambulance');
 if(mode==='distance')s.g.px=50;if(mode==='floor')s.g.py=6;if(mode==='interior')s.g.interior={};
 if(mode==='stale')s.g.service={v:{},t:0};if(mode==='replaced-ai')s.v.ai={};
 s.ai.onArrive!();assert.equal(s.g.state.health,40,mode);assert.equal(s.g.state.money,500,mode);assert.equal(s.saves,0,mode);
 if(mode==='distance'||mode==='floor'||mode==='interior')assert(s.notices.some(x=>x.includes('не нашла')));
}
{
 const s=setup();s.g.callService('police');s.g.updateService(120.1);assert.equal(s.g.service,null);assert.equal(s.removed.length,1);assert(s.notices.some(x=>x.includes('не смогла')));s.ai.onArrive!();assert.equal(s.g.state.money,500);
}
{
 const s=setup();s.g.callService('police');s.g.inVeh=s.v;s.g.updateService(121);assert.equal(s.g.service,null);assert.equal(s.removed.length,0);assert.equal(s.v.ai,null);assert.equal(s.v.sirens,false);
}
{
 const s=setup();s.g.callService('police');s.g.carrying=null;s.g.tryEnterVehicle();assert.equal(s.g.inVeh,null);assert(s.notices.some(x=>x.includes('занята')));
}
{
 const s=setup();const v=s.v;v.role='taxi';s.g.vehicles.push(v);s.g.taxi={v,stage:'coming',dist:0,t:0};
 s.g.updateTaxi(120.1);assert.equal(s.g.taxi,null);assert.equal(s.removed.length,1);assert(s.notices.some(x=>x.includes('не смогло')));
}
{
 const s=setup();const v=s.v;v.role='taxi';s.g.vehicles.push(v);s.g.taxi={v,stage:'waiting',dist:0,t:0};s.g.updateTaxi(180);assert(s.g.taxi,'такси ждёт пассажира без тайм-аута');assert.equal(s.removed.length,0);
}
{
 const s=setup();const v=s.v;v.role='taxi';s.g.vehicles.push(v);s.g.taxi={v,stage:'waiting',dist:1000,t:0};s.g.inVeh=v;s.g.passenger=true;
 s.g.taxiGo({x:0,z:0});s.g.taxi.dist=1000;const old=v.ai,callback=old.onArrive;assert.equal(s.g.taxi.stage,'riding');callback();assert.equal(s.g.state.money,483);assert.equal(s.saves,1);callback();assert.equal(s.g.state.money,483);
 s.g.taxi.stage='riding';v.ai={};callback();assert.equal(s.g.state.money,483,'старый маршрут не должен списывать оплату');
}
{
 const s=setup();const v=s.v;v.role='taxi';s.g.vehicles.push(v);s.g.taxi={v,stage:'waiting',dist:0,t:0};s.g.inVeh=v;s.g.passenger=true;s.g.state.money=2;
 s.g.taxiGo({x:0,z:0});s.g.taxi.dist=1000;const callback=v.ai.onArrive;
 s.g.destination={x:12,z:8};s.g.gpsRoute={};s.g.cancelTaxi();assert.equal(s.g.state.money,0);assert.equal(s.saves,1);assert.equal(s.g.destination,null);assert.equal(s.g.gpsRoute,null);assert(s.notices.some(x=>x.includes('Оплата $2')));
 callback();assert.equal(s.g.state.money,0);assert.equal(s.saves,1);
}
// Replacing a departing taxi disposes its old vehicle only after success.
{
 const s=setup();const old={x:0,z:0,ai:{},role:'taxi'};s.g.vehicles.push(old);s.g.taxi={v:old,stage:'leaving',dist:0,t:0};
 s.g.prepareDispatch=()=>null;s.g.callTaxi();assert.equal(s.g.taxi.v,old);assert.equal(s.removed.length,0);
 s.g.prepareDispatch=()=>({v:s.v,ai:s.ai});s.g.callTaxi();assert.equal(s.removed.length,1);assert.equal(s.removed[0],old);assert.equal(s.g.taxi.v,s.v);assert.equal(s.g.vehicles.length,1);
 s.v.ai={};s.ai.onArrive!();assert.equal(s.g.taxi.stage,'coming','устаревший маршрут подачи не может завершить новый');
}
{
 const s=setup();const old=s.v;old.role='taxi';s.g.vehicles.push(old);s.g.taxi={v:old,stage:'leaving',dist:0,t:24};s.g.inVeh=old;
 s.g.callTaxi();assert.equal(s.g.taxi.v,old);assert.equal(s.removed.length,0);
 s.g.updateTaxi(2);assert.equal(s.g.taxi.v,old);s.g.cancelTaxi();assert.equal(s.g.taxi.t,26,'повторная отмена не сбрасывает таймер');
 s.g.inVeh=null;s.g.updateTaxi(.1);assert.equal(s.g.taxi,null);assert.equal(s.removed.length,1);
}
{
 const s=setup();const v=s.v;v.role='taxi';s.g.vehicles.push(v);s.g.taxi={v,stage:'waiting',dist:0,t:0};s.g.inVeh=v;s.g.passenger=true;
 s.g.taxiGo({x:0,z:0});s.g.taxi.dist=700;const old=v.ai;
 s.g.taxiGo({x:20,z:0});assert.equal(v.ai,old);assert.equal(s.g.taxi.dist,700,'повторный выбор во время поездки не сбрасывает пробег');
 s.g.destination={x:1,z:1};s.g.mapClick(0,0,'taxi');assert.deepEqual(s.g.destination,{x:1,z:1},'устаревшая карта не меняет метку');
 s.g.state.money=2;old.onArrive();assert.equal(s.g.state.money,0);assert(s.notices.some(x=>x.includes('Оплата $2')));
}
console.log('✓ вызовы: однократное прибытие, тайм-аут, занятая машина и устаревшие маршруты');
// Distance alone is insufficient when a wall separates the player and service.
for(const kind of ['wall','upper','low','behind','no-collision'] as const){
 const s=setup();s.g.px=10;s.g.py=0;s.g.pz=0;
 const wall=kind==='behind'?{x0:-6,x1:-5,z0:-2,z1:2,y0:0,y1:3}:{x0:4.9,x1:5.1,z0:-2,z1:2,y0:kind==='upper'?5:0,y1:kind==='upper'?7:kind==='low'?.3:3};
 s.g.col=kind==='no-collision'?null:new Collision([wall]);s.g.callService('ambulance');s.ai.onArrive!();
 const blocked=kind==='wall'||kind==='no-collision';
 assert.equal(s.g.state.health,blocked?40:100,`лечение через ${kind}`);
 assert.equal(s.g.state.money,blocked?500:250,`плата при ${kind}`);
 assert.equal(s.saves,blocked?0:1);
 s.ai.onArrive!();assert.equal(s.saves,blocked?0:1,'повторное завершение не взимает плату');
}
// A closed gate blocks treatment; once it opens, a new service can help normally.
{
 const s=setup();s.g.px=10;const col=new Collision([]);col.dynamic=[{x0:5,x1:5.2,z0:-2,z1:2,y0:0,y1:3}];s.g.col=col;
 s.g.callService('ambulance');s.ai.onArrive!();assert.equal(s.g.state.health,40);assert.equal(s.g.state.money,500);
 s.g.service=null;col.dynamic=[];s.g.callService('ambulance');s.ai.onArrive!();assert.equal(s.g.state.health,100);assert.equal(s.g.state.money,250);
}
console.log('✓ служба: стена, динамические ворота и недоступная геометрия не дают лечить или списывать деньги');
// Real driver, actual service callback and barrier in the same simulation.
{
 const s=setup(),L=generateLayout(),a=L.nodes.find(n=>n.gi===2&&n.gj===2)!,b=L.nodes.find(n=>n.gi===3&&n.gj===2)!;
 const v:any={x:a.x+8,y:0,z:a.z+3,heading:Math.PI/2,speed:0,steer:0,rpm:0,shock:0,role:'service',sirens:false,spec:VEHICLES.ambulance,model:{group:{visible:true},rebuild:()=>{}}};
 const ai=new AIDriver();ai.mode='route';ai.route=[a.id,b.id];ai.final={x:a.x+45,z:a.z+3};
 const col=new Collision([]);col.dynamic=[{x0:a.x+28,x1:a.x+28.1,z0:a.z+1,z1:a.z+5,y0:0,y1:4}];
 Object.assign(s.g,{L,col,px:a.x+45,py:0,pz:a.z+3,prepareDispatch:()=>({v,ai})});
 s.g.callService('ambulance');
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};
 let stopped=false;
 for(let frame=0;frame<1800;frame++){
  if(frame===350)col.dynamic=[];
  ai.step(v,.05,ctx);
  if(frame<350){assert(!ai.arrived&&s.g.state.health===40&&s.g.state.money===500,'ложное лечение до открытия');if(v.speed<.1&&v.x>a.x+10)stopped=true;}
  else if(ai.arrived)break;
 }
 assert(stopped&&ai.arrived,'служба не дождалась открытия или не прибыла');
 assert.equal(s.g.state.health,100);assert.equal(s.g.state.money,250);assert.equal(s.saves,1);
 ai.step(v,.05,ctx);assert.equal(s.saves,1);
}
console.log('✓ служба: настоящий водитель ожидает ворота и лечит только после прибытия');
