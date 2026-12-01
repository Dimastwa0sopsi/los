'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createTrunkAccessLab,MAX_AGE_MS}=require('../server/trunk-access-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'trunk-access-'));let db;
 try{
  db=new Database(path.join(dir,'db'));const accounts=createAccountStore(db);
  assert((await accounts.register('alice','password-for-testing')).ok);
  assert(accounts.save('alice',{money:500,inventory:{water:10},vehicles:[{uid:'car1',type:'sedan',trunk:{}}]},0).ok);
  const now=10000;let context;
  const reset=()=>context={player:{actor:'alice',active:true,interior:'',inVehicle:false,x:0,y:0,z:-3,updatedAt:now},vehicle:{owner:'alice',uid:'car1',type:'sedan',listed:false,lidPresent:true,x:0,y:0,z:0,heading:0,speed:0,updatedAt:now,open:true,openedAt:8000}};
  const lab=createTrunkAccessLab(db,accounts,new Set(['water']),new Map([['sedan',{length:4.4,openMs:1150}]]),()=>context,()=>now);
  const req='trunk-access-request-0001',attempt=()=>lab.transfer('alice',1,req,'car1','water',3,'put');
  const check=(patch,err)=>{reset();patch(context);assert.equal(attempt().error,err);};
  check(c=>c.vehicle.owner='bob','not_owned');
  check(c=>c.player.actor='bob','not_owned');
  check(c=>c.player.updatedAt=now-MAX_AGE_MS-1,'stale');
  check(c=>c.vehicle.updatedAt=now+1,'stale');
  check(c=>c.player.interior='home','unavailable');
  check(c=>c.player.inVehicle=true,'unavailable');
  check(c=>c.player.active=false,'unavailable');
  check(c=>c.vehicle.listed=true,'unavailable');
  check(c=>c.vehicle.lidPresent=false,'unavailable');
  check(c=>c.vehicle.type='moto','vehicle');
  check(c=>c.vehicle.speed=.3,'moving');
  check(c=>c.vehicle.open=false,'closed');
  check(c=>c.vehicle.openedAt=now-1149,'closed');
  check(c=>c.player.y=2,'too_far');
  check(c=>c.player.z=3,'too_far');
  check(c=>c.vehicle.heading=NaN,'invalid');
  assert.equal((await accounts.login('alice','password-for-testing')).state.inventory.water,10,'отказы не перемещают предметы');
  reset();
  assert.deepEqual(lab.inspect('alice','car1'),{ok:true,uid:'car1',trunk:{},count:0});
  context.vehicle.owner='bob';assert.equal(lab.inspect('alice','car1').error,'not_owned');
  reset();context.player.z=30;assert.equal(lab.inspect('alice','car1').error,'too_far');
  reset();context.vehicle.open=false;assert.equal(lab.inspect('alice','car1').error,'closed');
  assert.equal(lab.inspect('ALICE','car1').error,'invalid_actor');
  reset();
  db.exec("CREATE TRIGGER fail_trunk_receipt BEFORE INSERT ON trunk_receipts_lab BEGIN SELECT RAISE(ABORT,'receipt failed'); END");
  assert.throws(attempt,/receipt failed/);assert.equal((await accounts.login('alice','password-for-testing')).state.inventory.water,10);
  db.exec('DROP TRIGGER fail_trunk_receipt');
  const result=attempt();assert(result.ok);assert.equal(result.state.inventory.water,7);assert.equal(result.state.vehicles[0].trunk.water,3);
  assert(attempt().replay);
  // The player can recover a lost response even if no longer near the car.
  context.player.z=50;assert.equal(attempt().error,'too_far');
  assert.equal(lab.recover('alice',1,req,'car1','water',3,'put').outcome,'committed');
  const canceled=lab.recover('alice',2,'trunk-access-request-0002','car1','water',1,'put');assert.equal(canceled.outcome,'cancelled');
  reset();assert.equal(lab.transfer('alice',2,'trunk-access-request-0002','car1','water',1,'put').error,'cancelled');
  // Test rotated rear and the height check on a bridge.
  reset();context.vehicle.heading=Math.PI/2;context.player.x=-3;context.player.z=0;
  assert(lab.transfer('alice',2,'trunk-access-request-0003','car1','water',1,'put').ok);
  context.player.y=3;assert.equal(lab.transfer('alice',3,'trunk-access-request-0004','car1','water',1,'put').error,'too_far');
  assert.equal(lab.transfer('ALICE',3,'trunk-access-request-0004','car1','water',1,'put').error,'invalid_actor');
  console.log('✓ лаборатория доступа: владелец, положение сзади, высота, остановка, крышка, свежесть и восстановление');
 }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
