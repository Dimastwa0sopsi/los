import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout,type Box} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {VEHICLES} from '../src/game/data';
import {AIDriver,trafficSpawnOverlap,type AICtx} from '../src/game/vehicles';
import {Game} from '../src/game/game';
const L=generateLayout(),n=L.nodes.find(x=>x.gi===3&&x.gj===3)!;
const make=(type:string)=>({id:1,x:n.x,y:0,z:n.z,heading:Math.PI/2,speed:3,steer:0,rpm:0,shock:0,spec:VEHICLES[type],model:{group:{visible:true}}}) as any;
const body=(v:any)=>({x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid});
const wallBody=(q:Box)=>({x:(q.x0+q.x1)/2,z:(q.z0+q.z1)/2,heading:0,len:q.z1-q.z0,wid:q.x1-q.x0});
for(const mode of ['chase','final'] as const)for(const type of ['lada','bus','dalnoboy'])for(const dt of [1/30,.05]){
 const v=make(type),wall:Box={x0:n.x+18,x1:n.x+18.1,z0:n.z-3,z1:n.z+3,y0:0,y1:5},col=new Collision([]);col.dynamic=[wall];
 const ai=new AIDriver();v.ai=ai;let arrived=0;
 if(mode==='chase'){ai.mode='chase';ai.chaseTarget=()=>({x:n.x+35,z:n.z});}
  else {ai.mode='route';ai.route=[n.id,n.id];ai.k=1;ai.final={x:n.x+35,z:n.z};ai.onArrive=()=>arrived++;}
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};
 let stopped=false,continued=false;
 for(let frame=0;frame<1200;frame++){
  if(frame===240)col.dynamic=[];
  ai.step(v,dt,ctx);
  if(frame<240){assert(!trafficSpawnOverlap(body(v),wallBody(wall),0),`переезд стены ${mode}/${type}/${dt}/${frame}`);assert.equal(arrived,0,'прибытие через стену');if(v.speed<.1)stopped=true;}
  else if(v.x>wall.x1+v.spec.len/2+4){continued=true;break;}
 }
 assert(stopped&&continued,`не остановился или не продолжил ${mode}/${type}/${dt}: ${stopped}/${continued}`);
}
console.log('✓ прямое преследование и завершение маршрута: стена и продолжение после открытия');
// Arrival is not reported through an intervening wall, even within the normal 3m radius.
for(const dt of [1/30,.05]){
 const v=make('lada');v.speed=0;const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.route=[n.id,n.id];ai.k=1;ai.final={x:n.x+2.9,z:n.z};let arrived=0;ai.onArrive=()=>arrived++;
 const col=new Collision([]);col.dynamic=[{x0:n.x+2.5,x1:n.x+2.55,z0:n.z-2,z1:n.z+2,y0:0,y1:4}];
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};
 for(let frame=0;frame<60;frame++)ai.step(v,dt,ctx);
 assert.equal(arrived,0,'сообщил о прибытии сквозь стену');assert(!ai.arrived);
 col.dynamic=[];ai.step(v,dt,ctx);assert.equal(arrived,1);ai.step(v,dt,ctx);assert.equal(arrived,1);
}
console.log('✓ прибытие рядом с целью не срабатывает сквозь стену и происходит один раз');
// Exercise routeFor and the real final-approach path with a movable barrier.
{
 const nodes=[{id:0,x:-100,z:0},{id:1,x:0,z:0},{id:2,x:100,z:0}],edges=[{id:0,a:0,b:1,w:12,kind:'city'},{id:1,a:1,b:2,w:12,kind:'city'}],adj=[[{e:0,n:1}],[{e:0,n:0},{e:1,n:2}],[{e:1,n:1}]];
 const world={nodes,edges,adj} as unknown as typeof L,game=Object.create(Game.prototype) as any;game.L=world;
 const v=make('lada');v.x=-50;v.z=3;v.speed=0;v.forward=()=>({x:Math.sin(v.heading),z:Math.cos(v.heading)});
 const ai=game.routeFor(v,{x:50,z:0});assert(ai);ai.obeyLights=false;v.ai=ai;let arrived=0;ai.onArrive=()=>arrived++;
 const wall={x0:46,x1:46.1,z0:1,z1:5,y0:0,y1:3},col=new Collision([]);col.dynamic=[wall];
 const ctx:AICtx={L:world,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};
 let stopped=false;
 for(let frame=0;frame<2200;frame++){
  if(frame===700)col.dynamic=[];ai.step(v,.05,ctx);
  if(frame<700){assert.equal(arrived,0,'ложное прибытие за закрытым барьером');assert(!trafficSpawnOverlap(body(v),wallBody(wall),0),'автопилот прошёл сквозь барьер');if(v.speed<.1&&v.x>0)stopped=true;}
  else if(arrived)break;
 }
 assert(stopped&&arrived===1,'реальный маршрут не дождался открытия или не завершился');
 ai.step(v,.05,ctx);assert.equal(arrived,1);
}
console.log('✓ маршрут автопилота: барьер у цели, ожидание и однократное прибытие');
// Different headings, heights and surrounding geometry; no false stop beyond the target.
for(const heading of [0,.4,Math.PI/2,Math.PI,Math.PI*1.6])for(const model of ['lada','bus'])for(const variant of ['blocking','upper','below','side','behind','past-target'] as const){
 const v=make(model);v.heading=heading;v.speed=3;const fx=Math.sin(heading),fz=Math.cos(heading),sx=fz,sz=-fx;
 const along=variant==='behind'?-10:variant==='past-target'?43:20,side=variant==='side'?12:0;
 const x=v.x+fx*along+sx*side,z=v.z+fz*along+sz*side;
 const wall={x0:x-.4,x1:x+.4,z0:z-.4,z1:z+.4,y0:variant==='upper'?6:variant==='below'?-4:0,y1:variant==='upper'?8:variant==='below'?-1:4};
 const col=new Collision([]);col.dynamic=[wall];const ai=new AIDriver();v.ai=ai;ai.mode='chase';ai.chaseTarget=()=>({x:n.x+fx*35,z:n.z+fz*35});
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};let stopped=false,reached=false;
 for(let frame=0;frame<1000;frame++){
  ai.step(v,.05,ctx);const progress=(v.x-n.x)*fx+(v.z-n.z)*fz;
  if(variant==='blocking')assert(!trafficSpawnOverlap(body(v),wallBody(wall),0),`наезд ${heading}/${model}/${frame}`);
  if(v.speed<.1&&progress>5)stopped=true;
  if(progress>25){reached=true;break;}
 }
 if(variant==='blocking')assert(stopped&&!reached,`не остановился перед стеной ${heading}/${model}`);
 else assert(reached,`ложное торможение ${heading}/${model}/${variant}`);
}
console.log('✓ преследование: диагонали, высота, соседняя полоса, объект за целью');
// The immediate heading remains checked while turning toward a chase target.
{
 const v=make('lada');v.speed=8;const col=new Collision([{x0:n.x+8,x1:n.x+8.1,z0:n.z-2,z1:n.z+2,y0:0,y1:4}]);
 const ai=new AIDriver();v.ai=ai;ai.mode='chase';ai.chaseTarget=()=>({x:n.x+20,z:n.z+20});
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};
 const target=ai.step(v,.05,ctx).target;
 assert(target<8,'не учёл препятствие на текущей траектории при повороте');
}
console.log('✓ при повороте учитывается текущая траектория');
// Real route with final point within the arrival radius, rather than a manually finished route.
{
 const a=L.nodes.find(x=>x.gi===2&&x.gj===2)!,b=L.nodes.find(x=>x.gi===3&&x.gj===2)!;
 const v=make('lada');v.x=a.x+20;v.z=a.z+3;v.speed=0;
 const ai=new AIDriver();v.ai=ai;ai.mode='route';ai.obeyLights=false;ai.route=[a.id,b.id];ai.final={x:v.x+2.9,z:v.z};let arrived=0;ai.onArrive=()=>arrived++;
 const col=new Collision([]);col.dynamic=[{x0:v.x+2.5,x1:v.x+2.55,z0:v.z-2,z1:v.z+2,y0:0,y1:4}];
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5,col};
 for(let frame=0;frame<100;frame++)ai.step(v,.05,ctx);
 assert.equal(arrived,0);assert(!ai.arrived);col.dynamic=[];ai.step(v,.05,ctx);assert.equal(arrived,1);
}
// The caller's damaged-speed limit also applies to the short chase path.
{
 const v=make('lada');v.speed=0;const ai=new AIDriver();v.ai=ai;ai.mode='chase';ai.chaseTarget=()=>({x:n.x+30,z:n.z});
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 const result=ai.step(v,.05,ctx,2);assert(result.target<=2&&v.speed<=2);
}
console.log('✓ маршрут у цели и ограничение скорости короткой погони');
