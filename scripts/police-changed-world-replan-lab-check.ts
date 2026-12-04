import {strict as assert} from 'node:assert';
import {planPoliceTransportLab} from '../src/game/policeTransportRouteLab';
import {clearPoliceVehicleSegmentLab} from '../src/game/policeVehicleCollisionLab';
import {Collision} from '../src/game/collision';
import type {WorldLayout} from '../src/game/worldgen';
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceTransportOriginLab}=require('../server/police-transport-origin-lab.cjs');
const {createPoliceTransportMotionLab}=require('../server/police-transport-motion-lab.cjs');
const {createPoliceTransportReplanLab}=require('../server/police-transport-replan-lab.cjs');
(async()=>{const db=new Database(':memory:');try{
 assert((await createAccountStore(db).register('alice','testing-password')).ok);let now=1000;
 const nodes=[{id:0,x:0,z:0},{id:1,x:10,z:0},{id:2,x:10,z:10},{id:3,x:20,z:10},{id:4,x:20,z:0}];
 const edges=[{id:0,a:0,b:1,w:8},{id:1,a:1,b:4,w:8},{id:2,a:1,b:2,w:8},{id:3,a:2,b:3,w:8},{id:4,a:3,b:4,w:8}];
 const buildings=[{id:7,kind:'police',enter:true,door:{x:20,z:0}}];
 const oldLayout={nodes,edges,buildings,adj:[[{n:1,e:0}],[{n:0,e:0},{n:4,e:1}],[{n:3,e:3}],[{n:2,e:3},{n:4,e:4}],[{n:1,e:1},{n:3,e:4}]]} as unknown as WorldLayout;
 const newLayout={...oldLayout,adj:[[{n:1,e:0}],[{n:0,e:0},{n:2,e:2}],[{n:1,e:2},{n:3,e:3}],[{n:2,e:3},{n:4,e:4}],[{n:3,e:4}]]} as WorldLayout;
 const buildWorld=(layout:WorldLayout,version:string,collision:Collision)=>{
  const clear=(a:{x:number;z:number},b:{x:number;z:number})=>clearPoliceVehicleSegmentLab(collision,a,b,0,2,1,1.5);
  const plan=(a:{x:number;z:number},station:number)=>planPoliceTransportLab(layout,a,station,version,clear);
  return {worldVersion:version,clearVehicle:clear,planTransport:plan,verifyTransport:(a:any,station:number,claim:any)=>JSON.stringify(plan(a,station))===JSON.stringify(claim)};
 };
 const old=buildWorld(oldLayout,'map-old',new Collision([]));
 const next=buildWorld(newLayout,'map-new',new Collision([{x0:14,x1:16,z0:-2,z1:2,y0:0,y1:3}]));
 const custody=createPoliceCustodyStoreLab(db,()=>now);
 const ledgerFor=(world:any)=>createPoliceTransportOriginLab({db,custody,world,clock:()=>now,resolvePatrol:()=>({id:'car',x:0,z:0,active:true,hasDriver:true,pursuit:true,sirens:true,speed:0,updatedAt:now})});
 let ledger=ledgerFor(old),motion=createPoliceTransportMotionLab(db,ledger,()=>true,()=>now);
 const original=old.planTransport({x:0,z:0},7);assert(original);assert(original.points.some(p=>p.x===20&&p.z===0));
 const captured=ledger.capture('alice',7,'car',original);assert(captured.ok);now+=250;const checkpoint=motion.step('alice');assert.equal(checkpoint.position.x,2);
 assert(!next.clearVehicle({x:10,z:0},{x:20,z:0}),'новая стена пересекает старую дорогу');
 const replan=createPoliceTransportReplanLab({db,custody,currentWorld:next,oldWorldFor:(v:string)=>v==='map-old'?old:null,clock:()=>now});
 assert(replan.replan('alice',captured.state.custodyId).ok);
 ledger=ledgerFor(next);motion=createPoliceTransportMotionLab(db,ledger,(_a:string,_p:string,a:any,b:any)=>next.clearVehicle(a,b),()=>now);
 const trip=ledger.readTrip('alice');assert(trip.ok);assert.equal(trip.plan.worldVersion,'map-new');assert.deepEqual(trip.plan.points[0],checkpoint.position);assert(trip.plan.points.some((p:any)=>p.z===10),'новый маршрут обходит перекрытую дорогу');
 let result;for(let i=0;i<40;i++){now+=250;result=motion.step('alice');assert(result.ok&&!result.blocked);if(result.arrived)break;}
 assert(result?.arrived,'патруль прошёл новый маршрут до конца');assert.equal(custody.read('alice').state.phase,'transport');
 console.log('✓ перестроение между разными картами: перекрытая дорога, объезд и сохранённая позиция');
}finally{db.close();}})().catch((e:unknown)=>{console.error(e);process.exitCode=1;});
