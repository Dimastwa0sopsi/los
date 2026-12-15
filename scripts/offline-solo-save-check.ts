import { strict as assert } from 'node:assert';
import { SAVE_KEY, SAVE_VERSION } from '../src/game/config';
import { newState, readSoloSave, saveState } from '../src/game/state';
import { SOSNOVKA_DZ } from '../src/game/sosnovka';
import { MemoryStorage } from './memory-storage';

const storage = new MemoryStorage();
(globalThis as any).localStorage = storage;
assert.equal(readSoloSave().status, 'empty');

// Representative version-3 save: missing newly introduced fields and an old
// vehicle lacking modern tuning. Reading may migrate in memory, but cannot
// write or discard the original bytes before the game successfully starts.
const legacy: any = newState('f', { x: 330, z: -248, a: 1 });
Object.assign(legacy, { version: 3, money: 87654, promoUsed: true, ammo: 19, mag: 4,
  inventory: { water: 7 }, properties: ['1120:0'], garages: [22],
  kiosks: [{ id: 7, last: 9, acc: 400 }], quest: { step: 2 } });
delete legacy.sosnovkaShifted;
legacy.vehicles = [{ uid: 'old-car', type: 'lada', color: '#ffffff', condition: .8, mileage: 5000,
  year: 2020, fuel: 50, paid: 1000, pos: { x: 330, z: -240, a: 0 } }];
const raw = JSON.stringify(legacy);
storage.setItem(SAVE_KEY, raw);
const migrated = readSoloSave();
assert.equal(migrated.status, 'ok');
if (migrated.status !== 'ok') throw Error('old save did not migrate');
const state = migrated.state;
assert.equal(storage.getItem(SAVE_KEY), raw, 'reading must not overwrite the old bytes');
assert.equal(state.version, SAVE_VERSION);
assert.equal(state.money, 87654); assert.equal(state.look.gender, 'f');
assert.equal(state.inventory.water, 7); assert.deepEqual(state.properties, ['1120:0']);
assert.deepEqual(state.garages, [22]); assert.equal(state.kiosks[0].acc, 400);
assert.equal(state.vehicles[0].uid, 'old-car'); assert(state.vehicles[0].tuning);
assert.deepEqual(state.vehicles[0].missing, []); assert.equal(state.vehicles[0].pos, null);
assert.equal(state.pos.z, -248 + SOSNOVKA_DZ); assert.deepEqual(state.promos, ['8585']);
assert.equal(state.ammoBy?.p, 19); assert.equal(state.magBy?.pistol, 4); assert.equal(state.quest?.step, 2);
assert(saveState(state));
const again = readSoloSave(); assert.equal(again.status, 'ok');
if (again.status === 'ok') assert.equal(again.state.pos.z, state.pos.z, 'migration must run only once');

// Legacy defaults may still be supplied for fields absent from older snapshots.
storage.setItem(SAVE_KEY, JSON.stringify({ version: 1, money: 321, inventory: { water: 3 } }));
const minimal = readSoloSave(); assert.equal(minimal.status, 'ok');
if (minimal.status === 'ok') { assert.equal(minimal.state.money, 321); assert.equal(minimal.state.inventory.water, 3); }

const invalid = [
  '', '{broken', 'null', '[]', '{}', '{"hello":"world"}',
  JSON.stringify({ ...legacy, version: SAVE_VERSION + 1 }),
  JSON.stringify({ ...legacy, money: '123' }), JSON.stringify({ ...legacy, money: -1 }),
  JSON.stringify({ ...legacy, health: null }), JSON.stringify({ ...legacy, pos: { x: 'x', z: 1, a: 0 } }),
  JSON.stringify({ ...legacy, inventory: [] }), JSON.stringify({ ...legacy, inventory: { water: 'many' } }),
  JSON.stringify({ ...legacy, fridges: { home: { water: null } } }), JSON.stringify({ ...legacy, properties: [null] }),
  JSON.stringify({ ...legacy, properties: {} }), JSON.stringify({ ...legacy, garages: ['not-an-id'] }),
  JSON.stringify({ ...legacy, kiosks: [{ id: 1, acc: 'broken', last: 5 }] }), JSON.stringify({ ...legacy, localBank: -2 }),
  JSON.stringify({ ...legacy, quest: { step: 'unknown' } }), JSON.stringify({ ...legacy, look: { gender: 'unknown' } }),
  JSON.stringify({ ...legacy, svc: { deliveries: [{ kind: 'store', due: 1, items: ['unknown-item'] }] } }),
  JSON.stringify({ ...legacy, vehicles: {} }), JSON.stringify({ ...legacy, vehicles: [{ type: 'unknown-future-car' }] }),
  JSON.stringify({ ...legacy, vehicles: [{ type: 'lada', pos: { x: 'broken', z: 1, a: 0 } }] }),
  JSON.stringify({ ...legacy, vehicles: [{ type: 'lada', trunk: { water: 'broken' } }] }),
];
for (const bad of invalid) {
  storage.setItem(SAVE_KEY, bad);
  assert.equal(readSoloSave().status, 'invalid', `accepted damaged or incompatible save: ${bad}`);
  assert.equal(storage.getItem(SAVE_KEY), bad, 'incompatible data must remain available for recovery');
}
(globalThis as any).localStorage = { getItem() { throw Error('storage denied'); } };
assert.equal(readSoloSave().status, 'unavailable');
console.log('✓ версия 3 и пропущенные старые поля мигрируют без потери денег, имущества, транспорта и сюжета');
console.log('✓ пустой, повреждённый, недоступный и несовместимый слот различаются без перезаписи');
