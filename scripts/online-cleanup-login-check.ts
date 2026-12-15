import './domstub';
import { strict as assert } from 'node:assert';
import { Game } from '../src/game/game';
import { NetClient } from '../src/game/net';
import { newState, type GameState } from '../src/game/state';
import { SAVE_KEY } from '../src/game/config';

class Store {
  data = new Map<string, string>();
  failKey = '';
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { if (k === this.failKey) throw Error('denied'); this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
}
const storage = new Store();
(globalThis as any).localStorage = storage;
Object.assign(window, { clearTimeout, setTimeout });
const oldConnect = NetClient.prototype.connect;
NetClient.prototype.connect = function () {};
const spawn = { x: 10, z: 20, a: 0 };
const credentials = { mode: 'login' as const, password: 'password-123' };
const remote = newState('f', spawn);
remote.customized = true;
remote.money = 72345;
remote.inventory.water = 9;
const player = { id: 1, name: 'Tester', gender: 'f', money: 72345 };

function initial() {
  storage.data.clear(); storage.failKey = '';
  const solo = newState('m', spawn);
  solo.money = 123456;
  solo.inventory.water = 4;
  storage.setItem(SAVE_KEY, JSON.stringify(solo));
  storage.setItem('losgorod_save_owner', 'alice');
  storage.setItem('losgorod_save_acc_alice', 'old alice slot');
  storage.setItem('losgorod_save_acc_bob', 'old bob slot');
  storage.setItem('losgorod_save_online_other', 'other online copy');
  return solo;
}
function game(onlineRequired: boolean, state: GameState) {
  const messages: string[] = [];
  const g = Object.create(Game.prototype) as any;
  Object.assign(g, {
    online: false, onlineRequired, offlineWalk: false, intro: null, net: null,
    economyLabPaused: false, bankSync: false, state, interior: null, vehicles: [],
    playerWorldPos: () => spawn, peds: { onlineMode: false }, L: { playerSpawn: spawn },
    input: { enabled: true, releaseAll() {} }, cb: { onNetError: (text: string) => messages.push(text) },
    sound: { coin() {} }, toast: (text: string) => messages.push(text),
    reportInventory() {}, removeQuestPeds() {},
    // Exercise the same save boundary as the real swap while replacing only
    // graphics/world teardown. Game.save itself and NetClient are real.
    swapState(next: GameState) { this.save(); this.state = next; this.online = true; },
  });
  return { g, messages };
}

try {
  // An ordinary online launch must preserve every solo key, including legacy
  // account slots, and only write the server state to its online cache.
  const first = initial();
  const before = new Map(storage.data);
  const direct = game(true, first).g;
  direct.enterOnline('Tester', 'm', false, false, credentials);
  direct.net.onLogin(player, true, remote);
  for (const key of [SAVE_KEY, 'losgorod_save_owner', 'losgorod_save_acc_alice', 'losgorod_save_acc_bob', 'losgorod_save_online_other']) {
    assert.equal(storage.getItem(key), before.get(key), `direct online changed ${key}`);
  }
  assert.equal(direct.online, true);
  assert.equal(JSON.parse(storage.getItem('losgorod_save_online_tester')!).money, 72345);
  assert.equal(JSON.parse(storage.getItem(SAVE_KEY)!).money, 123456);
  assert.equal(direct.cancelPendingOnline(), false);

  // A player may continue making progress while login is in flight. It is
  // flushed immediately before switching, even if bank recovery then pauses saves.
  const solo = initial();
  const fromSolo = game(false, solo).g;
  fromSolo.enterOnline('Tester', 'm', false, false, credentials);
  solo.money = 654321;
  solo.inventory.water = 7;
  (fromSolo.net as any).bankJobs = [{}];
  fromSolo.net.onLogin(player, true, remote);
  assert.equal(fromSolo.online, true);
  assert.equal(fromSolo.bankSync, true);
  const savedSolo = JSON.parse(storage.getItem(SAVE_KEY)!);
  assert.equal(savedSolo.money, 654321);
  assert.equal(savedSolo.inventory.water, 7);
  assert.equal(storage.getItem('losgorod_save_owner'), 'alice');
  assert.equal(storage.getItem('losgorod_save_acc_alice'), 'old alice slot');
  assert.equal(storage.getItem('losgorod_save_acc_bob'), 'old bob slot');
  assert.equal(fromSolo.state.money, 72345, 'online wallet comes from server, not solo');
  fromSolo.net.close();

  // A fresh server character may be loaded while a bank journal is still
  // recovering. Its editor must remain pending instead of being lost to a timer.
  const fresh = game(true, initial()).g;
  fresh.enterOnline('Tester', 'm', false, false, credentials);
  (fresh.net as any).bankJobs = [{}];
  const freshRemote = newState('f', spawn);
  freshRemote.customized = false;
  fresh.net.onLogin(player, true, freshRemote);
  assert(fresh.bankSync);
  assert.equal(fresh.pendingOnlineEditor, fresh.state, 'login must queue the new character editor for this world');
  fresh.net.close();

  // If persisting the live solo state fails, do not swap or send any account
  // snapshot; leave the existing solo save and in-memory world intact.
  const unsaved = initial();
  const failed = game(false, unsaved);
  failed.g.enterOnline('Tester', 'm', false, false, credentials);
  const login = failed.g.net;
  unsaved.money = 999999;
  const oldSlot = storage.getItem(SAVE_KEY);
  storage.failKey = SAVE_KEY;
  login.onLogin(player, true, remote);
  assert.equal(failed.g.online, false);
  assert.equal(failed.g.net, null);
  assert.equal(failed.g.state, unsaved);
  assert.equal(storage.getItem(SAVE_KEY), oldSlot);
  assert.equal(storage.getItem('losgorod_save_online_tester'), null);
  assert(failed.messages.some(text => text.includes('Вход онлайн отменён')));
  storage.failKey = '';

  // Damaged or incompatible server snapshots cannot replace local progress.
  for (const malformed of ['bad state', {}, { ...remote, vehicles: {} }, { ...remote, pos: { x: 0, z: 0 } },
    { ...remote, money: NaN }, { ...remote, version: remote.version + 1 }, { ...remote, version: '4' },
    { ...remote, vehicles: [null] }, { ...remote, vehicles: [{ type: 'unrecognized_future_car' }] },
    { ...remote, vehicles: [{ type: 'constructor' }] },
    { ...remote, svc: { deliveries: [{ kind: 'store', due: 1, items: ['unrecognized-item'] }] } }]) {
    const original = initial();
    const beforeSolo = storage.getItem(SAVE_KEY);
    const subject = game(true, original).g;
    subject.enterOnline('Tester', 'm', false, false, credentials);
    subject.net.onLogin(player, true, malformed);
    assert.equal(storage.getItem(SAVE_KEY), beforeSolo);
    assert.equal(subject.online, false);
  }

  let closed = 0, released = 0;
  const pending = game(true, initial()).g;
  pending.net = { close: () => closed++ };
  pending.input = { enabled: false, releaseAll: () => released++ };
  assert(pending.cancelPendingOnline());
  assert.equal(closed, 1); assert.equal(pending.net, null);
  assert(pending.input.enabled); assert.equal(released, 1);
  console.log('✓ обычный вход сохраняет все соло-слоты; переход из соло фиксирует прогресс и отменяется при ошибке записи');
  console.log('✓ серверный снимок и локальное сохранение раздельны, повреждённые снимки не применяются');
} finally {
  NetClient.prototype.connect = oldConnect;
}
