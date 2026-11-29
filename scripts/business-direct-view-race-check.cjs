'use strict';
// Read-vs-commit race on distinct SQLite connections, never the live database.
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const {createDirectSyncLab}=require('../server/business-direct-sync-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
if(!isMainThread){
 const db=new Database(workerData.file);db.pragma('busy_timeout=5000');
 createAccountStore(db);
 const sync=createDirectSyncLab(db,createBusinessDirectTradeLab(db,catalogue),(actor,session)=>['seller','buyer'].includes(actor)&&(session==='session'||session===null));
 const gate=new Int32Array(workerData.gate);Atomics.add(gate,0,1);Atomics.notify(gate,0);while(!Atomics.load(gate,1))Atomics.wait(gate,1,0);
 try {
  let result;
  if(workerData.mode==='accept')result=sync.accept('buyer','session',workerData.offerId,'view-race-accept-00000001',201);
  else if(workerData.mode==='active')result=sync.active('seller','session',202);
  else result=sync.view('seller','session',workerData.offerId,202);
  parentPort.postMessage({ok:true,result});
 } catch(e){parentPort.postMessage({ok:false,error:e.code||e.message});}finally{db.close();}
} else {
 const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {createBusinessStore}=require('../server/business-store.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biz-view-race-'));
 const id=catalogue.businesses.find(x=>x.id.startsWith('kiosk:')).id;
 (async()=>{try{
  for(let i=0;i<8;i++){
   const file=path.join(dir,`${i}.db`),db=new Database(file);db.pragma('journal_mode=WAL');
   try{
    const accounts=createAccountStore(db),biz=createBusinessStore(db,{[id]:{price:10000,items:{water:1}}});
    const trade=createBusinessDirectTradeLab(db,catalogue),sync=createDirectSyncLab(db,trade,()=>true);
    for(const name of ['seller','buyer']){
     assert((await accounts.register(name,'secure-pass-123')).ok);
     assert(accounts.save(name,{money:100000,kiosks:[],inventory:{},secret:name},0).ok);
    }
    biz.purchaseBusiness('seller',1,id,'view-race-buy-0000000001');
    const offer=trade.create('seller',2,'buyer',id,5000,'view-race-offer-00000001',100);
    sync.prepare('seller','session',offer.id,2,200);sync.prepare('buyer','session',offer.id,1,200);
    const before=sync.active('seller','session',200);
    assert.equal(before.status,'open');assert.equal(before.lock.phase,'ready');assert.equal(before.state.money,90000);
    const gate=new SharedArrayBuffer(8),a=new Int32Array(gate);
    const launch=mode=>new Promise((resolve,reject)=>{
     const w=new Worker(__filename,{workerData:{file,offerId:offer.id,mode,gate}});
     w.once('message',resolve);w.once('error',reject);w.once('exit',c=>{if(c)reject(Error(`worker exit ${c}`));});
    });
    const tasks=[launch(i%2?'active':'view'),launch('accept')],limit=Date.now()+10000;
    while(Atomics.load(a,0)<2){if(Date.now()>limit)throw Error('workers did not start');await new Promise(r=>setTimeout(r,10));}
    Atomics.store(a,1,1);Atomics.notify(a,1,2);
    const [read,commit]=await Promise.all(tasks);
    assert(read.ok,JSON.stringify(read));assert(commit.ok,JSON.stringify(commit));
    const r=read.result;assert.equal(r.id,offer.id);assert.equal(r.state.secret,'seller');
    if(r.lock.phase==='ready'){
     assert.equal(r.status,'open');assert.equal(r.lock.revision,2);assert.equal(r.revision,2);assert.equal(r.state.money,90000);
    }else{
     assert.equal(r.lock.phase,'committed');assert.equal(r.status,'accepted');assert.equal(r.lock.revision,3);assert.equal(r.revision,3);assert.equal(r.state.money,95000);
    }
    assert.equal(biz.get(id).owner,'buyer');
    const after=sync.active('seller','session',202);
    assert.equal(after.status,'accepted');assert.equal(after.lock.phase,'committed');assert.equal(after.state.money,95000);
   }finally{db.close();}
  }
  console.log('✓ гонка чтения и сделки: блокировка, статус и снимок согласованы на двух соединениях SQLite');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
}
