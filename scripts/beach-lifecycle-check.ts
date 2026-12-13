import './domstub';
import { strict as assert } from 'node:assert';
import { BeachNavigation } from '../src/game/beachNavigation';
import { Collision } from '../src/game/collision';
import { RNG } from '../src/game/config';
import { VEHICLES } from '../src/game/data';
import { PedSystem, pedestrianObstacle, type PedestrianContext } from '../src/game/npc';
import { generateLayout } from '../src/game/worldgen';

const L = generateLayout(), col = new Collision(L.colliders);
const make = (seed: number) => {
  const system = new PedSystem(L);
  (system as any).beachRandom = new RNG(seed);
  system.init(0, 0, 0);
  for (const p of [...system.peds]) if (p.kind !== 'beach') system.removePed(p);
  assert.equal(system.peds.length, 26, `beach population seed ${seed}`);
  return system;
};
const parked = L.parked.filter(p => Math.abs(p.x + 210) + Math.abs(p.z - 480) < 160).map(p => {
  const spec = VEHICLES[p.type];
  return { x:p.x, z:p.z, y:0, height:spec.hei, speed:0, r:spec.len/2, heading:p.a, length:spec.len, width:spec.wid };
});
const context = (px = -210, pz = 480): PedestrianContext => ({
  px, pz, py:0, playerVisible:false, lightState:()=>'', hitPlayer:()=>false, inside:false, viewDist:220,
  obstacles:(x,z,y)=>pedestrianObstacle(col,x,z,y), vehicles:parked,
});

// In these two real locations the nearest grid cell is isolated by beach
// furniture, while a second visible cell connects to the exit. Validate every
// segment against the original collision geometry, including thin barriers.
{
  const nav=new BeachNavigation(L), exit={x:-164,z:480};
  for (const from of [{x:-197.8396870353496,z:429.0039976295084},{x:-190.09206458219057,z:552.4348453842103}]) {
    const route=nav.route(from,exit);assert(route?.length,'connected position mistaken for a dead end');
    let a=from;
    for(const b of route) {
      const steps=Math.max(1,Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/.1));
      for(let i=0;i<=steps;i++) assert(!pedestrianObstacle(col,a.x+(b.x-a.x)*i/steps,a.z+(b.z-a.z)*i/steps,0),'route crossed a solid');
      a=b;
    }
  }
  assert.equal(nav.route({x:-164,z:480},{x:-190,z:430}),null,'do not route to a blocked goal');
}

// Sample deterministic layouts, not just one random roll. Home and exit points
// must both be navigable, and initial characters must not overlap one another.
for (let seed = 1; seed <= 60; seed++) {
  const system = make(seed), people = system.peds;
  for (let i = 0; i < people.length; i++) {
    const p = people[i], depth = L.river.depth(p.x, p.z);
    assert(!pedestrianObstacle(col,p.x,p.z,p.y), `spawn inside a collider, seed ${seed}`);
    assert(!pedestrianObstacle(col,p.beachRoute!.exit.x,p.beachRoute!.exit.z,p.y), `blocked exit, seed ${seed}`);
    assert(p.spot === 3 ? depth >= .55 : depth === 0, `wrong spawn surface, seed ${seed}`);
    assert.equal(p.char.look.shoes,'@barefoot','beach outfit should not include street shoes');
    for (let j = i + 1; j < people.length; j++) {
      const q = people[j];
      assert(Math.hypot(p.x-q.x,p.z-q.z)>=2, `overlapping homes, seed ${seed}`);
      assert(Math.hypot(p.beachRoute!.exit.x-q.beachRoute!.exit.x,p.beachRoute!.exit.z-q.beachRoute!.exit.z)>=1.5, `overlapping exits, seed ${seed}`);
    }
  }
  system.dispose();
}

// Full transitions with actual world collision boxes and the stationary
// beach-parking vehicles. Sampling is additional to the steering's own
// per-segment collision checks, not a claim about every possible gameplay case.
let samples = 0;
for (const seed of [1,2,7,9,25,101,202,303,505,999]) {
  const system = make(seed), people = system.peds, ctx = context();
  const swimmers = new Map<number,{swim:boolean;walk:boolean}>();
  for (const p of people) if (p.spot === 3) swimmers.set(p.uid,{swim:false,walk:false});
  const step = (i:number, night:boolean) => {
    system.update(.1,i*.1,ctx);
    if (i % 5) return;
    for (let j = 0; j < people.length; j++) {
      const p = people[j];
      if (p.state === 'gone') continue;
      samples++;
      assert(!ctx.obstacles(p.x,p.z,p.y), `NPC entered solid geometry, seed ${seed}, tick ${i}`);
      const depth = L.river.depth(p.x,p.z);
      if (p.state === 'swim') assert(depth >= .55, `swimmer on dry land, seed ${seed}`);
      const event = swimmers.get(p.uid);
      if (night && event) {
        if (depth >= .55 && p.lastPose === 'swim') event.swim = true;
        if (depth < .55 && p.lastPose === 'walk') event.walk = true;
      }
      for (let k = j+1; k < people.length; k++) {
        const other = people[k];
        if (other.state !== 'gone') assert(Math.hypot(p.x-other.x,p.z-other.z)>=.78, `NPC overlap, seed ${seed}, tick ${i}`);
      }
    }
  };
  for (let i=0;i<200;i++) step(i,false);
  system.setBeachDay(false);
  for (let i=0;i<3000;i++) step(i,true);
  assert(people.every(p=>p.state==='gone'), `not everyone left by night, seed ${seed}`);
  assert([...swimmers.values()].every(e=>e.swim && e.walk), `swimmer did not transition onto shore, seed ${seed}`);
  system.setBeachDay(true);
  for (let i=0;i<4000;i++) step(i,false);
  assert(people.every(p=>p.state!=='gone' && p.timer!==-1), `visitor did not return, seed ${seed}`);
  system.dispose();
}

// Night/day changes must also settle off-screen; re-entering the beach at
// night must not restart a queue that was frozen for the whole night.
{
  const system=make(202), far=context(500,500);
  system.setBeachDay(false); system.update(.1,0,far);
  assert(system.peds.every(p=>p.state==='gone' && !p.char.root.visible));
  system.update(.1,.1,context());
  assert(system.peds.every(p=>p.state==='gone'), 'returning at night revived a visitor');
  system.setBeachDay(true); system.update(.1,.2,far);
  assert(system.peds.every(p=>p.state!=='gone' && p.timer!==-1));
  assert(system.peds.every(p=>p.x===p.homeX && p.z===p.homeZ));
  system.dispose();
}

// A sudden time change must turn visitors around where they are, rather than
// stacking them all at a single entrance.
{
  const system=make(303), ctx=context();
  system.setBeachDay(false);
  for (let i=0;i<50;i++) system.update(.1,i*.1,ctx);
  const before=system.peds.map(p=>({p,x:p.x,z:p.z,state:p.state}));
  system.setBeachDay(true);
  for (const b of before) {
    assert.equal(b.p.x,b.x); assert.equal(b.p.z,b.z);
    assert(b.state==='gone' ? b.p.state==='gone' : b.p.state==='walk');
  }
  for (let i=0;i<3500;i++) system.update(.1,i*.1,ctx);
  assert(system.peds.every(p=>p.state!=='gone' && p.timer!==-1));
  system.dispose();
}

// An occupied entrance cannot spawn a person on top of a player, a vehicle,
// or a solid. Arrival resumes once that temporary obstacle is removed.
for (const kind of ['player','remote','vehicle','solid'] as const) {
  const system=make(101), p=system.peds[0], exit=p.beachRoute!.exit, far=context(500,500);
  system.setBeachDay(false); system.update(.1,0,far); system.setBeachDay(true);
  const ctx=context(p.homeX,p.homeZ);
  if (kind==='player') { ctx.px=exit.x; ctx.pz=exit.z; ctx.playerVisible=true; ctx.observers=[{x:p.homeX,z:p.homeZ}]; }
  if (kind==='remote') ctx.otherPlayers=[{...exit,y:0}];
  if (kind==='vehicle') ctx.vehicles=[{...exit,y:0,height:2,speed:0,r:2,heading:0,length:4,width:2}];
  if (kind==='solid') ctx.obstacles=(x,z,y)=>Math.hypot(x-exit.x,z-exit.z)<1 || pedestrianObstacle(col,x,z,y);
  system.update(.1,0,ctx);
  assert.equal(p.state,'gone', `${kind} did not block arrival`);
  ctx.playerVisible=false; ctx.otherPlayers=[]; ctx.vehicles=[]; ctx.obstacles=(x,z,y)=>pedestrianObstacle(col,x,z,y);
  system.update(.1,.1,ctx);
  assert.equal(p.state,'walk', `${kind} did not release arrival`);
  assert(Math.hypot(p.x-exit.x,p.z-exit.z)<.3);
  system.dispose();
}

// A remote observer, including somebody in a vehicle, prevents an off-screen
// snap to a home they can see; the visitor starts at the entrance instead.
{
  const system=make(101), p=system.peds[0], far=context(500,500);
  system.setBeachDay(false); system.update(.1,0,far); system.setBeachDay(true);
  far.observers=[{x:p.homeX,z:p.homeZ}];
  system.update(.1,.1,far);
  assert.equal(p.state,'walk'); assert.equal(p.timer,-1);
  assert(Math.hypot(p.x-p.homeX,p.z-p.homeZ)>5,'visitor snapped into a remote observer’s view');
  system.dispose();
}

// Test the actual beach route together with the ordinary dynamic avoidance.
for (const kind of ['remote','vehicle'] as const) {
  const system=make(101), p=system.peds.find(q=>q.spot===1)!;
  for (const other of [...system.peds]) if (other!==p) system.removePed(other);
  Object.assign(p,{x:-162,z:470,homeX:-162,homeZ:490,tx:-162,tz:490,state:'walk',timer:-1});
  const ctx=context(); ctx.vehicles=[];
  if (kind==='remote') ctx.otherPlayers=[{x:-162,y:0,z:480}];
  else ctx.vehicles=[{x:-162,z:480,y:0,height:2,speed:0,r:2,heading:0,length:4,width:2}];
  for (let i=0;i<1200 && p.timer===-1;i++) {
    system.update(.1,i*.1,ctx);
    assert(!ctx.obstacles(p.x,p.z,p.y));
    if (kind==='remote') assert(Math.hypot(p.x+162,p.z-480)>=.84,'walked into another player');
    else assert(!(Math.abs(p.x+162)<1.44 && Math.abs(p.z-480)<2.44),'walked into parked car');
  }
  assert.equal(p.state,'stand',`did not get past ${kind}`);
  system.dispose();
}
console.log(`✓ пляжные NPC: 60 раскладок, 10 полных циклов, ${samples} выборочных проверок, берег/вода, препятствия и удалённый наблюдатель`);
