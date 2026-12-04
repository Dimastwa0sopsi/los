import {strict as assert} from 'node:assert';
import {generateLayout,nearestRoadPoint,type WorldLayout} from '../src/game/worldgen';
import {planPoliceTransportLab} from '../src/game/policeTransportRouteLab';
const nodes=[{id:0,x:0,z:0},{id:1,x:50,z:0},{id:2,x:100,z:0}];
const edges=[{id:0,a:0,b:1,w:8},{id:1,a:1,b:2,w:8}];
const adj=[[{n:1,e:0}],[{n:0,e:0},{n:2,e:1}],[{n:1,e:1}]];
const building={id:3,kind:'police',enter:true,door:{x:80,z:5}};
const W={nodes,edges,adj,buildings:[building]} as unknown as WorldLayout;
const ok=()=>true;
const p=planPoliceTransportLab(W,{x:10,z:2},3,'map-v1',ok)!;
assert.deepEqual(p.points,[{x:10,z:2},{x:10,z:0},{x:50,z:0},{x:80,z:0}]);
assert.equal(planPoliceTransportLab(W,{x:10,z:50},3,'map-v1',ok),null);
assert.equal(planPoliceTransportLab(W,{x:10,z:0},99,'map-v1',ok),null);
assert.equal(planPoliceTransportLab(W,{x:10,z:0},3,'bad version',ok),null);
assert.equal(planPoliceTransportLab(W,{x:10,z:0},3,'map-v1',()=>false),null);
assert.equal(planPoliceTransportLab(W,{x:10,z:0},3,'map-v1',()=>{throw Error('collision unavailable');}),null);
const disconnected={...W,adj:[[...adj[0]],[],[...adj[2]]]} as unknown as WorldLayout;
assert.equal(planPoliceTransportLab(disconnected,{x:10,z:0},3,'map-v1',ok),null);
const same={...W,buildings:[{...building,door:{x:20,z:0}}]} as unknown as WorldLayout;
assert.deepEqual(planPoliceTransportLab(same,{x:10,z:0},3,'map-v1',ok)!.points,[{x:10,z:0},{x:20,z:0}]);
const removed={...W,buildings:[{...building,removed:true}]} as unknown as WorldLayout;assert.equal(planPoliceTransportLab(removed,{x:10,z:0},3,'map-v1',ok),null);
const L=generateLayout(),station=L.buildings.find(b=>b.kind==='police'&&b.enter&&!b.removed)!;
const destination=nearestRoadPoint(L,station.door.x,station.door.z);let count=0;
for(const node of L.nodes.filter(n=>!n.dead && L.adj[n.id]?.length).filter((_,i)=>i%45===0)){
 const plan=planPoliceTransportLab(L,{x:node.x,z:node.z},station.id,'world-v1',ok);if(!plan)continue;
 assert.equal(plan.stationId,station.id);const last=plan.points.at(-1)!;assert(Math.hypot(last.x-destination.x,last.z-destination.z)<1e-6);count++;
}
assert(count>5);console.log(`✓ маршруты патруля: проверка дорог, проёмов, разрывов и ${count} проб на карте`);
