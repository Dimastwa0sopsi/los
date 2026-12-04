'use strict';
/* Mock network gateway for the isolated custody lab. There is no live game
 * connection and the simulation snapshots below are trusted test fixtures. */
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {WebSocket,WebSocketServer}=require('ws');const Database=require('better-sqlite3');
const {createAccountStore,normalizeLogin}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab,SENTENCE_MS}=require('../server/police-custody-store-lab.cjs');
const {createPoliceCustodyCoordinatorLab}=require('../server/police-custody-coordinator-lab.cjs');
const {createCustodyGatewayLab}=require('../server/police-custody-gateway-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'police-net-')),file=path.join(dir,'db');let db,server;const clients=new Set();
 try{
  db=new Database(file);const accounts=createAccountStore(db);
  for(const name of ['alice','bob']){assert((await accounts.register(name,'test-password')).ok);assert(accounts.save(name,{money:100,wanted:0},0).ok);}
  let now=10000,arrival=null;const c={actor:'alice',session:'session-a',wanted:3,active:true,interior:false,inVehicle:false,player:{x:0,y:0,z:0,speed:0,updatedAt:now},patrol:{id:'patrol-1',active:true,hasDriver:true,pursuit:true,sirens:true,x:1,y:0,z:0,speed:0,updatedAt:now}};
  const store=createPoliceCustodyStoreLab(db,()=>now);
  const coordinator=createPoliceCustodyCoordinatorLab({store,clock:()=>now,resolveCapture:()=>c,resolveArrival:()=>arrival,planRoute:()=>({stationId:9,routeReady:true}),clearContact:()=>true,sessionActive:()=>true});
  const active=new Map(),bindings=new WeakMap();const handler=createCustodyGatewayLab(coordinator,ws=>{const actor=bindings.get(ws);return actor&&active.get(actor)===ws?{actor,active:true}:null;});
  server=new WebSocketServer({host:'127.0.0.1',port:0});await new Promise(r=>server.once('listening',r));
  server.on('connection',ws=>{let busy=false;ws.on('message',async raw=>{
   let msg;try{msg=JSON.parse(raw);}catch{return;}
   if(msg.type==='login'){
    if(bindings.has(ws)||busy)return ws.send(JSON.stringify({ok:false,error:'session'}));busy=true;
    const r=await accounts.login(msg.name,msg.password);busy=false;
    if(r.ok){const actor=normalizeLogin(r.login);bindings.set(ws,actor);active.set(actor,ws);}
    return ws.send(JSON.stringify(r.ok?{ok:true}:{ok:false,error:'credentials'}));
   }
   ws.send(JSON.stringify(handler(ws,msg)));
  });ws.on('close',()=>{const actor=bindings.get(ws);if(actor&&active.get(actor)===ws)active.delete(actor);});});
  const connect=async()=>{const ws=new WebSocket(`ws://127.0.0.1:${server.address().port}`);clients.add(ws);await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j)});return ws;};
  const ask=(ws,obj)=>new Promise((r,j)=>{ws.once('message',raw=>r(JSON.parse(raw)));ws.once('error',j);ws.send(JSON.stringify(obj));});
  const alice=await connect(),bob=await connect();
  assert.equal((await ask(alice,{type:'custody_status'})).error,'unauthorized');
  assert((await ask(alice,{type:'login',name:'alice',password:'test-password'})).ok);
  assert((await ask(bob,{type:'login',name:'bob',password:'test-password'})).ok);
  for(let i=0;i<=3;i++){if(i)now+=1000;c.player.updatedAt=now;c.patrol.updatedAt=now;coordinator.tick('alice');}
  const a=await ask(alice,{type:'custody_status'});assert.equal(a.state.phase,'transport');
  assert.equal((await ask(bob,{type:'custody_status',actor:'alice'})).error,'invalid_operation');
  assert.equal((await ask(bob,{type:'custody_status'})).state.phase,'free');
  for(const type of ['capture','arrive','release','custody_tick','account_save'])assert.equal((await ask(alice,{type,custodyId:a.state.custodyId,stationId:9})).error,'invalid_operation');
  const alice2=await connect();assert((await ask(alice2,{type:'login',name:'alice',password:'test-password'})).ok);
  assert.equal((await ask(alice,{type:'custody_status'})).error,'unauthorized');assert.equal((await ask(alice2,{type:'custody_status'})).state.custodyId,a.state.custodyId);
  arrival={actor:'alice',custodyId:a.state.custodyId,stationId:9,active:true,updatedAt:now,patrol:{x:0,y:0,z:0},station:{x:0,y:0,z:0},speed:0,routeComplete:true};
  assert.equal(coordinator.tick('alice').state.phase,'jailed');
  assert.equal((await ask(alice2,{type:'release'})).error,'invalid_operation');
  // A normal (untrusted) account save cannot remove the separate custody row.
  assert(accounts.save('alice',{money:100,wanted:0,soloCustody:{phase:'free'}},1).ok);
  assert.equal((await ask(alice2,{type:'custody_status'})).state.phase,'jailed');
  const secondDb=new Database(file);try{assert.equal(createPoliceCustodyStoreLab(secondDb,()=>now).read('alice').state.phase,'jailed');}finally{secondDb.close();}
  now+=SENTENCE_MS;assert.equal(coordinator.tick('alice').state.phase,'free');
  assert.equal((await ask(alice2,{type:'custody_status'})).state.phase,'free');
  console.log('✓ лабораторная сеть: чужой аккаунт, подмена имени, закрытый API переходов, замена сессии и сохранение срока');
 }finally{for(const ws of clients)ws.terminate();if(server)await new Promise(r=>server.close(r));if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
