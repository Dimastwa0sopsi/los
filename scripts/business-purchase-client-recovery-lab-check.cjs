'use strict';
// Simulated client/server coordination; no browser, real sessions or live game.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3'),{buildSync}=require('esbuild');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBusinessStore}=require('../server/business-store.cjs');
(async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'purchase-client-recovery-'));let db;
 try{
  for(const name of ['economyBarrier','economyJournal'])buildSync({entryPoints:[path.join(__dirname,'../src/game',name+'.ts')],bundle:true,platform:'node',format:'cjs',outfile:path.join(dir,name+'.cjs'),logLevel:'silent'});
  const {EconomyBarrier}=require(path.join(dir,'economyBarrier.cjs')),{EconomyJournal}=require(path.join(dir,'economyJournal.cjs'));
  const entries=new Map(),storage={getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k)};
  const file=path.join(dir,'db'),catalog={'kiosk:0':{price:10000,items:{water:1}},'kiosk:1':{price:12000,items:{water:1}}};
  db=new Database(file);let accounts=createAccountStore(db),biz=createBusinessStore(db,catalog);
  assert((await accounts.register('alice','secure-pass-123')).ok);const initial={money:100000,inventory:{water:2}};assert(accounts.save('alice',initial,0).ok);
  let journal=new EconomyJournal(storage,'wss://example.test/','alice'),barrier=new EconomyBarrier();
  const req={requestId:'business-client-request-0001',revision:1,action:'buy_business',payload:{id:'kiosk:0'}};
  assert(barrier.begin(req,true,initial));assert(journal.write(req));
  const purchase=biz.purchaseBusiness('alice',1,req.payload.id,req.requestId);assert.equal(purchase.revision,2); // reply lost
  db.close();db=new Database(file);accounts=createAccountStore(db);biz=createBusinessStore(db,catalog);
  journal=new EconomyJournal(storage,'wss://example.test/','alice');const pending=journal.read();assert(pending.ok&&pending.request);
  barrier=new EconomyBarrier();assert(barrier.begin(pending.request,true,initial));assert(barrier.blocked);
  const recovered={ok:true,...biz.recoverPurchase('alice',1,'kiosk:0',req.requestId)};
  assert.equal(recovered.outcome,'committed');
  assert(!barrier.acceptRecovery({...recovered,requestId:'wrong-request-0000000'},initial).ok);assert(barrier.blocked);
  assert(!barrier.acceptRecovery(recovered,{...initial,money:123}).ok);assert(barrier.blocked);
  const result=barrier.acceptRecovery(recovered,initial);assert(result.ok);assert.equal(result.state.money,90000);
  assert(!barrier.installed(req.requestId,initial,result.revision));assert(barrier.blocked);
  assert(barrier.installed(req.requestId,result.state,result.revision));assert(journal.clear(req.requestId));
  const current=result.state;
  const delayed={requestId:'business-client-request-0002',revision:2,action:'buy_business',payload:{id:'kiosk:1'}};
  barrier=new EconomyBarrier();assert(barrier.begin(delayed,true,current));assert(journal.write(delayed));
  const cancelled={ok:true,...biz.recoverPurchase('alice',2,'kiosk:1',delayed.requestId)};
  assert.equal(cancelled.outcome,'cancelled');
  assert.throws(()=>biz.purchaseBusiness('alice',2,'kiosk:1',delayed.requestId),e=>e.code==='request_cancelled');
  const applied=barrier.acceptRecovery(cancelled,current);assert(applied.ok);assert.equal(applied.state.money,90000);
  assert(barrier.installed(delayed.requestId,applied.state,applied.revision));assert(journal.clear(delayed.requestId));
  for(const payload of [{id:'kiosk:01'},{id:'kiosk:0',price:1},{id:'kiosk:0',x:1},{id:'__proto__'}])
   assert(!journal.write({...delayed,requestId:'business-client-request-0003',payload}));
  const failing={...storage,setItem:()=>{throw Error('quota');}};
  assert(!new EconomyJournal(failing,'wss://example.test/','alice').write(delayed));
  console.log('✓ покупка: лабораторный журнал и барьер при потере ответа, перезапуске и отмене');
 }finally{db?.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
