'use strict';
// Disposable SQLite only. This does not test an authenticated live game.
const assert=require('node:assert/strict'), fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessStore}=require('../server/business-store.cjs');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
const id=catalogue.businesses.find(x=>x.id.startsWith('kiosk:')).id;
const config={[id]:{price:10000,items:{water:5}}};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'los-direct-trade-')),file=path.join(dir,'db.sqlite');
const req=n=>`direct-trade-request-${String(n).padStart(16,'0')}`;
let db,accounts,biz,trade;
function start(){db=new Database(file);accounts=createAccountStore(db);biz=createBusinessStore(db,config);trade=createBusinessDirectTradeLab(db,catalogue);}
function snapshot(n){const r=db.prepare('SELECT state_json,revision FROM accounts WHERE login_key=?').get(n);return {state:JSON.parse(r.state_json),revision:r.revision};}
function fails(fn,code){assert.throws(fn,e=>e.code===code,code);}
(async()=>{try{
 start();
 for(const n of ['seller','buyer','other']) {assert((await accounts.register(n,'secure-pass-123')).ok);assert(accounts.save(n,{money:100000,inventory:{},kiosks:[],properties:[],vehicles:[]},0).ok);}
 biz.purchaseBusiness('seller',1,id,req(1));
 fails(()=>trade.create('other',1,'buyer',id,5000,req(2),100),'not_owner');
 fails(()=>trade.create('seller',2,'seller',id,5000,req(3),100),'same_actor');
 fails(()=>trade.create('seller',2,'buyer',id,-1,req(3),100),'invalid_price');
 const o=trade.create('seller',2,'buyer',id,5000,req(4),100);
 assert.deepEqual(trade.create('seller',2,'buyer',id,5000,req(4),200),o);
 fails(()=>trade.create('seller',2,'buyer',id,6000,req(4),200),'request_reused');
 fails(()=>trade.create('seller',2,'other',id,5000,req(5),200),'offer_exists');
 fails(()=>trade.accept('other',o.id,1,req(6),200),'offer_not_found');
 fails(()=>trade.cancel('other',o.id,req(7)),'offer_not_found');
 fails(()=>trade.accept('buyer',o.id,0,req(8),200),'conflict');
 // Insufficient funds, balance overflow and an outstanding delivery all fail closed.
 const setMoney=(n,m)=>{const a=snapshot(n);db.prepare('UPDATE accounts SET state_json=? WHERE login_key=?').run(JSON.stringify({...a.state,money:m}),n);};
 setMoney('buyer',4999);fails(()=>trade.accept('buyer',o.id,1,req(19),200),'insufficient_funds');setMoney('buyer',100000);
 setMoney('seller',2147483647);fails(()=>trade.accept('buyer',o.id,1,req(20),200),'money_limit');setMoney('seller',90000);
 db.prepare("INSERT INTO business_deliveries(business_id,owner,quantity,fee,status,created_at) VALUES (?, 'seller',1,1000,'open',100)").run(id);
 fails(()=>trade.accept('buyer',o.id,1,req(21),200),'delivery_open');
 db.prepare('DELETE FROM business_deliveries WHERE business_id=?').run(id);
 // A failed write after registry transfer must roll back both balances and ownership.
 db.exec("CREATE TRIGGER direct_fail BEFORE UPDATE ON accounts WHEN NEW.login_key='buyer' BEGIN SELECT RAISE(ABORT,'injected'); END");
 assert.throws(()=>trade.accept('buyer',o.id,1,req(9),200),/injected/);
 assert.equal(biz.get(id).owner,'seller');assert.equal(snapshot('seller').state.money,90000);assert.equal(snapshot('buyer').state.money,100000);
 assert.equal(db.prepare('SELECT status FROM direct_business_offers WHERE id=?').get(o.id).status,'open');
 db.exec('DROP TRIGGER direct_fail'); db.close();start();
 const result=trade.accept('buyer',o.id,1,req(9),201);
 assert.equal(result.status,'accepted');assert.equal(biz.get(id).owner,'buyer');assert.equal(biz.get(id).stock,100);
 assert.equal(snapshot('seller').state.money,95000);assert.equal(snapshot('buyer').state.money,95000);
 db.close();start();assert.deepEqual(trade.accept('buyer',o.id,1,req(9),202),result);
 fails(()=>trade.accept('buyer',o.id,2,req(10),202),'offer_closed');
 fails(()=>trade.accept('buyer',o.id,2,req(9),202),'request_reused');
 // Expiry and cancellation never move funds or ownership.
 const o2=trade.create('buyer',2,'other',id,1000,req(11),300);
 fails(()=>trade.accept('other',o2.id,1,req(12),600300),'offer_expired');
 const o3=trade.create('buyer',2,'other',id,1000,req(13),600300);
 assert.equal(trade.cancel('buyer',o3.id,req(14)).status,'cancelled');
 assert.deepEqual(trade.cancel('buyer',o3.id,req(14)),{id:o3.id,status:'cancelled'});
 fails(()=>trade.accept('other',o3.id,1,req(15),600301),'offer_closed');
 assert.equal(biz.get(id).owner,'buyer');
 // Seller revision changed: reject instead of overwriting the seller's latest snapshot.
 const o4=trade.create('buyer',2,'other',id,1000,req(16),700000);
 assert(accounts.save('buyer',{...snapshot('buyer').state,health:77},2,req(17)).ok);
 fails(()=>trade.accept('other',o4.id,1,req(18),700001),'conflict');
 assert.equal(snapshot('buyer').state.health,77);assert.equal(biz.get(id).owner,'buyer');
 console.log('✓ прямая продажа бизнеса: согласие покупателя, откаты, повторы, рестарт, сроки и ревизии (изолированная SQLite)');
 }finally{try{db?.close();}catch{}fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
