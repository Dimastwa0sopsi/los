'use strict';
// Isolated transport experiment, NOT the game server. This mock does not
// authorize proximity or trusted vehicle positions and must never be deployed.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {WebSocket,WebSocketServer}=require('ws');
const {createAccountStore}=require('../server/account-store.cjs');
const {createProtectedSaveLab}=require('../server/protected-save-lab.cjs');
const {createTrunkTransferLab}=require('../server/trunk-transfer-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'trunk-network-lab-'));let db,server;const sockets=new Set();
 try {
  db=new Database(path.join(dir,'accounts.db'));const accounts=createAccountStore(db);
  for(const name of ['alice','bob']){
   assert((await accounts.register(name,'test-password')).ok);
   assert(accounts.save(name,{money:100,inventory:{water:10},vehicles:[{uid:'car1',type:'sedan',trunk:{}}]},0).ok);
  }
  const trunk=createTrunkTransferLab(db,accounts,new Set(['water']),x=>x==='sedan');
  const save=createProtectedSaveLab(db,accounts);
  server=new WebSocketServer({host:'127.0.0.1',port:0});await new Promise(resolve=>server.once('listening',resolve));
  server.on('connection',ws=>{
   let actor=null;let loginPending=false;
   ws.on('message',async raw=>{
    let p;try{p=JSON.parse(raw);}catch{return;}
    try {
     if(p.type==='login'){
      if(actor || loginPending)return ws.send(JSON.stringify({ok:false,error:'session'}));
      loginPending=true;
      const result=await accounts.login(p.name,p.password);loginPending=false;
      if(result.ok)actor=result.login.normalize('NFKC').trim().toLowerCase();
      return ws.send(JSON.stringify(result.ok?{ok:true}:{ok:false,error:'credentials'}));
     }
     if(!actor)return ws.send(JSON.stringify({ok:false,error:'unauthorized'}));
     if(p.type==='transfer' || p.type==='recover'){
      const q=p.request??{},args=[actor,q.revision,q.requestId,q.uid,q.item,q.amount,q.direction];
      const result=p.type==='transfer'?trunk.transfer(...args):trunk.recover(...args);
      // Drop a successful response to model a broken connection after commit.
      if(p.drop===true){ws.close();return;}
      return ws.send(JSON.stringify(result));
     }
     if(p.type==='save')return ws.send(JSON.stringify(save.save(actor,p.state,p.revision,p.saveId)));
     ws.send(JSON.stringify({ok:false,error:'invalid'}));
    } catch {if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({ok:false,error:'internal'}));}
   });
  });
  const connect=async()=>{const ws=new WebSocket(`ws://127.0.0.1:${server.address().port}`);sockets.add(ws);await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject)});return ws;};
  const ask=(ws,p)=>new Promise((resolve,reject)=>{ws.once('message',raw=>resolve(JSON.parse(raw)));ws.once('error',reject);ws.send(JSON.stringify(p));});
  let ws=await connect();
  const q={requestId:'trunk-network-request-001',revision:1,uid:'car1',item:'water',amount:3,direction:'put'};
  assert.equal((await ask(ws,{type:'transfer',name:'alice',request:q})).error,'unauthorized');
  assert.equal((await ask(ws,{type:'login',name:'alice',password:'wrong'})).error,'credentials');
  assert((await ask(ws,{type:'login',name:'alice',password:'test-password'})).ok);
  let result=await ask(ws,{type:'transfer',name:'bob',request:q});
  assert(result.ok);assert.equal(result.state.inventory.water,7);assert.equal(result.state.vehicles[0].trunk.water,3);
  assert.equal((await accounts.login('bob','test-password')).state.inventory.water,10,'имя из пакета не должно менять другой аккаунт');
  assert.equal((await ask(ws,{type:'transfer',request:q})).replay,true);
  const corrupt={...result.state,inventory:{water:999}};
  assert.equal((await ask(ws,{type:'save',revision:2,saveId:'network-save-000000001',state:corrupt})).error,'untrusted_change');
  const lost={...q,revision:2,requestId:'trunk-network-request-002',amount:2,direction:'take'};
  const closed=new Promise(resolve=>ws.once('close',resolve));ws.send(JSON.stringify({type:'transfer',request:lost,drop:true}));await closed;
  ws=await connect();assert((await ask(ws,{type:'login',name:'alice',password:'test-password'})).ok);
  result=await ask(ws,{type:'recover',request:lost});assert.equal(result.outcome,'committed');assert.equal(result.state.inventory.water,9);assert.equal(result.state.vehicles[0].trunk.water,1);
  const delayed={...q,revision:3,requestId:'trunk-network-request-003',amount:1};
  result=await ask(ws,{type:'recover',request:delayed});assert.equal(result.outcome,'cancelled');
  assert.equal((await ask(ws,{type:'transfer',request:delayed})).error,'cancelled');
  assert.equal((await ask(ws,{type:'transfer',request:q})).error,'stale_receipt');
  assert.equal((await accounts.login('alice','test-password')).state.inventory.water,9);
  const bob1=await connect(),bob2=await connect();
  assert((await ask(bob1,{type:'login',name:'bob',password:'test-password'})).ok);
  assert((await ask(bob2,{type:'login',name:'bob',password:'test-password'})).ok);
  const requests=[{...q,requestId:'trunk-network-bob-000001',amount:7},{...q,requestId:'trunk-network-bob-000002',amount:7}];
  const simultaneous=await Promise.all([ask(bob1,{type:'transfer',request:requests[0]}),ask(bob2,{type:'transfer',request:requests[1]})]);
  assert.equal(simultaneous.filter(r=>r.ok).length,1);assert.equal(simultaneous.filter(r=>r.error==='conflict').length,1);
  const bobState=(await accounts.login('bob','test-password')).state;
  assert.equal(bobState.inventory.water,3);assert.equal(bobState.vehicles[0].trunk.water,7);
  console.log('✓ изолированная сеть: сессия, чужое имя, перенос, потеря ответа, переподключение, отмена и конфликт двух клиентов');
 } finally {
  for(const ws of sockets)ws.terminate();
  if(server)await new Promise(resolve=>server.close(resolve));
  if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1});
