'use strict';
// Demonstrates why direct trading is NOT safe on the live account_save path.
const assert=require('node:assert/strict'),Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessStore}=require('../server/business-store.cjs');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const {createProtectedSaveLab}=require('../server/protected-save-lab.cjs');
const catalogue=require('../server/business-catalogue.json'), id=catalogue.businesses.find(b=>b.id.startsWith('kiosk:')).id;
(async()=>{const db=new Database(':memory:');try{
 const accounts=createAccountStore(db), biz=createBusinessStore(db,{[id]:{price:10000,items:{water:1}}});
 const trade=createBusinessDirectTradeLab(db,catalogue), guard=createProtectedSaveLab(db,accounts);
 for(const name of ['seller','buyer']){assert((await accounts.register(name,'secure-pass-123')).ok);assert(accounts.save(name,{money:100000,kiosks:[],inventory:{}},0).ok);}
 biz.purchaseBusiness('seller',1,id,'purchase-request-00000001');
 const original=JSON.parse(db.prepare('SELECT state_json FROM accounts WHERE login_key=?').get('buyer').state_json);
 const offer=trade.create('seller',2,'buyer',id,5000,'offer-request-0000000001',100);
 trade.accept('buyer',offer.id,1,'accept-request-000000001',200);
 assert.equal(accounts.save('buyer',original,1,'stale-request-0000000001').error,'conflict');
 assert.equal(guard.save('buyer',original,2,'guard-request-0000000001').error,'untrusted_change');
 // With the current live whole-snapshot save, even a *current* revision can
 // restore the pre-purchase money. Never connect the trade until this is fixed.
 assert(accounts.save('buyer',original,2,'unsafe-request-000000001').ok);
 assert.equal(JSON.parse(db.prepare('SELECT state_json FROM accounts WHERE login_key=?').get('buyer').state_json).money,100000);
 assert.equal(biz.get(id).owner,'buyer');
 console.log('✓ выявлен барьер интеграции: свежая ревизия старого снимка возвращает деньги; строгая лабораторная защита отклоняет');
 }finally{db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
