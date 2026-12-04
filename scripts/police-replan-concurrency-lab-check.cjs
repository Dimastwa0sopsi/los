'use strict';
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const Database=require('better-sqlite3');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceTransportOriginLab}=require('../server/police-transport-origin-lab.cjs');
const {createPoliceTransportReplanLab}=require('../server/police-transport-replan-lab.cjs');
function world(version){return {worldVersion:version,clearVehicle:()=>true,planTransport:(p,station)=>({version:1,routeReady:true,stationId:station,worldVersion:version,points:[{x:p.x,z:p.z},{x:10,z:0}]}),verifyTransport(p,station,plan){return JSON.stringify(this.planTransport(p,station))===JSON.stringify(plan);}};}
if(!isMainThread){
 let db;try{
  db=new Database(workerData.file,{timeout:5000});const custody=createPoliceCustodyStoreLab(db,()=>2000),old=world('old'),currentWorld=world('new');
  const r=createPoliceTransportReplanLab({db,custody,currentWorld,oldWorldFor:v=>v==='old'?old:null,clock:()=>2000});
  parentPort.postMessage({ready:true});const gate=new Int32Array(workerData.gate);Atomics.wait(gate,0,0,10000);
  if(Atomics.load(gate,0)!==1)throw Error('test barrier timeout');
  parentPort.postMessage({result:r.replan('alice',workerData.id)});
 }catch(e){parentPort.postMessage({error:String(e)});}finally{if(db)db.close();}
}else{
 const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {createAccountStore}=require('../server/account-store.cjs');
 (async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'police-concurrency-')),file=path.join(dir,'db');let db;const workers=[];
  try{
   db=new Database(file);db.pragma('journal_mode = WAL');assert((await createAccountStore(db).register('alice','testing-password')).ok);
   const custody=createPoliceCustodyStoreLab(db,()=>1000),old=world('old');
   const ledger=createPoliceTransportOriginLab({db,custody,world:old,clock:()=>1000,resolvePatrol:()=>({id:'car',x:0,z:0,active:true,hasDriver:true,pursuit:true,sirens:true,speed:0,updatedAt:1000})});
   const capture=ledger.capture('alice',7,'car',old.planTransport({x:0,z:0},7));assert(capture.ok);
   const gate=new SharedArrayBuffer(4),ready=[];
   for(let i=0;i<2;i++){
    const w=new Worker(__filename,{workerData:{file,id:capture.state.custodyId,gate}});workers.push(w);
    ready.push(new Promise((resolve,reject)=>{
     const timeout=setTimeout(()=>reject(Error('worker timeout')),15000);let readyResolve;
     const onMessage=m=>{if(m.ready){readyResolve?.();return;}if(m.error){clearTimeout(timeout);reject(Error(m.error));}else if(m.result){clearTimeout(timeout);resolve(m.result);}};
     w.on('message',onMessage);w.once('error',reject);w.once('exit',code=>{if(code!==0){clearTimeout(timeout);reject(Error(`worker exit ${code}`));}});
     w.ready=new Promise(r=>{readyResolve=r});
    }));
   }
   await Promise.race([Promise.all(workers.map(w=>w.ready)),...ready.map(p=>p.then(()=>{throw Error('worker finished before barrier');}))]);Atomics.store(new Int32Array(gate),0,1);Atomics.notify(new Int32Array(gate),0,2);
   const results=await Promise.all(ready);assert(results.every(r=>r.ok));assert.equal(results.filter(r=>r.replay===false).length,1);assert.equal(results.filter(r=>r.replay===true).length,1);
   assert.equal(db.prepare('SELECT count(*) n FROM police_transport_replan_audit_lab').get().n,1);assert.equal(custody.read('alice').state.phase,'transport');
   assert.equal(db.prepare('SELECT world_version FROM police_transport_origin_lab WHERE login_key=?').get('alice').world_version,'new');
   console.log('✓ конкурентное восстановление: два отдельных потока, один переход и одна запись журнала');
  }finally{await Promise.all(workers.map(w=>w.terminate()));if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
 })().catch(e=>{console.error(e);process.exitCode=1});
}
