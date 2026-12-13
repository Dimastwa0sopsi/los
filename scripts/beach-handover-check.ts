import './domstub';
import { strict as assert } from 'node:assert';
import { Collision } from '../src/game/collision';
import { RNG } from '../src/game/config';
import { NPC_OWNERSHIP_RADIUS, PedSystem, POSE_CODES, pedestrianObstacle, type PedestrianContext } from '../src/game/npc';
import { generateLayout } from '../src/game/worldgen';

const L=generateLayout(), col=new Collision(L.colliders), point={x:-162,z:480};
const create=(seed:number,cities=0)=>{
  const system=new PedSystem(L);(system as any).beachRandom=new RNG(seed);system.init(cities,0,0);
  for(const p of [...system.peds])if(p.kind!=='beach')system.removePed(p);
  return system;
};
const context=(x:number,z:number,id?:number,observers:{x:number;z:number}[]=[],suppress?:(x:number,z:number)=>boolean):PedestrianContext=>({
  px:x,pz:z,py:0,playerVisible:false,ownerId:id,observers,suppress,inside:false,viewDist:160,
  lightState:()=>'',hitPlayer:()=>false,vehicles:[],obstacles:(x,z,y)=>pedestrianObstacle(col,x,z,y),
});
const single=()=>{
  const s=create(101), p=s.peds.find(q=>q.spot===1)!;
  for(const q of [...s.peds])if(q!==p)s.removePed(q);
  Object.assign(p,{x:point.x,y:0,z:point.z,homeX:point.x,homeZ:point.z,state:'stand'});
  s.setBeachDay(false);s.update(.05,0,context(point.x+350,point.z,1));assert.equal(p.state,'gone');
  return {s,p};
};
const walk=POSE_CODES.indexOf('walk'), dead=POSE_CODES.indexOf('dead');
const row=()=>[700,point.x,point.z,0,walk,0,12345,2];
const far=()=>context(point.x+350,point.z,1);
const near=()=>context(point.x+199,point.z,1);

// Only an actual outside-to-inside transition can claim a recently observed
// live beach source. Do not resurrect a source first seen already inside,
// removed, dead, stale, changed, malformed or belonging to a lower-ID peer.
for(const mode of ['first-inside','removed','dead','stale','changed-seed','not-beach','bad-seed','lower-id','interior'] as const) {
  const {s,p}=single(), r=row(), owner=mode==='lower-id'?0:2;
  if(mode==='dead')r[4]=dead;
  if(mode==='not-beach')r[7]=0;
  if(mode==='bad-seed')r[6]=1_000_001;
  s.applySnapshot(owner,[r]);
  if(mode!=='first-inside')s.update(.05,.1,far());
  if(mode==='stale')s.peds.find(q=>q.kind==='puppet')!.netT=performance.now()-4000;
  if(mode==='removed') {s.applySnapshot(owner,[]);s.applySnapshot(owner,[r]);}
  if(mode==='changed-seed') {const changed=[...r];changed[6]++;s.applySnapshot(owner,[changed]);}
  const inside=near();if(mode==='interior')inside.inside=true;
  s.update(.05,.2,inside);
  assert.equal(p.state,'gone',`${mode}: resurrected an ineligible snapshot`);
  assert(!s.snapshot(inside.px,inside.pz,200).some(q=>q[0]===p.uid));
  s.dispose();
}

// Relay data comes from another client. Bound the number of character models,
// reject malformed IDs/seeds/phases, and normalize angles before they reach
// angleDiff (whose loop cannot safely consume an enormous untrusted angle).
{
  const s=create(101), huge=[700,point.x,point.z,1e308,walk,0,12345,2];
  s.applySnapshot(2,[huge]);
  const p=s.peds.find(q=>q.kind==='puppet')!;
  assert(p && Math.abs(p.a)<=Math.PI && Math.abs(p.ta!)<=Math.PI,'unbounded network angle');
  const bad=[
    [-1,point.x,point.z,0,walk,0,12345,2],
    [701,point.x,point.z,0,walk,NaN,12345,2],
    [702,point.x,point.z,0,walk,0,1_000_001,2],
    [703,1e100,point.z,0,walk,0,12345,2],
    [704,point.x,point.z,0,1.5,0,12345,2],
    [705,point.x,point.z,0,1e100,0,12345,2],
  ];
  s.applySnapshot(2,bad);assert(!s.peds.some(q=>q.kind==='puppet'),'malformed snapshot accepted');
  const many=Array.from({length:80},(_,i)=>[i,point.x+i*.01,point.z,0,walk,0,1000+i,2]);
  s.applySnapshot(2,many);assert.equal(s.peds.filter(q=>q.kind==='puppet').length,64,'receiver exceeded packet limit');
  s.dispose();
}

// A fresh but physically occupied snapshot is not materialized inside a car.
// Once the car moves away the still-present source can be transferred.
{
  const {s,p}=single(),r=row();s.applySnapshot(2,[r]);s.update(.05,.1,far());
  const blocked=near();blocked.vehicles=[{x:point.x,y:0,z:point.z,height:2,speed:0,r:2,heading:0,length:4,width:2,canHit:false}];
  s.update(.05,.2,blocked);assert.equal(p.state,'gone','handover spawned inside a car');
  blocked.vehicles=[];s.update(.05,.3,blocked);assert.equal(p.state,'leave','released source was not transferred');
  s.dispose();
}

// An adopted visitor can walk outside 200 m while the old owner's frozen
// visitor is still suppressed at the handover point. Keep publishing the
// departure while that original point remains in the owner's area.
{
  const {s,p}=single(),r=row(), ownerX=point.x+200;
  s.applySnapshot(2,[r]);s.update(.05,.1,far());
  const c=context(ownerX,point.z,1,[{x:point.x+7,z:point.z+5}]);
  s.update(.05,.2,c);assert.equal(p.state,'leave');
  const first={x:p.x,z:p.z};
  assert(!s.snapshot(ownerX+2,point.z,200).some(q=>q[0]===p.uid),'margin survived leaving the anchor area');
  p.x=ownerX-221;p.z=point.z;
  assert(!s.snapshot(ownerX,point.z,200).some(q=>q[0]===p.uid),'handover margin was unbounded');
  p.x=first.x;p.z=first.z;p.state='stand';
  assert(!s.snapshot(ownerX,point.z,200).some(q=>q[0]===p.uid),'margin applied outside a departure');
  p.state='leave';
  let beyond=false;
  for(let i=0;i<400 && p.state==='leave';i++) {
    const distance=Math.abs(p.x-ownerX)+Math.abs(p.z-point.z);
    if(distance>200)beyond=true;
    assert(s.snapshot(ownerX,point.z,200).some(q=>q[0]===p.uid),`visitor vanished at distance ${distance}`);
    s.update(.05,.25+i*.05,c);
  }
  assert(beyond,'test did not move the visitor past the boundary');
  assert.equal(p.state,'gone','transferred departure did not finish');
  assert.equal(s.snapshot(ownerX,point.z,200).length,0);
  s.dispose();
}

// A maximum city-pedestrian setting shifts all local UIDs. Test six distinct
// random crowds: the lower-ID client has already retired its whole beach and
// sees the other player's snapshots from beyond the 200 m ownership boundary.
// Only sources in the new owner's coverage are continued, preserving their
// transmitted appearance and last position without matching local UIDs.
let transferred=0;
for(const seed of [1,7,42,101,202,999]) {
  const a=create(seed,0),b=create(seed+11,30),host={x:200,z:480},guest={x:-210,z:480},next={x:-100,z:480};
  a.setBeachDay(false);a.update(.05,0,context(host.x,host.z,1));
  assert(a.peds.every(p=>p.state==='gone'));
  b.setBeachDay(false);b.update(.05,0,context(guest.x,guest.z,2,[host]));
  const rows=b.snapshot(guest.x,guest.z,200).filter(r=>r[7]===2);
  assert.equal(rows.length,26);
  a.applySnapshot(2,rows);a.update(.05,.05,context(host.x,host.z,1,[guest]));
  const eligible=rows.filter(r=>Math.abs(r[1]-next.x)+Math.abs(r[2]-next.z)<=NPC_OWNERSHIP_RADIUS);
  assert(eligible.length>=10);
  a.update(.05,.1,context(next.x,next.z,1,[guest]));
  const adopted=a.peds.filter(p=>p.kind==='beach' && p.active && p.state==='leave');
  assert.equal(adopted.length,eligible.length,`seed ${seed}: missing or extra visitors`);
  assert.equal(new Set(adopted.map(p=>p.uid)).size,adopted.length);
  for(const r of eligible) {
    const p=adopted.find(q=>q.seed===r[6]);
    assert(p && Math.hypot(p.x-r[1],p.z-r[2])<.3,`seed ${seed}: identity or position changed`);
    assert(p.char.look.top==='swim' && p.char.look.shoes==='@barefoot');
  }
  // An in-flight old snapshot is harmless locally; the higher-ID owner then
  // suppresses its copies and the actual empty/partial snapshot removes them.
  a.applySnapshot(2,rows);
  assert(!a.peds.some(p=>p.kind==='puppet' && eligible.some(r=>r[0]===p.uid)),`seed ${seed}: duplicate source`);
  b.update(.05,.15,context(guest.x,guest.z,2,[next],(x,z)=>Math.abs(x-next.x)+Math.abs(z-next.z)<=NPC_OWNERSHIP_RADIUS));
  const remaining=b.snapshot(guest.x,guest.z,200).filter(r=>r[7]===2);
  a.applySnapshot(2,remaining);
  assert.equal(adopted.length+remaining.length,rows.length,`seed ${seed}: ownership did not partition the crowd`);
  transferred+=adopted.length;
  // Remove the staged peer snapshots and finish one real collision-aware night.
  if(seed===101) {
    a.applySnapshot(2,[]);
    for(let i=0;i<3000;i++)a.update(.1,i*.1,context(next.x,next.z,1,[guest]));
    assert(adopted.every(p=>p.state==='gone'),'transferred visitors failed to complete departure');
  }
  a.dispose();b.dispose();
}
console.log(`✓ ночная передача: ${transferred} NPC в шести случайных толпах, разные UID, повторный снимок и защищённые крайние случаи`);
