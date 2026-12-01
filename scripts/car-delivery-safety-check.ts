import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {Collision} from '../src/game/collision';
import {trafficSpawnOverlap} from '../src/game/vehicles';

function fixture() {
 const car:any={owned:{uid:'mine'},spec:{name:'Машина',len:5,wid:2,hei:2},x:200,z:200,heading:0,speed:4,isHeli:false,model:{group:{visible:true}},place(x:number,z:number,a:number,y:number){Object.assign(this,{x,z,heading:a,y});}};
 const other:any={x:0,z:10,heading:Math.PI/2,spec:{len:5,wid:2,hei:2},model:{group:{visible:true}}};
 const g=Object.create(Game.prototype) as any;const messages:string[]=[];let coins=0,saves=0;
 Object.assign(g,{interior:null,inVeh:null,vehicles:[car,other],px:0,pz:0,pa:0,py:0,state:{money:300},
  col:new Collision([{x0:-2,x1:2,z0:21,z1:23,y0:0,y1:4}]),peds:{peds:[{x:0,z:14,active:true,kind:'normal',state:'walk'}]},
  nearbyRemotePedestrians:()=>[{x:8,z:0}],roadSpotNear:()=>({x:0,z:10,a:0}),isWater:()=>false,
  toast:(s:string)=>messages.push(s),sound:{coin:()=>coins++},save:()=>saves++});
 return {g,car,other,messages,coins:()=>coins,saves:()=>saves};
}
{
 const {g,car,other,coins,saves}=fixture();car.immersion=4;g.deliverCar('mine');
 assert.equal(g.state.money,150);assert.equal(coins(),1);assert.equal(saves(),1);assert.equal(car.speed,0);assert.equal(car.immersion,0);
 assert.deepEqual(car.owned.pos,{x:car.x,z:car.z,a:car.heading,y:car.y});
 assert(!trafficSpawnOverlap({x:car.x,z:car.z,heading:car.heading,len:5,wid:2}, {x:other.x,z:other.z,heading:other.heading,len:5,wid:2}));
 assert(Math.hypot(car.x,car.z)>3);assert(!(Math.abs(car.x)<2 && car.z>19 && car.z<25),'не ставить машину в стену');
}
{
 const {g,car,messages,coins,saves}=fixture();car.immersion=3;g.isWater=()=>true;g.deliverCar('mine');
 assert.equal(g.state.money,300);assert.equal(car.x,200);assert.equal(car.z,200);assert.equal(car.immersion,3);assert.equal(coins(),0);assert.equal(saves(),0);
 assert(messages.some(s=>s.includes('нет свободного')));
}
{
 const {g,car,coins}=fixture();g.col=new Collision([{x0:-100,x1:100,z0:-100,z1:100,y0:0,y1:2}]);
 g.deliverCar('mine');assert.equal(g.state.money,300);assert.equal(car.x,200);assert.equal(coins(),0);
}
{
 const {g,car}=fixture();g.state.money=149;g.deliverCar('mine');assert.equal(g.state.money,149);assert.equal(car.x,200);
 g.state.money=300;g.interior={};g.deliverCar('mine');assert.equal(g.state.money,300);assert.equal(car.x,200);
}
{
 const {g,car}=fixture();car.isHeli=true;g.isWater=(x:number,z:number)=>Math.hypot(x,z)<35;
 g.deliverCar('mine');assert.equal(g.state.money,300,'вертолёт не доставляется в воду');assert.equal(car.x,200);
}
// Small patches under the middle of the body must be sampled too.
for(const kind of ['water','ledge'] as const){
 const {g,car}=fixture();g.vehicles=[car];g.peds.peds=[];g.nearbyRemotePedestrians=()=>[];
 const patch=(x:number,z:number)=>Math.abs(x+1/3)<.05 && Math.abs(z-(10-5/14))<.05;
 g.isWater=(x:number,z:number)=>kind==='water' && patch(x,z);
 g.col={groundAt:(x:number,z:number)=>kind==='ledge' && patch(x,z) ? .6 : 0,query:()=>[]};
 const spot=g.findCarDeliverySpot(car,car);assert(spot);assert(!(spot.x===0 && spot.z===10),`${kind}: пропущено место между углами`);
}
// Known objects on a different level should not obstruct street-level delivery;
// unknown levels remain conservative.
for(const y of [0,6,undefined]){
 const {g,car,other}=fixture();g.peds.peds=[];g.nearbyRemotePedestrians=()=>[];g.col=new Collision([]);other.y=y;other.heading=0;
 const spot=g.findCarDeliverySpot(car,car);assert(spot);
 assert.equal(spot.x===0 && spot.z===10,y===6,`занятость на высоте ${y}`);
}
{
 const {g,car}=fixture();g.px=2839;g.pz=540;g.pa=0;g.vehicles=[car];g.peds.peds=[];g.nearbyRemotePedestrians=()=>[];g.col=new Collision([]);g.roadSpotNear=()=>({x:2839,z:540,a:0});
 const spot=g.findCarDeliverySpot(car,car);assert(spot);
 for(const f of [-2.5,2.5])for(const s of [-1,1]){
  const x=spot.x+Math.sin(spot.a)*f+Math.cos(spot.a)*s,z=spot.z+Math.cos(spot.a)*f-Math.sin(spot.a)*s;
  assert((x-540)**2+(z-540)**2<2300**2,'кузов выдан за границей мира');
 }
}
console.log('✓ доставка машины: габариты, люди, препятствия, вода и списание только после выбора места');
