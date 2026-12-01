'use strict';
/* Isolated experiment. NOT a live endpoint. The resolver must return snapshots
 * from server-authoritative sessions/vehicle registry, never client packets,
 * cosmetic parked projections, or unverified account_save coordinates.
 * Authentication, registry creation and lifecycle are NOT supplied here. */
const {normalizeLogin}=require('./account-store.cjs');
const {createTrunkTransferLab,countMap,CAPACITY}=require('./trunk-transfer-lab.cjs');
const MAX_AGE_MS=3000, MAX_REACH=2.5, MAX_VERTICAL=1.5;
const idValid=s=>typeof s==='string' && /^[a-zA-Z0-9_-]{1,48}$/.test(s) && !['__proto__','constructor','prototype'].includes(s);
const number=n=>typeof n==='number' && Number.isFinite(n);
const fresh=(t,now)=>Number.isSafeInteger(t)&&t>=0&&t<=now&&now-t<=MAX_AGE_MS;
function createTrunkAccessLab(db,accounts,items,catalogue,resolve,clock=Date.now){
 if(!(items instanceof Set)||!(catalogue instanceof Map)||typeof resolve!=='function'||typeof clock!=='function')throw TypeError('trusted inputs required');
 // Copy and validate configuration; caller cannot change a type after setup.
 const specs=new Map();
 for(const [type,spec] of catalogue){
  if(!idValid(type)||!spec||!number(spec.length)||spec.length<1||spec.length>50||!Number.isSafeInteger(spec.openMs)||spec.openMs<1||spec.openMs>10000)throw TypeError('invalid catalogue');
  specs.set(type,{length:spec.length,openMs:spec.openMs});
 }
 const transfers=createTrunkTransferLab(db,accounts,new Set(items),type=>specs.has(type));
 const account=db.prepare('SELECT state_json FROM accounts WHERE login_key=?');
 const allowed=(actor,uid,now)=>{
  if(!idValid(uid) || !Number.isSafeInteger(now) || now<0)return 'invalid';
  let context;try{context=resolve(actor,uid);}catch{return 'unavailable';}
  if(!context || typeof context.then==='function')return 'unavailable';
  const {player,vehicle}=context;
  if(!player || !vehicle || player.actor!==actor || vehicle.owner!==actor || vehicle.uid!==uid)return 'not_owned';
  if(!fresh(player.updatedAt,now)||!fresh(vehicle.updatedAt,now))return 'stale';
  if(player.interior!=='' || player.inVehicle!==false || player.active!==true || vehicle.listed!==false || vehicle.lidPresent!==true)return 'unavailable';
  const spec=specs.get(vehicle.type);if(!spec)return 'vehicle';
  const row=account.get(actor);let state;
  try{state=row && JSON.parse(row.state_json);}catch{return 'invalid_state';}
  if(!state || !Array.isArray(state.vehicles) || (state.listings!==undefined && !Array.isArray(state.listings)))return 'invalid_state';
  const cars=state.vehicles.filter(car=>car && car.uid===uid);
  if(cars.length!==1 || cars[0].type!==vehicle.type || (state.listings ?? []).some(listing=>listing && listing.uid===uid))return 'vehicle';
  if(![player.x,player.y,player.z,vehicle.x,vehicle.y,vehicle.z,vehicle.heading,vehicle.speed].every(number))return 'invalid';
  if(Math.abs(vehicle.speed)>=.3)return 'moving';
  if(vehicle.open!==true || !Number.isSafeInteger(vehicle.openedAt) || vehicle.openedAt<0 || vehicle.openedAt>now || now-vehicle.openedAt<spec.openMs)return 'closed';
  const rearX=vehicle.x-Math.sin(vehicle.heading)*spec.length/2, rearZ=vehicle.z-Math.cos(vehicle.heading)*spec.length/2;
  if(Math.abs(player.y-vehicle.y)>MAX_VERTICAL || Math.hypot(player.x-rearX,player.z-rearZ)>=MAX_REACH)return 'too_far';
  return null;
 };
 // Read only the requested owner's trunk; never return a full account or a
 // foreign vehicle's contents. The resolver and actor are server-supplied.
 const inspect=db.transaction((actor,uid)=>{
  if(typeof actor!=='string'||!actor||normalizeLogin(actor)!==actor)return {ok:false,error:'invalid_actor'};
  const problem=allowed(actor,uid,clock());if(problem)return {ok:false,error:problem};
  const row=account.get(actor);let state;
  try {state=JSON.parse(row.state_json);} catch {return {ok:false,error:'invalid_state'};}
  const matches=state.vehicles.filter(car=>car && car.uid===uid);
  if(matches.length!==1)return {ok:false,error:'vehicle'};
  const trunk=matches[0].trunk===undefined ? {} : matches[0].trunk;
  const count=countMap(trunk,CAPACITY);
  if(count===null)return {ok:false,error:'invalid_state'};
  return {ok:true,uid,trunk,count};
 });
 const tx=db.transaction((actor,revision,requestId,uid,item,amount,direction)=>{
  if(typeof actor!=='string'||!actor||normalizeLogin(actor)!==actor)return {ok:false,error:'invalid_actor'};
  const problem=allowed(actor,uid,clock());if(problem)return {ok:false,error:problem};
  return transfers.transfer(actor,revision,requestId,uid,item,amount,direction);
 });
 return {
  inspect:(actor,uid)=>inspect.immediate(actor,uid),
  transfer:(actor,revision,requestId,uid,item,amount,direction)=>tx.immediate(actor,revision,requestId,uid,item,amount,direction),
  // Recovery must remain possible after walking away; it cannot move items.
  recover:(actor,revision,requestId,uid,item,amount,direction)=>typeof actor==='string' && !!actor && normalizeLogin(actor)===actor
    ? transfers.recover(actor,revision,requestId,uid,item,amount,direction) : {ok:false,error:'invalid_actor'},
 };
}
module.exports={createTrunkAccessLab,MAX_AGE_MS,MAX_REACH,MAX_VERTICAL};
