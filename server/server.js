// Сервер «Лос-Города»: WebSocket + SQLite (better-sqlite3), база лежит на Google Drive.
// Протокол игры: login / login_success / move / players_list / chat / error, плюс номера машин.
// Управление — не в игре, а через HTTP-панель из ячейки Colab (/admin): деньги, бан, кик, телепорт.
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const WebSocket = require('ws');
const Database = require('better-sqlite3');

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || crypto.randomBytes(9).toString('hex');
// Explicit provisioning only: the operator verifies the owner's existing row
// in Colab and supplies its immutable ID. A display nickname can never grant
// privileges, and a fresh registration of the same name grants nothing.
const gameAdminRaw=String(process.env.LOS_GAME_ADMIN_PLAYER_ID || '');
const GAME_ADMIN_PLAYER_ID=/^[1-9]\d{0,14}$/.test(gameAdminRaw) && Number.isSafeInteger(Number(gameAdminRaw)) ? Number(gameAdminRaw) : 0;
// A random, non-secret instance marker lets the Colab launcher verify that a
// public tunnel reaches this exact process, not another server with the same build.
const RUNTIME_ID = /^[a-f0-9]{32}$/.test(process.env.LOS_RUNTIME_ID || '') ? process.env.LOS_RUNTIME_ID : '';
// Привязка ника к устройству. 0 (по умолчанию) — новый браузер просто забирает ник обратно,
// иначе после чистки localStorage игрок навсегда терял вход. 1 — строго, как раньше.
const STRICT_DEVICE = process.env.STRICT_DEVICE === '1';
// Постоянная ссылка на игру: сайт не меняется никогда, а адрес туннеля сервер
// сам публикует в server/live.json репозитория — клиент читает его при запуске.
const GAME_SITE = process.env.GAME_SITE || 'https://dimastwa0sopsi.github.io/los/';
const GH_TOKEN = String(process.env.GH_TOKEN || '').trim();
const GH_REPO = String(process.env.GH_REPO || 'Dimastwa0sopsi/los').trim();
const GH_BRANCH = String(process.env.GH_BRANCH || 'main').trim();
const LIVE_PATH = 'server/live.json';
// An explicitly enabled Colab test serves only its own single-file build.
// It must never publish a test tunnel to the production site/branch.
const TEST_CLIENT_HTML = process.env.LOS_TEST_CLIENT_HTML || '';
const TEST_MODE = process.env.LOS_TEST_MODE === '1';
// отпечаток кода: ячейка Colab сверяет его с файлом на Диске и понимает,
// что на порту висит старый процесс (после обновления сервера он перезапускается сам)
const { checkText: checkAdText, checkChat } = require('./moderation.cjs');
const { createAdsStore, AD_TTL } = require('./ads.cjs');
const { createNoticeStore, validBoard } = require('./notices.cjs');
const { createAccountStore, normalizeLogin } = require('./account-store.cjs');
const { createNicknames } = require('./profile-nicknames.cjs');
const { createBankStore } = require('./bank-store.cjs');
// The optional player-delivery lab is loaded only when explicitly enabled.
// A disabled lab must not add a startup dependency to the existing server.
let CourierError = class extends Error { constructor(message) { super(message); this.code='courier_conflict'; } };
const { readKioskOwners } = require('./business-owners.cjs');
const { createRadioRegistry } = require('./radio-sync.cjs');
const { hamsterSpawn } = require('./hamster-spawn.cjs');
const { createHamsterWorld } = require('./hamster-world.cjs');
const { createOfflineVehicles } = require('./offline-vehicles.cjs');
const { cleanVehicleStateMessage } = require('./vehicle-side-text.cjs');
const radioRegistry = createRadioRegistry();

const BUILD = (() => {
  try { return crypto.createHash('sha1').update(fs.readFileSync(__filename)).digest('hex').slice(0, 12); }
  catch { return 'dev'; }
})();
/** версия протокола сервера: клиент показывает её в диагностике */
const SERVER_VERSION = '0.6.3';
const db = new Database(process.env.DB_FILE || 'game.db');
db.pragma('journal_mode = WAL');
// база лежит на Google Drive: записи бывают медленными — ждём блокировку, а не падаем
db.pragma('busy_timeout = 8000');
db.pragma('synchronous = NORMAL');
let hamsterWorld=null;
try { hamsterWorld=createHamsterWorld(hamsterSpawn(),db); }
catch (e) { console.error('[hamster] shared state disabled:',e.message); }
const accounts = createAccountStore(db);
// Только просмотр лотов; денежные операции пока не подключены к сети.
let kioskOwnersCache = null, kioskOwnersAt = 0;
const attempts = new Map();
let authJobs = 0;
function allowLogin(name) {
  const key = normalizeLogin(name).slice(0, 64), now = Date.now();
  const recent = (attempts.get(key) || []).filter(t => now - t < 60000);
  if (recent.length >= 10) return false;
  if (!attempts.has(key) && attempts.size >= 5000) { for (const [k, v] of attempts) if (now - v[v.length - 1] >= 60000) attempts.delete(k); if (attempts.size >= 5000) return false; }
  recent.push(now); attempts.set(key, recent);
  if (attempts.size > 5000) for (const [k, v] of attempts) if (now - v[v.length - 1] >= 60000) attempts.delete(k);
  return true;
}

db.exec(`
  CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    gender TEXT NOT NULL DEFAULT 'm',
    money INTEGER NOT NULL DEFAULT 20000,
    cash_epoch INTEGER NOT NULL DEFAULT 0,
    car_id TEXT NOT NULL DEFAULT 'lada',
    car_number TEXT NOT NULL DEFAULT '',
    house_id TEXT NOT NULL DEFAULT '',
    pos_x REAL NOT NULL DEFAULT 516,
    pos_z REAL NOT NULL DEFAULT 491.5,
    pos_rot REAL NOT NULL DEFAULT 0,
    is_admin INTEGER NOT NULL DEFAULT 0,
    token TEXT NOT NULL DEFAULT '',
    banned INTEGER NOT NULL DEFAULT 0,
    ban_reason TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS chat_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, text TEXT, t INTEGER
  );
`);

// Never erase an existing player table when an old database lacks this marker.
// In particular, a restored backup may predate it while still holding real data.
// The marker also prevents an older server from running its destructive migration
// if this database is later reopened by that server.
db.exec('CREATE TABLE IF NOT EXISTS schema_flags (name TEXT PRIMARY KEY)');
db.prepare('INSERT OR IGNORE INTO schema_flags (name) VALUES (?)').run('accounts_v1');

// Admin cash changes advance an epoch so a delayed client snapshot cannot
// silently overwrite them. The counter survives restarts and works even when
// the account has no snapshot yet.
try { db.exec('ALTER TABLE players ADD COLUMN cash_epoch INTEGER NOT NULL DEFAULT 0'); }
catch (e) { if (!String(e.message).includes('duplicate column')) throw e; }
// миграция старых баз: добавляем колонку токена устройства
try { db.exec("ALTER TABLE players ADD COLUMN token TEXT NOT NULL DEFAULT ''"); } catch { /* колонка уже есть */ }
// новые поля для панели из 100 кнопок: предупреждения и запрет чата
try { db.exec('ALTER TABLE players ADD COLUMN warns INTEGER NOT NULL DEFAULT 0'); } catch { /* */ }
try { db.exec('ALTER TABLE players ADD COLUMN muted INTEGER NOT NULL DEFAULT 0'); } catch { /* */ }
try { db.exec('ALTER TABLE players ADD COLUMN muted_until INTEGER NOT NULL DEFAULT 0'); } catch { /* */ }
try { db.exec('ALTER TABLE players ADD COLUMN banned_until INTEGER NOT NULL DEFAULT 0'); } catch { /* */ }
db.exec('CREATE TABLE IF NOT EXISTS timed_warns (id INTEGER PRIMARY KEY, name TEXT NOT NULL, expires INTEGER NOT NULL)');
// последний присланный инвентарь: панель показывает его и у офлайн-игроков
try { db.exec("ALTER TABLE players ADD COLUMN inventory TEXT NOT NULL DEFAULT ''"); } catch { /* */ }

const q = {
  byName: db.prepare('SELECT * FROM players WHERE name = ?'),
  byId: db.prepare('SELECT * FROM players WHERE id = ?'),
  byLoginKey: db.prepare('SELECT p.id FROM accounts a JOIN players p ON p.name = a.display_name WHERE a.login_key = ?'),
  names: db.prepare('SELECT name FROM players'),
  create: db.prepare('INSERT INTO players (name, gender, updated_at) VALUES (?, ?, ?)'),
  move: db.prepare('UPDATE players SET pos_x = ?, pos_z = ?, pos_rot = ?, updated_at = ? WHERE id = ?'),
  log: db.prepare('INSERT INTO chat_log (name, text, t) VALUES (?, ?, ?)'),
  all: db.prepare(`SELECT id, name, gender, money, car_id, car_number, house_id,
    pos_x, pos_z, pos_rot, banned, ban_reason, warns, muted, muted_until, banned_until, updated_at FROM players ORDER BY updated_at DESC`),
  money: db.prepare('UPDATE players SET money = ? WHERE name = ?'),
  adminMoney: db.prepare('UPDATE players SET money = ?, cash_epoch = cash_epoch + 1 WHERE name = ?'),
  ban: db.prepare('UPDATE players SET banned = 1, ban_reason = ? WHERE name = ?'),
  unban: db.prepare('UPDATE players SET banned = 0, banned_until = 0, ban_reason = \'\' WHERE name = ?'),
  car: db.prepare('UPDATE players SET car_id = ?, car_number = ? WHERE name = ?'),
  pos: db.prepare('UPDATE players SET pos_x = ?, pos_z = ?, updated_at = ? WHERE name = ?'),
  del: db.prepare('DELETE FROM players WHERE name = ?'),
  token: db.prepare('UPDATE players SET token = ? WHERE name = ?'),
  clearChat: db.prepare('DELETE FROM chat_log'),
  chatTail: db.prepare("SELECT name, text, t FROM chat_log WHERE text NOT LIKE '§%' ORDER BY id DESC LIMIT 40"),
  warn: db.prepare('UPDATE players SET warns = ? WHERE name = ?'),
  muted: db.prepare('UPDATE players SET muted = ? WHERE name = ?'),
  house: db.prepare('UPDATE players SET house_id = ? WHERE name = ?'),
  inv: db.prepare('UPDATE players SET inventory = ? WHERE name = ?'),
};
const nicknames=createNicknames(db);
let bank=null;
try { bank=createBankStore(db,accounts,nicknames.canonical); }
catch(e) { console.error('[bank] ledger disabled:',e.message); }
let offlineVehicles=null;
try { offlineVehicles=createOfflineVehicles(db);offlineVehicles.load(); }
catch(e) { console.error('[vehicles] offline visuals disabled:',e.message); }

/* ---------- рекламные щиты: объявления общие для всех игроков ---------- */
db.exec(`CREATE TABLE IF NOT EXISTS ads (
  id TEXT PRIMARY KEY, text TEXT NOT NULL, tag TEXT NOT NULL DEFAULT 'biz',
  who TEXT NOT NULL DEFAULT '', until INTEGER NOT NULL, created INTEGER NOT NULL DEFAULT 0
)`);
/** какие щиты существуют в мире: id → цена часа (совпадает с worldgen) */
const BILLBOARDS = {};
for (let i = 1; i <= 6; i++) BILLBOARDS['city' + i] = { kind: 'city', price: 400 };
for (let i = 1; i <= 7; i++) BILLBOARDS['road' + i] = { kind: 'road', price: 700 };

const qAds = {
  list: db.prepare('SELECT id, text, tag, who, until FROM ads WHERE until > ?'),
  one: db.prepare('SELECT id, text, tag, who, until FROM ads WHERE id = ?'),
  put: db.prepare('INSERT INTO ads (id, text, tag, who, until, created) VALUES (?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET text = excluded.text, tag = excluded.tag, who = excluded.who, ' +
    'until = excluded.until, created = excluded.created'),
  del: db.prepare('DELETE FROM ads WHERE id = ?'),
  prune: db.prepare('DELETE FROM ads WHERE until <= ?'),
  byWho: db.prepare('SELECT COUNT(*) c FROM ads WHERE who = ? AND until > ?'),
  clear: db.prepare('DELETE FROM ads'),
};
const pushAds = () => broadcast({ type: 'ads', ads: adsMap() });
const adStore = createAdsStore({
  boards: BILLBOARDS,
  checkText: checkAdText,
  onPush: () => pushAds(),
  onLog: (line) => adminLog(line),
  store: {
    list: (t) => qAds.list.all(t),
    get: (id) => qAds.one.get(id),
    put: (r) => qAds.put.run(r.id, r.text, r.tag, r.who, r.until, r.created),
    del: (id) => qAds.del.run(id),
    countByWho: (who, t) => qAds.byWho.get(who, t).c,
    clearAll: () => qAds.clear.run(),
  },
});
/** активные объявления в виде объекта: id → { text, tag, who, until } */
const adsMap = () => {
  qAds.prune.run(Date.now());
  const map=adStore.map();
  for (const value of Object.values(map)) value.who=nicknames.displayCanonical(value.who);
  return map;
};
const buyAd = (name, id, text, tag) => adStore.buy(name, id, text, tag);
const dropAd = (name, id) => adStore.drop(name, id);
setInterval(() => { try { qAds.prune.run(Date.now()); } catch { /* база занята */ } }, 60_000).unref?.();

// Separate, free interior notice boards; no changes to outdoor advertising.
let notices = null;
try { notices = createNoticeStore(db, { checkText: checkAdText }); }
catch (e) { console.error('[notices] disabled:', e.message); }
setInterval(() => { try { notices?.prune(); } catch { /* retry later */ } }, 60_000).unref?.();

/* ---------- настройки панели (живут в базе, переживают перезапуск) ---------- */
db.exec('CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)');
const settingsGet = (k, def) => { try { const r = db.prepare('SELECT v FROM settings WHERE k = ?').get(k); return r ? r.v : def; } catch { return def; } };
const settingsSet = (k, v) => { try { db.prepare('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v)); } catch { /* */ } };

/** настройки выдачи денег: сколько по умолчанию, потолок за операцию, писать ли в журнал */
function moneyCfg() {
  return {
    amount: Math.max(0, Math.min(100_000_000, Math.round(Number(settingsGet('money_amount', '5000')) || 0))),
    cap: Math.max(1000, Math.min(2_147_483_647, Math.round(Number(settingsGet('money_cap', '1000000')) || 0))),
    step: Math.max(0, Math.min(1_000_000, Math.round(Number(settingsGet('money_step', '1000')) || 0))),
    allowNegative: settingsGet('money_negative', '0') === '1',
    strict: settingsGet('money_strict', '1') === '1',
  };
}
function setMoneyCfg(cfg) {
  if (cfg.amount !== undefined) settingsSet('money_amount', Math.max(0, Math.min(100_000_000, Math.round(Number(cfg.amount) || 0))));
  if (cfg.cap !== undefined) settingsSet('money_cap', Math.max(1000, Math.min(2_147_483_647, Math.round(Number(cfg.cap) || 0))));
  if (cfg.step !== undefined) settingsSet('money_step', Math.max(0, Math.min(1_000_000, Math.round(Number(cfg.step) || 0))));
  if (cfg.allowNegative !== undefined) settingsSet('money_negative', cfg.allowNegative ? '1' : '0');
  if (cfg.strict !== undefined) settingsSet('money_strict', cfg.strict ? '1' : '0');
  return moneyCfg();
}

/* ---------- журнал действий панели (последние 200) ---------- */
const ADMIN_LOG = [];
function adminLog(text) {
  ADMIN_LOG.push({ t: Date.now(), text: String(text).slice(0, 240) });
  if (ADMIN_LOG.length > 200) ADMIN_LOG.shift();
  console.log('[admin]', text);
}

const active = new Map(); // id → { ws, row }
const send = (ws, obj) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); };

function playersList() {
  return [...active.values()].map(({ row }) => ({
    id: row.id, name: nicknames.display(row.id,row.name), gender: row.gender, money: row.money,
    x: row.pos_x, z: row.pos_z, rot: row.pos_rot,
    number: row.car_number || '',
  }));
}
const broadcast = (obj) => { const s = JSON.stringify(obj); wss.clients.forEach((c) => { if (c.readyState === WebSocket.OPEN) c.send(s); }); };
// players_list нужен для мини-карты и входа/выхода. Раньше он уходил всем на каждое move
// (15 раз в секунду на игрока) — теперь не чаще 4 раз в секунду, но важные изменения шлём сразу.
let playersT = 0; let playersTimer = null;
// A watch never moves the administrator's real avatar. Only the watched
// client's view is masked, so the target receives neither a notification nor
// the observer's nearby avatar. A short lease fails closed after disconnects.
function watchDecoy(ws, viewerId) {
  const watch=ws.gameWatch;
  if (!watch || watch.targetId!==viewerId || watch.until<=Date.now()) return null;
  const target=active.get(viewerId), pos=target?.ws.courierPos || {x:target?.row.pos_x || 0,z:target?.row.pos_z || 0};
  return [{x:-1000,z:-500},{x:1700,z:-500},{x:-1000,z:1800},{x:1700,z:1800}]
    .sort((a,b)=>(b.x-pos.x)**2+(b.z-pos.z)**2-((a.x-pos.x)**2+(a.z-pos.z)**2))[0];
}
function decoyState(row, pos) {
  return '§LG'+JSON.stringify({x:pos.x,y:0,z:pos.z,a:0,s:0,v:'',c:'',seat:0,i:'',p:'idle',n:nicknames.display(row.id,row.name),pv:[],pp:[],vp:[],tr:[],ls:[],pr:[]});
}
function broadcastPlayerChat(row,text) {
  const name=nicknames.display(row.id,row.name), actor=active.get(row.id)?.ws;
  let gift=null, giftTarget=0;
  if (text.startsWith('§LGT')) {
    try {
      const payload=JSON.parse(text.slice(4));
      if (payload && typeof payload==='object' && !Array.isArray(payload) && typeof payload.nick==='string' && payload.nick.length<=64) {
        const login=nicknames.canonical(payload.nick), target=login && q.byLoginKey.get(normalizeLogin(login));
        if (target) { gift=payload; giftTarget=target.id; }
      }
    } catch { /* retain the existing relay behavior for malformed messages */ }
  }
  for (const peer of wss.clients) {
    if (peer.readyState!==WebSocket.OPEN) continue;
    if (giftTarget) {
      // A recognised recipient is the only client which should apply a gift.
      // Current clients block sending while watching, before spending anything.
      // A delayed release or an older/custom client can still send one: never
      // silently drop it because of the camera mask. This packet contains no
      // watch status or position, only the deliberately addressed transfer.
      if (peer.playerId!==giftTarget) continue;
      // Old clients compare against their exact login spelling. Translate only
      // on the recipient's socket, never disclose it to other players.
      const delivered=typeof peer.giftLogin==='string'
        ? '§LGT'+JSON.stringify({...gift,nick:peer.giftLogin}) : text;
      send(peer,{type:'chat',id:row.id,name,text:delivered});
      continue;
    }
    const hidden=actor && watchDecoy(actor,peer.playerId);
    if (hidden) {
      if (text.startsWith('§LG{')) send(peer,{type:'chat',id:row.id,name,text:decoyState(row,hidden)});
      continue;
    }
    send(peer,{type:'chat',id:row.id,name,text});
  }
}
const pushPlayersNow = () => {
  playersT=Date.now(); const all=playersList();
  for (const peer of wss.clients) if (peer.readyState===WebSocket.OPEN) {
    const players=all.map(p=>{
      const actor=active.get(p.id)?.ws, hidden=actor && watchDecoy(actor,peer.playerId);
      return hidden ? {...p,x:hidden.x,z:hidden.z,rot:0} : p;
    });
    send(peer,{type:'players_list',players});
  }
};
const pushPlayers = () => {
  const now = Date.now();
  if (now - playersT > 250) { if (playersTimer) { clearTimeout(playersTimer); playersTimer = null; } pushPlayersNow(); return; }
  if (!playersTimer) playersTimer = setTimeout(() => { playersTimer = null; pushPlayersNow(); }, 250);
};
const onlineByName = (name) => [...active.values()].find(({ row }) => row.name.toLowerCase() === String(name).toLowerCase());

/* ================= HTTP: health + админ-панель для Colab ================= */
const json = (res, code, obj) => {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'content-type, x-admin-token, ngrok-skip-browser-warning',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    // ответы служебных ручек не кэшируем: диагностика должна быть свежей
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
};
const readBody = (req) => new Promise((resolve) => {
  let data = '';
  req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
  req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
});

function adminState() {
  return {
    ok: true,
    online: [...active.values()].map(({ row }) => row.name),
    players: q.all.all(),
    chat: q.chatTail.all().reverse(),
    limits: { maxMoney: 2_147_483_647, maxMoneyGive: 100_000_000, maxItemCount: 200 },
    flags: { maintenance: MAINTENANCE, globalMute: GLOBAL_MUTE, frozen: [...FROZEN] },
    money: moneyCfg(),
    log: ADMIN_LOG.slice(-60),
    groups: ADMIN_GROUPS,
    actions: ADMIN_ACTIONS,
    buttons: ADMIN_ACTIONS.length,
    items: ITEMS.length,
    itemActions: ITEM_ACTIONS.length,
    inventories: INVENTORY.size,
    // панель показывает это в шапке: без этих полей аптайм был «?», а техработы не видны
    server: {
      version: SERVER_VERSION, build: BUILD, uptime: Math.round(process.uptime()),
      maintenance: MAINTENANCE, mute: GLOBAL_MUTE, frozen: FROZEN.size,
      online: active.size, db: db.name, port: PORT, node: process.version,
    },
  };
}

// ===================== 100 КНОПОК УПРАВЛЕНИЯ СЕРВЕРОМ =====================
// Каталог отдаётся в /admin/actions, панель Colab строит по нему все кнопки.
const ADMIN_GROUPS = {
  money: '💵 Деньги', mod: '🛡 Модерация', tp: '🚀 Телепорт', car: '🚗 Транспорт',
  chat: '📢 Чат и объявления', player: '👤 Игрок', server: '🖥 Сервер', event: '🎉 События',
};
/** каталог: id, группа, подпись, нужен ли выбранный игрок, нужны ли координаты/текст */
const ADMIN_ACTIONS = [
  // ——— Деньги (14) ———
  { id: 'money_add_1k', g: 'money', t: '+1 000 $', need: true },
  { id: 'money_add_10k', g: 'money', t: '+10 000 $', need: true },
  { id: 'money_add_100k', g: 'money', t: '+100 000 $', need: true },
  { id: 'money_add_1m', g: 'money', t: '+1 000 000 $', need: true },
  { id: 'money_set_0', g: 'money', t: 'Обнулить баланс', need: true },
  { id: 'money_set_20k', g: 'money', t: 'Стартовые 20 000 $', need: true },
  { id: 'money_set_100k', g: 'money', t: 'Ровно 100 000 $', need: true },
  { id: 'money_set_1m', g: 'money', t: 'Ровно 1 000 000 $', need: true },
  { id: 'money_take_10pct', g: 'money', t: 'Налог −10 %', need: true },
  { id: 'money_all_reset', g: 'money', t: 'Всем онлайн по 20 000 $' },
  { id: 'money_give', g: 'money', t: '💵 Выдать сумму из настроек', need: true },
  { id: 'money_give_all', g: 'money', t: '💵 Выдать сумму всем онлайн' },
  { id: 'money_settings_save', g: 'money', t: '⚙️ Настройки выдачи денег' },
  { id: 'money_top', g: 'money', t: '🏆 Топ-10 по деньгам' },
  { id: 'money_sum', g: 'money', t: '💰 Всего денег в игре' },
  // ——— Модерация (18) ———
  { id: 'ban', g: 'mod', t: '🚫 Забанить', need: true, confirm: true },
  { id: 'ban_silent', g: 'mod', t: '🔇 Бан без сообщения', need: true },
  { id: 'unban', g: 'mod', t: '✅ Разбанить', need: true },
  { id: 'unban_all', g: 'mod', t: '✅ Разбанить всех', confirm: true },
  { id: 'kick', g: 'mod', t: '👢 Кикнуть', need: true },
  { id: 'kick_all', g: 'mod', t: '👢 Кикнуть всех онлайн', confirm: true },
  { id: 'warn', g: 'mod', t: '⚠️ Предупреждение', need: true },
  { id: 'warns_clear', g: 'mod', t: '🧽 Снять предупреждения', need: true },
  { id: 'warns_clear_all', g: 'mod', t: '🧽 Снять у всех' },
  { id: 'mute', g: 'mod', t: '🤐 Запретить чат', need: true },
  { id: 'unmute', g: 'mod', t: '💬 Вернуть чат', need: true },
  { id: 'mute_all', g: 'mod', t: '🤐 Глобальный мут' },
  { id: 'unmute_all', g: 'mod', t: '💬 Снять глобальный мут' },
  { id: 'unbind', g: 'mod', t: '🔓 Сбросить привязку устройства', need: true },
  { id: 'unbind_all', g: 'mod', t: '🔓 Сбросить привязки у всех', confirm: true },
  { id: 'delete', g: 'mod', t: '🗑 Удалить аккаунт', need: true, confirm: true },
  { id: 'delete_offline', g: 'mod', t: '🗑 Удалить всех офлайн', confirm: true },
  // ——— Телепорт (14) ———
  { id: 'tp', g: 'tp', t: '🚀 Телепорт по X/Z', need: true, xy: true },
  { id: 'tp_spawn', g: 'tp', t: '🏠 На спавн', need: true },
  { id: 'tp_hospital', g: 'tp', t: '🏥 Больница', need: true },
  { id: 'tp_police', g: 'tp', t: '👮 Полиция', need: true },
  { id: 'tp_cityhall', g: 'tp', t: '🏛️ Мэрия', need: true },
  { id: 'tp_bank', g: 'tp', t: '🏦 Банк', need: true },
  { id: 'tp_mall', g: 'tp', t: '🏬 ТЦ «Орбита»', need: true },
  { id: 'tp_beach', g: 'tp', t: '🏖️ Пляж', need: true },
  { id: 'tp_farm', g: 'tp', t: '🌾 Ферма', need: true },
  { id: 'tp_village_s', g: 'tp', t: '🌲 Сосновка', need: true },
  { id: 'tp_village_k', g: 'tp', t: '🌲 Кленовка', need: true },
  { id: 'tp_village_o', g: 'tp', t: '🌲 Ольховка', need: true },
  { id: 'tp_player', g: 'tp', t: '👥 К другому игроку', need: true, target: true },
  { id: 'tp_center', g: 'tp', t: '🎯 Центр города', need: true },
  { id: 'tp_field', g: 'tp', t: '🌾 В поле (ферма)', need: true },
  { id: 'tp_all_to_player', g: 'tp', t: '👥 Всех к игроку', need: false, target: true },
  // ——— Транспорт (4): только сервис, никакой выдачи машин ———
  { id: 'car_repair', g: 'car', t: '🔧 Починить машину (в которой сидит)', need: true },
  { id: 'car_number', g: 'car', t: '🔢 Задать номер', need: true, number: true },
  { id: 'car_number_random', g: 'car', t: '🎰 Случайный номер', need: true },
  { id: 'car_number_clear', g: 'car', t: '🚫 Снять номер', need: true },
  // ——— Чат (10) ———
  { id: 'announce', g: 'chat', t: '📢 Объявление', text: true },
  { id: 'announce_alert', g: 'chat', t: '🔊 Важное объявление', text: true },
  { id: 'chat_clear', g: 'chat', t: '🧹 Очистить чат' },
  { id: 'chat_tail', g: 'chat', t: '📜 Последние сообщения' },
  { id: 'chat_count', g: 'chat', t: '🔢 Сколько сообщений' },
  { id: 'dm', g: 'chat', t: '✉️ Личное сообщение', need: true, text: true },
  { id: 'dm_all', g: 'chat', t: '📨 Всем онлайн лично', text: true },
  { id: 'say_admin', g: 'chat', t: '🎙️ Написать в чат от админа', text: true },
  { id: 'chat_export', g: 'chat', t: '💾 Выгрузить чат' },
  { id: 'chat_log_clear', g: 'chat', t: '🗑 Удалить историю чата', confirm: true },
  { id: 'ads_list', g: 'chat', t: '📰 Щиты: что висит' },
  { id: 'ads_clear', g: 'chat', t: '🧹 Очистить все щиты', confirm: true },
  // ——— Игрок (12) ———
  { id: 'player_info', g: 'player', t: '📇 Карточка игрока', need: true },
  { id: 'player_heal', g: 'player', t: '❤️ Вылечить', need: true },
  { id: 'player_feed', g: 'player', t: '🍗 Накормить и напоить (+силы)', need: true },
  { id: 'player_starve', g: 'player', t: '🥵 Истощить (голод, жажда, силы)', need: true },
  { id: 'player_kill', g: 'player', t: '💀 Обнулить здоровье', need: true },
  { id: 'player_freeze', g: 'player', t: '🧊 Заморозить', need: true },
  { id: 'player_unfreeze', g: 'player', t: '🔥 Разморозить', need: true },
  { id: 'player_respawn', g: 'player', t: '♻️ Возродить на спавне', need: true },
  { id: 'player_gender_m', g: 'player', t: '👨 Пол: мужской', need: true },
  { id: 'player_gender_f', g: 'player', t: '👩 Пол: женский', need: true },
  { id: 'player_house', g: 'player', t: '🏠 Выдать дом', need: true, house: true },
  { id: 'player_house_clear', g: 'player', t: '🏚️ Забрать дом', need: true },
  // ——— Сервер (10) ———
  { id: 'server_info', g: 'server', t: '📊 Состояние сервера' },
  { id: 'online_list', g: 'server', t: '🟢 Кто в сети' },
  { id: 'db_size', g: 'server', t: '💾 Размер базы' },
  { id: 'backup', g: 'server', t: '🗄️ Сделать резервную копию' },
  { id: 'vacuum', g: 'server', t: '🧼 Оптимизировать базу' },
  { id: 'maintenance_on', g: 'server', t: '🚧 Техработы: закрыть вход', confirm: true },
  { id: 'maintenance_off', g: 'server', t: '🔓 Открыть вход' },
  { id: 'stats_money', g: 'server', t: '📈 Статистика денег' },
  { id: 'stats_cars', g: 'server', t: '🚘 Статистика машин' },
  // ——— События (8) ———
  { id: 'event_party', g: 'event', t: '🎉 Вечеринка у мэрии', confirm: true },
  { id: 'event_reward', g: 'event', t: '🎁 Награда всем +25 000 $', confirm: true },
  { id: 'event_heal_all', g: 'event', t: '❤️‍🩹 Вылечить всех онлайн' },
  { id: 'event_spawn_all', g: 'event', t: '🏠 Всех на спавн' },
  { id: 'event_race', g: 'event', t: '🏁 Объявить гонку' },
  { id: 'event_warning', g: 'event', t: '⚠️ Объявить техработы' },
  { id: 'event_ping', g: 'event', t: '📡 Проверка связи у всех' },
  { id: 'event_reset_world', g: 'event', t: '🌍 Мягкий рестарт мира', confirm: true },
];

// ===================== 🎁 ПРЕДМЕТЫ: каталог и выдача из Colab =====================
// Инвентарь живёт на клиенте (localStorage), сервер его только запоминает:
// игрок присылает снимок раз в несколько секунд, панель показывает его и может
// выдать/забрать предметы — команда уходит клиенту, а он уже меняет инвентарь.
const ITEM_GROUPS = {
  drink: '🥤 Напитки', food: '🍔 Еда', med: '💊 Здоровье', weapon: '🔫 Оружие',
  ammo: '🧨 Патроны', farm: '🌱 Ферма', fish: '🎣 Рыбалка', auto: '🔧 Запчасти', other: '📦 Прочее',
};
/** [id, название, иконка, цена, группа] — тот же набор, что src/game/data.ts */
const ITEMS = [
  ['water', 'Вода 0.5л', '💧', 2, 'drink'],
  ['cola', 'Кола', '🥤', 3, 'drink'],
  ['juice', 'Сок', '🧃', 4, 'drink'],
  ['milk', 'Молоко', '🥛', 3, 'drink'],
  ['coffee', 'Кофе', '☕', 4, 'drink'],
  ['tea', 'Чай', '🍵', 2, 'drink'],
  ['energy', 'Энергетик', '⚡', 5, 'drink'],
  ['bread', 'Хлеб', '🍞', 2, 'food'],
  ['sandwich', 'Сэндвич', '🥪', 5, 'food'],
  ['burger', 'Бургер', '🍔', 8, 'food'],
  ['pizza', 'Пицца', '🍕', 10, 'food'],
  ['shawarma', 'Шаурма', '🌯', 6, 'food'],
  ['soup', 'Суп', '🍲', 6, 'food'],
  ['sausage', 'Колбаса', '🌭', 6, 'food'],
  ['apple', 'Яблоко', '🍎', 1, 'food'],
  ['banana', 'Банан', '🍌', 1, 'food'],
  ['chips', 'Чипсы', '🥔', 3, 'food'],
  ['chocolate', 'Шоколад', '🍫', 3, 'food'],
  ['icecream', 'Мороженое', '🍦', 3, 'food'],
  ['croissant', 'Круассан', '🥐', 3, 'food'],
  // расширение ассортимента (синхронно с src/game/data.ts)
  ['kvass', 'Квас', '🍺', 3, 'drink'],
  ['lemonade', 'Лимонад «Тархун»', '🧉', 4, 'drink'],
  ['smoothie', 'Смузи ягодный', '🥤', 6, 'drink'],
  ['hotdog', 'Хот-дог', '🌭', 5, 'food'],
  ['donut', 'Пончик', '🍩', 3, 'food'],
  ['cake', 'Кусок торта', '🍰', 7, 'food'],
  ['sushi', 'Суши-сет', '🍣', 14, 'food'],
  ['pelmeni', 'Пельмени', '🥟', 6, 'food'],
  ['borscht', 'Борщ', '🥣', 7, 'food'],
  ['salo', 'Сало с чесноком', '🥓', 8, 'food'],
  ['cheese', 'Сыр', '🧀', 6, 'food'],
  ['eggs', 'Яйца (десяток)', '🥚', 4, 'food'],
  ['honey', 'Мёд', '🍯', 9, 'food'],
  ['corn', 'Кукуруза', '🌽', 2, 'food'],
  ['grapes', 'Виноград', '🍇', 4, 'food'],
  ['watermelon', 'Арбуз', '🍉', 6, 'food'],
  ['bandage', 'Бинт', '🩹', 8, 'med'],
  ['antiseptic', 'Антисептик', '🧴', 10, 'med'],
  ['sunscreen', 'Солнцезащитный крем', '🧴', 12, 'med'],
  ['gum', 'Жвачка', '🍬', 1, 'other'],
  ['cigarettes', 'Сигареты', '🚬', 7, 'med'],
  ['canister', 'Канистра 20 л', '⛽', 120, 'auto'],
  ['spare_wheel', 'Колесо в сборе', '🛞', 180, 'auto'],
  ['spare_glass', 'Комплект стёкол', '🪟', 260, 'auto'],
  ['spare_body', 'Кузовная деталь', '🔩', 320, 'auto'],
  ['camp_kit', 'Мини-лагерь: палатка и костёр', '⛺', 10000, 'other'],
  ['flashlight', 'Фонарик', '🔦', 500, 'other'],
  ['mask', 'Маска для лица', '😷', 75, 'other'],
  ['coal', 'Уголь', '⬛', 0, 'other'],
  ['pickaxe', 'Кирка шахтёра', '⛏️', 0, 'other'],
  ['hardhat', 'Каска', '🪖', 0, 'other'],
  ['speaker_1', 'LS Mini', '🔊', 1000, 'other'],
  ['speaker_2', 'LS Compact', '🔊', 2000, 'other'],
  ['speaker_3', 'LS Stereo', '🔊', 4000, 'other'],
  ['speaker_4', 'LS Pulse', '🔊', 6500, 'other'],
  ['speaker_5', 'LS Wave', '🔊', 10000, 'other'],
  ['speaker_6', 'LS Studio', '🔊', 15000, 'other'],
  ['speaker_7', 'LS Bass', '🔊', 22000, 'other'],
  ['speaker_8', 'LS Pro', '🔊', 30000, 'other'],
  ['speaker_9', 'LS Ultra', '🔊', 40000, 'other'],
  ['speaker_10', 'LS Grand', '🔊', 50000, 'other'],
  ['medkit', 'Аптечка', '🩹', 60, 'med'],
  ['pills', 'Обезболивающее', '💊', 15, 'med'],
  ['vitamins', 'Витамины', '🧪', 12, 'med'],
  ['pistol', 'Пистолет «Оса-9»', '🔫', 1500, 'weapon'],
  ['revolver', 'Револьвер «Шериф»', '🔫', 2600, 'weapon'],
  ['smg', 'Пистолет-пулемёт «Шмель»', '🔫', 5200, 'weapon'],
  ['shotgun', 'Дробовик «Медведь»', '🔫', 4800, 'weapon'],
  ['rifle', 'Автомат «Ураган»', '🔫', 9500, 'weapon'],
  ['sniper', 'Винтовка «Ястреб»', '🔭', 14000, 'weapon'],
  ['knife', 'Нож «Финка»', '🔪', 900, 'weapon'],
  ['machete', 'Тесак «Тайга»', '🗡️', 1900, 'weapon'],
  ['seed_tomato', 'Семена томатов', '🌱', 12, 'farm'],
  ['seed_potato', 'Семенной картофель', '🌱', 10, 'farm'],
  ['seed_cucumber', 'Семена огурцов', '🌱', 12, 'farm'],
  ['seed_strawberry', 'Рассада клубники', '🌱', 18, 'farm'],
  ['seed_sunflower', 'Семена подсолнуха', '🌱', 8, 'farm'],
  ['seed_durman', 'Семена «Дурман» (нелегально)', '🌿', 150, 'farm'],
  ['tomato', 'Томат', '🍅', 4, 'farm'],
  ['potato', 'Картофель', '🥔', 3, 'farm'],
  ['cucumber', 'Огурец', '🥒', 3, 'farm'],
  ['strawberry', 'Клубника', '🍓', 6, 'farm'],
  ['sunflower', 'Семечки', '🌻', 3, 'farm'],
  ['durman', 'Дурман-трава', '🍁', 0, 'farm'],
  ['ammo', 'Патроны 9 мм ×30', '📦', 60, 'ammo'],
  ['ammo_m', 'Патроны .357 ×18', '📦', 70, 'ammo'],
  ['shells', 'Патроны 12 калибр ×16', '🧨', 80, 'ammo'],
  ['ammo_r', 'Винтовочные ×30', '📦', 140, 'ammo'],
  ['rod', 'Удочка «Кандакс»', '🎣', 900, 'fish'],
  ['rod_pro', 'Спиннинг «Барракуда»', '🎣', 3200, 'fish'],
  ['bait', 'Наживка (×10)', '🪱', 15, 'fish'],
  ['lure', 'Блесна', '✨', 120, 'fish'],
  ['net', 'Подсак', '🕸️', 450, 'fish'],
  ['bucket', 'Ведро', '🪣', 90, 'fish'],
  ['fish', 'Карась', '🐟', 3, 'fish'],
  ['fish_big', 'Щука', '🐠', 10, 'fish'],
];
const ITEM_BY_ID = new Map(ITEMS.map(([id, name, icon, price, g]) => [id, { id, name, icon, price, g }]));
// Player-to-player delivery is unfinished; the normal NPC courier work and
// previously paid timed deliveries do not depend on this experimental ledger.
// Never advertise or initialize it on the production database by default.
let courier=null;
if (process.env.LOS_EXPERIMENTAL_PLAYER_COURIER === '1') {
  try {
    const lab=require('./courier-store.cjs');
    CourierError=lab.CourierError;
    courier=lab.createCourierStore(db,new Map([...ITEM_BY_ID].map(([id,item])=>[id,item.price])));
  } catch(e) { console.error('[courier] experimental deliveries disabled:',e.message); }
}
/** кнопки вкладки «🎁 Предметы»: id, группа, подпись, нужен ли игрок/предмет */
const ITEM_ACTIONS = [
  { id: 'item_give', g: 'give', t: '🎁 Выдать выбранному', need: true, item: true },
  { id: 'item_take', g: 'give', t: '🗑 Забрать у выбранного', need: true, item: true },
  { id: 'item_give_all', g: 'give', t: '📢 Выдать всем онлайн', item: true },
  { id: 'item_take_all', g: 'give', t: '🧹 Забрать у всех онлайн', item: true, confirm: true },
  { id: 'item_clear', g: 'give', t: '🗑 Очистить инвентарь', need: true, confirm: true },
  { id: 'inv_view', g: 'give', t: '🎒 Показать инвентарь', need: true },
  { id: 'inv_report_all', g: 'give', t: '🔄 Запросить инвентарь у всех' },
  { id: 'kit_start', g: 'kit', t: '🎒 Стартовый набор', need: true },
  { id: 'kit_fish', g: 'kit', t: '🎣 Набор рыбака', need: true },
  { id: 'kit_weapon', g: 'kit', t: '🔫 Набор оружия', need: true },
  { id: 'kit_auto', g: 'kit', t: '🔧 Набор автомобилиста', need: true },
  { id: 'kit_food', g: 'kit', t: '🍔 Набор еды и воды', need: true },
];
const ITEM_GROUPS_TITLES = { give: '🎁 Выдача и инвентарь', kit: '📦 Готовые наборы' };
/** готовые наборы: id предмета → количество */
const KITS = {
  kit_start: { water: 5, bread: 3, medkit: 1, canister: 1, spare_wheel: 1 },
  kit_fish: { rod_pro: 1, bait: 20, lure: 10, bucket: 1, net: 1 },
  kit_weapon: { pistol: 1, ammo: 60, medkit: 2 },
  kit_auto: { canister: 3, spare_wheel: 2, spare_glass: 1, spare_body: 2 },
  kit_food: { pizza: 3, burger: 3, cola: 5, water: 5, icecream: 2 },
};
/** последний известный инвентарь игрока: name(в нижнем регистре) → { item: qty } */
const INVENTORY = new Map();
// при старте поднимаем сохранённые снимки: панель видит инвентарь и у офлайн-игроков
try {
  for (const r of db.prepare("SELECT name, inventory FROM players WHERE inventory <> ''").all()) {
    try { INVENTORY.set(String(r.name).toLowerCase(), JSON.parse(r.inventory || '{}')); } catch { /* битый json */ }
  }
} catch { /* старая база без колонки */ }
const invOf = (name) => INVENTORY.get(String(name || '').toLowerCase()) || null;
function invRows(name) {
  const inv = invOf(name);
  if (!inv) return [`Инвентарь ${name} ещё не приходил — дождитесь входа игрока и обновите снимок`];
  const entries = Object.entries(inv).filter(([, n]) => Number(n) > 0);
  if (!entries.length) return [`У ${name} инвентарь пуст`];
  return entries
    .sort((a, b) => (ITEM_BY_ID.get(b[0])?.price || 0) - (ITEM_BY_ID.get(a[0])?.price || 0))
    .map(([id, n]) => {
      const it = ITEM_BY_ID.get(id);
      return `${it ? it.icon + ' ' + it.name : id} ×${fmt(n)}${it ? ' · $' + fmt(it.price) : ''}`;
    });
}
/** The Colab panel accepts a whole number of 1–200, never silently clamps. */
function itemQuantity(qty) {
  if (qty === undefined) return 1; // compatibility with older single-item requests
  if ((typeof qty !== 'number' && typeof qty !== 'string') || String(qty).trim() === '') return null;
  const n = Number(qty);
  return Number.isSafeInteger(n) && n >= 1 && n <= 200 ? n : null;
}
/** выдать/забрать предметы: команда уходит клиенту, у офлайн-игрока — отказ */
function itemTo(name, item, qty, mode) {
  const it = ITEM_BY_ID.get(String(item || ''));
  if (!it) return { ok: false, error: 'Неизвестный предмет: ' + item };
  const n = itemQuantity(qty);
  if (n === null) return { ok: false, error: 'Укажите целое количество от 1 до 200' };
  const on = liveOf(name);
  if (!on || on.ws.readyState !== WebSocket.OPEN) return { ok: false, error: `${name} не в сети — предметы выдаются только онлайн` };
  send(on.ws, { type: 'adm', act: 'item', mode, item: it.id, qty: n });
  return { ok: true, message: `${name}: команда «${mode === 'take' ? 'забрать' : 'выдать'} ${it.icon} ${it.name} ×${n}» отправлена игре` };
}

/* ---------- рантайм-флаги (живут до перезапуска сервера) ---------- */
let MAINTENANCE = false;       // закрыт вход новым игрокам
let GLOBAL_MUTE = false;       // чат выключен для всех, кроме админов
const FROZEN = new Set();      // ники, которых заморозили

/* ---------- помощники ---------- */
// Existing economy integrations require a signed 32-bit balance.
const MAX_MONEY = 2147483647;
const money = (v) => Math.max(0, Math.min(MAX_MONEY, Math.round(v)));
const fmt = (n) => Number(n || 0).toLocaleString('ru-RU');
const nowMs = () => Date.now();
function rowOf(name) { return name ? q.byName.get(name) : null; }
function liveOf(name) { return name ? onlineByName(name) : null; }
function noPlayer() { return { ok: false, error: 'Сначала выберите игрока' }; }
function setMoney(name, value) {
  const v = money(value);
  // A single SQLite statement makes the new value and its epoch indivisible.
  q.adminMoney.run(v, name);
  const fresh = q.byName.get(name), on = liveOf(name);
  if (on && fresh) {
    on.row.money = v; on.row.cash_epoch = fresh.cash_epoch;
    send(on.ws, { type: 'adm', act: 'money', reason: 'admin', money: v, cashEpoch: fresh.cash_epoch });
  }
  pushPlayers();
  return v;
}
// Баланс игры сейчас рассчитывается на клиенте: крупные продажи и награды нельзя
// надёжно отличить от накрутки по одному лишь изменению числа. Не откатываем
// легальные операции произвольными лимитами; сервер проверяет диапазон значения.
function acceptClientMoney(row, value) {
  const next = money(value);
  if (next === row.money) return;
  q.money.run(next, row.name); row.money = next; pushPlayers();
}
function addMoney(name, delta) {
  const row = rowOf(name); if (!row) return null;
  return setMoney(name, row.money + delta);
}
function admTo(name, act, extra = {}) {
  const on = liveOf(name);
  if (!on || on.ws.readyState !== WebSocket.OPEN) return false;
  send(on.ws, { type: 'adm', act, ...extra });
  return true; // queued for this socket, not an application/save acknowledgement
}
function admAll(act, extra = {}) { for (const { ws } of active.values()) send(ws, { type: 'adm', act, ...extra }); }
function tpTo(name, x, z) {
  if (!rowOf(name)) return { ok: false, error: 'Игрок не найден' };
  const on = liveOf(name);
  // A position in the players table alone does not update the saved account
  // snapshot. Require the client to be connected for all teleport commands.
  if (!on || on.ws.readyState !== WebSocket.OPEN) return { ok: false, error: `${name} не в сети — телепорт доступен онлайн` };
  const px = Math.round(Number(x)), pz = Math.round(Number(z));
  if (!isFinite(px) || !isFinite(pz)) return { ok: false, error: 'Нужны координаты X и Z' };
  q.pos.run(px, pz, nowMs(), name);
  on.row.pos_x = px; on.row.pos_z = pz;
  send(on.ws, { type: 'adm', act: 'tp', x: px, z: pz }); pushPlayers();
  return { ok: true, message: `${name}: команда телепорта на X ${px}, Z ${pz} отправлена игре` };
}
function punishmentUntil(minutes) {
  if (minutes === undefined || minutes === null || minutes === '') return 0;
  const m = Number(minutes);
  return Number.isInteger(m) && m >= 1 && m <= 525600 ? Date.now() + m * 60000 : null;
}
function banAction(a, notify) {
  if (!a.name) return noPlayer();
  if (!rowOf(a.name)) return noPlayer();
  const reason = String(a.reason || a.text || 'Нарушение правил').slice(0, 120);
  const until = punishmentUntil(a.minutes); if (until === null) return { ok:false, error:'Укажите от 1 до 525600 минут' };
  q.ban.run(reason, a.name);
  db.prepare('UPDATE players SET banned_until = ? WHERE name = ?').run(until, a.name);
  const on = liveOf(a.name);
  if (on) { if (notify) send(on.ws, { type: 'error', text: 'Вы забанены: ' + reason }); try { on.ws.close(); } catch { /* */ } radioRegistry.remove(on.row.id); active.delete(on.row.id); pushPlayers(); }
  return { ok: true, message: `${a.name} забанен (${reason})` };
}
function kickPlayer(name, text) {
  const on = liveOf(name); if (!on) return false;
  send(on.ws, { type: 'error', text });
  try { on.ws.close(); } catch { /* */ }
  radioRegistry.remove(on.row.id);
  active.delete(on.row.id);
  pushPlayers();
  return true;
}
function announce(text, important = false) {
  const t = String(text || '').slice(0, 240);
  if (!t) return { ok: false, error: 'Пустой текст объявления' };
  const line = (important ? '🔊 ' : '📢 ') + t;
  broadcast({ type: 'chat', name: 'СИСТЕМА', text: line });
  q.log.run('СИСТЕМА', line, nowMs());
  if (important) admAll('toast', { text: line });
  return { ok: true, message: 'Объявление отправлено' };
}
// Координаты сверены с генератором мира (worldgen): пляж «Волжская» теперь
// на западе (x ≈ −200, z ≈ 480), ферма — в поле (1490, 1150), сёла — по своим центрам.
const TP_POINTS = {
  spawn: [516, 491.5], hospital: [680, 729], police: [401, 549], cityhall: [510, 500], bank: [560, 489],
  mall: [630, 586], beach: [-200, 480], promenade: [-176, 470], field: [1640, 1040],
  farm: [1490, 1150], village_s: [420, -300], village_k: [650, 1780],
  village_o: [1170, 1560], center: [540, 540], fishshop: [-140, 520],
};
const CARS = {
  premium: 'ferrato', sport: 'virage', suv: 'taiga', moto: 'moto_sport', heli: 'heli',
  truck: 'semi_flat', bus: 'bus_city', scooter: 'scooter_x1',
};
function setCar(name, carId, number) {
  const id = String(carId || 'lada').slice(0, 32);
  const num = String(number ?? '').slice(0, 9);
  q.car.run(id, num, name);
  const on = liveOf(name);
  if (on) { on.row.car_id = id; on.row.car_number = num; pushPlayers(); }
  return { ok: true, message: `${name}: ${id}${num ? ' · ' + num : ''}` };
}
function randomPlate() {
  const L = 'АВЕКМНОРСТУХ', D = '0123456789';
  const pick = (s) => s[Math.floor(Math.random() * s.length)];
  return `${pick(L)}${pick(D)}${pick(D)}${pick(D)}${pick(L)}${pick(L)}`;
}
function onlineRows() { return [...active.values()].map(({ row }) => row); }

/* ---------- обработчики всех 100 кнопок ---------- */
const ADMIN_HANDLERS = {
  // Деньги
  money_add_1k: (a) => addMoneyAction(a, 1000),
  money_add_10k: (a) => addMoneyAction(a, 10000),
  money_add_100k: (a) => addMoneyAction(a, 100000),
  money_add_1m: (a) => addMoneyAction(a, 1000000),
  money_set_0: (a) => setMoneyAction(a, 0),
  money_set_20k: (a) => setMoneyAction(a, 20000),
  money_set_100k: (a) => setMoneyAction(a, 100000),
  money_set_1m: (a) => setMoneyAction(a, 1000000),
  money_take_10pct: (a) => {
    const row = rowOf(a.name); if (!row) return noPlayer();
    const v = setMoney(row.name, Math.floor(row.money * 0.9));
    return { ok: true, message: `${row.name}: налог снят, баланс $${fmt(v)}` };
  },
  money_all_add_10k: () => allMoney(10000, 'add'),
  money_all_add_100k: () => allMoney(100000, 'add'),
  money_all_reset: () => allMoney(20000, 'set'),
  money_give: (a) => giveMoneyCustom(a, false),
  money_give_all: (a) => giveMoneyCustom(a, true),
  money_settings_save: () => {
    const c = moneyCfg();
    return { ok: true, message: `Настройки денег: по умолчанию $${fmt(c.amount)} · потолок $${fmt(c.cap)} · шаг $${fmt(c.step)} · минус ${c.allowNegative ? 'можно' : 'нельзя'}`, rows: moneySettingsRows() };
  },
  money_top: () => {
    const rows = db.prepare('SELECT name, money FROM players ORDER BY money DESC LIMIT 10').all();
    return { ok: true, rows: rows.map((r) => `${r.name} — $${fmt(r.money)}`), message: 'Топ-10 по деньгам' };
  },
  money_sum: () => {
    const s = db.prepare('SELECT COALESCE(SUM(money),0) s, COUNT(*) c FROM players').get();
    return { ok: true, message: `Всего $${fmt(s.s)} на ${s.c} аккаунтах` };
  },
  // Модерация
  ban: (a) => banAction(a, true),
  ban_silent: (a) => banAction(a, false),
  unban: (a) => {
    if (!a.name) return noPlayer();
    q.unban.run(a.name); db.prepare('UPDATE players SET banned_until = 0 WHERE name = ?').run(a.name);
    return { ok: true, message: `${a.name} разбанен` };
  },
  unban_all: () => { const n = db.prepare('UPDATE players SET banned = 0, banned_until = 0, ban_reason = \'\'').run().changes; return { ok: true, message: `Разбанено: ${n}` }; },
  kick: (a) => (a.name ? (kickPlayer(a.name, 'Вас отключил администратор') ? { ok: true, message: `${a.name} отключён` } : { ok: false, error: 'Игрок не в сети' }) : noPlayer()),
  kick_all: () => {
    let n = 0;
    for (const row of onlineRows()) if (kickPlayer(row.name, 'Сервер закрыт администратором на минуту')) n++;
    return { ok: true, message: `Отключено игроков: ${n}` };
  },
  warn: (a) => {
    const row = rowOf(a.name); if (!row) return noPlayer();
    const until = punishmentUntil(a.minutes); if (until === null) return { ok:false, error:'Укажите от 1 до 525600 минут' };
    const warns = (row.warns || 0) + 1;
    db.transaction(() => { q.warn.run(warns, a.name); if (until) db.prepare('INSERT INTO timed_warns(name, expires) VALUES (?, ?)').run(a.name, until); })(); const on = liveOf(a.name); if (on) on.row.warns = warns;
    admTo(a.name, 'toast', { text: `⚠️ Предупреждение (${warns}) от администратора` });
    return { ok: true, message: `${a.name}: предупреждений ${warns}` };
  },
  warns_clear: (a) => { if (!a.name) return noPlayer(); q.warn.run(0, a.name); db.prepare('DELETE FROM timed_warns WHERE name = ?').run(a.name); const on = liveOf(a.name); if (on) on.row.warns = 0; return { ok: true, message: `${a.name}: предупреждения сняты` }; },
  warns_clear_all: () => { const n = db.prepare('UPDATE players SET warns = 0').run().changes; db.exec('DELETE FROM timed_warns'); for (const v of active.values()) v.row.warns = 0; return { ok: true, message: `Снято у ${n} игроков` }; },
  mute: (a) => {
    if (!rowOf(a.name)) return noPlayer();
    const until = punishmentUntil(a.minutes); if (until === null) return { ok:false, error:'Укажите от 1 до 525600 минут' };
    db.prepare('UPDATE players SET muted = 1, muted_until = ? WHERE name = ?').run(until, a.name);
    const on = liveOf(a.name); if (on) { on.row.muted = 1; on.row.muted_until = until; }
    return { ok:true, message: `${a.name}: чат запрещён${until ? ` на ${a.minutes} мин.` : ''}` };
  },
  unmute: (a) => {
    if (!rowOf(a.name)) return noPlayer();
    db.prepare('UPDATE players SET muted = 0, muted_until = 0 WHERE name = ?').run(a.name);
    const on = liveOf(a.name); if (on) { on.row.muted = 0; on.row.muted_until = 0; }
    return { ok:true, message: `${a.name}: чат разрешён` };
  },
  mute_all: () => { GLOBAL_MUTE = true; return { ok: true, message: 'Глобальный мут включён (админы пишут)' }; },
  unmute_all: () => { GLOBAL_MUTE = false; return { ok: true, message: 'Глобальный мут выключен' }; },
  unbind: (a) => { if (!a.name) return noPlayer(); q.token.run('', a.name); return { ok: true, message: `${a.name}: привязка устройства сброшена` }; },
  unbind_all: () => { const n = db.prepare('UPDATE players SET token = \'\'').run().changes; return { ok: true, message: `Привязки сброшены у ${n}` }; },
  delete: (a) => {
    if (!a.name) return noPlayer();
    q.del.run(a.name); offlineVehicles?.drop(a.name);
    kickPlayer(a.name, 'Аккаунт удалён администратором');
    return { ok: true, message: `${a.name} удалён из базы` };
  },
  delete_offline: () => {
    const online = new Set(onlineRows().map((r) => r.name));
    let n = 0;
    for (const r of q.all.all()) if (!online.has(r.name)) { q.del.run(r.name); offlineVehicles?.drop(r.name); n++; }
    return { ok: true, message: `Удалено офлайн-аккаунтов: ${n}` };
  },
  // Телепорт
  tp: (a) => (a.name ? tpTo(a.name, a.x, a.z) : noPlayer()),
  tp_spawn: (a) => tpPoint(a, 'spawn'), tp_hospital: (a) => tpPoint(a, 'hospital'), tp_police: (a) => tpPoint(a, 'police'),
  tp_cityhall: (a) => tpPoint(a, 'cityhall'), tp_bank: (a) => tpPoint(a, 'bank'), tp_mall: (a) => tpPoint(a, 'mall'),
  tp_beach: (a) => tpPoint(a, 'beach'), tp_farm: (a) => tpPoint(a, 'farm'),
  tp_village_s: (a) => tpPoint(a, 'village_s'), tp_village_k: (a) => tpPoint(a, 'village_k'), tp_village_o: (a) => tpPoint(a, 'village_o'),
  tp_center: (a) => tpPoint(a, 'center'),
  tp_field: (a) => tpPoint(a, 'field'), tp_promenade: (a) => tpPoint(a, 'promenade'),
  tp_fishshop: (a) => tpPoint(a, 'fishshop'),
  tp_player: (a) => {
    if (!a.name || !rowOf(a.name)) return noPlayer();
    // Offline account snapshots can override the old players-table position on
    // login. Do not claim an offline teleport succeeded when no client applied it.
    if (!liveOf(a.name)) return { ok: false, error: `${a.name} не в сети — телепорт доступен онлайн` };
    const target = String(a.target || '').trim();
    if (!target) return { ok: false, error: 'Выберите, к кому телепортировать (поле «К кому»)' };
    if (target.toLowerCase() === a.name.toLowerCase()) return { ok: false, error: 'Это тот же игрок — выберите другого' };
    const t = rowOf(target); if (!t) return { ok: false, error: `Игрок ${target} не найден` };
    if (a.targetId !== undefined && (!Number.isSafeInteger(a.targetId) || a.targetId !== t.id))
      return { ok: false, error: 'Игрок-цель изменился — обновите список и выберите заново' };
    const r = tpTo(a.name, t.pos_x, t.pos_z);
    if (r.ok) r.message = `${a.name} → к ${t.name}${liveOf(t.name) ? '' : ' (последние координаты офлайн-игрока)'}: команда отправлена игре (X ${Math.round(t.pos_x)}, Z ${Math.round(t.pos_z)})`;
    return r;
  },
  tp_all_to_player: (a) => {
    const target = String(a.target || '').trim();
    const t = rowOf(target); if (!t) return { ok: false, error: 'Выберите игрока-цель' };
    let n = 0;
    for (const row of onlineRows()) if (row.name !== t.name) { tpTo(row.name, t.pos_x, t.pos_z); n++; }
    return { ok: true, message: `Собрали ${n} игроков у ${t.name}` };
  },
  // Транспорт
  // починка машины, в которой сидит игрок: кузов, колёса, стёкла, бак
  car_repair: (a) => (a.name ? (admTo(a.name, 'repair') ? { ok: true, message: `${a.name}: команда ремонта отправлена игре; игрок должен быть в машине` } : { ok: false, error: 'Игрок не в сети' }) : noPlayer()),
  car_set: (a) => (a.name ? setCar(a.name, a.carId, a.number) : noPlayer()),
  // спавн машины рядом с игроком: в базу и в собственность ничего не пишется
  car_spawn: (a) => {
    if (!a.name) return noPlayer();
    const carId = String(a.carId || 'volga').slice(0, 32);
    const on = liveOf(a.name);
    if (!on) return { ok: false, error: `${a.name} не в сети — спавн возможен только онлайн` };
    send(on.ws, { type: 'adm', act: 'carspawn', carId });
    return { ok: true, message: `${a.name}: ${carId} появилась рядом (не в собственности)` };
  },
  car_premium: (a) => (a.name ? setCar(a.name, CARS.premium) : noPlayer()),
  car_sport: (a) => (a.name ? setCar(a.name, CARS.sport) : noPlayer()),
  car_suv: (a) => (a.name ? setCar(a.name, CARS.suv) : noPlayer()),
  car_moto: (a) => (a.name ? setCar(a.name, CARS.moto) : noPlayer()),
  car_heli: (a) => (a.name ? setCar(a.name, CARS.heli) : noPlayer()),
  car_truck: (a) => (a.name ? setCar(a.name, CARS.truck) : noPlayer()),
  car_bus: (a) => (a.name ? setCar(a.name, CARS.bus) : noPlayer()),
  car_scooter: (a) => (a.name ? setCar(a.name, CARS.scooter) : noPlayer()),
  car_random: (a) => {
    if (!a.name) return noPlayer();
    const list = ['volga', 'lada', 'pchelka', 'kolibri', 'taiga', 'bizon', 'gazelka', 'virage', 'ferrato'];
    return setCar(a.name, list[Math.floor(Math.random() * list.length)]);
  },
  car_stock: (a) => (a.name ? setCar(a.name, 'lada', '') : noPlayer()),
  car_number: (a) => (a.name ? setCar(a.name, rowOf(a.name)?.car_id || 'lada', a.number) : noPlayer()),
  car_number_random: (a) => (a.name ? setCar(a.name, rowOf(a.name)?.car_id || 'lada', randomPlate()) : noPlayer()),
  car_number_clear: (a) => (a.name ? setCar(a.name, rowOf(a.name)?.car_id || 'lada', '') : noPlayer()),
  // Чат
  announce: (a) => announce(a.text, false),
  announce_alert: (a) => announce(a.text, true),
  chat_clear: () => { q.clearChat.run(); admAll('toast', { text: '🧹 Чат очищен администратором' }); return { ok: true, message: 'Чат очищен' }; },
  chat_tail: () => {
    const rows = q.chatTail.all().reverse();
    return { ok: true, rows: rows.map((r) => `${r.name}: ${r.text}`), message: `Последние ${rows.length} сообщений` };
  },
  chat_count: () => ({ ok: true, message: `Сообщений в базе: ${db.prepare('SELECT COUNT(*) c FROM chat_log').get().c}` }),
  ads_list: () => {
    const rows = Object.entries(adsMap()).map(([id, a]) => `${id}: «${a.text}» — ${a.who}, ещё ${Math.max(0, Math.round((a.until - Date.now()) / 60000))} мин`);
    return { ok: true, rows, message: rows.length ? `Щитов занято: ${rows.length}` : 'Все щиты свободны' };
  },
  ads_clear: () => { adStore.clearAll(); adminLog('🧹 все рекламные щиты очищены'); return { ok: true, message: 'Щиты очищены' }; },
  dm: (a) => {
    if (!a.name) return noPlayer();
    const t = String(a.text || '').slice(0, 200); if (!t) return { ok: false, error: 'Пустое сообщение' };
    admTo(a.name, 'toast', { text: '✉️ Админ: ' + t });
    const on = liveOf(a.name); if (on) send(on.ws, { type: 'chat', name: 'АДМИН', text: t });
    return { ok: true, message: `Личное сообщение отправлено ${a.name}` };
  },
  dm_all: (a) => {
    const t = String(a.text || '').slice(0, 200); if (!t) return { ok: false, error: 'Пустое сообщение' };
    for (const { ws } of active.values()) { send(ws, { type: 'adm', act: 'toast', text: '📨 Админ: ' + t }); send(ws, { type: 'chat', name: 'АДМИН', text: t }); }
    return { ok: true, message: 'Сообщение отправлено всем в сети' };
  },
  say_admin: (a) => { const t = String(a.text || '').slice(0, 200); if (!t) return { ok: false, error: 'Пустой текст' }; broadcast({ type: 'chat', name: 'АДМИН', text: t }); q.log.run('АДМИН', t, nowMs()); return { ok: true, message: 'Сообщение в общий чат' }; },
  chat_export: () => {
    const rows = db.prepare('SELECT name, text, t FROM chat_log ORDER BY id DESC LIMIT 300').all().reverse();
    return { ok: true, rows: rows.map((r) => `[${new Date(r.t).toLocaleString('ru-RU')}] ${r.name}: ${r.text}`), message: 'Выгрузка: 300 последних сообщений' };
  },
  chat_log_clear: () => { const n = db.prepare('DELETE FROM chat_log').run().changes; return { ok: true, message: `Удалено сообщений: ${n}` }; },
  // Игрок
  player_info: (a) => {
    const p = rowOf(a.name); if (!p) return noPlayer();
    const on = !!liveOf(a.name);
    return {
      ok: true, message: `${p.name} · ${on ? 'в сети' : 'офлайн'}`,
      rows: [
        `Деньги: $${fmt(p.money)}`, `Машина: ${p.car_id} ${p.car_number || ''}`,
        `Дом: ${p.house_id || '—'}`, `Позиция: ${Math.round(p.pos_x)}; ${Math.round(p.pos_z)}`,
        `Пол: ${p.gender === 'f' ? 'женский' : 'мужской'}`, `Предупреждений: ${p.warns || 0}`,
        `Чат: ${p.muted ? 'запрещён' : 'разрешён'}`, `Бан: ${p.banned ? p.ban_reason : 'нет'}`,
        `Админ: ${p.is_admin ? 'да' : 'нет'}`,
      ],
    };
  },
  player_heal: (a) => (a.name ? (admTo(a.name, 'heal') ? { ok: true, message: `${a.name}: команда лечения отправлена игре` } : { ok: false, error: 'Игрок не в сети' }) : noPlayer()),
  player_feed: (a) => (a.name ? (admTo(a.name, 'feed') ? { ok: true, message: `${a.name}: команда накормить и напоить отправлена игре` } : { ok: false, error: 'Игрок не в сети' }) : noPlayer()),
  player_starve: (a) => (a.name ? (admTo(a.name, 'starve') ? { ok: true, message: `${a.name}: команда истощения отправлена игре` } : { ok: false, error: 'Игрок не в сети' }) : noPlayer()),
  player_kill: (a) => (a.name ? (admTo(a.name, 'kill') ? { ok: true, message: `${a.name}: команда обнулить здоровье отправлена игре` } : { ok: false, error: 'Игрок не в сети' }) : noPlayer()),
  player_freeze: (a) => {
    if (!a.name) return noPlayer();
    FROZEN.add(a.name.toLowerCase());
    const sent = admTo(a.name, 'freeze');
    return { ok: true, message: sent ? `${a.name}: команда заморозки отправлена` : `${a.name}: заморозка будет применена при входе до перезапуска сервера` };
  },
  player_unfreeze: (a) => {
    if (!a.name) return noPlayer();
    FROZEN.delete(a.name.toLowerCase());
    const sent = admTo(a.name, 'unfreeze');
    return { ok: true, message: `${a.name}: флаг заморозки снят${sent ? ', команда отправлена игре' : ''}` };
  },
  player_respawn: (a) => (a.name ? (admTo(a.name, 'respawn') ? { ok: true, message: `${a.name}: команда возрождения отправлена игре` } : { ok: false, error: 'Игрок не в сети' }) : noPlayer()),
  player_gender_m: (a) => setGender(a, 'm'), player_gender_f: (a) => setGender(a, 'f'),
  player_house: (a) => { if (!a.name) return noPlayer(); q.house.run(String(a.house || 'house_1').slice(0, 32), a.name); return { ok: true, message: `${a.name}: дом ${a.house || 'house_1'}` }; },
  player_house_clear: (a) => { if (!a.name) return noPlayer(); q.house.run('', a.name); return { ok: true, message: `${a.name}: дом забран` }; },
  // Сервер
  server_info: () => ({
    ok: true, message: 'Состояние сервера',
    rows: [
      `Аптайм: ${Math.floor(process.uptime() / 60)} мин`, `Онлайн: ${active.size}`,
      `Память: ${Math.round(process.memoryUsage().rss / 1048576)} МБ`,
      `Аккаунтов: ${db.prepare('SELECT COUNT(*) c FROM players').get().c}`,
      `Техработы: ${MAINTENANCE ? 'включены' : 'выключены'}`, `Глобальный мут: ${GLOBAL_MUTE ? 'да' : 'нет'}`,
      `Заморожено: ${FROZEN.size}`,
    ],
  }),
  online_list: () => ({ ok: true, rows: [...active.values()].map(({ row }) => `${row.name} · $${fmt(row.money)} · ${Math.round(row.pos_x)};${Math.round(row.pos_z)}`), message: 'Кто в сети' }),
  db_size: () => { const s = fs.existsSync(db.name) ? fs.statSync(db.name).size : 0; return { ok: true, message: `База ${db.name}: ${(s / 1048576).toFixed(2)} МБ` }; },
  backup: () => {
    const name = `${db.name}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    db.exec(`VACUUM INTO '${name.replace(/'/g, "''")}'`);
    return { ok: true, message: `Копия сделана: ${name}` };
  },
  vacuum: () => { db.exec('VACUUM'); return { ok: true, message: 'База оптимизирована' }; },
  maintenance_on: () => { MAINTENANCE = true; broadcast({ type: 'chat', name: 'СИСТЕМА', text: '🚧 Сервер на техобслуживании — новые входы закрыты' }); return { ok: true, message: 'Техработы включены' }; },
  maintenance_off: () => { MAINTENANCE = false; return { ok: true, message: 'Вход открыт' }; },
  stats_money: () => {
    const s = db.prepare('SELECT COALESCE(SUM(money),0) s, COALESCE(AVG(money),0) a, COUNT(*) c FROM players').get();
    return { ok: true, message: `Сумма $${fmt(s.s)} · средний $${fmt(Math.round(s.a))} · аккаунтов ${s.c}` };
  },
  stats_cars: () => {
    const rows = db.prepare('SELECT car_id, COUNT(*) c FROM players GROUP BY car_id ORDER BY c DESC LIMIT 10').all();
    return { ok: true, rows: rows.map((r) => `${r.car_id || '—'} — ${r.c}`), message: 'Самые частые машины' };
  },
  // События
  event_party: () => {
    for (const row of onlineRows()) tpTo(row.name, ...TP_POINTS.cityhall);
    announce('Вечеринка у мэрии — все приглашены!', true);
    return { ok: true, message: 'Все собраны у мэрии' };
  },
  event_reward: () => { allMoney(25000, 'add'); announce('Государственная награда: всем +25 000 $', true); return { ok: true, message: 'Награда выдана' }; },
  event_heal_all: () => { admAll('heal'); return { ok: true, message: 'Все вылечены' }; },
  event_spawn_all: () => { for (const row of onlineRows()) tpTo(row.name, ...TP_POINTS.spawn); return { ok: true, message: 'Все на спавне' }; },
  event_race: () => announce('Гонка по Главному шоссе: сбор у ТЦ «Орбита» через 5 минут', true),
  event_warning: () => announce('Через 10 минут — технические работы. Сохраните прогресс!', true),
  event_ping: () => { admAll('toast', { text: '📡 Проверка связи от администратора' }); return { ok: true, message: 'Проверка отправлена всем' }; },
  event_reset_world: () => {
    for (const row of onlineRows()) tpTo(row.name, ...TP_POINTS.spawn);
    announce('Мир обновлён: все возвращены на спавн', true);
    return { ok: true, message: 'Мягкий рестарт мира' };
  },
};

/* ---------- 🎁 выдача предметов: отдельный набор действий панели ---------- */
const ITEM_HANDLERS = {
  item_give: (a) => {
    if (!a.name) return noPlayer();
    return itemTo(a.name, a.item, a.qty, 'give');
  },
  item_take: (a) => {
    if (!a.name) return noPlayer();
    return itemTo(a.name, a.item, a.qty, 'take');
  },
  item_give_all: (a) => {
    const it = ITEM_BY_ID.get(String(a.item || ''));
    if (!it) return { ok: false, error: 'Неизвестный предмет: ' + a.item };
    const n = itemQuantity(a.qty);
    if (n === null) return { ok: false, error: 'Укажите целое количество от 1 до 200' };
    let cnt = 0;
    for (const { ws } of active.values()) { send(ws, { type: 'adm', act: 'item', mode: 'give', item: it.id, qty: n }); cnt++; }
    if (!cnt) return { ok: false, error: 'Никого нет онлайн' };
    return { ok: true, message: `${it.icon} ${it.name} ×${n} — всем онлайн (${cnt})` };
  },
  item_take_all: (a) => {
    const it = ITEM_BY_ID.get(String(a.item || ''));
    if (!it) return { ok: false, error: 'Неизвестный предмет: ' + a.item };
    const n = itemQuantity(a.qty);
    if (n === null) return { ok: false, error: 'Укажите целое количество от 1 до 200' };
    let cnt = 0;
    for (const { ws } of active.values()) { send(ws, { type: 'adm', act: 'item', mode: 'take', item: it.id, qty: n }); cnt++; }
    return { ok: cnt > 0, message: `Забрали ${it.name} ×${n} у ${cnt} игроков`, error: cnt ? '' : 'Никого нет онлайн' };
  },
  item_clear: (a) => {
    if (!a.name) return noPlayer();
    const on = liveOf(a.name);
    if (!on) return { ok: false, error: `${a.name} не в сети` };
    send(on.ws, { type: 'adm', act: 'item', mode: 'clear' });
    INVENTORY.set(a.name.toLowerCase(), {});
    return { ok: true, message: `${a.name}: инвентарь очищен` };
  },
  inv_view: (a) => {
    if (!a.name) return noPlayer();
    admTo(a.name, 'inv_report');
    return { ok: true, rows: invRows(a.name), message: `Инвентарь ${a.name}: ${Object.keys(invOf(a.name) || {}).length} видов` };
  },
  inv_report_all: () => {
    let n = 0;
    for (const { ws } of active.values()) { send(ws, { type: 'adm', act: 'inv_report' }); n++; }
    return { ok: n > 0, message: `Запросили инвентарь у ${n} игроков — откройте «🎒 Показать инвентарь» через 2 секунды`, error: n ? '' : 'Никого нет онлайн' };
  },
};
for (const kitId of Object.keys(KITS)) {
  ITEM_HANDLERS[kitId] = (a) => {
    if (!a.name) return noPlayer();
    const on = liveOf(a.name);
    if (!on) return { ok: false, error: `${a.name} не в сети — наборы выдаются только онлайн` };
    const kit = KITS[kitId];
    for (const [item, qty] of Object.entries(kit)) send(on.ws, { type: 'adm', act: 'item', mode: 'give', item, qty });
    const names = Object.entries(kit).map(([id, q]) => `${ITEM_BY_ID.get(id)?.icon || ''}${ITEM_BY_ID.get(id)?.name || id}×${q}`).join(', ');
    return { ok: true, message: `${a.name}: набор выдан (${names})` };
  };
}

/* выдача денег по настройкам панели: сумма из запроса или из настроек, режим add/sub/set */
function moneySettingsRows() {
  const c = moneyCfg();
  return [
    `Сумма по умолчанию: $${fmt(c.amount)}`,
    `Шаг кнопок: $${fmt(c.step)}`,
    `Максимум суммы за операцию: $${fmt(100_000_000)}; баланс: $${fmt(MAX_MONEY)}`,
    `Отрицательный баланс: ${c.allowNegative ? 'разрешён' : 'запрещён'}`,
    'Баланс рассчитывается клиентом; защита от накрутки не включена',
  ];
}
function giveMoneyCustom(a, all) {
  const c = moneyCfg();
  const supplied = a.amount === undefined || a.amount === '' ? c.amount : a.amount;
  if (typeof supplied !== 'number' && typeof supplied !== 'string') return { ok: false, error: 'Сумма должна быть числом' };
  const raw = Number(supplied);
  if (!Number.isSafeInteger(raw) || raw < 1 || raw > 100_000_000) return { ok: false, error: 'Укажите целую сумму от $1 до $100 000 000 за операцию' };
  const amount = raw;
  const mode = ['add', 'sub', 'set'].includes(a.mode) ? a.mode : 'add';
  if (all) {
    const rows = onlineRows();
    if (!rows.length) return { ok: false, error: 'Никого нет в сети' };
    if (mode === 'add' && rows.some(row => row.money > MAX_MONEY - amount)) return {ok:false,error:`Итоговый баланс превышает $${fmt(MAX_MONEY)}; никому деньги не выданы`};
    let n = 0;
    for (const row of rows) {
      const next = mode === 'add' ? row.money + amount : mode === 'sub' ? row.money - amount : amount;
      const v = setMoney(row.name, Math.max(0, next));
      adminLog(`💵 ${moneyWord(mode)} $${fmt(amount)} → ${row.name} (теперь $${fmt(v)})`);
      n++;
    }
    return { ok: true, message: `${moneyWord(mode)} $${fmt(amount)} всем онлайн: ${n} игрок(ов)` };
  }
  if (!a.name) return noPlayer();
  const row = rowOf(a.name);
  if (!row) return { ok: false, error: 'Игрок не найден' };
  if (mode === 'add' && row.money > MAX_MONEY - amount) return {ok:false,error:`Итоговый баланс превышает $${fmt(MAX_MONEY)}`};
  const next = mode === 'add' ? row.money + amount : mode === 'sub' ? row.money - amount : amount;
  const v = setMoney(a.name, Math.max(0, next));
  adminLog(`💵 ${moneyWord(mode)} $${fmt(amount)} → ${a.name} (теперь $${fmt(v)})`);
  return { ok: true, message: `${a.name}: ${moneyWord(mode)} $${fmt(amount)} → $${fmt(v)}` };
}
function moneyWord(mode) { return mode === 'add' ? 'начислено' : mode === 'sub' ? 'списано' : 'установлено'; }

/* вспомогательные обёртки для обработчиков */
function addMoneyAction(a, delta) {
  if (!a.name) return noPlayer();
  const v = addMoney(a.name, delta);
  return v === null ? { ok: false, error: 'Игрок не найден' } : { ok: true, message: `${a.name}: +$${fmt(delta)} → $${fmt(v)}` };
}
function setMoneyAction(a, value) {
  if (!a.name) return noPlayer();
  if (!rowOf(a.name)) return { ok: false, error: 'Игрок не найден' };
  const v = setMoney(a.name, value);
  return { ok: true, message: `${a.name}: баланс $${fmt(v)}` };
}
function allMoney(value, mode) {
  let n = 0;
  for (const row of onlineRows()) { setMoney(row.name, mode === 'add' ? row.money + value : value); n++; }
  return { ok: true, message: `Игроков обработано: ${n}` };
}
function tpPoint(a, key) {
  if (!a.name) return noPlayer();
  const p = TP_POINTS[key]; if (!p) return { ok: false, error: 'Точка не найдена' };
  return tpTo(a.name, p[0], p[1]);
}
function setGender(a, g) {
  if (!a.name) return noPlayer();
  db.prepare('UPDATE players SET gender = ? WHERE name = ?').run(g, a.name);
  const on = liveOf(a.name); if (on) { on.row.gender = g; pushPlayers(); }
  return { ok: true, message: `${a.name}: пол ${g === 'f' ? 'женский' : 'мужской'}` };
}

function expirePunishments() {
  const now = Date.now();
  const expire = db.transaction(() => {
    db.prepare("UPDATE players SET banned = 0, banned_until = 0, ban_reason = '' WHERE banned_until > 0 AND banned_until <= ?").run(now);
    db.prepare('UPDATE players SET muted = 0, muted_until = 0 WHERE muted_until > 0 AND muted_until <= ?').run(now);
    const expired = db.prepare('SELECT name, COUNT(*) AS n FROM timed_warns WHERE expires <= ? GROUP BY name').all(now);
    for (const r of expired) db.prepare('UPDATE players SET warns = MAX(0, warns - ?) WHERE name = ?').run(r.n, r.name);
    db.prepare('DELETE FROM timed_warns WHERE expires <= ?').run(now);
  });
  expire();
  for (const a of active.values()) {
    const row = q.byName.get(a.row.name); if (row) { a.row.muted = row.muted; a.row.muted_until = row.muted_until; a.row.warns = row.warns; }
  }
}

/** выполнить действие панели по id */
function adminAction(a) {
  const id = String(a.action || '');
  const h = ADMIN_HANDLERS[id] || ITEM_HANDLERS[id];
  if (!h) return { ok: false, error: 'Неизвестное действие: ' + id };
  const def = ADMIN_ACTIONS.find((x) => x.id === id) || ITEM_ACTIONS.find((x) => x.id === id);
  const name = String(a.name ?? '').trim();
  if (def && def.need && !name) return { ok: false, error: 'Сначала выберите игрока' };
  if (def && def.need) {
    const row = rowOf(name);
    if (!row) return { ok: false, error: 'Игрок не найден — обновите список' };
    // Newer panels send the immutable row ID as well as the nickname. This
    // closes the refresh/action race if the nickname was deleted and reused.
    if (a.playerId !== undefined && (!Number.isSafeInteger(a.playerId) || row.id !== a.playerId))
      return { ok: false, error: 'Игрок изменился — обновите список и выберите заново' };
  }
  let res;
  try { res = h({ ...a, name }); } catch (e) { res = { ok: false, error: String(e && e.message ? e.message : e) }; }
  adminLog(`${res && res.ok ? '✅' : '⚠️'} ${def ? def.t : id}${name ? ' · ' + name : ''}${res && res.message ? ' — ' + res.message : res && res.error ? ' — ' + res.error : ''}`);
  return res;
}

// In-game administration deliberately exposes a small allowlist, not the
// HTTP token or the destructive bulk/DB actions of the Colab panel.
const GAME_ADMIN_ACTIONS = new Set(['money_give','kick','ban','unban','warn','warns_clear','mute','unmute',
  'tp','tp_spawn','tp_beach','tp_player','admin_car','player_heal','player_feed','player_freeze','player_unfreeze','item_give','announce']);
const gameAdminAllowed = row => !!row && GAME_ADMIN_PLAYER_ID>0 && row.id===GAME_ADMIN_PLAYER_ID && normalizeLogin(row.name)==='kitty_kittys';
function clearGameWatch(ws, refresh=true) {
  if (!ws.gameWatch) return;
  clearTimeout(ws.gameWatch.timer); ws.gameWatch=null;
  if (refresh) pushPlayersNow();
}
function setGameWatch(ws, row, targetId) {
  if (!gameAdminAllowed(row)) return {ok:false,error:'forbidden'};
  if (targetId===null) { clearGameWatch(ws); return {ok:true}; }
  if (!Number.isSafeInteger(targetId) || targetId<1 || targetId===row.id) return {ok:false,error:'forbidden'};
  const peer=active.get(targetId), own=ws.courierPos, other=peer?.ws.courierPos, now=Date.now();
  const fresh=p=>p && now-p.at<=5000 && p.at<=now && !p.i;
  if (!peer || peer.ws.readyState!==WebSocket.OPEN || !fresh(own) || own.v || own.r || !fresh(other)) {
    clearGameWatch(ws); return {ok:false,error:'not_available'};
  }
  const previous=ws.gameWatch?.targetId;
  if (ws.gameWatch) clearTimeout(ws.gameWatch.timer);
  const lease={targetId,until:now+10000,timer:null};
  ws.gameWatch=lease;
  lease.timer=setTimeout(()=>{
    if (ws.gameWatch===lease) { clearGameWatch(ws); send(ws,{type:'game_admin_watch_expired'}); }
  },10000);
  if (previous!==targetId) {
    pushPlayersNow();
    const hidden=watchDecoy(ws,targetId);
    if (hidden) send(peer.ws,{type:'chat',id:row.id,name:nicknames.display(row.id,row.name),text:decoyState(row,hidden)});
    adminLog(`👁 игровая админка · #${row.id} наблюдает #${targetId}`);
  }
  return {ok:true,targetId};
}
db.exec(`CREATE TABLE IF NOT EXISTS game_admin_receipts (
  actor_id INTEGER NOT NULL, request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL, PRIMARY KEY(actor_id,request_id)
)`);
const getAdminReceipt=db.prepare('SELECT fingerprint,result_json FROM game_admin_receipts WHERE actor_id=? AND request_id=?');
const putAdminReceipt=db.prepare('INSERT INTO game_admin_receipts(actor_id,request_id,fingerprint,result_json,created_at) VALUES (?,?,?,?,?)');
function gameAdminState() {
  const rows=q.all.all(), players=rows.slice(0,500).map(p=>({id:p.id,name:nicknames.display(p.id,p.name),money:p.money,
    online:active.has(p.id),banned:!!p.banned,muted:!!p.muted}));
  return {ok:true,players,truncated:rows.length>players.length,
    items:ITEMS.map(([id,name,icon])=>({id,name,icon}))};
}
function executeGameAdmin(row,m) {
  const id=typeof m.requestId==='string' && /^[a-zA-Z0-9-]{16,80}$/.test(m.requestId) ? m.requestId : '';
  if (!id || typeof m.action!=='string' || !GAME_ADMIN_ACTIONS.has(m.action)) return {ok:false,error:'invalid'};
  const action=m.action, args={action};
  if (action!=='announce') {
    if (!Number.isSafeInteger(m.playerId) || m.playerId<1) return {ok:false,error:'invalid'};
    args.playerId=m.playerId;
  }
  if (action==='tp') {
    if (args.playerId!==row.id || !Number.isFinite(m.x) || !Number.isFinite(m.z) || m.x < -1120 || m.x > 1820 || m.z < -620 || m.z > 1920) return {ok:false,error:'invalid'};
    args.x=Math.round(m.x); args.z=Math.round(m.z);
  }
  if (action==='admin_car') {
    if (args.playerId!==row.id || typeof m.uid!=='string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(m.uid)) return {ok:false,error:'invalid'};
    args.uid=m.uid;
  }
  if (action==='money_give') {
    if (!['add','sub','set'].includes(m.mode) || !Number.isSafeInteger(m.amount) || m.amount<(m.mode==='set'?0:1) || m.amount>100000000) return {ok:false,error:'invalid'};
    args.amount=m.amount; args.mode=m.mode;
  }
  if (['ban','warn','mute'].includes(action)) {
    if (m.minutes!==undefined && (!Number.isSafeInteger(m.minutes) || m.minutes<1 || m.minutes>525600)) return {ok:false,error:'invalid'};
    if (m.minutes!==undefined) args.minutes=m.minutes;
    if (m.reason!==undefined && (typeof m.reason!=='string' || m.reason.length>120)) return {ok:false,error:'invalid'};
    args.reason=m.reason || '';
  }
  if (action==='item_give') {
    if (typeof m.item!=='string' || !ITEM_BY_ID.has(m.item) || !Number.isSafeInteger(m.qty) || m.qty<1 || m.qty>200) return {ok:false,error:'invalid'};
    args.item=m.item; args.qty=m.qty;
  }
  if (action==='tp_player') {
    if (args.playerId!==row.id || !Number.isSafeInteger(m.targetId) || m.targetId<1 || m.targetId===row.id) return {ok:false,error:'invalid'};
    args.targetId=m.targetId;
  }
  if (action==='announce') {
    if (typeof m.text!=='string' || !m.text.trim() || m.text.length>200) return {ok:false,error:'invalid'};
    args.text=m.text.trim();
  }
  // The canonical fingerprint uses immutable player IDs, not mutable names.
  // Lookup of an old receipt comes before looking up a potentially deleted
  // target: retrying the same operation can never act on a replacement row.
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify(args)).digest('hex');
  const outcome=db.transaction(()=>{
    const old=getAdminReceipt.get(row.id,id);
    if (old) return {result:old.fingerprint===fingerprint ? {...JSON.parse(old.result_json),replay:true,recorded:true} : {ok:false,error:'request_reused'},effect:null};
    const target=args.playerId ? q.byId.get(args.playerId) : null;
    let result, effect=null;
    const online=target && active.get(target.id)?.ws.readyState===WebSocket.OPEN;
    if (args.playerId && !target) result={ok:false,error:'Игрок не найден — обновите список'};
    else if ((action==='kick' || action==='ban') && args.playerId===row.id) result={ok:false,error:'Нельзя отключить или заблокировать собственный аккаунт'};
    else if (action==='money_give') {
      if (args.mode==='add' && target.money>MAX_MONEY-args.amount) result={ok:false,error:'Превышен максимальный баланс'};
      else {
        const next=args.mode==='add' ? target.money+args.amount : args.mode==='sub' ? Math.max(0,target.money-args.amount) : args.amount;
        q.adminMoney.run(next,target.name);
        result={ok:true,message:`${nicknames.display(target.id,target.name)}: наличные $${fmt(next)}`};
        effect={kind:'money',id:target.id};
      }
    } else if (action==='ban') {
      const reason=args.reason || 'Нарушение правил', until=punishmentUntil(args.minutes);
      q.ban.run(reason,target.name);
      db.prepare('UPDATE players SET banned_until=? WHERE id=?').run(until,target.id);
      result={ok:true,message:'Блокировка сохранена'}; effect={kind:'ban',id:target.id,reason};
    } else if (action==='unban') {
      q.unban.run(target.name); result={ok:true,message:'Блокировка снята'}; effect={kind:'refresh',id:target.id};
    } else if (action==='warn') {
      const warns=(target.warns||0)+1, until=punishmentUntil(args.minutes);
      q.warn.run(warns,target.name);
      if (until) db.prepare('INSERT INTO timed_warns(name,expires) VALUES (?,?)').run(target.name,until);
      result={ok:true,message:`Предупреждений: ${warns}`}; effect={kind:'warn',id:target.id,warns};
    } else if (action==='warns_clear') {
      q.warn.run(0,target.name); db.prepare('DELETE FROM timed_warns WHERE name=?').run(target.name);
      result={ok:true,message:'Предупреждения сняты'}; effect={kind:'refresh',id:target.id};
    } else if (action==='mute' || action==='unmute') {
      const until=action==='mute' ? punishmentUntil(args.minutes) : 0;
      db.prepare('UPDATE players SET muted=?,muted_until=? WHERE id=?').run(action==='mute'?1:0,until,target.id);
      result={ok:true,message:action==='mute'?'Чат запрещён':'Чат разрешён'}; effect={kind:'refresh',id:target.id};
    } else if (action==='announce') {
      const text='📢 '+args.text;
      q.log.run('СИСТЕМА',text,Date.now()); result={ok:true,message:'Объявление сохранено и отправлено'}; effect={kind:'announce',text};
    } else if (!online) result={ok:false,error:'Игрок не в сети'};
    else if (action==='kick') { result={ok:true,message:'Игрок отключён'}; effect={kind:'kick',id:target.id}; }
    else if (action==='player_heal' || action==='player_feed' || action==='player_freeze' || action==='player_unfreeze') {
      const act=action.slice('player_'.length);
      result={ok:true,message:'Команда отправлена игре (применение не подтверждено)'}; effect={kind:'command',id:target.id,act};
    } else if (action==='item_give') {
      result={ok:true,message:'Команда выдачи отправлена игре (применение не подтверждено)'};
      effect={kind:'command',id:target.id,act:'item',extra:{mode:'give',item:args.item,qty:args.qty}};
    } else if (action==='admin_car') {
      result={ok:true,message:'Команда доставки машины отправлена игре (применение не подтверждено)'};
      effect={kind:'command',id:target.id,act:'admin_car',extra:{uid:args.uid}};
    } else if (action==='tp' || action==='tp_spawn' || action==='tp_beach' || action==='tp_player') {
      let pos=action==='tp' ? [args.x,args.z] : action==='tp_spawn' ? TP_POINTS.spawn : action==='tp_beach' ? TP_POINTS.beach : null;
      if (action==='tp_player') {
        const peer=active.get(args.targetId), st=peer?.ws.courierPos;
        if (st && Date.now()-st.at<=15000 && !st.i && st.x>=-1120 && st.x<=1820 && st.z>=-620 && st.z<=1920) pos=[st.x,st.z];
      }
      if (!pos) result={ok:false,error:'Нет свежей позиции игрока на улице'};
      else {
        result={ok:true,message:'Команда телепорта отправлена игре (применение не подтверждено)'};
        effect={kind:'command',id:target.id,act:'tp',extra:{x:Math.round(pos[0]),z:Math.round(pos[1])}};
      }
    } else result={ok:false,error:'invalid'};
    // Only SQLite mutations and this receipt are inside the transaction. No
    // socket, live-row or FROZEN side effect can escape a failed commit.
    putAdminReceipt.run(row.id,id,fingerprint,JSON.stringify(result),Date.now());
    // The marker is sent only after this transaction commits. The browser must
    // retain its recovery hint on an unrecorded error, even if the error occurs
    // after a commit and the server cannot report the outcome yet.
    return {result:{...result,recorded:true},effect};
  })();
  if (outcome.effect) {
    // Live packets are deliberately best effort: the receipt prevents a lost
    // reply from reissuing one, but cannot prove that a client applied/saved it.
    const e=outcome.effect;
    try {
      if (e.kind==='announce') broadcast({type:'chat',name:'СИСТЕМА',text:e.text});
      else {
        const live=active.get(e.id), fresh=q.byId.get(e.id);
        if (live && fresh) {
          Object.assign(live.row,fresh);
          if (e.kind==='money') send(live.ws,{type:'adm',act:'money',reason:'admin',money:fresh.money,cashEpoch:fresh.cash_epoch});
          else if (e.kind==='warn') send(live.ws,{type:'adm',act:'toast',text:`⚠️ Предупреждение (${e.warns}) от администратора`});
          else if (e.kind==='ban') kickPlayer(fresh.name,'Вы забанены: '+e.reason);
          else if (e.kind==='kick') kickPlayer(fresh.name,'Вас отключил администратор');
          else if (e.kind==='command') {
            if (e.act==='freeze') FROZEN.add(fresh.name.toLowerCase());
            else if (e.act==='unfreeze') FROZEN.delete(fresh.name.toLowerCase());
            send(live.ws,{type:'adm',act:e.act,...e.extra});
          }
        }
        if (e.kind==='money' || e.kind==='refresh' || e.kind==='ban' || e.kind==='kick') pushPlayers();
      }
    } catch (e) { console.error('[game-admin] committed, live delivery failed:',e.message); }
  }
  if (!outcome.result.replay) adminLog(`🎮 игровая админка · владелец #${row.id} · ${action}${args.playerId ? ' · игрок #'+args.playerId : ''} · ${outcome.result.ok?'готово':'отказ'}`);
  return outcome.result;
}

/* ---------- публичный адрес туннеля (ngrok / Cloudflare / PUBLIC_URL) ---------- */
function httpGetJson(port, path, timeout = 900) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path, timeout }, (r) => {
      let data = '';
      r.on('data', (c) => { data += c; if (data.length > 2e5) r.destroy(); });
      r.on('end', () => { try { resolve(JSON.parse(data)); } catch { resolve(null); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}
async function tunnelInfo() {
  if (TEST_MODE) {
    // Never discover a different, possibly production ngrok running in the
    // same Colab runtime. The isolated launcher writes only its own quick URL.
    let url = '';
    try { url = fs.readFileSync(process.env.LOS_TEST_PUBLIC_URL_FILE || '', 'utf8').trim(); } catch { /* not ready */ }
    if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(url)) url = '';
    return { ok: true, url, ws: url ? toWs(url) : '', source: 'isolated-test' };
  }
  // 1) адрес, заданный вручную в Colab
  const env = String(process.env.PUBLIC_URL || '').trim();
  if (env) return { ok: true, url: env, ws: toWs(env), source: 'PUBLIC_URL' };
  // The one-cell launcher must not mistake an unrelated ngrok on port 4040
  // for its own tunnel when its connection attempt failed.
  if (process.env.LOS_PUBLIC_URL_ONLY === '1') return { ok: true, url: '', ws: '', source: 'none' };
  // 2) локальный API ngrok
  const t = await httpGetJson(4040, '/api/tunnels');
  const list = (t && Array.isArray(t.tunnels)) ? t.tunnels : [];
  const https = list.find((x) => String(x.public_url || '').startsWith('https://')) || list[0];
  if (https && https.public_url) {
    const url = String(https.public_url);
    return { ok: true, url, ws: toWs(url), source: 'ngrok' };
  }
  return { ok: true, url: '', ws: '', source: 'none' };
}
function toWs(u) { return String(u).trim().replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:'); }

/* ---------- публикация актуального адреса в GitHub (одна постоянная ссылка) ---------- */
function ghRequest(method, path, body) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const req = https.request({
      host: 'api.github.com', path, method,
      headers: {
        'User-Agent': 'los-gorod-server',
        Accept: 'application/vnd.github+json',
        Authorization: `token ${GH_TOKEN}`,
        'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
      },
      timeout: 9000,
    }, (r) => {
      let out = '';
      r.on('data', (c) => { out += c; if (out.length > 5e5) r.destroy(); });
      r.on('end', () => { let parsed = null; try { parsed = JSON.parse(out); } catch { /* не JSON */ } resolve({ status: r.statusCode || 0, body: parsed }); });
    });
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: null }); });
    req.on('error', () => resolve({ status: 0, body: null }));
    if (data) req.write(data);
    req.end();
  });
}

/** записать актуальный адрес туннеля в server/live.json репозитория */
async function publishLive() {
  if (TEST_MODE) return { ok: false, error: 'Публикация отключена в тестовом режиме' };
  if (!GH_TOKEN) return { ok: false, error: 'Нет GH_TOKEN: впишите токен GitHub (право contents:write) в Colab-панели' };
  const t = await tunnelInfo();
  if (!t.url && !t.ws) return { ok: false, error: 'Туннель не найден: поднимите ngrok или задайте PUBLIC_URL' };
  const doc = { url: t.url, ws: t.ws, updated: Date.now(), source: t.source, server: 'los-gorod' };
  const content = Buffer.from(JSON.stringify(doc, null, 2) + '\n', 'utf8').toString('base64');
  const path = `/repos/${GH_REPO}/contents/${LIVE_PATH}`;
  const cur = await ghRequest('GET', `${path}?ref=${encodeURIComponent(GH_BRANCH)}`);
  const sha = cur.body && cur.body.sha ? String(cur.body.sha) : '';
  const put = await ghRequest('PUT', path, { message: 'server: актуальный адрес сервера', content, branch: GH_BRANCH, ...(sha ? { sha } : {}) });
  if (put.status === 200 || put.status === 201) {
    const link = t.ws ? `${GAME_SITE}?srv=${encodeURIComponent(t.ws)}` : GAME_SITE;
    console.log(`[live] опубликован адрес ${t.ws || t.url}`);
    return { ok: true, url: t.url, ws: t.ws, link, site: GAME_SITE, updated: doc.updated };
  }
  if (!put.status) return { ok: false, error: 'GitHub не ответил: проверьте интернет в Colab' };
  if (put.status === 401 || put.status === 403) return { ok: false, error: 'GitHub отклонил токен: нужен fine-grained token с правом Contents: Read and write' };
  if (put.status === 404) return { ok: false, error: `Репозиторий ${GH_REPO} или ветка ${GH_BRANCH} не найдены` };
  return { ok: false, error: `GitHub вернул ${put.status}${put.body && put.body.message ? ': ' + put.body.message : ''}` };
}

/* ---------- ИИ-помощника больше нет: ни чата с моделью, ни лимитов запросов ---------- */

/** Serve only the built test client's same-origin public images/video, never
 * arbitrary source, Drive or server files. Video supports browser byte ranges. */
function serveTestAsset(req, res, pathname) {
  if (!TEST_MODE || !TEST_CLIENT_HTML || !['GET', 'HEAD'].includes(req.method)) return false;
  const match = /^\/(?:media|1)\/[a-z0-9_-]+\.(png|jpe?g|mp4)$/i.exec(pathname);
  if (!match) return false;
  let file, info;
  try {
    const root = fs.realpathSync(path.dirname(TEST_CLIENT_HTML));
    file = fs.realpathSync(path.join(root, pathname.slice(1)));
    if (!file.startsWith(root + path.sep)) throw new Error('outside test build');
    info = fs.statSync(file);
    if (!info.isFile()) throw new Error('not a file');
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Тестовый файл не найден.');
    return true;
  }
  const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', mp4: 'video/mp4' }[match[1].toLowerCase()];
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' };
  let start = 0, end = info.size - 1, status = 200;
  if (req.headers.range) {
    const range = /^bytes=(\d*)-(\d*)$/i.exec(req.headers.range.trim());
    if (range && (range[1] || range[2])) {
      if (!range[1]) {
        const suffix = Number(range[2]);
        start = Number.isSafeInteger(suffix) && suffix > 0 ? Math.max(0, info.size - suffix) : info.size;
      } else {
        start = Number(range[1]);
        if (range[2]) end = Number(range[2]);
      }
    } else start = info.size;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= info.size || end < start) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${info.size}` });
      res.end();
      return true;
    }
    end = Math.min(end, info.size - 1);
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
  }
  headers['Content-Length'] = Math.max(0, end - start + 1);
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || !info.size) res.end();
  else fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/play' || url.pathname === '/') && TEST_MODE && TEST_CLIENT_HTML) {
    try {
      const html = fs.readFileSync(TEST_CLIENT_HTML);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : html);
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Тестовый клиент не собран.');
    }
    return;
  }
  if (serveTestAsset(req, res, url.pathname)) return;
  if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Los-Gorod server OK'); return; }
  // служебные ручки для игры и панели: по ним клиент понимает, что именно не работает
  if (req.method === 'OPTIONS') { json(res, 204, {}); return; }
  if (url.pathname === '/health') {
    json(res, 200, { ok: true, online: active.size, uptime: Math.round(process.uptime()), maintenance: MAINTENANCE, build: BUILD, caps: { state: 1, adm: 1 } });
    return;
  }
  // объявления на щитах: публичная ручка, клиент забирает их до входа в игру
  if (req.method === 'GET' && url.pathname === '/ads') {
    json(res, 200, { ok: true, ads: adsMap(), boards: BILLBOARDS, ttl: AD_TTL, time: Date.now() });
    return;
  }
  if (url.pathname === '/version' || url.pathname === '/diag') {
    // один запрос — весь диагноз: жив ли сервер, какая сборка, сколько игроков,
    // принимает ли он админ-токен. Игра показывает это в окне «Нет связи».
    json(res, 200, {
      ok: true, server: 'los-gorod', build: BUILD, version: SERVER_VERSION,
      ...(TEST_MODE ? { test: true } : {}),
      ...(RUNTIME_ID ? { instance: RUNTIME_ID } : {}),
      uptime: Math.round(process.uptime()), online: active.size, maintenance: MAINTENANCE,
      admin: true, ws: true, time: Date.now(),
    });
    return;
  }
  if (!url.pathname.startsWith('/admin')) {
    json(res, 404, { ok: false, error: 'not found', hint: 'Это не игровой сервер: проверьте адрес туннеля' });
    return;
  }
  const token = url.searchParams.get('token') || req.headers['x-admin-token'];
  if (token !== ADMIN_TOKEN) { json(res, 403, { ok: false, error: 'Нет доступа: проверьте аккаунт и пароль' }); return; }
  if (req.method === 'GET' && url.pathname === '/admin/tunnel') {
    tunnelInfo().then((t) => json(res, 200, t)).catch(() => json(res, 200, { ok: true, url: '', ws: '', source: 'none' }));
    return;
  }
  if (url.pathname === '/admin/publish') {
    publishLive().then((r) => {
      if (r.ok) console.log(`[publish] постоянная ссылка: ${r.site || GAME_SITE}`);
      json(res, 200, r);
    }).catch((e) => json(res, 200, { ok: false, error: String(e && e.message ? e.message : e) }));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/admin/state') { expirePunishments(); json(res, 200, adminState()); return; }
  if (url.pathname === '/admin/money') {
    if (req.method === 'POST') {
      const body = await readBody(req);
      const cfg = setMoneyCfg(body || {});
      adminLog(`⚙️ настройки денег: $${fmt(cfg.amount)} · потолок $${fmt(cfg.cap)} · шаг $${fmt(cfg.step)}`);
      json(res, 200, { ok: true, money: cfg, rows: moneySettingsRows() });
      return;
    }
    json(res, 200, { ok: true, money: moneyCfg(), rows: moneySettingsRows() });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/admin/log') { json(res, 200, { ok: true, log: ADMIN_LOG.slice(-200) }); return; }
  // Админский журнал общего игрового чата, постранично по ID: без обрезания
  // истории и без OFFSET, который теряет сообщения при новых записях.
  if (req.method === 'GET' && url.pathname === '/admin/chat-log') {
    const parse = (key, fallback, max) => {
      const raw = url.searchParams.get(key);
      if (raw === null || raw === '') return fallback;
      if (!/^\d+$/.test(raw)) return null;
      const n = Number(raw); return Number.isSafeInteger(n) && n >= 0 && n <= max ? n : null;
    };
    const since=parse('since',0,Number.MAX_SAFE_INTEGER), until=parse('until',Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER);
    const before=parse('before',Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER), limit=parse('limit',100,200);
    if (since===null || until===null || before===null || limit===null || limit<1 || since>until) { json(res,400,{ok:false,error:'Неверный период или страница'}); return; }
    const rows=db.prepare("SELECT id,name,text,t FROM chat_log WHERE id < ? AND t >= ? AND t <= ? AND text NOT LIKE '§%' ORDER BY id DESC LIMIT ?").all(before,since,until,limit+1);
    const more=rows.length>limit; if(more)rows.pop();
    json(res,200,{ok:true,rows,nextBefore:more ? rows[rows.length-1].id : null}); return;
  }
  if (req.method === 'GET' && url.pathname === '/admin/actions') { json(res, 200, { ok: true, groups: ADMIN_GROUPS, actions: ADMIN_ACTIONS }); return; }
  // 🎁 каталог предметов и кнопки выдачи (отдельно от 100 кнопок сервера)
  if (req.method === 'GET' && url.pathname === '/admin/items') {
    json(res, 200, {
      ok: true, groups: ITEM_GROUPS, groupTitles: ITEM_GROUPS_TITLES,
      items: ITEMS.map(([id, name, icon, price, g]) => ({ id, name, icon, price, g })),
      actions: ITEM_ACTIONS, kits: Object.keys(KITS),
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/admin/inventory') {
    const name = String(url.searchParams.get('name') || '').trim();
    if (!name) { json(res, 200, { ok: false, error: 'Нужен ник' }); return; }
    const inv = invOf(name) || {};
    json(res, 200, { ok: true, name, items: inv, rows: invRows(name), live: !!liveOf(name) });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/admin/action') {
    const body = await readBody(req);
    try { json(res, 200, adminAction(body || {})); }
    catch (e) { json(res, 200, { ok: false, error: String(e && e.message ? e.message : e) }); }
    return;
  }
  json(res, 404, { ok: false, error: 'not found' });
});

// падение не должно выглядеть как «сервер просто исчез»: пишем причину и выходим
// с кодом 1 — Colab-ячейка сторожа перезапускает процесс, а лог остаётся читаемым
process.on('uncaughtException', (e) => {
  console.error('[fatal] необработанная ошибка:', e && e.stack ? e.stack : e);
  process.exit(1);
});
process.on('unhandledRejection', (e) => {
  console.error('[fatal] необработанный Promise:', e && e.stack ? e.stack : e);
  process.exit(1);
});

const wss = new WebSocket.Server({ server, maxPayload: 1100000 });

wss.on('connection', (ws) => {
  // Availability probes can distinguish maintenance without sending credentials.
  send(ws, { type: 'hello', accounts: 1, maintenance: MAINTENANCE });
  let me = null, account = null, authBusy = false, kioskOwnersRequestAt = 0, cashEpochAtLogin = 0;
  ws.on('message', async (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }

    if (m.type === 'login') {
      if (me || authBusy) return;
      const name = typeof m.name === 'string' ? m.name.normalize('NFKC').trim() : '';
      if (!allowLogin(name)) return send(ws, { type: 'error', code: 'auth', text: 'Слишком много попыток. Подождите минуту.' });
      if (!['login', 'register'].includes(m.mode)) return send(ws, { type: 'error', code: 'auth', text: 'Войдите с паролем через планшет' });
      if (authJobs >= 8) return send(ws, { type: 'error', code: 'auth', text: 'Сервер занят, попробуйте ещё раз' });
      // Old player rows are preserved, not claimed by whoever registers their
      // name first. The support recovery procedure must verify their owner.
      if (m.mode === 'register' && nicknames.isTaken(name))
        return send(ws, { type: 'error', code: 'auth', text: 'Этот ник уже занят. Если это ваш старый аккаунт, обратитесь к администратору.' });
      authBusy = true; authJobs++;
      let result;
      try { result = m.mode === 'register' ? await accounts.register(name, m.password, m.backup || '', () => !nicknames.isTaken(name)) : await accounts.login(name, m.password); }
      catch (e) { console.error('[auth]', e.message); authBusy = false; authJobs--; return send(ws, { type: 'error', code: 'auth', text: 'Ошибка авторизации' }); }
      authBusy = false; authJobs--;
      if (ws.readyState !== WebSocket.OPEN) return;
      if (!result.ok) return send(ws, { type: 'error', code: 'auth', text: result.error === 'exists' ? 'Этот ник уже занят' : result.error === 'invalid' ? 'Проверьте ник и пароль: минимум 10 символов' : 'Неверный ник или пароль' });
      expirePunishments();
      let row = q.byName.get(result.login);
      // A missing player row for an existing snapshot is not a new character.
      // Creating a default row would replace its saved cash on login/autosave.
      // Fail closed until the operator verifies and restores the missing row.
      if (!row && result.state !== null) {
        return send(ws, { type: 'error', code: 'player_recovery', text: 'Вход приостановлен: данные игрока требуют восстановления. Обратитесь к администратору; сохранение не изменено.' });
      }
      if (!row) { q.create.run(result.login, m.gender === 'f' ? 'f' : 'm', Date.now()); row = q.byName.get(result.login); }
      if (row.banned) return send(ws, { type: 'error', code: 'banned', text: row.ban_reason || 'Вы забанены' });
      if (MAINTENANCE && !row.is_admin) return send(ws, { type: 'error', code: 'maintenance', text: 'Сервер на техобслуживании — зайдите позже' });
      // один игрок — одна сессия: старую сессию закрываем и пускаем новую.
      // Раньше второй вход отклонялся, и после перезагрузки страницы игрок не мог зайти,
      // пока сервер не заметит мёртвый сокет.
      const busy = onlineByName(row.name);
      if (busy && busy.ws !== ws) {
        send(busy.ws, { type: 'error', code: 'replaced', text: 'Вход выполнен с другого устройства — эта сессия закрыта' });
        try { busy.ws.close(); } catch { /* */ }
        active.delete(busy.row.id);
      }
      // The asynchronous password check may have overlapped a save or bank
      // operation from the old session. Read again only after replacing it.
      account = accounts.read(result.login);
      row = q.byName.get(result.login);
      if (!account.ok || !row) return send(ws, {type:'error',code:'auth',text:'Не удалось загрузить аккаунт'});
      // деньги — только серверные: локальный сейв клиента в онлайн не переносится
      radioRegistry.remove(row.id);
      cashEpochAtLogin = row.cash_epoch;
      me = row; active.set(row.id, { ws, row }); ws.playerId = row.id;
      // Retain the authenticated spelling only for legacy gift addressing.
      // It is sent back exclusively to this socket, not to other players.
      ws.giftLogin = typeof m.name==='string' && m.name.length<=64 ? m.name : row.name;
      console.log(`[login] ${row.name} вошёл (онлайн: ${active.size})`);
      let hamsterSnapshot=null;
      try { hamsterSnapshot=hamsterWorld?.snapshot() ?? null; } catch (e) { console.error('[hamster] state unavailable:',e.message); }
      send(ws, { type: 'login_success', hamster: hamsterSpawn(), hamsterWorld: hamsterSnapshot, accountState: account.state, accountRevision: account.revision, accountSaveId: account.saveId, cashEpoch: row.cash_epoch, caps: { state: 1, peds: 1, adm: 1, relay: 1, accounts: 1, saveIds: 1, cashEpoch: 1, bank: bank ? 1 : 0, courier: courier ? 1 : 0, notices: notices ? 1 : 0, noticeIds: notices ? 1 : 0, voice: 1, radio: 1, fullPlayers: 1, offlineVehicles: offlineVehicles ? 1 : 0, hamsterWorld: hamsterSnapshot ? 1 : 0, nickname: 1, gameAdmin: gameAdminAllowed(row) ? 1 : 0 }, player: {
        id: row.id, name: nicknames.display(row.id,row.name), gender: row.gender, money: row.money,
        x: row.pos_x, z: row.pos_z, rot: row.pos_rot, number: row.car_number, carNumber: row.car_number,
      } });
      // Freeze is a client command but its runtime flag also applies if the
      // administrator selected an offline player or the player reconnects.
      if (FROZEN.has(row.name.toLowerCase())) send(ws, { type: 'adm', act: 'freeze' });
      pushPlayers();
      send(ws, { type: 'ads', ads: adsMap(), boards: BILLBOARDS, ttl: AD_TTL });
      return;
    }

    if (!me || active.get(me.id)?.ws !== ws) return;
    const row = me;

    if (m.type==='game_admin_watch') {
      const requestId=typeof m.requestId==='string' && /^[a-zA-Z0-9-]{16,80}$/.test(m.requestId) ? m.requestId : '';
      if (!requestId) return;
      const result=setGameWatch(ws,row,m.targetId);
      return send(ws,{type:'game_admin_watch_result',requestId,...result});
    }
    if (m.type==='game_admin_state' || m.type==='game_admin_action') {
      const requestId=typeof m.requestId==='string' && /^[a-zA-Z0-9-]{16,80}$/.test(m.requestId) ? m.requestId : '';
      const kind=m.type==='game_admin_state'?'state':'action';
      const reply=result=>send(ws,{type:'game_admin_result',requestId,kind,...result});
      if (!requestId) return reply({ok:false,error:'invalid'});
      if (!gameAdminAllowed(row)) return reply({ok:false,error:'forbidden'});
      try { return reply(kind==='state' ? gameAdminState() : executeGameAdmin(row,m)); }
      catch(e) { console.error('[game-admin] action failed:',e.message); return reply({ok:false,error:'storage'}); }
    }

    // A cosmetic nickname never changes the login key or ownership records.
    // Password verification is asynchronous, so re-check the exact live socket
    // before reserving a name and publishing it to other players.
    if (m.type === 'nickname_get' || m.type === 'nickname_change') {
      const requestId=typeof m.requestId==='string' && /^[a-zA-Z0-9-]{1,80}$/.test(m.requestId) ? m.requestId : '';
      const reply=result=>send(ws,{type:'nickname_result',requestId,action:m.type==='nickname_get'?'get':'change',...result});
      if (!requestId) return reply({ok:false,error:'invalid'});
      if (m.type==='nickname_get') return reply({ok:true,nickname:nicknames.display(row.id,row.name)});
      if (authBusy || !allowLogin(row.name) || authJobs>=8) return reply({ok:false,error:'slow'});
      if (typeof m.password!=='string' || m.password.length>256 || typeof m.nickname!=='string' || m.nickname.length>64)
        return reply({ok:false,error:'invalid'});
      authBusy=true; authJobs++;
      let result={ok:false,error:'credentials'};
      try {
        const verified=await accounts.login(account.login,m.password);
        if (verified.ok && active.get(row.id)?.ws===ws && ws.readyState===WebSocket.OPEN)
          result=nicknames.change(row.id,m.nickname);
      } catch { result={ok:false,error:'unavailable'}; }
      authBusy=false; authJobs--;
      if (active.get(row.id)?.ws!==ws || ws.readyState!==WebSocket.OPEN) return;
      if (result.ok) { kioskOwnersCache=null; pushPlayers(); pushAds(); }
      return reply(result);
    }

    // A client subscribes to one location-specific board while it is open.
    // The present protocol does not have server-authoritative interiors: this
    // validates identity/rate/text, not physical player proximity.
    if (m.type === 'notice_list' || m.type === 'notice_post') {
      const time = Date.now();
      // Older clients omit requestId. Echo a bounded valid ID when supplied so
      // a delayed reply cannot be mistaken for a later publication attempt.
      const requestId=typeof m.requestId === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(m.requestId) ? {requestId:m.requestId} : {};
      if (!validBoard(m.board)) return send(ws, {type:'notice_result', board:'', ...requestId, ok:false, error:'invalid'});
      if (!notices) return send(ws, {type:'notice_result', board:m.board, ...requestId, ok:false, error:'storage'});
      if (m.type === 'notice_list') {
        if (ws.noticeListAt && time-ws.noticeListAt < 500) return;
        ws.noticeListAt=time; ws.noticeBoard=m.board;
        try { send(ws, {type:'notice_list', board:m.board, notices:notices.list(m.board)}); }
        catch (e) { console.error('[notices] list:', e.message); send(ws,{type:'notice_result',board:m.board,ok:false,error:'storage'}); }
        return;
      }
      if (ws.noticePostAt && time-ws.noticePostAt < 1000) return send(ws,{type:'notice_result',board:m.board,...requestId,ok:false,error:'slow'});
      ws.noticePostAt=time;
      expirePunishments();
      if (row.muted || (GLOBAL_MUTE && !row.is_admin)) return send(ws,{type:'notice_result',board:m.board,...requestId,ok:false,error:'muted'});
      try {
        const result=notices.post(row.id,nicknames.display(row.id,row.name),m.board,m.text);
        send(ws,{type:'notice_result',board:m.board,...requestId,...result});
        if (result.ok) {
          const payload={type:'notice_list',board:m.board,notices:notices.list(m.board)};
          for (const peer of active.values()) if (peer.ws.noticeBoard===m.board) send(peer.ws,payload);
        }
      } catch (e) { console.error('[notices] post:',e.message); send(ws,{type:'notice_result',board:m.board,...requestId,ok:false,error:'storage'}); }
      return;
    }

    // Только общая анимация, без выплат: координаты движения пока поступают от клиента.
    if (m.type === 'hamster_pet') {
      const now=Date.now();
      if (ws.hamsterPetAt && now-ws.hamsterPetAt<1000) return;
      ws.hamsterPetAt=now;
      if (!hamsterWorld) { send(ws,{type:'hamster_pet_result',ok:false,error:'storage'}); return; }
      let result;
      try { result=hamsterWorld.pet(row.id,{x:row.pos_x,z:row.pos_z},now); }
      catch (e) { console.error('[hamster] failed to save event:',e.message); send(ws,{type:'hamster_pet_result',ok:false,error:'storage'}); return; }
      if (!result.ok) { send(ws,{type:'hamster_pet_result',ok:false,error:result.error}); return; }
      for (const player of active.values()) send(player.ws,{type:'hamster_world',world:result.world});
      return;
    }

    if (m.type === 'offline_vehicles_request') {
      const now=Date.now();if(ws.offlineVehiclesAt && now-ws.offlineVehiclesAt<1500)return;
      ws.offlineVehiclesAt=now;
      try {
        if (!offlineVehicles) return send(ws,{type:'offline_vehicles',ok:false,owners:[]});
        send(ws,{type:'offline_vehicles',ok:true,owners:offlineVehicles.nearby(row.pos_x,row.pos_z,new Set(active.keys()))});
      }
      catch(e) { console.error('[vehicles] snapshot failed:',e.message);send(ws,{type:'offline_vehicles',ok:false,owners:[]}); }
      return;
    }

    // Voice signaling is routed only to the target; never broadcast SDP/ICE.
    // Both browsers opt in and independently check proximity. This is not a
    // trusted distance guarantee: ordinary player positions are client supplied.
    if (m.type === 'voice_signal') {
      const now=Date.now();
      if (!ws.voiceRate || now-ws.voiceRate.time>=1000) ws.voiceRate={time:now,count:0};
      if (++ws.voiceRate.count>60 || !Number.isSafeInteger(m.to) || m.to===row.id || !m.signal || typeof m.signal!=='object' || Array.isArray(m.signal)) return;
      const signal=m.signal, kind=signal.kind;
      if (!['hello','offer','answer','ice','bye'].includes(kind) || JSON.stringify(signal).length>12000) return;
      const target=active.get(m.to); if(!target) return;
      if (watchDecoy(ws,m.to) || watchDecoy(target.ws,row.id)) return;
      if(kind!=='bye' && Math.hypot(row.pos_x-target.row.pos_x,row.pos_z-target.row.pos_z)>55) return;
      send(target.ws,{type:'voice_signal',from:row.id,signal}); return;
    }

    if (m.type === 'radio_update') {
      const now = Date.now();
      if (now - (ws.radioUpdateAt || 0) < 300) return;
      ws.radioUpdateAt = now;
      radioRegistry.update(row.id, m.radio, now);
      return;
    }
    if (m.type === 'radio_list') {
      const now = Date.now();
      if (now - (ws.radioListAt || 0) < 500) return;
      ws.radioListAt = now;
      const radios=radioRegistry.snapshot(now).filter(r=>!watchDecoy(active.get(r.owner)?.ws || {},row.id));
      send(ws, { type: 'radio_list', radios, serverTime: now });
      return;
    }

    if (m.type === 'kiosk_owners') {
      const now = Date.now();
      if (now - kioskOwnersRequestAt < 4000) return;
      kioskOwnersRequestAt = now;
      if (!kioskOwnersCache || now - kioskOwnersAt >= 5000) { kioskOwnersCache = readKioskOwners(db); kioskOwnersAt = now; }
      const owners=kioskOwnersCache.owners.map(o=>({...o,name:o.name ? nicknames.displayCanonical(o.name) : o.name}));
      return send(ws, { type: 'kiosk_owners', ...kioskOwnersCache, owners });
    }

    // Bank ownership comes exclusively from the authenticated session. A
    // recipient can be offline; their ledger is not part of account snapshots.
    if (m.type === 'bank_get') {
      try { return send(ws,{type:'bank_balance',...(bank ? bank.view(account.login) : {ok:false,error:'unavailable'})}); }
      catch(e) { console.error('[bank] view:',e.message); return send(ws,{type:'bank_balance',ok:false,error:'storage'}); }
    }
    if (m.type === 'bank_operation') {
      if (!bank) return send(ws,{type:'bank_result',ok:false,error:'unavailable',requestId:m.request?.requestId});
      try {
        const result=bank.execute(account.login,m.request);
        if (result.ok && !result.replay) {
          const fresh=q.byName.get(row.name); if (fresh) row.money=fresh.money;
          pushPlayers();
          if (result.recipient) {
            const target=onlineByName(result.recipient);
            if (target) send(target.ws,{type:'bank_balance',...bank.view(result.recipient)});
          }
        }
        return send(ws,{type:'bank_result',...result});
      } catch(e) { console.error('[bank] operation:',e.message); return send(ws,{type:'bank_result',ok:false,error:'storage',requestId:m.request?.requestId}); }
    }
    if (m.type === 'bank_recover') {
      try { return send(ws,{type:'bank_recovery',...(bank ? bank.recover(account.login,m.request) : {ok:false,error:'unavailable',requestId:m.request?.requestId})}); }
      catch(e) { console.error('[bank] recovery:',e.message); return send(ws,{type:'bank_recovery',ok:false,error:'storage',requestId:m.request?.requestId}); }
    }

    // These positions are recently reported by clients, not an authoritative
    // physics simulation. The ledger nevertheless requires two distinct live
    // authenticated players in the same location for a handoff.
    if (m.type === 'courier_list') {
      try { return send(ws,{type:'courier_list',...(courier ? courier.list(account.login) : {ok:false,error:'unavailable'}),revision:accounts.read(account.login).revision}); }
      catch(e) { console.error('[courier] list:',e.message); return send(ws,{type:'courier_list',ok:false,error:'storage'}); }
    }
    if (['courier_claim','courier_pickup','courier_deliver','courier_cancel'].includes(m.type)) {
      const action=m.type.slice(8), id=typeof m.id==='string' ? m.id : '';
      if (!courier) return send(ws,{type:'courier_result',action,orderId:id,ok:false,error:'unavailable'});
      const fresh = p => p && Date.now()-p.at<=5000 && p.at<=Date.now() && !p.v && !p.r;
      try {
        let result;
        if (action==='claim') result=courier.claim(account.login,id);
        else if (action==='cancel') result=courier.cancel(account.login,id);
        else if (action==='pickup') result=courier.pickup(account.login,id,from=>fresh(ws.courierPos) && ws.courierPos.i===`${from}::`);
        else result=courier.deliver(account.login,id,buyer=>{
          const other=onlineByName(buyer)?.ws, a=ws.courierPos, b=other?.courierPos;
          return !!other && other!==ws && fresh(a) && fresh(b) && a.i===b.i && Math.abs(a.y-b.y)<=1.5 && Math.hypot(a.x-b.x,a.z-b.z)<=3.2;
        });
        send(ws,{type:'courier_result',action,orderId:id,...result});
        return send(ws,{type:'courier_list',...courier.list(account.login),revision:accounts.read(account.login).revision});
      } catch(e) { console.error('[courier] action:',e.message); return send(ws,{type:'courier_result',action,orderId:id,ok:false,error:'storage'}); }
    }

    if (m.type === 'account_save') {
      const value = Number(m.state?.money);
      if (!Number.isFinite(value)) return send(ws, { type: 'account_saved', ok: false, error: 'invalid', saveId: m.saveId });
      let result;
      try { result = db.transaction(() => {
        const current = accounts.read(account.login);
        // The old revision may be a replay of an already acknowledged save;
        // accounts.save verifies the exact ID and snapshot without writing.
        if (!current.ok || current.revision !== m.revision) return accounts.save(account.login, m.state, m.revision, m.saveId);
        const live = q.byName.get(row.name);
        // A legacy client can reconnect with an old in-memory snapshot after
        // missing an admin change. Its login-time epoch cannot prove that the
        // snapshot contains the new money, so require an updated client once
        // an account has had an administrative balance change.
        if (live && m.cashEpoch === undefined && live.cash_epoch > 0) return {ok:false,error:'upgrade_required'};
        const epoch = m.cashEpoch === undefined ? cashEpochAtLogin : m.cashEpoch;
        if (!live || !Number.isSafeInteger(epoch) || epoch < 0) return {ok:false,error:'invalid'};
        if (epoch !== live.cash_epoch) return {ok:false,error:'cash_changed',cashEpoch:live.cash_epoch,money:live.money};
        const r = accounts.save(account.login, m.state, m.revision, m.saveId);
        if (r.ok && !r.replay) {
          // The paid purchase / assignment and account revision commit or
          // roll back together. No other player's live snapshot is overwritten.
          if (courier) courier.applySnapshot(account.login,row.name,current.state,m.state);
          else {
            const hasOrders=s => (Array.isArray(s?.svc?.deliveries) && s.svc.deliveries.some(o=>o?.online)) || (Array.isArray(s?.courier?.orders) && s.courier.orders.some(o=>o?.online));
            if (hasOrders(current.state) || hasOrders(m.state)) throw new CourierError('courier store unavailable');
          }
          q.money.run(money(value), row.name);
        }
        return r;
      })(); } catch(e) {
        if (e instanceof CourierError) {
          console.error('[courier] account snapshot refused:',e.message);
          result={ok:false,error:e.code};
        } else throw e;
      }
      if (result.ok) {
        if (!result.replay) row.money = money(value);
        account.revision = result.revision; kioskOwnersCache = null;
        if(!result.replay)try { offlineVehicles?.refresh(row.name); } catch(e) { console.error('[vehicles] refresh failed:',e.message); }
        pushPlayers();
      }
      if (result.error === 'upgrade_required') {
        // Older clients do not understand cash epochs and show a generic save
        // conflict. Give them an actionable explanation without disconnecting.
        send(ws, {type:'chat',name:'СИСТЕМА',text:'Сохранение приостановлено: обновите игру и войдите снова, чтобы безопасно загрузить изменённый баланс.'});
      }
      send(ws, { type: 'account_saved', ...result, saveId: m.saveId });
      return;
    }

    if (m.type === 'move') {
      const x = Number(m.x), z = Number(m.z), rot = Number(m.rot) || 0;
      if (!isFinite(x) || !isFinite(z)) return;
      q.move.run(x, z, rot, Date.now(), row.id);
      row.pos_x = x; row.pos_z = z; row.pos_rot = rot;
      pushPlayers();
      return;
    }

    if (m.type === 'ad') {
      // покупка щита идёт через сессию: имя берём из базы, а не из сообщения
      const r = buyAd(row.name, String(m.id || ''), m.text, String(m.tag || 'biz'));
      send(ws, { type: 'ad_result', ok: !!r.ok, error: r.error, id: m.id });
      return;
    }
    if (m.type === 'ads') {
      // запрос списка: панель СМИ спрашивает при открытии и после переподключения
      send(ws, { type: 'ads', ads: adsMap(), boards: BILLBOARDS, ttl: AD_TTL });
      return;
    }
    if (m.type === 'ad_drop') {
      const r = dropAd(row.name, String(m.id || ''));
      send(ws, { type: 'ad_result', ok: !!r.ok, error: r.error, id: m.id, drop: true });
      return;
    }

    if (m.type === 'chat') {
      // §LG / §LGN / §LGE / §LGM / §LGS — служебный протокол игры: пересылаем как есть,
      // не режем до 200 символов и не пишем в историю чата.
      const raw = String(m.text || '');
      const proto = raw.charAt(0) === '§';
      let text = cleanVehicleStateMessage(raw.slice(0, proto ? 20000 : 200));
      if (!text) return;
      if (text.startsWith('§LG{')) {
        try {
          const p=JSON.parse(text.slice(3));
          if (!p || typeof p!=='object' || Array.isArray(p)) return;
          // A modified client cannot impersonate another player's screen name.
          p.n=nicknames.display(row.id,row.name);
          text='§LG'+JSON.stringify(p);
          if ([p.x,p.y,p.z].every(v=>typeof v==='number' && Number.isFinite(v) && Math.abs(v)<=20000)
            && typeof p.i==='string' && p.i.length<=40 && typeof p.v==='string' && p.v.length<=48
            && (p.r===undefined || Number.isSafeInteger(p.r)))
            ws.courierPos={x:p.x,y:p.y,z:p.z,i:p.i,v:p.v,r:p.r,at:Date.now()};
          else ws.courierPos=null;
        } catch { ws.courierPos=null; }
      }
      let dm = null;
      if (text.startsWith('§LGE')) { try { const event = JSON.parse(text.slice(4)); if (event.e === 'dm') dm = String(event.text || ''); } catch { /* невалидное событие игнорируется получателем */ } }
      const spoken = !proto || text.startsWith('§LGM') || text.startsWith('§LGS') || dm !== null;
      if (!spoken) { broadcastPlayerChat(row,text); return; }
      expirePunishments();
      if (row.muted) { send(ws, { type: 'chat', name: 'СИСТЕМА', text: 'Чат вам запрещён администратором' }); return; }
      if (GLOBAL_MUTE && !row.is_admin) { send(ws, { type: 'chat', name: 'СИСТЕМА', text: 'Чат временно отключён администратором' }); return; }
      const content = dm !== null ? dm : proto ? text.slice(4) : text;
      const problem = text.startsWith('§LGS') ? (checkAdText(content, 'news').error || null) : checkChat(content);
      if (problem) { send(ws, { type: 'chat', name: 'СИСТЕМА', text: problem }); return; }
      const display=nicknames.display(row.id,row.name);
      if (!proto) q.log.run(display, text, Date.now());
      broadcastPlayerChat(row,text);
      return;
    }

    if (m.type === 'inv') {
      // снимок инвентаря от клиента: панель показывает его, ничего не навязывая
      const src = m.items && typeof m.items === 'object' ? m.items : {};
      const clean = {};
      for (const [k, v] of Object.entries(src)) {
        const n = Math.round(Number(v));
        if (n > 0 && ITEM_BY_ID.has(String(k))) clean[String(k)] = Math.min(99999, n);
      }
      INVENTORY.set(row.name.toLowerCase(), clean);
      q.inv.run(JSON.stringify(clean), row.name);
      return;
    }

    if (m.type === 'set_plate') {
      const num = String(m.number || '').slice(0, 9);
      q.car.run(String(m.carId || row.car_id || 'lada'), num, row.name);
      row.car_number = num; pushPlayers();
      send(ws, { type: 'chat', name: 'СИСТЕМА', text: `номер ${num} сохранён` });
    }
  });
  ws.on('close', () => {
    clearGameWatch(ws,false);
    // удаляем только свою запись: иначе закрытие старого сокета снимало новую сессию того же игрока
    if (ws.playerId && active.get(ws.playerId)?.ws === ws) {
      radioRegistry.remove(ws.playerId);
      active.delete(ws.playerId); pushPlayers();
      console.log(`[logout] ${ws.playerId} (онлайн: ${active.size})`);
    }
  });
});

server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error(`[fatal] порт ${PORT} уже занят другой программой — освободите его и запустите снова`);
    process.exit(3);
  }
  console.error('[fatal] сервер не смог открыть порт:', e && e.message ? e.message : e);
  process.exit(4);
});

server.listen(PORT, HOST, () => {
  console.log(`Los-Gorod server on ${HOST}:${PORT}, db=${db.name}`);
  console.log('Админ-панель — ячейка colab_admin.py в Colab');
  console.log(`Постоянная ссылка на игру: ${GAME_SITE}`);
  // если задан GH_TOKEN — сами обновляем адрес туннеля в live.json, чтобы
  // игроки всегда заходили по одной и той же ссылке
  if (GH_TOKEN && !TEST_MODE) {
    let tries = 0;
    const tick = async () => {
      tries++;
      const r = await publishLive().catch((e) => ({ ok: false, error: String(e) }));
      if (!r.ok) {
        console.log(`[live] публикация не удалась (попытка ${tries}): ${r.error}`);
        if (tries < 6) setTimeout(tick, 5000);
      }
    };
    setTimeout(tick, 2500);
  }
});
