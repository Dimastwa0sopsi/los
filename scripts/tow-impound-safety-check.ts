import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {Collision} from '../src/game/collision';
import {defaultTuning,VEHICLES} from '../src/game/data';
function setup() {
 const own:any={uid:'v1',type:'lada',color:'#123456',tuning:defaultTuning(),condition:1,fuel:80,mileage:0,missing:[],pos:{x:90,z:90,a:0}};
 const car:any={owned:own,spec:VEHICLES.lada,isHeli:false,x:90,z:90,heading:0,speed:8,model:{group:{visible:true}},place(x:number,z:number,a:number,y:number){Object.assign(this,{x,z,heading:a,y});}};
 const g=Object.create(Game.prototype) as any;const messages:string[]=[];let saves=0;
 Object.assign(g,{state:{money:2000,vehicles:[own],svc:{impound:{uid:'v1'}}},vehicles:[car],px:0,pz:0,pa:0,py:0,interior:null,inVeh:null,
  col:new Collision([]),peds:{peds:[]},nearbyRemotePedestrians:()=>[],roadSpotNear:()=>({x:0,z:10,a:0}),isWater:()=>false,
  sound:{coin:()=>{},error:()=>{}},toast:(s:string)=>messages.push(s),save:()=>{saves++;},addVehicle:(v:any)=>{g.vehicles.push(v);return v;}});
 return {g,car,own,messages,saves:()=>saves};
}
for(const method of ['retrieveImpound','callTow'] as const){
 const {g,car,own,messages,saves}=setup();g.isWater=()=>true;
 g[method]();assert.equal(g.state.money,2000);assert.deepEqual(g.state.svc.impound,{uid:'v1'});assert.equal(car.x,90);assert.equal(own.pos.x,90);assert.equal(saves(),0);assert(messages.some(s=>s.includes('нет свободного')));
}
{
 const {g,car,own,saves}=setup();car.immersion=3;g.retrieveImpound();
 assert.equal(g.state.money,500);assert.equal(g.state.svc.impound,null);assert.equal(car.speed,0);assert.equal(car.immersion,0);assert.equal(car.x,own.pos.x);assert.equal(car.y,own.pos.y);assert.equal(saves(),1);
}
{
 const {g,car,saves}=setup();g.callTow();assert.equal(g.state.money,900);assert.equal(g.state.svc.impound,null);assert.equal(car.speed,0);assert.equal(saves(),1);
}
{
 const {g,messages}=setup();g.state.svc.impound={uid:'missing'};g.retrieveImpound();
 assert.equal(g.state.money,2000);assert.equal(g.state.svc.impound.uid,'missing');assert(messages.some(s=>s.includes('не найдена')));
}
{
 const {g,own}=setup();g.vehicles=[];g.callTow();
 assert.equal(g.state.money,900);assert.equal(g.state.vehicles.length,1);assert.equal(g.vehicles.length,1);assert.equal(g.vehicles[0].owned,own);assert.equal(g.vehicles[0].x,own.pos.x);g.vehicles[0].dispose();
}
{
 const {g,car}=setup();g.state.money=20;g.retrieveImpound();assert.equal(g.state.money,20);assert.equal(car.x,90);assert.equal(g.state.svc.impound.uid,'v1');
}
{
 const {g,messages}=setup();g.isWater=()=>true;
 assert.equal(g.grantVehicle('lada'),false);assert.equal(g.vehicles.length,1);assert(messages.some(s=>s.includes('нет свободного')));
}
{
 const {g}=setup();assert.equal(g.grantVehicle('lada'),true);assert.equal(g.vehicles.length,2);
 assert.equal(g.vehicles[1].owned,null);assert.equal(g.state.vehicles.length,1);g.vehicles[1].dispose();
}
console.log('✓ штрафстоянка, эвакуатор и выдача администратором: безопасное место и отказ без списания');
