import './domstub';
import { strict as assert } from 'node:assert';
import { Collision } from '../src/game/collision';
import { RNG } from '../src/game/config';
import { Game } from '../src/game/game';
import { PedSystem, POSE_CODES, pedestrianObstacle, type PedestrianContext } from '../src/game/npc';
import { generateLayout } from '../src/game/worldgen';

// Snapshot removal and the next game tick can be ordered differently on two
// clients. Use a controllable monotonic clock for expiry and cleanup tests.
const savedPerformance=globalThis.performance;
let now=10_000;
Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
const L=generateLayout(),col=new Collision(L.colliders),point={x:-162,z:480};
const walk=POSE_CODES.indexOf('walk');
const row=(uid=700,seed=12345)=>[uid,point.x,point.z,0,walk,0,seed,2];
const ctx=(distance:number,inside=false):PedestrianContext=>({
  px:point.x+distance,pz:point.z,py:0,playerVisible:false,ownerId:1,inside,viewDist:160,
  observers:[{x:point.x+7,z:point.z+5}],vehicles:[],lightState:()=>'',hitPlayer:()=>false,
  obstacles:(x,z,y)=>pedestrianObstacle(col,x,z,y),
});
const setup=()=>{
  const s=new PedSystem(L);(s as any).beachRandom=new RNG(101);s.init(0,0,0);
  const p=s.peds.find(q=>q.kind==='beach' && q.spot===1)!;
  for(const q of [...s.peds])if(q!==p)s.removePed(q);
  Object.assign(p,{x:point.x,z:point.z,homeX:point.x,homeZ:point.z,state:'stand'});
  s.setBeachDay(false);s.update(.05,0,{...ctx(350),observers:[]});
  assert.equal(p.state,'gone');
  s.applySnapshot(2,[row()]);s.update(.05,.1,ctx(205));
  const source=s.peds.find(q=>q.kind==='puppet')!;
  assert(source && p.state==='gone');
  return {s,p,source};
};
try {
  // An empty packet can arrive just before this client's next ownership tick.
  // It removes the visible puppet immediately, but a brief, bounded pending
  // source can still transfer its existing model across the boundary.
  {
    const {s,p,source}=setup(),model=source.char;
    now+=200;s.applySnapshot(2,[]);
    assert(!s.peds.includes(source) && !model.root.visible,'omitted puppet stayed visible');
    now+=250;s.update(.05,.2,ctx(199));
    assert.equal(p.state,'leave','early empty snapshot erased the handover');
    assert.equal(p.char,model,'pending source rebuilt rather than transferring its model');
    assert(s.snapshot(point.x+199,point.z,200).some(q=>q[0]===p.uid));
    s.dispose();
  }
  // A genuine departure also sends an empty packet. It must not be revived
  // after the short grace, and its retained model must be disposed.
  {
    const {s,p,source}=setup();s.applySnapshot(2,[]);now+=5000;
    s.update(.05,.2,ctx(199));
    assert.equal(p.state,'gone','expired source was revived');
    assert(!source.char.root.parent,'expired model was not disposed');s.dispose();
  }
  // Disconnect, indoor transition and a changed/invalid source all discard the
  // pending identity; another character using the same UID is not the old one.
  for(const mode of ['disconnect','indoor','changed','invalid','dead','stale'] as const) {
    const {s,p,source}=setup();
    if(mode==='stale')now+=5000;
    if(mode==='dead') {const dead=row();dead[4]=POSE_CODES.indexOf('dead');s.applySnapshot(2,[dead]);s.applySnapshot(2,[]);}
    else if(mode==='invalid') {const bad=row();bad[1]=NaN;s.applySnapshot(2,[bad]);}
    else s.applySnapshot(2,[]);
    if(mode==='disconnect')s.removeOwner(2);
    if(mode==='indoor')s.update(.05,.15,ctx(205,true));
    if(mode==='changed')s.applySnapshot(2,[row(700,54321)]);
    now+=50;s.update(.05,.2,ctx(199));
    assert.equal(p.state,'gone',`${mode}: retired visitor was revived`);
    assert(!source.char.root.parent,`${mode}: old model remained attached`);
    if(mode==='changed')assert(s.peds.some(q=>q.kind==='puppet' && q.seed===54321),'new identity was hidden');
    s.dispose();
  }
  // Game updates pedestrians before its remote-model cleanup. The live
  // network player list and latest interior state must veto adoption even in
  // that ordering, without waiting for disposeRemote to run on a later tick.
  for(const mode of ['left','remote-indoor','state-indoor','stale-state'] as const) {
    const {s,p,source}=setup();s.applySnapshot(2,[]);
    const peer={st:{i:''},stT:now},remote={ikey:''};
    const game:any={online:true,net:{sessionReady:true,players:new Map([[2,peer]])},remotes:new Map([[2,remote]])};
    const available=(id:number)=>(Game.prototype as any).isOutdoorBeachOwner.call(game,id);
    assert(available(2));
    if(mode==='left')game.net.players.delete(2);
    if(mode==='remote-indoor')remote.ikey='inside';
    if(mode==='state-indoor')peer.st.i='inside';
    if(mode==='stale-state')peer.stT-=5000;
    assert(!available(2));
    s.update(.05,.2,{...ctx(199),isOutdoorOwner:available});
    assert.equal(p.state,'gone',`${mode}: unavailable owner was adopted`);
    assert(!source.char.root.parent,`${mode}: unavailable pending model leaked`);s.dispose();
  }
  // The same source may reappear before its omission expires. It keeps the
  // model and the observation, rather than allocating a duplicate.
  {
    const {s,p,source}=setup(),model=source.char;s.applySnapshot(2,[]);now+=100;s.applySnapshot(2,[row()]);
    assert(s.peds.includes(source));
    s.update(.05,.2,ctx(199));assert.equal(p.state,'leave');assert.equal(p.char,model);
    s.dispose();
  }
  // The cache is globally bounded even when several senders churn through
  // different IDs; clearPuppets must free detached models too.
  {
    const {s}=setup();
    s.applySnapshot(2,Array.from({length:40},(_,i)=>row(700+i,10000+i)));
    s.applySnapshot(3,Array.from({length:40},(_,i)=>row(800+i,20000+i)));
    s.update(.05,.15,ctx(205));s.applySnapshot(2,[]);s.applySnapshot(3,[]);
    assert.equal((s as any).beachPending.size,64,'pending models exceeded the global bound');
    assert.equal(s.peds.length,1);assert.equal(s.group.children.length,65);
    s.clearPuppets();assert.equal((s as any).beachPending.size,0);assert.equal(s.group.children.length,1);s.dispose();
  }
  // Omission is not enough by itself: only a recently observed source near
  // the outside edge is retained. A player teleporting from far away should
  // not revive a visitor that may already have left.
  {
    const {s,p}=setup();s.update(.05,.15,ctx(350));s.applySnapshot(2,[]);now+=50;s.update(.05,.2,ctx(199));
    assert.equal(p.state,'gone','far-away source survived omission');s.dispose();
  }
  // A repeated in-flight snapshot, including a short replay after omission,
  // cannot recreate the source. A different seed is a different actor, and a
  // claim has an absolute lifetime even if packets keep arriving forever.
  {
    const {s,p}=setup();s.update(.05,.2,ctx(199));assert.equal(p.state,'leave');
    s.applySnapshot(2,[row()]);assert(!s.peds.some(q=>q.kind==='puppet'));
    s.applySnapshot(2,[]);now+=100;s.applySnapshot(2,[row()]);
    assert(!s.peds.some(q=>q.kind==='puppet'),'replayed source reappeared immediately after omission');
    s.applySnapshot(2,[row(700,54321)]);
    assert(s.peds.some(q=>q.kind==='puppet' && q.seed===54321),'claim hid a changed identity');s.dispose();
  }
  {
    const {s}=setup();s.update(.05,.2,ctx(199));
    for(let i=0;i<3;i++) {now+=900;s.applySnapshot(2,[row()]);assert(!s.peds.some(q=>q.kind==='puppet'));}
    now+=900;s.applySnapshot(2,[row()]);
    assert(s.peds.some(q=>q.kind==='puppet'),'a perpetually refreshed claim hid the source forever');s.dispose();
  }
  console.log('✓ порядок снимков: краткая задержка, повторный источник, обрыв, смена UID/внешности и освобождение моделей');
} finally {
  Object.defineProperty(globalThis,'performance',{configurable:true,value:savedPerformance});
}
