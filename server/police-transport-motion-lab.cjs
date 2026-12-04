'use strict';
/* Isolated deterministic route follower, not live physics. Inputs, route,
 * tick clock and clearSegment must be server-owned; a callback which always
 * returns true is only a test stub. No vehicle steering, traffic, elevation,
 * bridge support or stuck recovery is implemented here. */
const MAX_STEP_MS=250, SPEED=8;
const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z);
function createPoliceTransportMotionLab(db,ledger,clearSegment,clock=Date.now){
 if(!db||!ledger||typeof ledger.readTrip!=='function'||typeof clearSegment!=='function'||typeof clock!=='function')throw TypeError('trusted inputs required');
 db.exec(`CREATE TABLE IF NOT EXISTS police_motion_lab (login_key TEXT PRIMARY KEY, custody_id TEXT NOT NULL, segment INTEGER NOT NULL, fraction REAL NOT NULL, updated_at INTEGER NOT NULL)`);
 const get=db.prepare('SELECT * FROM police_motion_lab WHERE login_key=?');
 const insert=db.prepare('INSERT INTO police_motion_lab(login_key,custody_id,segment,fraction,updated_at) VALUES(?,?,?,?,?)');
 const update=db.prepare('UPDATE police_motion_lab SET segment=?,fraction=?,updated_at=? WHERE login_key=? AND custody_id=?');
 const remove=db.prepare('DELETE FROM police_motion_lab WHERE login_key=? AND custody_id=?');
 const position=(route,i,f)=>{const a=route[i],b=route[Math.min(i+1,route.length-1)];return {x:a.x+(b.x-a.x)*f,z:a.z+(b.z-a.z)*f};};
 const step=db.transaction(actor=>{
  const trip=ledger.readTrip(actor);if(!trip.ok)return trip;
  if(trip.state.phase!=='transport')return {ok:false,error:'not_transport'};
  const now=clock();if(!Number.isSafeInteger(now)||now<0)return {ok:false,error:'invalid_clock'};
  const route=trip.plan.points,id=trip.state.custodyId;
  let row=get.get(actor);
  // Arrival may have committed just before a process crash, leaving an old
  // checkpoint behind. A verified new transport owns a different custody ID;
  // remove only that actor's obsolete checkpoint in the same transaction.
  if(row && row.custody_id!==id){remove.run(actor,row.custody_id);row=undefined;}
  if(!row){insert.run(actor,id,0,0,now);return {ok:true,custodyId:id,patrolId:trip.patrolId,position:position(route,0,0),arrived:false};}
  if(!Number.isSafeInteger(row.segment)||row.segment<0||row.segment>=route.length||!Number.isFinite(row.fraction)||row.fraction<0||row.fraction>=1||!Number.isSafeInteger(row.updated_at)||row.updated_at<0||(row.segment===route.length-1 && row.fraction!==0))return {ok:false,error:'invalid_checkpoint'};
  if(now<row.updated_at)return {ok:false,error:'clock_reversed'};
  let i=row.segment,f=row.fraction,remaining=SPEED*Math.min(now-row.updated_at,MAX_STEP_MS)/1000,blocked=false;
  while(i<route.length-1 && remaining>0){
   const a=route[i],b=route[i+1];if(!point(a)||!point(b))return {ok:false,error:'invalid_route'};
   const len=Math.hypot(b.x-a.x,b.z-a.z);
   if(len<1e-8){i++;f=0;continue;}
   const advance=Math.min(remaining,(1-f)*len),next=f+advance/len;
   const before=position(route,i,f),after=position(route,i,next);
   let clear;try{clear=clearSegment(actor,trip.patrolId,before,after);}catch{clear=false;}
   if(clear!==true){blocked=true;break;}
   remaining-=advance;f=next;
   if(f>=1-1e-10){i++;f=0;}
  }
  if(update.run(i,f,now,actor,id).changes!==1)throw Error('missing checkpoint');
  return {ok:true,custodyId:id,patrolId:trip.patrolId,position:position(route,i,f),arrived:i===route.length-1,blocked};
 });
 // Cleanup is trusted server bookkeeping after the matching custody transitions;
 // it cannot release a prisoner or delete an active journey's checkpoint.
 const cleanup=db.transaction((actor,id)=>{
  const trip=ledger.readTrip(actor);if(!trip.ok)return trip;
  const row=get.get(actor);if(!row || row.custody_id!==id)return {ok:false,error:'not_found'};
  if(trip.state.phase==='transport' && trip.state.custodyId===id)return {ok:false,error:'active_transport'};
  remove.run(actor,id);return {ok:true};
 });
 return {step:actor=>step.immediate(actor),cleanup:(actor,id)=>cleanup.immediate(actor,id)};
}
module.exports={createPoliceTransportMotionLab,MAX_STEP_MS,SPEED};
