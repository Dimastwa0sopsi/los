import './domstub';
import { strict as assert } from 'node:assert';
import { webcrypto } from 'node:crypto';
import { Game } from '../src/game/game';
import { defaultTuning } from '../src/game/data';
import { SAVE_KEY } from '../src/game/config';
import { newState } from '../src/game/state';
import { MemoryStorage } from './memory-storage';

// These actions persist atomically without Game.save(). Exercise their real
// entry points with valid prerequisites, in normal solo and in each mode that
// must never be allowed to write the solo slot.
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
const store = new MemoryStorage();
(globalThis as any).localStorage = store;
function fixture(mode: 'solo' | 'walk' | 'online-pending' | 'bank-frozen') {
  const state = newState('m', { x: 0, z: 0, a: 0 });
  state.money = 50000; state.inventory.water = 5;
  const owned = { uid: 'bus1', type: 'bus', color: '#ffffff', tuning: defaultTuning(), condition: 1,
    mileage: 0, year: 2024, fuel: 100, pos: null, missing: [], paid: 1 };
  state.vehicles = [owned];
  const vehicle = { owned, x: 0, z: 0, speed: 0, spec: { body: 'bus' }, model: {
    group: { visible: true }, body: { getObjectByName: () => ({}) }, setSideText() {},
  } };
  const g = Object.create(Game.prototype) as any;
  Object.assign(g, { state, vehicles: [vehicle], online: false, onlineRequired: mode === 'online-pending',
    offlineWalk: mode === 'walk', economyLabPaused: false, bankSync: mode === 'bank-frozen',
    interiorKind: 'casino', interior: null, inVeh: null, rideRemote: null, rideOn: null,
    panel: null, px: 0, pz: 0, hamster: { group: { visible: true, position: { x: 1, z: 0 } } }, hamsterAction: null,
    L: { buildings: [{ kind: 'service', door: { x: 0, z: 0 } }] }, sound: { coin() {} }, toast() {},
    nearbyTrunkVehicle: () => vehicle, listingOfUid: () => null,
    testTrunks: new Map([[vehicle, { opening: true, elapsed: 3, kind: 'hinged' }]]) });
  return g;
}
const actions: Record<string, (g: any) => boolean> = {
  'casino item': g => g.casinoBuyItem('cigarettes'),
  roulette: g => g.casinoRoulette(1000, 'red').ok,
  'vehicle side text': g => { g.panel = { type: 'tuning', uid: 'bus1' }; return g.setVehicleSideText('bus1', 'Наш автобус'); },
  trunk: g => { g.panel = { type: 'trunk', uid: 'bus1' }; return g.transferSoloTrunk('bus1', 'water', 1, 'put'); },
  hamster: g => { g.petHamster(); return g.state.hamsterRewardClaimed === true; },
};
for (const [name, run] of Object.entries(actions)) {
  store.setItem(SAVE_KEY, 'protected solo slot');
  const positive = fixture('solo');
  assert(run(positive), `${name}: valid solo operation should succeed`);
  assert.notEqual(store.getItem(SAVE_KEY), 'protected solo slot', `${name}: positive control must really write`);
  for (const mode of ['walk', 'online-pending', 'bank-frozen'] as const) {
    store.setItem(SAVE_KEY, 'protected solo slot');
    const g = fixture(mode), before = JSON.stringify(g.state);
    assert.equal(run(g), false, `${name}: ${mode} must be rejected`);
    assert.equal(store.getItem(SAVE_KEY), 'protected solo slot', `${name}: ${mode} overwrote solo data`);
    assert.equal(JSON.stringify(g.state), before, `${name}: ${mode} changed state`);
  }
}
console.log('✓ казино, рулетка, надпись, багажник и хомяк: запись только в соло, не при прогулке и не до онлайн-входа');
