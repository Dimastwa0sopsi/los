import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';

function setup(){
 const g=Object.create(Game.prototype) as any, notices:string[]=[],removed:any[]=[];
 let saves=0,rebuilds=0;
 const v={x:0,y:0,z:0,speed:0,role:'service',sirens:false,ai:null as any,spec:{len:5,wid:2,body:'sedan'},model:{group:{visible:true},rebuild:()=>rebuilds++}};
 const ai={arrived:false,mode:'route',onArrive:null as null|(()=>void)};
 Object.assign(g,{L:{nodes:[],adj:[],edges:[]},px:0,py:0,pz:0,interior:null,inVeh:null,passenger:false,service:null,taxi:null,vehicles:[],state:{money:500,health:40,documents:{}},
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
