'use strict';
// Session resolver and client installation are mocked. Disposable SQLite only.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessStore}=require('../server/business-store.cjs');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const {createDirectSyncLab}=require('../server/business-direct-sync-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
const id=catalogue.businesses.find(x=>x.id.startsWith('kiosk:')).id;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biz-sync-')),file=path.join(dir,'db.sqlite');
const sessions=new Map([['seller','seller-1'],['buyer','buyer-1'],['other','other-1']]);
const resolver=(actor,session)=>sessions.has(actor)&&(session===null||sessions.get(actor)===session);
const req=n=>`business-sync-request-${String(n).padStart(16,'0')}`;
let db,accounts,biz,trade,sync;
function start(){db=new Database(file);accounts=createAccountStore(db);biz=createBusinessStore(db,{[id]:{price:10000,items:{water:5}}});trade=createBusinessDirectTradeLab(db,catalogue);sync=createDirectSyncLab(db,trade,resolver);}
function fails(fn,code){assert.throws(fn,e=>e.code===code,code);}
function guardedSave(name,state,revision,request){return sync.withUnlocked(name,sessions.get(name),()=>accounts.save(name,state,revision,request));}
(async()=>{try{
 start();for(const n of ['seller','buyer','other']){assert((await accounts.register(n,'secure-pass-123')).ok);assert(accounts.save(n,{money:100000,kiosks:[],inventory:{},secret:n},0).ok);}
 biz.purchaseBusiness('seller',1,id,req(1));const o=trade.create('seller',2,'buyer',id,5000,req(2),100);
 fails(()=>sync.prepare('other','other-1',o.id,1,200),'offer_not_found');
 fails(()=>sync.prepare('buyer','seller-1',o.id,1,200),'invalid_session');
 sync.prepare('seller','seller-1',o.id,2,200);
 const active=sync.active('seller','seller-1',200);
 assert.equal(active.id,o.id);assert.equal(active.lock.phase,'ready');assert.equal(active.state.secret,'seller');
 assert.equal(sync.active('other','other-1',200),null,'unrelated actor sees no lock');
 fails(()=>sync.active('seller','other-1',200),'invalid_session');
 fails(()=>sync.active('seller','seller-1',-1),'invalid_request');
 fails(()=>guardedSave('seller',{money:1},2,req(3)),'sync_locked');
 fails(()=>sync.accept('buyer','buyer-1',o.id,req(4),200),'both_not_ready');
 sync.prepare('buyer','buyer-1',o.id,1,200);
 sessions.delete('seller');fails(()=>sync.accept('buyer','buyer-1',o.id,req(4),200),'seller_offline');
 // Locks outlive process restart; reconnect must use the new authenticated session.
 db.close();start();fails(()=>guardedSave('buyer',{money:100000},1,req(5)),'sync_locked');
 sessions.set('seller','seller-2');fails(()=>sync.view('seller','seller-1',o.id,200),'invalid_session');
 // A failed transfer or sync bookkeeping write rolls back the whole transaction.
 db.exec("CREATE TRIGGER fail_sync BEFORE UPDATE ON direct_sync_locks WHEN NEW.actor='buyer' AND NEW.phase='committed' BEGIN SELECT RAISE(ABORT,'injected'); END");
 assert.throws(()=>sync.accept('buyer','buyer-1',o.id,req(4),200),/injected/);
 assert.equal(biz.get(id).owner,'seller');assert.equal(sync.view('seller','seller-2',o.id,200).lock.phase,'ready');
 db.exec('DROP TRIGGER fail_sync');
 const result=sync.accept('buyer','buyer-1',o.id,req(4),201);assert.equal(result.status,'accepted');assert.equal(biz.get(id).owner,'buyer');
 fails(()=>sync.abort('seller','seller-2',o.id),'already_committed_or_closed');
 fails(()=>guardedSave('buyer',{money:100000},2,req(6)),'sync_locked');
 // Simulate lost responses and both reconnections. Snapshots contain only each actor's data.
 sessions.set('buyer','buyer-2');sessions.delete('seller');db.close();start();sessions.set('seller','seller-3');
 const b=sync.active('buyer','buyer-2',202),s=sync.active('seller','seller-3',202);
 assert.equal(b.id,o.id);assert.equal(s.id,o.id); // local offer IDs may have been lost
 assert.equal(b.state.money,95000);assert.equal(s.state.money,95000);assert.equal(b.state.secret,'buyer');assert.equal(s.state.secret,'seller');
 assert.equal(b.lock.phase,'committed');assert.equal(s.lock.phase,'committed');
 fails(()=>sync.installed('buyer','buyer-2',o.id,1),'conflict');
 assert(sync.installed('buyer','buyer-2',o.id,b.revision).ok);
 fails(()=>guardedSave('seller',s.state,s.revision,req(7)),'sync_locked');
 assert(sync.installed('seller','seller-3',o.id,s.revision).ok);
 assert.equal(sync.active('seller','seller-3',202),null);assert.equal(sync.active('buyer','buyer-2',202),null);
 assert(guardedSave('buyer',b.state,b.revision,req(8)).ok);
 // In a new offer, abortion atomically unfreezes both and a late accept fails.
 const o2=trade.create('buyer',3,'seller',id,1000,req(9),300);
 sync.prepare('buyer','buyer-2',o2.id,3,300);sync.prepare('seller','seller-3',o2.id,3,300);
 assert(sync.abort('seller','seller-3',o2.id).ok);
 fails(()=>sync.accept('seller','seller-3',o2.id,req(10),301),'both_not_ready');
 assert.equal(sync.view('buyer','buyer-2',o2.id,301).status,'cancelled');
 fails(()=>sync.prepare('buyer','buyer-2',o2.id,3,301),'offer_closed');
 fails(()=>sync.prepare('seller','seller-3',o2.id,3,301),'offer_closed');
 sync.assertUnlocked('seller');sync.assertUnlocked('buyer');assert.equal(biz.get(id).owner,'buyer');
 // A separately cancelled offer must not strand ready locks forever.
 const o3=trade.create('buyer',3,'seller',id,1000,req(12),302);
 sync.prepare('buyer','buyer-2',o3.id,3,302);sync.prepare('seller','seller-3',o3.id,3,302);
 fails(()=>sync.view('buyer','buyer-2',o2.id,302),'sync_locked');
 fails(()=>sync.view('seller','seller-3',o2.id,302),'sync_locked');
 assert.equal(trade.cancel('buyer',o3.id,req(11)).status,'cancelled');
 assert(sync.abort('seller','seller-3',o3.id).ok);sync.assertUnlocked('buyer');sync.assertUnlocked('seller');
 console.log('✓ синхронизация сделки: заморозка, разрыв, рестарт, снимки обеих сторон, отказ и поздний запрос');
 }finally{try{db?.close()}catch{}fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
