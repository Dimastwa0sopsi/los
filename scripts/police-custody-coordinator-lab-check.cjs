'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab,SENTENCE_MS}=require('../server/police-custody-store-lab.cjs');
const {createPoliceCustodyCoordinatorLab}=require('../server/police-custody-coordinator-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'police-coordinator-')),file=path.join(dir,'db');let db;
 try {
  db=new Database(file);const accounts=createAccountStore(db);assert((await accounts.register('alice','password-for-testing')).ok);
  let now=10000,blocked=false,route=true,session=true,arrival=null;
  let capture={actor:'alice',session:'session-a',wanted:3,active:true,interior:false,inVehicle:false,player:{x:0,y:0,z:0,speed:0,updatedAt:now},patrol:{id:'patrol-1',active:true,hasDriver:true,pursuit:true,sirens:true,x:2,y:0,z:0,speed:0,updatedAt:now}};
  const clock=()=>now,store=createPoliceCustodyStoreLab(db,clock);
  const make=()=>createPoliceCustodyCoordinatorLab({store,clock,resolveCapture:()=>capture,resolveArrival:()=>arrival,planRoute:()=>route?{stationId:12,routeReady:true}:null,clearContact:()=>!blocked,sessionActive:()=>session});
  let coord=make();
  const tick=(advance=0)=>{now+=advance;capture.player.updatedAt=now;capture.patrol.updatedAt=now;return coord.tick('alice');};
  assert.equal(coord.tick('ALICE').error,'invalid_actor');
  tick();tick(1000);tick(1000);assert.equal(tick(999).state.phase,'free');
  blocked=true;assert.equal(tick(1).state.phase,'free');blocked=false;
  tick(1);tick(1000);session=false;tick(1000);session=true;
  tick(1);tick(1000);capture.patrol.id='patrol-2';tick(1000);tick(1000);assert.equal(tick(1000).state.phase,'free');
  // A long gap must not count as continuous observation.
  tick(1001);tick(1000);tick(1000);assert.equal(tick(999).state.phase,'free');
  route=false;assert.equal(tick(1).error,'no_route');route=true;
  tick(1);tick(1000);tick(1000);coord=make(); // restart forgets uncommitted hold
  assert.equal(tick(1000).state.phase,'free');tick(1000);tick(1000);
  db.exec("CREATE TRIGGER fail_capture BEFORE INSERT ON police_custody_lab BEGIN SELECT RAISE(ABORT,'failed'); END");
  assert.throws(()=>tick(1000),/failed/);assert.equal(store.read('alice').state.phase,'free');
  db.exec('DROP TRIGGER fail_capture');
  assert.equal(tick(1).state.phase,'free','после ошибки записи удержание начинается заново');tick(1000);tick(1000);
  const captured=tick(1000);assert.equal(captured.state.phase,'transport');const id=captured.state.custodyId;
  assert.equal(coord.tick('alice').state.custodyId,id);
  arrival={actor:'alice',custodyId:id,stationId:12,active:true,updatedAt:now,patrol:{x:0,y:0,z:0},station:{x:0,y:0,z:0},speed:0,routeComplete:true};
  arrival.stationId=13;assert.equal(coord.tick('alice').state.phase,'transport');arrival.stationId=12;
  arrival.routeComplete=false;assert.equal(coord.tick('alice').state.phase,'transport');arrival.routeComplete=true;
  arrival.patrol.y=5;assert.equal(coord.tick('alice').state.phase,'transport');arrival.patrol.y=0;
  arrival.patrol.x=9;assert.equal(coord.tick('alice').state.phase,'transport');arrival.patrol.x=0;
  arrival.updatedAt=now-501;assert.equal(coord.tick('alice').state.phase,'transport');arrival.updatedAt=now;
  db.exec("CREATE TRIGGER fail_arrival BEFORE UPDATE ON police_custody_lab BEGIN SELECT RAISE(ABORT,'arrival failed'); END");
  assert.throws(()=>coord.tick('alice'),/arrival failed/);assert.equal(store.read('alice').state.phase,'transport');db.exec('DROP TRIGGER fail_arrival');
  const jailed=coord.tick('alice');assert.equal(jailed.state.phase,'jailed');assert.equal(jailed.state.releaseAt,now+SENTENCE_MS);
  now+=SENTENCE_MS-1;coord=make();assert.equal(coord.tick('alice').state.phase,'jailed');
  now++;assert.equal(coord.tick('alice').state.phase,'free');assert.equal(store.read('alice').state.phase,'free');
  // Invalid and stale evidence never accumulates a hold.
  for(const change of [c=>c.wanted=2,c=>c.active=false,c=>c.interior=true,c=>c.inVehicle=true,c=>delete c.inVehicle,c=>c.player.speed=1.5,c=>c.patrol.speed=3,c=>c.patrol.hasDriver=false,c=>c.patrol.sirens=false,c=>c.patrol.pursuit=false,c=>c.player.y=5,c=>c.patrol.x=8]){
   const saved=structuredClone(capture);change(capture);tick(1000);capture=saved;assert.equal(store.read('alice').state.phase,'free');
  }
  capture.player.updatedAt=now-501;capture.patrol.updatedAt=now;assert.equal(coord.tick('alice').state.phase,'free');
  console.log('✓ лаборатория задержания: непрерывный контакт, маршрут, прибытие, таймер, перезапуск и сбои записи');
 }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
