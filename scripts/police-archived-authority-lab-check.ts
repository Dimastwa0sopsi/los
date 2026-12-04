import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {createPoliceWorldLab} from '../server/police-world-lab';
import {createPoliceWorldArchiveLab} from '../server/police-world-archive-lab';
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceTransportOriginLab}=require('../server/police-transport-origin-lab.cjs');
const {createPoliceArchivedCaptureLab}=require('../server/police-archived-capture-lab.cjs');
const {createPoliceWantedLedgerLab}=require('../server/police-wanted-ledger-lab.cjs');
const {createPoliceCaptureTransactionLab}=require('../server/police-capture-transaction-lab.cjs');
const {createPoliceCustodyCoordinatorLab}=require('../server/police-custody-coordinator-lab.cjs');
(async()=>{const db=new Database(':memory:');try{
 assert((await createAccountStore(db).register('alice','testing-password')).ok);
 const L=generateLayout(),world=createPoliceWorldLab(),station=L.buildings.find(b=>b.kind==='police'&&b.enter&&!b.removed)!;assert(station);
 let start:{x:number;z:number}|undefined,plan:ReturnType<typeof world.planTransport>=null;
 for(const n of L.nodes.filter(n=>!n.dead&&L.adj[n.id]?.length).filter((_,i)=>i%30===0)){const p=world.planTransport(n,station.id);if(p&&world.clearWalk({x:n.x,y:0,z:n.z},{x:n.x,y:0,z:n.z})){start={x:n.x,z:n.z};plan=p;break;}}
 assert(start&&plan);const origin=start;let now=1000,contact=true;const clock=()=>now;
 const base=createPoliceCustodyStoreLab(db,clock);
 const ledger=createPoliceTransportOriginLab({db,custody:base,world,clock,resolvePatrol:()=>({id:'patrol1',...origin,active:true,hasDriver:true,pursuit:true,sirens:true,speed:0,updatedAt:now})});
 const archive=createPoliceWorldArchiveLab(db),archived=createPoliceArchivedCaptureLab({db,store:ledger,archive,world});
 // The crime verifier is intentionally a trusted test fixture, not live evidence.
 const wanted=createPoliceWantedLedgerLab(db,base,()=>true),secured=createPoliceCaptureTransactionLab(db,archived,wanted);
 const coordinator=createPoliceCustodyCoordinatorLab({store:secured,clock,sessionActive:()=>true,clearContact:()=>contact,planRoute:()=>plan,resolveArrival:()=>null,resolveCapture:()=>({actor:'alice',session:'test-session',wanted:wanted.read('alice').stars,active:true,interior:false,inVehicle:false,player:{...origin,y:0,speed:0,updatedAt:now},patrol:{id:'patrol1',...origin,y:0,active:true,hasDriver:true,pursuit:true,sirens:true,speed:0,updatedAt:now}})});
 assert(wanted.record('alice','test-crime-theft-0001','police_vehicle_theft').ok);
 const tick=()=>{const r=coordinator.tick('alice');now+=1000;return r;};
 for(let i=0;i<6;i++)tick();assert.equal(base.read('alice').state.phase,'free');assert.equal(db.prepare('SELECT count(*) n FROM police_world_archive_lab').get().n,0);
 assert(wanted.record('alice','test-crime-robbery-01','armed_robbery').ok);
 contact=false;tick();contact=true;
 for(let i=0;i<3;i++)tick();
 db.exec("CREATE TRIGGER fail_clear BEFORE INSERT ON police_wanted_clear_lab BEGIN SELECT RAISE(ABORT,'clear failed'); END");
 assert.throws(()=>tick(),/clear failed/);assert.equal(base.read('alice').state.phase,'free');assert.equal(wanted.read('alice').stars,3);
 for(const table of ['police_world_archive_lab','police_transport_lab','police_transport_origin_lab','police_motion_lab'])assert.equal(db.prepare(`SELECT count(*) n FROM ${table}`).get().n,0,`${table} откатывается`);
 db.exec('DROP TRIGGER fail_clear'); // The coordinator must reset hold on failure without manual intervention.
 for(let i=0;i<3;i++)assert.equal(tick().state.phase,'free');const held=tick();assert.equal(held.state.phase,'transport');
 assert.equal(wanted.read('alice').stars,0);assert(archive.load(world.worldVersion).ok);assert.equal(ledger.readTrip('alice').state.custodyId,held.state.custodyId);
 assert.equal(db.prepare('SELECT custody_id FROM police_motion_lab WHERE login_key=?').get('alice').custody_id,held.state.custodyId);
 console.log('✓ архив, удержание, розыск и задержание: единый откат и контрольная точка');
}finally{db.close();}})().catch((e:unknown)=>{console.error(e);process.exitCode=1;});
