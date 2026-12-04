'use strict';
/* Experimental input-only gateway. The server binds sockets to current sessions,
 * spawns and ticks separately; clients cannot attach, choose positions or tick.
 * No actual live server endpoint uses this module. */
const {normalizeLogin}=require('./account-store.cjs');
function createPoliceWalkGatewayLab(sim,resolveSession){
 if(!sim||typeof sim.submit!=='function'||typeof sim.snapshot!=='function'||typeof resolveSession!=='function')throw TypeError('trusted inputs required');
 return (socket,message)=>{
  let s;try{s=resolveSession(socket);}catch{return {ok:false,error:'unauthorized'};}
  if(!s||s.active!==true||typeof s.actor!=='string'||!s.actor||normalizeLogin(s.actor)!==s.actor||typeof s.session!=='string'||!s.session)return {ok:false,error:'unauthorized'};
  if(!message||typeof message!=='object'||Array.isArray(message))return {ok:false,error:'invalid'};
  const keys=Object.keys(message).sort().join(',');
  if(message.type==='walk_input' && keys==='seq,type,x,z')return sim.submit(s.actor,s.session,{seq:message.seq,x:message.x,z:message.z});
  if(message.type==='walk_status' && keys==='type'){
   const r=sim.snapshot(s.actor);if(!r.ok||r.session!==s.session)return {ok:false,error:'unavailable'};
   return {ok:true,player:r.player}; // never expose the session token
  }
  return {ok:false,error:'invalid_operation'};
 };
}
module.exports={createPoliceWalkGatewayLab};
