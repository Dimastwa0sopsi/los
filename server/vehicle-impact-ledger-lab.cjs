'use strict';
/* Isolated SQLite experiment; do not expose to clients or use with live saves.
 * Caller must validate trusted motion, identities, target, damage, permissions,
 * frame and world BEFORE calling. Tables are lab-only; protected live health,
 * reconnect reconciliation and authoritative server simulation do not exist.
 * A vehicle-pair event affects only its chosen target, not both participants.
 */
const id=x=>typeof x==='string' && x.length>0 && x.length<=100;
const uint=x=>Number.isSafeInteger(x)&&x>=0;
function createImpactLedgerLab(db) {
 db.exec(`CREATE TABLE IF NOT EXISTS impact_lab_health (id TEXT PRIMARY KEY, hp INTEGER NOT NULL CHECK(hp BETWEEN 0 AND 100), revision INTEGER NOT NULL DEFAULT 0 CHECK(revision >= 0));
 CREATE TABLE IF NOT EXISTS impact_lab_events (event_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, pair_key TEXT NOT NULL UNIQUE, driver TEXT NOT NULL, session TEXT NOT NULL, hp_before INTEGER NOT NULL, hp_after INTEGER NOT NULL, revision INTEGER NOT NULL);`);
 const health=db.prepare('SELECT hp,revision FROM impact_lab_health WHERE id=?');
 const putHealth=db.prepare('UPDATE impact_lab_health SET hp=?,revision=? WHERE id=?');
 const event=db.prepare('SELECT fingerprint,driver,session,hp_before,hp_after,revision FROM impact_lab_events WHERE event_id=?');
 const pair=db.prepare('SELECT 1 FROM impact_lab_events WHERE pair_key=?');
 const insert=db.prepare('INSERT INTO impact_lab_events(event_id,fingerprint,pair_key,driver,session,hp_before,hp_after,revision) VALUES (?,?,?,?,?,?,?,?)');
 const commit=db.transaction(input=>{
  const {eventId,driver,session,world,frame,kind,vehicleId,targetId,damage}=input ?? {};
  if(!id(eventId)||!id(driver)||!id(session)||!id(world)||!uint(frame)||(kind!=='player'&&kind!=='vehicle')||!id(vehicleId)||!id(targetId)||vehicleId===targetId||!Number.isSafeInteger(damage)||damage<1||damage>100)
   return {status:'rejected',reason:'invalid'};
  const fingerprint=JSON.stringify([driver,session,world,frame,kind,vehicleId,targetId,damage]);
  const existing=event.get(eventId);
  if(existing) return existing.fingerprint===fingerprint
   ? {status:'committed',before:existing.hp_before,after:existing.hp_after,revision:existing.revision,replayed:true}
   : {status:'rejected',reason:'event_conflict'};
  const ids=kind==='vehicle'?[vehicleId,targetId].sort():[vehicleId,targetId];
  const key=JSON.stringify([world,frame,kind,...ids]);
  if(pair.get(key))return {status:'rejected',reason:'pair_frame_already_processed'};
  const current=health.get(targetId);
  if(!current)return {status:'rejected',reason:'target_unavailable'};
  if(!uint(current.revision)||current.revision>=Number.MAX_SAFE_INTEGER)return {status:'rejected',reason:'invalid_revision'};
  const after=Math.max(0,current.hp-damage),revision=current.revision+1;
  // Both writes are in the same IMMEDIATE SQLite transaction: an exception
  // or failed insert rolls back the lab health update and event together.
  putHealth.run(after,revision,targetId);
  insert.run(eventId,fingerprint,key,driver,session,current.hp,after,revision);
  return {status:'committed',before:current.hp,after,revision,replayed:false};
 });
 // The trusted coordinator authenticates the *current* session. Bind the
 // receipt to the stable driver account, not the now-expired origin session.
 // Unknown and other drivers' events are intentionally indistinguishable.
 // This method itself does not authenticate callers.
 const recover=({eventId,driver,session}={})=>{
  if(!id(eventId)||!id(driver)||!id(session))return {status:'rejected',reason:'invalid'};
  const row=event.get(eventId);
  if(!row || row.driver!==driver)return {status:'rejected',reason:'not_found'};
  return {status:'committed',before:row.hp_before,after:row.hp_after,revision:row.revision,replayed:true};
 };
 // Caller must authorize the target before reading; this is a test table only.
 const readCurrent=targetId=>{
  if(!id(targetId))return {status:'rejected',reason:'invalid'};
  const row=health.get(targetId);
  if(!row)return {status:'rejected',reason:'not_found'};
  if(!uint(row.revision))return {status:'rejected',reason:'invalid_revision'};
  return {status:'current',hp:row.hp,revision:row.revision};
 };
 return {commit:input=>commit.immediate(input),recover,readCurrent};
}
module.exports={createImpactLedgerLab};
