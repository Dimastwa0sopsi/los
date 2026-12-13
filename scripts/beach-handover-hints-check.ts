import './domstub';
import { strict as assert } from 'node:assert';
import { Collision } from '../src/game/collision';
import { RNG } from '../src/game/config';
import { Game } from '../src/game/game';
import { PedSystem, POSE_CODES, pedestrianObstacle, type PedestrianContext } from '../src/game/npc';
import { generateLayout } from '../src/game/worldgen';

// The optional handover list says why an NPC is missing. A modern sender's
// empty list must not revive a visitor that actually completed its departure.
const original=globalThis.performance;let now=10000;
Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
const L=generateLayout(),col=new Collision(L.colliders),point={x:-162,z:480},walk=POSE_CODES.indexOf('walk');
const row=[700,point.x,point.z,0,walk,0,12345,2];
const ctx=(distance:number):PedestrianContext=>({
  px:point.x+distance,pz:point.z,py:0,playerVisible:false,ownerId:1,inside:false,viewDist:160,
  observers:[{x:point.x+7,z:point.z+5}],vehicles:[],lightState:()=>'',hitPlayer:()=>false,
  obstacles:(x,z,y)=>pedestrianObstacle(col,x,z,y),
});
const setup=()=>{
  const s=new PedSystem(L);(s as any).beachRandom=new RNG(101);s.init(0,0,0);
  const p=s.peds.find(q=>q.kind==='beach' && q.spot===1)!;
  for(const q of [...s.peds])if(q!==p)s.removePed(q);
  Object.assign(p,{x:point.x,z:point.z,homeX:point.x,homeZ:point.z,state:'stand'});
  s.setBeachDay(false);s.update(.05,0,{...ctx(350),observers:[]});
  assert.equal(p.state,'gone');s.applySnapshot(2,[row]);s.update(.05,.1,ctx(205));
  const source=s.peds.find(q=>q.kind==='puppet')!;assert(source);
  return {s,p,source};
};
try {
  // Explicitly complete modern snapshots: no matching yield means genuinely
  // absent, not an invitation to resurrect a previous visitor.
  const invalidHints: unknown[]=[[],null,{},[[700,12345,0]],[[700,54321,1]],[[700,12345,2]],
    [[700,12345,1],[700,54321,1]],[[700,12345,1],[700,12345,1]],[[700,12345,1,9]],
    Array.from({length:64},(_,i)=>[i,1000+i,1]).concat([[700,12345,1]])];
  for(const hints of invalidHints) {
    const {s,p,source}=setup();
    s.applySnapshot(2,[],hints,1);now+=100;s.update(.05,.2,ctx(199));
    assert.equal(p.state,'gone',`invalid/absent yield resurrected an NPC: ${JSON.stringify(hints)}`);
    assert(!source.char.root.parent,'rejected source model was not disposed');s.dispose();
  }
  {
    const {s,p,source}=setup(),model=source.char;
    s.applySnapshot(2,[],[[700,12345,1]],1);now+=300;s.applySnapshot(2,[],[[700,12345,1]],1);
    now+=200;s.update(.05,.2,ctx(199));
    assert.equal(p.state,'leave','explicit matching yield did not transfer');assert.equal(p.char,model);s.dispose();
  }
  {
    const {s,p,source}=setup();
    s.applySnapshot(2,[],[[700,12345,1]],1);
    s.applySnapshot(2,[],[],1);now+=100;s.update(.05,.2,ctx(199));
    assert.equal(p.state,'gone','withdrawn yield remained eligible');assert(!source.char.root.parent);s.dispose();
  }
  {
    const {s,p}=setup();s.applySnapshot(2,[]);now+=100;s.update(.05,.2,ctx(199));
    assert.equal(p.state,'leave','old sender without metadata lost its legacy fallback');s.dispose();
  }
  // A hint alone cannot create a visitor or override the prior-outside rule.
  {
    const {s,p}=setup();s.clearPuppets();
    s.applySnapshot(2,[],[[700,12345,1]],1);s.update(.05,.2,ctx(199));
    assert.equal(p.state,'gone');
    s.applySnapshot(2,[row],[],1);s.update(.05,.25,ctx(199));
    s.applySnapshot(2,[],[[700,12345,1]],1);s.update(.05,.3,ctx(199));
    assert.equal(p.state,'gone','source first seen inside was adopted');s.dispose();
  }
  {
    const {s,p}=setup();s.applySnapshot(2,[],[[700,12345,1]],null);now+=100;s.update(.05,.2,ctx(199));
    assert.equal(p.state,'gone','hint was accepted without an authenticated recipient');s.dispose();
  }
  // Lowest outdoor ID is the same peer that actually suppresses a local NPC,
  // independent of remote iteration order; indoor/far peers are ignored.
  {
    const game:any={online:true,net:{id:5},remotes:new Map([
      [4,{id:4,x:point.x+2,z:point.z,ikey:''}],
      [1,{id:1,x:point.x+3,z:point.z,ikey:'house'}],
      [3,{id:3,x:point.x+4,z:point.z,ikey:''}],
      [2,{id:2,x:point.x+250,z:point.z,ikey:''}],
    ])};
    const target=()=>(Game.prototype as any).beachSuppressionOwner.call(game,point.x,point.z);
    assert.equal(target(),3);game.remotes.get(1).ikey='';assert.equal(target(),1);
    game.remotes.get(1).ikey='house';game.remotes.get(3).ikey='house';assert.equal(target(),4);
  }
  // The sender includes a bounded hint only for a night departure that is
  // actually suppressed by a lower-ID outdoor owner.
  {
    const {s,p}=setup();s.clearPuppets();
    Object.assign(p,{state:'leave',active:true,x:point.x,z:point.z,tx:p.beachRoute!.exit.x,tz:p.beachRoute!.exit.z});
    const sender={...ctx(7),ownerId:2,suppress:()=>true,beachYieldOwner:()=>1};
    s.update(.05,.2,sender);
    assert(!p.active && s.snapshot(point.x+7,point.z,200).length===0);
    assert.deepEqual(s.snapshotBeachYields(point.x+7,point.z,200),[[p.uid,p.seed,1]]);
    assert.deepEqual(s.snapshotBeachYields(point.x+250,point.z,200),[],'out-of-range yield was sent');
    for(let i=0;i<80;i++)(s as any).beachYields.push({ped:p,to:1});
    assert.equal(s.snapshotBeachYields(point.x+7,point.z,200).length,64,'sender exceeded the hint limit');
    p.state='gone';s.update(.05,.3,sender);assert.deepEqual(s.snapshotBeachYields(point.x+7,point.z,200),[]);
    s.dispose();
  }
  console.log('✓ причины отсутствия NPC: явная передача, завершённый уход, недоверенные данные и совместимость со старыми снимками');
} finally {
  Object.defineProperty(globalThis,'performance',{configurable:true,value:original});
}
