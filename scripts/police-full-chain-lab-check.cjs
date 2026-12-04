'use strict';
/* End-to-end laboratory harness only. Patrol spawn, second crime, collision
 * and vehicle exit are trusted test fixtures, not live game simulation. */
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceTransportLedgerLab}=require('../server/police-transport-ledger-lab.cjs');
const {createPoliceTransportMotionLab}=require('../server/police-transport-motion-lab.cjs');
const {createPoliceVehicleTheftLab}=require('../server/police-vehicle-theft-lab.cjs');
const {createPoliceRobberyLab}=require('../server/police-robbery-lab.cjs');
const {createPoliceCaptureTransactionLab}=require('../server/police-capture-transaction-lab.cjs');
const {createPoliceCustodyCoordinatorLab}=require('../server/police-custody-coordinator-lab.cjs');
const {createPoliceWalkSimulationLab}=require('../server/police-walk-simulation-lab.cjs');
const {createPolicePursuitSimulationLab}=require('../server/police-pursuit-simulation-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'police-full-chain-')),file=path.join(dir,'game.db');let db;
 try{
  db=new Database(file);const accounts=createAccountStore(db);assert((await accounts.register('alice','testing-password')).ok);
  let now=10000,session='session-one',contact=true,arrival=null,aiming=false;const clock=()=>now;
  const plan={version:1,routeReady:true,worldVersion:'world-v1',stationId:9,points:[{x:5,z:0},{x:9,z:0}]};
  const setup=d=>{
   const base=createPoliceCustodyStoreLab(d,clock);
   const transport=createPoliceTransportLedgerLab(d,base,(_a,_p,route)=>route.worldVersion==='world-v1');
   const walk=createPoliceWalkSimulationLab({clock,spawnFor:()=>({x:1,y:0,z:0}),sessionActive:(a,s)=>a==='alice'&&s===session,canMove:a=>base.read(a).state?.phase==='free',clearSegment:()=>true});
   const theft=createPoliceVehicleTheftLab({db:d,custody:base,clock,resolvePlayer:a=>walk.snapshot(a),sessionActive:(a,s)=>a==='alice'&&s===session,clearContact:()=>contact});
   // The threat facts remain fixtures: no trusted cashier/interior/aim exists in live.
   const robbery=createPoliceRobberyLab({db:d,custody:base,clock,sessionActive:(a,s)=>a==='alice'&&s===session,resolveThreat:(a,s,store)=>({actor:a,session:s,storeId:store,cashierActive:true,sameInterior:true,firearmOwned:true,aimed:aiming,lineOfSight:true,distance:3,updatedAt:now})});
   const secured=createPoliceCaptureTransactionLab(d,transport,theft.wanted);
   const motion=createPoliceTransportMotionLab(d,transport,()=>true,clock);
   const pursuit=createPolicePursuitSimulationLab({clock,sessionActive:(a,s)=>a==='alice'&&s===session,patrolAvailable:id=>!d.prepare('SELECT 1 FROM police_transport_lab WHERE patrol_id=?').get(id),planRoute:(_id,from,to)=>[from,to],clearSegment:()=>true,resolveTarget:a=>{
    const p=walk.snapshot(a),w=theft.wanted.read(a);return p.ok&&w.ok?{...p,wanted:w.stars}:null;
   }});
   const coordinator=createPoliceCustodyCoordinatorLab({store:secured,clock,sessionActive:(a,s)=>a==='alice'&&s===session,clearContact:()=>contact,planRoute:()=>plan,resolveArrival:()=>arrival,resolveCapture:a=>{
    const p=walk.snapshot(a),w=theft.wanted.read(a),chase=pursuit.snapshotFor(a);if(!p.ok||!w.ok||!chase.ok||chase.session!==p.session)return null;
    return {...p,wanted:w.stars,patrol:chase.patrol};
   }});
   return {base,transport,walk,theft,robbery,secured,motion,pursuit,coordinator};
  };
  let s=setup(db);assert(s.walk.attach('alice',session).ok);assert(s.theft.spawn('patrol-theft',{x:0,y:0,z:0}).ok);
  assert(s.pursuit.spawn('patrol-pursuit',{x:11,y:0,z:0}).ok);assert(s.pursuit.assign('patrol-pursuit','alice',session).ok);
  assert.equal(s.theft.steal('alice',session,'full-chain-request-001','patrol-theft').after,2);
  // The theft prototype has no real vehicle exit. The fixture leaves the
  // player on foot; this is not evidence that vehicle transitions work.
  const tick=()=>{now+=250;s.walk.step('alice');s.pursuit.step('patrol-pursuit');return s.coordinator.tick('alice');};
  for(let i=0;i<20;i++)tick();assert.equal(s.base.read('alice').state.phase,'free');
  assert.equal(s.robbery.tick('alice',session,'shop1').committed,false);aiming=true;
  for(let i=0;i<8;i++){tick();assert.equal(s.robbery.tick('alice',session,'shop1').committed,false);}
  tick();assert.equal(s.robbery.tick('alice',session,'shop1').stars,3);
  for(let i=0;i<8;i++)tick();assert.equal(s.pursuit.snapshotFor('alice').patrol.x,5);contact=false;tick();contact=true;
  for(let i=0;i<12;i++)assert.equal(tick().state.phase,'free');
  const captured=tick();assert.equal(captured.state.phase,'transport');const custodyId=captured.state.custodyId;
  assert.equal(s.theft.wanted.read('alice').stars,0);assert.equal(s.transport.readTrip('alice').patrolId,'patrol-pursuit');
  assert.equal(s.walk.submit('alice',session,{seq:0,x:1,z:0}).error,'unavailable');
  assert.equal(s.motion.step('alice').position.x,5);
  // Process and session replacement during transport retain the persisted trip.
  db.close();db=new Database(file);session='session-two';s=setup(db);
  assert.equal(s.base.read('alice').state.custodyId,custodyId);assert.equal(s.theft.wanted.read('alice').stars,0);
  assert.equal(s.walk.attach('alice',session).error,'unavailable');
  const recovered=s.theft.recover('alice',session,'full-chain-request-001','patrol-theft');assert.equal(recovered.outcome,'committed');assert.equal(recovered.after,2);assert.equal(recovered.current.stars,0);
  now+=250;let moved=s.motion.step('alice');assert.equal(moved.position.x,7);
  arrival={actor:'alice',custodyId,stationId:9,active:true,updatedAt:now,patrol:{...moved.position,y:0},station:{x:9,y:0,z:0},speed:0,routeComplete:false};
  assert.equal(s.coordinator.tick('alice').state.phase,'transport');
  now+=250;moved=s.motion.step('alice');assert(moved.arrived);arrival={...arrival,updatedAt:now,patrol:{...moved.position,y:0},routeComplete:true};
  const jailed=s.coordinator.tick('alice');assert.equal(jailed.state.phase,'jailed');assert.equal(jailed.state.releaseAt-jailed.state.arrivedAt,60000);
  assert(s.motion.cleanup('alice',custodyId).ok);
  db.close();db=new Database(file);s=setup(db);assert.equal(s.base.read('alice').state.phase,'jailed');
  now=jailed.state.releaseAt-1;assert.equal(s.coordinator.tick('alice').state.phase,'jailed');assert.equal(s.walk.attach('alice',session).error,'unavailable');
  now++;assert.equal(s.coordinator.tick('alice').state.phase,'free');assert(s.walk.attach('alice',session).ok);
  assert.equal(s.theft.wanted.read('alice').stars,0);
  console.log('✓ полная лабораторная цепочка: угон, имитация второго преступления, контакт, арест, доставка, перезапуск и срок');
 }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
