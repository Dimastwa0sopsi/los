'use strict';
// Real competing SQLite connections, disposable database. Not a live network test.
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const Database=require('better-sqlite3');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
if(!isMainThread){
 const db=new Database(workerData.file);db.pragma('busy_timeout=5000');
 const trade=createBusinessDirectTradeLab(db,catalogue);const gate=new Int32Array(workerData.gate);
 Atomics.add(gate,0,1);Atomics.notify(gate,0);while(Atomics.load(gate,1)===0)Atomics.wait(gate,1,0);
 try{parentPort.postMessage({ok:true,value:trade.accept('buyer',workerData.id,1,workerData.request,200)});}
 catch(e){parentPort.postMessage({ok:false,error:e.code||e.message});}finally{db.close();}
}else{
 const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {createAccountStore}=require('../server/account-store.cjs');const {createBusinessStore}=require('../server/business-store.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'direct-race-')),file=path.join(dir,'db.sqlite');
 const id=catalogue.businesses.find(x=>x.id.startsWith('kiosk:')).id;
 (async()=>{let db;try{
 db=new Database(file);db.pragma('journal_mode=WAL');const accounts=createAccountStore(db);
 const biz=createBusinessStore(db,{[id]:{price:10000,items:{water:5}}});const trade=createBusinessDirectTradeLab(db,catalogue);
 for(const n of ['seller','buyer']){assert((await accounts.register(n,'secure-pass-123')).ok);assert(accounts.save(n,{money:100000,kiosks:[],inventory:{}},0).ok);}
 biz.purchaseBusiness('seller',1,id,'purchase-request-00000001');
 const o=trade.create('seller',2,'buyer',id,5000,'offer-request-0000000001',100);
 const shared=new SharedArrayBuffer(8),gate=new Int32Array(shared);
 const launch=request=>new Promise((resolve,reject)=>{const w=new Worker(__filename,{workerData:{file,id:o.id,request,gate:shared}});w.once('message',resolve);w.once('error',reject);w.once('exit',c=>{if(c)reject(Error(`worker exit ${c}`));});});
 const workers=[launch('accept-request-000000001'),launch('accept-request-000000002')];
 // Wait asynchronously so workers can start without blocking the event loop indefinitely.
 const limit=Date.now()+10000;while(Atomics.load(gate,0)<2){if(Date.now()>limit)throw Error('workers did not start');await new Promise(r=>setTimeout(r,10));}
 Atomics.store(gate,1,1);Atomics.notify(gate,1,2);
 const result=await Promise.all(workers);assert.equal(result.filter(x=>x.ok).length,1);assert.equal(result.find(x=>!x.ok).error,'offer_closed');
 assert.equal(biz.get(id).owner,'buyer');
 const balances=db.prepare('SELECT login_key,state_json FROM accounts ORDER BY login_key').all().map(r=>[r.login_key,JSON.parse(r.state_json).money]);
 assert.deepEqual(balances,[['buyer',95000],['seller',95000]]);
 console.log('✓ конкурентное принятие: один перевод и один владелец (два соединения SQLite)');
 }finally{db?.close();fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
}
