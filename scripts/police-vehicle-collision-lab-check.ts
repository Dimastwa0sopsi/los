import {strict as assert} from 'node:assert';
import {Collision} from '../src/game/collision';
import {generateLayout} from '../src/game/worldgen';
import {clearPoliceVehicleSegmentLab as clear} from '../src/game/policeVehicleCollisionLab';
const col=new Collision([{x0:4,x1:5,y0:0,y1:3,z0:2,z1:3}],4);
const p=(x:number,z:number)=>({x,z});
assert(!clear(col,p(0,0),p(8,0),0,4,2,2),'кузов задевает стену, хотя центр проезжает рядом');
assert(clear(col,p(0,-3),p(8,-3),0,4,2,2));
assert(clear(col,p(0,0),p(8,0),4,4,2,2),'выше стены');
assert(!clear(col,p(0,0),p(5000,0),0,4,2,2));
assert(!clear(col,p(NaN,0),p(1,0),0,4,2,2));assert(!clear(col,p(0,0),p(1,0),0,0,2,2));
const {createPolicePursuitSimulationLab}=require('../server/police-pursuit-simulation-lab.cjs');
let now=1000;const sim=createPolicePursuitSimulationLab({clock:()=>now,resolveTarget:()=>({ok:true,actor:'alice',session:'s',active:true,interior:false,inVehicle:false,wanted:3,player:{x:12,y:0,z:0,updatedAt:now}}),sessionActive:()=>true,patrolAvailable:()=>true,planRoute:(_id:string,a:{x:number;z:number},b:{x:number;z:number})=>[a,b],clearSegment:(_id:string,a:{x:number;z:number},b:{x:number;z:number})=>clear(col,a,b,0,4,2,2)});
assert(sim.spawn('patrol',{x:0,y:0,z:0}).ok);assert(sim.assign('patrol','alice','s').ok);
for(let i=0;i<20;i++){now+=250;sim.step('patrol');}
const stopped=sim.snapshotFor('alice').patrol;assert(stopped.blocked);assert(stopped.x<=4-Math.hypot(4,2)/2+1e-6);
const world=generateLayout(),real=new Collision(world.colliders),box=world.colliders.find(b=>b.y0<=0&&b.y1>2&&b.x1-b.x0>1&&b.z1-b.z0>1)!;
assert(box);const center=p((box.x0+box.x1)/2,(box.z0+box.z1)/2);assert(!clear(real,center,center,0,4,2,2));
console.log('✓ лаборатория габаритов патруля: кузов, препятствия, высота и реальные коллайдеры зданий');
