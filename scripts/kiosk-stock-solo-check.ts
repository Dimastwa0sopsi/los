import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {astar, generateLayout, nearestRoadPoint} from '../src/game/worldgen';
import {newState, loadState, readSoloSave} from '../src/game/state';
import {ITEMS, KIOSK_TYPES} from '../src/game/data';
import {SAVE_KEY} from '../src/game/config';
import {KIOSK_STOCK_CAPACITY as CAP, KIOSK_SUPPLY_UNIT_COST as UNIT, KIOSK_STOCK_MONEY_LIMIT as MAX, readSoloKioskLogistics} from '../src/game/kioskStockSolo';
import {MemoryStorage} from './memory-storage';

class Storage extends MemoryStorage {
  fail = false;
  setItem(key:string,value:string) { if (this.fail && key===SAVE_KEY) throw Error('quota'); super.setItem(key,value); }
}
const storage=new Storage(); (globalThis as any).localStorage=storage;
const layout=generateLayout(), spot=layout.kiosks.find(k=>Math.hypot(k.x-1220,k.z-480)>100)!;
assert(spot); const id=spot.id, item=KIOSK_TYPES[spot.type].items[0], retail=UNIT+ITEMS[item].price;
const depotRoad=nearestRoadPoint(layout,layout.depot.bays[0].x,layout.depot.bays[0].z);
assert(depotRoad.e>=0);
for (const kiosk of layout.kiosks) {
  const road=nearestRoadPoint(layout,kiosk.x,kiosk.z);
  assert(road.e>=0 && road.d<20,`kiosk ${kiosk.id} is near a road`);
  assert(astar(layout,layout.edges[depotRoad.e].a,layout.edges[road.e].a),`kiosk ${kiosk.id} is on the depot's road network`);
}
const t0=1_800_000_000_000, realNow=Date.now; Date.now=()=>t0;
const messages:string[]=[];
const g=Object.create(Game.prototype) as any;
Object.assign(g,{
  disposed:false,initializing:false,online:false,onlineRequired:false,offlineWalk:false,economyLabPaused:false,bankSync:false,
  state:newState('f',layout.playerSpawn),L:layout,vehicles:[],interior:null,inVeh:null,passenger:false,job:null,
  playerWorldPos:()=>({x:10,z:20,a:0}),toast:(m:string)=>messages.push(m),sound:{coin(){},error(){}},
  closePanel(){},addVehicle(v:any){this.vehicles.push(v);},removeVehicle(v:any){this.vehicles=this.vehicles.filter((x:any)=>x!==v);v.dispose();},
});
try {
  g.state.money=100_000; g.state.trucker=true;
  g.state.kiosks=[{id,last:t0,acc:70,incomeVersion:2}]; // pre-upgrade owner, no warehouse field
  assert(g.save()); assert.equal(readSoloSave().status,'ok');
  assert.deepEqual(readSoloKioskLogistics(loadState()!.kiosks[0].soloLogistics),{version:1,stock:0,serial:0});
  assert.equal(loadState()!.kiosks[0].acc,70,'old cash is preserved');
  for(const bad of [0,-1,CAP+1,1.5,NaN]) assert.equal(g.orderSoloKioskSupply(id,bad),false);
  let bytes=storage.getItem(SAVE_KEY), cash=g.state.money;
  storage.fail=true; assert.equal(g.orderSoloKioskSupply(id,CAP),false);
  assert.equal(g.state.money,cash);assert.equal(g.state.kiosks[0].soloLogistics,undefined);assert.equal(storage.getItem(SAVE_KEY),bytes);
  storage.fail=false; assert(g.orderSoloKioskSupply(id,CAP));
  assert.equal(g.state.money,cash-CAP*UNIT);assert.deepEqual(loadState()!.kiosks[0].soloLogistics,{version:1,stock:0,serial:1,pending:{serial:1,qty:CAP}});
  assert(!g.orderSoloKioskSupply(id,1),'only one pending order is allowed');
  g.state=loadState(); // an unfinished trip can be taken after a restart
  const supply=g.truckOrders().find((o:any)=>o.soloSupply?.kiosk===id);
  assert(supply); assert.equal(supply.soloSupply.qty,CAP);
  g.takeTruckOrder(supply); assert.equal(g.job?.type,'truck'); assert.equal(g.job.stage,'toTruck');
  assert(!g.cancelSoloKioskSupply(id),'cannot refund a shipment while its truck is active');
  const job=g.job, truck=job.truck; g.inVeh=truck; truck.x=job.drop.x;truck.z=job.drop.z;truck.speed=0;truck.condition=.8;
  const reward=Math.round(supply.pay*(.5+.5*truck.condition)); cash=g.state.money; bytes=storage.getItem(SAVE_KEY);
  storage.fail=true;g.updateTruckJob();
  assert.equal(job.stage,'drive');assert.equal(g.state.money,cash);assert.equal(g.state.kiosks[0].soloLogistics.stock,0);
  assert.deepEqual(g.state.kiosks[0].soloLogistics.pending,{serial:1,qty:CAP});assert.equal(storage.getItem(SAVE_KEY),bytes);
  storage.fail=false;g.kioskSupplyRetryAt=0;g.updateTruckJob();
  assert.equal(job.stage,'return');assert.equal(g.state.money,cash+reward);
  assert.deepEqual(loadState()!.kiosks[0].soloLogistics,{version:1,stock:CAP,serial:1});
  assert.equal(loadState()!.money,cash+reward);
  g.updateTruckJob();assert.equal(g.state.money,cash+reward,'arrival cannot pay twice');
  g.job=null;g.inVeh=null;g.vehicles=[];truck.dispose();
  g.takeTruckOrder(supply);assert.equal(g.job,null,'an old trip cannot be accepted after delivery');
  assert(!g.orderSoloKioskSupply(id,1),'full warehouse cannot be overfilled');

  // A retail transaction changes all four values in one persisted snapshot.
  // It is a purchase by the same solo player, not a simulated NPC/online sale.
  const initialInv=g.state.inventory[item]??0, initialAcc=g.state.kiosks[0].acc;
  cash=g.state.money;bytes=storage.getItem(SAVE_KEY);storage.fail=true;
  assert.equal(g.buyKioskItem(id,item),false);assert.equal(g.state.money,cash);assert.equal(g.state.kiosks[0].acc,initialAcc);
  assert.equal(g.state.kiosks[0].soloLogistics.stock,CAP);assert.equal(g.state.inventory[item]??0,initialInv);assert.equal(storage.getItem(SAVE_KEY),bytes);
  storage.fail=false;assert(g.buyKioskItem(id,item));
  assert.equal(g.state.money,cash-retail);assert.equal(g.state.kiosks[0].acc,initialAcc+retail);
  assert.equal(g.state.kiosks[0].soloLogistics.stock,CAP-1);assert.equal(g.state.inventory[item],initialInv+1);
  g.state=loadState();assert.equal(g.state.money,cash-retail);assert.equal(g.state.kiosks[0].acc,initialAcc+retail);
  assert.equal(g.state.inventory[item],initialInv+1);assert.equal(g.state.kiosks[0].soloLogistics.stock,CAP-1);
  assert(!g.orderSoloKioskSupply(id,2),'remaining capacity is enforced');
  assert(g.orderSoloKioskSupply(id,1));const next=g.truckOrders().find((o:any)=>o.soloSupply?.kiosk===id);
  assert.equal(next.soloSupply.serial,2);assert.equal(g.finishSoloKioskSupply(supply.soloSupply,reward),'stale');
  cash=g.state.money;storage.fail=true;assert(!g.cancelSoloKioskSupply(id));assert.equal(g.state.money,cash);assert(g.state.kiosks[0].soloLogistics.pending);
  storage.fail=false;assert(g.cancelSoloKioskSupply(id));assert.equal(g.state.money,cash+UNIT);
  assert.deepEqual(loadState()!.kiosks[0].soloLogistics,{version:1,stock:CAP-1,serial:2});
  assert(g.orderSoloKioskSupply(id,1));assert.equal(g.state.kiosks[0].soloLogistics.pending.serial,3);
  assert.equal(g.finishSoloKioskSupply(next.soloSupply,reward),'stale','cancelled serial cannot deliver a new order');
  assert(g.cancelSoloKioskSupply(id));

  // Fixed 70/hour is separate from stock and the actual retail revenue.
  cash=g.state.money; const expected=g.state.kiosks[0].acc;
  g.collectKiosks(id);assert.equal(g.state.money,cash+expected);assert.equal(g.state.kiosks[0].acc,0);
  assert.equal(loadState()!.money,cash+expected);
  g.state.kiosks[0].closed=true;assert(!g.buyKioskItem(id,item));g.state.kiosks[0].closed=false;
  g.state.kiosks[0].acc=MAX;assert(!g.buyKioskItem(id,item));g.state.kiosks[0].acc=0;
  g.state.inventory[item]=MAX;assert(!g.buyKioskItem(id,item));g.state.inventory[item]=1;
  g.state.money=0;assert(!g.buyKioskItem(id,item));g.state.money=100_000;
  assert(g.save());bytes=storage.getItem(SAVE_KEY)!;
  const broken=JSON.parse(bytes);broken.kiosks[0].soloLogistics.stock=CAP+1;storage.setItem(SAVE_KEY,JSON.stringify(broken));
  assert.equal(readSoloSave().status,'invalid','unknown/broken stock never gets silently erased');storage.setItem(SAVE_KEY,bytes);
  for(const value of [{version:2,stock:0,serial:0},{version:1,stock:0,serial:0,pending:{serial:1,qty:1}},
    {version:1,stock:999,serial:1,pending:{serial:1,qty:2}},{version:1,stock:-1,serial:1}]) assert.equal(readSoloKioskLogistics(value),null);
  g.online=true;assert(!g.orderSoloKioskSupply(id,1));assert(!g.cancelSoloKioskSupply(id));
  assert(!g.truckOrders().some((o:any)=>o.soloSupply),'solo supplies never leak into online jobs');
  const oldStock=g.state.kiosks[0].soloLogistics.stock, oldAcc=g.state.kiosks[0].acc;
  g.buyKioskItem(id,item);assert.equal(g.state.kiosks[0].soloLogistics.stock,oldStock);assert.equal(g.state.kiosks[0].acc,oldAcc,'online retail is not the solo ledger');
  console.log('✓ solo business: saved 1000-capacity stock, paid truck trip, retries, refunds and reload');
  console.log('✓ real kiosk purchase: stock, inventory, cash and register commit/rollback together; no online business enabled');
} finally {Date.now=realNow;}
