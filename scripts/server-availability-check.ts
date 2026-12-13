import { strict as assert } from 'node:assert';
import { probeGameServer, SERVER_CHECK_INTERVAL, watchGameServer } from '../src/game/serverAvailability';
import { getServerUrl, NetClient, ONLINE_URL } from '../src/game/net';
import { MemoryStorage } from './memory-storage';

type Message = { data: string };
class Socket {
  static OPEN = 1;
  static all: Socket[] = [];
  static fail = false;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((m: Message) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: unknown[] = [];
  closed = false;
  constructor(public url: string) { if (Socket.fail) throw Error('invalid url'); Socket.all.push(this); }
  open() { this.readyState = Socket.OPEN; this.onopen?.(); }
  message(m: unknown) { this.onmessage?.({ data: typeof m === 'string' ? m : JSON.stringify(m) }); }
  error() { this.onerror?.(); }
  close() { this.readyState = 3; this.closed = true; }
  send(data: string) { this.sent.push(JSON.parse(data)); }
}
Object.assign(globalThis, { WebSocket: Socket, window: globalThis, localStorage: new MemoryStorage() });
const latest = () => Socket.all[Socket.all.length - 1];
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const response = (body: unknown, ok = true, content = 'application/json') => ({
  ok, headers: { get: () => content }, json: async () => body,
});

async function probes() {
  const oldFetch = globalThis.fetch;
  try {
    let p = probeGameServer('ws://test', undefined, 40);
    let s = latest(); s.open(); s.message('not json'); s.message({ type: 'hello', accounts: 0 });
    assert(!s.closed, 'чужой ответ не считается доступным сервером');
    s.message({ type: 'hello', accounts: 1, maintenance: false });
    assert.equal(await p, 'available'); assert(s.closed); assert.deepEqual(s.sent, [], 'проба не отправляет ник или пароль');

    p = probeGameServer('ws://test', undefined, 40); s = latest();
    s.message({ type: 'hello', accounts: 1, maintenance: true });
    assert.equal(await p, 'maintenance'); assert(s.closed);
    p = probeGameServer('ws://test', undefined, 40); s = latest(); s.error();
    assert.equal(await p, 'offline'); assert(s.closed);
    p = probeGameServer('ws://test', undefined, 10); s = latest();
    assert.equal(await p, 'offline'); assert(s.closed, 'таймаут закрывает сокет');
    const pre = new AbortController(); pre.abort(); const count = Socket.all.length;
    assert.equal(await probeGameServer('ws://test', pre.signal, 20), 'offline'); assert.equal(Socket.all.length, count);
    const ctrl = new AbortController(); p = probeGameServer('ws://test', ctrl.signal, 100); s = latest();
    ctrl.abort(); assert.equal(await p, 'offline'); assert(s.closed);
    Socket.fail = true; assert.equal(await probeGameServer('ws://invalid', undefined, 20), 'offline'); Socket.fail = false;

    let requested = '';
    globalThis.fetch = (async (url: string | URL | Request) => { requested = String(url); return response({ server: 'los-gorod', maintenance: true }) as Response; }) as typeof fetch;
    p = probeGameServer('wss://test.example/game?ignored=1', undefined, 40); s = latest();
    s.message({ type: 'hello', accounts: 1 });
    assert.equal(await p, 'maintenance'); assert.equal(requested, 'https://test.example/version');
    globalThis.fetch = (async () => response({ server: 'other', maintenance: true }) as Response) as typeof fetch;
    p = probeGameServer('wss://test.example', undefined, 40); latest().message({ type: 'hello', accounts: 1 });
    assert.equal(await p, 'available', 'чужой /version не включает техработы');
    globalThis.fetch = (async () => { throw Error('CORS or unavailable'); }) as typeof fetch;
    p = probeGameServer('wss://test.example', undefined, 40); latest().message({ type: 'hello', accounts: 1 });
    assert.equal(await p, 'available', 'старый hello остаётся доступным при недоступном /version');

    const pending = new AbortController(); let resolveFetch!: (v: Response) => void;
    globalThis.fetch = (() => new Promise<Response>(resolve => { resolveFetch = resolve; })) as typeof fetch;
    p = probeGameServer('wss://test.example', pending.signal, 40); latest().message({ type: 'hello', accounts: 1 });
    await flush(); pending.abort(); resolveFetch(response({ server: 'los-gorod', maintenance: false }) as Response);
    assert.equal(await p, 'offline', 'запоздалый HTTP не отменяет abort');
  } finally { Socket.fail = false; globalThis.fetch = oldFetch; }
}

// Links printed by the production Colab cell must replace a stale saved address
// both when switching to a temporary tunnel and when returning to the fixed one.
async function productionLinks() {
  const oldLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const location = { search: '' };
  Object.defineProperty(globalThis, 'location', { configurable: true, value: location });
  try {
    localStorage.clear();
    localStorage.setItem('losgorod_server', 'wss://stale.invalid');
    const temporary = 'wss://temporary.ngrok-free.dev';
    location.search = '?srv=' + encodeURIComponent(temporary);
    let result = probeGameServer(undefined, undefined, 40);
    let socket = latest();
    assert.equal(socket.url, temporary, 'ссылка Colab важнее старого сохранённого адреса');
    socket.message({ type: 'hello', accounts: 1, maintenance: false });
    assert.equal(await result, 'available');
    assert.equal(localStorage.getItem('losgorod_server'), temporary);
    location.search = '';
    assert.equal(new NetClient('Tester').url, temporary, 'игровой клиент использует проверенный адрес');

    location.search = '?srv=' + encodeURIComponent(ONLINE_URL);
    result = probeGameServer(undefined, undefined, 40);
    socket = latest();
    assert.equal(socket.url, ONLINE_URL, 'ссылка постоянного домена заменяет временный адрес');
    socket.message({ type: 'hello', accounts: 1, maintenance: false });
    assert.equal(await result, 'available');
    location.search = '';
    assert.equal(getServerUrl(), ONLINE_URL);
    assert.equal(new NetClient('Tester').url, ONLINE_URL);
  } finally {
    localStorage.clear();
    if (oldLocation) Object.defineProperty(globalThis, 'location', oldLocation);
    else delete (globalThis as any).location;
  }
}

async function watcher() {
  const oldSet = globalThis.setInterval, oldClear = globalThis.clearInterval;
  const intervals = new Map<number, { callback: () => void; ms: number }>();
  let serial = 0;
  (globalThis as any).setInterval = (callback: () => void, ms: number) => { const n = ++serial; intervals.set(n, { callback, ms }); return n; };
  (globalThis as any).clearInterval = (id: number) => intervals.delete(id);
  try {
    const pending: { signal: AbortSignal; resolve: (s: 'offline' | 'maintenance' | 'available') => void; reject: (e: Error) => void }[] = [];
    let checks = 0; const results: string[] = [];
    const watch = watchGameServer({
      probe: signal => new Promise((resolve, reject) => pending.push({ signal, resolve, reject })),
      onCheck: () => checks++, onResult: result => results.push(result),
    });
    assert.equal(SERVER_CHECK_INTERVAL, 10_000);
    const timer = [...intervals.values()][0]; assert.equal(timer.ms, 10_000);
    assert.equal(watch.check(), true); await flush();
    assert.equal(checks, 1); assert.equal(pending.length, 1);
    assert.equal(watch.check(), false); timer.callback(); await flush();
    assert.equal(pending.length, 1, 'одновременные проверки не запускаются');
    pending[0].resolve('offline'); await flush(); assert.deepEqual(results, ['offline']);
    timer.callback(); await flush(); assert.equal(checks, 2);
    pending[1].resolve('maintenance'); await flush(); assert.deepEqual(results, ['offline', 'maintenance']);
    timer.callback(); await flush(); pending[2].reject(Error('network')); await flush();
    assert.deepEqual(results, ['offline', 'maintenance', 'offline']);
    timer.callback(); await flush(); assert.equal(pending.length, 4);
    watch.stop(); assert(pending[3].signal.aborted); assert.equal(intervals.size, 0);
    pending[3].resolve('available'); await flush(); assert.deepEqual(results, ['offline', 'maintenance', 'offline']);
    assert.equal(watch.check(), false); watch.stop();
  } finally { globalThis.setInterval = oldSet; globalThis.clearInterval = oldClear; }
}

async function loginTimeout() {
  const oldSet = globalThis.setTimeout, oldClear = globalThis.clearTimeout;
  const timers = new Map<number, { callback: () => void; ms: number }>(); let serial = 0;
  (globalThis as any).setTimeout = (callback: () => void, ms: number) => { const n = ++serial; timers.set(n, { callback, ms }); return n; };
  (globalThis as any).clearTimeout = (id: number) => timers.delete(id);
  try {
    const n = new NetClient('Tester', 'f', 'ws://server', { mode: 'login', password: 'password-123' });
    let downs = 0, logins = 0; n.onServerDown = () => downs++; n.onLogin = () => logins++;
    n.connect(); const first = latest(); first.open();
    assert.equal(first.sent.length, 0); assert(!n.sessionReady);
    first.message({ type: 'hello', accounts: 1 });
    assert.equal(first.sent.length, 1); assert(!n.sessionReady);
    const authTimer = [...timers.values()][0]; assert.equal(authTimer.ms, 9000);
    authTimer.callback(); assert.equal(downs, 1); assert(!n.sessionReady); assert(first.closed);
    first.message({ type: 'login_success', caps: { accounts: 1 }, accountRevision: 0, player: { id: 1 } });
    assert.equal(logins, 0, 'запоздалый ответ со старого сокета игнорируется');
    n.retryLogin(); const second = latest(); second.open(); second.message({ type: 'hello', accounts: 1 });
    const staleTimer = [...timers.values()][0];
    second.message({ type: 'login_success', caps: { accounts: 1 }, accountRevision: 0, player: { id: 1 } });
    assert.equal(logins, 1); assert(n.sessionReady);
    staleTimer.callback(); assert(n.sessionReady, 'таймаут не закрывает подтверждённый вход');
    n.close(); assert.equal(timers.size, 0);
  } finally { globalThis.setTimeout = oldSet; globalThis.clearTimeout = oldClear; }
}

(async () => {
  await probes(); await productionLinks(); await watcher(); await loginTimeout();
  console.log('✓ проверка сервера: ссылка Colab, hello, техработы, старый сервер, таймауты, отмена, 10 секунд и авторизация');
})().catch(e => { console.error(e); process.exitCode = 1; });
