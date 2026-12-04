'use strict';
/* Isolated synchronous dispatcher experiment. The caller configures the
 * operation handlers and authenticates sockets; a packet cannot supply either.
 * Handlers MUST be synchronous and perform all changes within the same SQLite
 * transaction. This cannot guard external side effects or bypassing endpoints. */
const {normalizeLogin}=require('./account-store.cjs');
function createCustodyActionGateLab(db,store,resolveSession,handlers){
 if(!db || !store || typeof store.read!=='function' || typeof resolveSession!=='function' || !handlers || typeof handlers!=='object')throw TypeError('trusted inputs required');
 const ops=new Map();
 for(const [name,entry] of Object.entries(handlers)){
  if(!/^[a-z_]{1,40}$/.test(name)||!entry||typeof entry.run!=='function'||typeof entry.allowedDetained!=='boolean')throw TypeError('invalid operation');
  ops.set(name,{run:entry.run,allowedDetained:entry.allowedDetained});
 }
 class AbortAction extends Error {constructor(result){super('action_aborted');this.result=result;}}
 const tx=db.transaction((socket,name,payload)=>{
  let session;try{session=resolveSession(socket);}catch{return {ok:false,error:'unauthorized'};}
  if(!session || session.active!==true || typeof session.actor!=='string' || !session.actor || normalizeLogin(session.actor)!==session.actor)return {ok:false,error:'unauthorized'};
  const op=ops.get(name);if(!op)return {ok:false,error:'invalid_operation'};
  const custody=store.read(session.actor);if(!custody.ok)return {ok:false,error:'custody_unavailable'};
  if(custody.state.phase!=='free'&&!op.allowedDetained)return {ok:false,error:'detained'};
  const result=op.run(session.actor,payload);
  if(result && typeof result.then==='function')throw TypeError('async handler not permitted');
  // Returning an error from a transaction commits any prior writes. Abort on
  // every rejected or malformed result so no partial action can be persisted.
  if(!result||typeof result!=='object'||Array.isArray(result)||typeof result.ok!=='boolean')throw new AbortAction({ok:false,error:'invalid_result'});
  if(result.ok===false)throw new AbortAction(result);
  return result;
 });
 return (socket,name,payload)=>{try{return tx.immediate(socket,name,payload);}catch(e){if(e instanceof AbortAction)return e.result;throw e;}};
}
module.exports={createCustodyActionGateLab};
