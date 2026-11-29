'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createHamsterAtomicLab}=require('../server/hamster-atomic-lab.cjs');
const {COOLDOWN_MS}=require('../server/hamster-reward-lab.cjs');
const {PET_MS,RUN_MS,HIDE_MS}=require('../server/hamster-world.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hamster-atomic-'));let db;
 try{
  const file=path.join(dir,'db');db=new Database(file);let accounts=createAccountStore(db);
  for(const n of ['alice','bob']){assert((await accounts.register(n,'password-for-testing')).ok);assert(accounts.save(n,{money:500},0).ok);}
  let now=1000,clock=()=>now,lab=createHamsterAtomicLab(db,accounts,{x:10,z:5},clock);
  const id='hamster-atomic-request-001';
  assert.equal(lab.pet('alice',1,id,{x:100,z:100}).error,'too_far');
  assert.equal((await accounts.login('alice','password-for-testing')).state.money,500);
  assert.equal(lab.snapshot().event,null);
  // Abort the world write after the reward transaction; the outer transaction
  // must roll back money, cooldown and receipt together.
  db.exec("CREATE TRIGGER fail_world BEFORE UPDATE ON hamster_atomic_world_lab BEGIN SELECT RAISE(ABORT,'world failed'); END");
  assert.throws(()=>lab.pet('alice',1,id,{x:10,z:5}),/world failed/);
  assert.equal((await accounts.login('alice','password-for-testing')).state.money,500);
  db.exec('DROP TRIGGER fail_world');
  const first=lab.pet('alice',1,id,{x:9,z:5});assert(first.ok);assert.equal(first.state.money,1500);assert.equal(first.world.event.actor,'alice');
  const replay=lab.pet('alice',1,id,{x:200,z:200});assert(replay.ok && replay.replay);assert.equal(replay.world.seq,first.world.seq);
  assert.equal(lab.pet('bob',1,'hamster-atomic-request-002',{x:10,z:5}).error,'busy');
  assert.equal((await accounts.login('bob','password-for-testing')).state.money,500);
  db.close();db=new Database(file);accounts=createAccountStore(db);lab=createHamsterAtomicLab(db,accounts,{x:10,z:5},clock);
  assert.equal(lab.snapshot().event.actor,'alice');
  now=1000+PET_MS+RUN_MS+HIDE_MS;assert.equal(lab.snapshot().event,null);
  const unpaidId='hamster-atomic-request-003';
  db.exec("CREATE TRIGGER fail_unpaid_world BEFORE UPDATE ON hamster_atomic_world_lab BEGIN SELECT RAISE(ABORT,'world failed'); END");
  assert.throws(()=>lab.pet('alice',2,unpaidId,{x:10,z:5}),/world failed/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hamster_atomic_unpaid_lab').get().n,0);
  db.exec('DROP TRIGGER fail_unpaid_world');
  const unpaid=lab.pet('alice',2,unpaidId,{x:10,z:5});
  assert(unpaid.ok);assert.equal(unpaid.reward,0);assert.equal(unpaid.revision,3);assert.equal(unpaid.state.money,1500);assert.equal(unpaid.world.event.actor,'alice');
  assert.equal(lab.pet('alice',3,'hamster-atomic-busy-00001',{x:10,z:5}).error,'busy');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hamster_atomic_unpaid_lab').get().n,1);
  db.close();db=new Database(file);accounts=createAccountStore(db);lab=createHamsterAtomicLab(db,accounts,{x:10,z:5},clock);
  const unpaidReplay=lab.pet('alice',2,unpaidId,{x:200,z:200});assert(unpaidReplay.ok && unpaidReplay.replay && unpaidReplay.reward===0);
  assert.equal(lab.snapshot().event.actor,'alice');
  assert.equal(lab.recover('alice',2,unpaidId).outcome,'committed');
  assert.equal(lab.pet('alice',3,unpaidId,{x:10,z:5}).error,'request_reused');
  const cancelled='hamster-atomic-request-004';
  assert.equal(lab.recover('bob',1,cancelled).outcome,'cancelled');
  assert.equal(lab.pet('bob',1,cancelled,{x:10,z:5}).error,'cancelled');
  now=1000+COOLDOWN_MS;
  assert.equal(lab.pet('alice',2,unpaidId,{x:10,z:5}).reward,0,'повтор без выплаты не становится новой наградой');
  const again=lab.pet('alice',3,'hamster-atomic-request-006',{x:10,z:5});assert(again.ok);assert.equal(again.state.money,2500);
  assert.equal(lab.pet('alice',1,id,{x:10,z:5}).error,'receipt_stale');
  assert.equal(lab.pet('alice',2,unpaidId,{x:10,z:5}).error,'receipt_stale');
  const recovered=lab.recover('alice',2,unpaidId);assert.equal(recovered.outcome,'committed');assert.equal(recovered.state.money,2500);assert.equal(recovered.revision,4);assert.equal(recovered.committedRevision,3);
  // Corrupt world state fails closed; reward cannot survive that failure.
  now+=PET_MS+RUN_MS+HIDE_MS;lab.snapshot();
  db.prepare('UPDATE hamster_atomic_world_lab SET event_json=? WHERE id=1').run('{bad');
  assert.throws(()=>lab.pet('bob',1,'hamster-atomic-request-005',{x:10,z:5}),/invalid world/);
  assert.equal((await accounts.login('bob','password-for-testing')).state.money,500);
  console.log('✓ лаборатория: событие и награда атомарны при ошибках, повторе, рестарте и лимите');
 }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
