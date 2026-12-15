import './domstub';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { strict as assert } from 'node:assert';
import App from '../src/App';
import { Game } from '../src/game/game';
import { newState } from '../src/game/state';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const win = globalThis.window as any;
Object.assign(win, { innerWidth: 1100, innerHeight: 700, location: { search: '' },
  addEventListener() {}, removeEventListener() {}, confirm: () => true, setTimeout, clearTimeout });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'test', maxTouchPoints: 0 } });
(document as any).body.classList = { toggle() {} };
Object.assign(document, { addEventListener() {}, removeEventListener() {} });
class Store {
  data = new Map<string, string>();
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
}
const storage = new Store(); storage.setItem('losgorod_save', 'solo-slot');
(globalThis as any).localStorage = storage;
(globalThis as any).sessionStorage = new Store();
class Socket {
  static all: Socket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;
  sent: string[] = [];
  constructor(_url: string) { Socket.all.push(this); }
  send(s: string) { this.sent.push(s); }
  close() { this.closed = true; }
  error() { this.onerror?.(); }
  hello(maintenance: boolean) { this.onmessage?.({ data: JSON.stringify({ type: 'hello', accounts: 1, maintenance }) }); }
}
(globalThis as any).WebSocket = Socket;
const realSetInterval = globalThis.setInterval, realClearInterval = globalThis.clearInterval;
const timers = new Map<number, { callback: () => void; ms: number }>(); let nextTimer = 0;
(globalThis as any).setInterval = (callback: () => void, ms: number) => { const id = ++nextTimer; timers.set(id, { callback, ms }); return id; };
(globalThis as any).clearInterval = (id: number) => timers.delete(id);

// UI flow tests do not fake components or the availability watcher; only the
// renderer/world is replaced here. The actual Game.init/update is exercised in
// offline-walk-engine-check.ts and the actual wire protocol in the server test.
const original = {
  init: Game.prototype.init, dispose: Game.prototype.dispose, updateSettings: Game.prototype.updateSettings,
  skipIntro: Game.prototype.skipIntro, enterOnline: Game.prototype.enterOnline, openPanel: Game.prototype.openPanel,
  closePanel: Game.prototype.closePanel, resetOfflineWalk: Game.prototype.resetOfflineWalk,
};
const worlds: { game: any; opts: any; disposed: boolean }[] = [];
const entries: { game: any; nick: string; gender: string; credentials: any }[] = [];
(Game.prototype as any).init = async function(opts: any) {
  const self = this as any;
  self.offlineWalk = !!opts.offlineWalk; self.onlineRequired = !!opts.onlineRequired;
  self.state = newState(opts.offlineWalk ? 'f' : opts.gender, { x: 0, z: 0, a: 0 });
  self.input = { enabled: true, releaseAll() {}, unlock() {} };
  worlds.push({ game: self, opts, disposed: false });
  self.cb.onReady();
};
(Game.prototype as any).dispose = function() { const world = worlds.find(w => w.game === this); if (world) world.disposed = true; };
(Game.prototype as any).updateSettings = function() {};
(Game.prototype as any).skipIntro = function() { (this as any).cb.onIntroEnd(); };
(Game.prototype as any).openPanel = function(panel: any) { (this as any).panel = panel; (this as any).cb.onPanel(panel); };
(Game.prototype as any).closePanel = function() { (this as any).panel = null; (this as any).cb.onPanel(null); };
(Game.prototype as any).resetOfflineWalk = function() {};
(Game.prototype as any).enterOnline = function(nick: string, gender: string, _fresh: boolean, _allow: boolean, credentials: any) {
  const self = this as any;
  self.net = { close() {}, retryLogin() {} };
  entries.push({ game: self, nick, gender, credentials });
};
const label = (n: any): string => typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(label).join(' ') : n?.children ? label(n.children) : '';
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };

async function main() {
  let view!: TestRenderer.ReactTestRenderer;
  await act(async () => { view = TestRenderer.create(<App />, { createNodeMock: () => ({ clientWidth: 1100, clientHeight: 700, appendChild() {} }) }); });
  const find = (text: string) => {
    const result = view.root.findAllByType('button').find(b => label(b.children).includes(text));
    assert(result, `нет кнопки: ${text}`); return result;
  };
  const click = async (text: string) => { await act(async () => { find(text).props.onClick(); await settle(); }); };
  const socket = () => Socket.all[Socket.all.length - 1];
  const offline = async () => { await act(async () => { socket().error(); await settle(); }); };
  const hello = async (maintenance = false) => { await act(async () => { socket().hello(maintenance); await settle(); }); };
  const tick = async () => {
    await act(async () => { const timer = [...timers.values()].find(t => t.ms === 10_000); assert(timer); timer.callback(); await settle(); });
  };
  const type = async (id: string, value: string) => { await act(async () => { view.root.findByProps({ id }).props.onChange({ target: { value } }); }); };
  try {
    await click('Играть'); assert.equal(Socket.all.length, 1); await offline();
    assert(label(view.toJSON()).includes('Сервер отключён или нет связи'));
    await click('Переподключиться'); assert.equal(Socket.all.length, 2); await offline();
    await click('Прогуляться офлайн');
    assert(worlds.at(-1)?.opts.offlineWalk); assert.equal(worlds.at(-1)?.opts.onlineRequired, false);
    assert.equal(Socket.all.length, 3, 'сразу проверяем связь после загрузки прогулки'); await offline();
    await click('Действия'); await click('Настроить автовход');
    await type('walk-nick', 'walktester'); await type('walk-password', 'example-password-123');

    // A server briefly appears while the form is being edited, then goes down
    // for maintenance. Saving the form must not act on the stale available flag.
    await tick(); await hello(false);
    assert.equal(worlds.length, 1); assert(view.root.findByProps({ id: 'walk-password' }));
    // While the next probe is in flight, closing the form must not use the old success.
    await tick(); await click('Сохранить для автовхода'); assert.equal(worlds.length, 1);
    await hello(true); assert.equal(worlds.length, 1);
    assert(!JSON.stringify([...storage.data]).includes('example-password-123'));
    await tick(); await hello(false);
    assert.equal(worlds.length, 2); assert(worlds[0].disposed);
    const online = worlds[1]; assert(online.opts.onlineRequired && !online.opts.offlineWalk);
    assert.equal(entries.length, 1); assert.equal(entries[0].nick, 'walktester');
    assert.equal(entries[0].credentials.password, 'example-password-123');
    assert.equal(storage.getItem('losgorod_save'), 'solo-slot');

    // Auth errors cannot masquerade as success, and allow correcting credentials.
    await act(async () => { online.game.cb.onNetError('Неверный ник или пароль'); });
    await click('Изменить данные входа');
    const passwordField = () => view.root.findAllByType('input').find(x => x.props.type === 'password');
    assert(passwordField());
    await act(async () => { passwordField()!.props.onChange({ target: { value: 'new-password-456' } }); });
    await click('Подключиться'); assert.equal(entries.length, 2);
    assert.equal(entries[1].credentials.password, 'new-password-456');
    await act(async () => { online.game.online = true; online.game.cb.onNetError(null); });
    await click('Прогуляться офлайн');
    assert.equal(worlds.length, 3); assert(online.disposed); await offline();
    await click('Действия'); find('Изменить автовход');
    await click('В меню'); assert(worlds[2].disposed);
    assert.equal([...timers.values()].filter(t => t.ms === 10_000).length, 0);
    assert(!JSON.stringify([...storage.data]).includes('new-password-456'));

    // Leaving to menu forgets credentials; when the server returns, the new
    // online world shows the login form rather than claiming authentication.
    await click('Играть'); await offline(); await click('Прогуляться офлайн'); await offline();
    await click('Действия'); find('Настроить автовход');
    const before = entries.length; await tick(); await hello(false);
    assert.equal(entries.length, before, 'без пароля автоматический вход не выполняется');
    assert(view.root.findAllByType('input').some(x => x.props.type === 'password'), 'без пароля открывается форма входа');
    assert(worlds.at(-1)?.opts.onlineRequired && !worlds.at(-1)?.opts.offlineWalk);
    assert.equal(storage.getItem('losgorod_save'), 'solo-slot');
    assert(Socket.all.every(s => s.sent.length === 0), 'проверки связи не отправляют учётные данные');
    await act(async () => view.unmount()); assert.equal(timers.size, 0);
    assert(Socket.all.every(s => s.closed), 'уход со экрана закрывает все проверочные сокеты');
    console.log('✓ интерфейс: недоступность, повтор, прогулка, автовход, смена пароля, техработы, обрыв и очистка таймеров');
  } finally {
    try { await act(async () => view?.unmount()); } catch { /* already unmounted */ }
    Object.assign(Game.prototype, original);
    globalThis.setInterval = realSetInterval; globalThis.clearInterval = realClearInterval;
  }
}
main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
