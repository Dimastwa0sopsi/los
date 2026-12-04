'use strict';
/* Experimental input-only gateway. Session resolution/authentication is
 * delegated to trusted server code; the module is not connected to live. */
const {normalizeLogin}=require('./account-store.cjs');
function createPoliceVehicleTheftGatewayLab(lab,resolveSession,clock=Date.now){
 if(!lab||typeof lab.steal!=='function'||typeof lab.recover!=='function'||!lab.wanted||typeof lab.wanted.read!=='function'||typeof resolveSession!=='function'||typeof clock!=='function')throw TypeError('trusted dependencies required');
 const quotas=new WeakMap();
 return (socket,p)=>{
  if(!socket||typeof socket!=='object')return {ok:false,error:'unauthorized'};
  let s;try{s=resolveSession(socket);}catch{return {ok:false,error:'unauthorized'};}
  if(!s||s.active!==true||typeof s.actor!=='string'||!s.actor||normalizeLogin(s.actor)!==s.actor||typeof s.session!=='string'||!s.session)return {ok:false,error:'unauthorized'};
  if(!p||typeof p!=='object'||Array.isArray(p))return {ok:false,error:'invalid'};
  const keys=Object.keys(p).sort().join(',');
  const status=p.type==='wanted_status'&&keys==='type';
  if(!status&&((p.type!=='police_theft_request'&&p.type!=='police_theft_recover')||keys!=='requestId,type,vehicleId'))return {ok:false,error:'invalid_operation'};
  let now;try{now=clock();}catch{return {ok:false,error:'unavailable'};}
  if(!Number.isSafeInteger(now)||now<0)return {ok:false,error:'unavailable'};
  let quota=quotas.get(socket);if(quota&&now<quota.start)return {ok:false,error:'unavailable'};
  if(!quota||now-quota.start>=1000){quota={start:now,count:0};quotas.set(socket,quota);}
  if(quota.count>=8)return {ok:false,error:'rate_limited'};quota.count++;
  try{return status?lab.wanted.read(s.actor):p.type==='police_theft_request'?lab.steal(s.actor,s.session,p.requestId,p.vehicleId):lab.recover(s.actor,s.session,p.requestId,p.vehicleId);}
  catch{return {ok:false,error:'storage'};}
 };
}
module.exports={createPoliceVehicleTheftGatewayLab};
