'use strict';
// Two independent WAL connections on a temporary DB; never touches live data.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createProtectedSaveLab}=require('../server/protected-save-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'protected-save-lock-'));
 let db,other;
 try{
  const file=path.join(dir,'test.db');db=new Database(file);db.pragma('journal_mode=WAL');
  const accounts=createAccountStore(db);
  assert((await accounts.register('alice','secure-pass-123')).ok);
  const state={money:100,inventory:{water:1}};
  assert(accounts.save('alice',state,0).ok);
  other=new Database(file);other.pragma('busy_timeout=0');
  let attempted=false;
  const wrapped={save(...args){
   attempted=true;
   assert.throws(()=>other.prepare('UPDATE accounts SET state_json=? WHERE login_key=?').run(JSON.stringify({money:999}),'alice'),e=>e.code==='SQLITE_BUSY');
   return accounts.save(...args);
  }};
  const guard=createProtectedSaveLab(db,wrapped);
  assert(guard.save('alice',state,1,'protected-save-lock-0001').ok);
  assert(attempted);
  assert.deepEqual(JSON.parse(other.prepare('SELECT state_json FROM accounts WHERE login_key=?').get('alice').state_json),state);
  assert.equal(guard.save('alice',{money:999,inventory:{water:1}},2,'protected-save-lock-0002').error,'untrusted_change');
  console.log('✓ лабораторное защищённое сохранение: атомарное чтение и запись при конкуренции WAL');
 }finally{if(other)other.close();if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
