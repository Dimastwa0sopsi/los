'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceRobberyLab,COOLDOWN_MS}=require('../server/police-robbery-lab.cjs');
(async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'robbery-lab-')),file=path.join(dir,'db');let db;
 try{
  db=new Database(file);const accounts=createAccountStore(db);for(const a of ['alice','bob'])assert((await accounts.register(a,'testing-password')).ok);
  let now=10000,active=true,age=0;const threat={cashierActive:true,sameInterior:true,firearmOwned:true,aimed:true,lineOfSight:true,distance:3};
  const setup=d=>{const custody=createPoliceCustodyStoreLab(d,()=>now);return {custody,lab:createPoliceRobberyLab({db:d,custody,clock:()=>now,sessionActive:(a,s)=>active&&s===a+'-s',resolveThreat:(a,s,store)=>({...threat,actor:a,session:s,storeId:store,updatedAt:now-age})})};};
  let {custody,lab}=setup(db);
  const tick=(a='alice',store='shop1',advance=250)=>{now+=advance;return lab.tick(a,a+'-s',store);};
  const attempt=()=>{for(let i=0;i<8;i++)assert.equal(tick().committed,false);return tick();};
  for(const k of ['cashierActive','sameInterior','firearmOwned','aimed','lineOfSight']){threat[k]=false;assert.equal(tick().committed,false);threat[k]=true;}
  threat.distance=7;assert.equal(tick().committed,false);threat.distance=3;
  active=false;assert.equal(tick().committed,false);active=true;
  age=301;assert.equal(tick().committed,false);age=-1;assert.equal(tick().committed,false);age=0;
  for(let i=0;i<5;i++)tick();tick('alice','shop1',501);for(let i=0;i<7;i++)assert.equal(tick().committed,false);
  lab.forget('alice');for(let i=0;i<5;i++)tick();threat.aimed=false;tick();threat.aimed=true;for(let i=0;i<8;i++)assert.equal(tick().committed,false);
  db.exec("CREATE TRIGGER fail_crime BEFORE INSERT ON police_crime_receipts_lab BEGIN SELECT RAISE(ABORT,'crime failed'); END");
  assert.throws(()=>tick(),/crime failed/);assert.equal(lab.wanted.read('alice').stars,0);assert.equal(db.prepare('SELECT count(*) n FROM police_robbery_cooldown_lab').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM police_robbery_evidence_lab').get().n,0);db.exec('DROP TRIGGER fail_crime');
  assert(attempt().committed);assert.equal(lab.wanted.read('alice').stars,1);const available=db.prepare('SELECT available_at FROM police_robbery_cooldown_lab').get().available_at;
  assert.equal(attempt().error,'cooldown');assert.equal(lab.wanted.read('alice').stars,1);
  // Another account cannot obtain a second star from the same depleted till.
  for(let i=0;i<8;i++)tick('bob');assert.equal(tick('bob').error,'cooldown');assert.equal(lab.wanted.read('bob').stars,0);
  db.close();db=new Database(file);({custody,lab}=setup(db));assert.equal(lab.wanted.read('alice').stars,1);
  now=available;assert(attempt().committed);assert.equal(lab.wanted.read('alice').stars,2);
  const c=custody.capture('alice',7);assert(c.ok);for(let i=0;i<12;i++)assert.equal(tick().committed,false);assert.equal(lab.wanted.read('alice').stars,2);
  console.log('✓ лаборатория ограбления: доверенный прицел, непрерывность, касса, розыск, сбой и восстановление');
 }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
