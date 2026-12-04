'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceTransportLedgerLab}=require('../server/police-transport-ledger-lab.cjs');
const {createPoliceTransportMotionLab}=require('../server/police-transport-motion-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'police-motion-')),file=path.join(dir,'db');let db;
 try{
  db=new Database(file);assert((await createAccountStore(db).register('alice','password-for-testing')).ok);
  let now=1000,blocked=false;const setup=d=>{
   const ledger=createPoliceTransportLedgerLab(d,createPoliceCustodyStoreLab(d,()=>now),()=>true);
   return {ledger,motion:createPoliceTransportMotionLab(d,ledger,()=>!blocked,()=>now)};
  };let {ledger,motion}=setup(db);
  const plan={version:1,routeReady:true,worldVersion:'v1',stationId:7,points:[{x:0,z:0},{x:3,z:0},{x:3,z:4}]};
  const c=ledger.capture('alice',7,'car1',plan);assert(c.ok);const id=c.state.custodyId;
  assert.deepEqual(motion.step('alice').position,{x:0,z:0});
  assert.equal(motion.cleanup('alice',id).error,'active_transport');
  now+=250;assert.deepEqual(motion.step('alice').position,{x:2,z:0});
  blocked=true;now+=250;const stop=motion.step('alice');assert(stop.blocked);assert.deepEqual(stop.position,{x:2,z:0});
  blocked=false;now+=10000;const bounded=motion.step('alice');assert.deepEqual(bounded.position,{x:3,z:1},'пропущенный кадр не даёт телепортироваться');
  assert.deepEqual(motion.step('alice').position,{x:3,z:1},'повтор в тот же момент не двигает');
  now--;assert.equal(motion.step('alice').error,'clock_reversed');now++;
  db.close();db=new Database(file);({ledger,motion}=setup(db));now+=250;
  assert.deepEqual(motion.step('alice').position,{x:3,z:3});
  db.exec("CREATE TRIGGER fail_checkpoint BEFORE UPDATE ON police_motion_lab BEGIN SELECT RAISE(ABORT,'checkpoint failed'); END");now+=250;
  assert.throws(()=>motion.step('alice'),/checkpoint failed/);db.exec('DROP TRIGGER fail_checkpoint');
  const arrived=motion.step('alice');assert(arrived.arrived);assert.deepEqual(arrived.position,{x:3,z:4});
  assert(ledger.arrive('alice',id,7).ok);
  assert.equal(motion.step('alice').error,'not_transport');
  // Simulate a crash after arrival but before checkpoint cleanup, then a new arrest.
  const jailed=ledger.read('alice').state;now=jailed.releaseAt;assert(ledger.release('alice',id).ok);
  const next=ledger.capture('alice',7,'car1',plan);assert(next.ok);assert.notEqual(next.state.custodyId,id);
  db.close();db=new Database(file);({ledger,motion}=setup(db));
  db.exec("CREATE TRIGGER fail_new_checkpoint BEFORE INSERT ON police_motion_lab BEGIN SELECT RAISE(ABORT,'new checkpoint failed'); END");
  assert.throws(()=>motion.step('alice'),/new checkpoint failed/);
  assert.equal(db.prepare('SELECT custody_id FROM police_motion_lab WHERE login_key=?').get('alice').custody_id,id,'ошибка новой записи откатывает удаление старой');
  db.exec('DROP TRIGGER fail_new_checkpoint');assert.deepEqual(motion.step('alice').position,{x:0,z:0});
  assert.equal(motion.cleanup('alice',id).error,'not_found');assert.equal(motion.cleanup('alice',next.state.custodyId).error,'active_transport');
  console.log('✓ серверный прототип движения: маршрут, препятствие, предел шага, перезапуск и откат');
 }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
