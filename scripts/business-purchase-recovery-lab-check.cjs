'use strict';
// Isolated recovery and competing requests; not connected to the live server.
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessStore}=require('../server/business-store.cjs');
const catalog={'kiosk:0':{price:10000,items:{water:1}}}, id='kiosk:0', req='purchase-recover-request-0001';
if(!isMainThread){
 const db=new Database(workerData.file);db.pragma('busy_timeout=5000');createAccountStore(db);const biz=createBusinessStore(db,catalog);
 const gate=new Int32Array(workerData.gate);Atomics.add(gate,0,1);Atomics.notify(gate,0);while(!Atomics.load(gate,1))Atomics.wait(gate,1,0);
 try{const result=workerData.mode==='buy'?biz.purchaseBusiness('alice',1,id,req):biz.recoverPurchase('alice',1,id,req);parentPort.postMessage({ok:true,result});}
 catch(e){parentPort.postMessage({ok:false,error:e.code||e.message});}finally{db.close();}
}else{
 const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'purchase-recovery-'));
 (async()=>{try{
  for(let i=0;i<7;i++){
   const file=path.join(dir,`${i}.db`);let db=new Database(file);db.pragma('journal_mode=WAL');
   try{
    let accounts=createAccountStore(db),biz=createBusinessStore(db,catalog);
    for(const n of ['alice','bob']){assert((await accounts.register(n,'secure-password')).ok);assert(accounts.save(n,{money:100000,secret:n},0).ok);}
    let purchase,recovery;
    if(i===0){recovery=biz.recoverPurchase('alice',1,id,req);assert.throws(()=>biz.purchaseBusiness('alice',1,id,req),e=>e.code==='request_cancelled');}
    else if(i===1){purchase=biz.purchaseBusiness('alice',1,id,req);recovery=biz.recoverPurchase('alice',1,id,req);}
    else{
     const gate=new SharedArrayBuffer(8),v=new Int32Array(gate);
     const launch=mode=>new Promise((resolve,reject)=>{const w=new Worker(__filename,{workerData:{file,mode,gate}});w.once('message',resolve);w.once('error',reject);w.once('exit',c=>{if(c)reject(Error(`worker exit ${c}`));});});
     const tasks=[launch('buy'),launch('recover')],limit=Date.now()+10000;
     while(Atomics.load(v,0)<2){if(Date.now()>limit)throw Error('workers did not start');await new Promise(r=>setTimeout(r,10));}
     Atomics.store(v,1,1);Atomics.notify(v,1,2);const [buy,rec]=await Promise.all(tasks);assert(rec.ok);recovery=rec.result;
     if(recovery.outcome==='committed'){assert(buy.ok);purchase=buy.result;}else{assert(!buy.ok);assert.equal(buy.error,'request_cancelled');}
    }
    assert.equal(recovery.state.secret,'alice');
    if(recovery.outcome==='committed'){
     assert.deepEqual(recovery.result,purchase);assert.equal(recovery.committedRevision,2);assert.equal(recovery.state.money,90000);assert.equal(biz.get(id).owner,'alice');
     assert(accounts.save('alice',{...recovery.state,health:42},2).ok);
     const fresh=biz.recoverPurchase('alice',1,id,req);assert.equal(fresh.revision,3);assert.equal(fresh.state.health,42);assert.equal(fresh.committedRevision,2);
    }else{assert.equal(recovery.outcome,'cancelled');assert.equal(recovery.state.money,100000);assert.equal(biz.get(id).owner,null);}
    assert.throws(()=>biz.recoverPurchase('alice',2,id,req),e=>e.code==='request_reused');
    // Same request ID belongs to the authenticated account, never reveals Alice's result.
    assert.equal(biz.recoverPurchase('bob',1,id,req).state.secret,'bob');
    db.close();db=new Database(file);accounts=createAccountStore(db);biz=createBusinessStore(db,catalog);
    const after=biz.recoverPurchase('alice',1,id,req);assert.equal(after.outcome,recovery.outcome);
    if(after.outcome==='cancelled')assert.throws(()=>biz.purchaseBusiness('alice',1,id,req),e=>e.code==='request_cancelled');
    else assert.deepEqual(biz.purchaseBusiness('alice',1,id,req),purchase);
   }finally{db.close();}
  }
  console.log('✓ восстановление покупки: отмена запоздавшего запроса, потерянный ответ, гонка, приватность и рестарт');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
}
