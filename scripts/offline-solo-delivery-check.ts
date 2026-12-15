import './domstub';
import { strict as assert } from 'node:assert';
import { Game } from '../src/game/game';
import { SAVE_KEY } from '../src/game/config';
import { loadState, newState } from '../src/game/state';

class Store {
  data = new Map<string, string>(); fail = false; attempts = 0;
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.attempts++; if (this.fail && key === SAVE_KEY) throw Error('quota'); this.data.set(key, String(value)); }
  removeItem(key: string) { this.data.delete(key); }
}
const storage = new Store();
(globalThis as any).localStorage = storage;
const messages: string[] = [];
const game = () => {
  const g = Object.create(Game.prototype) as any;
  Object.assign(g, { disposed: false, online: false, onlineRequired: false, offlineWalk: false,
    economyLabPaused: false, bankSync: false, onlineExitPending: false, deliveryRetryAt: 0,
    state: newState('m', { x: 1, z: 2, a: 0 }), interior: null, vehicles: [], net: null,
    playerWorldPos: () => ({ x: 1, z: 2, a: 0 }), sound: { coin() {}, error() {} }, toast: (text: string) => messages.push(text) });
  g.state.money = 10000;
  return g;
};
const realNow = Date.now;
let now = 1_800_000_000_000;
Date.now = () => now;
try {
  const g = game();
  g.orderFood('pizza');
  assert.equal(g.state.money, 9975);
  assert.equal(g.deliveryLeft(), 50);
  g.orderFood('burger');
  assert.equal(g.state.money, 9975, 'only one food order can be in flight');
  const cart = ['water', 'sandwich'];
  assert(g.orderDelivery('Магазин', cart));
  cart.push('burger');
  assert.equal(g.state.money, 9963);
  const ordered = storage.getItem(SAVE_KEY)!;
  assert.equal(JSON.parse(ordered).svc.deliveries.length, 2);
  assert.deepEqual(JSON.parse(ordered).svc.deliveries[1].items, ['water', 'sandwich'], 'order owns its cart copy');
  assert.equal(g.state.inventory.pizza, undefined);

  // Even when an order becomes due, an online world cannot receive it. The
  // original paid order remains in the persisted solo snapshot until resumed.
  const remote = newState('f', { x: 3, z: 4, a: 0 });
  remote.nick = 'Remote'; remote.inventory.water = 11;
  g.state = remote; g.online = true; g.net = { sessionReady: true, saveAccount() {} };
  now += 21_000; g.processDeliveries();
  assert.equal(g.state.inventory.water, 11); assert.equal(g.state.inventory.sandwich, 1);
  assert.equal(storage.getItem(SAVE_KEY), ordered);
  g.online = false; g.net = null; g.state = loadState();
  assert(g.state);
  g.processDeliveries();
  assert.equal(g.state.inventory.water, 3); assert.equal(g.state.inventory.sandwich, 2);
  assert.equal(g.state.inventory.pizza, undefined); assert.equal(g.deliveryLeft(), 29);
  assert.equal(g.state.svc.deliveries.length, 1);
  now += 29_000; g.processDeliveries();
  assert.equal(g.state.inventory.pizza, 2); assert.equal(g.state.svc.deliveries.length, 0);
  assert.equal(loadState()!.inventory.pizza, 2);
  g.processDeliveries(); assert.equal(g.state.inventory.pizza, 2, 'a delivery is granted exactly once');

  // Failed payment persistence rolls back both the wallet and the pending
  // order; an unsuccessful arrival is retried without losing or duplicating it.
  const failing = game(); failing.state.money = 500; assert(failing.save());
  const beforeOrder = storage.getItem(SAVE_KEY);
  storage.fail = true;
  assert.equal(failing.orderDelivery('Магазин', ['water']), false);
  assert.equal(failing.state.money, 500); assert.equal(failing.state.svc, undefined);
  failing.orderFood('pizza');
  assert.equal(failing.state.money, 500); assert.equal(failing.state.svc, undefined);
  assert.equal(storage.getItem(SAVE_KEY), beforeOrder);
  assert(messages.some(text => text.includes('Заказ отменён')));
  storage.fail = false; failing.orderFood('pizza');
  const paid = storage.getItem(SAVE_KEY), oldInventory = JSON.stringify(failing.state.inventory);
  now += 50_000; storage.fail = true; failing.processDeliveries();
  assert.equal(JSON.stringify(failing.state.inventory), oldInventory);
  assert.equal(failing.state.svc.deliveries.length, 1);
  assert.equal(storage.getItem(SAVE_KEY), paid);
  const attempts = storage.attempts; failing.processDeliveries();
  assert.equal(storage.attempts, attempts, 'failed writes are throttled');
  storage.fail = false; now += 5_000; failing.processDeliveries();
  assert.equal(failing.state.inventory.pizza, 2); assert.equal(failing.state.svc.deliveries.length, 0);
  assert.equal(loadState()!.inventory.pizza, 2);

  // Temporary and frozen worlds cannot grant a saved order.
  const frozen = game(); frozen.orderFood('pizza'); now += 60_000;
  for (const flag of ['offlineWalk', 'bankSync', 'onlineExitPending']) {
    frozen[flag] = true; frozen.processDeliveries(); frozen[flag] = false;
    assert.equal(frozen.state.inventory.pizza, undefined, `${flag} must not deliver`);
  }
  frozen.online = true; frozen.net = { sessionReady: false }; frozen.processDeliveries();
  assert.equal(frozen.state.inventory.pizza, undefined, 'disconnected online must not deliver');
  frozen.online = false; frozen.net = null; frozen.processDeliveries();
  assert.equal(frozen.state.inventory.pizza, 2);
  console.log('✓ paid deliveries survive reload and remain attached to their solo/online snapshot');
  console.log('✓ failed order and arrival writes roll back safely; frozen worlds and retries do not duplicate items');
} finally { Date.now = realNow; }
