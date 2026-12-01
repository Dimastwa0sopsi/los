import './domstub';
import { strict as assert } from 'node:assert';
import { Game } from '../src/game/game';
import {Collision} from '../src/game/collision';
import {VEHICLES} from '../src/game/data';

const nodes=[{id:0,x:100,z:0,gi:0},{id:1,x:120,z:0,gi:1},{id:2,x:140,z:0,gi:2}];
for (const connected of [true,false]) {
 const adj=[[],connected?[{n:999,e:99},{n:2,e:0}]:[{n:999,e:99}],connected?[{n:1,e:0}]:[]];
 const edges=[{a:1,b:2,w:8}];
 const g=Object.create(Game.prototype) as any;
 const car={x:100,z:0,ai:null as any};
 Object.assign(g,{L:{nodes,adj,edges},px:0,pz:0,online:false,rng:{next:()=>0},toast:()=>{},passenger:false,inVeh:null,vehicles:[],peds:{peds:[]},col:new Collision([]),isWater:()=>false});
 assert.equal(g.findDispatchSpawn(0,0,90,200,VEHICLES.taxi)?.from??-1,connected?1:-1,'вызов выбрал изолированный узел');
 g.taxi={v:car,stage:'waiting',t:0,dist:0};g.cancelTaxi();
 assert.equal(g.taxi.stage,'leaving');assert.equal(car.ai.mode,connected?'wander':'idle');
 assert.deepEqual(car.ai.route,connected?[1,2]:[]);
 car.ai={arrived:true};g.service={v:car,t:8,kind:'police'};g.updateService(.1);
 assert.equal(g.service.done,true);assert.equal(car.ai.mode,connected?'wander':'idle');
 assert.deepEqual(car.ai.route,connected?[1,2]:[]);
}
console.log('✓ такси и службы: связанный узел, отмена и завершение без доступной дороги');
