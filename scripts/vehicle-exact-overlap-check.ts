import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
for(const speed of [0,10]) {
 const make=(role:string,s:number)=>({x:0,z:0,y:0,role,speed:s,condition:1,shock:0,spec:{len:4.4,wid:2,hei:2},
  isHeli:false,unbreakable:true,model:{group:{visible:true}},forward:()=>({x:0,z:1}),sync:()=>{}}) as any;
 const a=make('owned',speed),b=make('parked',0);let crash=0;
 const g=Object.create(Game.prototype) as any;
 Object.assign(g,{vehicles:[a,b],inVeh:a,crash:()=>{crash++;},addWanted:()=>{},spawnDebris:()=>{}});
 g.vehicleCollisions(a,.1);
 assert(Number.isFinite(a.x)&&Number.isFinite(a.z)&&Number.isFinite(b.x)&&Number.isFinite(b.z));
 assert(Math.hypot(a.x-b.x,a.z-b.z)>1,'полностью совпадающие машины не разделились');
 assert.equal(crash,speed?1:0,'скорость столкновения потеряна при совпадении центров');
}
// A contact normal points from the player vehicle to the other car. Damage
// requires closing motion, not merely a large absolute relative speed.
for(const [playerSpeed,otherSpeed,impact] of [[10,0,true],[-10,0,false],[0,10,false],[0,-10,true],[10,10,false]] as const){
 const make=(z:number,speed:number,role:string)=>({x:0,z,y:0,role,speed,condition:1,shock:0,spec:{len:4,wid:2,hei:2,service:'police'},
  unbreakable:false,model:{group:{visible:true}},forward:()=>({x:0,z:1}),sync:()=>{}}) as any;
 const a=make(0,playerSpeed,'owned'),b=make(3,otherSpeed,'parked');let crashes=0,wanted=0,debris=0;
 const g=Object.create(Game.prototype) as any;Object.assign(g,{vehicles:[a,b],inVeh:a,crash:()=>crashes++,addWanted:()=>wanted++,spawnDebris:()=>debris++});
 g.vehicleCollisions(a,.1);
 assert.equal(crashes,impact?1:0,`ущерб при скоростях ${playerSpeed},${otherSpeed}`);
 assert.equal(wanted,impact?1:0);assert.equal(b.condition<1,impact);assert.equal(debris,0);
 if(!impact){assert.equal(a.speed,playerSpeed);assert.equal(b.speed,otherSpeed);assert.equal(b.shock,0);}
 assert(a.z<0 && b.z>3,'наложение должно разрешаться и без удара');
}
console.log('✓ совпадающие машины раздвигаются, скорость удара не теряется');
