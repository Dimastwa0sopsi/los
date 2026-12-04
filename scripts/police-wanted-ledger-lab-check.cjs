'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceWantedLedgerLab}=require('../server/police-wanted-ledger-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'police-wanted-')),file=path.join(dir,'db');let db;
 try{
  db=new Database(file);let accounts=createAccountStore(db);for(const a of ['alice','bob']){assert((await accounts.register(a,'password-for-testing')).ok);assert(accounts.save(a,{money:50,wanted:0},0).ok);}
  let now=1000,verified=false;const setup=d=>{const custody=createPoliceCustodyStoreLab(d,()=>now);return {custody,wanted:createPoliceWantedLedgerLab(d,custody,()=>verified)};};let {custody,wanted}=setup(db);
  assert.equal(wanted.record('ALICE','crime-event-00000001','armed_robbery').error,'invalid');
  assert.equal(wanted.record('alice','crime-event-00000001','unknown').error,'invalid');
  assert.equal(wanted.record('alice','crime-event-00000001','armed_robbery').error,'unverified');assert.equal(wanted.read('alice').stars,0);
  verified=true;db.exec("CREATE TRIGGER fail_crime_receipt BEFORE INSERT ON police_crime_receipts_lab BEGIN SELECT RAISE(ABORT,'receipt failed'); END");
  assert.throws(()=>wanted.record('alice','crime-event-00000001','police_vehicle_theft'),/receipt failed/);assert.equal(wanted.read('alice').stars,0);db.exec('DROP TRIGGER fail_crime_receipt');
  const a=wanted.record('alice','crime-event-00000001','police_vehicle_theft');assert.equal(a.after,2);
  assert(wanted.record('alice','crime-event-00000001','police_vehicle_theft').replay);assert.equal(wanted.record('bob','crime-event-00000001','police_vehicle_theft').error,'event_reused');
  assert.equal(wanted.record('alice','crime-event-00000002','armed_robbery').after,3);
  assert.equal(wanted.record('alice','crime-event-00000003','armed_robbery').after,3);
  db.close();db=new Database(file);accounts=createAccountStore(db);({custody,wanted}=setup(db));assert.equal(wanted.read('alice').stars,3);
  assert(accounts.save('alice',{money:50,wanted:0},1).ok);assert.equal(wanted.read('alice').stars,3,'клиентский снимок не меняет лабораторный розыск');
  const c=custody.capture('alice',9).state;assert.equal(wanted.record('alice','crime-event-00000004','armed_robbery').error,'detained');
  db.exec("CREATE TRIGGER fail_clear_receipt BEFORE INSERT ON police_wanted_clear_lab BEGIN SELECT RAISE(ABORT,'clear failed'); END");
  assert.throws(()=>wanted.clearAfterCapture('alice',c.custodyId),/clear failed/);assert.equal(wanted.read('alice').stars,3);db.exec('DROP TRIGGER fail_clear_receipt');
  const clear=wanted.clearAfterCapture('alice',c.custodyId);assert(clear.ok);assert.equal(wanted.read('alice').stars,0);assert(wanted.clearAfterCapture('alice',c.custodyId).replay);
  assert.equal(wanted.clearAfterCapture('bob',c.custodyId).error,'invalid');
  now+=1000;custody.arrive('alice',c.custodyId,9);now+=60000;custody.release('alice',c.custodyId);
  assert.equal(wanted.record('alice','crime-event-00000004','armed_robbery').after,1);
  assert(wanted.clearAfterCapture('alice',c.custodyId).replay);assert.equal(wanted.read('alice').stars,1,'повтор старого ареста не очищает новый розыск');
  assert(wanted.record('alice','crime-event-00000001','police_vehicle_theft').replay);assert.equal(wanted.read('alice').stars,1,'старая квитанция не заменяет текущее состояние');
  console.log('✓ лаборатория розыска: доверенное событие, ревизии, повторы, отдельный сейв и очистка после ареста');
 }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
