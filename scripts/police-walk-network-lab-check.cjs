'use strict';
// Network harness uses test sessions/spawns; it is not the live server.
const assert=require('node:assert/strict'),{WebSocket,WebSocketServer}=require('ws');
const {createPoliceWalkSimulationLab}=require('../server/police-walk-simulation-lab.cjs');
const {createPoliceWalkGatewayLab}=require('../server/police-walk-gateway-lab.cjs');
(async()=>{
 let now=1000;const bindings=new WeakMap(),active=new Map(),clients=new Set();let server;
 const sim=createPoliceWalkSimulationLab({clock:()=>now,spawnFor:actor=>({x:actor==='alice'?0:50,y:0,z:0}),clearSegment:()=>true,sessionActive:(a,s)=>active.get(a)?.session===s,canMove:()=>true});
 const gateway=createPoliceWalkGatewayLab(sim,ws=>{const s=bindings.get(ws);return s && active.get(s.actor)===s?s:null;});
 try{
  server=new WebSocketServer({host:'127.0.0.1',port:0});await new Promise(r=>server.once('listening',r));
  server.on('connection',ws=>ws.on('message',raw=>{let p;try{p=JSON.parse(raw);}catch{return;}
   // Test-only authentication; production must validate real sessions.
   if(p.type==='login' && ['alice','bob'].includes(p.actor) && p.password==='test'){
    const s={actor:p.actor,session:`session-${p.actor}`,active:true};bindings.set(ws,s);active.set(s.actor,s);sim.attach(s.actor,s.session);return ws.send(JSON.stringify({ok:true}));
   }
   ws.send(JSON.stringify(gateway(ws,p)));
  }));
  const connect=async()=>{const ws=new WebSocket(`ws://127.0.0.1:${server.address().port}`);clients.add(ws);await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});return ws;};
  const ask=(ws,p)=>new Promise((r,j)=>{ws.once('message',m=>r(JSON.parse(m)));ws.once('error',j);ws.send(JSON.stringify(p));});
  const a=await connect(),b=await connect();assert.equal((await ask(a,{type:'walk_status'})).error,'unauthorized');
  assert((await ask(a,{type:'login',actor:'alice',password:'test'})).ok);assert((await ask(b,{type:'login',actor:'bob',password:'test'})).ok);
  assert.equal((await ask(b,{type:'walk_status',actor:'alice'})).error,'invalid_operation');
  assert.equal((await ask(b,{type:'walk_input',seq:1,x:0,z:0,actor:'alice'})).error,'invalid_operation');
  for(const type of ['attach','walk_tick','teleport'])assert.equal((await ask(a,{type,x:999,z:999})).error,'invalid_operation');
  assert((await ask(a,{type:'walk_input',seq:1,x:1,z:0})).ok);
  now+=100;sim.step('alice');const result=await ask(a,{type:'walk_status'});assert(Math.abs(result.player.x-.4)<1e-8);assert(!JSON.stringify(result).includes('session-alice'));
  assert.equal((await ask(b,{type:'walk_status'})).player.x,50);
  active.delete('alice');assert.equal((await ask(a,{type:'walk_input',seq:2,x:1,z:0})).error,'unauthorized');assert.equal((await ask(a,{type:'walk_status'})).error,'unauthorized');
  console.log('✓ лабораторная сеть движения: сессии, чужой игрок, подмена координат, ввод и серверный тик');
 }finally{for(const ws of clients)ws.terminate();if(server)await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
