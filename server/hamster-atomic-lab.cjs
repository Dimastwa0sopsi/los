'use strict';
// Experimental transaction only. NOT wired to the real game or protocol.
// Actor and position must come from a trusted, authoritative server. Current
// player positions and account_save in the live server are client-controlled.
const {createHamsterRewardLab}=require('./hamster-reward-lab.cjs');
const {normalizeLogin}=require('./account-store.cjs');
const {PET_MS,RUN_MS,HIDE_MS,REACH}=require('./hamster-world.cjs');
const DURATION=PET_MS+RUN_MS+HIDE_MS;
const validTime=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER-DURATION;
function createHamsterAtomicLab(db,accounts,point,clock=Date.now){
 if(!point || !Number.isFinite(point.x) || !Number.isFinite(point.z))throw Error('invalid point');
 db.exec(`CREATE TABLE IF NOT EXISTS hamster_atomic_world_lab (id INTEGER PRIMARY KEY CHECK(id=1), seq INTEGER NOT NULL, event_json TEXT NOT NULL);
 INSERT OR IGNORE INTO hamster_atomic_world_lab(id,seq,event_json) VALUES(1,1,'null');
 CREATE TABLE IF NOT EXISTS hamster_atomic_unpaid_lab (login_key TEXT NOT NULL, request_id TEXT NOT NULL, base_revision INTEGER NOT NULL, committed_revision INTEGER NOT NULL, state_json TEXT NOT NULL, next_at INTEGER NOT NULL, PRIMARY KEY(login_key,request_id));`);
 const unpaid=db.prepare('SELECT * FROM hamster_atomic_unpaid_lab WHERE login_key=? AND request_id=?');
 const putUnpaid=db.prepare('INSERT INTO hamster_atomic_unpaid_lab(login_key,request_id,base_revision,committed_revision,state_json,next_at) VALUES(?,?,?,?,?,?)');
 const getAccount=db.prepare('SELECT revision,state_json FROM accounts WHERE login_key=?');
 const get=db.prepare('SELECT seq,event_json FROM hamster_atomic_world_lab WHERE id=1');
 const set=db.prepare('UPDATE hamster_atomic_world_lab SET seq=?,event_json=? WHERE id=1');
 const reward=createHamsterRewardLab(db,accounts);
 function read(now){
  const row=get.get();let event;
  if(!row||!Number.isSafeInteger(row.seq)||row.seq<1)throw Error('invalid world');
  try{event=JSON.parse(row.event_json);}catch{throw Error('invalid world');}
  if(event!==null && (!event||typeof event!=='object'||Array.isArray(event)||typeof event.actor!=='string'||!event.actor||!validTime(event.start)||event.returnAt!==event.start+DURATION||!Number.isFinite(event.dx)||!Number.isFinite(event.dz)||Math.abs(Math.hypot(event.dx,event.dz)-1)>.001))throw Error('invalid world');
  let seq=row.seq;
  if(event && now>=event.returnAt){if(!Number.isSafeInteger(seq+1))throw Error('sequence exhausted');set.run(++seq,'null');event=null;}
  return {seq,event,serverTime:now,x:point.x,z:point.z};
 }
 const snapshotTx=db.transaction(()=>{const now=clock();if(!validTime(now))throw Error('invalid clock');return read(now);});
 const tx=db.transaction((actor,revision,id,position)=>{
  const now=clock();if(!validTime(now))return {ok:false,error:'invalid_clock'};
  // Check unpaid receipts first; replay must never start a second event, even
  // if the cooldown elapsed or the player moved since the lost response.
  const key=normalizeLogin(actor);
  if(!key || !Number.isSafeInteger(revision) || revision<0 || typeof id!=='string' || !/^[a-zA-Z0-9-]{16,80}$/.test(id))return {ok:false,error:'invalid'};
  const previous=unpaid.get(key,id);
  if(previous){
   if(previous.base_revision!==revision)return {ok:false,error:'request_reused'};
   const row=getAccount.get(key);
   if(!row || row.revision!==previous.committed_revision || row.state_json!==previous.state_json)return {ok:false,requestId:id,error:'receipt_stale',committed:true,revision:previous.committed_revision};
   return {ok:true,requestId:id,replay:true,revision:row.revision,state:JSON.parse(row.state_json),reward:0,nextAt:previous.next_at,world:read(now)};
  }
  const result=reward.claim(actor,revision,id,now);
  if(!result.ok && result.error!=='cooldown')return {...result,requestId:id};
  const current=read(now);
  if(result.ok && result.replay)return {...result,requestId:id,world:current};
  if(current.event)throw Object.assign(Error('busy'),{lab:'busy'});
  if(!position || !Number.isFinite(position.x)||!Number.isFinite(position.z))throw Object.assign(Error('invalid_position'),{lab:'invalid_position'});
  const dx=point.x-position.x,dz=point.z-position.z,d=Math.hypot(dx,dz);
  if(d>REACH)throw Object.assign(Error('too_far'),{lab:'too_far'});
  const event={actor,start:now,returnAt:now+DURATION,dx:d>1e-8?dx/d:1,dz:d>1e-8?dz/d:0};
  if(!Number.isSafeInteger(current.seq+1))throw Error('sequence exhausted');
  if(!result.ok){
   const row=getAccount.get(key);let state;
   if(!row || row.revision!==revision || !row.state_json)throw Object.assign(Error('conflict'),{lab:'conflict'});
   try{state=JSON.parse(row.state_json);}catch{throw Object.assign(Error('invalid_state'),{lab:'invalid_state'});}
   if(!state || typeof state!=='object' || Array.isArray(state) || !Number.isSafeInteger(state.money) || state.money<0 || state.money>2147483647)throw Object.assign(Error('invalid_state'),{lab:'invalid_state'});
   // Advance the revision even for a no-reward interaction. This creates a
   // real serialization point and keeps delayed ordinary saves from racing it.
   const saved=accounts.save(key,state,revision,null);
   if(!saved.ok)throw Object.assign(Error(saved.error),{lab:saved.error});
   putUnpaid.run(key,id,revision,saved.revision,row.state_json,result.nextAt);
   set.run(current.seq+1,JSON.stringify(event));
   return {ok:true,requestId:id,replay:false,revision:saved.revision,state,reward:0,nextAt:result.nextAt,world:{seq:current.seq+1,event,serverTime:now,x:point.x,z:point.z}};
  }
  set.run(current.seq+1,JSON.stringify(event));
  return {...result,requestId:id,world:{seq:current.seq+1,event,serverTime:now,x:point.x,z:point.z}};
 });
 const recoverTx=db.transaction((actor,revision,id)=>{
  const key=normalizeLogin(actor);
  if(!key || !Number.isSafeInteger(revision) || revision<0 || typeof id!=='string' || !/^[a-zA-Z0-9-]{16,80}$/.test(id))return {ok:false,error:'invalid'};
  const receipt=unpaid.get(key,id);
  if(!receipt)return reward.recover(actor,revision,id);
  if(receipt.base_revision!==revision)return {ok:false,error:'request_reused'};
  const row=getAccount.get(key);if(!row || !row.state_json)return {ok:false,error:'no_state'};
  if(!Number.isSafeInteger(row.revision) || !Number.isSafeInteger(receipt.committed_revision) || receipt.committed_revision!==revision+1 || row.revision<receipt.committed_revision)return {ok:false,error:'conflict'};
  let state;try{state=JSON.parse(row.state_json);}catch{return {ok:false,error:'invalid_state'};}
  if(!state || typeof state!=='object' || Array.isArray(state))return {ok:false,error:'invalid_state'};
  return {ok:true,requestId:id,outcome:'committed',committedRevision:receipt.committed_revision,revision:row.revision,state,reward:0,nextAt:receipt.next_at};
 });
 return {
  snapshot:()=>snapshotTx.immediate(),
  pet:(actor,revision,id,position)=>{try{return tx.immediate(actor,revision,id,position);}catch(e){if(e.lab)return {ok:false,requestId:id,error:e.lab};throw e;}},
  // Both receipt types and tombstones are resolved in one write transaction.
  recover:(actor,revision,id)=>recoverTx.immediate(actor,revision,id),
 };
}
module.exports={createHamsterAtomicLab};
