import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {type AICtx} from '../src/game/vehicles';
import {type WorldLayout} from '../src/game/worldgen';
const nodes=[{id:0,x:-100,z:0},{id:1,x:0,z:0},{id:2,x:100,z:0}];
const edges=[{id:0,a:0,b:1,w:12,kind:'city'},{id:1,a:1,b:2,w:12,kind:'city'}];
const adj=[[{e:0,n:1}],[{e:0,n:0},{e:1,n:2}],[{e:1,n:1}]];
const L={nodes,edges,adj} as unknown as WorldLayout;
const game=Object.create(Game.prototype) as any;game.L=L;
const make=(x:number,z:number,heading:number)=>({x,y:0,z,heading,speed:0,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9,hei:1.8},model:{group:{visible:true}},forward(){return {x:Math.sin(this.heading),z:Math.cos(this.heading)};}}) as any;
const run=(start:number,side:number,heading:number,dest:number)=>{
 const v=make(start,side,heading),ai=game.routeFor(v,{x:dest,z:0});assert(ai);let arrived=0,max=-Infinity,min=Infinity;
 ai.onArrive=()=>{arrived++;};ai.obeyLights=false;
 const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 for(let i=0;i<5000 && !arrived;i++){ai.step(v,1/30,ctx);max=Math.max(max,v.x);min=Math.min(min,v.x);}
 assert.equal(arrived,1,`не приехал от ${start} к ${dest}: ${v.x},${v.z}, путь ${ai.route}`);
 assert(Math.hypot(v.x-ai.final.x,v.z-ai.final.z)<=3.01,'сообщил о прибытии вдали от цели');
 ai.step(v,1/30,ctx);assert.equal(arrived,1,'повторное прибытие');
 return {v,ai,max,min};
};
const east=run(10,3,Math.PI/2,40);assert.deepEqual(east.ai.route,[1,2]);assert(east.max<44,'едет до конца дороги вместо остановки у цели');
const west=run(90,-3,-Math.PI/2,60);assert.deepEqual(west.ai.route,[2,1]);assert(west.min>56,'едет до конца дороги вместо остановки у цели');
const cross=run(-50,3,Math.PI/2,50);assert.deepEqual(cross.ai.route,[0,1,2]);assert(cross.max<54,'проезжает точку на последнем участке');
{
 const v=make(-50,3,Math.PI/2),ai=game.routeFor(v,{x:50,z:0});
 Object.assign(game,{inVeh:{ai},autopilot:true,passenger:false,gpsTarget:()=>({x:50,z:0}),playerWorldPos:()=>({x:-50,z:3}),gpsRoute:null});
 game.updateGps();assert.deepEqual(game.gpsRoute,[{x:-50,z:3},{x:0,z:0},ai.final],'GPS не должен рисовать путь дальше цели');
 ai.k=1;game.updateGps();assert.deepEqual(game.gpsRoute,[{x:-50,z:3},ai.final]);
}
const behind=run(60,3,Math.PI/2,30);assert.deepEqual(behind.ai.route,[1,2,1]);
console.log('✓ маршрут: остановка на том же и на следующем участке без разворота у конца дороги');
