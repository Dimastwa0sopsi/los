import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {Vehicle} from '../src/game/vehicles';
import {defaultTuning} from '../src/game/data';
import {newState} from '../src/game/state';
import {Collision} from '../src/game/collision';
for(const online of [false,true]){
 const writes=new Map<string,string>();(globalThis as any).localStorage={setItem:(k:string,v:string)=>writes.set(k,v),getItem:(k:string)=>writes.get(k)??null};
 const state=newState('m',{x:0,z:0,a:0});state.money=500;state.nick='Test';
 const owned:any={uid:'my-car',type:'lada',color:'#123456',tuning:defaultTuning(),condition:1,fuel:80,mileage:0,missing:[],pos:{x:100,z:100,a:0}};state.vehicles=[owned];
 const car=new Vehicle('lada','owned',owned.color,owned);car.place(100,100,0,0);car.immersion=3;
 let network:any=null;const g=Object.create(Game.prototype) as any;
 Object.assign(g,{state,vehicles:[car],px:0,py:0,pz:0,pa:0,interior:null,inVeh:null,online,onlineRequired:false,economyLabPaused:false,
 playerWorldPos:()=>({x:0,z:0,a:0}),peds:{peds:[]},nearbyRemotePedestrians:()=>[],roadSpotNear:()=>({x:0,z:10,a:0}),
 col:new Collision([]),isWater:()=>false,net:{saveAccount:(s:any)=>{network=JSON.parse(JSON.stringify(s));}},sound:{coin:()=>{}},toast:()=>{}});
 g.deliverCar('my-car');assert.equal(state.money,350);assert.equal(car.immersion,0);
 assert.equal(writes.size,1);const saved=JSON.parse([...writes.values()][0]);
 assert.equal(saved.money,350);assert.deepEqual(saved.vehicles[0].pos,{x:car.x,z:car.z,a:car.heading,y:car.y});
 if(online)assert.deepEqual(network,saved,'очередь сетевого сохранения получила те же данные');else assert.equal(network,null);
 car.dispose();
}
console.log('✓ доставка: цена и новая позиция сохраняются вместе в локальном снимке и очереди онлайн-сохранения');
