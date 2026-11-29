'use strict';
// Isolated SQLite rehearsal of a lost reply and participant-only recovery.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessStore}=require('../server/business-store.cjs');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
const id=catalogue.businesses.find(x=>x.id.startsWith('kiosk:')).id;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'business-recover-')),file=path.join(dir,'db.sqlite');
let db,accounts,biz,trade;
const request=n=>`recover-request-${String(n).padStart(16,'0')}`;
function start(){db=new Database(file);accounts=createAccountStore(db);biz=createBusinessStore(db,{[id]:{price:10000,items:{water:5}}});trade=createBusinessDirectTradeLab(db,catalogue);}
const fails=(fn,code)=>assert.throws(fn,e=>e.code===code,code);
(async()=>{try{
 start();for(const n of ['seller','buyer','other']){assert((await accounts.register(n,'secure-pass-123')).ok);assert(accounts.save(n,{money:100000,inventory:{},kiosks:[],secret:n},0).ok);}
 biz.purchaseBusiness('seller',1,id,request(1));const o=trade.create('seller',2,'buyer',id,5000,request(2),100);
 assert.equal(trade.status('seller',o.id,200).state.secret,'seller');
 assert.equal(trade.status('buyer',o.id,200).state.secret,'buyer');
 fails(()=>trade.status('other',o.id,200),'offer_not_found');
 fails(()=>trade.recoverAccept('other',o.id,1,request(3)),'offer_not_found');
 const cancelled=trade.recoverAccept('buyer',o.id,1,request(3));
 assert.equal(cancelled.outcome,'cancelled');assert.equal(cancelled.revision,1);assert.equal(cancelled.state.money,100000);
 db.close();start();
 assert.deepEqual(trade.recoverAccept('buyer',o.id,1,request(3)),cancelled);
 fails(()=>trade.accept('buyer',o.id,1,request(3),201),'request_cancelled');
 fails(()=>trade.accept('buyer',o.id,2,request(3),201),'request_reused');
 // Retry as a new intentional acceptance. Simulate a lost reply and later progress.
 const committed=trade.accept('buyer',o.id,1,request(4),202);
 assert.equal(committed.buyerRevision,2);assert.equal(trade.status('seller',o.id,203).state.money,95000);
 const buyerState=trade.status('buyer',o.id,203).state;
 assert(accounts.save('buyer',{...buyerState,health:42},2,request(5)).ok);
 db.close();start();
 const recovered=trade.recoverAccept('buyer',o.id,1,request(4));
 assert.equal(recovered.outcome,'committed');assert.equal(recovered.committedRevision,2);assert.equal(recovered.revision,3);
 assert.equal(recovered.state.money,95000);assert.equal(recovered.state.health,42);assert.equal(recovered.state.secret,'buyer');
 assert.deepEqual(recovered.result,committed);assert.equal(biz.get(id).owner,'buyer');
 assert.equal(trade.status('seller',o.id,300).status,'accepted');assert.equal(trade.status('seller',o.id,300).state.secret,'seller');
 fails(()=>trade.recoverAccept('buyer',o.id,2,request(4)),'request_reused');
 const o2=trade.create('buyer',3,'other',id,1000,request(6),400);
 assert.equal(trade.status('other',o2.id,600400).status,'expired');
 assert.equal(trade.status('other',o2.id,500).status,'open'); // status is read-only
 console.log('✓ восстановление сделки: потеря ответа, отмена задержанного запроса, рестарт, свежий снимок и приватность');
 }finally{try{db?.close()}catch{}fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
