'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process'), assert = require('assert');
const WebSocket = require('ws');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'los-accounts-'));
for (const f of ['server.js', 'ads.cjs', 'notices.cjs', 'moderation.cjs', 'account-auth.cjs', 'account-store.cjs', 'profile-nicknames.cjs', 'account-revisions.cjs', 'bank-store.cjs', 'auction-store.cjs', 'business-owners.cjs', 'radio-sync.cjs', 'hamster-spawn.cjs', 'hamster-world.cjs', 'vehicle-side-text.cjs', 'offline-vehicles.cjs', 'parked-vehicles-lab.cjs', 'vehicle-visual-catalogue.cjs', 'vehicle-visual-catalogue.json']) fs.copyFileSync(path.join(__dirname, '../server', f), path.join(dir, f));
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"commonjs"}');
const db = path.join(dir, 'db.sqlite');
const port = 23000 + Math.floor(Math.random() * 20000);
let proc;
const start = () => new Promise((resolve, reject) => {
  const nodePath = [process.env.LOS_TEST_NODE_MODULES, path.join(__dirname, '../node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
  proc = spawn(process.execPath, [path.join(dir, 'server.js')], { env: { ...process.env, NODE_PATH: nodePath, PORT: String(port), DB_FILE: db, ADMIN_TOKEN: 'test-admin-token' } });
  let logs = ''; proc.stdout.on('data', d => { logs += d; if (logs.includes('Los-Gorod server on')) resolve(); });
  proc.stderr.on('data', d => logs += d); proc.on('exit', code => { if (code) reject(new Error(logs)); });
  setTimeout(() => reject(new Error('server startup timeout: ' + logs)), 10000).unref();
});
const stop = () => new Promise(resolve => { proc.once('exit', resolve); proc.kill(); });
function client() {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`); const queue = [], waiters = [];
  ws.on('message', b => { const m = JSON.parse(String(b)); const i = waiters.findIndex(w => w.type === m.type); if (i >= 0) waiters.splice(i, 1)[0].resolve(m); else queue.push(m); });
  const next = type => new Promise((resolve, reject) => { const i = queue.findIndex(m => m.type === type); if (i >= 0) return resolve(queue.splice(i, 1)[0]); const w = { type, resolve }; waiters.push(w); setTimeout(() => { const j = waiters.indexOf(w); if (j >= 0) { waiters.splice(j, 1); reject(Error('timeout ' + type)); } }, 5000).unref(); });
  return { ws, next, send: m => ws.send(JSON.stringify(m)) };
}
async function auth(name, mode, password, backup) { const c = client(); assert.equal((await c.next('hello')).accounts, 1); c.send({type:'login', name, mode, password, backup, gender:'f'}); return c; }
(async () => {
  await start();
  const adminReq = async token => fetch(`http://127.0.0.1:${port}/admin/state`, {headers:{'x-admin-token':token}});
  let owner = await auth('Kitty_Kittys', 'register', 'secure-admin-password');
  let ownerLogin = await owner.next('login_success'); assert(!ownerLogin.adminSession);
  assert.equal((await adminReq('GAMEMODE')).status, 403);
  assert.equal((await adminReq('test-admin-token')).status, 200);
  let otherOwner = await auth('kitty_kittys', 'login', 'secure-admin-password');
  let owner2 = await otherOwner.next('login_success'); assert(!owner2.adminSession); await owner.next('error'); otherOwner.ws.close();
  let legacy = client(); await legacy.next('hello'); legacy.send({ type:'login', name:'Tester' }); assert.equal((await legacy.next('error')).code, 'auth'); legacy.ws.close();
  let a = await auth('Tester', 'register', 'primary-password', 'backup-password'); let first = await a.next('login_success'); assert(!first.adminSession); assert.equal(first.accountState, null); assert.equal(first.accountRevision, 0);
  // Shared cosmetic hamster state: server uses the session position, not a request coordinate.
  {
    const other=await auth('HamsterOther','register','hamster-test-password');const joined=await other.next('login_success');
    assert.equal(first.caps.hamsterWorld,1);assert.equal(joined.hamsterWorld.event,null);
    a.send({type:'hamster_pet',x:first.hamster.x,z:first.hamster.z});assert.equal((await a.next('hamster_pet_result')).error,'too_far');
    a.send({type:'move',x:first.hamster.x,z:first.hamster.z,rot:0});
    // Rate limit is per connection; use the second player for the accepted pet.
    other.send({type:'move',x:first.hamster.x,z:first.hamster.z,rot:0});other.send({type:'hamster_pet'});
    const wa=await a.next('hamster_world'),wb=await other.next('hamster_world');assert.deepEqual(wa.world,wb.world);assert.equal(wa.world.event.petter,joined.player.id);
    a.ws.close();other.ws.close();
    a=await auth('Tester','login','primary-password');first=await a.next('login_success');assert(first.hamsterWorld.event,'повторный вход получает текущее событие');assert.equal(first.accountState,null);assert.equal(first.player.money,20000);
  }
  let dupe = await auth('tester', 'register', 'another-password'); assert.match((await dupe.next('error')).text, /занят/); dupe.ws.close();
  let bad = await auth('Tester', 'login', 'wrong-password'); assert.match((await bad.next('error')).text, /Неверный/); bad.ws.close();
  const state = { money: 987654, health: 61, food: 42, documents:{passport:true,driver:true,weapon:true}, properties:['1:2'], kiosks:[{id:3,last:0,acc:7}], vehicles:[{uid:'saved-car',type:'lada',color:'#aabbcc',pos:{x:510,z:490,a:1,y:2},tuning:{plate:'А123ВС 77',plateFront:true,plateBack:false},trunk:{water:3}}], pos:{x:510,z:490,a:1}, inventory:{bread:3} };
  const saveId = 'stable-network-request-0001';
  assert.equal(first.caps.saveIds, 1);
  a.send({type:'account_save', state, revision:0, saveId});
  let saved = await a.next('account_saved'); assert.equal(saved.revision, 1); assert.equal(saved.saveId,saveId);
  a.send({type:'account_save', state, revision:0, saveId});
  saved = await a.next('account_saved'); assert.equal(saved.revision,1); assert.equal(saved.replay,true); assert.equal(saved.saveId,saveId);
  a.send({type:'account_save', state:{...state,money:10}, revision:0, saveId});
  saved = await a.next('account_saved'); assert.equal(saved.error,'request_reused'); assert.equal(saved.saveId,saveId);
  let b = await auth('TESTER', 'login', 'backup-password'); let login = await b.next('login_success'); assert.deepStrictEqual(login.accountState, state); assert.equal(login.player.money, state.money); assert.equal(login.accountRevision, 1); assert.equal((await a.next('error')).code, 'replaced');
  b.send({type:'kiosk_owners'}); const owners = await b.next('kiosk_owners');
  assert.equal(owners.complete,true); assert.deepStrictEqual(owners.owners,[{id:3,name:'Tester'}]); assert(!JSON.stringify(owners).includes('987654'));
  b.send({type:'account_save', state, revision:0}); assert.equal((await b.next('account_saved')).error, 'conflict');
  const admin = async (action, opts = {}) => (await fetch(`http://127.0.0.1:${port}/admin/action`, { method:'POST', headers:{'Content-Type':'application/json', 'x-admin-token':'test-admin-token'}, body: JSON.stringify({action, name:'Tester', ...opts}) })).json();
  // Защищённая пагинация всей сохранённой истории общего чата и предел денег.
  const chatDb = new (require('better-sqlite3'))(db);
  const addChat = chatDb.prepare('INSERT INTO chat_log(name,text,t) VALUES (?,?,?)');
  const when = Date.now();
  for (let i=0;i<245;i++) addChat.run('Test',`page-${i}`,when);
  addChat.run('Test','§protocol',when); addChat.run('Test','outside',when-86400000);
  chatDb.close();
  const chatUrl = `/admin/chat-log?since=${when}&until=${when}&limit=100`;
  assert.equal((await fetch(`http://127.0.0.1:${port}${chatUrl}`)).status,403);
  const getPage = async suffix => (await (await fetch(`http://127.0.0.1:${port}${chatUrl}${suffix}`,{headers:{'x-admin-token':'test-admin-token'}})).json());
  const seen=[]; let cursor=null;
  do { const page=await getPage(cursor===null?'':`&before=${cursor}`); assert(page.ok); seen.push(...page.rows); cursor=page.nextBefore; } while(cursor!==null);
  assert.equal(seen.length,245); assert.equal(new Set(seen.map(x=>x.id)).size,245); assert(!seen.some(x=>x.text.startsWith('§')));
  const invalid=await fetch(`http://127.0.0.1:${port}/admin/chat-log?limit=0`,{headers:{'x-admin-token':'test-admin-token'}}); assert.equal(invalid.status,400);
  assert((await admin('money_give',{amount:1500000,mode:'set'})).ok, 'custom amount exceeds configured cap');
  assert(!(await admin('money_give',{amount:2147483647,mode:'add'})).ok, 'overflow rejected');
  assert(!(await admin('money_give',{amount:1.5,mode:'set'})).ok, 'fraction rejected');
  assert((await admin('money_give',{amount:987654,mode:'set'})).ok);
  // Повтор подтверждения не должен перезаписывать баланс, изменённый администратором после сохранения.
  const rp = await auth('ReplayUser','register','replay-user-password'); await rp.next('login_success');
  const rid = 'replay-after-admin-00001', rs = {money:8000,kiosks:[],vehicles:[],properties:[]};
  rp.send({type:'account_save',state:rs,revision:0,saveId:rid}); assert((await rp.next('account_saved')).ok);
  assert((await admin('money_set_1m',{name:'ReplayUser'})).ok); await rp.next('adm');
  rp.send({type:'account_save',state:rs,revision:0,saveId:rid}); assert((await rp.next('account_saved')).replay);
  rp.send({type:'account_save',state:rs,revision:1,cashEpoch:0,saveId:'fresh-stale-after-admin-01'});
  assert.equal((await rp.next('account_saved')).error,'cash_changed');
  const rp2 = await auth('replayuser','login','replay-user-password'); const rpLogin=await rp2.next('login_success');
  assert.equal(rpLogin.player.money,1000000); assert.equal(rpLogin.accountState.money,8000);
  // A legacy client may reconnect retaining the stale in-memory wallet. Never
  // treat the new connection's epoch as proof that its snapshot is fresh.
  rp2.send({type:'account_save',state:rs,revision:1,saveId:'legacy-reconnected-stale-1'});
  assert.equal((await rp2.next('account_saved')).error,'upgrade_required');
  assert.match((await rp2.next('chat')).text,/обновите игру/i,'older clients receive an actionable message');
  rp2.send({type:'account_save',state:{...rs,money:1000000},revision:1,cashEpoch:rpLogin.cashEpoch,saveId:'updated-reconnected-save-1'});
  assert((await rp2.next('account_saved')).ok);
  const closed=new Promise(resolve=>rp2.ws.once('close',resolve));rp2.ws.close();await closed;
  let stillOnline=true;
  for(let i=0;i<50&&stillOnline;i++){
    stillOnline=(await (await adminReq('test-admin-token')).json()).online.includes('ReplayUser');
    if(stillOnline)await new Promise(resolve=>setTimeout(resolve,20));
  }
  assert(!stillOnline,'server has completed the offline transition');
  // The actual panel uses a custom additive action, not a preset. Its value
  // must survive the older saved snapshot and a stale in-flight save.
  assert((await admin('money_give',{name:'ReplayUser',amount:100000000,mode:'add'})).ok,'admin may give money offline');
  const rp3=await auth('ReplayUser','login','replay-user-password'),offlineLogin=await rp3.next('login_success');
  assert.equal(offlineLogin.player.money,101000000);assert.equal(offlineLogin.accountState.money,1000000);
  rp3.send({type:'account_save',state:{...rs,money:1000000},revision:2,cashEpoch:rpLogin.cashEpoch,saveId:'offline-change-stale-save'});
  assert.equal((await rp3.next('account_saved')).error,'cash_changed');
  rp3.send({type:'account_save',state:{...rs,money:101000000},revision:2,cashEpoch:offlineLogin.cashEpoch,saveId:'offline-change-current-save'});
  assert((await rp3.next('account_saved')).ok);
  // Keep compatibility with the server's existing preset to set exactly zero.
  assert((await admin('money_set_0',{name:'ReplayUser'})).ok,'legacy zero preset remains valid');
  assert.equal((await rp3.next('adm')).money,0);
  const closed3=new Promise(resolve=>rp3.ws.once('close',resolve));rp3.ws.close();await closed3;
  const rp4=await auth('ReplayUser','login','replay-user-password'),zeroLogin=await rp4.next('login_success');
  assert.equal(zeroLogin.player.money,0);assert.equal(zeroLogin.accountState.money,101000000);
  rp4.send({type:'account_save',state:{...rs,money:101000000},revision:3,cashEpoch:offlineLogin.cashEpoch,saveId:'zero-change-stale-save'});
  assert.equal((await rp4.next('account_saved')).error,'cash_changed');
  rp4.send({type:'account_save',state:{...rs,money:0},revision:3,cashEpoch:zeroLogin.cashEpoch,saveId:'zero-change-current-save'});
  assert((await rp4.next('account_saved')).ok);rp4.ws.close();
  let r = await admin('mute', {minutes:30}); assert(r.ok); b.send({type:'chat',text:'привет'}); assert.match((await b.next('chat')).text, /запрещён/);
  b.send({type:'chat',text:'§LGMдействие'}); assert.match((await b.next('chat')).text, /запрещён/);
  r = await admin('warn', {minutes:30}); assert(r.ok);
  const Database = require('better-sqlite3'); const direct = new Database(db); direct.prepare('UPDATE players SET muted_until = ? WHERE name = ?').run(Date.now()-1, 'Tester'); direct.prepare('UPDATE timed_warns SET expires = ?').run(Date.now()-1); direct.close();
  b.send({type:'chat',text:'бля привет'}); assert.equal((await b.next('chat')).text, 'бля привет');
  b.send({type:'chat',text:'заходите на пример.рф'}); assert.match((await b.next('chat')).text, /запрещены/);
  let status = await (await fetch(`http://127.0.0.1:${port}/admin/state?token=test-admin-token`)).json(); assert.equal(status.players.find(p => p.name === 'Tester').warns, 0);
  assert(!(await admin('mute', {minutes:-1})).ok);
  assert((await admin('ban', {minutes:30, reason:'тест'})).ok); assert.equal((await b.next('error')).text, 'Вы забанены: тест');
  let banned = await auth('Tester', 'login', 'primary-password'); assert.equal((await banned.next('error')).code, 'banned'); banned.ws.close();
  const db2 = new Database(db); db2.prepare('UPDATE players SET banned_until = ? WHERE name = ?').run(Date.now()-1, 'Tester'); db2.close();
  b.ws.close(); await stop(); await start();
  const viewer=await auth('ReplayUser','login','replay-user-password');await viewer.next('login_success');viewer.send({type:'move',x:510,z:490,rot:0});viewer.send({type:'offline_vehicles_request'});
  const persisted=await viewer.next('offline_vehicles');const parked=persisted.owners.find(o=>o.vehicles.some(v=>v[0]==='saved-car'));assert(parked,'машина офлайн-владельца восстановлена после рестарта');assert.equal(parked.vehicles[0][4],2);assert(!JSON.stringify(parked).includes('water'));viewer.ws.close();
  let c = await auth('tester', 'login', 'primary-password'); login = await c.next('login_success'); assert.deepStrictEqual(login.accountState, state); assert.equal(login.player.money, state.money); assert(login.hamsterWorld.event,'событие хомяка должно сохраниться после перезапуска сервера');
  const viewer2=await auth('ReplayUser','login','replay-user-password');await viewer2.next('login_success');viewer2.send({type:'move',x:510,z:490,rot:0});viewer2.send({type:'offline_vehicles_request'});assert(!(await viewer2.next('offline_vehicles')).owners.some(o=>o.owner===login.player.id),'онлайн-владелец не получает вторую офлайн-копию');viewer2.ws.close();
  c.send({type:'account_save', state, revision:0, saveId}); const replay = await c.next('account_saved'); assert.equal(replay.replay,true); assert.equal(replay.saveId,saveId); assert.equal(replay.revision,1);
  c.send({type:'kiosk_owners'}); assert.deepStrictEqual((await c.next('kiosk_owners')).owners,[{id:3,name:'Tester'}]); c.ws.close();
  await stop(); fs.rmSync(dir, { recursive:true, force:true }); console.log('✓ аккаунты и прогресс; мут, варн, бан и истечение срока после перезапуска');
})().catch(e => { console.error(e); if (proc) proc.kill(); process.exitCode = 1; });
