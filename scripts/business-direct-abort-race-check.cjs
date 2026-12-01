'use strict';
// Test abort against delayed prepare/accept on independent WAL connections.
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const {createDirectSyncLab}=require('../server/business-direct-sync-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
if(!isMainThread){
 const db=new Database(workerData.file);db.pragma('busy_timeout=5000');
 createAccountStore(db);
 const sync=createDirectSyncLab(db,createBusinessDirectTradeLab(db,catalogue),()=>true);
 const gate=new Int32Array(workerData.gate);Atomics.add(gate,0,1);Atomics.notify(gate,0);while(!Atomics.load(gate,1))Atomics.wait(gate,1,0);
 try{
  const result=workerData.mode==='abort'?sync.abort('seller','session',workerData.offerId):
   workerData.mode==='prepare'?sync.prepare('seller','session',workerData.offerId,2,200):
   sync.accept('buyer','session',workerData.offerId,'abort-race-accept-000001',200);
  parentPort.postMessage({ok:true,result});
 }catch(e){parentPort.postMessage({ok:false,error:e.code||e.message});}finally{db.close();}
}else{
 const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {createBusinessStore}=require('../server/business-store.cjs');
 const id=catalogue.businesses.find(x=>x.id.startsWith('kiosk:')).id;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biz-abort-race-'));
 (async()=>{try{
  for(const mode of ['prepare','accept'])for(let i=0;i<5;i++){
   const file=path.join(dir,`${mode}-${i}.db`);let db=new Database(file);db.pragma('journal_mode=WAL');
   try{
    const accounts=createAccountStore(db),biz=createBusinessStore(db,{[id]:{price:10000,items:{water:1}}});
    const trade=createBusinessDirectTradeLab(db,catalogue),sync=createDirectSyncLab(db,trade,()=>true);
    for(const n of ['seller','buyer']){assert((await accounts.register(n,'secure-pass-123')).ok);assert(accounts.save(n,{money:100000,kiosks:[],inventory:{}},0).ok);}
    biz.purchaseBusiness('seller',1,id,'abort-race-purchase-0001');
    const o=trade.create('seller',2,'buyer',id,5000,'abort-race-offer-0000001',100);
    if(mode==='accept'){sync.prepare('seller','session',o.id,2,200);sync.prepare('buyer','session',o.id,1,200);}
    const gate=new SharedArrayBuffer(8),view=new Int32Array(gate);
    const launch=action=>new Promise((resolve,reject)=>{const w=new Worker(__filename,{workerData:{file,mode:action,offerId:o.id,gate}});w.once('message',resolve);w.once('error',reject);w.once('exit',c=>{if(c)reject(Error(`worker exit ${c}`));});});
    const tasks=[launch('abort'),launch(mode)],deadline=Date.now()+10000;
    while(Atomics.load(view,0)<2){if(Date.now()>deadline)throw Error('workers did not start');await new Promise(r=>setTimeout(r,10));}
    Atomics.store(view,1,1);Atomics.notify(view,1,2);const [abort,other]=await Promise.all(tasks);
    if(abort.ok){
     assert.equal(sync.view('seller','session',o.id,201).status,'cancelled');
     assert.equal(db.prepare('SELECT COUNT(*) n FROM direct_sync_locks').get().n,0);
     if(mode==='prepare'&&!other.ok)assert.equal(other.error,'offer_closed');
     if(mode==='accept'){assert(!other.ok);assert.equal(other.error,'both_not_ready');}
     assert.equal(biz.get(id).owner,'seller');
     db.close();db=new Database(file);db.pragma('busy_timeout=5000');
     const restored=createDirectSyncLab(db,createBusinessDirectTradeLab(db,catalogue),()=>true);
     assert.throws(()=>restored.prepare('seller','session',o.id,2,202),e=>e.code==='offer_closed');
     assert.equal(restored.view('seller','session',o.id,202).status,'cancelled');
    }else{
     assert.equal(mode,'accept');assert.equal(abort.error,'already_committed_or_closed');assert(other.ok);
     assert.equal(biz.get(id).owner,'buyer');
     const rows=db.prepare('SELECT actor,phase FROM direct_sync_locks ORDER BY actor').all();
     assert.deepEqual(rows,[{actor:'buyer',phase:'committed'},{actor:'seller',phase:'committed'}]);
     assert.equal(sync.view('seller','session',o.id,201).status,'accepted');
    }
    const balances=db.prepare('SELECT login_key,state_json FROM accounts ORDER BY login_key').all().map(r=>[r.login_key,JSON.parse(r.state_json).money]);
    assert.deepEqual(balances,abort.ok?[['buyer',100000],['seller',90000]]:[['buyer',95000],['seller',95000]]);
   }finally{db.close();}
  }
  console.log('✓ гонка отмены с подготовкой и покупкой: только закрытая сделка или подтверждённый перевод, после перезапуска');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
}
