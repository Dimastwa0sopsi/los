'use strict';
/* Isolated server-side experiment, not a live protocol.
 * All callbacks MUST read authoritative server simulation and session data.
 * Never feed client movement, NPC snapshots, wanted or arrival messages here.
 * The current live game does not yet supply those inputs.
 */
const {normalizeLogin}=require('./account-store.cjs');
const HOLD_MS=3000, MAX_GAP_MS=1000, MAX_AGE_MS=500, REACH=7.5, VERTICAL=2.5, ARRIVAL_RADIUS=8;
const finite=Number.isFinite;
const point=p=>p && [p.x,p.y,p.z].every(finite);
const fresh=(t,now)=>Number.isSafeInteger(t)&&t>=0&&t<=now&&now-t<=MAX_AGE_MS;
const clockValid=now=>Number.isSafeInteger(now)&&now>=0&&now<=Number.MAX_SAFE_INTEGER-60000;
const validActor=a=>typeof a==='string'&&!!a&&normalizeLogin(a)===a;
const token=s=>typeof s==='string'&&s.length>0&&s.length<=128;
function createPoliceCustodyCoordinatorLab({store,clock=Date.now,resolveCapture,resolveArrival,planRoute,clearContact,sessionActive}) {
 if(!store || !['read','capture','arrive','release'].every(k=>typeof store[k]==='function') ||
    ![clock,resolveCapture,resolveArrival,planRoute,clearContact,sessionActive].every(f=>typeof f==='function')) throw TypeError('trusted callbacks required');
 const holds=new Map();
 function tick(actor){
  if(!validActor(actor))return {ok:false,error:'invalid_actor'};
  const state=store.read(actor);if(!state.ok){holds.delete(actor);return state;}
  const now=clock();if(!clockValid(now)){holds.delete(actor);return {ok:false,error:'invalid_clock'};}
  if(state.state.phase==='jailed'){
   holds.delete(actor);
   if(now<state.state.arrivedAt)return {ok:false,error:'clock_reversed'};
   if(now<state.state.releaseAt)return state;
   return store.release(actor,state.state.custodyId);
  }
  if(state.state.phase==='transport'){
   holds.delete(actor);
   let a;try{a=resolveArrival(actor,state.state);}catch{return {ok:false,error:'unavailable'};}
   // Route and station location are resolved by server, not the passenger.
   if(!a || a.actor!==actor || a.custodyId!==state.state.custodyId || a.stationId!==state.state.stationId || a.active!==true || !fresh(a.updatedAt,now) || !point(a.patrol) || !point(a.station) || !finite(a.speed) || Math.abs(a.speed)>=3 || a.routeComplete!==true || Math.abs(a.patrol.y-a.station.y)>VERTICAL || Math.hypot(a.patrol.x-a.station.x,a.patrol.z-a.station.z)>ARRIVAL_RADIUS) return state;
   return store.arrive(actor,state.state.custodyId,state.state.stationId);
  }
  let c;try{c=resolveCapture(actor);}catch{holds.delete(actor);return {ok:false,error:'unavailable'};}
  let eligible=false;
  try{
   eligible=!!c && c.actor===actor && token(c.session) && sessionActive(actor,c.session)===true && c.wanted===3 && c.active===true && c.interior===false && c.inVehicle===false && point(c.player) && finite(c.player.speed) && Math.abs(c.player.speed)<1.5 &&
    c.patrol && token(c.patrol.id) && c.patrol.active===true && c.patrol.hasDriver===true && c.patrol.pursuit===true && c.patrol.sirens===true && point(c.patrol) && finite(c.patrol.speed) && Math.abs(c.patrol.speed)<3 &&
    fresh(c.player.updatedAt,now) && fresh(c.patrol.updatedAt,now) && Math.abs(c.player.y-c.patrol.y)<=VERTICAL && Math.hypot(c.player.x-c.patrol.x,c.player.z-c.patrol.z)<REACH && clearContact(c.player,c.patrol)===true;
  }catch{holds.delete(actor);return {ok:false,error:'unavailable'};}
  if(!eligible){holds.delete(actor);return state;}
  const old=holds.get(actor);
  if(!old && holds.size>=4096)return {ok:false,error:'capacity'};
  if(!old || old.session!==c.session || old.patrol!==c.patrol.id || now<old.last || now-old.last>MAX_GAP_MS){holds.set(actor,{session:c.session,patrol:c.patrol.id,start:now,last:now});return state;}
  if(now===old.last)return state;
  old.last=now;
  if(now-old.start<HOLD_MS)return state;
  let plan;try{plan=planRoute(actor,c);}catch{holds.delete(actor);return {ok:false,error:'unavailable'};}
  if(!plan || !Number.isSafeInteger(plan.stationId) || plan.stationId<0 || plan.routeReady!==true){holds.delete(actor);return {ok:false,error:'no_route'};}
  // Reservation and movement of the patrol remain the responsibility of the
  // authoritative simulation. Persist before reporting the transition.
  // A failed or thrown write must not retain a completed hold: retries must
  // observe contact afresh rather than immediately capturing after an outage.
  try{return store.capture(actor,plan.stationId,c.patrol.id,plan);}finally{holds.delete(actor);}
 }
 return {tick,forget:actor=>holds.delete(actor),readOwn:actor=>validActor(actor)?store.read(actor):{ok:false,error:'invalid_actor'}};
}
module.exports={createPoliceCustodyCoordinatorLab,HOLD_MS,MAX_GAP_MS,MAX_AGE_MS,REACH,VERTICAL,ARRIVAL_RADIUS};
