import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {createPoliceWorldLab,loadPoliceWorldSnapshotLab} from '../server/police-world-lab';
import {createPoliceWorldLab as createV1} from '../server/police-world-v1-lab';
import {createPoliceWorldLab as createV2} from '../server/police-world-v2-lab';
import {createPoliceWorldLab as createV3} from '../server/police-world-v3-lab';
import {createPoliceWorldLab as createV4} from '../server/police-world-v4-lab';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
const {createPolicePursuitSimulationLab}=require('../server/police-pursuit-simulation-lab.cjs');
const a=createPoliceWorldLab(),b=createPoliceWorldLab(),world=generateLayout();
assert.match(a.worldVersion,/^lab3-[a-f0-9]{40}$/);assert.equal(a.worldVersion,b.worldVersion,'идентичные данные дают одинаковый отпечаток');
const raw=a.exportSnapshot(),restored=loadPoliceWorldSnapshotLab(raw,a.worldVersion);
assert.equal(restored.worldVersion,a.worldVersion);assert.equal(restored.exportSnapshot(),raw);
assert.equal(JSON.parse(raw).algorithm,'police-routing-v5');
// Independently captured before beach-layout edits: preserve the v4 snapshot,
// old colliders and deterministic pursuit/transport behavior through v5.
const v4=createV4(),v4Raw=v4.exportSnapshot(),v4Graph=JSON.parse(v4Raw);
assert.equal(v4.worldVersion,'lab3-3ed796feeedb51cfa019fd9a015d691e2f3433cb');
assert.equal(v4Graph.algorithm,'police-routing-v4');assert.equal(v4Graph.colliders.length,14517);
const restoredV4=loadPoliceWorldSnapshotLab(v4Raw,v4.worldVersion),v4Cases:any[]=[];
assert.equal(restoredV4.exportSnapshot(),v4Raw);
for(const e of v4Graph.edges){
 const p=v4Graph.nodes[e.a],q=v4Graph.nodes[e.b];
 if(!p||!q||Math.hypot(p.x-q.x,p.z-q.z)<12)continue;
 const from={x:p.x,z:p.z},to={x:q.x,z:q.z},route=restoredV4.planPursuit(from,to);
 assert.equal(restoredV4.clearVehicle(from,to),v4.clearVehicle(from,to));
 assert.deepEqual(route,v4.planPursuit(from,to));
 if(route)v4Cases.push({from,to,route});if(v4Cases.length===12)break;
}
const v4Station=v4Graph.stations.find((s:any)=>s.enter&&!s.removed);let v4Transport:any=null;
for(const n of v4Graph.nodes.filter((n:any)=>!n.dead&&v4Graph.adj[n.id]?.length).filter((_:any,i:number)=>i%30===0)){
 const from={x:n.x,z:n.z},plan=restoredV4.planTransport(from,v4Station.id);
 if(plan){assert.deepEqual(plan,v4.planTransport(from,v4Station.id));v4Transport={from,plan,verified:restoredV4.verifyTransport(from,v4Station.id,plan)};break;}
}
assert.equal(v4Cases.length,12);assert(v4Transport?.verified);
assert.equal(createHash('sha256').update(JSON.stringify({cases:v4Cases,transport:v4Transport})).digest('hex'),
 'e916c6206ea6ddfadf1641e4788fc2d5c130c6992a6f5d59e485bd6e9593905b');
// The independently captured v3 fingerprints come from the published source
// before bus stops were removed. Its archived routes must keep that geometry.
const v3=createV3(),v3Raw=v3.exportSnapshot(),v3Graph=JSON.parse(v3Raw);
assert.equal(v3.worldVersion,'lab3-6551aaba94b524dbbf44e7ab44b3e1a3f75f9c9c');
assert.equal(v3Graph.algorithm,'police-routing-v3');
assert(v3Graph.colliders.length>v4Graph.colliders.length,'v3 must retain the old bus-stop colliders');
const restoredV3=loadPoliceWorldSnapshotLab(v3Raw,v3.worldVersion),v3Cases:any[]=[];
assert.equal(restoredV3.exportSnapshot(),v3Raw);
for(const e of v3Graph.edges){
 const p=v3Graph.nodes[e.a],q=v3Graph.nodes[e.b];
 if(!p||!q||Math.hypot(p.x-q.x,p.z-q.z)<12)continue;
 const from={x:p.x,z:p.z},to={x:q.x,z:q.z},route=restoredV3.planPursuit(from,to);
 assert.equal(restoredV3.clearVehicle(from,to),v3.clearVehicle(from,to));
 assert.deepEqual(route,v3.planPursuit(from,to));
 if(route)v3Cases.push({from,to,route});if(v3Cases.length===12)break;
}
const v3Station=v3Graph.stations.find((s:any)=>s.enter&&!s.removed);let v3Transport:any=null;
for(const n of v3Graph.nodes.filter((n:any)=>!n.dead&&v3Graph.adj[n.id]?.length).filter((_:any,i:number)=>i%30===0)){
 const from={x:n.x,z:n.z},plan=restoredV3.planTransport(from,v3Station.id);
 if(plan){assert.deepEqual(plan,v3.planTransport(from,v3Station.id));v3Transport={from,plan,verified:restoredV3.verifyTransport(from,v3Station.id,plan)};break;}
}
assert.equal(v3Cases.length,12);assert(v3Transport?.verified);
assert.equal(createHash('sha256').update(JSON.stringify({cases:v3Cases,transport:v3Transport})).digest('hex'),
 'a5fab1df4ff566c97b8e0fcafa437ad84614e96a8d2d53ac2d8d19d9ab9a887e');
// The v2 fixture was independently captured from the unmodified parent commit.
// It preserves the old road graph and demonstrates that loading it does not
// silently reinterpret an archived journey with the new beach geometry.
const v2Raw=gunzipSync(readFileSync('scripts/fixtures/police-world-v2-before-beach.json.gz')).toString();
const v2=createV2(),v2Version='lab3-129cbe446606b9d8348073e66a3e28a1a8fbc5fa';
assert.equal(v2.worldVersion,v2Version);assert.equal(v2.exportSnapshot(),v2Raw);
const restoredV2=loadPoliceWorldSnapshotLab(v2Raw,v2Version),v2Graph=JSON.parse(v2Raw),v2Cases:any[]=[];
assert.equal(JSON.parse(v2Raw).algorithm,'police-routing-v2');
for(const e of v2Graph.edges){
 const p=v2Graph.nodes[e.a],q=v2Graph.nodes[e.b];
 if(!p||!q||Math.hypot(p.x-q.x,p.z-q.z)<12)continue;
 const from={x:p.x,z:p.z},to={x:q.x,z:q.z},route=restoredV2.planPursuit(from,to);
 assert.equal(restoredV2.clearVehicle(from,to),v2.clearVehicle(from,to));
 assert.deepEqual(route,v2.planPursuit(from,to));
 if(route)v2Cases.push({from,to,route});if(v2Cases.length===12)break;
}
const v2Station=v2Graph.stations.find((s:any)=>s.enter&&!s.removed);let v2Transport:any=null;
for(const n of v2Graph.nodes.filter((n:any)=>!n.dead&&v2Graph.adj[n.id]?.length).filter((_:any,i:number)=>i%30===0)){
 const from={x:n.x,z:n.z},plan=restoredV2.planTransport(from,v2Station.id);
 if(plan){assert.deepEqual(plan,v2.planTransport(from,v2Station.id));v2Transport={from,plan,verified:restoredV2.verifyTransport(from,v2Station.id,plan)};break;}
}
assert.equal(v2Cases.length,12);assert(v2Transport?.verified);
assert.equal(createHash('sha256').update(JSON.stringify({cases:v2Cases,transport:v2Transport})).digest('hex'),
 '98703324962cee460ee6ffaeedde4e387cd0b0173abc11dcf6062d7a51fdf0f5');
// The frozen v1 generator produces the same archive as the published v1
// source, and the current loader must retain its original routing semantics.
const legacy=createV1(),oldRaw=legacy.exportSnapshot();
assert.equal(legacy.worldVersion,'lab3-5eebeff5b7a3777c943d24abd3db73c59cb1487b');
assert.notEqual(legacy.worldVersion,a.worldVersion);
assert.equal(JSON.parse(oldRaw).algorithm,'police-routing-v1');
const restoredLegacy=loadPoliceWorldSnapshotLab(oldRaw,legacy.worldVersion);
assert.equal(restoredLegacy.exportSnapshot(),oldRaw);
const oldGraph=JSON.parse(oldRaw),cases:any[]=[];
for(const e of oldGraph.edges){
 const p=oldGraph.nodes[e.a],q=oldGraph.nodes[e.b];
 if(!p||!q||Math.hypot(p.x-q.x,p.z-q.z)<12)continue;
 const from={x:p.x,z:p.z},to={x:q.x,z:q.z};
 assert.equal(restoredLegacy.clearVehicle(from,to),legacy.clearVehicle(from,to));
 const route=legacy.planPursuit(from,to);
 assert.deepEqual(restoredLegacy.planPursuit(from,to),route);
 if(route)cases.push({from,to,route});
 if(cases.length===12)break;
}
assert.equal(cases.length,12,'проверены непустые старые маршруты');
const oldStation=oldGraph.stations.find((s:any)=>s.enter&&!s.removed);
let transport:any=null;
for(const n of oldGraph.nodes.filter((n:any)=>!n.dead&&oldGraph.adj[n.id]?.length).filter((_:any,i:number)=>i%30===0)){
 const from={x:n.x,z:n.z},plan=legacy.planTransport(from,oldStation.id);
 if(plan){
  assert.deepEqual(restoredLegacy.planTransport(from,oldStation.id),plan);
  assert(restoredLegacy.verifyTransport(from,oldStation.id,plan));
  assert(!restoredLegacy.verifyTransport(from,oldStation.id,{...plan,stationId:oldStation.id+1}));
  transport={from,plan,verified:legacy.verifyTransport(from,oldStation.id,plan)};break;
 }
}
assert(transport?.verified,'старый маршрут до участка проверяется после восстановления');
// Fingerprint generated from the unmodified, published v1 source, not from
// the new handler. Protects against accidentally comparing two identical bugs.
assert.equal(createHash('sha256').update(JSON.stringify({cases,transport})).digest('hex'),
 '66db6aa22463a329eab9b4bcf9e0d3d1a90665ac529c4aab9bfe5f0e990f5513');
assert.throws(()=>loadPoliceWorldSnapshotLab(raw+' ',a.worldVersion),/invalid snapshot/);
assert.throws(()=>loadPoliceWorldSnapshotLab(raw,'lab3-'+ '0'.repeat(40)),/invalid snapshot/);
assert.throws(()=>loadPoliceWorldSnapshotLab(raw,'lab2-'+a.worldVersion.slice(5)),/invalid snapshot/,'старая неподписанная версия не принимается');
const incompatible=JSON.parse(raw);incompatible.algorithm='police-routing-v999';const incompatibleRaw=JSON.stringify(incompatible);
const incompatibleId='lab3-'+createHash('sha256').update(incompatibleRaw).digest('hex').slice(0,40);
assert.throws(()=>loadPoliceWorldSnapshotLab(incompatibleRaw,incompatibleId),/invalid snapshot/,'неизвестный алгоритм нельзя молча использовать');
const malformed=JSON.parse(raw);malformed.colliders[0].x1=100000;const bad=JSON.stringify(malformed);
const badVersion='lab3-'+createHash('sha256').update(bad).digest('hex').slice(0,40);
assert.throws(()=>loadPoliceWorldSnapshotLab(bad,badVersion),/invalid snapshot/,'неограниченные коллайдеры не загружаются');
const box=world.colliders.find(v=>v.y0<=0&&v.y1>2&&v.x1-v.x0>1&&v.z1-v.z0>1)!;assert(box);
const inside={x:(box.x0+box.x1)/2,z:(box.z0+box.z1)/2};assert(!a.clearVehicle(inside,inside));assert(!a.clearWalk({...inside,y:0},{...inside,y:0}));
assert.equal(a.planPursuit(inside,inside),null,'нельзя построить путь из здания');
let start:{x:number;z:number}|null=null,target:{x:number;z:number}|null=null;
for(const edge of world.edges){
 const n=world.nodes[edge.a],m=world.nodes[edge.b];if(!n||!m||Math.hypot(n.x-m.x,n.z-m.z)<12)continue;
 const x={x:n.x,z:n.z},z={x:m.x,z:m.z};
 if(a.clearVehicle(x,z)&&a.planPursuit(x,z)){start=x;target=z;break;}
}
assert(start&&target,'есть безопасный отрезок реальной карты');
let now=1000;const chase=createPolicePursuitSimulationLab({clock:()=>now,sessionActive:()=>true,patrolAvailable:()=>true,resolveTarget:()=>({ok:true,actor:'alice',session:'s',active:true,interior:false,inVehicle:false,wanted:3,player:{...target,y:0,updatedAt:now}}),planRoute:(_id:string,x:any,y:any)=>a.planPursuit(x,y),clearSegment:(_id:string,x:any,y:any)=>a.clearVehicle(x,y)});
assert(chase.spawn('patrol',{...start,y:0}).ok);assert(chase.assign('patrol','alice','s').ok);
for(let i=0;i<3;i++){now+=250;assert(chase.step('patrol').ok);}
const after=chase.snapshotFor('alice').patrol;assert(after.active);assert(Math.hypot(after.x-start.x,after.z-start.z)>0);
assert(a.clearVehicle(start,{x:after.x,z:after.z}));
const station=world.buildings.find(v=>v.kind==='police'&&v.enter&&!v.removed)!;assert(station);
let startTrip:{x:number;z:number}|null=null,trip:ReturnType<typeof a.planTransport>=null;
for(const n of world.nodes.filter(n=>!n.dead&&world.adj[n.id]?.length).filter((_,i)=>i%30===0)){
 const plan=a.planTransport(n,station.id);if(plan){startTrip={x:n.x,z:n.z};trip=plan;break;}
}
assert(trip&&startTrip,'есть безопасный маршрут к участку');
assert(a.verifyTransport(startTrip,station.id,trip));assert(restored.verifyTransport(startTrip,station.id,trip),'снимок восстанавливает ту же проверку маршрута');
assert(!a.verifyTransport(startTrip,station.id,{...trip,worldVersion:'lab1-bad'}));
assert(!a.verifyTransport(startTrip,station.id,{...trip,points:trip.points.map((p,i)=>i===1?{...p,x:p.x+1}:p)}));
assert(!a.verifyTransport({...startTrip,x:startTrip.x+10},station.id,trip));
assert(!a.verifyTransport(startTrip,station.id,{...trip,clientFlag:true}));
console.log('✓ серверная карта-лаборатория: единые дороги и коллизии, патруль, версия и проверка маршрута');
