'use strict';
/* Experimental, server-only transport reservation. `verifyPlan` must verify a
 * trusted world graph, safe connectors, assigned patrol and station; passing
 * client-provided paths/positions here would NOT be secure. This does not move
 * a vehicle or claim that the live game supplies authoritative inputs. */
const {normalizeLogin}=require('./account-store.cjs');
const actorOk=a=>typeof a==='string'&&!!a&&normalizeLogin(a)===a;
const idOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(s);
const number=n=>typeof n==='number'&&Number.isFinite(n);
function planShape(p,station){
 return !!p && typeof p==='object' && !Array.isArray(p) && Object.keys(p).sort().join(',')==='points,routeReady,stationId,version,worldVersion' && p.version===1 && p.routeReady===true && p.stationId===station &&
  typeof p.worldVersion==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(p.worldVersion) &&
  Array.isArray(p.points) && p.points.length>=2 && p.points.length<=2048 &&
  p.points.every(q=>q&&typeof q==='object'&&!Array.isArray(q)&&Object.keys(q).sort().join(',')==='x,z'&&number(q.x)&&number(q.z)&&Math.abs(q.x)<=100000&&Math.abs(q.z)<=100000);
}
function createPoliceTransportLedgerLab(db,custody,verifyPlan){
 if(!db||!custody||!['read','capture','arrive','release'].every(k=>typeof custody[k]==='function')||typeof verifyPlan!=='function')throw TypeError('trusted dependencies required');
 db.exec(`CREATE TABLE IF NOT EXISTS police_transport_lab (login_key TEXT PRIMARY KEY, custody_id TEXT NOT NULL UNIQUE, patrol_id TEXT NOT NULL UNIQUE, station_id INTEGER NOT NULL, plan_json TEXT NOT NULL)`);
 const get=db.prepare('SELECT * FROM police_transport_lab WHERE login_key=?');
 const findPatrol=db.prepare('SELECT login_key FROM police_transport_lab WHERE patrol_id=?');
 const insert=db.prepare('INSERT INTO police_transport_lab(login_key,custody_id,patrol_id,station_id,plan_json) VALUES(?,?,?,?,?)');
 const remove=db.prepare('DELETE FROM police_transport_lab WHERE login_key=? AND custody_id=?');
 function readTrip(actor){
  if(!actorOk(actor))return {ok:false,error:'invalid_actor'};
  const state=custody.read(actor);if(!state.ok)return state;
  const row=get.get(actor);
  if(state.state.phase!=='transport')return row?{ok:false,error:'inconsistent_transport'}:{ok:true,state:state.state};
  if(!row || row.custody_id!==state.state.custodyId || row.station_id!==state.state.stationId || !idOk(row.patrol_id))return {ok:false,error:'inconsistent_transport'};
  let plan;try{plan=JSON.parse(row.plan_json);}catch{return {ok:false,error:'invalid_route'};}
  if(!planShape(plan,row.station_id))return {ok:false,error:'invalid_route'};
  let verified;try{verified=verifyPlan(actor,row.patrol_id,plan);}catch{return {ok:false,error:'unavailable'};}
  if(verified!==true)return {ok:false,error:'invalid_route'};
  return {ok:true,state:state.state,patrolId:row.patrol_id,plan};
 }
 const capture=db.transaction((actor,station,patrol,plan)=>{
  if(!actorOk(actor)||!Number.isSafeInteger(station)||station<0||!idOk(patrol)||!planShape(plan,station))return {ok:false,error:'invalid'};
  const current=readTrip(actor);if(!current.ok)return current;
  if(current.state.phase!=='free')return {ok:false,error:'already_detained'};
  if(findPatrol.get(patrol))return {ok:false,error:'patrol_busy'};
  let valid;try{valid=verifyPlan(actor,patrol,plan);}catch{return {ok:false,error:'unavailable'};}
  if(valid!==true)return {ok:false,error:'invalid_route'};
  // The writer lock spans both mutations, including the nested custody call.
  const result=custody.capture(actor,station);if(!result.ok)return result;
  insert.run(actor,result.state.custodyId,patrol,station,JSON.stringify(plan));
  return result;
 });
 const arrive=db.transaction((actor,id,station)=>{
  const current=readTrip(actor);if(!current.ok)return current;
  if(current.state.phase!=='transport'||current.state.custodyId!==id||current.state.stationId!==station)return {ok:false,error:'unexpected_custody'};
  const result=custody.arrive(actor,id,station);if(!result.ok)return result;
  if(remove.run(actor,id).changes!==1)throw Error('transport reservation missing');
  return result;
 });
 const release=db.transaction((actor,id)=>{
  const current=readTrip(actor);if(!current.ok)return current;
  return custody.release(actor,id);
 });
 return {read:actor=>{const r=readTrip(actor);return r.ok?{ok:true,state:r.state}:r;},readTrip,
  capture:(actor,station,patrol,plan)=>capture.immediate(actor,station,patrol,plan),
  arrive:(actor,id,station)=>arrive.immediate(actor,id,station),release:(actor,id)=>release.immediate(actor,id)};
}
module.exports={createPoliceTransportLedgerLab};
