'use strict';
/* Isolated police-car theft experiment, NOT live. Only a server-owned vehicle
 * registry and server simulation may supply vehicle/player positions. The
 * authentication callback must bind the current session. Spawn is a privileged
 * server operation and must never be exposed to a client. No driving, exiting,
 * vehicle repair/despawn or occupied-NPC ejection is implemented. */
const {randomUUID}=require('node:crypto');
const {normalizeLogin}=require('./account-store.cjs');
const {createPoliceWantedLedgerLab}=require('./police-wanted-ledger-lab.cjs');
const MAX_AGE=500, REACH=3, VERTICAL=1.5;
const actorOk=a=>typeof a==='string'&&!!a&&normalizeLogin(a)===a;
const idOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(s);
const reqOk=s=>typeof s==='string'&&/^[a-zA-Z0-9-]{16,80}$/.test(s);
const pointOk=p=>p&&[p.x,p.y,p.z].every(n=>Number.isFinite(n)&&Math.abs(n)<=100000);
function createPoliceVehicleTheftLab({db,custody,clock=Date.now,resolvePlayer,sessionActive,clearContact}){
 if(!db||!custody||typeof custody.read!=='function'||![clock,resolvePlayer,sessionActive,clearContact].every(f=>typeof f==='function'))throw TypeError('trusted dependencies required');
 db.exec(`CREATE TABLE IF NOT EXISTS police_theft_vehicle_lab (vehicle_id TEXT PRIMARY KEY, x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL, stolen_by TEXT UNIQUE);
 CREATE TABLE IF NOT EXISTS police_theft_evidence_lab (event_id TEXT PRIMARY KEY, login_key TEXT NOT NULL, kind TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS police_theft_request_lab (login_key TEXT NOT NULL, request_id TEXT NOT NULL, vehicle_id TEXT NOT NULL, outcome TEXT NOT NULL CHECK(outcome IN ('committed','cancelled')), event_id TEXT, before_stars INTEGER, after_stars INTEGER, revision INTEGER, PRIMARY KEY(login_key,request_id));`);
 const vehicle=db.prepare('SELECT * FROM police_theft_vehicle_lab WHERE vehicle_id=?');
 const byDriver=db.prepare('SELECT 1 FROM police_theft_vehicle_lab WHERE stolen_by=?');
 const createVehicle=db.prepare('INSERT INTO police_theft_vehicle_lab(vehicle_id,x,y,z) VALUES(?,?,?,?)');
 const claim=db.prepare('UPDATE police_theft_vehicle_lab SET stolen_by=? WHERE vehicle_id=? AND stolen_by IS NULL');
 const evidence=db.prepare('SELECT 1 FROM police_theft_evidence_lab WHERE event_id=? AND login_key=? AND kind=?');
 const insertEvidence=db.prepare('INSERT INTO police_theft_evidence_lab VALUES(?,?,?)');
 const request=db.prepare('SELECT * FROM police_theft_request_lab WHERE login_key=? AND request_id=?');
 const insert=db.prepare('INSERT INTO police_theft_request_lab VALUES(?,?,?,?,?,?,?,?)');
 const wanted=createPoliceWantedLedgerLab(db,custody,(actor,id,kind)=>!!evidence.get(id,actor,kind));
 const allowed=(a,s)=>{try{return sessionActive(a,s)===true;}catch{return false;}};
 const valid=(a,s,r,v)=>actorOk(a)&&typeof s==='string'&&s.length>0&&s.length<=128&&reqOk(r)&&idOk(v);
 const historical=(row,replay)=>({ok:true,outcome:row.outcome,requestId:row.request_id,vehicleId:row.vehicle_id,replay,...(row.outcome==='committed'?{before:row.before_stars,after:row.after_stars,revision:row.revision}:{})});
 // Trusted world setup only; never callable through the gateway.
 function spawn(id,p){if(!idOk(id)||!pointOk(p))return {ok:false,error:'invalid'};if(vehicle.get(id))return {ok:false,error:'exists'};createVehicle.run(id,p.x,p.y,p.z);return {ok:true};}
 class Abort extends Error {constructor(result){super('theft_aborted');this.result=result;}}
 const theft=db.transaction((actor,session,requestId,vehicleId)=>{
  if(!valid(actor,session,requestId,vehicleId))return {ok:false,error:'invalid'};
  if(!allowed(actor,session))return {ok:false,error:'unauthorized'};
  const old=request.get(actor,requestId);
  if(old)return old.vehicle_id===vehicleId?historical(old,true):{ok:false,error:'request_reused'};
  const state=custody.read(actor);if(!state.ok)return {ok:false,error:'custody_unavailable'};
  if(state.state.phase!=='free')return {ok:false,error:'detained'};
  const car=vehicle.get(vehicleId);if(!car || car.stolen_by!==null || byDriver.get(actor))return {ok:false,error:'vehicle_unavailable'};
  const now=clock();let player;try{player=resolvePlayer(actor,session);}catch{return {ok:false,error:'unavailable'};}
  if(!Number.isSafeInteger(now)||now<0||!player||!player.ok||player.actor!==actor||player.session!==session||player.active!==true||player.interior!==false||player.inVehicle!==false||!pointOk(player.player)||!Number.isFinite(player.player.speed)||Math.abs(player.player.speed)>=1.5||!Number.isSafeInteger(player.player.updatedAt)||player.player.updatedAt<0||player.player.updatedAt>now||now-player.player.updatedAt>MAX_AGE)return {ok:false,error:'player_unavailable'};
  const carPoint={x:car.x,y:car.y,z:car.z},p=player.player;
  if(!pointOk(carPoint)||Math.abs(p.y-car.y)>VERTICAL||Math.hypot(p.x-car.x,p.z-car.z)>=REACH)return {ok:false,error:'too_far'};
  let clear;try{clear=clearContact(p,carPoint);}catch{return {ok:false,error:'unavailable'};}
  if(clear!==true)return {ok:false,error:'blocked'};
  if(claim.run(actor,vehicleId).changes!==1)return {ok:false,error:'vehicle_unavailable'};
  const eventId=randomUUID();insertEvidence.run(eventId,actor,'police_vehicle_theft');
  const result=wanted.record(actor,eventId,'police_vehicle_theft');
  // A logical error after claiming must roll back all preceding writes too.
  if(!result.ok)throw new Abort(result);
  insert.run(actor,requestId,vehicleId,'committed',eventId,result.before,result.after,result.revision);
  return {ok:true,outcome:'committed',requestId,vehicleId,replay:false,before:result.before,after:result.after,revision:result.revision};
 });
 const recovery=db.transaction((actor,session,requestId,vehicleId)=>{
  if(!valid(actor,session,requestId,vehicleId))return {ok:false,error:'invalid'};
  if(!allowed(actor,session))return {ok:false,error:'unauthorized'};
  const current=wanted.read(actor);if(!current.ok)return current;
  let old=request.get(actor,requestId);
  if(old && old.vehicle_id!==vehicleId)return {ok:false,error:'request_reused'};
  if(!old){insert.run(actor,requestId,vehicleId,'cancelled',null,null,null,null);old=request.get(actor,requestId);}
  return {...historical(old,true),current:{stars:current.stars,revision:current.revision}};
 });
 return {spawn,wanted,steal:(a,s,r,v)=>{try{return theft.immediate(a,s,r,v);}catch(e){if(e instanceof Abort)return e.result;throw e;}},recover:(a,s,r,v)=>recovery.immediate(a,s,r,v)};
}
module.exports={createPoliceVehicleTheftLab,MAX_AGE,REACH,VERTICAL};
