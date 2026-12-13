import './domstub';
import { strict as assert } from 'node:assert';
import { Collision } from '../src/game/collision';
import { RNG } from '../src/game/config';
import { Game } from '../src/game/game';
import { PedSystem, pedestrianObstacle, type PedestrianContext } from '../src/game/npc';
import { generateLayout } from '../src/game/worldgen';

const L=generateLayout(),col=new Collision(L.colliders),point={x:-162,z:480};
const create=()=>{
  const system=new PedSystem(L);(system as any).beachRandom=new RNG(101);system.init(0,0,0);
  const p=system.peds.find(q=>q.kind==='beach' && q.spot===1)!;
  for(const other of [...system.peds])if(other!==p)system.removePed(other);
  Object.assign(p,{x:point.x,y:0,z:point.z,homeX:point.x,homeZ:point.z,state:'stand',speed:1.4,seed:42});
  return {system,p};
};
const remote=(id:number,x:number,z:number,extra:Record<string,unknown>={})=>({
  id,x,y:0,z,ikey:'',visible:false,inVeh:false,hp:100,rideOwner:null,veh:null,...extra,
});
const game=(id:number,x:number,z:number,system:PedSystem)=>{
  const g=Object.create(Game.prototype) as any;
  Object.assign(g,{online:true,net:{id},px:x,pz:z,interior:null,interiorKey:()=>'',peds:system,
    remotes:new Map(),vehicles:[],inVeh:null,passenger:false});
  return g;
};
const context=(g:any):PedestrianContext=>({
  px:g.px,pz:g.pz,py:0,playerVisible:false,viewDist:160,inside:!!g.interior,
  otherPlayers:g.nearbyRemotePedestrians(),vehicles:g.pedestrianVehicles(),
  observers:[...g.remotes.values()].filter((r:any)=>!r.ikey).map((r:any)=>({x:r.x,z:r.z})),
  suppress:(x,z)=>g.suppressed(x,z),lightState:()=>'',hitPlayer:()=>false,
  obstacles:(x,z,y)=>pedestrianObstacle(col,x,z,y),
});

// The lower-ID player is beyond the simulation limit while two people are
// watching the beach. They keep simulating the departure locally; when the
// lower ID approaches, its corresponding visitor must not have been instantly
// discarded just because that owner was off-screen.
for(const distance of [225,350]) {
  const a=create(),b=create(),host=game(1,point.x+distance,point.z,a.system),guest=game(2,point.x+7,point.z,b.system);
  const hostOnGuest=remote(1,host.px,host.pz);
  host.remotes=new Map([[2,remote(2,guest.px,guest.pz)],[3,remote(3,point.x+8,point.z+4)]]);
  guest.remotes=new Map([[1,hostOnGuest],[3,remote(3,point.x+8,point.z+4)]]);
  a.system.setBeachDay(false);b.system.setBeachDay(false);
  a.system.update(.1,0,context(host));b.system.update(.1,0,context(guest));
  assert.equal(a.p.state,'leave',`distant owner discarded a watched departure at ${distance} m`);
  assert(a.p.active && b.p.active);
  assert(Math.hypot(a.p.x-point.x,a.p.z-point.z)>0,'watched departure was frozen');
  host.px=a.p.x+199;host.pz=a.p.z;hostOnGuest.x=host.px;hostOnGuest.z=host.pz;
  a.system.update(.1,.1,context(host));b.system.update(.1,.1,context(guest));
  assert(!b.p.active,'higher ID failed to suppress its local copy');
  assert(a.system.snapshot(host.px,host.pz,200).some(row=>row[0]===a.p.uid),'nothing to hand over to observers');
  a.system.dispose();b.system.dispose();
}

// A player who was far away and unobserved at sunset has already retired its
// visitors. A later peer can still be watching a departure. Once its snapshot
// was actually observed outside the ownership radius, entering the radius must
// continue that visitor rather than suppressing it into an empty snapshot.
{
  const a=create(),b=create(),host=game(1,point.x+350,point.z,a.system),guest=game(2,point.x+7,point.z,b.system);
  a.system.setBeachDay(false);a.system.update(.1,0,context(host));assert.equal(a.p.state,'gone');
  Object.assign(a.p,{hp:0,hitByMe:2,dropped:true,knockT:3,scareT:5,foe:2});
  b.p.uid+=1000;b.p.seed=43;
  host.remotes.set(2,remote(2,guest.px,guest.pz));
  const hostOnGuest=remote(1,host.px,host.pz);guest.remotes.set(1,hostOnGuest);
  b.system.setBeachDay(false);b.system.update(.1,.1,context(guest));
  const source=b.system.snapshot(guest.px,guest.pz,200).find(row=>row[0]===b.p.uid)!;
  assert(source && source[7]===2 && b.p.state==='leave');
  a.system.applySnapshot(2,[source]);
  const puppet=a.system.peds.find(q=>q.kind==='puppet' && q.owner===2)!;
  const transferredChar=puppet.char,retiredChar=a.p.char;
  const ownerContext=()=>Object.assign(context(host),{ownerId:1});
  a.system.update(.1,.2,ownerContext());
  assert.equal(a.p.state,'gone','unowned visitor was claimed while still beyond the boundary');
  host.px=source[1]+199;host.pz=source[2];hostOnGuest.x=host.px;hostOnGuest.z=host.pz;
  a.system.update(.1,.3,ownerContext());b.system.update(.1,.3,context(guest));
  const continued=a.system.snapshot(host.px,host.pz,200).find(row=>row[0]===a.p.uid);
  assert(!b.p.active,'previous owner did not suppress its local visitor');
  assert(continued,'late-watched visitor vanished on handover');
  assert.equal(a.p.state,'leave');assert.equal(continued[6],source[6],'handover lost the visitor appearance');
  assert.equal(a.p.hp,100);assert.equal(a.p.hitByMe,undefined);assert.equal(a.p.dropped,false);
  assert.equal(a.p.knockT,0);assert.equal(a.p.scareT,0);assert.equal(a.p.foe,undefined);
  assert.equal(a.p.char,transferredChar,'existing network model was not transferred');
  assert(a.system.group.children.includes(transferredChar.root) && !a.system.group.children.includes(retiredChar.root));
  assert(Math.hypot(continued[1]-source[1],continued[2]-source[2])<1,'handover jumped far from the last snapshot');
  assert.notEqual(a.p.uid,b.p.uid,'test must not rely on matching client-local IDs');
  a.system.applySnapshot(2,[source]);
  assert(!a.system.peds.some(q=>q.kind==='puppet' && q.owner===2 && q.uid===b.p.uid),'repeated old snapshot created a local duplicate');
  const reused=[...source];reused[6]++;
  a.system.applySnapshot(2,[reused]);
  assert(a.system.peds.some(q=>q.kind==='puppet' && q.owner===2 && q.uid===b.p.uid && q.seed===reused[6]),
    'a genuinely different appearance reusing the UID was hidden');
  a.system.applySnapshot(2,[]);
  assert(a.system.snapshot(host.px,host.pz,200).some(row=>row[0]===a.p.uid),'empty previous-owner snapshot removed the transferred visitor');
  a.system.dispose();b.system.dispose();
}

// Off-screen simulation must also retain nearby players and cars, not merely
// the observer coordinates. Both block an entrance hundreds of metres away.
for(const kind of ['player','car'] as const) {
  const {system,p}=create(),g=game(1,500,500,system);
  system.setBeachDay(false);system.update(.1,0,context(g));assert.equal(p.state,'gone');
  system.setBeachDay(true);
  const exit=p.beachRoute!.exit;
  g.remotes.set(2,remote(2,p.homeX,p.homeZ));
  if(kind==='player')g.remotes.set(3,remote(3,exit.x,exit.z));
  else g.vehicles.push({x:exit.x,y:0,z:exit.z,heading:0,speed:0,role:'remote',
    spec:{len:4,wid:2,hei:2},model:{group:{visible:false}}});
  const ctx=context(g);
  if(kind==='player')assert(ctx.otherPlayers?.some(q=>q.x===exit.x && q.z===exit.z),'distant observer omitted');
  else assert(ctx.vehicles.some(q=>q.x===exit.x && q.z===exit.z),'distant car omitted');
  system.update(.1,.1,ctx);assert.equal(p.state,'gone',`${kind} did not block distant entrance`);
  g.remotes.delete(3);g.vehicles=[];system.update(.1,.2,context(g));
  assert.equal(p.state,'walk',`${kind} did not release distant entrance`);
  system.dispose();
}

// The saved position may be near the owner while the entrance is far beyond
// it. A remote obstacle at that entrance must not be dropped from context.
for(const kind of ['player','car'] as const) {
  const {system,p}=create(),g=game(1,500,500,system);
  Object.assign(p,{x:-200,z:607,homeX:-200,homeZ:607});
  system.setBeachDay(false);system.update(.1,0,context(g));assert.equal(p.state,'gone');
  g.px=p.x+210;g.pz=p.z;system.setBeachDay(true);
  const exit=p.beachRoute!.exit;
  assert(Math.abs(exit.x-g.px)+Math.abs(exit.z-g.pz)>220);
  g.remotes.set(2,remote(2,exit.x+3,exit.z));
  if(kind==='player')g.remotes.set(3,remote(3,exit.x,exit.z));
  else g.vehicles.push({x:exit.x,y:0,z:exit.z,heading:0,speed:0,role:'remote',
    spec:{len:4,wid:2,hei:2},model:{group:{visible:false}}});
  const ctx=context(g);
  if(kind==='player')assert(ctx.otherPlayers?.some(q=>q.x===exit.x && q.z===exit.z),'player at distant entrance omitted');
  else assert(ctx.vehicles.some(q=>q.x===exit.x && q.z===exit.z),'car at distant entrance omitted');
  system.update(.1,.1,ctx);assert.equal(p.state,'gone',`${kind} did not block distant entrance from a nearby home`);
  system.dispose();
}

// An indoor client cannot simulate outdoor physics or transmit its NPCs, but
// it should retain a watched departure until it exits and can own them again.
{
  const {system,p}=create(),g=game(1,500,500,system);
  g.interior={};g.remotes.set(2,remote(2,p.x+8,p.z));
  system.setBeachDay(false);system.update(.1,0,context(g));
  assert.equal(p.state,'leave','indoor future owner discarded a watched departure');
  assert(!p.active,'an outdoor NPC was activated inside a building');
  g.interior=null;g.px=p.x+199;g.pz=p.z;system.update(.1,.1,context(g));
  assert(system.snapshot(g.px,g.pz,200).some(row=>row[0]===p.uid),'indoor owner exit has an empty snapshot');
  system.dispose();
}

// A player may watch the entrance even when the destination on the far side
// of the beach is outside their view. Never teleport an arrival away from the
// entrance, or an in-progress return away from its visible current position.
for(const who of ['local','remote'] as const) {
  const {system,p}=create(),g=game(1,500,500,system);
  Object.assign(p,{x:-200,z:607,homeX:-200,homeZ:607});
  assert(!pedestrianObstacle(col,p.homeX,p.homeZ,p.y));
  system.setBeachDay(false);system.update(.1,0,context(g));assert.equal(p.state,'gone');
  system.setBeachDay(true);
  const exit=p.beachRoute!.exit, watcher={x:exit.x+3,z:exit.z};
  assert(Math.abs(watcher.x-p.homeX)+Math.abs(watcher.z-p.homeZ)>150);
  if(who==='local') {g.px=watcher.x;g.pz=watcher.z;}
  else g.remotes.set(2,remote(2,watcher.x,watcher.z));
  system.update(.1,.1,context(g));
  assert.equal(p.state,'walk',`${who}: arrival jumped straight to an unseen destination`);
  assert(Math.hypot(p.x-exit.x,p.z-exit.z)<1,`${who}: arrival was not near the visible entrance`);
  system.update(.1,.2,context(g));
  assert.equal(p.state,'walk',`${who}: visible in-progress return jumped to destination`);
  system.dispose();
}

// With nobody watching, the existing inexpensive night shortcut remains valid.
{
  const {system,p}=create(),g=game(1,500,500,system);
  system.setBeachDay(false);system.update(.1,0,context(g));assert.equal(p.state,'gone');
  system.dispose();
}
console.log('✓ переходы пляжа: наблюдатели, дальний и находящийся в помещении ведущий, смена владельца и занятый вход');
