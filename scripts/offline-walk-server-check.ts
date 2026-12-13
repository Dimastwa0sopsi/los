import { strict as assert } from 'node:assert';
import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { spawn } from 'node:child_process';
import { probeGameServer } from '../src/game/serverAvailability';
import { NetClient } from '../src/game/net';
import { newState } from '../src/game/state';
import { MemoryStorage } from './memory-storage';
const WS = require('ws');
Object.assign(globalThis, { WebSocket: WS, window: globalThis, localStorage: new MemoryStorage() });

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'los-walk-server-'));
  cpSync(join(process.cwd(), 'server'), dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"type":"commonjs"}');
  const port = 23000 + Math.floor(Math.random() * 20000);
  const url = `ws://127.0.0.1:${port}`, http = `http://127.0.0.1:${port}`;
  const token = 'walk-test-admin-token';
  // Optional override lets the same wire test run against the exact native
  // dependencies installed for the Colab Node version.
  const nodePath = [process.env.LOS_TEST_NODE_MODULES, join(process.cwd(), 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(delimiter);
  const proc = spawn(process.execPath, [join(dir, 'server.js')], { env: { ...process.env, NODE_PATH: nodePath, PORT: String(port), DB_FILE: join(dir, 'test.db'), ADMIN_TOKEN: token, GH_TOKEN: '' } });
  const exit = new Promise<void>(resolve => proc.once('exit', () => resolve()));
  const clients: NetClient[] = [];
  let log = '';
  proc.stdout.on('data', data => { log += data; });
  proc.stderr.on('data', data => { log += data; });
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    const res = await fetch(`${http}/admin/action`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-token': token }, body: JSON.stringify({ action, ...extra }) });
    const result = await res.json() as { ok: boolean; error?: string };
    assert(result.ok, `${action}: ${result.error}`);
  };
  const login = (mode: 'login' | 'register', password: string) => {
    const client = new NetClient('walktester', 'f', url, { mode, password }); clients.push(client);
    const result = new Promise<{ ok: true; state: unknown } | { ok: false; text: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('login timeout: ' + log)), 9000);
      client.onLogin = (_p, _first, state) => { clearTimeout(timer); resolve({ ok: true, state }); };
      client.onError = text => { clearTimeout(timer); resolve({ ok: false, text }); };
      client.onServerDown = () => { clearTimeout(timer); reject(Error('unexpected server down')); };
    });
    client.connect(); return { client, result };
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('server startup timeout: ' + log)), 10_000);
      const onData = () => { if (log.includes('Los-Gorod server on')) { clearTimeout(timer); proc.stdout.off('data', onData); resolve(); } };
      proc.stdout.on('data', onData);
      proc.once('exit', () => { clearTimeout(timer); reject(Error('server exited: ' + log)); });
      onData();
    });
    assert.equal(await probeGameServer(url), 'available');
    const first = login('register', 'example-password-123');
    assert((await first.result).ok); assert(first.client.sessionReady);
    const state = newState('m', { x: 23, z: 54, a: .5 }); state.money = 43210; state.customized = true;
    const socket = (first.client as any).ws;
    const saved = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('account save timeout')), 5000);
      const handler = (raw: any) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'account_saved') { clearTimeout(timer); socket.off('message', handler); assert(msg.ok); resolve(); }
      };
      socket.on('message', handler);
    });
    first.client.saveAccount(state); await saved; first.client.close();

    await act('maintenance_on');
    assert.equal(await probeGameServer(url), 'maintenance');
    const during = login('login', 'example-password-123');
    const refused = await during.result; assert(!refused.ok && /техобслуживании/i.test(refused.text));
    assert(!during.client.sessionReady, 'hello во время техработ не означает вход'); during.client.close();
    await act('maintenance_off'); assert.equal(await probeGameServer(url), 'available');

    const wrong = login('login', 'wrong-password-123'); const bad = await wrong.result;
    assert(!bad.ok && /неверный/i.test(bad.text)); assert(!wrong.client.sessionReady); wrong.client.close();
    await act('ban', { name: 'walktester', reason: 'тестовый бан' });
    const banned = login('login', 'example-password-123'); const rejected = await banned.result;
    assert(!rejected.ok && /бан|забан/i.test(rejected.text)); assert(!banned.client.sessionReady); banned.client.close();
    await act('unban', { name: 'walktester' });
    const back = login('login', 'example-password-123'); const accepted = await back.result;
    assert(accepted.ok && back.client.sessionReady);
    assert.deepEqual(accepted.state, state, 'возвращён серверный снимок, а не временное состояние прогулки');
    back.client.close();
    proc.kill('SIGTERM'); await exit;
    assert.equal(await probeGameServer(url, undefined, 1000), 'offline');
    console.log('✓ реальный сервер: техработы, неверный пароль, бан, возврат серверного сохранения и отключение');
  } finally {
    for (const client of clients) client.close();
    if (proc.exitCode === null && proc.signalCode === null) { proc.kill('SIGTERM'); await exit; }
    rmSync(dir, { recursive: true, force: true });
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
