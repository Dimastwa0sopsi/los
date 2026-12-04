'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceCustodyCoordinatorLab}=require('../server/police-custody-coordinator-lab.cjs');
const {createPoliceTransportLedgerLab}=require('../server/police-transport-ledger-lab.cjs');
const {createPoliceTransportMotionLab}=require('../server/police-transport-motion-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'police-integrated-')),file=path.join(dir,'db');let db;
 try{
  db=new Database(file);const accounts=createAccountStore(db);for(const name of ['alice','bob'])assert((await accounts.register(name,'testing-password')).ok);
  let now=10000,arrival=null;const captures=new Map();
  for(const actor of ['alice','bob'])captures.set(actor,{actor,session:`session-${actor}`,wanted:3,active:true,interior:false,inVehicle:false,player:{x:0,y:0,z:0,speed:0,updatedAt:now},patrol:{id:'car1',active:true,hasDriver:true,pursuit:true,sirens:true,x:1,y:0,z:0,speed:0,updatedAt:now}});
  const plan={version:1,routeReady:true,worldVersion:'world-v1',stationId:9,points:[{x:1,z:0},{x:5,z:0}]};
  const setup=d=>{const store=createPoliceTransportLedgerLab(d,createPoliceCustodyStoreLab(d,()=>now),(_a,_p,route)=>route.worldVersion==='world-v1');
   const coordinator=createPoliceCustodyCoordinatorLab({store,clock:()=>now,resolveCapture:a=>captures.get(a),resolveArrival:()=>arrival,planRoute:()=>plan,clearContact:()=>true,sessionActive:()=>true});return {store,coordinator};};
  let {store,coordinator}=setup(db);
  const tick=()=>{for(const c of captures.values()){c.player.updatedAt=now;c.patrol.updatedAt=now;}return ['alice','bob'].map(a=>coordinator.tick(a));};
  tick();for(let i=0;i<2;i++){now+=1000;tick();}now+=1000;const [a,b]=tick();assert.equal(a.state.phase,'transport');assert.equal(b.error,'patrol_busy');assert.equal(store.read('bob').state.phase,'free');
  const custodyId=a.state.custodyId;assert.equal(store.readTrip('alice').patrolId,'car1');
  let motion=createPoliceTransportMotionLab(db,store,()=>true,()=>now);assert.deepEqual(motion.step('alice').position,{x:1,z:0});
  db.close();db=new Database(file);({store,coordinator}=setup(db));motion=createPoliceTransportMotionLab(db,store,()=>true,()=>now);assert.deepEqual(store.readTrip('alice').plan,plan);
  const arriveFrom=(r)=>({actor:'alice',custodyId,stationId:9,active:true,updatedAt:now,patrol:{...r.position,y:0},station:{x:5,y:0,z:0},speed:r.arrived?0:8,routeComplete:r.arrived});
  now+=250;let snapshot=motion.step('alice');arrival=arriveFrom(snapshot);assert.equal(coordinator.tick('alice').state.phase,'transport');
  now+=250;snapshot=motion.step('alice');assert(snapshot.arrived);arrival=arriveFrom(snapshot);
  assert.equal(coordinator.tick('alice').state.phase,'jailed');assert.equal(store.readTrip('alice').state.phase,'jailed');assert(motion.cleanup('alice',custodyId).ok);
  for(let i=0;i<=3;i++){now+=1000;captures.get('bob').player.updatedAt=now;captures.get('bob').patrol.updatedAt=now;coordinator.tick('bob');}
  assert.equal(store.read('bob').state.phase,'transport');
  console.log('✓ координатор и SQLite: два игрока, один патруль, восстановление и освобождение резерва при прибытии');
 }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
