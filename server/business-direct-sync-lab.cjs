'use strict';
/* Isolated synchronization experiment, not a live network handler.
 * The caller MUST authenticate actor+session, bind sessions to accounts, route
 * every mutation/save through withUnlocked, and use a trusted session resolver.
 * Existing live server does none of this. Do not wire this to a production DB. */
const {normalizeLogin}=require('./account-store.cjs');
const fail=code=>{throw Object.assign(Error(code),{code});};
function createDirectSyncLab(db,trade,isCurrentSession){
 if(typeof isCurrentSession!=='function')throw TypeError('session_resolver_required');
 db.exec(`CREATE TABLE IF NOT EXISTS direct_sync_locks (
   actor TEXT PRIMARY KEY, offer_id TEXT NOT NULL, revision INTEGER NOT NULL,
   phase TEXT NOT NULL CHECK(phase IN ('ready','committed'))
 );`);
 const get=db.prepare('SELECT * FROM direct_sync_locks WHERE actor=?');
 const offer=db.prepare('SELECT id,seller,buyer,status,expires FROM direct_business_offers WHERE id=?');
 const account=db.prepare('SELECT revision FROM accounts WHERE login_key=?');
 const actorKey=name=>{const a=normalizeLogin(name);if(!a||a.length>16)fail('invalid_actor');return a;};
 const session=(actor,sessionId)=>{if(!isCurrentSession(actor,sessionId))fail('invalid_session');};
 const readOffer=id=>{if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))fail('invalid_offer');const o=offer.get(id);if(!o)fail('offer_not_found');return o;};
 function assertUnlocked(name){if(get.get(actorKey(name)))fail('sync_locked');}
 // The lock check and mutation must share the SQLite write transaction. A
 // standalone check followed by a later save would have a race with prepare.
 function withUnlocked(name,sessionId,mutation){
  const actor=actorKey(name);session(actor,sessionId);
  if(typeof mutation!=='function')fail('invalid_request');
  return db.transaction(()=>{
   assertUnlocked(actor);
   const result=mutation();
   if(result && typeof result.then==='function')throw Error('async_mutation_forbidden');
   return result;
  }).immediate();
 }
 function prepare(name,sessionId,offerId,revision,now=Date.now()){
  const actor=actorKey(name);session(actor,sessionId);
  if(!Number.isSafeInteger(revision)||revision<0||!Number.isSafeInteger(now)||now<0)fail('invalid_request');
  return db.transaction(()=>{
   const o=readOffer(offerId);if(actor!==o.seller&&actor!==o.buyer)fail('offer_not_found');
   if(o.status!=='open'||o.expires<=now)fail('offer_closed');
   const a=account.get(actor);if(!a||a.revision!==revision)fail('conflict');
   const l=get.get(actor);
   if(l){if(l.offer_id===offerId&&l.revision===revision&&l.phase==='ready')return {phase:'ready',revision};fail('sync_locked');}
   db.prepare("INSERT INTO direct_sync_locks VALUES (?,?,?,'ready')").run(actor,offerId,revision);
   return {phase:'ready',revision};
  }).immediate();
 }
 function accept(name,sessionId,offerId,requestId,now=Date.now()){
  const buyer=actorKey(name);session(buyer,sessionId);
  return db.transaction(()=>{
   const o=readOffer(offerId);if(o.buyer!==buyer)fail('offer_not_found');
   const b=get.get(buyer),s=get.get(o.seller);
   if(!b||!s||b.offer_id!==offerId||s.offer_id!==offerId||b.phase!=='ready'||s.phase!=='ready')fail('both_not_ready');
   // Resolver's null session requests a check that this actor has a currently
   // authenticated session. The server adapter must supply this trusted fact.
   if(!isCurrentSession(o.seller,null))fail('seller_offline');
   const result=trade.accept(buyer,offerId,b.revision,requestId,now);
   db.prepare("UPDATE direct_sync_locks SET phase='committed',revision=? WHERE actor=? AND offer_id=?").run(result.sellerRevision,o.seller,offerId);
   db.prepare("UPDATE direct_sync_locks SET phase='committed',revision=? WHERE actor=? AND offer_id=?").run(result.buyerRevision,buyer,offerId);
   return result;
  }).immediate();
 }
 function viewInTransaction(actor,offerId,now){
  const o=readOffer(offerId);if(actor!==o.seller&&actor!==o.buyer)fail('offer_not_found');
  const l=get.get(actor);
  // Never report an account as unlocked while a different offer holds its
  // lock: an old cancelled view could otherwise release the client barrier.
  if(l && l.offer_id!==offerId)fail('sync_locked');
  const data=trade.status(actor,offerId,now);
  return {...data,lock:l?{phase:l.phase,revision:l.revision}:null};
 }
 function view(name,sessionId,offerId,now=Date.now()){
  const actor=actorKey(name);session(actor,sessionId);
  // Offer, lock and account snapshot must describe the same SQLite instant.
  return db.transaction(()=>viewInTransaction(actor,offerId,now)).immediate();
 }
 // Recover a lost offer ID after reload. The actor is supplied by the trusted
 // session adapter, never selected by the message. No lock is released here.
 function active(name,sessionId,now=Date.now()){
  const actor=actorKey(name);session(actor,sessionId);
  if(!Number.isSafeInteger(now)||now<0)fail('invalid_request');
  return db.transaction(()=>{
   const l=get.get(actor);if(!l)return null;
   const result=viewInTransaction(actor,l.offer_id,now);
   if(!result.lock)throw Error('inconsistent_sync_lock');
   return result;
  }).immediate();
 }
 // The caller must acknowledge only after installing the current snapshot.
 // This cannot prove installation on an untrusted client. Old revisions cannot
 // release a newer lock or hide later changes.
 function installed(name,sessionId,offerId,revision){
  const actor=actorKey(name);session(actor,sessionId);
  return db.transaction(()=>{
   const o=readOffer(offerId);if(actor!==o.seller&&actor!==o.buyer)fail('offer_not_found');
   const l=get.get(actor),a=account.get(actor);
   if(!l||l.offer_id!==offerId||l.phase!=='committed')fail('not_committed');
   if(!Number.isSafeInteger(revision)||!a||revision!==a.revision||revision<l.revision)fail('conflict');
   db.prepare('DELETE FROM direct_sync_locks WHERE actor=? AND offer_id=?').run(actor,offerId);
   return {ok:true,revision};
  }).immediate();
 }
 // Abandoning also durably closes the offer in the same transaction. Merely
 // clearing locks lets a delayed prepare recreate them after clients unfreeze.
 function abort(name,sessionId,offerId){
  const actor=actorKey(name);session(actor,sessionId);
  return db.transaction(()=>{
   const o=readOffer(offerId);if(actor!==o.seller&&actor!==o.buyer)fail('offer_not_found');
   const rows=db.prepare('SELECT phase FROM direct_sync_locks WHERE offer_id=?').all(offerId);
   if(rows.some(r=>r.phase==='committed')||o.status==='accepted')fail('already_committed_or_closed');
   if(!['open','cancelled','expired'].includes(o.status))fail('invalid_offer_status');
   // Persist a terminal status even if expiry was previously only computed
   // by status(); neither delayed prepare nor accept can reopen this offer.
   db.prepare("UPDATE direct_business_offers SET status='cancelled' WHERE id=? AND status IN ('open','expired')").run(offerId);
   db.prepare('DELETE FROM direct_sync_locks WHERE offer_id=?').run(offerId);
   return {ok:true};
  }).immediate();
 }
 return {prepare,accept,view,active,installed,abort,assertUnlocked,withUnlocked};
}
module.exports={createDirectSyncLab};
