'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceVehicleTheftLab}=require('../server/police-vehicle-theft-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'police-theft-')),file=path.join(dir,'db');let db,db2;
 try{
  db=new Database(file);let accounts=createAccountStore(db);for(const a of ['alice','bob']){assert((await accounts.register(a,'password-for-testing')).ok);assert(accounts.save(a,{money:5,wanted:0},0).ok);}
  let now=10000,clear=true,enabled=true;
  const players=new Map(['alice','bob'].map(actor=>[actor,{ok:true,actor,session:`${actor}-session`,active:true,interior:false,inVehicle:false,player:{x:1,y:0,z:0,speed:0,updatedAt:now}}]));
  const setup=d=>{const custody=createPoliceCustodyStoreLab(d,()=>now);return {custody,lab:createPoliceVehicleTheftLab({db:d,custody,clock:()=>now,resolvePlayer:a=>players.get(a),sessionActive:(a,s)=>enabled&&s===`${a}-session`,clearContact:()=>clear})};};
  let {custody,lab}=setup(db);assert(lab.spawn('patrol-1',{x:0,y:0,z:0}).ok);assert.equal(lab.spawn('patrol-1',{x:0,y:0,z:0}).error,'exists');
  const req='theft-request-0000001',attempt=()=>lab.steal('alice','alice-session',req,'patrol-1');
  enabled=false;assert.equal(attempt().error,'unauthorized');enabled=true;
  const p=players.get('alice');p.player.updatedAt=now-501;assert.equal(attempt().error,'player_unavailable');p.player.updatedAt=now;
  p.interior=true;assert.equal(attempt().error,'player_unavailable');p.interior=false;p.inVehicle=true;assert.equal(attempt().error,'player_unavailable');p.inVehicle=false;
  p.player.speed=1.5;assert.equal(attempt().error,'player_unavailable');p.player.speed=0;
  p.player.y=2;assert.equal(attempt().error,'too_far');p.player.y=0;p.player.x=4;assert.equal(attempt().error,'too_far');p.player.x=1;
  clear=false;assert.equal(attempt().error,'blocked');clear=true;
  db.exec("CREATE TRIGGER fail_theft BEFORE INSERT ON police_theft_request_lab BEGIN SELECT RAISE(ABORT,'request failed'); END");
  assert.throws(attempt,/request failed/);assert.equal(lab.wanted.read('alice').stars,0);assert.equal(db.prepare('SELECT stolen_by FROM police_theft_vehicle_lab').get().stolen_by,null);assert.equal(db.prepare('SELECT count(*) n FROM police_theft_evidence_lab').get().n,0);db.exec('DROP TRIGGER fail_theft');
  const committed=attempt();assert.equal(committed.outcome,'committed');assert.equal(committed.after,2);assert.equal(lab.wanted.read('alice').stars,2);
  assert(attempt().replay);assert.equal(lab.steal('alice','alice-session',req,'another').error,'request_reused');
  assert.equal(lab.steal('bob','bob-session','theft-request-0000002','patrol-1').error,'vehicle_unavailable');
  const recovered=lab.recover('alice','alice-session',req,'patrol-1');assert.equal(recovered.outcome,'committed');assert.equal(recovered.current.stars,2);
  const cancel='theft-request-0000003';assert.equal(lab.recover('bob','bob-session',cancel,'patrol-2').outcome,'cancelled');assert(lab.spawn('patrol-2',{x:0,y:0,z:0}).ok);
  assert.equal(lab.steal('bob','bob-session',cancel,'patrol-2').outcome,'cancelled');assert.equal(lab.wanted.read('bob').stars,0);
  db.prepare('INSERT INTO police_wanted_lab(login_key,stars,revision) VALUES(?,?,?)').run('bob',0,Number.MAX_SAFE_INTEGER);
  assert.equal(lab.steal('bob','bob-session','theft-request-0000099','patrol-2').error,'revision_exhausted');
  assert.equal(db.prepare('SELECT stolen_by FROM police_theft_vehicle_lab WHERE vehicle_id=?').get('patrol-2').stolen_by,null,'логический отказ тоже откатывает захват');
  db.prepare('DELETE FROM police_wanted_lab WHERE login_key=?').run('bob');
  db2=new Database(file);let other=setup(db2);assert.equal(other.lab.steal('bob','bob-session','theft-request-0000004','patrol-1').error,'vehicle_unavailable');db2.close();db2=null;
  db.close();db=new Database(file);({custody,lab}=setup(db));assert.equal(lab.recover('alice','alice-session',req,'patrol-1').outcome,'committed');assert.equal(lab.wanted.read('alice').stars,2);
  accounts=createAccountStore(db);assert(accounts.save('alice',{money:5,wanted:0},1).ok);assert.equal(lab.wanted.read('alice').stars,2);
  const c=custody.capture('bob',9).state;assert.equal(lab.steal('bob','bob-session','theft-request-0000005','patrol-2').error,'detained');
  assert.equal(lab.recover('bob','bob-session','theft-request-0000005','patrol-2').outcome,'cancelled');
  assert.equal(custody.read('bob').state.custodyId,c.custodyId);
  console.log('✓ угон в лаборатории: сессия, дистанция, доказательство, две звезды, повтор, отмена, гонка и откат');
 }finally{if(db2)db2.close();if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
