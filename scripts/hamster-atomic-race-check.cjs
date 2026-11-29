'use strict';
// Two SQLite writers race for the same hamster; isolated temporary database.
const assert=require('node:assert/strict');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createHamsterAtomicLab}=require('../server/hamster-atomic-lab.cjs');
if(!isMainThread){
 const db=new Database(workerData.file);db.pragma('busy_timeout=5000');
 const lab=createHamsterAtomicLab(db,createAccountStore(db),{x:10,z:5},()=>1000);
 const gate=new Int32Array(workerData.gate);parentPort.postMessage('ready');Atomics.wait(gate,0,0);
 try{parentPort.postMessage(lab.pet(workerData.actor,1,'hamster-race-'+workerData.actor+'-00000',{x:10,z:5}));}
 catch(e){parentPort.postMessage({error:e.message});}db.close();
}else{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 (async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hamster-race-')),file=path.join(dir,'db');let db;
  try{
   db=new Database(file);db.pragma('journal_mode=WAL');const accounts=createAccountStore(db);
   for(const n of ['alice','bob']){assert((await accounts.register(n,'password-for-testing')).ok);assert(accounts.save(n,{money:500},0).ok);}
   createHamsterAtomicLab(db,accounts,{x:10,z:5},()=>1000);db.close();db=null;
   const gate=new SharedArrayBuffer(4),view=new Int32Array(gate);
   const workers=['alice','bob'].map(actor=>new Worker(__filename,{workerData:{file,actor,gate}}));
   await Promise.all(workers.map(w=>new Promise((resolve,reject)=>{w.once('message',resolve);w.once('error',reject);})));
   const promises=workers.map(w=>new Promise((resolve,reject)=>{w.once('message',resolve);w.once('error',reject);}));
   Atomics.store(view,0,1);Atomics.notify(view,0,2);
   const result=await Promise.all(promises);assert.equal(result.filter(r=>r.ok).length,1);assert.equal(result.filter(r=>r.error==='busy').length,1);
   await Promise.all(workers.map(w=>new Promise((resolve,reject)=>{if(w.threadId===-1)return resolve();w.once('exit',c=>c===0?resolve():reject(Error(String(c))));})));
   db=new Database(file);const store=createAccountStore(db),world=createHamsterAtomicLab(db,store,{x:10,z:5},()=>1000).snapshot();
   const alice=(await store.login('alice','password-for-testing')).state.money,bob=(await store.login('bob','password-for-testing')).state.money;
   assert.deepEqual([alice,bob].sort((a,b)=>a-b),[500,1500]);assert.equal(world.event.actor,alice===1500?'alice':'bob');
   console.log('✓ два параллельных клиента: одно событие, одна выплата, второй получает busy');
  }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
 })().catch(e=>{console.error(e);process.exitCode=1;});
}
