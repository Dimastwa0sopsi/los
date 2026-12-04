'use strict';
/* Trusted offline/server maintenance experiment, NOT a network endpoint. Both
 * world resolvers, database and clock are server-owned. The old world must be
 * the exact trusted build for its stored fingerprint. Replans from a durable
 * motion checkpoint only; a missing or unsafe checkpoint requires manual
 * intervention. Never use client-provided positions, plans or world versions. */
const {normalizeLogin}=require('./account-store.cjs');
const actorOk=a=>typeof a==='string'&&!!a&&normalizeLogin(a)===a;
const pointOk=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.abs(p.x)<=100000&&Math.abs(p.z)<=100000;
const idOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(s);
const versionOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(s);
function planOk(p,station,version){return !!p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).sort().join(',')==='points,routeReady,stationId,version,worldVersion'&&p.version===1&&p.routeReady===true&&p.stationId===station&&p.worldVersion===version&&Array.isArray(p.points)&&p.points.length>=2&&p.points.length<=2048&&Array.from(p.points).every(q=>pointOk(q)&&Object.keys(q).sort().join(',')==='x,z');}
function createPoliceTransportReplanLab({db,custody,currentWorld,oldWorldFor,clock=Date.now}){
 if(!db||!custody||typeof custody.read!=='function'||!currentWorld||!versionOk(currentWorld.worldVersion)||!['verifyTransport','planTransport','clearVehicle'].every(k=>typeof currentWorld[k]==='function')||typeof oldWorldFor!=='function'||typeof clock!=='function')throw TypeError('trusted dependencies required');
 db.exec(`CREATE TABLE IF NOT EXISTS police_transport_replan_audit_lab (id INTEGER PRIMARY KEY AUTOINCREMENT, login_key TEXT NOT NULL, custody_id TEXT NOT NULL, patrol_id TEXT NOT NULL, old_version TEXT NOT NULL, new_version TEXT NOT NULL, x REAL NOT NULL, z REAL NOT NULL, changed_at INTEGER NOT NULL)`);
 const origin=db.prepare('SELECT * FROM police_transport_origin_lab WHERE login_key=?');
 const trip=db.prepare('SELECT * FROM police_transport_lab WHERE login_key=?');
 const motion=db.prepare('SELECT * FROM police_motion_lab WHERE login_key=?');
 const updateOrigin=db.prepare('UPDATE police_transport_origin_lab SET world_version=?,x=?,z=? WHERE login_key=? AND custody_id=?');
 const updateTrip=db.prepare('UPDATE police_transport_lab SET plan_json=? WHERE login_key=? AND custody_id=?');
 const updateMotion=db.prepare('UPDATE police_motion_lab SET segment=0,fraction=0,updated_at=? WHERE login_key=? AND custody_id=?');
 const audit=db.prepare('INSERT INTO police_transport_replan_audit_lab(login_key,custody_id,patrol_id,old_version,new_version,x,z,changed_at) VALUES(?,?,?,?,?,?,?,?)');
 const tx=db.transaction((actor,id)=>{
  if(!actorOk(actor)||typeof id!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(id))return {ok:false,error:'invalid'};
  const state=custody.read(actor);if(!state.ok)return state;
  if(state.state.phase!=='transport'||state.state.custodyId!==id)return {ok:false,error:'unexpected_custody'};
  const o=origin.get(actor),t=trip.get(actor),m=motion.get(actor);
  if(!o||!t||o.custody_id!==id||t.custody_id!==id||!idOk(o.patrol_id)||o.patrol_id!==t.patrol_id||o.station_id!==t.station_id||t.station_id!==state.state.stationId||!versionOk(o.world_version)||!pointOk(o))return {ok:false,error:'inconsistent_transport'};
  if(!m||m.custody_id!==id)return {ok:false,error:'checkpoint_missing'};
  let oldPlan;try{oldPlan=JSON.parse(t.plan_json);}catch{return {ok:false,error:'invalid_route'};}
  if(!planOk(oldPlan,o.station_id,o.world_version))return {ok:false,error:'invalid_route'};
  let oldWorld;try{oldWorld=o.world_version===currentWorld.worldVersion?currentWorld:oldWorldFor(o.world_version);}catch{return {ok:false,error:'old_world_unavailable'};}
  if(!oldWorld||oldWorld.worldVersion!==o.world_version||typeof oldWorld.verifyTransport!=='function')return {ok:false,error:'old_world_unavailable'};
  try{if(oldWorld.verifyTransport({x:o.x,z:o.z},o.station_id,oldPlan)!==true)return {ok:false,error:'invalid_route'};}catch{return {ok:false,error:'old_world_unavailable'};}
  if(!Number.isSafeInteger(m.segment)||m.segment<0||m.segment>=oldPlan.points.length||!Number.isFinite(m.fraction)||m.fraction<0||m.fraction>=1||!Number.isSafeInteger(m.updated_at)||m.updated_at<state.state.startedAt||(m.segment===oldPlan.points.length-1&&m.fraction!==0))return {ok:false,error:'invalid_checkpoint'};
  let now;try{now=clock();}catch{return {ok:false,error:'invalid_clock'};}
  if(!Number.isSafeInteger(now)||now<m.updated_at)return {ok:false,error:'invalid_clock'};
  // Idempotent: an already valid current route is never reset to its start.
  if(o.world_version===currentWorld.worldVersion)return {ok:true,replay:true,custodyId:id};
  const a=oldPlan.points[m.segment],b=oldPlan.points[Math.min(m.segment+1,oldPlan.points.length-1)];
  const position={x:a.x+(b.x-a.x)*m.fraction,z:a.z+(b.z-a.z)*m.fraction};
  if(!pointOk(position))return {ok:false,error:'invalid_checkpoint'};
  let plan;try{
   if(currentWorld.clearVehicle(position,position)!==true)return {ok:false,error:'unsafe_checkpoint'};
   plan=currentWorld.planTransport(position,o.station_id);
   if(!planOk(plan,o.station_id,currentWorld.worldVersion)||plan.points[0].x!==position.x||plan.points[0].z!==position.z||currentWorld.verifyTransport(position,o.station_id,plan)!==true)return {ok:false,error:'no_safe_route'};
  }catch{return {ok:false,error:'unavailable'};}
  if(updateOrigin.run(currentWorld.worldVersion,position.x,position.z,actor,id).changes!==1||updateTrip.run(JSON.stringify(plan),actor,id).changes!==1||updateMotion.run(now,actor,id).changes!==1)throw Error('replan rows changed');
  audit.run(actor,id,o.patrol_id,o.world_version,currentWorld.worldVersion,position.x,position.z,now);
  return {ok:true,replay:false,custodyId:id};
 });
 return {replan:(actor,id)=>tx.immediate(actor,id)};
}
module.exports={createPoliceTransportReplanLab};
