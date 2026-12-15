import './domstub';
import {strict as assert} from 'node:assert';
import {Collision} from '../src/game/collision';
import {TRAFFIC_TYPES, TRAFFIC_WEIGHTS, VEHICLES} from '../src/game/data';
import {dealerVehicles, filterDealerVehicles} from '../src/game/dealerFilter';
import {Game} from '../src/game/game';
import {usableOnlineSnapshot} from '../src/game/onlineSnapshot';
import {newState, readSoloSave} from '../src/game/state';
import {Vehicle, playerDrive} from '../src/game/vehicles';
import {generateLayout} from '../src/game/worldgen';
import {MemoryStorage} from './memory-storage';

// The bus remains in the normal dealership, not the NPC traffic selection.
assert.equal(VEHICLES.bus.body, 'bus');
assert.equal(VEHICLES.bus.forSale, 'dealer');
const stock = dealerVehicles();
assert(stock.some(v => v.id === 'bus'));
assert(filterDealerVehicles(stock, {query: '', category: 'bus', budget: ''}).some(v => v.id === 'bus'));
assert.equal(TRAFFIC_TYPES.length, TRAFFIC_WEIGHTS.length);
assert(!TRAFFIC_TYPES.some(id => VEHICLES[id].body === 'bus'));
assert(TRAFFIC_WEIGHTS.every(weight => Number.isFinite(weight) && weight > 0));
const weights = new Map(TRAFFIC_TYPES.map((id, i) => [id, TRAFFIC_WEIGHTS[i]]));
assert.equal(weights.get('titan'), 2);
assert.equal(weights.get('strizh'), 2);
assert.equal(weights.get('police'), .6);
assert.equal(weights.get('semi'), 1);
const picker = Object.create(Game.prototype) as any;
for (let i = 0; i < 10000; i++) {
  picker.rng = {next: () => (i + .5) / 10000};
  assert.notEqual(VEHICLES[picker.pickTrafficType()].body, 'bus');
}

const layout = generateLayout();
assert(!layout.staticVehicles.some(v => VEHICLES[v.type]?.body === 'bus'));
assert(!layout.parked.some(v => VEHICLES[v.type]?.body === 'bus'));
assert(!layout.props.some(p => String(p.t) === 'busstop'));
assert(!('busRoutes' in layout) && !('busStops' in layout) && !('busDepot' in layout));

// Exercise the real purchase, snapshot and owned-vehicle restoration paths.
(globalThis as any).localStorage = new MemoryStorage();
const state = newState('m', layout.playerSpawn);
state.money = VEHICLES.bus.price + 500;
const buyer = Object.create(Game.prototype) as any;
Object.assign(buyer, {
  state, L: layout, vehicles: [], col: new Collision([]), lastBuilding: null,
  disposed: false, initializing: false, online: false, onlineRequired: false,
  offlineWalk: false, economyLabPaused: false, bankSync: false, interior: null,
  playerWorldPos: () => layout.playerSpawn, toast() {}, closePanel() {},
  sound: {coin() {}, error() {}}, addVehicle(v: Vehicle) { this.vehicles.push(v); return v; },
});
buyer.buyVehicle('bus', VEHICLES.bus.colors[0]);
assert.equal(state.money, 500);
assert.equal(state.vehicles.length, 1);
assert.equal(buyer.vehicles[0].role, 'owned');
assert.equal(buyer.vehicles[0].spec.id, 'bus');
const saved = readSoloSave();
assert.equal(saved.status, 'ok');
if (saved.status !== 'ok') throw Error('bus purchase was not saved');
assert.equal(saved.state.vehicles[0].type, 'bus');
assert(usableOnlineSnapshot(saved.state), 'existing buses remain valid in online account snapshots');
const restored = Object.create(Game.prototype) as any;
Object.assign(restored, {state: saved.state, L: layout, vehicles: [], col: new Collision([]),
  addVehicle(v: Vehicle) { this.vehicles.push(v); return v; }});
restored.spawnOwnedVehicles();
const bus: Vehicle = restored.vehicles[0];
assert.equal(bus.spec.id, 'bus');
assert.equal(bus.role, 'owned');
assert.equal(bus.owned?.uid, saved.state.vehicles[0].uid);
for (let i = 0; i < 60; i++) playerDrive(bus,
  {throttle: 1, brake: 0, steer: 0, handbrake: false, wheelie: false, up: 0},
  1 / 60, restored.col, false, () => false);
assert(bus.speed > 0, 'the restored personal bus can still be driven');
buyer.vehicles[0].dispose();
bus.dispose();
console.log('✓ bus: dealership, purchase, solo save, online snapshot, restoration and driving');
console.log('✓ no bus routes, stops, static/parked buses or NPC traffic; traffic weights stay aligned');
