'use strict';
// Isolated websocket experiment: positions/open state are simulated, NOT live.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {WebSocket,WebSocketServer}=require('ws');
const {createAccountStore}=require('../server/account-store.cjs');
const {createProtectedSaveLab}=require('../server/protected-save-lab.cjs');
const {createTrunkAccessLab}=require('../server/trunk-access-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'trunk-private-'));let db,server;const sockets=[];
 try{
  db=new Database(path.join(dir,'db'));const accounts=createAccountStore(db);
  for(const [name,uid,item] of [['alice','alicecar','water'],['bob','bobcar','bread']]){
   assert((await accounts.register(name,'testing-password')).ok);
   assert(accounts.save(name,{money:100,inventory:{water:5},vehicles:[{uid,type:'sedan',trunk:{[item]:2}}]},0).ok);
  }
  const now=20000;
  const contexts=new Map(['alice','bob'].map((actor,i)=>[actor,{player:{actor,active:true,interior:'',inVehicle:false,x:0,y:0,z:-2,updatedAt:now},vehicle:{owner:actor,uid:i?'bobcar':'alicecar',type:'sedan',listed:false,lidPresent:true,x:0,y:0,z:0,heading:0,speed:0,updatedAt:now,open:true,openedAt:18000}}]));
  const lab=createTrunkAccessLab(db,accounts,new Set(['water','bread']),new Map([['sedan',{length:4,openMs:1150}]]),(actor,uid)=>{const c=contexts.get(actor);return c?.vehicle.uid===uid?c:null;},()=>now);
  const save=createProtectedSaveLab(db,accounts);
  server=new WebSocketServer({host:'127.0.0.1',port:0});await new Promise(r=>server.once('listening',r));
  server.on('connection',ws=>{let actor=null,busy=false;ws.on('message',async raw=>{
   let p;try{p=JSON.parse(raw);}catch{return;}
   if(p.type==='login'){
    if(actor||busy)return ws.send(JSON.stringify({ok:false,error:'session'}));busy=true;
    const r=await accounts.login(p.name,p.password);busy=false;if(r.ok)actor=r.login.normalize('NFKC').trim().toLowerCase();
    return ws.send(JSON.stringify(r.ok?{ok:true}:{ok:false,error:'credentials'}));
   }
   if(!actor)return ws.send(JSON.stringify({ok:false,error:'unauthorized'}));
   const q=p.request??{};let result;
   if(p.type==='inspect')result=lab.inspect(actor,q.uid);
   else if(p.type==='transfer')result=lab.transfer(actor,q.revision,q.id,q.uid,q.item,q.amount,q.direction);
   else if(p.type==='recover')result=lab.recover(actor,q.revision,q.id,q.uid,q.item,q.amount,q.direction);
   else if(p.type==='save')result=save.save(actor,q.state,q.revision,q.id);
   else result={ok:false,error:'invalid'};
   ws.send(JSON.stringify(result));
  });});
  const connect=async()=>{const ws=new WebSocket(`ws://127.0.0.1:${server.address().port}`);sockets.push(ws);await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j)});return ws;};
  const ask=(ws,p)=>new Promise((r,j)=>{ws.once('message',m=>r(JSON.parse(m)));ws.once('error',j);ws.send(JSON.stringify(p));});
  const a=await connect(),b=await connect();
  assert.equal((await ask(a,{type:'inspect',request:{uid:'alicecar'}})).error,'unauthorized');
  assert((await ask(a,{type:'login',name:'alice',password:'testing-password'})).ok);
  assert((await ask(b,{type:'login',name:'bob',password:'testing-password'})).ok);
  const own=await ask(a,{type:'inspect',request:{uid:'alicecar'}});assert.deepEqual(own,{ok:true,uid:'alicecar',trunk:{water:2},count:2});
  const foreign=await ask(b,{type:'inspect',name:'alice',request:{uid:'alicecar'}});assert(!foreign.ok);assert(!JSON.stringify(foreign).includes('water'));
  const q={id:'trunk-private-req-00001',revision:1,uid:'alicecar',item:'water',amount:1,direction:'take'};
  assert(!(await ask(b,{type:'transfer',name:'alice',request:q})).ok);
  const recovery=await ask(b,{type:'recover',name:'alice',request:q});
  assert.equal(recovery.outcome,'cancelled');assert.equal(recovery.state.vehicles[0].uid,'bobcar');assert(!JSON.stringify(recovery).includes('alicecar'));
  contexts.get('alice').vehicle.open=false;assert.equal((await ask(a,{type:'inspect',request:{uid:'alicecar'}})).error,'closed');
  contexts.get('alice').vehicle.open=true;const moved=await ask(a,{type:'transfer',request:q});assert(moved.ok);assert.equal(moved.state.vehicles[0].trunk.water,1);
  const tampered=structuredClone(moved.state);tampered.inventory.water=999;
  assert.equal((await ask(a,{type:'save',request:{state:tampered,revision:2,id:'private-save-000000001'}})).error,'untrusted_change');
  assert.equal((await ask(a,{type:'inspect',request:{uid:'alicecar'}})).trunk.water,1);
  assert.deepEqual((await ask(b,{type:'inspect',request:{uid:'bobcar'}})).trunk,{bread:2});
  console.log('✓ лабораторная сеть багажника: чтение только владельцем, чужой ID, перенос и защита снимка');
 }finally{for(const ws of sockets)ws.terminate();if(server)await new Promise(r=>server.close(r));if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
