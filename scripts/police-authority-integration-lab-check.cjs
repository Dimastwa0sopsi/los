'use strict';
/* Full isolated chain with simulated server-owned snapshots; not live. */
const assert=require('node:assert/strict'),Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceTransportLedgerLab}=require('../server/police-transport-ledger-lab.cjs');
const {createPoliceWantedLedgerLab}=require('../server/police-wanted-ledger-lab.cjs');
const {createPoliceCaptureTransactionLab}=require('../server/police-capture-transaction-lab.cjs');
const {createPoliceCustodyCoordinatorLab}=require('../server/police-custody-coordinator-lab.cjs');
const {createPoliceWalkSimulationLab}=require('../server/police-walk-simulation-lab.cjs');
(async()=>{
 const db=new Database(':memory:');try{
  const accounts=createAccountStore(db);assert((await accounts.register('alice','testing-password')).ok);assert(accounts.save('alice',{money:50,wanted:3},0).ok);
  let now=10000,verified=false,active=true;
  const clock=()=>now,base=createPoliceCustodyStoreLab(db,clock);
  const transport=createPoliceTransportLedgerLab(db,base,()=>true);
  const wanted=createPoliceWantedLedgerLab(db,transport,()=>verified);
  const secured=createPoliceCaptureTransactionLab(db,transport,wanted);
  const walk=createPoliceWalkSimulationLab({clock,spawnFor:()=>({x:0,y:0,z:0}),clearSegment:()=>true,sessionActive:(a,s)=>active&&a==='alice'&&s==='session-1',canMove:a=>{const c=secured.read(a);return c.ok&&c.state.phase==='free';}});
  assert(walk.attach('alice','session-1').ok);
  const plan={version:1,routeReady:true,worldVersion:'world1',stationId:9,points:[{x:1,z:0},{x:5,z:0}]};
  const coordinator=createPoliceCustodyCoordinatorLab({store:secured,clock,sessionActive:()=>active,clearContact:()=>true,planRoute:()=>plan,resolveArrival:()=>null,resolveCapture:actor=>{
   const w=walk.snapshot(actor),stars=wanted.read(actor);if(!w.ok||!stars.ok)return null;
   return {...w,wanted:stars.stars,patrol:{id:'police-1',active:true,hasDriver:true,pursuit:true,sirens:true,x:1,y:0,z:0,speed:0,updatedAt:now}};
  }});
  const tick=()=>{now+=250;walk.step('alice');return coordinator.tick('alice');};
  for(let i=0;i<20;i++)tick();assert.equal(secured.read('alice').state.phase,'free','три звезды в клиентском сейве не являются доказательством');
  assert.equal(wanted.record('alice','crime-event-00000001','police_vehicle_theft').error,'unverified');verified=true;
  assert(wanted.record('alice','crime-event-00000001','police_vehicle_theft').ok);for(let i=0;i<20;i++)tick();assert.equal(secured.read('alice').state.phase,'free','две звезды не дают арест');
  assert(wanted.record('alice','crime-event-00000002','armed_robbery').ok);
  // Walking speed prevents the hold from starting.
  for(let i=0;i<20;i++){assert(walk.submit('alice','session-1',{seq:i,x:0,z:.5}).ok);tick();}
  assert.equal(secured.read('alice').state.phase,'free');
  assert(walk.submit('alice','session-1',{seq:20,x:0,z:0}).ok);
  for(let i=0;i<12;i++)tick();
  db.exec("CREATE TRIGGER fail_wanted_clear BEFORE INSERT ON police_wanted_clear_lab BEGIN SELECT RAISE(ABORT,'clear failed'); END");
  assert.throws(()=>tick(),/clear failed/);assert.equal(secured.read('alice').state.phase,'free');assert.equal(wanted.read('alice').stars,3);assert.equal(db.prepare('SELECT count(*) n FROM police_transport_lab').get().n,0);
  db.exec('DROP TRIGGER fail_wanted_clear');for(let i=0;i<12;i++)assert.equal(tick().state.phase,'free');const arrested=tick();assert.equal(arrested.state.phase,'transport');assert.equal(wanted.read('alice').stars,0);assert.equal(transport.readTrip('alice').patrolId,'police-1');
  assert.equal(walk.submit('alice','session-1',{seq:21,x:1,z:0}).error,'unavailable');
  const before=walk.snapshot('alice').player;tick();const after=walk.snapshot('alice').player;assert.deepEqual({x:after.x,z:after.z},{x:before.x,z:before.z});
  assert(accounts.save('alice',{money:50,wanted:3,soloCustody:{phase:'free'}},1).ok);assert.equal(secured.read('alice').state.phase,'transport');assert.equal(wanted.read('alice').stars,0);
  console.log('✓ лабораторная связка: серверные управление и розыск, арест, атомарный откат и блокировка движения');
 }finally{db.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
