'use strict';
/* EXPERIMENT ONLY. Inputs and resolver outputs below must come from an
 * authenticated, server-controlled simulation and a server-issued frame/id.
 * Live state packets are client-reported and are NOT such a simulation.
 * No damage, persistence or network endpoint is implemented here. */
const {sweptImpact}=require('./vehicle-impact-geometry-lab.cjs');
const validId=v=>typeof v==='string' && v.length>0 && v.length<=100;
const int=v=>Number.isSafeInteger(v)&&v>=0;
const fail=reason=>({status:'rejected',reason});
function createImpactCandidateLab({resolveVehicle,resolveTarget,clearPath,now,maxAgeMs,capacity=4096}) {
 if(typeof resolveVehicle!=='function'||typeof resolveTarget!=='function'||typeof clearPath!=='function'||typeof now!=='function'||
   !int(maxAgeMs)||maxAgeMs>10000||!Number.isSafeInteger(capacity)||capacity<1||capacity>100000)throw TypeError('invalid_configuration');
 const events=new Map(),pairs=new Map();
 return function evaluate({eventId,driver,session,targetId,frame}={}) {
  if(!validId(eventId)||!validId(driver)||!validId(session)||!validId(targetId)||!int(frame))return fail('invalid_request');
  const fingerprint=JSON.stringify([driver,session,targetId,frame]);
  const prior=events.get(eventId);
  if(prior) return prior.fingerprint===fingerprint ? {...prior.result,replayed:true} : fail('event_conflict');
  if(events.size>=capacity)return fail('ledger_full');
  const t=now(),a=resolveVehicle(driver,session,frame),b=resolveTarget(targetId,frame);
  if(!int(t)||!a||!b||a.driver!==driver||a.session!==session||!validId(a.id)||!validId(b.id)||
     b.id!==targetId||a.id===b.id||(b.kind!=='vehicle' && b.kind!=='player')||!validId(a.world)||a.world!==b.world||
     a.frame!==frame||b.frame!==frame||!int(a.from)||!int(a.to)||a.from!==b.from||a.to!==b.to||
     a.to<=a.from||a.to-a.from>1000||a.to>t||t-a.to>maxAgeMs)return fail('untrusted_or_stale_snapshot');
  // A vehicle pair is unordered: both drivers can report the same collision.
  // The server, not a client packet, must supply the target kind and stable IDs.
  const participants=b.kind==='vehicle'?[a.id,b.id].sort():[a.id,b.id];
  const pair=JSON.stringify([a.world,b.kind,...participants,frame]);
  if(pairs.has(pair))return fail('pair_frame_already_processed');
  // Fixed heading only: a change of orientation needs a different continuous
  // collision method, not an arbitrary expanded box.
  for(const x of [a,b]) {
   if(!Number.isFinite(x.heading)||!Number.isFinite(x.endHeading)||
      Math.abs(Math.atan2(Math.sin(x.endHeading-x.heading),Math.cos(x.endHeading-x.heading)))>1e-6 ||
      !Number.isFinite(x.maxSpeed)||x.maxSpeed<0)return fail('unsupported_motion');
  }
  const hit=sweptImpact(a,b,{duration:(a.to-a.from)/1000,maxSpeedA:a.maxSpeed,maxSpeedB:b.maxSpeed});
  if(!hit)return fail('no_impact');
  // Must test against trusted server collision data at the contact time; a
  // permissive stub or caller-provided boolean cannot protect a real server.
  if(clearPath(a,b,hit)!==true)return fail('blocked_or_unverified');
  const result={status:'candidate',fraction:hit.fraction,frame,replayed:false,
   world:a.world,vehicleId:a.id,targetId:b.id,kind:b.kind,driver,session};
  events.set(eventId,{fingerprint,result});pairs.set(pair,eventId);
  return result;
 };
}
module.exports={createImpactCandidateLab};
