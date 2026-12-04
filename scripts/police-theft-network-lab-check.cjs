'use strict';
/* Laboratory WebSocket harness, test-only positions. Not the game server. */
const assert=require('node:assert/strict'),Database=require('better-sqlite3'),{randomUUID}=require('node:crypto'),{WebSocket,WebSocketServer}=require('ws');
const {createAccountStore,normalizeLogin}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceVehicleTheftLab}=require('../server/police-vehicle-theft-lab.cjs');
const {createPoliceVehicleTheftGatewayLab}=require('../server/police-vehicle-theft-gateway-lab.cjs');
const {createPoliceWalkSimulationLab}=require('../server/police-walk-simulation-lab.cjs');
(async()=>{
 let server,db;const sockets=new Set();
 try {
  db=new Database(':memory:');const accounts=createAccountStore(db);for(const actor of ['alice','bob'])assert((await accounts.register(actor,'testing-password')).ok);
  let now=10000,dropNext=false;const active=new Map(),bindings=new WeakMap(),clock=()=>now;
  const custody=createPoliceCustodyStoreLab(db,clock);
  const walk=createPoliceWalkSimulationLab({clock,spawnFor:()=>({x:1,y:0,z:0}),sessionActive:(a,s)=>active.get(a)?.session===s,canMove:a=>custody.read(a).state?.phase==='free',clearSegment:()=>true});
  const lab=createPoliceVehicleTheftLab({db,custody,clock,resolvePlayer:a=>walk.snapshot(a),sessionActive:(a,s)=>active.get(a)?.session===s,clearContact:()=>true});
  assert(lab.spawn('police1',{x:0,y:0,z:0}).ok);assert(lab.spawn('police2',{x:0,y:0,z:0}).ok);
  const gateway=createPoliceVehicleTheftGatewayLab(lab,ws=>{const s=bindings.get(ws);return s&&active.get(s.actor)===s?s:null;},clock);
  server=new WebSocketServer({host:'127.0.0.1',port:0});await new Promise(r=>server.once('listening',r));
  server.on('connection',ws=>{let busy=false;ws.on('message',async raw=>{
   let p;try{p=JSON.parse(raw);}catch{return;}
   if(p.type==='login'){
    if(bindings.has(ws)||busy)return ws.send(JSON.stringify({ok:false,error:'session'}));busy=true;const res=await accounts.login(p.name,p.password);busy=false;
    if(!res.ok)return ws.send(JSON.stringify({ok:false,error:'credentials'}));
    const actor=normalizeLogin(res.login),old=active.get(actor);if(old)walk.detach(actor,old.session);
    const s={actor,session:randomUUID(),active:true};active.set(actor,s);bindings.set(ws,s);assert(walk.attach(actor,s.session).ok);return ws.send(JSON.stringify({ok:true}));
   }
   const response=gateway(ws,p);
   if(dropNext && p.type==='police_theft_request' && response.outcome==='committed'){dropNext=false;ws.close();return;}
   ws.send(JSON.stringify(response));
  });});
  const connect=async()=>{const ws=new WebSocket(`ws://127.0.0.1:${server.address().port}`);sockets.add(ws);await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j)});return ws;};
  const ask=(ws,p)=>new Promise((r,j)=>{const onError=e=>{ws.off('message',onMessage);j(e);};const onMessage=raw=>{ws.off('error',onError);r(JSON.parse(raw));};ws.once('message',onMessage);ws.once('error',onError);ws.send(JSON.stringify(p));});
  let a=await connect();const b=await connect();
  assert.equal((await ask(a,{type:'wanted_status'})).error,'unauthorized');
  assert((await ask(a,{type:'login',name:'alice',password:'testing-password'})).ok);assert((await ask(b,{type:'login',name:'bob',password:'testing-password'})).ok);
  const q={type:'police_theft_request',requestId:'network-theft-req-0001',vehicleId:'police1'};
  assert.equal((await ask(b,{...q,actor:'alice'})).error,'invalid_operation');
  assert.equal((await ask(a,{...q,x:0,z:0,wanted:3})).error,'invalid_operation');
  assert.equal((await ask(a,{type:'spawn',vehicleId:'police3'})).error,'invalid_operation');
  dropNext=true;const closed=new Promise(r=>a.once('close',r));a.send(JSON.stringify(q));await closed;
  a=await connect();assert((await ask(a,{type:'login',name:'alice',password:'testing-password'})).ok);
  const rec=await ask(a,{...q,type:'police_theft_recover'});assert.equal(rec.outcome,'committed');assert.equal(rec.current.stars,2);assert.equal((await ask(a,{type:'wanted_status'})).stars,2);
  assert.equal((await ask(b,q)).error,'vehicle_unavailable');assert.equal((await ask(b,{type:'wanted_status'})).stars,0);
  const delayed={type:'police_theft_recover',requestId:'network-theft-req-0002',vehicleId:'police2'};
  assert.equal((await ask(b,delayed)).outcome,'cancelled');assert.equal((await ask(b,{...delayed,type:'police_theft_request'})).outcome,'cancelled');
  now+=1000;for(let i=0;i<8;i++)assert.notEqual((await ask(b,{...delayed,requestId:`network-cancel-req-${String(i).padStart(4,'0')}`})).error,'rate_limited');
  assert.equal((await ask(b,delayed)).error,'rate_limited');
  console.log('✓ лабораторная сеть угона: пароль, чужой аккаунт, потеря ответа, отмена и ограничение запросов');
 }finally{for(const ws of sockets)ws.terminate();if(server)await new Promise(r=>server.close(r));if(db)db.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
