'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {WebSocket,WebSocketServer}=require('ws');
const {createImpactCandidateLab}=require('../server/vehicle-impact-candidate-lab.cjs');
const {createImpactLedgerLab}=require('../server/vehicle-impact-ledger-lab.cjs');
const {createImpactCoordinatorLab}=require('../server/vehicle-impact-coordinator-lab.cjs');
const {createImpactGatewayLab}=require('../server/vehicle-impact-gateway-lab.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'impact-ws-')),file=path.join(dir,'test.db');
let db,server;const sockets=[];
(async()=>{
 db=new Database(file);let ledger=createImpactLedgerLab(db);db.prepare('INSERT INTO impact_lab_health(id,hp) VALUES (?,?)').run('bob',100);
 const active=new Map(),sessions=new WeakMap();let clock=2100,clear=true;
 const vehicle={id:'car1',driver:'alice',session:'A',world:'street',frame:5,from:1000,to:2000,start:{x:0,z:-10},end:{x:0,z:10},heading:0,endHeading:0,len:4,wid:2,y0:0,y1:2,maxSpeed:25};
 const target={id:'bob',kind:'player',world:'street',frame:5,from:1000,to:2000,start:{x:0,z:0},end:{x:0,z:0},heading:0,endHeading:0,len:.8,wid:.8,y0:0,y1:2,maxSpeed:8};
 const setup=()=>{
  const evaluate=createImpactCandidateLab({resolveVehicle:()=>vehicle,resolveTarget:()=>target,clearPath:()=>clear,now:()=>clock,maxAgeMs:250});
  const coordinator=createImpactCoordinatorLab({authorize:(d,s)=>active.get(d)===s,authorizeHealth:(id,s)=>active.get(id)===s,evaluate,ledger,damageFor:()=>25});
  return createImpactGatewayLab({coordinator,sessionFor:ws=>{const p=sessions.get(ws);return p&&active.get(p.driver)===p.session?p:null;}});
 };
 let gateway=setup();
 server=new WebSocketServer({host:'127.0.0.1',port:0});await new Promise(resolve=>server.once('listening',resolve));
 server.on('connection',(ws,req)=>{
  // Fixture only: the URL is NOT real authentication. Active sessions are
  // controlled by this test and do not represent the live server's security.
  const u=new URL(req.url,'http://localhost'),driver=u.searchParams.get('driver'),session=u.searchParams.get('session');
  sessions.set(ws,{driver,session});
  ws.on('message',buf=>ws.send(JSON.stringify(gateway.handle(ws,buf.toString()))));
 });
 const connect=async(driver,session)=>{active.set(driver,session);const ws=new WebSocket(`ws://127.0.0.1:${server.address().port}/?driver=${driver}&session=${session}`);sockets.push(ws);await new Promise((ok,fail)=>{ws.once('open',ok);ws.once('error',fail)});return ws;};
 const call=(ws,msg)=>new Promise((resolve,reject)=>{ws.once('message',raw=>resolve(JSON.parse(raw.toString())));ws.send(typeof msg==='string'?msg:JSON.stringify(msg),err=>{if(err)reject(err);});});
 const alice=await connect('alice','A'),bob=await connect('bob','B'),eve=await connect('eve','E');
 const req={eventId:'server-event-1',driver:'alice',session:'A',targetId:'bob',frame:5};
 assert.deepEqual(await call(alice,{type:'impact',...req}),{status:'rejected',reason:'invalid_message'});
 assert.equal(db.prepare('SELECT hp FROM impact_lab_health WHERE id=?').get('bob').hp,100);
 assert.equal(gateway.dispatchTrusted(req).after,75); // answer intentionally not sent to Alice
 assert.deepEqual(await call(bob,{type:'impact_health'}),{status:'current',hp:75,revision:1});
 assert.equal((await call(eve,{type:'impact_receipt',eventId:req.eventId})).reason,'not_found');
 assert.equal((await call(eve,{type:'impact_receipt',eventId:'missing'})).reason,'not_found');
 assert.equal((await call(alice,{type:'impact_health',targetId:'bob'})).reason,'invalid_message');
 assert.equal((await call(alice,'{broken')).reason,'invalid_message');
 assert.equal((await call(alice,JSON.stringify({type:'impact_receipt',eventId:'x'.repeat(2050)}))).reason,'invalid_message');
 // Restart database/coordinator and expire the sampled motion; reconnecting
 // account gets the historical receipt, not a second hit.
 db.close();db=new Database(file);ledger=createImpactLedgerLab(db);clock=4000;gateway=setup();
 const alice2=await connect('alice','A2');
 assert.equal((await call(alice,{type:'impact_receipt',eventId:req.eventId})).reason,'unauthorized');
 assert.deepEqual(await call(alice2,{type:'impact_receipt',eventId:req.eventId}),{status:'committed',before:100,after:75,revision:1,replayed:true});
 assert.equal((await call(eve,{type:'impact_receipt',eventId:req.eventId})).reason,'not_found');
 assert.deepEqual(await call(bob,{type:'impact_health'}),{status:'current',hp:75,revision:1});
 // A later trusted test event advances health; the old receipt must remain
 // historical, while the victim gets the new current revision.
 assert.equal(ledger.commit({eventId:'server-event-2',driver:'alice',session:'A2',world:'street',frame:6,kind:'player',vehicleId:'car1',targetId:'bob',damage:10}).after,65);
 assert.deepEqual(await call(alice2,{type:'impact_receipt',eventId:req.eventId}),{status:'committed',before:100,after:75,revision:1,replayed:true});
 assert.deepEqual(await call(bob,{type:'impact_health'}),{status:'current',hp:65,revision:2});
 assert.equal(db.prepare('SELECT count(*) n FROM impact_lab_events').get().n,2);
 console.log('✓ лабораторный WebSocket: привязка к сессии, закрытая выдача события, восстановление и приватность');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
 for(const ws of sockets)ws.terminate();if(server)await new Promise(resolve=>server.close(resolve));if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});
});
