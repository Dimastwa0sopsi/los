'use strict';
// Actual competing SQLite connections; no network or live game.
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const Database=require('better-sqlite3');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
if(!isMainThread){
 const db=new Database(workerData.file);db.pragma('busy_timeout=5000');
 const trade=createBusinessDirectTradeLab(db,catalogue),gate=new Int32Array(workerData.gate);
 Atomics.add(gate,0,1);Atomics.notify(gate,0);while(!Atomics.load(gate,1))Atomics.wait(gate,1,0);
 try{const value=workerData.mode==='accept'?trade.accept('buyer',workerData.id,1,workerData.request,200):trade.recoverAccept('buyer',workerData.id,1,workerData.request);parentPort.postMessage({ok:true,value});}
 catch(e){parentPort.postMessage({ok:false,error:e.code||e.message});}finally{db.close();}
}else{
 const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {createAccountStore}=require('../server/account-store.cjs'),{createBusinessStore}=require('../server/business-store.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'direct-recovery-race-'));
 const id=catalogue.businesses.find(x=>x.id.startsWith('kiosk:')).id;
 (async()=>{try{for(let i=0;i<4;i++){
 const file=path.join(dir,`race-${i}.sqlite`),db=new Database(file);db.pragma('journal_mode=WAL');
 try{
 const accounts=createAccountStore(db),biz=createBusinessStore(db,{[id]:{price:10000,items:{water:5}}}),trade=createBusinessDirectTradeLab(db,catalogue);
 for(const n of ['seller','buyer']){assert((await accounts.register(n,'secure-pass-123')).ok);assert(accounts.save(n,{money:100000,kiosks:[],inventory:{}},0).ok);}
 biz.purchaseBusiness('seller',1,id,'purchase-request-00000001');
 const o=trade.create('seller',2,'buyer',id,5000,'offer-request-0000000001',100);
 const gate=new SharedArrayBuffer(8),a=new Int32Array(gate),request='accept-request-000000001';
 const launch=mode=>new Promise((resolve,reject)=>{const w=new Worker(__filename,{workerData:{file,id:o.id,request,mode,gate}});w.once('message',resolve);w.once('error',reject);w.once('exit',c=>{if(c)reject(Error(`worker exit ${c}`));});});
 const tasks=[launch('accept'),launch('recover')];const limit=Date.now()+10000;
 while(Atomics.load(a,0)<2){if(Date.now()>limit)throw Error('workers did not start');await new Promise(r=>setTimeout(r,10));}
 Atomics.store(a,1,1);Atomics.notify(a,1,2);
 const [accept,recover]=await Promise.all(tasks);assert(recover.ok);
 if(recover.value.outcome==='committed'){
  assert(accept.ok);assert.equal(biz.get(id).owner,'buyer');assert.equal(recover.value.state.money,95000);
 }else{
  assert.equal(recover.value.outcome,'cancelled');assert(!accept.ok);assert.equal(accept.error,'request_cancelled');assert.equal(biz.get(id).owner,'seller');assert.equal(recover.value.state.money,100000);
 }
 assert.equal(trade.recoverAccept('buyer',o.id,1,request).outcome,recover.value.outcome);
 }finally{db.close();}
 }
 console.log('✓ гонка подтверждения и восстановления: ровно один итог, на отдельных соединениях SQLite');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
}
