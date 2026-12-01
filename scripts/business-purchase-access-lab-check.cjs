'use strict';
// Simulated trusted presence only. This does not test or secure game movement.
const assert=require('node:assert/strict'),Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessStore}=require('../server/business-store.cjs');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const {createDirectSyncLab}=require('../server/business-direct-sync-lab.cjs');
const {createBusinessPurchaseAccessLab}=require('../server/business-purchase-access-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
(async()=>{const db=new Database(':memory:');try{
 const def=catalogue.businesses.find(x=>x.id.startsWith('kiosk:'));
 const accounts=createAccountStore(db),biz=createBusinessStore(db,{[def.id]:{price:10000,items:{water:1}}});
 const sync=createDirectSyncLab(db,createBusinessDirectTradeLab(db,catalogue),(actor,session)=>actor==='alice'&&session==='trusted-session');
 assert((await accounts.register('alice','secure-pass-123')).ok);assert(accounts.save('alice',{money:100000,kiosks:[],inventory:{}},0).ok);
 const req='access-buy-request-000001';let time=10000,presence;
 const buy=createBusinessPurchaseAccessLab(db,biz,sync,catalogue,()=>presence,()=>time,{radius:4,maxAge:3000});
 const invoke=(session='trusted-session',id=def.id)=>buy('alice',session,1,id,req);
 const fails=(fn,code)=>assert.throws(fn,e=>e.code===code);
 const unchanged=()=>{const row=db.prepare("SELECT revision,state_json FROM accounts WHERE login_key='alice'").get();assert.equal(row.revision,1);assert.equal(JSON.parse(row.state_json).money,100000);assert.equal(biz.get(def.id).owner,null);assert.equal(db.prepare('SELECT COUNT(*) n FROM business_requests').get().n,0);};
 fails(()=>invoke(),'presence_unavailable');unchanged();
 presence={actor:'alice',sessionId:'trusted-session',x:def.x,z:def.z,observedAt:time};
 fails(()=>invoke('another-session'),'invalid_session');unchanged();
 fails(()=>invoke('trusted-session','kiosk:999999'),'invalid_business');unchanged();
 for(const patch of [{actor:'other'},{sessionId:'old-session'},{observedAt:time+1},{observedAt:time-3001},{x:NaN},{z:Infinity}]){
  const old=presence;presence={...old,...patch};fails(()=>invoke(),'presence_unavailable');unchanged();presence=old;
 }
 presence={...presence,x:def.x+4.01};fails(()=>invoke(),'too_far');unchanged();
 presence={...presence,x:def.x+4};
 db.prepare("INSERT INTO direct_sync_locks VALUES ('alice',?,1,'ready')").run('a'.repeat(32));
 fails(()=>invoke(),'sync_locked');unchanged();db.prepare('DELETE FROM direct_sync_locks').run();
 const bought=invoke();assert.equal(bought.owner,'alice');assert.equal(bought.revision,2);
 assert.equal(JSON.parse(db.prepare("SELECT state_json FROM accounts WHERE login_key='alice'").get().state_json).money,90000);
 assert.deepEqual(invoke(),bought); // retry at a still-valid trusted location
 time+=3001;fails(()=>invoke(),'presence_unavailable'); // retry requires fresh presence, not a second charge
 assert.equal(JSON.parse(db.prepare("SELECT state_json FROM accounts WHERE login_key='alice'").get().state_json).money,90000);
 console.log('✓ лаборатория доступа: сессия, близость, свежесть, отсутствие изменений при отказе и повтор');
 }finally{db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
