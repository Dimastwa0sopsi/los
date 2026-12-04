'use strict';
/* On-foot server-owned movement prototype, NOT connected to live. Only input
 * axes and a sequence number may come from the authenticated client. Attach,
 * ticks, spawn, collision data and custody checks must be server controlled.
 * No vehicles, stairs, jumping, world changes, durable position or traffic. */
const {normalizeLogin}=require('./account-store.cjs');
const MAX_DT_MS=100, INPUT_TTL_MS=250, WALK_SPEED=4, MAX_SEGMENT=.2, MAX_PLAYERS=4096;
const actorOk=a=>typeof a==='string'&&!!a&&normalizeLogin(a)===a;
const sidOk=s=>typeof s==='string'&&s.length>0&&s.length<=128;
const timeOk=n=>Number.isSafeInteger(n)&&n>=0;
const pointOk=p=>!!p&&[p.x,p.y,p.z].every(n=>Number.isFinite(n)&&Math.abs(n)<=100000);
function createPoliceWalkSimulationLab({clock=Date.now,spawnFor,clearSegment,sessionActive,canMove}){
 if(![clock,spawnFor,clearSegment,sessionActive,canMove].every(f=>typeof f==='function'))throw TypeError('trusted callbacks required');
 const players=new Map();
 const allowed=(actor,session)=>{try{return sessionActive(actor,session)===true && canMove(actor)===true;}catch{return false;}};
 function attach(actor,session){
  if(!actorOk(actor)||!sidOk(session))return {ok:false,error:'invalid'};
  if(players.has(actor))return {ok:false,error:'already_attached'};
  if(players.size>=MAX_PLAYERS)return {ok:false,error:'capacity'};
  if(!allowed(actor,session))return {ok:false,error:'unavailable'};
  let spawn;try{spawn=spawnFor(actor);}catch{return {ok:false,error:'unavailable'};}
  const now=clock();if(!pointOk(spawn)||!timeOk(now))return {ok:false,error:'unavailable'};
  players.set(actor,{session,x:spawn.x,y:spawn.y,z:spawn.z,updatedAt:now,seq:-1,inputX:0,inputZ:0,inputAt:now,speed:0});
  return snapshot(actor);
 }
 function detach(actor,session){const p=players.get(actor);if(!p||p.session!==session)return false;players.delete(actor);return true;}
 function submit(actor,session,input){
  const p=players.get(actor);if(!p||p.session!==session||!allowed(actor,session))return {ok:false,error:'unavailable'};
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='seq,x,z'||!Number.isSafeInteger(input.seq)||input.seq<0||input.seq<=p.seq||!Number.isFinite(input.x)||!Number.isFinite(input.z)||Math.abs(input.x)>1||Math.abs(input.z)>1)return {ok:false,error:'invalid_input'};
  const now=clock();if(!timeOk(now)||now<p.updatedAt||now<p.inputAt)return {ok:false,error:'invalid_clock'};
  const scale=Math.max(1,Math.hypot(input.x,input.z));
  p.seq=input.seq;p.inputX=input.x/scale;p.inputZ=input.z/scale;p.inputAt=now;
  return {ok:true};
 }
 function snapshot(actor){
  const p=players.get(actor);if(!p)return {ok:false,error:'not_found'};
  const active=allowed(actor,p.session);
  if(!active){p.inputX=0;p.inputZ=0;}
  return {ok:true,actor,session:p.session,active,interior:false,inVehicle:false,player:{x:p.x,y:p.y,z:p.z,speed:p.speed,updatedAt:p.updatedAt}};
 }
 function step(actor){
  const p=players.get(actor);if(!p)return {ok:false,error:'not_found'};
  const now=clock();if(!timeOk(now)||now<p.updatedAt||now<p.inputAt){p.inputX=0;p.inputZ=0;return {ok:false,error:'invalid_clock'};}
  if(now===p.updatedAt)return snapshot(actor);
  const dt=Math.min(now-p.updatedAt,MAX_DT_MS)/1000;
  const can=allowed(actor,p.session);const alive=can && now>=p.inputAt && now-p.inputAt<=INPUT_TTL_MS;
  const inputDt=Math.min(now-Math.max(p.updatedAt,p.inputAt),MAX_DT_MS)/1000;
  const dx=alive?p.inputX*WALK_SPEED*inputDt:0,dz=alive?p.inputZ*WALK_SPEED*inputDt:0;
  const count=Math.ceil(Math.hypot(dx,dz)/MAX_SEGMENT);let moved=0;
  for(let i=0;i<count;i++){
   const from={x:p.x,y:p.y,z:p.z},to={x:p.x+dx/count,y:p.y,z:p.z+dz/count};
   let clear=false;try{clear=pointOk(to)&&clearSegment(actor,from,to)===true;}catch{/* stop when collision service fails */}
   if(!clear)break;
   p.x=to.x;p.z=to.z;moved+=Math.hypot(dx/count,dz/count);
  }
  p.speed=dt>0?moved/dt:0;p.updatedAt=now;
  // Once custody/session revokes movement, forget any held input so it cannot
  // resume automatically after release or reconnection.
  if(!can){p.inputX=0;p.inputZ=0;p.inputAt=now;}
  return snapshot(actor);
 }
 return {attach,detach,submit,step,snapshot};
}
module.exports={createPoliceWalkSimulationLab,MAX_DT_MS,INPUT_TTL_MS,WALK_SPEED,MAX_SEGMENT};
