'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab,SENTENCE_MS}=require('../server/police-custody-store-lab.cjs');
const {createPoliceTransportLedgerLab}=require('../server/police-transport-ledger-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'police-transport-')),file=path.join(dir,'db');let db,db2;
 try {
  db=new Database(file);const accounts=createAccountStore(db);for(const actor of ['alice','bob'])assert((await accounts.register(actor,'password-for-testing')).ok);
  let now=5000;const clock=()=>now;let good=true;const verify=(_actor,_patrol,p)=>good && p.worldVersion==='map-v1';
  const setup=d=>createPoliceTransportLedgerLab(d,createPoliceCustodyStoreLab(d,clock),verify);
  let ledger=setup(db),route={version:1,routeReady:true,worldVersion:'map-v1',stationId:7,points:[{x:1,z:2},{x:4,z:6}]};
  assert.equal(ledger.capture('alice',7,'car-a',{...route,points:[]}).error,'invalid');
  good=false;assert.equal(ledger.capture('alice',7,'car-a',route).error,'invalid_route');good=true;
  db.exec("CREATE TRIGGER fail_reservation BEFORE INSERT ON police_transport_lab BEGIN SELECT RAISE(ABORT,'reservation failed'); END");
  assert.throws(()=>ledger.capture('alice',7,'car-a',route),/reservation failed/);assert.equal(ledger.read('alice').state.phase,'free');
  db.exec('DROP TRIGGER fail_reservation');
  const a=ledger.capture('alice',7,'car-a',route);assert(a.ok);const id=a.state.custodyId;
  assert.equal(ledger.capture('bob',7,'car-a',route).error,'patrol_busy');assert.equal(ledger.read('bob').state.phase,'free');
  assert.equal(ledger.capture('alice',7,'car-b',route).error,'already_detained');
  db2=new Database(file);const other=setup(db2);assert.equal(other.capture('bob',7,'car-a',route).error,'patrol_busy');
  assert.deepEqual(other.readTrip('alice').plan,route);db2.close();db2=null;
  db.close();db=new Database(file);ledger=setup(db);assert.equal(ledger.readTrip('alice').state.custodyId,id);
  assert.equal(ledger.arrive('alice',id,8).error,'unexpected_custody');
  db.exec("CREATE TRIGGER fail_reservation_delete BEFORE DELETE ON police_transport_lab BEGIN SELECT RAISE(ABORT,'delete failed'); END");
  assert.throws(()=>ledger.arrive('alice',id,7),/delete failed/);assert.equal(ledger.read('alice').state.phase,'transport');db.exec('DROP TRIGGER fail_reservation_delete');
  assert.equal(ledger.arrive('alice',id,7).state.phase,'jailed');assert(ledger.capture('bob',7,'car-a',route).ok);
  assert.equal(ledger.release('alice',id).error,'sentence_active');now+=SENTENCE_MS;assert.equal(ledger.release('alice',id).state.phase,'free');
  db.prepare('UPDATE police_transport_lab SET plan_json=? WHERE login_key=?').run('{bad','bob');
  assert.equal(ledger.read('bob').error,'invalid_route');assert.equal(ledger.arrive('bob',ledger.readTrip('bob').state?.custodyId,7).error,'invalid_route');
  // A changed world version cannot silently apply a route after restart.
  db.prepare('UPDATE police_transport_lab SET plan_json=? WHERE login_key=?').run(JSON.stringify({...route,worldVersion:'old-map'}),'bob');
  assert.equal(ledger.readTrip('bob').error,'invalid_route');
  console.log('✓ маршрут задержания: атомарный резерв патруля, восстановление, конфликт и откат');
 } finally {if(db2)db2.close();if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
