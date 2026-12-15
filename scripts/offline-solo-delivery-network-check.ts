import './domstub';
import { strict as assert } from 'node:assert';
import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { spawn } from 'node:child_process';
import { Game } from '../src/game/game';
import { newState } from '../src/game/state';
import { SAVE_KEY } from '../src/game/config';
import { MemoryStorage } from './memory-storage';

// Real Game save/delivery methods, NetClient, WebSocket server and SQLite.
// Only rendering/world teardown are replaced. Closing each client and logging
// in again simulates a browser reload after an acknowledged server snapshot.
const WS = require('ws');
(globalThis as any).WebSocket = WS;
(globalThis as any).window = globalThis;
Object.assign(globalThis, { addEventListener() {}, removeEventListener() {} });
const storage = new MemoryStorage();
(globalThis as any).localStorage = storage;
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function until(label: string, predicate: () => boolean, timeout = 10_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (predicate()) return; await delay(20); }
  throw Error(`timeout: ${label}`);
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'los-delivery-network-'));
  cpSync(join(process.cwd(), 'server'), dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"type":"commonjs"}');
  const port = 23000 + Math.floor(Math.random() * 20000);
  storage.setItem('losgorod_server', `ws://127.0.0.1:${port}`);
  const proc = spawn(process.execPath, [join(dir, 'server.js')], { env: {
    ...process.env, NODE_PATH: [join(process.cwd(), 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(delimiter),
    PORT: String(port), HOST: '127.0.0.1', DB_FILE: join(dir, 'game.db'), ADMIN_TOKEN: 'local-delivery-test',
  } });
  const worlds: any[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      let log = '';
      const timer = setTimeout(() => reject(Error('server startup: ' + log)), 10_000);
      proc.stdout.on('data', data => { log += data; if (log.includes('Los-Gorod server on')) { clearTimeout(timer); resolve(); } });
      proc.stderr.on('data', data => { log += data; });
      proc.once('exit', code => { clearTimeout(timer); reject(Error(`server exited ${code}: ${log}`)); });
    });
    const errors: string[] = [];
    const solo = newState('f', { x: 10, z: 20, a: 0 });
    solo.money = 765432; solo.inventory.water = 8; solo.localBank = 1234; solo.quest = { step: 2 };
    const soloBytes = JSON.stringify(solo);
    storage.setItem(SAVE_KEY, soloBytes);
    const world = (onlineRequired: boolean) => {
      const g = Object.create(Game.prototype) as any;
      Object.assign(g, {
        disposed: false, initializing: false, online: false, onlineRequired, offlineWalk: false, intro: null, net: null,
        economyLabPaused: false, bankSync: false, onlineExitPending: false, bankBaseMoney: null, bankDeferred: [],
        state: newState('f', { x: 10, z: 20, a: 0 }), interior: {}, vehicles: [], deliveryRetryAt: 0,
        input: { enabled: true, releaseAll() {} }, peds: { onlineMode: false }, L: { playerSpawn: { x: 10, z: 20, a: 0 } },
        cb: { onNetError: (e: string) => errors.push(e) }, sound: { coin() {}, error() {} },
        voice: { stop() {} }, remoteRadios: { apply() {} }, toast() {}, sysMsg() {},
        reportInventory() {}, removeQuestPeds() {}, swapState(next: any) { this.state = next; this.online = true; },
      });
      if (!onlineRequired) g.state = solo;
      worlds.push(g);
      return g;
    };
    const connect = async (g: any, mode: 'login' | 'register') => {
      g.enterOnline('DeliveryTest', 'f', false, false, { mode, password: 'test-delivery-password' });
      await until('authenticated and acknowledged', () => !!(g.online && g.net?.sessionReady && g.net.accountSaved));
    };
    const close = (g: any) => { g.net?.close(); g.net = null; };

    const first = world(false);
    await connect(first, 'register');
    assert.equal(first.state.money, 20000);
    // A local mirror write or a live socket is not proof that the account
    // queue accepted a transaction. Test both an explicit refusal and throw.
    const queue = first.net.saveAccount, wallet = first.state.money;
    for (const refuse of [() => false, () => { throw Error('queue unavailable'); }]) {
      first.net.saveAccount = refuse;
      assert.equal(first.orderDelivery('Магазин', ['water']), false);
      assert.equal(first.state.money, wallet);
      assert.equal(first.state.svc?.deliveries?.length ?? 0, 0);
      first.state.svc = { deliveries: [{kind:'store',due:0,items:['water'],place:'Магазин'}] };
      const oldWater = first.state.inventory.water;
      first.deliveryRetryAt = 0; first.processDeliveries();
      assert.equal(first.state.inventory.water, oldWater);
      assert.equal(first.state.svc.deliveries.length, 1, 'unqueued arrival remains pending');
      delete first.state.svc;
    }
    first.net.saveAccount = queue; first.deliveryRetryAt = 0;
    const firstRevision = first.net.accountRevision;
    first.orderFood('pizza');
    await until('first paid order acknowledged', () => !!first.net.accountSaved);
    assert(first.orderDelivery('Магазин', ['water', 'sandwich']));
    assert.equal(first.state.money, 19963);
    assert.equal(first.state.svc.deliveries.length, 2);
    await until('paid orders acknowledged by server', () => !!(first.net.accountSaved && first.net.accountRevision > firstRevision));
    assert.equal(storage.getItem(SAVE_KEY), soloBytes, 'server account cannot overwrite the solo slot');
    close(first);

    const second = world(true);
    await connect(second, 'login');
    assert.equal(second.state.money, 19963);
    assert.equal(second.state.svc.deliveries.length, 2, 'acknowledged orders must return from SQLite after reload');
    assert.equal(second.state.inventory.pizza, undefined);
    assert.equal(second.state.inventory.water, 2);
    const revision = second.net.accountRevision;
    const realNow = Date.now;
    try { Date.now = () => realNow() + 60_000; second.processDeliveries(); }
    finally { Date.now = realNow; }
    assert.equal(second.state.inventory.water, 3);
    assert.equal(second.state.inventory.sandwich, 2);
    assert.equal(second.state.inventory.pizza, 2);
    assert.equal(second.state.svc.deliveries.length, 0);
    await until('arrival acknowledged by server', () => !!(second.net.accountSaved && second.net.accountRevision > revision));
    close(second);

    const third = world(true);
    await connect(third, 'login');
    assert.equal(third.state.money, 19963);
    assert.equal(third.state.svc.deliveries.length, 0);
    assert.equal(third.state.inventory.water, 3);
    assert.equal(third.state.inventory.sandwich, 2);
    assert.equal(third.state.inventory.pizza, 2);
    const realNowAgain = Date.now;
    try { Date.now = () => realNowAgain() + 120_000; third.processDeliveries(); }
    finally { Date.now = realNowAgain; }
    assert.equal(third.state.inventory.pizza, 2, 'a confirmed arrival must not be granted twice after another reload');
    assert.equal(storage.getItem(SAVE_KEY), soloBytes);
    assert.deepEqual(errors, []);
    console.log('✓ real WebSocket/SQLite: paid online orders and their arrivals survive acknowledged saves and two reloads');
    console.log('✓ solo slot remains independent; a confirmed delivery is not duplicated');
  } finally {
    for (const g of worlds) g.net?.close();
    proc.kill();
    await new Promise<void>(resolve => { if (proc.exitCode !== null) resolve(); else proc.once('exit', () => resolve()); });
    rmSync(dir, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
