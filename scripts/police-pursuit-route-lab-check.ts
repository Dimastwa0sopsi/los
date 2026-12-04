import {strict as assert} from 'node:assert';
import {generateLayout,type WorldLayout} from '../src/game/worldgen';
import {planPolicePursuitRouteLab} from '../src/game/policeRoadRouteLab';
const {createPolicePursuitSimulationLab}=require('../server/police-pursuit-simulation-lab.cjs');
const nodes=[{id:0,x:0,z:0},{id:1,x:20,z:0},{id:2,x:20,z:20}];
const edges=[{id:0,a:0,b:1,w:8},{id:1,a:1,b:2,w:8}];
const adj=[[{n:1,e:0}],[{n:0,e:0},{n:2,e:1}],[{n:1,e:1}]];
const world={nodes,edges,adj,buildings:[]} as unknown as WorldLayout;
const clear=()=>true;
assert.deepEqual(planPolicePursuitRouteLab(world,{x:0,z:0},{x:20,z:20},clear),[{x:0,z:0},{x:20,z:0},{x:20,z:20}]);
assert.equal(planPolicePursuitRouteLab(world,{x:0,z:0},{x:30,z:20},clear),null);
assert.equal(planPolicePursuitRouteLab({...world,adj:[[...adj[0]],[],[...adj[2]]]} as WorldLayout,{x:0,z:0},{x:20,z:20},clear),null);
assert.equal(planPolicePursuitRouteLab(world,{x:0,z:0},{x:20,z:20},()=>false),null);
assert.equal(planPolicePursuitRouteLab(world,{x:0,z:0},{x:20,z:20},()=>{throw Error('collision') }),null);
let now=1000;let target={x:20,y:0,z:20,updatedAt:now};let roadBlocked=false;
const patrol=createPolicePursuitSimulationLab({clock:()=>now,resolveTarget:()=>({ok:true,actor:'alice',session:'s',active:true,interior:false,inVehicle:false,wanted:3,player:target}),sessionActive:()=>true,patrolAvailable:()=>true,
 planRoute:(_id:string,from:{x:number;z:number},to:{x:number;z:number})=>planPolicePursuitRouteLab(world,from,to,()=>!roadBlocked),clearSegment:()=>true});
assert(patrol.spawn('p1',{x:0,y:0,z:0}).ok);assert(patrol.assign('p1','alice','s').ok);
const tick=()=>{now+=250;target.updatedAt=now;return patrol.step('p1').patrol;};
let p=tick();assert.equal(p.z,0);assert.equal(p.x,1.5);
roadBlocked=true;let stopped=tick();assert(!stopped.active);assert.equal(stopped.x,p.x);roadBlocked=false;
for(let i=0;i<40;i++){p=tick();assert(Math.abs(p.z)<1e-6||Math.abs(p.x-20)<1e-6,'патруль идёт по дороге, а не по диагонали');}
assert(Math.hypot(p.x-target.x,p.z-target.z)>=4-1e-6);assert(Math.hypot(p.x-target.x,p.z-target.z)<=4.001);assert.equal(p.speed,0);
// A target too far from the road is not silently snapped through the world.
target={x:35,y:0,z:20,updatedAt:now};p=tick();assert.equal(p.active,false);
const layout=generateLayout();let samples=0;
for(const node of layout.nodes.filter(n=>!n.dead&&layout.adj[n.id]?.length).filter((_,i)=>i%60===0)){
 const other=layout.nodes.find(n=>!n.dead&&layout.adj[n.id]?.length&&Math.hypot(n.x-node.x,n.z-node.z)>30);
 if(other&&planPolicePursuitRouteLab(layout,node,other,clear))samples++;
}
assert(samples>5);console.log(`✓ дорожное преследование: поворот, стена, разрыв, цель вне дороги и ${samples} маршрутов на карте`);
