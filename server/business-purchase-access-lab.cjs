'use strict';
/* Isolated test adapter, NOT connected to a game endpoint. Resolver, clock,
 * catalogue and radius are trusted server inputs. A client-supplied position
 * or timestamp must never be used as a resolver result. Current live movement
 * is client-reported, so the actual server cannot satisfy this requirement. */
const {normalizeLogin}=require('./account-store.cjs');
const fail=code=>{throw Object.assign(Error(code),{code});};
function createBusinessPurchaseAccessLab(db,business,sync,catalogue,resolvePresence,now,{radius,maxAge}){
 if(!db||!business||typeof business.purchaseBusiness!=='function'||!sync||typeof sync.withUnlocked!=='function'||
    !catalogue||!Array.isArray(catalogue.businesses)||typeof resolvePresence!=='function'||typeof now!=='function'||
    !Number.isFinite(radius)||radius<=0||!Number.isSafeInteger(maxAge)||maxAge<0)throw TypeError('invalid_configuration');
 const locations=new Map();
 for(const item of catalogue.businesses){
  if(!item||typeof item.id!=='string'||locations.has(item.id)||!Number.isFinite(item.x)||!Number.isFinite(item.z))throw TypeError('invalid_catalogue');
  locations.set(item.id,{x:item.x,z:item.z});
 }
 return function buy(actor,sessionId,revision,businessId,requestId){
  // This identity and session must be bound by the trusted adapter, not by
  // fields selected in a client message.
  if(typeof actor!=='string'||!actor||normalizeLogin(actor)!==actor||actor.length>16)fail('invalid_actor');
  const target=locations.get(businessId);if(!target)fail('invalid_business');
  return sync.withUnlocked(actor,sessionId,()=>{
   if(!db.inTransaction)fail('transaction_required');
   const t=now(), p=resolvePresence(actor,sessionId);
   if(!Number.isSafeInteger(t)||t<0||!p||p.actor!==actor||p.sessionId!==sessionId||
      !Number.isSafeInteger(p.observedAt)||p.observedAt<0||p.observedAt>t||t-p.observedAt>maxAge||
      !Number.isFinite(p.x)||!Number.isFinite(p.z))fail('presence_unavailable');
   if(Math.hypot(p.x-target.x,p.z-target.z)>radius)fail('too_far');
   return business.purchaseBusiness(actor,revision,businessId,requestId);
  });
 };
}
module.exports={createBusinessPurchaseAccessLab};
