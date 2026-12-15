import './domstub';
import { strict as assert } from 'node:assert';
import * as THREE from 'three';
import { Game } from '../src/game/game';
import { Character } from '../src/game/character';
import { generateLayout } from '../src/game/worldgen';
import { buildInterior, interiorForBuilding } from '../src/game/interiors';
import { Collision } from '../src/game/collision';
import { newState, loadState, readSoloSave } from '../src/game/state';
import { SAVE_KEY, RNG } from '../src/game/config';
import { COURIER_CAPACITY, COURIER_COMPANIES, COURIER_HOLD_SECONDS, isCourierCompany, makeCourierOrder, validCourierProfile, type CourierCompany } from '../src/game/courier';
import { usableOnlineSnapshot } from '../src/game/onlineSnapshot';
import { MemoryStorage } from './memory-storage';

class Storage extends MemoryStorage {
  fail=false;
  setItem(k:string,v:string) { if(this.fail && k===SAVE_KEY) throw Error('quota'); super.setItem(k,v); }
}
const storage=new Storage(); (globalThis as any).localStorage=storage;
const layout=generateLayout();
const officeBuilding=layout.buildings.find(b=>b.kind==='office' && b.enter)!;
assert(officeBuilding);
const office=buildInterior('office', {layout});
const hr=office.acts.find(a=>a.action==='courierhr')!; assert(hr);
const hrPos={x:hr.x,z:hr.z}; new Collision(office.colliders,4).pushCircle(hrPos,.33,0,1.7,.45);
assert(Math.hypot(hrPos.x-hr.x,hrPos.z-hr.z)<=hr.r, 'courier reception must be reachable');
for (let i=0;i<60;i++) {
  const o=makeCourierOrder(layout.buildings,officeBuilding.x,officeBuilding.z,Math.random,`order_${i}`)!;
  assert(o && layout.buildings[o.from]?.enter && layout.buildings[o.to]?.kind==='apartment');
  assert(['shop24','supermarket','cafe','pharmacy'].includes(layout.buildings[o.from].kind));
  assert(o.unit>=0 && o.unit<=3 && o.pay>0);
}
assert.equal(makeCourierOrder([],0,0,Math.random,'none'),null);
assert(!isCourierCompany('__proto__') && !isCourierCompany('constructor'));

const messages:string[]=[];
const g=Object.create(Game.prototype) as any;
const held=new Set<string>(), virtual=new Set<string>();
Object.assign(g,{
  disposed:false,initializing:false,online:false,onlineRequired:false,offlineWalk:false,economyLabPaused:false,bankSync:false,onlineExitPending:false,
  state:newState('f',layout.playerSpawn),L:layout,vehicles:[],rng:new RNG(42), job:null, inVeh:null, rideRemote:null,
  interior:office,interiorKind:'office',panel:{type:'courierhr'},px:hrPos.x,pz:hrPos.z,py:0,
  player:new Character(newState('f',layout.playerSpawn).look),camera:new THREE.PerspectiveCamera(60,1.5),
  input:{enabled:true,down:(x:string)=>held.has(x),vDown:(x:string)=>virtual.has(x),releaseAll(){held.clear();virtual.clear();}},
  sound:{coin(){},door(){},error(){}},toast:(x:string)=>messages.push(x),courierHold:{id:'',t:0}, courierScene:null,
});
g.state.location={b:officeBuilding.id};
const original={...g.state.look};
assert.equal(g.takeCourierOrder(),false,'cannot bypass interview or app');
assert.equal(g.hireCourier('yandostavka',[1,0,1]),false,'incorrect interview is rejected');
assert.equal(g.state.courier,undefined);
for(const id of Object.keys(COURIER_COMPANIES) as CourierCompany[]) {
  assert(g.hireCourier(id,[1,0,2]));
  assert.equal(g.state.courier.company,id); assert.equal(g.state.look.topColor,COURIER_COMPANIES[id].color);
  assert(g.player.root.getObjectByName('courier-bag')); assert(validCourierProfile(g.state.courier));
}
assert(!g.takeCourierOrder(),'installing the app is a separate step');
g.panel=null;
g.installApp('courier');
for(let i=0;i<COURIER_CAPACITY;i++) assert(g.takeCourierOrder());
assert.equal(g.state.courier.orders.length,5); assert(!g.takeCourierOrder(),'capacity is exactly five');
assert.equal(new Set(g.state.courier.orders.map((o:any)=>o.id)).size,5);
assert(validCourierProfile(g.state.courier));
assert(usableOnlineSnapshot(g.state));
assert(!usableOnlineSnapshot({...g.state,courier:{...g.state.courier,orders:[...g.state.courier.orders,g.state.courier.orders[0]]}}));
assert(!validCourierProfile({...g.state.courier,selected:'missing'}));
assert(!validCourierProfile({...g.state.courier,orders:[{...g.state.courier.orders[0],pay:-1}]}));
assert.equal(loadState()!.courier?.orders.length,5);
const id=g.state.courier.selected, o=g.state.courier.orders.find((x:any)=>x.id===id);
assert(o); assert(!g.quitCourier(),'cannot leave company while jobs remain');
assert(!g.hireCourier('raketa',[1,0,2]),'cannot switch company with orders');
assert.deepEqual(g.gpsTarget(),{x:layout.buildings[o.from].door.x,z:layout.buildings[o.from].door.z,job:true});

// A pickup can only happen by the cashier inside the selected shop.
const shopBuilding=layout.buildings[o.from], shop=buildInterior(interiorForBuilding(shopBuilding.kind)!,{layout,seed:shopBuilding.id});
g.interior=shop;g.interiorKind=interiorForBuilding(shopBuilding.kind);g.state.location={b:shopBuilding.id};
const counter=shop.acts.find(a=>a.action==='counter' && shop.npcs.some(n=>n.role==='cashier' && Math.hypot(n.x-a.x,n.z-a.z)<2.5))!;
assert(counter,'a real cashier counter exists');
const counterPos={x:counter.x,z:counter.z}; new Collision(shop.colliders,4).pushCircle(counterPos,.33,0,1.7,.45);
g.px=counterPos.x;g.pz=counterPos.z;g.py=counter.y??0;
let prompt=g.findPrompt();assert.match(prompt.text,/забрать заказ у продавца/);
const beforePickup=JSON.stringify(g.state.courier);storage.fail=true;prompt.act();
assert.equal(JSON.stringify(g.state.courier),beforePickup,'failed pickup is rolled back');
storage.fail=false;prompt=g.findPrompt();prompt.act();
assert.equal(g.state.courier.orders.find((x:any)=>x.id===id).stage,'drop');
assert.deepEqual(g.gpsTarget(),{x:layout.buildings[o.to].door.x,z:layout.buildings[o.to].door.z,job:true});
const savedAfterPickup=loadState()!;assert.equal(savedAfterPickup.courier?.orders.find(x=>x.id===id)?.stage,'drop');

// The selected apartment door is inside the hall, on the correct floor.
const home=layout.buildings[o.to], hall=buildInterior('hall',{layout,seed:home.id});
g.interior=hall;g.interiorKind='hall';g.state.location={b:home.id};
const door=hall.acts.find(a=>a.action===`apt:${o.unit}`)!;
const doorPos={x:door.x,z:door.z};new Collision(hall.colliders,4).pushCircle(doorPos,.33,door.y??0,1.7,.45);
g.px=doorPos.x;g.pz=doorPos.z;g.py=door.y??0;
prompt=g.findPrompt();assert(prompt.hold);assert.match(prompt.text,/Удерживайте E/);g.prompt=prompt;
const money=g.state.money;prompt.act();assert.equal(g.state.money,money,'a tap cannot pay');
held.add('KeyE');g.updateCourierHold(COURIER_HOLD_SECONDS*.6);assert(!g.courierScene);
held.clear();g.updateCourierHold(.1);assert.equal(g.courierHold.t,0,'release cancels progress');
virtual.add('interact');g.updateCourierHold(COURIER_HOLD_SECONDS*.6);virtual.clear();g.updateCourierHold(.1);
assert.equal(g.courierHold.t,0,'touch cancellation also resets progress');
held.add('KeyE');g.updateCourierHold(COURIER_HOLD_SECONDS*.8);g.px+=5;g.updateCourierHold(.1);
assert.equal(g.courierHold.t,0,'walking away cancels progress');g.px=doorPos.x;
held.add('KeyE');g.updateCourierHold(COURIER_HOLD_SECONDS+.01);
assert(g.courierScene && !g.input.enabled);assert.equal(g.state.money,money,'animation alone does not pay');
// A delayed panel-close callback must not unlock gameplay during a cutscene.
g.cb={onPanel(){}};g.closePanel();assert(!g.input.enabled,'closing a panel cannot re-enable input during the handoff');
assert(g.courierScene.scene.getObjectByName('delivery-recipient'));
assert(g.courierScene.scene.getObjectByName('delivery-door-pivot'));
assert(g.courierScene.scene.getObjectByName('corridor-door'));
g.courierScene.update(2.0);assert(Math.abs(g.courierScene.scene.getObjectByName('bag-lid-hinge').rotation.x)<1e-9);
g.courierScene.update(3);assert(g.courierScene.scene.getObjectByName('removed-courier-bag').visible);
assert(g.courierScene.scene.getObjectByName('bag-lid-hinge').rotation.x < -1, 'bag lid visibly opens');
assert(g.courierScene.scene.getObjectByName('delivery-parcel').visible);
const parcel=g.courierScene.scene.getObjectByName('delivery-parcel'), handPos=new THREE.Vector3();
g.courierScene.update(3.4);g.courierScene.scene.updateMatrixWorld(true);
g.courierScene.scene.getObjectByName('courier-handoff-hand').getWorldPosition(handPos);
assert(parcel.position.distanceTo(handPos)<.1,'parcel reaches the courier hand');
g.courierScene.update(4.7);g.courierScene.scene.updateMatrixWorld(true);
g.courierScene.scene.getObjectByName('recipient-handoff-hand').getWorldPosition(handPos);
assert(parcel.position.distanceTo(handPos)<.1,'parcel reaches the recipient hand');
// If storage fails after the animation, order and money are both restored.
storage.fail=true;g.updateCourierCutscene(7);assert.equal(g.state.money,money);assert(g.state.courier.orders.some((x:any)=>x.id===id));
assert(g.input.enabled);storage.fail=false;
g.prompt=g.findPrompt();virtual.add('interact');g.updateCourierHold(COURIER_HOLD_SECONDS+.01);assert(g.courierScene);
g.updateCourierCutscene(7);assert.equal(g.state.money,money+o.pay);assert(!g.state.courier.orders.some((x:any)=>x.id===id));
assert.equal(loadState()!.money,money+o.pay);assert(!loadState()!.courier!.orders.some(x=>x.id===id));
g.updateCourierCutscene(7);assert.equal(g.state.money,money+o.pay,'duplicate update cannot pay again');

// A scene belonging to an abandoned world cannot pay into a different slot.
const old=g.state, other=newState('m',layout.playerSpawn);const oldMoney=old.money;
const next=old.courier.orders[0];next.stage='drop';next.to=home.id;next.unit=o.unit;old.courier.selected=next.id;
g.prompt=g.findPrompt();held.add('KeyE');g.updateCourierHold(COURIER_HOLD_SECONDS+.01);assert(g.courierScene);
g.state=other;g.updateCourierCutscene(7);assert.equal(other.money,newState('m',layout.playerSpawn).money);assert.equal(old.money,oldMoney);assert(old.courier.orders.some((x:any)=>x.id===next.id));
g.state=old;
// Do not consume an order if the complete reward cannot be represented.
g.state.money=Number.MAX_SAFE_INTEGER-next.pay+1;
g.prompt=g.findPrompt();held.add('KeyE');g.updateCourierHold(COURIER_HOLD_SECONDS+.01);assert(g.courierScene);
g.updateCourierCutscene(7);assert.equal(g.state.money,Number.MAX_SAFE_INTEGER-next.pay+1);assert(g.state.courier.orders.some((x:any)=>x.id===next.id));
assert(messages.some(m=>m.includes('Баланс достиг лимита')));g.state.money=oldMoney;
// A pre-existing maximum delivery counter must not make the next save invalid.
g.state.courier.completed=Number.MAX_SAFE_INTEGER;g.prompt=g.findPrompt();held.add('KeyE');g.updateCourierHold(COURIER_HOLD_SECONDS+.01);assert(g.courierScene);
g.updateCourierCutscene(7);assert.equal(g.state.courier.completed,Number.MAX_SAFE_INTEGER);
assert(validCourierProfile(g.state.courier) && validCourierProfile(loadState()!.courier));
assert(!g.state.courier.orders.some((x:any)=>x.id===next.id));
// Invalid data never overwrites a previous good local save.
const good=storage.getItem(SAVE_KEY)!;storage.setItem(SAVE_KEY,JSON.stringify({...JSON.parse(good),courier:{company:'unknown'}}));assert.equal(readSoloSave().status,'invalid');storage.setItem(SAVE_KEY,good);
// Beach change takes off the work uniform first and restores ordinary clothes.
g.toggleBeachOutfit();assert.equal(g.state.look.top,'swim');assert(!g.state.courier.wearing);assert(!g.player.root.getObjectByName('courier-bag'));
g.toggleBeachOutfit();for(const k of ['top','topColor','bottom','bottomColor','shoes'] as const)assert.equal(g.state.look[k],original[k]);
assert(g.toggleCourierUniform());assert(g.state.courier.wearing);
assert(g.toggleCourierUniform());for(const k of ['top','topColor','bottom','bottomColor','shoes'] as const)assert.equal(g.state.look[k],original[k]);

// Solo save failures also roll back cancellations.
const keep=g.state.courier.orders[0].id,before=JSON.stringify(g.state.courier);storage.fail=true;assert(!g.cancelCourierOrder(keep));assert.equal(JSON.stringify(g.state.courier),before);storage.fail=false;
assert(g.cancelCourierOrder(keep));assert(!g.state.courier.orders.some((x:any)=>x.id===keep));
g.player.dispose();office.dispose();shop.dispose();hall.dispose();
console.log('✓ courier: three interviews, app gate, five saved slots, real cashier/hall, held key/touch and cutscene');
console.log('✓ atomic pickup/payout rollback, no duplicate reward, world switch isolation, old/invalid saves and beach outfit');
