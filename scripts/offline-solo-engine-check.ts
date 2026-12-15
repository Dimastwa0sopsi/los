import './domstub';
import { strict as assert } from 'node:assert';
import type * as THREE from 'three';
import { Game } from '../src/game/game';
import { NetClient } from '../src/game/net';
import { defaultSettings, SAVE_KEY } from '../src/game/config';
import { newState, readSoloSave } from '../src/game/state';
import { AD_STORE_KEY, AD_HOUR } from '../src/game/ads';

// Real city, simulation, persistence, transition and gameplay; only WebGL's
// renderer and the network transport are replaced for deterministic checks.
const win = globalThis.window as any;
const windowEvents = new Map<string, Set<() => void>>(), documentEvents = new Map<string, Set<() => void>>();
const add = (events: Map<string, Set<() => void>>, name: string, cb: () => void) => { if (!events.has(name)) events.set(name, new Set()); events.get(name)!.add(cb); };
const remove = (events: Map<string, Set<() => void>>, name: string, cb: () => void) => events.get(name)?.delete(cb);
const fire = (events: Map<string, Set<() => void>>, name: string) => { for (const cb of events.get(name) ?? []) cb(); };
Object.assign(win, { innerWidth: 1100, innerHeight: 700, devicePixelRatio: 1,
  addEventListener(name: string, cb: () => void) { add(windowEvents, name, cb); },
  removeEventListener(name: string, cb: () => void) { remove(windowEvents, name, cb); },
  location: { search: '' }, setTimeout, clearTimeout });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'test', maxTouchPoints: 0, hardwareConcurrency: 4 } });
const doc = globalThis.document as any;
const createElement = doc.createElement;
doc.createElement = (name: string) => {
  const element = createElement(name);
  Object.assign(element, { addEventListener() {}, removeEventListener() {}, remove() {} });
  return element;
};
Object.assign(doc, { hidden: false,
  addEventListener(name: string, cb: () => void) { add(documentEvents, name, cb); },
  removeEventListener(name: string, cb: () => void) { remove(documentEvents, name, cb); },
  pointerLockElement: null, exitPointerLock() {} });
doc.body.classList = { toggle() {} };
Object.assign(globalThis, { requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
let sockets = 0;
(globalThis as any).WebSocket = class { constructor() { sockets++; throw Error('network should not be used'); } };
class Store {
  data = new Map<string, string>(); readDenied = false; writeDenied = false; writes = 0;
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { if (this.readDenied && k === SAVE_KEY) throw Error('read denied'); return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { if (this.writeDenied && k === SAVE_KEY) throw Error('write denied'); this.writes++; this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
}
const store = new Store();
(globalThis as any).localStorage = store;
(globalThis as any).sessionStorage = new Store();
class HeadlessGame extends Game {
  protected createRenderer(): THREE.WebGLRenderer {
    return {
      domElement: document.createElement('canvas'), shadowMap: { enabled: false, type: 0 },
      setPixelRatio() {}, setSize() {}, render() {}, dispose() {}, forceContextLoss() {},
    } as unknown as THREE.WebGLRenderer;
  }
}
const host = { clientWidth: 1100, clientHeight: 700, appendChild() {} } as unknown as HTMLElement;
const settings = { ...defaultSettings(), quality: 'low' as const, effects: false, control: 'pc' as const };
const messages: string[] = [];
let ready = 0;
const create = (onProgress: (p: number) => void = () => {}) => new HeadlessGame(host, settings, {
  onProgress, onHud() {}, onPanel() {}, onToast(t) { messages.push(t); },
  onReady() { ready++; }, onIntroEnd() {}, onError(e) { throw Error(e); },
});

async function main() {
  assert.equal(readSoloSave().status, 'empty');
  for (const value of ['', '{broken', 'null', '[]', '{"version":4,"vehicles":{}}']) {
    store.setItem(SAVE_KEY, value);
    assert.equal(readSoloSave().status, 'invalid');
    const game = create();
    const writes = store.writes;
    await assert.rejects(game.init({ newGame: false, gender: 'm' }), /сохранение не удалось прочитать/i);
    game.dispose();
    assert.equal(store.getItem(SAVE_KEY), value, 'failed initialization/disposal must not overwrite damaged data');
    assert.equal(store.writes, writes);
  }
  const intact = JSON.stringify(newState('f', { x: 516, z: 491.5, a: 0 }));
  store.setItem(SAVE_KEY, intact);
  const interrupted = create(), beforeAbort = store.writes;
  const earlyInit = interrupted.init({ newGame: false, gender: 'm' });
  interrupted.dispose(); await earlyInit;
  assert.equal(store.getItem(SAVE_KEY), intact);
  assert.equal(store.writes, beforeAbort);
  assert.equal(ready, 0, 'an abandoned world must not finish initialization');
  let abandoned!: HeadlessGame;
  abandoned = create(p => { if (p >= .12) abandoned.dispose(); });
  const beforeWorldAbort = store.writes;
  await abandoned.init({ newGame: false, gender: 'm' });
  assert.equal(store.getItem(SAVE_KEY), intact);
  assert.equal(store.writes, beforeWorldAbort);
  assert.equal(ready, 0, 'disposing during asynchronous world construction must not start the game');

  // A paid delivery already due must not be processed and persisted during the
  // very first frame if the renderer fails before initialization completes.
  const due = newState('f', { x: 516, z: 491.5, a: 0 });
  due.svc = { deliveries: [{ kind: 'store', due: 1, items: ['water'] }] };
  const beforeFailedFrame = JSON.stringify(due);
  store.setItem(SAVE_KEY, beforeFailedFrame);
  const failingFrame = create() as any;
  const makeRenderer = failingFrame.createRenderer.bind(failingFrame);
  failingFrame.createRenderer = () => {
    const renderer = makeRenderer();
    renderer.render = () => { throw Error('simulated first render failure'); };
    return renderer;
  };
  await assert.rejects(failingFrame.init({ newGame: false, gender: 'm' }), /simulated first render failure/);
  failingFrame.dispose();
  assert.equal(store.getItem(SAVE_KEY), beforeFailedFrame, 'failed first frame must not deliver or overwrite progress');
  assert.equal(ready, 0);

  store.setItem(SAVE_KEY, '{"untouched":true}');
  store.readDenied = true;
  const blocked = create(), writes = store.writes;
  assert.equal(readSoloSave().status, 'unavailable');
  await assert.rejects(blocked.init({ newGame: false, gender: 'm' }), /Хранилище браузера недоступно/);
  blocked.dispose();
  assert.equal(store.writes, writes);
  store.readDenied = false;
  assert.equal(store.getItem(SAVE_KEY), '{"untouched":true}');
  store.removeItem(SAVE_KEY);
  store.setItem('losgorod_save_owner', 'alice');
  store.setItem('losgorod_save_acc_alice', 'old account slot');
  store.setItem('losgorod_save_online_other', 'other online slot');

  const g = create();
  await g.init({ newGame: false, gender: 'f' });
  assert.equal(ready, 1);
  assert.equal(sockets, 0, 'solo initialization must not contact any server');
  assert.equal(g.offlineWalk, false); assert.equal(g.onlineRequired, false); assert.equal(g.online, false);
  assert.equal(g.state.look.gender, 'f');
  assert(g.peds.peds.length > 0, 'ordinary residents and quest NPC exist');
  assert(g.vehicles.length > 1, 'ordinary world vehicles exist');
  assert(g.L.props.some(p => p.t === 'cow'), 'animals are present');
  assert.equal(g.state.quest?.step, 0);
  g.state.customized = true; g.skipIntro();
  // Browser suspension/closure need not unmount React. Both lifecycle events
  // save the active solo world without waiting for the next 15-second tick.
  g.state.money = 234567; doc.hidden = true; fire(documentEvents, 'visibilitychange'); doc.hidden = false;
  assert.equal(JSON.parse(store.getItem(SAVE_KEY)!).money, 234567);
  g.state.money = 234890; fire(windowEvents, 'pagehide');
  assert.equal(JSON.parse(store.getItem(SAVE_KEY)!).money, 234890);
  const clock = g.state.gameTime;
  for (let i = 0; i < 30; i++) { (g as any).update(.05); g.input.endFrame(); }
  assert(g.state.gameTime > clock, 'actual offline world simulation advances');

  // Representative existing solo mechanics, not just prefilled fake fields.
  g.state.money = 1_000_000;
  g.talkVasya(); assert.equal(g.state.quest?.step, 1); g.closePanel();
  g.questEvent('water'); assert.equal(g.state.quest?.step, 2);
  g.buyVehicle('lada', '#b8312f');
  assert.equal(g.state.vehicles.length, 1);
  const carId = g.state.vehicles[0].uid;
  g.buyGarage(0); assert(g.state.garages.includes(0));
  g.buyKiosk(0); assert(g.state.kiosks.some(k => k.id === 0));
  assert((await g.bankOperation('deposit', 5000)).ok);
  g.state.inventory.water = 6;
  const board = g.L.billboards[0].id;
  assert(g.ads!.place(board, 'Одиночная реклама', 'biz', 'Соло'));
  const localAds = store.getItem(AD_STORE_KEY);
  assert(g.save());
  const safeBeforeFailure = store.getItem(SAVE_KEY);
  store.writeDenied = true;
  assert.equal(g.save(), false);
  assert.equal(store.getItem(SAVE_KEY), safeBeforeFailure);
  assert(messages.some(text => text.includes('Не удалось сохранить одиночную игру')));
  store.writeDenied = false;
  // Paid orders belong to this world, not whichever account is active when
  // their timers expire. They also survive an actual state swap.
  g.orderFood('pizza');
  assert(g.orderDelivery('Магазин', ['water']));
  assert.equal(g.state.svc?.deliveries?.length, 2);
  const dueTime = Date.now() + 60_000;
  const cash = g.state.money;
  assert.equal(g.state.localBank, 5000);

  // Transition the real Game instance to a simulated authenticated server.
  // NetClient's wire is disabled, but the real login callback, state swap,
  // local/online saves, ads isolation and acknowledged exit are exercised.
  const oldConnect = NetClient.prototype.connect;
  NetClient.prototype.connect = function () {};
  try {
    g.enterOnline('Tester', 'm', false, false, { mode: 'login', password: 'password-123' });
    const net = g.net! as any;
    assert(net);
    // The player earns money after starting the connection, before login.
    g.state.money += 321;
    const remote = newState('m', g.L.playerSpawn); remote.money = 54321; remote.customized = true;
    net.onLogin({ id: 1, name: 'Tester', gender: 'm', money: 54321 }, true, remote);
    assert(g.online); assert.equal(g.state.money, 54321);
    const localBeforeBackground = store.getItem(SAVE_KEY);
    doc.hidden = true; fire(documentEvents, 'visibilitychange'); doc.hidden = false; fire(windowEvents, 'pagehide');
    assert.equal(store.getItem(SAVE_KEY), localBeforeBackground, 'backgrounding online must not touch the solo slot');
    const local = JSON.parse(store.getItem(SAVE_KEY)!);
    assert.equal(local.money, cash + 321);
    assert.equal(local.localBank, 5000);
    assert.equal(local.vehicles[0].uid, carId);
    assert.equal(local.inventory.water, 6);
    assert.equal(local.quest.step, 2);
    assert.equal(store.getItem('losgorod_save_acc_alice'), 'old account slot');
    assert.equal(store.getItem('losgorod_save_online_other'), 'other online slot');
    net.onAds({ [board]: { text: 'Онлайн-реклама', tag: 'auto', who: 'Другой', until: Date.now() + AD_HOUR } });
    assert.equal(g.ads!.ad(board)?.text, 'Онлайн-реклама');
    assert.equal(store.getItem(AD_STORE_KEY), localAds);
    Object.defineProperty(net, 'sessionReady', { configurable: true, get: () => true });
    Object.defineProperty(net, 'accountSaved', { configurable: true, get: () => true });
    const realNow = Date.now;
    try { Date.now = () => dueTime; (g as any).processDeliveries(); }
    finally { Date.now = realNow; }
    assert.equal(g.state.inventory.water, 2, 'a due solo delivery cannot enter the online inventory');
    assert.equal(g.state.inventory.pizza, undefined);
    const goodSlot = store.getItem(SAVE_KEY)!;
    store.setItem(SAVE_KEY, '{damaged during online session');
    await g.leaveOnline();
    assert(g.online && g.net === net, 'an unreadable solo slot must not be replaced by a new world');
    assert.equal(store.getItem(SAVE_KEY), '{damaged during online session');
    assert(messages.some(text => text.includes('Не удалось загрузить одиночное сохранение')));
    store.setItem(SAVE_KEY, goodSlot);
    await g.leaveOnline();
    assert.equal(g.online, false);
    assert.equal(g.state.money, cash + 321);
    assert.equal(g.state.localBank, 5000);
    assert.equal(g.state.vehicles[0].uid, carId);
    assert.equal(g.state.quest?.step, 2);
    const realNowAgain = Date.now;
    try { Date.now = () => dueTime; (g as any).processDeliveries(); }
    finally { Date.now = realNowAgain; }
    assert.equal(g.state.inventory.water, 7);
    assert.equal(g.state.inventory.pizza, 2);
    assert.equal(g.state.svc?.deliveries?.length, 0);
    assert.equal(g.ads!.ad(board)?.text, 'Одиночная реклама');
    assert.equal(store.getItem(AD_STORE_KEY), localAds);
    assert.equal(JSON.parse(store.getItem('losgorod_save_online_tester')!).money, 54321);
  } finally {
    NetClient.prototype.connect = oldConnect;
  }
  g.dispose();
  assert.equal(windowEvents.get('pagehide')?.size ?? 0, 0, 'disposed world removes its lifecycle listeners');
  const finalSolo = store.getItem(SAVE_KEY);
  g.state.money = 1;
  assert.equal(g.save(), false, 'disposed world cannot write through a late callback');
  fire(windowEvents, 'pagehide');
  assert.equal(store.getItem(SAVE_KEY), finalSolo);

  const resumed = create();
  await resumed.init({ newGame: false, gender: 'm' });
  assert.equal(ready, 2); assert.equal(sockets, 0);
  assert.equal(resumed.state.look.gender, 'f');
  assert.equal(resumed.state.money, cash + 321);
  assert.equal(resumed.state.localBank, 5000);
  assert.equal(resumed.state.vehicles[0].uid, carId);
  assert(resumed.state.garages.includes(0));
  assert(resumed.state.kiosks.some(k => k.id === 0));
  assert.equal(resumed.state.inventory.water, 7);
  assert.equal(resumed.state.inventory.pizza, 2);
  assert.equal(resumed.state.quest?.step, 2);
  assert(resumed.peds.peds.length > 0);
  assert.equal(resumed.ads!.ad(board)?.text, 'Одиночная реклама');
  resumed.dispose();
  console.log('✓ настоящий одиночный мир: NPC, животные, транспорт, сюжет, покупка машины, гаража и бизнеса, банк');
  console.log('✓ сохранение/продолжение и переход соло ↔ онлайн изолируют деньги, транспорт, сюжет и объявления');
  console.log('✓ повреждённый или недоступный слот не перезаписывается при ошибке загрузки');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
