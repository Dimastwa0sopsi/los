'use strict';
// Full recovery coordinator against disposable SQLite, simulated storage and
// cooperative locks. Not a browser or the live server.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3'),{buildSync}=require('esbuild');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessStore}=require('../server/business-store.cjs');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const {createDirectSyncLab}=require('../server/business-direct-sync-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
const id=catalogue.businesses.find(x=>x.id.startsWith('kiosk:')).id;
(async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'direct-coordinator-'));let db;
 try{
  for(const name of ['directBusinessSyncLab','directBusinessJournalLab','directBusinessRecoveryLab'])
   buildSync({entryPoints:[path.join(__dirname,`../src/game/${name}.ts`)],bundle:true,platform:'node',format:'cjs',outfile:path.join(dir,name+'.cjs'),logLevel:'silent'});
  const {DirectBusinessSyncLab}=require(path.join(dir,'directBusinessSyncLab.cjs'));
  const {DirectBusinessJournalLab}=require(path.join(dir,'directBusinessJournalLab.cjs'));
  const {recoverDirectBusinessLab}=require(path.join(dir,'directBusinessRecoveryLab.cjs'));
  for(const mode of ['success','install_failure','lost_ack','clear_failure','cancelled','storage_failure','local_changed','conflicting_view','conflicting_ack','missing']){
   const file=path.join(dir,mode+'.db');db=new Database(file);let accounts=createAccountStore(db);
   let biz=createBusinessStore(db,{[id]:{price:10000,items:{water:1}}});
   let trade=createBusinessDirectTradeLab(db,catalogue),sync=createDirectSyncLab(db,trade,()=>true);
   for(const n of ['seller','buyer']){assert((await accounts.register(n,'secure-pass-123')).ok);assert(accounts.save(n,{money:100000,inventory:{},secret:n},0).ok);}
   biz.purchaseBusiness('seller',1,id,'coordinator-purchase-0001');
   const offer=trade.create('seller',2,'buyer',id,5000,'coordinator-offer-000001',100);
   const initial={money:100000,inventory:{},secret:'buyer'};
   const client=new DirectBusinessSyncLab();assert(client.begin(offer.id,1,initial,true));
   const map=new Map(),store={getItem:k=>map.get(k)??null,setItem:(k,v)=>{if(failWrite)throw Error('quota');map.set(k,v);},removeItem:k=>{if(failRemove)throw Error('remove');map.delete(k);}};
   let failWrite=false,failRemove=mode==='clear_failure';const journal=new DirectBusinessJournalLab(store,'wss://example.test/','buyer');
   if(mode!=='missing')assert(journal.write(null,client.serialize()).ok);
   sync.prepare('seller','s',offer.id,2,200);sync.prepare('buyer','b',offer.id,1,200);
   if(mode==='cancelled')sync.abort('seller','s',offer.id);else sync.accept('buyer','b',offer.id,'coordinator-accept-00001',201);
   const locksHeld=new Set(),locks={request:async(key,opts,cb)=>{if(locksHeld.has(key))return cb(null);locksHeld.add(key);try{return await cb({});}finally{locksHeld.delete(key);}}};
   let local={state:initial,revision:1},installCount=0,ackCount=0,failInstall=mode==='install_failure',dropAck=mode==='lost_ack';
   if(mode==='local_changed')local={state:{...initial,money:5},revision:1};
   const hooks={readLocal:async()=>local,view:async oid=>sync.view('buyer','b',oid,202),
    install:async(state,revision)=>{installCount++;if(failInstall)return false;local={state,revision};return true;},
    acknowledge:async(oid,revision)=>{ackCount++;sync.installed('buyer','b',oid,revision);if(dropAck){dropAck=false;return false;}return true;}};
   const recover=()=>recoverDirectBusinessLab(locks,store,'wss://example.test/','buyer',hooks);
   if(mode==='storage_failure')failWrite=true;
   if(mode==='conflicting_view'||mode==='conflicting_ack'){
    const first=sync.view('buyer','b',offer.id,202);const staged=client.receive(first,initial);assert(staged.ok);
    const existing=journal.read();assert(existing.ok&&existing.raw);
    assert(journal.write(existing.raw,client.serialize()).ok);
    if(mode==='conflicting_ack'){local={state:staged.state,revision:staged.revision};sync.installed('buyer','b',offer.id,staged.revision);}
    hooks.view=async oid=>({...sync.view('buyer','b',oid,202),state:{...first.state,money:1}});
   }
   let result=await recover();failWrite=false;
   if(mode==='success'){assert(result.ok&&result.outcome==='committed');assert.equal(local.state.money,95000);assert.equal(ackCount,1);assert.equal(journal.read().raw,null);}
   if(mode==='cancelled'){assert(result.ok&&result.outcome==='cancelled');assert.equal(local.state.money,100000);assert.equal(ackCount,0);assert.equal(journal.read().raw,null);}
   if(mode==='missing'){assert(!result.ok&&result.error==='journal_missing');assert.equal(ackCount,0);assert.equal(sync.active('buyer','b',202).lock.phase,'committed');}
   if(mode==='local_changed'){assert(!result.ok&&result.error==='local_changed');assert.equal(ackCount,0);assert(journal.read().raw);}
   if(mode==='conflicting_view'){assert(!result.ok&&result.error==='inconsistent_view');assert.equal(ackCount,0);assert(journal.read().manual);}
   if(mode==='conflicting_ack'){assert(!result.ok&&result.error==='manual_recovery');assert.equal(ackCount,0);assert(journal.read().manual);}
   if(mode==='clear_failure'){assert(!result.ok&&result.error==='storage_error');assert.equal(ackCount,1);assert(journal.read().raw);failRemove=false;result=await recover();assert(result.ok&&result.outcome==='committed');assert.equal(ackCount,1);}
   if(mode==='storage_failure'){assert(!result.ok&&result.error==='storage_error');assert.equal(ackCount,0);assert.equal(installCount,0);assert(journal.read().raw);result=await recover();assert(result.ok&&result.outcome==='committed');}
   if(mode==='install_failure'){assert(!result.ok&&result.error==='install_failed');assert.equal(ackCount,0);assert(journal.read().raw);failInstall=false;result=await recover();assert(result.ok&&result.outcome==='committed');}
   if(mode==='lost_ack'){
    assert(!result.ok&&result.error==='ack_unknown');assert.equal(ackCount,1);assert(journal.read().raw);assert.equal(local.revision,2);
    db.close();db=new Database(file);accounts=createAccountStore(db);biz=createBusinessStore(db,{[id]:{price:10000,items:{water:1}}});trade=createBusinessDirectTradeLab(db,catalogue);sync=createDirectSyncLab(db,trade,()=>true);
    result=await recover();assert(result.ok&&result.outcome==='committed');assert.equal(ackCount,1);assert.equal(journal.read().raw,null);
   }
   db.close();db=null;
  }
  console.log('✓ координатор восстановления: SQLite, журнал, потеря ответа, отказ записи/установки и противоречия');
 }finally{db?.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
