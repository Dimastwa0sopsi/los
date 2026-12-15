import './domstub';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { strict as assert } from 'node:assert';
import App from '../src/App';
import { Game } from '../src/game/game';
import { newState, readSoloSave } from '../src/game/state';
import { SAVE_KEY } from '../src/game/config';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let confirmed = true;
const win = globalThis.window as any;
Object.assign(win, { innerWidth: 1100, innerHeight: 700, location: { search: '' },
  addEventListener() {}, removeEventListener() {}, confirm: () => confirmed, setTimeout, clearTimeout });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'test', maxTouchPoints: 0 } });
(document as any).body.classList = { toggle() {} };
Object.assign(document, { addEventListener() {}, removeEventListener() {} });
class Store {
  data = new Map<string, string>(); fail = false;
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { if (this.fail && k === SAVE_KEY) throw Error('storage denied'); this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
}
const storage = new Store();
(globalThis as any).localStorage = storage;
(globalThis as any).sessionStorage = new Store();
class Socket {
  static all: Socket[] = [];
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;
  constructor(_url: string) { Socket.all.push(this); }
  close() { this.closed = true; }
  error() { this.onerror?.(); }
  hello() { this.onmessage?.({ data: JSON.stringify({ type: 'hello', accounts: 1, maintenance: false }) }); }
}
(globalThis as any).WebSocket = Socket;

// The real App/menus/availability check are rendered. Only Game's renderer and
// world are replaced here; the real engine is exercised separately.
const original = {
  init: Game.prototype.init, dispose: Game.prototype.dispose, updateSettings: Game.prototype.updateSettings,
  skipIntro: Game.prototype.skipIntro, openPanel: Game.prototype.openPanel, closePanel: Game.prototype.closePanel,
  save: Game.prototype.save, fallbackOffline: Game.prototype.fallbackOffline,
};
const worlds: { game: any; opts: any; disposed: boolean; ready: boolean }[] = [];
(Game.prototype as any).init = async function (opts: any) {
  const self = this as any;
  const world = { game: self, opts, disposed: false, ready: false }; worlds.push(world);
  self.online = false; self.onlineRequired = !!opts.onlineRequired; self.offlineWalk = !!opts.offlineWalk;
  const saved = readSoloSave();
  if (!opts.newGame && !self.onlineRequired && !self.offlineWalk && (saved.status === 'invalid' || saved.status === 'unavailable')) throw Error('Одиночное сохранение не удалось прочитать');
  self.state = !opts.newGame && !self.onlineRequired && !self.offlineWalk && saved.status === 'ok'
    ? saved.state : newState(opts.gender, { x: 0, z: 0, a: 0 });
  self.state.customized = true;
  self.input = { enabled: true, releaseAll() {}, unlock() {} };
  world.ready = true; self.cb.onReady();
};
(Game.prototype as any).save = function () {
  const self = this as any;
  if (self.offlineWalk || (self.onlineRequired && !self.online)) return false;
  try { storage.setItem(self.online ? 'losgorod_save_online_test' : SAVE_KEY, JSON.stringify(self.state)); return true; }
  catch { return false; }
};
(Game.prototype as any).dispose = function () {
  const world = worlds.find(w => w.game === this);
  if (world) world.disposed = true;
  if (world?.ready) (this as any).save();
};
(Game.prototype as any).updateSettings = function () {};
(Game.prototype as any).skipIntro = function () { (this as any).cb.onIntroEnd(); };
(Game.prototype as any).openPanel = function (panel: any) { (this as any).panel = panel; (this as any).cb.onPanel(panel); };
(Game.prototype as any).closePanel = function () { (this as any).panel = null; (this as any).cb.onPanel(null); };
(Game.prototype as any).fallbackOffline = function () { (this as any).net = null; (this as any).input.enabled = true; };
const label = (n: any): string => typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(label).join(' ') : n?.children ? label(n.children) : '';
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };

async function main() {
  let view!: TestRenderer.ReactTestRenderer;
  await act(async () => { view = TestRenderer.create(<App />, { createNodeMock: () => ({ clientWidth: 1100, clientHeight: 700, appendChild() {} }) }); });
  const find = (text: string, root = view.root) => {
    const result = root.findAllByType('button').find(b => label(b.children).includes(text));
    assert(result, `нет кнопки: ${text}`); return result;
  };
  const click = async (text: string, root = view.root) => { await act(async () => { find(text, root).props.onClick(); await settle(); }); };
  const dialog = () => view.root.findByProps({ role: 'dialog' });
  const settings = async (game: any) => { await act(async () => { game.openPanel({ type: 'settings' }); }); };
  try {
    await click('Одиночная игра');
    assert.equal(Socket.all.length, 0, 'соло запускается вообще без проверки сервера');
    let world = worlds.at(-1)!;
    assert.equal(world.opts.newGame, false, 'движок сам проверяет сохранение');
    assert.equal(world.opts.onlineRequired, false); assert.equal(world.opts.offlineWalk, false);
    await click('Пропустить');
    world.game.state.money = 456789;
    world.game.state.inventory.water = 8;
    await settings(world.game);
    storage.fail = true;
    await click('В главное меню');
    assert(!world.disposed, 'при ошибке записи нельзя незаметно потерять открытый мир');
    assert(label(view.toJSON()).includes('Не удалось сохранить одиночный прогресс'));
    storage.fail = false;
    await click('В главное меню'); assert(world.disposed);
    assert.equal(JSON.parse(storage.getItem(SAVE_KEY)!).money, 456789);

    await click('Одиночная игра');
    world = worlds.at(-1)!;
    assert.equal(world.game.state.money, 456789);
    assert.equal(world.game.state.inventory.water, 8);
    assert.equal(Socket.all.length, 0);
    await click('Пропустить'); await settings(world.game); await click('В главное меню');

    await click('Играть онлайн'); assert.equal(Socket.all.length, 1);
    await act(async () => { Socket.all.at(-1)!.error(); await settle(); });
    find('Прогуляться офлайн', dialog()); find('Одиночная игра', dialog());
    await click('Одиночная игра', dialog());
    world = worlds.at(-1)!;
    assert(!world.opts.onlineRequired && !world.opts.offlineWalk);
    assert.equal(world.game.state.money, 456789);
    assert.equal(Socket.all.length, 1, 'переход из сообщения об ошибке не проверяет сервер повторно');
    await click('Пропустить'); await settings(world.game); await click('В главное меню');

    await click('Играть онлайн');
    await act(async () => { Socket.all.at(-1)!.hello(); await settle(); });
    const online = worlds.at(-1)!;
    assert(online.opts.onlineRequired && !online.opts.offlineWalk);
    await click('Пропустить');
    // A disconnected authenticated world requires an explicit warning before
    // abandoning unacknowledged online progress. It must not overwrite solo.
    online.game.online = true;
    online.game.state.money = 55;
    await act(async () => { online.game.cb.onNetError(null); });
    confirmed = false;
    await click('Одиночная игра', dialog());
    assert(!online.disposed);
    assert.equal(JSON.parse(storage.getItem(SAVE_KEY)!).money, 456789);
    confirmed = true;
    await click('Одиночная игра', dialog());
    world = worlds.at(-1)!;
    assert(online.disposed);
    assert.equal(world.game.state.money, 456789);
    assert.equal(JSON.parse(storage.getItem(SAVE_KEY)!).money, 456789);
    assert.equal(JSON.parse(storage.getItem('losgorod_save_online_test')!).money, 55);
    assert.equal(Socket.all.length, 2);
    await act(async () => view.unmount());
    assert(Socket.all.every(s => s.closed));

    // A broken slot is never erased by retry or by dismissing the reset prompt.
    // Even an explicitly confirmed reset leaves the bytes until the new world
    // successfully saves, so another initialization failure cannot erase them.
    const malformed = '{damaged previous save'; storage.setItem(SAVE_KEY, malformed);
    const oldConsoleError = console.error; console.error = () => {};
    try {
      await act(async () => { view = TestRenderer.create(<App />, { createNodeMock: () => ({ clientWidth: 1100, clientHeight: 700, appendChild() {} }) }); });
      await click('Одиночная игра');
      find('Сбросить сохранение и повторить');
      assert.equal(storage.getItem(SAVE_KEY), malformed);
      await click('Повторить');
      find('Сбросить сохранение и повторить');
      assert.equal(storage.getItem(SAVE_KEY), malformed);
      confirmed = false; await click('Сбросить сохранение и повторить');
      assert.equal(storage.getItem(SAVE_KEY), malformed);
      find('Сбросить сохранение и повторить');
      confirmed = true; await click('Сбросить сохранение и повторить');
      assert.equal(storage.getItem(SAVE_KEY), malformed, 'reset does not delete the original before the first save');
      const fresh = worlds.at(-1)!; assert(fresh.opts.newGame && fresh.ready);
      await click('Пропустить'); await settings(fresh.game); await click('В главное меню');
      assert.notEqual(storage.getItem(SAVE_KEY), malformed);
      await act(async () => view.unmount());
    } finally { console.error = oldConsoleError; }
    console.log('✓ меню: отдельное соло без сервера, сохранение и продолжение, выбор соло или прогулки при отключении');
    console.log('✓ выход при ошибке записи блокируется, разрыв онлайна предупреждает и не заменяет одиночный прогресс');
    console.log('✓ повреждённый слот не затирается при повторах; сброс требует подтверждения и успешного сохранения');
  } finally {
    try { await act(async () => view?.unmount()); } catch { /* already unmounted */ }
    Object.assign(Game.prototype, original);
  }
}
main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
