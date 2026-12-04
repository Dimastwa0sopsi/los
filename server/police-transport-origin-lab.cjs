'use strict';
/* Isolated adapter; not connected to live. A trusted authoritative patrol
 * resolver, clock, world and SQLite database are required. Never expose capture,
 * arrive or patrol snapshots as client commands. All stores share this db. */
const {createPoliceTransportLedgerLab}=require('./police-transport-ledger-lab.cjs');
const {normalizeLogin}=require('./account-store.cjs');
const actorOk=a=>typeof a==='string'&&!!a&&normalizeLogin(a)===a;
const idOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(s);
const pointOk=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.abs(p.x)<=100000&&Math.abs(p.z)<=100000;
const MAX_AGE=500;
function createPoliceTransportOriginLab({db,custody,world,resolvePatrol,clock=Date.now}){
 if(!db||!custody||!['read','capture','arrive','release'].every(k=>typeof custody[k]==='function')||!world||typeof world.worldVersion!=='string'||typeof world.verifyTransport!=='function'||typeof resolvePatrol!=='function'||typeof clock!=='function')throw TypeError('trusted dependencies required');
 db.exec(`CREATE TABLE IF NOT EXISTS police_transport_origin_lab (login_key TEXT PRIMARY KEY, custody_id TEXT UNIQUE, patrol_id TEXT NOT NULL, station_id INTEGER NOT NULL, world_version TEXT NOT NULL, x REAL NOT NULL, z REAL NOT NULL);
 CREATE TABLE IF NOT EXISTS police_motion_lab (login_key TEXT PRIMARY KEY, custody_id TEXT NOT NULL, segment INTEGER NOT NULL, fraction REAL NOT NULL, updated_at INTEGER NOT NULL)`);
 const get=db.prepare('SELECT * FROM police_transport_origin_lab WHERE login_key=?');
 const insert=db.prepare('INSERT INTO police_transport_origin_lab VALUES(?,NULL,?,?,?,?,?)');
 const bind=db.prepare('UPDATE police_transport_origin_lab SET custody_id=? WHERE login_key=? AND custody_id IS NULL');
 const remove=db.prepare('DELETE FROM police_transport_origin_lab WHERE login_key=? AND custody_id=?');
 const oldCheckpoint=db.prepare('SELECT custody_id FROM police_motion_lab WHERE login_key=?');
 const deleteCheckpoint=db.prepare('DELETE FROM police_motion_lab WHERE login_key=? AND custody_id=?');
 const insertCheckpoint=db.prepare('INSERT INTO police_motion_lab(login_key,custody_id,segment,fraction,updated_at) VALUES(?,?,0,0,?)');
 const ledger=createPoliceTransportLedgerLab(db,custody,(actor,patrol,plan)=>{
  const row=get.get(actor),state=custody.read(actor);
  if(!row||!state.ok||row.patrol_id!==patrol||row.station_id!==plan.stationId||row.world_version!==world.worldVersion||plan.worldVersion!==row.world_version||!pointOk(row))return false;
  // The null identifier is only allowed while capture holds the transaction;
  // it must never validate a persisted or unrelated active custody.
  if(state.state.phase==='free'){if(row.custody_id!==null)return false;}
  else if(state.state.phase==='transport'){if(row.custody_id!==state.state.custodyId||row.station_id!==state.state.stationId)return false;}
  else return false;
  return world.verifyTransport({x:row.x,z:row.z},row.station_id,plan)===true;
 });
 class Abort extends Error {constructor(result){super('origin_aborted');this.result=result;}}
 const capture=db.transaction((actor,station,patrol,plan)=>{
  if(!actorOk(actor)||!Number.isSafeInteger(station)||station<0||!idOk(patrol))return {ok:false,error:'invalid'};
  const state=custody.read(actor);if(!state.ok)return state;
  if(state.state.phase!=='free')return {ok:false,error:'already_detained'};
  if(get.get(actor))return {ok:false,error:'inconsistent_origin'};
  let car,now;try{now=clock();car=resolvePatrol(actor,patrol);}catch{return {ok:false,error:'unavailable'};}
  if(!Number.isSafeInteger(now)||now<0||!car||car.id!==patrol||car.active!==true||car.hasDriver!==true||car.pursuit!==true||car.sirens!==true||!pointOk(car)||!Number.isFinite(car.speed)||Math.abs(car.speed)>=3||!Number.isSafeInteger(car.updatedAt)||car.updatedAt<0||car.updatedAt>now||now-car.updatedAt>MAX_AGE)return {ok:false,error:'patrol_unavailable'};
  insert.run(actor,patrol,station,world.worldVersion,car.x,car.z);
  const result=ledger.capture(actor,station,patrol,plan);
  if(!result.ok)throw new Abort(result);
  if(bind.run(result.state.custodyId,actor).changes!==1)throw Error('origin binding missing');
  // A crash immediately after capture must not lose the only recoverable
  // starting position. The custody timestamp was generated inside capture.
  const prior=oldCheckpoint.get(actor);
  if(prior && deleteCheckpoint.run(actor,prior.custody_id).changes!==1)throw Error('old checkpoint missing');
  insertCheckpoint.run(actor,result.state.custodyId,result.state.startedAt);
  return result;
 });
 const arrive=db.transaction((actor,id,station)=>{
  const result=ledger.arrive(actor,id,station);if(!result.ok)return result;
  if(remove.run(actor,id).changes!==1)throw Error('origin missing');return result;
 });
 const readTx=db.transaction(actor=>{
  const result=ledger.readTrip(actor);if(!result.ok)return result;
  const row=get.get(actor);
  if(result.state.phase==='transport'){
   if(!row||row.custody_id!==result.state.custodyId)return {ok:false,error:'inconsistent_origin'};
  }else if(row)return {ok:false,error:'inconsistent_origin'};
  return result;
 });
 const readTrip=actor=>readTx(actor);
 const release=db.transaction((actor,id)=>{const r=readTrip(actor);return r.ok?ledger.release(actor,id):r;});
 return {readTrip,read:actor=>{const r=readTrip(actor);return r.ok?{ok:true,state:r.state}:r;},
  capture:(actor,station,patrol,plan)=>{try{return capture.immediate(actor,station,patrol,plan);}catch(e){if(e instanceof Abort)return e.result;throw e;}},
  arrive:(actor,id,station)=>arrive.immediate(actor,id,station),release:(actor,id)=>release.immediate(actor,id)};
}
module.exports={createPoliceTransportOriginLab,MAX_AGE};
