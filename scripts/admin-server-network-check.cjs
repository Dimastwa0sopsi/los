'use strict';
// Real disposable server, SQLite and WebSocket clients. No production config,
// network tunnel or Drive is used. The panel's row IDs protect both targets.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const Database = require('better-sqlite3');

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer(); server.once('error', reject);
  server.listen(0, '127.0.0.1', () => { const p = server.address().port; server.close(() => resolve(p)); });
});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function client(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`), messages = [];
  const wait = (predicate, from = 0) => new Promise((resolve, reject) => {
    const found = messages.slice(from).find(predicate);
    if (found) return resolve(found);
    const timer = setTimeout(() => { ws.off('message', listener); reject(Error('WebSocket message timeout')); }, 8000);
    function listener() {
      const match = messages.slice(from).find(predicate);
      if (match) { clearTimeout(timer); ws.off('message', listener); resolve(match); }
    }
    ws.on('message', listener);
  });
  ws.on('message', raw => { try { messages.push(JSON.parse(String(raw))); } catch {} });
  return { ws, messages, wait, send: data => ws.send(JSON.stringify(data)) };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'los-admin-check-'));
  const serverDir = path.join(dir, 'server');
  fs.cpSync(path.join(process.cwd(), 'server'), serverDir, { recursive: true });
  fs.writeFileSync(path.join(serverDir, 'package.json'), '{"type":"commonjs"}');
  const port = await freePort(), db = path.join(dir, 'game.db'), token = 'local-admin-test-token';
  const env = { PATH: process.env.PATH, HOME: dir, LANG: 'C.UTF-8',
    NODE_PATH: [path.join(process.cwd(), 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
    PORT: String(port), DB_FILE: db, ADMIN_TOKEN: token, LOS_TEST_MODE: '1', GAME_SITE: 'http://127.0.0.1/play' };
  const proc = spawn(process.execPath, [path.join(serverDir, 'server.js')], { cwd: dir, env });
  const clients = []; let log = '';
  proc.stdout.on('data', d => { log += String(d); });
  proc.stderr.on('data', d => { log += String(d); });
  const base = `http://127.0.0.1:${port}`, headers = { 'x-admin-token': token, 'content-type': 'application/json' };
  async function admin(action, name, extra = {}) {
    return (await fetch(base + '/admin/action', { method: 'POST', headers, body: JSON.stringify({ action, name, ...extra }) })).json();
  }
  async function state() { return (await fetch(base + '/admin/state', { headers })).json(); }
  async function waitFor(condition, message) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) { const value = await condition(); if (value) return value; await delay(30); }
    throw Error(message);
  }
  async function register(name) {
    const c = client(port); clients.push(c);
    await c.wait(m => m.type === 'hello');
    c.send({ type: 'login', mode: 'register', name, password: 'local-secure-password', gender: 'm' });
    c.login = await c.wait(m => m.type === 'login_success');
    return c;
  }
  const id = c => c.login.player.id;
  async function expectAdm(c, action, act, extra = {}) {
    const from = c.messages.length;
    const result = await admin(action, c.login.player.name, { playerId: id(c), ...extra });
    assert.equal(result.ok, true, JSON.stringify(result));
    return c.wait(m => m.type === 'adm' && m.act === act, from);
  }
  try {
    await waitFor(async () => { try { return (await fetch(base + '/version')).ok; } catch { return false; } }, 'server failed: ' + log);
    assert.equal((await fetch(base + '/admin/state')).status, 403);
    const a = await register('AdminA'), b = await register('AdminB'), c = await register('AdminC');
    const initial = await state();
    assert.deepEqual(initial.limits, { maxMoney: 2147483647, maxMoneyGive: 100000000, maxItemCount: 200 });
    const items = (await (await fetch(base + '/admin/items', { headers })).json()).items;
    assert.equal(new Set(items.map(x => x.id)).size, items.length, 'catalogue IDs must be unique');
    assert(['bread','ammo','camp_kit','flashlight','mask','coal','pickaxe','hardhat','speaker_10'].every(x => items.some(i => i.id === x)));

    // The custom action updates the real DB and the exact connected player.
    let packet = await expectAdm(a, 'money_give', 'money', { amount: 1, mode: 'add' });
    assert.equal(packet.money, 20001);
    packet = await expectAdm(a, 'money_give', 'money', { amount: 100000000, mode: 'add' });
    assert.equal(packet.money, 100020001);
    const baseline = (await state()).players.find(p => p.name === 'AdminA').money;
    let from = a.messages.length;
    for (const amount of [0, -1, 100000001, 1.5, 'x', null, true, ' ']) {
      const r = await admin('money_give', 'AdminA', { playerId: id(a), amount, mode: 'add' });
      assert.equal(r.ok, false, `invalid money ${JSON.stringify(amount)}`);
    }
    assert.equal((await state()).players.find(p => p.name === 'AdminA').money, baseline);
    await delay(100);
    assert(!a.messages.slice(from).some(m => m.type === 'adm' && m.act === 'money'));
    assert.equal((await admin('money_give', 'AdminA', { playerId: id(a) + 999, amount: 1 })).ok, false);
    assert.equal((await admin('money_give', 'Missing', { amount: 1 })).ok, false);
    // Balance overflow is checked separately from the per-operation cap.
    const external = new Database(db); external.prepare('UPDATE players SET money=? WHERE name=?').run(2147483645, 'AdminA'); external.close();
    assert.equal((await admin('money_give', 'AdminA', { playerId: id(a), amount: 3 })).ok, false);
    assert.equal((await state()).players.find(p => p.name === 'AdminA').money, 2147483645);
    console.log('✓ реальный сервер: деньги 1 и 100 млн, некорректные суммы, переполнение и проверка ID');

    for (const qty of [1, 200]) {
      const msg = await expectAdm(a, 'item_give', 'item', { item: 'bread', qty });
      assert.equal(msg.item, 'bread'); assert.equal(msg.qty, qty); assert.equal(msg.mode, 'give');
    }
    from = a.messages.length;
    for (const qty of [0, -1, 201, 1.5, null, true, ' ', 'bad']) {
      assert.equal((await admin('item_give', 'AdminA', { playerId: id(a), item: 'bread', qty })).ok, false);
      assert.equal((await admin('item_give_all', 'AdminA', { item: 'bread', qty })).ok, false);
    }
    assert.equal((await admin('item_give', 'AdminA', { playerId: id(a), item: 'missing', qty: 1 })).ok, false);
    await delay(100);
    assert(!a.messages.slice(from).some(m => m.type === 'adm' && m.act === 'item'));
    console.log('✓ реальные WebSocket-команды: предметы 1 и 200; неверные количества не зажимаются и не отправляются');

    // Additional actual WebSocket checks for the new Colab controls.
    const coord = await expectAdm(a, 'tp', 'tp', { x: 516, z: 492 });
    assert.equal(coord.x, 516); assert.equal(coord.z, 492);
    const hospital = await expectAdm(a, 'tp_hospital', 'tp');
    assert(Number.isFinite(hospital.x) && Number.isFinite(hospital.z));
    const taken = await expectAdm(a, 'item_take', 'item', { item: 'bread', qty: 1 });
    assert.equal(taken.mode, 'take'); assert.equal(taken.item, 'bread');
    console.log('✓ actual teleport coordinates, hospital and item removal packets');

    // Move the target over its own authenticated socket, then teleport A.
    b.send({ type: 'move', x: -210, z: 480, rot: 0 });
    await waitFor(async () => (await state()).players.some(p => p.name === 'AdminB' && p.pos_x === -210 && p.pos_z === 480), 'target position did not update');
    assert.equal((await admin('tp_player', 'AdminA', { playerId: id(a), target: 'AdminA', targetId: id(a) })).ok, false);
    assert.equal((await admin('tp_player', 'AdminA', { playerId: id(a), target: 'AdminB', targetId: id(b) + 1 })).ok, false);
    const tp = await expectAdm(a, 'tp_player', 'tp', { target: 'AdminB', targetId: id(b) });
    assert.equal(tp.x, -210); assert.equal(tp.z, 480);
    b.ws.close(); await new Promise(resolve => b.ws.once('close', resolve));
    await waitFor(async () => !(await state()).online.includes('AdminB'), 'target still online');
    from = a.messages.length;
    const offlineTarget = await admin('tp_player', 'AdminA', { playerId: id(a), target: 'AdminB', targetId: id(b) });
    assert(offlineTarget.ok && offlineTarget.message.includes('последние координаты'));
    assert.equal((await a.wait(m => m.type === 'adm' && m.act === 'tp', from)).x, -210);
    c.ws.close(); await new Promise(resolve => c.ws.once('close', resolve));
    await waitFor(async () => !(await state()).online.includes('AdminC'), 'source still online');
    assert.equal((await admin('tp_player', 'AdminC', { playerId: id(c), target: 'AdminA', targetId: id(a) })).ok, false);
    assert.equal((await admin('tp_spawn', 'AdminC', { playerId: id(c) })).ok, false);
    assert.equal((await admin('item_give', 'AdminC', { playerId: id(c), item: 'bread', qty: 1 })).ok, false);
    assert.equal((await admin('player_heal', 'AdminC', { playerId: id(c) })).ok, false);
    assert((await admin('money_give', 'AdminC', { playerId: id(c), amount: 100000000 })).ok);
    assert.equal((await state()).players.find(p => p.name === 'AdminC').money, 100020000);
    // A freeze set while offline must be delivered after the next login; it is
    // intentionally a runtime flag, not permanent punishment across restarts.
    assert((await admin('player_freeze', 'AdminC', { playerId: id(c) })).ok);
    const rejoined = client(port); clients.push(rejoined);
    await rejoined.wait(m => m.type === 'hello');
    rejoined.send({type:'login',mode:'login',name:'AdminC',password:'local-secure-password'});
    rejoined.login = await rejoined.wait(m => m.type === 'login_success');
    assert.equal((await rejoined.wait(m => m.type === 'adm' && m.act === 'freeze')).act, 'freeze');
    assert.equal((await expectAdm(rejoined, 'player_unfreeze', 'unfreeze')).act, 'unfreeze');
    console.log('✓ телепорт: оба ID, онлайн-источник и офлайн-цель; деньги и заморозка офлайн применяются при входе');

    for (const [action, act] of [['player_heal','heal'], ['player_feed','feed'], ['player_starve','starve'], ['player_kill','kill'], ['player_respawn','respawn']]) {
      from = a.messages.length;
      const result = await admin(action, 'AdminA', { playerId: id(a) });
      assert(result.ok && /команда.*отправлена игре/.test(result.message), 'success describes sending, not acknowledgement');
      assert.equal((await a.wait(m => m.type === 'adm' && m.act === act, from)).act, act);
    }
    assert((await admin('mute', 'AdminA', { playerId: id(a), minutes: 30 })).ok);
    assert((await state()).players.find(p => p.name === 'AdminA').muted);
    assert((await admin('unmute', 'AdminA', { playerId: id(a) })).ok);
    assert((await admin('warn', 'AdminA', { playerId: id(a), minutes: 30 })).ok);
    assert.equal((await state()).players.find(p => p.name === 'AdminA').warns, 1);
    assert((await admin('warns_clear', 'AdminA', { playerId: id(a) })).ok);
    assert.equal((await state()).players.find(p => p.name === 'AdminA').warns, 0);
    assert((await admin('kick', 'AdminA', { playerId: id(a) })).ok);
    await waitFor(async () => !(await state()).online.includes('AdminA'), 'kick failed');
    assert((await admin('ban', 'AdminA', { playerId: id(a), minutes: 30, reason: 'test' })).ok);
    assert((await state()).players.find(p => p.name === 'AdminA').banned);
    assert((await admin('unban', 'AdminA', { playerId: id(a) })).ok);
    const journal = await (await fetch(base + '/admin/log', { headers })).json();
    assert(journal.log.some(row => row.text.includes('AdminA')) && log.includes('[login] AdminA') && log.includes('[admin]'));
    console.log('✓ лечение/еда/голод/убийство: настоящие команды; мут, варн, кик, бан и серверный журнал');

    // The panel's new server-wide controls use existing APIs, do not need a
    // selected player, and are checked against real sockets and a WAL database.
    const announcedFrom = rejoined.messages.length;
    assert((await admin('announce', undefined, {text:'Проверка объявления'})).ok);
    assert((await rejoined.wait(m => m.type === 'chat' && m.text?.includes('Проверка объявления'), announcedFrom)).name === 'СИСТЕМА');
    assert((await admin('maintenance_on')).ok);
    assert.equal((await state()).server.maintenance, true);
    assert((await state()).online.includes('AdminC'), 'existing player must remain connected');
    const blocked = client(port); clients.push(blocked); await blocked.wait(m => m.type === 'hello');
    blocked.send({type:'login',mode:'login',name:'AdminB',password:'local-secure-password'});
    assert.equal((await blocked.wait(m => m.type === 'error' && m.code === 'maintenance')).code, 'maintenance');
    assert((await admin('maintenance_off')).ok);
    assert.equal((await state()).server.maintenance, false);
    blocked.send({type:'login',mode:'login',name:'AdminB',password:'local-secure-password'});
    assert.equal((await blocked.wait(m => m.type === 'login_success')).player.name, 'AdminB');
    assert(fs.existsSync(db + '-wal'), 'the live disposable database should use WAL');
    const beforeBackups = fs.readdirSync(dir).filter(name => name.startsWith('game.db.bak-'));
    assert((await admin('backup')).ok);
    const newBackups = fs.readdirSync(dir).filter(name => name.startsWith('game.db.bak-') && !beforeBackups.includes(name));
    assert.equal(newBackups.length, 1);
    const copy = new Database(path.join(dir, newBackups[0]), {readonly:true});
    try {
      assert.deepEqual(copy.pragma('integrity_check'), [{integrity_check:'ok'}]);
      assert.equal(copy.prepare('SELECT money FROM players WHERE name=?').get('AdminC').money, 100020000);
      assert(copy.prepare('SELECT COUNT(*) n FROM chat_log WHERE text LIKE ?').get('%Проверка объявления%').n > 0);
    } finally { copy.close(); }
    console.log('✓ без выбора игрока: объявление, новые входы при техработах и проверенный WAL-снимок временной базы');
  } finally {
    for (const c of clients) c.ws.terminate();
    if (proc.exitCode === null && proc.signalCode === null) {
      const stopped = new Promise(resolve => proc.once('exit', resolve)); proc.kill(); await stopped;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
