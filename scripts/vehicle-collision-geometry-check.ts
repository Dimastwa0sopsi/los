import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {vehicleAxisContact} from '../src/game/vehicles';
const axis=(x:number,z:number,heading:number,len:number,wid:number)=>({x,z,fx:Math.sin(heading),fz:Math.cos(heading),len,wid});
// The nearest point is between the old three samples of a long vehicle.
const truck=axis(0,0,0,12,2.5), car=axis(1.5,2.5,0,4,2);
const contact=vehicleAxisContact(truck,car);assert(Math.abs(contact.distance-1.5)<1e-8);assert(contact.dx>0);
const crossing=vehicleAxisContact(truck,axis(0,2,Math.PI/2,4,2));assert.equal(crossing.distance,0);
const far=vehicleAxisContact(truck,axis(8,2,Math.PI/2,4,2));assert(far.distance>5);
const point=vehicleAxisContact(axis(0,0,0,1,1),axis(3,0,0,1,1));assert.equal(point.distance,3);
for(let i=0;i<64;i++){
 const a=axis(i/8,-2,i*.1,12,2.5),b=axis(1,2,-i*.07,4,2);
 const ab=vehicleAxisContact(a,b),ba=vehicleAxisContact(b,a);
 assert(Math.abs(ab.distance-ba.distance)<1e-7,'расстояние должно быть симметричным');
}
function run(y:number,x=1.5,z=2.5){
 const make=(role:string,px:number,pz:number,py:number,len:number,wid:number)=>({x:px,z:pz,y:py,role,speed:0,condition:1,shock:0,spec:{len,wid,hei:2},isHeli:false,unbreakable:true,model:{group:{visible:true}},forward:()=>({x:0,z:1}),sync:()=>{}}) as any;
 const a=make('owned',0,0,0,12,2.5),b=make('parked',x,z,y,4,2);
 const g=Object.create(Game.prototype) as any;Object.assign(g,{vehicles:[a,b],inVeh:a,crash:()=>{},addWanted:()=>{},spawnDebris:()=>{}});
 g.vehicleCollisions(a,.1);return {a,b};
}
assert.notEqual(run(0).a.x,0,'грузовик должен столкнуться с машиной сбоку');
assert.equal(run(3).a.x,0,'машины на разных уровнях не должны сталкиваться');
assert.equal(run(2).a.x,0,'касание высот без пересечения не должно сталкивать');
assert.equal(run(0,8,2).a.x,0,'машины вне габаритов не должны сталкиваться');
console.log('✓ столкновения машин: полная длина кузова, поворот, совпадение осей и разные уровни');
