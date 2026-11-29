'use strict';
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {createAccountStore} = require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab, SENTENCE_MS} = require('../server/police-custody-store-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'custody-lab-')), file=path.join(dir,'db');let db;
 try {
  db=new Database(file);let accounts=createAccountStore(db);
  assert((await accounts.register('alice','password-for-testing')).ok);
  assert((await accounts.register('bob','password-for-testing')).ok);
  assert(accounts.save('alice',{money:12345},0).ok);
  let now=1000;const clock=()=>now;let lab=createPoliceCustodyStoreLab(db,clock);
  assert.equal(lab.capture('missing',1).error,'no_account');
  assert.equal(lab.capture('alice',-1).error,'invalid_station');
  let r=lab.capture('ALICE',7);assert(r.ok);const id=r.state.custodyId;
  assert.equal(lab.capture('alice',7).error,'already_detained');
  const secondDb=new Database(file);try {
   const second=createPoliceCustodyStoreLab(secondDb,clock);
   assert.equal(second.capture('alice',7).error,'already_detained','второе соединение не должно создать второе задержание');
  } finally {secondDb.close();}
  assert.equal(lab.arrive('alice','fake-custody-00000000',7).error,'unexpected_custody');
  assert.equal(lab.arrive('alice',id,8).error,'wrong_station');
  assert.equal(lab.release('alice',id).error,'not_in_jail');
  now=999;assert.equal(lab.arrive('alice',id,7).error,'clock_reversed');
  db.close();db=new Database(file);lab=createPoliceCustodyStoreLab(db,clock);
  assert.equal(lab.read('alice').state.custodyId,id,'транспорт должен пережить перезапуск');
  now=Number.NaN;assert.equal(lab.arrive('alice',id,7).error,'invalid_clock');
  now=2000;
  db.exec("CREATE TRIGGER fail_arrival BEFORE UPDATE ON police_custody_lab BEGIN SELECT RAISE(ABORT,'arrival failed'); END");
  assert.throws(()=>lab.arrive('alice',id,7),/arrival failed/);assert.equal(lab.read('alice').state.phase,'transport');
  db.exec('DROP TRIGGER fail_arrival');
  r=lab.arrive('alice',id,7);assert(r.ok);assert.equal(r.state.releaseAt,now+SENTENCE_MS);
  assert.equal(lab.arrive('alice',id,7).error,'already_arrived');
  db.close();db=new Database(file);lab=createPoliceCustodyStoreLab(db,clock);
  assert.equal(lab.read('alice').state.phase,'jailed');
  now=2000+SENTENCE_MS-1;assert.equal(lab.release('alice',id).error,'sentence_active');
  now++;
  db.exec("CREATE TRIGGER fail_release BEFORE DELETE ON police_custody_lab BEGIN SELECT RAISE(ABORT,'release failed'); END");
  assert.throws(()=>lab.release('alice',id),/release failed/);assert.equal(lab.read('alice').state.phase,'jailed');
  db.exec('DROP TRIGGER fail_release');
  assert(lab.release('alice',id).ok);assert.equal(lab.read('alice').state.phase,'free');
  assert.equal(lab.release('alice',id).error,'unexpected_custody');
  // A failed write must never report or persist a transition.
  db.exec("CREATE TRIGGER fail_custody BEFORE INSERT ON police_custody_lab BEGIN SELECT RAISE(ABORT,'write failed'); END");
  assert.throws(()=>lab.capture('bob',7),/write failed/);assert.equal(lab.read('bob').state.phase,'free');
  db.exec('DROP TRIGGER fail_custody');assert(lab.capture('bob',7).ok);
  db.prepare('UPDATE police_custody_lab SET state_json=? WHERE login_key=?').run('{bad','bob');
  assert.equal(lab.read('bob').error,'invalid_record');assert.equal(lab.capture('bob',7).error,'invalid_record');
  assert.equal(JSON.parse(db.prepare('SELECT state_json FROM accounts WHERE login_key=?').get('alice').state_json).money,12345);
  console.log('✓ серверная лаборатория: срок 60 секунд, перезапуск, неверные переходы, сбой записи и повреждённые данные');
 } finally {if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
