'use strict';
/* Read-only experimental gateway. No client message can start, advance or
 * release custody. A trusted integration must bind each socket to the current
 * authenticated session; this module does not authenticate by itself. */
const {normalizeLogin}=require('./account-store.cjs');
function createCustodyGatewayLab(coordinator,resolveSession){
 if(!coordinator || typeof coordinator.readOwn!=='function' || typeof resolveSession!=='function')throw TypeError('trusted inputs required');
 return function handle(socket,message){
  let session;try{session=resolveSession(socket);}catch{return {ok:false,error:'unauthorized'};}
  if(!session || session.active!==true || typeof session.actor!=='string' || !session.actor || normalizeLogin(session.actor)!==session.actor)return {ok:false,error:'unauthorized'};
  if(!message || typeof message!=='object' || Array.isArray(message) || message.type!=='custody_status' || Object.keys(message).join(',')!=='type')return {ok:false,error:'invalid_operation'};
  try{return coordinator.readOwn(session.actor);}catch{return {ok:false,error:'unavailable'};}
 };
}
module.exports={createCustodyGatewayLab};
