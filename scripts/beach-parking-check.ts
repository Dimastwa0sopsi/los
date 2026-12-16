import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {generateLayout} from '../src/game/worldgen';
import {generateLayout as generateBeforeBeachRefresh} from '../src/game/worldgenV4Lab';
import {inPaidBeachParking} from '../src/game/paidParking';
import {newState,loadState} from '../src/game/state';
import {defaultTuning} from '../src/game/data';
import {Collision} from '../src/game/collision';
import {MemoryStorage} from './memory-storage';

const layout=generateLayout();
const lot=layout.lots.find(l=>l.name==='Парковка у пляжа')!;
assert(lot);
const center={x:(lot.x0+lot.x1)/2,z:(lot.z0+lot.z1)/2};
for(const [x,z] of [[lot.x0,lot.z0],[lot.x1,lot.z1],[center.x,center.z]]) assert(inPaidBeachParking(layout,x,z));
for(const [x,z] of [[lot.x0-.01,center.z],[lot.x1+.01,center.z],[center.x,lot.z0-.01],[center.x,lot.z1+.01],[NaN,center.z]]) assert(!inPaidBeachParking(layout,x,z));
assert(!inPaidBeachParking({lots:[]},center.x,center.z));

// All four legacy meters were scattered around the beach/approach; the two
// replacements belong to the marked lot. Ensure both the visible props and
// their collision boxes moved, and both payment prompts remain reachable.
const oldMeters=generateBeforeBeachRefresh().props.filter(p=>p.t==='parkmeter');
assert.deepEqual(oldMeters.map(({x,z})=>[x,z]),[[-150,484],[-232,480],[-160,500],[-98,420]]);
const meters=layout.props.filter(p=>p.t==='parkmeter');
assert.deepEqual(meters.map(({x,z})=>[x,z]),[[-151.8,439.5],[-151.8,450.5]]);
const boxAt=(x:number,z:number)=>layout.colliders.filter(c=>Math.abs(c.x0-(x-.2))<1e-8 && Math.abs(c.x1-(x+.2))<1e-8 &&
  Math.abs(c.z0-(z-.2))<1e-8 && Math.abs(c.z1-(z+.2))<1e-8 && c.y1===1.5);
for(const p of oldMeters) assert.equal(boxAt(p.x,p.z).length,0,'no invisible old meter collider');
const col=new Collision(layout.colliders), promptGame=Object.create(Game.prototype) as any;
let opened:unknown=null;
Object.assign(promptGame,{L:layout,col,vehicles:[],questPeds:{},state:newState('m',{x:0,z:0,a:0}),
  py:0,fishT:-1,online:false,openPanel:(p:unknown)=>opened=p});
for(const meter of meters) {
  assert(inPaidBeachParking(layout,meter.x,meter.z));assert.equal(boxAt(meter.x,meter.z).length,1);
  let accessible=false;
  for(const radius of [1.2,1.8,2.4,3]) {
    for(let i=0;i<24;i++) {
      const angle=2*Math.PI*i/24, desired={x:meter.x+Math.cos(angle)*radius,z:meter.z+Math.sin(angle)*radius}, p={...desired};
      col.pushCircle(p,.35,0,1.7,.45);
      if(Math.hypot(p.x-desired.x,p.z-desired.z)>.01)continue;
      promptGame.px=p.x;promptGame.pz=p.z;const prompt=promptGame.findPrompt();
      if(!prompt?.text.includes('Платная парковка'))continue;
      opened=null;prompt.act();assert.deepEqual(opened,{type:'svc',kind:'park'});accessible=true;break;
    }
    if(accessible)break;
  }
  assert(accessible,`no collision-free parking prompt near ${meter.x},${meter.z}`);
}

const storage=new MemoryStorage();(globalThis as any).localStorage=storage;
const make=()=>{
  const state=newState('m',{x:center.x,z:center.z,a:0});state.money=1000;
  const own:any={uid:'parking-car',type:'lada',color:'#123456',tuning:defaultTuning(),condition:1,fuel:80,mileage:0,missing:[],pos:{...center,a:0}};
  state.vehicles=[own];
  let removed=0;
  const car:any={owned:own,...center,y:0,heading:0,speed:0,condition:1,fuel:80,mileage:0,model:{missingParts:()=>[]}};
  const g=Object.create(Game.prototype) as any;
  Object.assign(g,{state,L:layout,vehicles:[car],px:center.x,pz:center.z,py:0,pa:0,interior:null,inVeh:null,online:false,onlineRequired:false,panel:null,
    fishT:-1,parkT:0,initializing:false,economyLabPaused:false,bankSync:false,offlineWalk:false,disposed:false,
    playerWorldPos:()=>({...center,a:0}),syncCourierVisual:()=>{},sound:{coin:()=>{},error:()=>{}},toast:()=>{},
    removeVehicle:(v:any)=>{removed++;g.vehicles=g.vehicles.filter((x:any)=>x!==v);}});
  return {g,state,car,own,removed:()=>removed};
};

// No towing on the road, while occupied, paid, online, or far from the player.
for(const mode of ['road','occupied','paid','online','far','interior'] as const){
  const {g,state,car,removed}=make();
  if(mode==='road')car.x=lot.x1+.01;
  if(mode==='occupied')g.inVeh=car;
  if(mode==='paid')state.svc={parkUntil:Date.now()+10000};
  if(mode==='online')g.online=true;
  if(mode==='far')g.px+=100;
  if(mode==='interior')g.interior={};
  g.updateServices(200);
  assert.equal(removed(),0,mode);assert(!state.svc?.impound,mode);
}
{
  const {g,state,car,removed}=make();car.x=lot.x0;car.z=lot.z0;
  g.updateServices(150);assert.equal(removed(),0,'threshold is strictly over 150 seconds');
  g.updateServices(.01);assert.equal(removed(),1);assert.equal(state.svc!.impound!.uid,car.owned.uid);
  const restored=loadState()!;assert.equal(restored.svc!.impound!.uid,car.owned.uid,'impound is saved before removal');
  const after=Object.create(Game.prototype) as any;
  Object.assign(after,{state:restored,vehicles:[],L:layout,col:new Collision(layout.colliders),addVehicle:(v:any)=>after.vehicles.push(v)});
  after.spawnOwnedVehicles();assert.equal(after.vehicles.length,0,'impounded car does not respawn at its old spot after reload');
}
{
  const {g,state,removed}=make();state.svc={impound:{uid:'another-car',t:123}};
  g.updateServices(200);assert.equal(removed(),0);assert.equal(state.svc.impound!.uid,'another-car','one ticket cannot overwrite another');
}
{
  const {g,state,removed}=make();const prior=(globalThis as any).localStorage;
  (globalThis as any).localStorage={setItem:()=>{throw Error('quota');},getItem:()=>null};
  try {g.updateServices(151);} finally {(globalThis as any).localStorage=prior;}
  assert.equal(removed(),0,'failed storage keeps the vehicle');assert(!state.svc?.impound);assert.equal(g.parkT,145);
}
// Price, time extension, snapshot, and failure rollback are one transaction.
{
  const {g,state}=make();const before=Date.now();g.payParking(15);
  assert.equal(state.money,970);const first=state.svc!.parkUntil!;
  assert(first>=before+15*60_000);assert.equal(loadState()!.svc!.parkUntil,first);
  g.payParking(60);assert.equal(state.money,880);assert.equal(state.svc!.parkUntil,first+60*60_000);
  assert.equal(loadState()!.money,880);assert.equal(loadState()!.svc!.parkUntil,first+60*60_000);
}
{
  const {g,state}=make();state.money=20;g.payParking(15);assert.equal(state.money,20);assert(!state.svc?.parkUntil);
  state.money=1000;const prior=(globalThis as any).localStorage;
  (globalThis as any).localStorage={setItem:()=>{throw Error('quota');},getItem:()=>null};
  try {g.payParking(15);} finally {(globalThis as any).localStorage=prior;}
  assert.equal(state.money,1000);assert(!state.svc?.parkUntil);
}
console.log('✓ beach parking: lot boundaries, conditions, payment/rollback and impound across reload');
