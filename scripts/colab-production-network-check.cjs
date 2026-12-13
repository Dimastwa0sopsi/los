'use strict';
// Exercise the exact server process launched by the Colab smoke test. All
// players, passwords and data here are synthetic and live in a temporary DB.
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const port = Number(process.argv[2]);
if (!Number.isInteger(port)) throw Error('test server port required');

async function authenticate(name, mode, password) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const messages = [];
  let wake;
  ws.on('message', raw => { messages.push(JSON.parse(String(raw))); if (wake) { wake(); wake = null; } });
  const next = async types => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const i = messages.findIndex(x => types.includes(x.type));
      if (i >= 0) return messages.splice(i, 1)[0];
      await Promise.race([new Promise(resolve => { wake = resolve; }), new Promise(resolve => setTimeout(resolve, 100))]);
    }
    throw Error('timed out waiting for ' + types.join('/'));
  };
  await next(['hello']);
  ws.send(JSON.stringify({type:'login', name, mode, password, gender:'m'}));
  const result = await next(['login_success', 'error']);
  ws.close();
  await new Promise(resolve => ws.once('close', resolve));
  return result;
}

(async () => {
  const existing = await authenticate('SavedPlayer', 'login', 'test-password-123');
  assert.equal(existing.type, 'login_success');
  assert.equal(existing.player.money, 43210);
  assert.equal(existing.accountRevision, 7);
  assert.deepEqual(existing.accountState, {money:43210, inventory:{bread:3}});
  // A preserved passwordless row cannot be claimed just by registering it,
  // even with different case, and its old admin flag must not be inherited.
  const legacy = await authenticate('legacyplayer', 'register', 'test-password-123');
  assert.equal(legacy.type, 'error');
  assert.match(legacy.text, /ник уже занят/i);
  const fresh = await authenticate('NewPlayer', 'register', 'test-password-123');
  assert.equal(fresh.type, 'login_success');
  assert.equal(fresh.player.money, 20000);
  console.log('✓ исходный аккаунт и сейв доступны; старый ник нельзя захватить; новый аккаунт регистрируется');
})().catch(error => { console.error(error); process.exitCode = 1; });
