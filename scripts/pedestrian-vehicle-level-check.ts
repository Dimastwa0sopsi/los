import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {PedSystem,pedestrianObstacle} from '../src/game/npc';
import {Collision} from '../src/game/collision';
const L=generateLayout();
const base={px:30,pz:30,py:0,playerVisible:false,lightState:()=>'',hitPlayer:()=>false,inside:false,viewDist:100,obstacles:()=>false};
const car=(overrides:Record<string,unknown>={})=>({x:0,y:0,z:0,height:2,speed:8,r:4,heading:0,length:8,width:2,mine:true,...overrides});
function impact(v:any,x:number,z:number,y=0){
 const sys=new PedSystem(L),p=(sys as any).make('village',undefined,42);Object.assign(p,{x,z,y,state:'stand',hp:100});let deaths=0,mine=false;
 sys.onDeath=(_p,driver)=>{deaths++;mine=!!driver;};sys.update(.01,0,{...base,vehicles:[v]});
 const result={state:p.state,deaths,mine};sys.dispose();return result;
}
assert.deepEqual(impact(car(),0,3.9),{state:'down',deaths:1,mine:true},'перед длинным кузовом');
assert.equal(impact(car(),3,0).deaths,0,'пешеход рядом с грузовиком вне кузова');
assert.equal(impact(car({heading:Math.PI/2}),3.9,0).deaths,1,'поворот кузова');
assert.equal(impact(car({speed:-8}),0,-3.9).deaths,1,'движение задним ходом');
assert.equal(impact(car({speed:4}),0,0).deaths,0,'медленная машина');
assert.equal(impact(car({canHit:false}),0,0).deaths,0,'визуальная копия не наносит наезд');
assert.equal(impact(car({y:6}),0,0).deaths,0,'машина на мосту');
assert.equal(impact(car({y:-6}),0,0).deaths,0,'машина под мостом');
assert.equal(impact(car({y:undefined}),0,0).deaths,1,'неизвестная высота — осторожная проверка');
assert.equal(impact({x:0,z:0,speed:8,r:2},0,2.2).deaths,1,'старые данные без размеров сохраняют круговую проверку');
// A high vehicle or a player on another level must not deflect a walking pedestrian.
for(const kind of ['vehicle','player','remote'] as const) for(const y of [0,6,undefined]){
 const sys=new PedSystem(L),p=(sys as any).make('village',undefined,42);Object.assign(p,{x:0,z:0,y:0,tx:0,tz:10,state:'leave',speed:1.4});
 const ctx:any={...base,vehicles:[]};
 if(kind==='vehicle')ctx.vehicles=[car({x:0,z:1.6,y,speed:0,length:2,width:1})];
 if(kind==='player')Object.assign(ctx,{px:0,pz:.95,py:y,playerVisible:true});
 if(kind==='remote')ctx.otherPlayers=[{x:0,z:.95,y}];
 sys.update(.2,0,ctx);
 if(y===6) assert(Math.abs(p.x)<1e-9 && p.z>.25,`${kind} другого уровня мешает проходу`);
 else assert(Math.abs(p.x)>.01,`${kind} на том же или неизвестном уровне не обходится`);
 sys.dispose();
}
{
 const sys=new PedSystem(L),p=(sys as any).make('village',undefined,42);Object.assign(p,{x:0,z:0,y:0,tx:0,tz:10,state:'leave',speed:1.4});
 sys.update(.2,0,{...base,vehicles:[car({x:0,z:1.6,length:2,width:1,canHit:false})]});
 assert(Math.abs(p.x)>.01,'сетевую копию всё ещё нужно обходить');assert.notEqual(p.state,'down');sys.dispose();
}
for(const [y0,y1,personY,blocked] of [[0,3,0,true],[5,6,0,false],[0,.3,0,false],[5,8,5,true],[0,3,5,false]] as const){
 const col=new Collision([{x0:-1,x1:1,z0:-1,z1:1,y0,y1}]);
 assert.equal(pedestrianObstacle(col,0,0,personY),blocked,`стена ${y0}–${y1}, пешеход ${personY}`);
}
console.log('✓ пешеходы: высота, настоящие габариты машин и препятствия на разных уровнях');
