'use strict';
// Real competing SQLite connections: ready-versus-save, not a live server test.
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const {createDirectSyncLab}=require('../server/business-direct-sync-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
if(!isMainThread){
 const db=new Database(workerData.file);db.pragma('busy_timeout=5000');const accounts=createAccountStore(db);
 const sync=createDirectSyncLab(db,createBusinessDirectTradeLab(db,catalogue),(actor,session)=>actor==='seller'&&session==='session');
 const gate=new Int32Array(workerData.gate);Atomics.add(gate,0,1);Atomics.notify(gate,0);while(!Atomics.load(gate,1))Atomics.wait(gate,1,0);
 try{
  const result=workerData.mode==='prepare' ? sync.prepare('seller','session',workerData.offerId,2,200) :
   sync.withUnlocked('seller','session',()=>accounts.save('seller',{money:90000,kiosks:[],inventory:{},health:77},2,'sync-save-request-0000001'));
  parentPort.postMessage({ok:true,result});
 }catch(e){parentPort.postMessage({ok:false,error:e.code||e.message});}finally{db.close();}
}else{
 const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {createBusinessStore}=require('../server/business-store.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biz-sync-race-')),id=catalogue.businesses.find(x=>x.id.startsWith('kiosk:')).id;
 (async()=>{try{for(let i=0;i<4;i++){
  const file=path.join(dir,`race-${i}.db`),db=new Database(file);db.pragma('journal_mode=WAL');
  try{
   const accounts=createAccountStore(db),biz=createBusinessStore(db,{[id]:{price:10000,items:{water:1}}});
   const trade=createBusinessDirectTradeLab(db,catalogue);createDirectSyncLab(db,trade,()=>true);
   for(const n of ['seller','buyer']){assert((await accounts.register(n,'secure-pass-123')).ok);assert(accounts.save(n,{money:100000,kiosks:[],inventory:{}},0).ok);}
   biz.purchaseBusiness('seller',1,id,'purchase-request-00000001');const o=trade.create('seller',2,'buyer',id,5000,'offer-request-0000000001',100);
   const gate=new SharedArrayBuffer(8),a=new Int32Array(gate);
   const launch=mode=>new Promise((resolve,reject)=>{const w=new Worker(__filename,{workerData:{file,offerId:o.id,mode,gate}});w.once('message',resolve);w.once('error',reject);w.once('exit',c=>{if(c)reject(Error(`worker exit ${c}`));});});
   const tasks=[launch('prepare'),launch('save')],limit=Date.now()+10000;
   while(Atomics.load(a,0)<2){if(Date.now()>limit)throw Error('workers did not start');await new Promise(r=>setTimeout(r,10));}
   Atomics.store(a,1,1);Atomics.notify(a,1,2);const [ready,saved]=await Promise.all(tasks);
   if(ready.ok){assert(!saved.ok);assert.equal(saved.error,'sync_locked');assert.equal(db.prepare("SELECT revision FROM accounts WHERE login_key='seller'").get().revision,2);}
   else {assert.equal(ready.error,'conflict');assert(saved.ok&&saved.result.ok);assert.equal(db.prepare('SELECT COUNT(*) n FROM direct_sync_locks').get().n,0);}
  }finally{db.close();}
 }
 console.log('✓ гонка подготовки сделки и сохранения: проверка блокировки и запись атомарны');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
}
