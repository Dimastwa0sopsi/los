'use strict';
// Test-only WebSocket adapter and disposable SQLite. Not the live game server.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3'),WebSocket=require('ws'),{buildSync}=require('esbuild');
const {createAccountStore,normalizeLogin}=require('../server/account-store.cjs');
const {createBusinessStore}=require('../server/business-store.cjs');
const {createBusinessDirectTradeLab}=require('../server/business-direct-trade-lab.cjs');
const {createDirectSyncLab}=require('../server/business-direct-sync-lab.cjs');
const {createProtectedSaveLab}=require('../server/protected-save-lab.cjs');
const catalogue=require('../server/business-catalogue.json');
const id=catalogue.businesses.find(b=>b.id.startsWith('kiosk:')).id;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'direct-network-')),file=path.join(dir,'db.sqlite');
const req=n=>`business-network-${String(n).padStart(16,'0')}`,password='test-password-secure';
let db,accounts,biz,trade,sync,guard,wss,port,sessions,dropAccept=false,dropInstalled=false;
const clients=new Set();
async function start(){
 db=new Database(file);accounts=createAccountStore(db);biz=createBusinessStore(db,{[id]:{price:10000,items:{water:5}}});
 trade=createBusinessDirectTradeLab(db,catalogue);guard=createProtectedSaveLab(db,accounts);sessions=new Map();
 sync=createDirectSyncLab(db,trade,(name,socket)=>{
  const current=sessions.get(name);return !!current && current.readyState===WebSocket.OPEN && (socket===null||socket===current);
 });
 wss=new WebSocket.Server({host:'127.0.0.1',port:0});await new Promise(r=>wss.once('listening',r));port=wss.address().port;
 wss.on('connection',ws=>{
  let actor=null,busy=false;ws.send(JSON.stringify({type:'hello'}));
  ws.on('message',async raw=>{
   let m;try{m=JSON.parse(String(raw));}catch{return;}
   if(m.type==='auth' && !actor && !busy){
    busy=true;const r=await accounts.login(m.name,m.password);busy=false;if(ws.readyState!==WebSocket.OPEN)return;
    if(!r.ok){ws.send(JSON.stringify({type:'auth',ok:false}));return;}
    actor=normalizeLogin(r.login);const old=sessions.get(actor);sessions.set(actor,ws);if(old && old!==ws)old.terminate();
    ws.send(JSON.stringify({type:'auth',ok:true,state:r.state,revision:r.revision}));return;
   }
   if(!actor || sessions.get(actor)!==ws)return;
   let result;
   try{
    if(m.type==='buy')result=sync.withUnlocked(actor,ws,()=>biz.purchaseBusiness(actor,m.revision,m.businessId,m.requestId));
    else if(m.type==='offer')result=sync.withUnlocked(actor,ws,()=>trade.create(actor,m.revision,m.buyer,m.businessId,m.price,m.requestId,100));
    else if(m.type==='prepare')result=sync.prepare(actor,ws,m.offerId,m.revision,200);
    else if(m.type==='accept'){
     result=sync.accept(actor,ws,m.offerId,m.requestId,201);
     const seller=sessions.get(result.seller);if(seller?.readyState===WebSocket.OPEN)seller.send(JSON.stringify({type:'changed',offerId:result.id}));
     if(dropAccept){dropAccept=false;return;}
    }
    else if(m.type==='view')result=sync.view(actor,ws,m.offerId,202);
    else if(m.type==='active')result=sync.active(actor,ws,202);
    else if(m.type==='installed'){
     result=sync.installed(actor,ws,m.offerId,m.revision);
     if(dropInstalled){dropInstalled=false;return;}
    }
    else if(m.type==='abort')result=sync.abort(actor,ws,m.offerId);
    else if(m.type==='save')result=sync.withUnlocked(actor,ws,()=>guard.save(actor,m.state,m.revision,m.requestId));
    else return;
    ws.send(JSON.stringify({type:m.type,ok:true,result}));
   }catch(e){ws.send(JSON.stringify({type:m.type,ok:false,error:e.code||'internal'}));}
  });
  ws.on('close',()=>{if(actor && sessions.get(actor)===ws)sessions.delete(actor);});
 });
}
async function stop(){for(const c of clients)c.ws.terminate();clients.clear();if(wss)await new Promise(r=>wss.close(r));wss=null;db?.close();db=null;}
function connect(){
 const ws=new WebSocket(`ws://127.0.0.1:${port}`),queue=[],waiters=[];
 ws.on('message',raw=>{const m=JSON.parse(String(raw)),i=waiters.findIndex(w=>w.type===m.type);if(i>=0)waiters.splice(i,1)[0].resolve(m);else queue.push(m);});
 const next=type=>new Promise((resolve,reject)=>{const i=queue.findIndex(m=>m.type===type);if(i>=0)return resolve(queue.splice(i,1)[0]);const w={type,resolve};waiters.push(w);setTimeout(()=>{const j=waiters.indexOf(w);if(j>=0){waiters.splice(j,1);reject(Error('timeout '+type));}},5000).unref();});
 const c={ws,next,send:m=>ws.send(JSON.stringify(m))};clients.add(c);return c;
}
async function login(name,pass=password){const c=connect();await c.next('hello');c.send({type:'auth',name,password:pass});return {c,reply:await c.next('auth')};}
async function call(c,type,data={}){c.send({type,...data});return c.next(type);}
(async()=>{try{
 buildSync({entryPoints:[path.join(__dirname,'../src/game/directBusinessSyncLab.ts')],bundle:true,platform:'node',format:'cjs',outfile:path.join(dir,'client.cjs'),logLevel:'silent'});
 const {DirectBusinessSyncLab}=require(path.join(dir,'client.cjs'));
 await start();for(const n of ['seller','buyer','other']){assert((await accounts.register(n,password)).ok);assert(accounts.save(n,{money:100000,kiosks:[],inventory:{},secret:n},0).ok);}
 const bad=await login('seller','wrong-password');assert(!bad.reply.ok);bad.c.ws.terminate();
 const sellerLogin=await login('seller'),buyerLogin=await login('buyer');
 let seller=sellerLogin.c,buyer=buyerLogin.c,other=(await login('other')).c;
 let sellerLocal=sellerLogin.reply.state,buyerLocal=buyerLogin.reply.state;
 let sellerClient=new DirectBusinessSyncLab(),buyerClient=new DirectBusinessSyncLab();
 const bought=await call(seller,'buy',{revision:1,businessId:id,requestId:req(1),actor:'other'});assert(bought.ok);assert.equal(biz.get(id).owner,'seller');
 assert.deepEqual((await call(seller,'buy',{revision:1,businessId:id,requestId:req(1)})).result,bought.result);
 const sellerAfterPurchase=await login('seller');seller=sellerAfterPurchase.c;sellerLocal=sellerAfterPurchase.reply.state;
 let r=await call(other,'buy',{revision:1,businessId:id,requestId:req(7)});assert.equal(r.error,'owned');
 const created=await call(seller,'offer',{revision:2,buyer:'buyer',businessId:id,price:5000,requestId:req(2)});assert(created.ok);const offerId=created.result.id;
 r=await call(other,'prepare',{offerId,revision:1,actor:'seller'});assert.equal(r.error,'offer_not_found');
 assert(sellerClient.begin(offerId,2,sellerLocal,true));assert(buyerClient.begin(offerId,1,buyerLocal,true));
 r=await call(buyer,'prepare',{offerId,revision:1,actor:'seller'});assert(r.ok);
 r=await call(buyer,'save',{state:{money:1},revision:1,requestId:req(3)});assert.equal(r.error,'sync_locked');
 r=await call(buyer,'accept',{offerId,requestId:req(4)});assert.equal(r.error,'both_not_ready');
 assert((await call(seller,'prepare',{offerId,revision:2})).ok);
 // Test transport drops the response *after* the transaction, not the mutation.
 dropAccept=true;buyer.send({type:'accept',offerId,requestId:req(4),actor:'other'});
 assert.equal((await seller.next('changed')).offerId,offerId);assert.equal(biz.get(id).owner,'buyer');
 const sellerJournal=sellerClient.serialize(),buyerJournal=buyerClient.serialize();
 await stop();await start();seller=(await login('seller')).c;buyer=(await login('buyer')).c;other=(await login('other')).c;
 sellerClient=new DirectBusinessSyncLab();buyerClient=new DirectBusinessSyncLab();
 assert(sellerClient.restore(sellerJournal)&&buyerClient.restore(buyerJournal));
 r=await call(other,'view',{offerId,actor:'buyer'});assert.equal(r.error,'offer_not_found');
 r=await call(other,'active',{actor:'buyer'});assert.equal(r.result,null,'other actor cannot discover buyer lock');
 const s=await call(seller,'active'),b=await call(buyer,'active');
 assert.equal(s.result.id,offerId);assert.equal(b.result.id,offerId);
 assert.equal(s.result.status,'accepted');assert.equal(s.result.state.secret,'seller');assert.equal(s.result.state.money,95000);
 assert.equal(b.result.state.secret,'buyer');assert.equal(b.result.state.money,95000);assert.equal(b.result.lock.phase,'committed');
 const bInstall=buyerClient.receive(b.result,buyerLocal),sInstall=sellerClient.receive(s.result,sellerLocal);
 assert(bInstall.ok&&sInstall.ok);buyerLocal=bInstall.state;sellerLocal=sInstall.state;
 assert(buyerClient.blocked&&sellerClient.blocked);
 r=await call(buyer,'installed',{offerId,revision:1});assert.equal(r.error,'conflict');
 r=await call(buyer,'save',{state:{...b.result.state,money:100000},revision:b.result.revision,requestId:req(5)});assert.equal(r.error,'sync_locked');
 // Lost installation acknowledgement: inspect the persisted lock and snapshot.
 dropInstalled=true;buyer.send({type:'installed',offerId,revision:b.result.revision});
 const afterAck=await call(buyer,'view',{offerId});assert.equal(afterAck.result.lock,null);assert.equal(afterAck.result.state.money,95000);
 assert(buyerClient.confirmLostAck(afterAck.result,buyerLocal));
 const ack=await call(seller,'installed',{offerId,revision:s.result.revision});assert(ack.ok);
 assert(sellerClient.installed(offerId,ack.result.revision,sellerLocal,ack.ok));assert(!buyerClient.blocked&&!sellerClient.blocked);
 r=await call(buyer,'save',{state:{...b.result.state,money:100000},revision:b.result.revision,requestId:req(6)});
 assert.equal(r.result.error,'untrusted_change');
 // Replaced session cannot issue further operations; new authenticated connection works.
 const newBuyer=(await login('buyer')).c;await new Promise(resolve=>buyer.ws.readyState===WebSocket.CLOSED?resolve():buyer.ws.once('close',resolve));
 assert((await call(newBuyer,'view',{offerId})).ok);
 console.log('✓ прямые сделки на тестовом WebSocket: вход, подмена, две стороны, потеря ответа, рестарт и защита сохранений');
 }finally{await stop();fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
