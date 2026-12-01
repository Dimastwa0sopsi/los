'use strict';
/* EXPERIMENT: synchronous composition of two isolated labs, no live endpoint.
 * authorize/evaluate/damageFor must be trusted server code; current client
 * position and health snapshots cannot meet this requirement. The SQLite ledger
 * owns only lab health. Auth, recipient notification, protected account state,
 * wall tests and protected account state remain outside this adapter. Receipt
 * recovery requires a currently authenticated session of the original account.
 */
function createImpactCoordinatorLab({authorize,authorizeHealth,evaluate,ledger,damageFor}) {
 if(typeof authorize!=='function'||typeof authorizeHealth!=='function'||typeof evaluate!=='function'||!ledger||typeof ledger.commit!=='function'||typeof ledger.recover!=='function'||typeof ledger.readCurrent!=='function'||typeof damageFor!=='function')throw TypeError('invalid_configuration');
 function process(input) {
  if(!input || typeof input!=='object')return {status:'rejected',reason:'invalid_request'};
  // This callback is expected to bind the connected authenticated session;
  // identity fields selected in a client message are not authentication.
  if(authorize(input.driver,input.session)!==true)return {status:'rejected',reason:'unauthorized'};
  const candidate=evaluate(input);
  if(!candidate || candidate.status!=='candidate')return candidate ?? {status:'rejected',reason:'no_candidate'};
  // Never allow a different candidate identity or frame to reach the ledger.
  if(candidate.driver!==input.driver || candidate.session!==input.session || candidate.targetId!==input.targetId || candidate.frame!==input.frame)
   return {status:'rejected',reason:'candidate_mismatch'};
  const damage=damageFor(candidate);
  if(!Number.isSafeInteger(damage)||damage<1||damage>100)return {status:'rejected',reason:'invalid_damage'};
  return ledger.commit({eventId:input.eventId,driver:candidate.driver,session:candidate.session,world:candidate.world,frame:candidate.frame,
   kind:candidate.kind,vehicleId:candidate.vehicleId,targetId:candidate.targetId,damage});
 }
 process.recover = input => {
  if(!input || typeof input!=='object')return {status:'rejected',reason:'invalid_request'};
  if(authorize(input.driver,input.session)!==true)return {status:'rejected',reason:'unauthorized'};
  return ledger.recover({eventId:input.eventId,driver:input.driver,session:input.session});
 };
 process.readCurrent = input => {
  if(!input || typeof input!=='object')return {status:'rejected',reason:'invalid_request'};
  if(authorizeHealth(input.targetId,input.session)!==true)return {status:'rejected',reason:'unauthorized'};
  return ledger.readCurrent(input.targetId);
 };
 return process;
}
module.exports={createImpactCoordinatorLab};
