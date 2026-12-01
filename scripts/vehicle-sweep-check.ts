import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {vehicleSweepContact} from '../src/game/vehicles';
const a={x:0,z:-8,y:0,heading:0,len:4,wid:2,hei:2}, end={x:0,z:8,y:0,heading:0};
const b={x:0,z:0,y:0,heading:0,len:4,wid:2,hei:2};
const hit=vehicleSweepContact(a,end,b);assert(hit!==null&&hit>0&&hit<.5,'быстрая машина перескакивает препятствие');
assert.equal(vehicleSweepContact(a,end,{...b,x:6}),null,'неверное столкновение мимо');
assert.equal(vehicleSweepContact(a,end,{...b,y:4}),null,'машины на разных этажах');
assert.equal(vehicleSweepContact({...a,z:0},end,b),null,'начальное пересечение не мешает выехать');
assert.equal(vehicleSweepContact(a,{...end,z:100},b),null,'слишком длинный путь не должен зависать');
assert.equal(vehicleSweepContact(a,{...end,heading:Infinity},b),null);
const make=(role:string,z:number,speed:number)=>({x:0,z,y:0,heading:0,role,speed,condition:1,shock:0,spec:{len:4,wid:2,hei:2},isHeli:false,unbreakable:true,model:{group:{visible:true}},forward(){return {x:Math.sin(this.heading),z:Math.cos(this.heading)};},sync:()=>{}}) as any;
for(const height of [0,4]){
 const v=make('owned',8,50),other=make('parked',0,0);other.y=height;let crashes=0;
 const g=Object.create(Game.prototype) as any;Object.assign(g,{vehicles:[v,other],inVeh:v,crash:()=>{crashes++},addWanted:()=>{},spawnDebris:()=>{}});
 g.vehicleCollisions(v,.05,{x:0,z:-8,y:0,heading:0});
 if(height===0){assert(v.z<0,'быстрая машина прошла насквозь');assert.equal(crashes,1);}
 else {assert.equal(v.z,8);assert.equal(crashes,0);}
}
{
 const v=make('owned',8,50),remote=make('remote',0,0);
 const g=Object.create(Game.prototype) as any;Object.assign(g,{vehicles:[v,remote],inVeh:v,crash:()=>{},addWanted:()=>{},spawnDebris:()=>{}});
 g.vehicleCollisions(v,.05,{x:0,z:-8,y:0,heading:0});
 assert.equal(v.z,8,'интерполированная чужая машина не должна считаться достоверным онлайн-наездом');
}
// Endpoint overlaps with network visual copies are no more authoritative than
// the sweep; neither copy nor player may receive local impact side effects.
for(const role of ['remote','npcpuppet'] as const){
 const v=make('owned',0,50),copy=make(role,1,0);copy.unbreakable=false;copy.spec.service='police';
 let crashes=0,wanted=0,debris=0,sync=0;copy.sync=()=>sync++;
 const before={x:copy.x,z:copy.z,speed:copy.speed,condition:copy.condition,shock:copy.shock};
 const g=Object.create(Game.prototype) as any;Object.assign(g,{vehicles:[v,copy],inVeh:v,crash:()=>crashes++,addWanted:()=>wanted++,spawnDebris:()=>debris++});
 g.vehicleCollisions(v,.05,{x:0,z:-8,y:0,heading:0});
 assert.equal(v.z,0);assert.equal(v.speed,50);assert.deepEqual({x:copy.x,z:copy.z,speed:copy.speed,condition:copy.condition,shock:copy.shock},before);
 assert.equal(crashes,0);assert.equal(wanted,0);assert.equal(debris,0);assert.equal(sync,0);
}
{
 const v=make('owned',0,50),other=make('parked',1,0);other.unbreakable=false;other.condition=.01;
 const g=Object.create(Game.prototype) as any;Object.assign(g,{vehicles:[v,other],inVeh:v,crash:()=>{},addWanted:()=>{},spawnDebris:()=>{}});
 g.vehicleCollisions(v,.05);assert.equal(other.condition,0,'состояние машины не должно становиться отрицательным');
}
console.log('✓ быстрая машина проверяет промежуточный путь; разные уровни и движение от перекрытия');
