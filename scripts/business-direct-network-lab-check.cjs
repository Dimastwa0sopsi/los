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
let db,accounts,biz,trade,sync,guard,wss,port,sessions,dropAccept=false,dropInstalled=false,dropAbort=false;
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
    else if(m.type==='abort'){
     result=sync.abort(actor,ws,m.offerId);
     if(dropAbort){dropAbort=false;return;}
    }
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
 for(const [name,file] of [['client','directBusinessSyncLab'],['journal','directBusinessJournalLab'],['tab-lock','economyTabLockLab'],['recovery','directBusinessRecoveryLab']])
  buildSync({entryPoints:[path.join(__dirname,`../src/game/${file}.ts`)],bundle:true,platform:'node',format:'cjs',outfile:path.join(dir,`${name}.cjs`),logLevel:'silent'});
 const {DirectBusinessSyncLab}=require(path.join(dir,'client.cjs'));
 const {DirectBusinessJournalLab}=require(path.join(dir,'journal.cjs'));
 const {withEconomyTabLock}=require(path.join(dir,'tab-lock.cjs'));
 const {recoverDirectBusinessLab}=require(path.join(dir,'recovery.cjs'));
 // In-memory storage and locks simulate cooperative tabs; NOT browser APIs.
 const entries=new Map(),held=new Set();let failWrite=false;
 const storage={getItem:k=>entries.get(k)??null,setItem:(k,v)=>{if(failWrite)throw Error('quota');entries.set(k,v);},removeItem:k=>entries.delete(k)};
 const locks={request:async(key,opts,cb)=>{if(held.has(key))return cb(null);held.add(key);try{return await cb({name:key});}finally{held.delete(key);}}};
 const sellerDisk=new DirectBusinessJournalLab(storage,'wss://example.test/','seller'),buyerDisk=new DirectBusinessJournalLab(storage,'wss://example.test/','buyer');
 let releaseBuyer,enterBuyer;const buyerAcquired=new Promise(r=>{enterBuyer=r;}),buyerGate=new Promise(r=>{releaseBuyer=r;});
 const buyerLock=withEconomyTabLock(locks,'wss://example.test/','buyer',async()=>{enterBuyer();await buyerGate;});
 await buyerAcquired;const second=await withEconomyTabLock(locks,'wss://example.test/','buyer',async()=>{throw Error('must not run');});assert(!second.ok&&second.error==='busy');
 let releaseSeller,enterSeller;const sellerAcquired=new Promise(r=>{enterSeller=r;}),sellerGate=new Promise(r=>{releaseSeller=r;});
 const sellerLock=withEconomyTabLock(locks,'wss://example.test/','seller',async()=>{enterSeller();await sellerGate;});await sellerAcquired;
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
 let sellerJournal=sellerClient.serialize(),buyerJournal=buyerClient.serialize();
 assert(sellerDisk.write(null,sellerJournal).ok&&buyerDisk.write(null,buyerJournal).ok,'persist before prepare');
 r=await call(buyer,'prepare',{offerId,revision:1,actor:'seller'});assert(r.ok);
 r=await call(buyer,'save',{state:{money:1},revision:1,requestId:req(3)});assert.equal(r.error,'sync_locked');
 r=await call(buyer,'accept',{offerId,requestId:req(4)});assert.equal(r.error,'both_not_ready');
 assert((await call(seller,'prepare',{offerId,revision:2})).ok);
 // Test transport drops the response *after* the transaction, not the mutation.
 dropAccept=true;buyer.send({type:'accept',offerId,requestId:req(4),actor:'other'});
 assert.equal((await seller.next('changed')).offerId,offerId);assert.equal(biz.get(id).owner,'buyer');
 await stop();await start();seller=(await login('seller')).c;buyer=(await login('buyer')).c;other=(await login('other')).c;
 sellerClient=new DirectBusinessSyncLab();buyerClient=new DirectBusinessSyncLab();
 const sellerRead=sellerDisk.read(),buyerRead=buyerDisk.read();
 assert(sellerRead.ok&&buyerRead.ok&&sellerRead.raw&&buyerRead.raw);
 assert(sellerClient.restore(sellerRead.raw)&&buyerClient.restore(buyerRead.raw));
 r=await call(other,'view',{offerId,actor:'buyer'});assert.equal(r.error,'offer_not_found');
 r=await call(other,'active',{actor:'buyer'});assert.equal(r.result,null,'other actor cannot discover buyer lock');
 const s=await call(seller,'active'),b=await call(buyer,'active');
 assert.equal(s.result.id,offerId);assert.equal(b.result.id,offerId);
 assert.equal(s.result.status,'accepted');assert.equal(s.result.state.secret,'seller');assert.equal(s.result.state.money,95000);
 assert.equal(b.result.state.secret,'buyer');assert.equal(b.result.state.money,95000);assert.equal(b.result.lock.phase,'committed');
 const bInstall=buyerClient.receive(b.result,buyerLocal),sInstall=sellerClient.receive(s.result,sellerLocal);
 assert(bInstall.ok&&sInstall.ok);
 const bStaged=buyerClient.serialize(),sStaged=sellerClient.serialize();
 failWrite=true;assert(!buyerDisk.write(buyerJournal,bStaged).ok,'failed storage keeps operation frozen');failWrite=false;
 assert.equal((await call(buyer,'active')).result.lock.phase,'committed','do not acknowledge when journal fails');
 assert(buyerClient.blocked&&sellerClient.blocked);
 assert(buyerDisk.write(buyerJournal,bStaged).ok&&sellerDisk.write(sellerJournal,sStaged).ok,'persist staged snapshot before installation');
 buyerJournal=bStaged;sellerJournal=sStaged;
 // Installation and its persistence are simulated: there is no real game here.
 buyerLocal=bInstall.state;sellerLocal=sInstall.state;
 r=await call(buyer,'installed',{offerId,revision:1});assert.equal(r.error,'conflict');
 r=await call(buyer,'save',{state:{...b.result.state,money:100000},revision:b.result.revision,requestId:req(5)});assert.equal(r.error,'sync_locked');
 // Lost installation acknowledgement: inspect the persisted lock and snapshot.
 dropInstalled=true;buyer.send({type:'installed',offerId,revision:b.result.revision});
 // Wait for the next ordered response to prove installation was processed,
 // then restart before the lost acknowledgement is recovered.
 const ackProbe=await call(buyer,'view',{offerId});assert.equal(ackProbe.result.lock,null);
 await stop();await start();seller=(await login('seller')).c;buyer=(await login('buyer')).c;
 const pendingBuyer=buyerDisk.read(),pendingSeller=sellerDisk.read();assert(pendingBuyer.ok&&pendingSeller.ok&&pendingBuyer.raw&&pendingSeller.raw);
 // Simulate closing frozen clients; recovery now obtains the tab lock itself.
 releaseBuyer();releaseSeller();assert((await buyerLock).ok&&(await sellerLock).ok);
 const sellerHooks={
  readLocal:async()=>({state:sellerLocal,revision:s.result.revision}),
  view:async oid=>{const reply=await call(seller,'view',{offerId:oid});if(!reply.ok)throw Error('view failed');return reply.result;},
  install:async(state,revision)=>{assert.equal(revision,s.result.revision);sellerLocal=state;return true;},
  acknowledge:async(oid,revision)=>(await call(seller,'installed',{offerId:oid,revision})).ok,
 };
 const buyerHooks={
  readLocal:async()=>({state:buyerLocal,revision:b.result.revision}),
  view:async oid=>{const reply=await call(buyer,'view',{offerId:oid});if(!reply.ok)throw Error('view failed');return reply.result;},
  install:async()=>{throw Error('lost ack must not reinstall');},
  acknowledge:async()=>{throw Error('lost ack must not acknowledge twice');},
 };
 const wrongSessionHooks={...buyerHooks,view:async oid=>{const reply=await call(other,'view',{offerId:oid});if(!reply.ok)throw Error('view failed');return reply.result;}};
 // The old 'other' connection died with the restart; log it in again.
 other=(await login('other')).c;
 const denied=await recoverDirectBusinessLab(locks,storage,'wss://example.test/','buyer',wrongSessionHooks);
 assert(!denied.ok&&denied.error==='work_error');assert(buyerDisk.read().raw,'unauthorized recovery retains journal');
 const buyerRecovery=await recoverDirectBusinessLab(locks,storage,'wss://example.test/','buyer',buyerHooks);
 failWrite=true;const failedSeller=await recoverDirectBusinessLab(locks,storage,'wss://example.test/','seller',sellerHooks);failWrite=false;
 assert(!failedSeller.ok&&failedSeller.error==='storage_error');
 assert.equal((await call(seller,'active')).result.lock.phase,'committed','failed journal write sends no ack');
 const sellerRecovery=await recoverDirectBusinessLab(locks,storage,'wss://example.test/','seller',sellerHooks);
 assert(buyerRecovery.ok&&buyerRecovery.outcome==='committed');assert(sellerRecovery.ok&&sellerRecovery.outcome==='committed');
 assert.equal(buyerDisk.read().raw,null);assert.equal(sellerDisk.read().raw,null);
 r=await call(buyer,'save',{state:{...b.result.state,money:100000},revision:b.result.revision,requestId:req(6)});
 assert.equal(r.result.error,'untrusted_change');
 // Replaced session cannot issue further operations; new authenticated connection works.
 const newBuyer=(await login('buyer')).c;await new Promise(resolve=>buyer.ws.readyState===WebSocket.CLOSED?resolve():buyer.ws.once('close',resolve));
 assert((await call(newBuyer,'view',{offerId})).ok);buyer=newBuyer;
 // A later offer loses its abort response. Neither journal may be cleared
 // until a fresh, durable cancelled view confirms both locks are absent.
 const reverse=await call(buyer,'offer',{revision:b.result.revision,buyer:'seller',businessId:id,price:1000,requestId:req(8)});
 assert(reverse.ok);const reverseId=reverse.result.id;
 buyerClient=new DirectBusinessSyncLab();sellerClient=new DirectBusinessSyncLab();
 assert(buyerClient.begin(reverseId,b.result.revision,buyerLocal,true));
 assert(sellerClient.begin(reverseId,s.result.revision,sellerLocal,true));
 buyerJournal=buyerClient.serialize();sellerJournal=sellerClient.serialize();
 const prepBuyer=await withEconomyTabLock(locks,'wss://example.test/','buyer',async()=>{
  assert(buyerDisk.write(null,buyerJournal).ok);
  assert((await call(buyer,'prepare',{offerId:reverseId,revision:b.result.revision})).ok);
 });
 const prepSeller=await withEconomyTabLock(locks,'wss://example.test/','seller',async()=>{
  assert(sellerDisk.write(null,sellerJournal).ok);
  assert((await call(seller,'prepare',{offerId:reverseId,revision:s.result.revision})).ok);
 });
 assert(prepBuyer.ok&&prepSeller.ok); // simulate both clients closing while frozen
 dropAbort=true;seller.send({type:'abort',offerId:reverseId});
 const abortProbe=await call(seller,'view',{offerId:reverseId});assert.equal(abortProbe.result.status,'cancelled');
 await stop();await start();seller=(await login('seller')).c;buyer=(await login('buyer')).c;
 const recoveryHooks=(connection,state,revision)=>({
  readLocal:async()=>({state,revision}),
  view:async oid=>{const reply=await call(connection,'view',{offerId:oid});if(!reply.ok)throw Error('view failed');return reply.result;},
  install:async()=>{throw Error('cancel must not install');},
  acknowledge:async()=>{throw Error('cancel must not acknowledge');},
 });
 const recoveredBuyer=await recoverDirectBusinessLab(locks,storage,'wss://example.test/','buyer',recoveryHooks(buyer,buyerLocal,b.result.revision));
 const recoveredSeller=await recoverDirectBusinessLab(locks,storage,'wss://example.test/','seller',recoveryHooks(seller,sellerLocal,s.result.revision));
 assert(recoveredBuyer.ok&&recoveredBuyer.outcome==='cancelled');assert(recoveredSeller.ok&&recoveredSeller.outcome==='cancelled');
 assert.equal((await call(buyer,'prepare',{offerId:reverseId,revision:b.result.revision})).error,'offer_closed');
 assert.equal(buyerDisk.read().raw,null);assert.equal(sellerDisk.read().raw,null);assert.equal(biz.get(id).owner,'buyer');
 console.log('✓ тестовый WebSocket: две стороны, журналы, координатор отмены, потеря ответов и рестарт');
 }finally{await stop();fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
