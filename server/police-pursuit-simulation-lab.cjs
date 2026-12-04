'use strict';
/* Isolated in-memory patrol pursuit experiment, never wired to live. Spawn,
 * assignment, tick, target snapshots, reservation checks, routes and
 * obstruction data are trusted server operations. Routing is provided by a
 * server-owned planner; this is not vehicle physics or persistence. A
 * scheduler must step before supplying a capture snapshot. */
const {normalizeLogin}=require('./account-store.cjs');
const SPEED=6, STOP_DISTANCE=4, MAX_DT_MS=250, MAX_SEGMENT=.25, MAX_AGE_MS=500, VERTICAL=2.5, MAX_PATROLS=4096;
const idOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(s);
const actorOk=a=>typeof a==='string'&&!!a&&normalizeLogin(a)===a;
const timeOk=n=>Number.isSafeInteger(n)&&n>=0;
const pointOk=p=>!!p&&[p.x,p.y,p.z].every(n=>Number.isFinite(n)&&Math.abs(n)<=100000);
function createPolicePursuitSimulationLab({clock=Date.now,resolveTarget,sessionActive,patrolAvailable,planRoute,clearSegment}){
 if(![clock,resolveTarget,sessionActive,patrolAvailable,planRoute,clearSegment].every(f=>typeof f==='function'))throw TypeError('trusted callbacks required');
 const patrols=new Map(),targets=new Map();
 const copy=p=>({id:p.id,active:p.eligible,hasDriver:p.eligible,pursuit:p.eligible,sirens:p.eligible,x:p.x,y:p.y,z:p.z,speed:p.speed,updatedAt:p.updatedAt,blocked:p.blocked});
 function spawn(id,position){
  if(!idOk(id)||!pointOk(position))return {ok:false,error:'invalid'};
  if(patrols.has(id))return {ok:false,error:'exists'};
  if(patrols.size>=MAX_PATROLS)return {ok:false,error:'capacity'};
  const now=clock();if(!timeOk(now))return {ok:false,error:'invalid_clock'};
  patrols.set(id,{id,x:position.x,y:position.y,z:position.z,target:null,session:null,eligible:false,speed:0,updatedAt:now,blocked:false});return {ok:true};
 }
 function assign(id,actor,session){
  if(!idOk(id)||!actorOk(actor)||typeof session!=='string'||!session||session.length>128)return {ok:false,error:'invalid'};
  const p=patrols.get(id);if(!p)return {ok:false,error:'not_found'};
  if(p.target||targets.has(actor))return {ok:false,error:'busy'};
  let allowed=false;try{allowed=sessionActive(actor,session)===true&&patrolAvailable(id)===true;}catch{}
  if(!allowed)return {ok:false,error:'unavailable'};
  const now=clock();if(!timeOk(now)||now<p.updatedAt)return {ok:false,error:'invalid_clock'};
  p.target=actor;p.session=session;p.eligible=false;p.speed=0;p.blocked=false;p.updatedAt=now;targets.set(actor,id);return {ok:true};
 }
 function unassign(id){const p=patrols.get(id);if(!p)return false;if(p.target)targets.delete(p.target);p.target=null;p.session=null;p.eligible=false;p.speed=0;p.blocked=false;return true;}
 function step(id){
  const p=patrols.get(id);if(!p)return {ok:false,error:'not_found'};
  const now=clock();if(!timeOk(now)||now<p.updatedAt){p.eligible=false;return {ok:false,error:'invalid_clock'};}
  const dt=Math.min(now-p.updatedAt,MAX_DT_MS)/1000,previousSpeed=p.speed,previousBlocked=p.blocked;p.updatedAt=now;p.eligible=false;p.speed=dt===0?previousSpeed:0;p.blocked=false;
  let t,valid=false;
  try{
   t=p.target&&resolveTarget(p.target,p.session);
   valid=!!t&&t.ok===true&&t.actor===p.target&&t.session===p.session&&t.active===true&&t.interior===false&&t.inVehicle===false&&t.wanted===3&&pointOk(t.player)&&timeOk(t.player.updatedAt)&&t.player.updatedAt<=now&&now-t.player.updatedAt<=MAX_AGE_MS&&Math.abs(t.player.y-p.y)<=VERTICAL&&sessionActive(p.target,p.session)===true&&patrolAvailable(id)===true;
  }catch{return {ok:false,error:'unavailable'};}
  if(!valid)return {ok:true,patrol:copy(p)};
  let route,validRoute=false;try{
   route=planRoute(id,{x:p.x,z:p.z},{x:t.player.x,z:t.player.z});
   validRoute=Array.isArray(route)&&route.length>=2&&route.length<=2048&&Array.from(route).every(q=>q&&Number.isFinite(q.x)&&Number.isFinite(q.z)&&Math.abs(q.x)<=100000&&Math.abs(q.z)<=100000)&&Math.hypot(route[0].x-p.x,route[0].z-p.z)<1e-6&&Math.hypot(route[route.length-1].x-t.player.x,route[route.length-1].z-t.player.z)<7.5;
  }catch{validRoute=false;}
  if(!validRoute){p.blocked=true;return {ok:true,patrol:copy(p)};}
  p.eligible=true;
  // A duplicate tick is not evidence that a moving patrol has stopped, but
  // route validity must still be rechecked before marking it eligible.
  if(dt===0){p.speed=previousSpeed;p.blocked=previousBlocked;return {ok:true,patrol:copy(p)};}
  let remaining=SPEED*dt,moved=0;
  for(let i=1;i<route.length&&remaining>1e-9;i++){
   const dx=route[i].x-p.x,dz=route[i].z-p.z,dist=Math.hypot(dx,dz);
   if(dist<1e-9)continue;
   const length=Math.min(remaining,dist),steps=Math.ceil(length/MAX_SEGMENT);
   let stopped=false;
   for(let j=0;j<steps;j++){
    const from={x:p.x,y:p.y,z:p.z},stepLength=length/steps,ux=dx/dist,uz=dz/dist;
    // Do not drive into the target even if the destination is on the road.
    const rx=p.x-t.player.x,rz=p.z-t.player.z,r=Math.hypot(rx,rz),projection=rx*ux+rz*uz;
    if(r<=STOP_DISTANCE+1e-9&&projection<0){stopped=true;break;}
    const discriminant=projection*projection-(r*r-STOP_DISTANCE*STOP_DISTANCE);
    const hit=discriminant>=0?-projection-Math.sqrt(discriminant):Infinity;
    const advance=hit>=0&&hit<stepLength?hit:stepLength;
    const to={x:p.x+ux*advance,y:p.y,z:p.z+uz*advance};
    let clear=false;try{clear=pointOk(to)&&clearSegment(id,from,to)===true;}catch{}
    if(!clear){p.blocked=true;break;}p.x=to.x;p.z=to.z;moved+=advance;
    if(advance<stepLength){stopped=true;break;}
   }
   if(p.blocked||stopped)break;remaining-=length;
  }
  p.speed=moved/dt;return {ok:true,patrol:copy(p)};
 }
 function snapshotFor(actor){const id=targets.get(actor),p=id&&patrols.get(id);return p?{ok:true,actor,session:p.session,patrol:copy(p)}:{ok:false,error:'not_found'};}
 return {spawn,assign,unassign,step,snapshotFor};
}
module.exports={createPolicePursuitSimulationLab,SPEED,STOP_DISTANCE,MAX_DT_MS,MAX_SEGMENT,MAX_AGE_MS,VERTICAL};
