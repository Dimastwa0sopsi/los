'use strict';
/* Server-only prototype, NOT connected to game or a client endpoint. A trusted
 * simulation must provide cashier existence/condition, position, gun ownership,
 * aim, line of sight and current session. `resolveThreat` is NOT client data.
 * No real money, NPC animation, inventory, interiors or live robbery is handled. */
const {randomUUID}=require('node:crypto');
const {normalizeLogin}=require('./account-store.cjs');
const {createPoliceWantedLedgerLab}=require('./police-wanted-ledger-lab.cjs');
const HOLD_MS=2000,MAX_GAP=500,MAX_AGE=300,COOLDOWN_MS=300000,MAX_HOLDS=4096;
const actorOk=a=>typeof a==='string'&&!!a&&normalizeLogin(a)===a;
const sessionOk=s=>typeof s==='string'&&s.length>0&&s.length<=128;
const idOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(s);
const timeOk=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER-COOLDOWN_MS;
function createPoliceRobberyLab({db,custody,clock=Date.now,sessionActive,resolveThreat}){
 if(!db||!custody||typeof custody.read!=='function'||![clock,sessionActive,resolveThreat].every(f=>typeof f==='function'))throw TypeError('trusted dependencies required');
 db.exec(`CREATE TABLE IF NOT EXISTS police_robbery_cooldown_lab (store_id TEXT PRIMARY KEY, available_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS police_robbery_evidence_lab (event_id TEXT PRIMARY KEY, login_key TEXT NOT NULL, store_id TEXT NOT NULL, created_at INTEGER NOT NULL);`);
 const cooldown=db.prepare('SELECT available_at FROM police_robbery_cooldown_lab WHERE store_id=?');
 const setCooldown=db.prepare('INSERT INTO police_robbery_cooldown_lab VALUES(?,?) ON CONFLICT(store_id) DO UPDATE SET available_at=excluded.available_at');
 const insertEvidence=db.prepare('INSERT INTO police_robbery_evidence_lab VALUES(?,?,?,?)');
 const evidence=db.prepare('SELECT 1 FROM police_robbery_evidence_lab WHERE event_id=? AND login_key=?');
 const wanted=createPoliceWantedLedgerLab(db,custody,(a,id,kind)=>kind==='armed_robbery'&&!!evidence.get(id,a));
 const holds=new Map();
 class Abort extends Error {constructor(result){super('robbery_aborted');this.result=result;}}
 const commit=db.transaction((actor,store,now)=>{
  const state=custody.read(actor);if(!state.ok)return {ok:false,error:'custody_unavailable'};
  if(state.state.phase!=='free')return {ok:false,error:'detained'};
  const old=cooldown.get(store);if(old&&(!timeOk(old.available_at)||now<old.available_at))return {ok:false,error:'cooldown'};
  const eventId=randomUUID();setCooldown.run(store,now+COOLDOWN_MS);insertEvidence.run(eventId,actor,store,now);
  const result=wanted.record(actor,eventId,'armed_robbery');if(!result.ok)throw new Abort(result);
  return {ok:true,committed:true,stars:result.after,revision:result.revision};
 });
 function tick(actor,session,store){
  if(!actorOk(actor)||!sessionOk(session)||!idOk(store))return {ok:false,error:'invalid'};
  const now=clock();if(!timeOk(now)){holds.delete(actor);return {ok:false,error:'invalid_clock'};}
  let state,threat,active;try{state=custody.read(actor);active=sessionActive(actor,session);threat=resolveThreat(actor,session,store);}catch{holds.delete(actor);return {ok:false,error:'unavailable'};}
  if(!state.ok){holds.delete(actor);return {ok:false,error:'custody_unavailable'};}
  // Explicit affirmative server facts; stale/future data never count as hold.
  if(state.state.phase!=='free'||active!==true||!threat||threat.actor!==actor||threat.session!==session||threat.storeId!==store||threat.cashierActive!==true||threat.sameInterior!==true||threat.firearmOwned!==true||threat.aimed!==true||threat.lineOfSight!==true||!Number.isFinite(threat.distance)||threat.distance<0||threat.distance>=7||!Number.isSafeInteger(threat.updatedAt)||threat.updatedAt<0||threat.updatedAt>now||now-threat.updatedAt>MAX_AGE){holds.delete(actor);return {ok:true,committed:false};}
  const old=holds.get(actor);
  if(!old&&holds.size>=MAX_HOLDS)return {ok:false,error:'capacity'};
  if(!old||old.session!==session||old.store!==store||now<old.last||now-old.last>MAX_GAP){holds.set(actor,{session,store,start:now,last:now});return {ok:true,committed:false};}
  if(now===old.last)return {ok:true,committed:false};old.last=now;
  if(now-old.start<HOLD_MS)return {ok:true,committed:false};
  try{return commit.immediate(actor,store,now);}catch(e){if(e instanceof Abort)return e.result;throw e;}finally{holds.delete(actor);}
 }
 return {tick,forget:actor=>holds.delete(actor),wanted};
}
module.exports={createPoliceRobberyLab,HOLD_MS,MAX_GAP,MAX_AGE,COOLDOWN_MS};
