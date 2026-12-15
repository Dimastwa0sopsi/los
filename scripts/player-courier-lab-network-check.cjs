'use strict';
/* Isolated network test of the unfinished player-delivery ledger. Runs an
 * actual opt-in server, WebSockets and disposable SQLite. These handcrafted
 * snapshots are NOT the game UI and do not establish server authority over
 * money, inventory or physical position. Never enable this flag in production. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const {spawn} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const Database = require('better-sqlite3');
const WebSocket = require('ws');

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'los-player-courier-lab-'));
const server=path.join(dir,'server'), dbFile=path.join(dir,'test.sqlite');
fs.cpSync(path.join(process.cwd(),'server'),server,{recursive:true});
fs.writeFileSync(path.join(server,'package.json'),'{"type":"commonjs"}');
const sockets=new Set(); let proc, port, logs='';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function freePort(){
  const s=net.createServer();
  await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve);});
  const p=s.address().port; await new Promise(resolve=>s.close(resolve)); return p;
}
async function start(enabled){
  logs='';
  const env={PATH:process.env.PATH,HOME:dir,LANG:'C.UTF-8',
    NODE_PATH:[path.join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
    PORT:String(port),HOST:'127.0.0.1',DB_FILE:dbFile,ADMIN_TOKEN:'local-test-only',GH_TOKEN:''};
  if(enabled)env.LOS_EXPERIMENTAL_PLAYER_COURIER='1';
  proc=spawn(process.execPath,[path.join(server,'server.js')],{env});
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('server startup timeout: '+logs)),12_000);
    const data=chunk=>{logs+=String(chunk);if(logs.includes('Los-Gorod server on')){clearTimeout(timer);resolve();}};
    proc.stdout.on('data',data);proc.stderr.on('data',data);
    proc.once('exit',code=>{clearTimeout(timer);reject(Error('server exited '+code+': '+logs));});
  });
}
async function stop(){
  for(const ws of sockets)ws.terminate();sockets.clear();
  if(!proc || proc.exitCode!==null)return;
  const exited=new Promise(resolve=>proc.once('exit',resolve));proc.kill('SIGTERM');
  await Promise.race([exited,sleep(5000).then(()=>{throw Error('server did not stop');})]);
}
function client(){
  const ws=new WebSocket(`ws://127.0.0.1:${port}`),queue=[],waiters=[];sockets.add(ws);
  let drop=null;
  ws.on('error',()=>{});
  ws.on('message',raw=>{
    const m=JSON.parse(String(raw));
    if(drop && drop.type===m.type){const d=drop;drop=null;ws.terminate();d.resolve(m);return;}
    const i=waiters.findIndex(w=>w.type===m.type);
    if(i>=0)waiters.splice(i,1)[0].resolve(m);else queue.push(m);
  });
  const next=type=>new Promise((resolve,reject)=>{
    const i=queue.findIndex(m=>m.type===type);if(i>=0)return resolve(queue.splice(i,1)[0]);
    const w={type,resolve};waiters.push(w);
    setTimeout(()=>{const n=waiters.indexOf(w);if(n>=0){waiters.splice(n,1);reject(Error(`timeout ${type}; server: ${logs}`));}},10_000).unref();
  });
  const loseReplyAndDisconnect=type=>new Promise((resolve,reject)=>{
    if(drop)throw Error('reply drop already armed');
    drop={type,resolve};
    setTimeout(()=>{if(drop?.type===type){drop=null;reject(Error(`timeout dropping ${type}; server: ${logs}`));}},10_000).unref();
  });
  return {ws,next,loseReplyAndDisconnect,send:m=>ws.send(JSON.stringify(m))};
}
async function auth(name,mode='register'){
  const c=client();await c.next('hello');c.send({type:'login',name,mode,password:'temporary-test-password',gender:'f'});
  const login=await c.next('login_success');return {c,login};
}
const copy=value=>JSON.parse(JSON.stringify(value));
async function save(c,state,revision,id){
  c.send({type:'account_save',state,revision,saveId:id});return c.next('account_saved');
}
async function list(c){c.send({type:'courier_list'});return c.next('courier_list');}
async function action(c,action,id){
  c.send({type:`courier_${action}`,id});
  const result=await c.next('courier_result');await c.next('courier_list');return result;
}
function position(c,p){c.send({type:'chat',text:'§LG'+JSON.stringify({x:p.x,y:0,z:p.z,i:p.i,v:''})});}
function dbRead(query,...args){const db=new Database(dbFile,{readonly:true});try{return db.prepare(query).get(...args);}finally{db.close();}}
function dbRun(query,...args){const db=new Database(dbFile);try{return db.prepare(query).run(...args);}finally{db.close();}}

(async()=>{try{
  port=await freePort();await start(true);
  let {c:buyer,login:buyerLogin}=await auth('Buyer');
  let {c:worker,login:workerLogin}=await auth('Worker');
  const {c:other}=await auth('Other');
  assert.equal(buyerLogin.caps.courier,1);assert.equal(workerLogin.caps.courier,1);
  let bs={money:20000,inventory:{water:2},kiosks:[],vehicles:[],properties:[],svc:{deliveries:[]}},br=0;
  let ws={money:20000,inventory:{},kiosks:[],vehicles:[],properties:[],apps:['courier'],
    courier:{company:'yandostavka',wearing:true,orders:[],completed:0}},wr=0;
  assert((await save(buyer,bs,br++,'buyer-initial-save-000001')).ok);
  assert((await save(worker,ws,wr++,'worker-initial-save-00001')).ok);
  const otherState={money:20000,inventory:{},kiosks:[],vehicles:[],properties:[]};
  assert((await save(other,otherState,0,'other-initial-save-000001')).ok);

  const id=randomUUID(), paid=copy(bs);
  paid.money-=7;paid.svc.deliveries.push({kind:'store',due:Number.MAX_SAFE_INTEGER,items:['water'],place:'Магазин',online:{id,from:42}});
  // The ledger must not record a paid order when its exact price and delivery
  // fee were not debited in this snapshot. The ordinary game still trusts
  // earlier snapshots, so this is not a general anti-cheat guarantee.
  const unpaid=copy(paid);unpaid.money=bs.money;
  let reply=await save(buyer,unpaid,br,'buyer-unpaid-save-000001');
  assert.equal(reply.error,'courier_conflict');
  assert.equal(dbRead('SELECT COUNT(*) AS n FROM player_deliveries WHERE id=?',id).n,0);
  assert.equal(dbRead('SELECT revision FROM accounts WHERE login_key=?','buyer').revision,br);
  const req='buyer-purchase-save-00001';
  // The server commits, but this actual socket discards account_saved and is
  // terminated before its caller can observe success. A fresh session sees the
  // committed account and the exact original request replays without charging.
  const lost=buyer.loseReplyAndDisconnect('account_saved');
  buyer.send({type:'account_save',state:paid,revision:br,saveId:req});
  reply=await lost;assert(reply.ok && reply.revision===++br);
  ({c:buyer,login:buyerLogin}=await auth('Buyer','login'));
  assert.deepEqual(buyerLogin.accountState,paid);assert.equal(buyerLogin.accountRevision,br);
  reply=await save(buyer,paid,br-1,req);assert(reply.ok && reply.replay && reply.revision===br,'lost save reply is safe to retry');bs=paid;
  assert.equal(dbRead('SELECT COUNT(*) AS n FROM player_deliveries WHERE id=?',id).n,1);
  assert.equal((await list(worker)).available[0].id,id);
  assert(!(await list(buyer)).available.some(o=>o.id===id),'buyer cannot claim their own delivery');
  const premature=copy(bs);premature.svc.deliveries=[];premature.inventory.water++;
  reply=await save(buyer,premature,br,'buyer-too-early-save-0001');assert.equal(reply.error,'courier_conflict');
  assert.equal(dbRead('SELECT revision FROM accounts WHERE login_key=?','buyer').revision,br,'refused ledger change rolls back account save');
  assert.equal((await action(buyer,'claim',id)).error,'invalid');
  assert.equal((await action(other,'claim',id)).error,'off_shift');
  assert((await action(worker,'claim',id)).ok);
  assert((await action(worker,'claim',id)).replay);
  const claimed=copy(ws);claimed.courier.orders.push({id,from:42,to:42,unit:0,pay:75,stage:'pickup',online:{buyer:'Buyer'}});
  claimed.courier.selected=id;reply=await save(worker,claimed,wr,'worker-claim-save-000001');assert(reply.ok && reply.revision===++wr);ws=claimed;
  assert.equal((await action(worker,'pickup',id)).error,'not_at_store');
  position(worker,{x:1,z:1,i:'42::'});await list(worker);
  assert((await action(worker,'pickup',id)).ok);assert((await action(worker,'pickup',id)).replay);
  const picked=copy(ws);picked.courier.orders[0].stage='drop';
  reply=await save(worker,picked,wr,'worker-pickup-save-00001');assert(reply.ok && reply.revision===++wr);ws=picked;
  assert.equal((await action(worker,'deliver',id)).error,'recipient_not_near');
  position(worker,{x:10,z:10,i:'7::'});position(buyer,{x:11,z:10,i:'7::'});
  await list(worker);await list(buyer);
  assert((await action(worker,'deliver',id)).ok);assert((await action(worker,'deliver',id)).replay);
  assert.equal((await list(buyer)).purchases[0].status,'delivered');
  const granted=copy(bs);granted.svc.deliveries=[];granted.inventory.water++;
  const missingItem=copy(granted);missingItem.inventory.water--;
  reply=await save(buyer,missingItem,br,'buyer-missing-item-00001');assert.equal(reply.error,'courier_conflict');
  const extraItem=copy(granted);extraItem.inventory.water++;
  reply=await save(buyer,extraItem,br,'buyer-extra-item-0000001');assert.equal(reply.error,'courier_conflict');
  assert.equal(dbRead('SELECT buyer_granted FROM player_deliveries WHERE id=?',id).buyer_granted,0);
  assert.equal(dbRead('SELECT revision FROM accounts WHERE login_key=?','buyer').revision,br);
  const grantId='buyer-grant-save-0000001';reply=await save(buyer,granted,br,grantId);assert(reply.ok && reply.revision===++br);
  assert((await save(buyer,granted,br-1,grantId)).replay);bs=granted;
  const rewarded=copy(ws);rewarded.money+=75;rewarded.courier.orders=[];delete rewarded.courier.selected;rewarded.courier.completed++;
  const missingReward=copy(rewarded);missingReward.money--;
  reply=await save(worker,missingReward,wr,'worker-bad-reward-000001');assert.equal(reply.error,'courier_conflict');
  assert.equal(dbRead('SELECT worker_paid FROM player_deliveries WHERE id=?',id).worker_paid,0);
  assert.equal(dbRead('SELECT revision FROM accounts WHERE login_key=?','worker').revision,wr);
  const rewardId='worker-reward-save-00001';reply=await save(worker,rewarded,wr,rewardId);assert(reply.ok && reply.revision===++wr);
  assert((await save(worker,rewarded,wr-1,rewardId)).replay);ws=rewarded;
  assert.deepEqual(dbRead('SELECT status,buyer_granted,worker_paid FROM player_deliveries WHERE id=?',id),
    {status:'delivered',buyer_granted:1,worker_paid:1});

  // A pending order is not silently stripped if the experimental server is
  // restarted without the flag. Turning it back on lets the test reconcile it.
  const fallbackId=randomUUID(),pending=copy(bs);pending.money-=7;
  pending.svc.deliveries.push({kind:'store',due:Number.MAX_SAFE_INTEGER,items:['water'],place:'Магазин',online:{id:fallbackId,from:42}});
  // Fail the ledger insertion *after* account_save began its transaction.
  // The server's existing fatal-storage policy exits; neither the debit nor
  // a partial order may survive. Retrying the exact request after restart must
  // then commit it once. The trigger exists only in this disposable database.
  dbRun("CREATE TRIGGER fail_player_delivery BEFORE INSERT ON player_deliveries BEGIN SELECT RAISE(ABORT,'synthetic ledger failure'); END");
  const crashed=new Promise(resolve=>proc.once('exit',resolve));
  buyer.send({type:'account_save',state:pending,revision:br,saveId:'buyer-pending-save-00001'});
  assert.equal(await Promise.race([crashed,sleep(10_000).then(()=>-1)]),1,'ledger storage error follows the existing fatal policy');
  const unchanged=dbRead('SELECT state_json,revision FROM accounts WHERE login_key=?','buyer');
  assert.equal(unchanged.revision,br);assert.deepEqual(JSON.parse(unchanged.state_json),bs);
  assert.equal(dbRead('SELECT money FROM players WHERE name=?','Buyer').money,bs.money);
  assert.equal(dbRead('SELECT COUNT(*) AS n FROM player_deliveries WHERE id=?',fallbackId).n,0);
  dbRun('DROP TRIGGER fail_player_delivery');
  await stop();await start(true);
  ({c:buyer,login:buyerLogin}=await auth('Buyer','login'));
  assert.deepEqual(buyerLogin.accountState,bs);
  reply=await save(buyer,pending,br,'buyer-pending-save-00001');assert(reply.ok && reply.revision===++br);bs=pending;
  assert.equal(dbRead('SELECT COUNT(*) AS n FROM player_deliveries WHERE id=?',fallbackId).n,1);
  await stop();await start(false);
  ({c:buyer,login:buyerLogin}=await auth('Buyer','login'));
  assert.equal(buyerLogin.caps.courier,0);assert.deepEqual(buyerLogin.accountState,bs);
  reply=await save(buyer,bs,br,'disabled-pending-save-01');assert.equal(reply.error,'courier_conflict');
  assert.equal(dbRead('SELECT revision FROM accounts WHERE login_key=?','buyer').revision,br);
  await stop();await start(true);
  ({c:buyer,login:buyerLogin}=await auth('Buyer','login'));
  ({c:worker,login:workerLogin}=await auth('Worker','login'));
  assert.deepEqual(buyerLogin.accountState,bs);assert.deepEqual(workerLogin.accountState,ws);
  assert.equal(workerLogin.accountState.money,20075);assert.equal(workerLogin.accountState.courier.completed,1);
  dbRun('UPDATE player_deliveries SET created_at=? WHERE id=?',Date.now()-121_000,fallbackId);
  assert.equal((await list(buyer)).purchases[0].status,'fallback');
  const fallback=copy(bs);fallback.svc.deliveries=[];fallback.inventory.water++;
  reply=await save(buyer,fallback,br,'buyer-fallback-save-0001');assert(reply.ok && reply.revision===++br);
  assert((await save(buyer,fallback,br-1,'buyer-fallback-save-0001')).replay);
  assert.deepEqual(dbRead('SELECT status,buyer_granted,worker_paid FROM player_deliveries WHERE id=?',fallbackId),
    {status:'fallback',buyer_granted:1,worker_paid:0});
  console.log('✓ opt-in server on disposable SQLite: claim, pickup, handoff, lost acknowledgement and retry');
  console.log('✓ failed ledger write rolls back the account; restart, flag-off and isolated fallback preserve records');
  console.log('⚠ lab only: handcrafted snapshots and client-reported positions; no live UI or trusted economy was tested');
}finally{await stop();fs.rmSync(dir,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});
