'use strict';
/* Isolated server-owned wanted ledger. `record` is a trusted simulation call,
 * not a wire endpoint. `verifyCrime` must prove the event from server state;
 * client claims, reported coordinates and client account saves are not proof.
 * This is not a complete crime/witness/decay implementation. */
const {normalizeLogin}=require('./account-store.cjs');
const starsFor=Object.freeze({police_vehicle_theft:2,armed_robbery:1});
const actorOk=a=>typeof a==='string'&&!!a&&normalizeLogin(a)===a;
const idOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{16,100}$/.test(s);
function createPoliceWantedLedgerLab(db,custody,verifyCrime){
 if(!db||!custody||typeof custody.read!=='function'||typeof verifyCrime!=='function')throw TypeError('trusted dependencies required');
 db.exec(`CREATE TABLE IF NOT EXISTS police_wanted_lab (login_key TEXT PRIMARY KEY, stars INTEGER NOT NULL CHECK(stars BETWEEN 0 AND 3), revision INTEGER NOT NULL CHECK(revision >= 0));
 CREATE TABLE IF NOT EXISTS police_crime_receipts_lab (event_id TEXT PRIMARY KEY, login_key TEXT NOT NULL, kind TEXT NOT NULL, before_stars INTEGER NOT NULL, after_stars INTEGER NOT NULL, revision INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS police_wanted_clear_lab (custody_id TEXT PRIMARY KEY, login_key TEXT NOT NULL, revision INTEGER NOT NULL);`);
 const account=db.prepare('SELECT 1 FROM accounts WHERE login_key=?');
 const get=db.prepare('SELECT stars,revision FROM police_wanted_lab WHERE login_key=?');
 const save=db.prepare('INSERT INTO police_wanted_lab(login_key,stars,revision) VALUES(?,?,?) ON CONFLICT(login_key) DO UPDATE SET stars=excluded.stars,revision=excluded.revision');
 const receipt=db.prepare('SELECT * FROM police_crime_receipts_lab WHERE event_id=?');
 const insert=db.prepare('INSERT INTO police_crime_receipts_lab VALUES(?,?,?,?,?,?)');
 const cleared=db.prepare('SELECT * FROM police_wanted_clear_lab WHERE custody_id=?');
 const insertClear=db.prepare('INSERT INTO police_wanted_clear_lab VALUES(?,?,?)');
 function read(actor){
  if(!actorOk(actor))return {ok:false,error:'invalid_actor'};
  if(!account.get(actor))return {ok:false,error:'no_account'};
  const row=get.get(actor);if(!row)return {ok:true,stars:0,revision:0};
  if(!Number.isSafeInteger(row.stars)||row.stars<0||row.stars>3||!Number.isSafeInteger(row.revision)||row.revision<0)return {ok:false,error:'invalid_record'};
  return {ok:true,stars:row.stars,revision:row.revision};
 }
 const record=db.transaction((actor,eventId,kind)=>{
  if(!actorOk(actor)||!idOk(eventId)||!Object.hasOwn(starsFor,kind))return {ok:false,error:'invalid'};
  const old=receipt.get(eventId);
  if(old){if(old.login_key!==actor||old.kind!==kind)return {ok:false,error:'event_reused'};
   // Historical receipt only, never a current state snapshot.
   return {ok:true,replay:true,before:old.before_stars,after:old.after_stars,revision:old.revision};}
  const current=read(actor);if(!current.ok)return current;
  const c=custody.read(actor);if(!c.ok)return {ok:false,error:'custody_unavailable'};
  if(c.state.phase!=='free')return {ok:false,error:'detained'};
  if(current.revision>=Number.MAX_SAFE_INTEGER)return {ok:false,error:'revision_exhausted'};
  let verified;try{verified=verifyCrime(actor,eventId,kind);}catch{return {ok:false,error:'unavailable'};}
  if(verified!==true)return {ok:false,error:'unverified'};
  const after=Math.min(3,current.stars+starsFor[kind]),rev=current.revision+1;
  save.run(actor,after,rev);insert.run(eventId,actor,kind,current.stars,after,rev);
  return {ok:true,replay:false,before:current.stars,after,revision:rev};
 });
 const clear=db.transaction((actor,id)=>{
  if(!actorOk(actor)||!idOk(id))return {ok:false,error:'invalid'};
  const old=cleared.get(id);if(old)return old.login_key===actor?{ok:true,replay:true,revision:old.revision}:{ok:false,error:'invalid'};
  const c=custody.read(actor);if(!c.ok)return {ok:false,error:'custody_unavailable'};
  if(c.state.phase!=='transport'||c.state.custodyId!==id)return {ok:false,error:'unexpected_custody'};
  const current=read(actor);if(!current.ok)return current;
  if(current.revision>=Number.MAX_SAFE_INTEGER)return {ok:false,error:'revision_exhausted'};
  const revision=current.revision+1;save.run(actor,0,revision);insertClear.run(id,actor,revision);
  return {ok:true,replay:false,revision};
 });
 return {read,record:(actor,id,kind)=>record.immediate(actor,id,kind),clearAfterCapture:(actor,id)=>clear.immediate(actor,id)};
}
module.exports={createPoliceWantedLedgerLab};
