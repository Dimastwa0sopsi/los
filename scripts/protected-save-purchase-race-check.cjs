'use strict';
// Disposable WAL database: guarded snapshot versus a business purchase, not live.
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessStore}=require('../server/business-store.cjs');
const {createProtectedSaveLab}=require('../server/protected-save-lab.cjs');
const id='kiosk:0', catalogue={[id]:{price:10000,items:{water:1}}};
const state={money:100000,kiosks:[],inventory:{}};
if(!isMainThread){
 const db=new Database(workerData.file);db.pragma('busy_timeout=5000');
 const accounts=createAccountStore(db),biz=createBusinessStore(db,catalogue),guard=createProtectedSaveLab(db,accounts);
 const gate=new Int32Array(workerData.gate);Atomics.add(gate,0,1);Atomics.notify(gate,0);while(!Atomics.load(gate,1))Atomics.wait(gate,1,0);
 try {
  const value=workerData.mode==='save'?guard.save('alice',state,1,'race-guard-save-00000001'):biz.purchaseBusiness('alice',1,id,'race-business-buy-000001');
  parentPort.postMessage(value);
 } catch(e){parentPort.postMessage({ok:false,error:e.code||e.message});} finally{db.close();}
}else{
 const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'guard-purchase-race-'));
 (async()=>{try{
  for(let i=0;i<8;i++){
   const file=path.join(dir,`${i}.db`),db=new Database(file);db.pragma('journal_mode=WAL');
   try {
    const accounts=createAccountStore(db),biz=createBusinessStore(db,catalogue);
    assert((await accounts.register('alice','secure-pass-123')).ok);assert(accounts.save('alice',state,0).ok);
    const gate=new SharedArrayBuffer(8),view=new Int32Array(gate);
    const launch=mode=>new Promise((resolve,reject)=>{const w=new Worker(__filename,{workerData:{file,mode,gate}});w.once('message',resolve);w.once('error',reject);w.once('exit',code=>{if(code)reject(Error(`worker exit ${code}`));});});
    const tasks=[launch('save'),launch('buy')],deadline=Date.now()+10000;
    while(Atomics.load(view,0)<2){if(Date.now()>deadline)throw Error('workers did not start');await new Promise(r=>setTimeout(r,10));}
    Atomics.store(view,1,1);Atomics.notify(view,1,2);
    const [save,buy]=await Promise.all(tasks);
    // Purchase returns its receipt without an ok field; save returns ok explicitly.
    const purchased=buy.owner==='alice';
    assert.notEqual(save.ok===true,purchased,JSON.stringify({save,buy}));
    const row=db.prepare('SELECT state_json,revision FROM accounts WHERE login_key=?').get('alice');
    assert.equal(row.revision,2);
    if(purchased){
     assert.equal(save.error,'untrusted_change');assert.equal(JSON.parse(row.state_json).money,90000);assert.equal(biz.get(id).owner,'alice');
     const guard=createProtectedSaveLab(db,accounts);
     assert.equal(guard.save('alice',state,2,'race-old-current-rev-0001').error,'untrusted_change');
     assert.equal(JSON.parse(db.prepare('SELECT state_json FROM accounts WHERE login_key=?').get('alice').state_json).money,90000);
    }else{
     assert.equal(buy.error,'conflict');assert.equal(JSON.parse(row.state_json).money,100000);assert.equal(biz.get(id).owner,null);
    }
   }finally{db.close();}
  }
  console.log('✓ гонка сохранения и покупки: один итог, деньги и владелец согласованы');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
}
