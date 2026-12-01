import './domstub';
import {strict as assert} from 'node:assert';
import {Collision} from '../src/game/collision';
import {clearPoliceContact,eyeSees,POLICE_EYE} from '../src/game/police';
import {Game} from '../src/game/game';
const open=new Collision([]),floor=new Collision([{x0:-5,x1:5,z0:-5,z1:5,y0:2.9,y1:3.1}]);
const eye={x:0,y:1.6,z:0,yaw:0,...POLICE_EYE};
assert(eyeSees(open,eye,0,.1,4.2),'свободный вертикальный обзор');
assert(!eyeSees(floor,eye,0,.1,4.2),'перекрытие должно скрывать цель даже вплотную по горизонтали');
assert(!eyeSees(open,eye,0,0,100),'вертикальная дальность тоже ограничена');
assert(!eyeSees(open,{...eye,yaw:Infinity},1,1,1.2),'неверный угол не должен зависать');
const smallWall=new Collision([{x0:-1,x1:1,z0:.1,z1:.2,y0:0,y1:3}]);
assert(!eyeSees(smallWall,eye,0,.3,1.6),'низкая дистанция не отменяет стены');
assert(!clearPoliceContact(smallWall,eye,{x:0,y:1.6,z:.3}));
assert(!clearPoliceContact(open,eye,{x:0,y:7,z:1}),'патруль не может задержать с другой высоты даже без поверхности');
assert(!clearPoliceContact(floor,{x:0,y:2.5,z:0},{x:0,y:3.5,z:0}),'задержание через перекрытие');
assert(clearPoliceContact(open,eye,{x:1,y:1.2,z:0}));
assert(!clearPoliceContact(open,eye,{x:NaN,y:0,z:0}));
for(const kind of ['pedestrian','patrol'] as const)for(const mode of ['same','other','floor'] as const){
 const y=mode==='other'?6:mode==='floor' ? .5 : 0;
 const cop={role:'police',state:'walk',active:true,x:1,z:0,y,a:0,timer:0,attackCd:0};
 const patrol={role:'police',sirens:true,x:1,z:0,y,speed:0,hasDriver:true,ai:{mode:'chase'},model:{group:{visible:true}}};
 const g=Object.create(Game.prototype) as any;let arrested=0;
 const targetY=mode==='floor'?2:0;
 Object.assign(g,{online:false,state:{wanted:3},L:{nodes:[],buildings:[{id:0,kind:'police',enter:true,door:{x:30,z:0}}]},
 col:mode==='floor'?floor:open,peds:{peds:kind==='pedestrian'?[cop]:[]},vehicles:kind==='patrol'?[patrol]:[],
 px:0,py:targetY,pz:0,inVeh:null,interior:null,lastSeen:null,noPoliceT:0,bustT:3,policeSees:()=>true,
 sound:{sirenSound:()=>{}},busted:()=>{arrested++;},toast:()=>{},routeFor:()=>({})});
 g.updatePolice(.1);assert.equal(arrested,mode==='same'?1:0,`${kind}: задержание ${mode}`);
 if(kind==='patrol' && mode!=='same'){
  g.rideRemote=null;g.rideOn=false;assert(g.startSoloCustody());assert.equal(g.state.soloCustody,undefined,'доставка патрулём с другого уровня');
 }
}
// Patrol collision response uses its actual height and body height.
for(const level of [0,6]) {
 const col=new Collision([{x0:-.2,x1:.2,z0:-1,z1:1,y0:level,y1:level+3}]);
 col.groundAt=(_x,_z,y)=>y;
 const v={role:'police',sirens:true,x:0,y:6,z:0,speed:5,steer:0,spec:{wid:2,hei:2},ai:{step:()=>{}},model:{group:{visible:true},animate:()=>{},sirens:()=>{}},sync:()=>{}};
 const g=Object.create(Game.prototype) as any;Object.assign(g,{vehicles:[v],inVeh:null,px:0,pz:0,online:false,interior:null,trafficGoal:0,aiT:0,L:{villages:[]},aiCtx:()=>({}),col,drawDist:()=>400});
 g.updateTraffic(.05);
 assert.equal(v.x!==0,level===6,'патруль должен сталкиваться только со стеной на своей высоте');
}
console.log('✓ полиция: вертикальная дистанция и препятствия при обзоре и задержании');
