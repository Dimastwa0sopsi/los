'use strict';
// Server-owned bank ledger. Cash remains part of the legacy client-controlled
// snapshot, so this prevents replay/lost transfers, NOT cash creation by a
// modified client. All writes below use the same SQLite connection.
const {createHash} = require('node:crypto');
const {normalizeLogin} = require('./account-store.cjs');
const MAX = 2147483647;
const ID = /^[a-zA-Z0-9-]{16,80}$/;
const nameValid = n => /^[\p{L}\p{N} _.-]{2,16}$/u.test(n);
const integer = n => Number.isSafeInteger(n) && n >= 0 && n <= MAX;
function parseRequest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const {requestId, revision, cashEpoch, action, amount} = raw;
  if (typeof requestId !== 'string' || !ID.test(requestId) || !Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(cashEpoch) || cashEpoch < 0 || cashEpoch >= Number.MAX_SAFE_INTEGER ||
      !['deposit','withdraw','transfer'].includes(action) || !integer(amount) || amount === 0) return null;
  const recipient = action === 'transfer' ? normalizeLogin(raw.recipient) : '';
  if (action === 'transfer' && !nameValid(recipient)) return null;
  if (action !== 'transfer' && raw.recipient !== undefined && raw.recipient !== '') return null;
  const fingerprint = createHash('sha256').update(JSON.stringify([revision,cashEpoch,action,amount,recipient])).digest('hex');
  return {requestId,revision,cashEpoch,action,amount,recipient,fingerprint};
}
function createBankStore(db, accounts, resolveRecipient = name => name) {
  db.exec(`CREATE TABLE IF NOT EXISTS bank_balances (
    login_key TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0 AND balance <= ${MAX})
  );
  CREATE TABLE IF NOT EXISTS bank_receipts (
    actor TEXT NOT NULL, request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, outcome TEXT NOT NULL,
    action TEXT NOT NULL, amount INTEGER NOT NULL, recipient TEXT NOT NULL,
    committed_revision INTEGER, created_at INTEGER NOT NULL,
    PRIMARY KEY(actor,request_id)
  );
  CREATE TABLE IF NOT EXISTS bank_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, action TEXT NOT NULL,
    amount INTEGER NOT NULL, counterparty TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bank_activity_owner ON bank_activity(owner,id DESC);`);
  const account = db.prepare('SELECT login_key,display_name,state_json,revision FROM accounts WHERE login_key=?');
  const balance = db.prepare('SELECT balance FROM bank_balances WHERE login_key=?');
  const put = db.prepare('INSERT INTO bank_balances(login_key,balance) VALUES (?,?) ON CONFLICT(login_key) DO UPDATE SET balance=excluded.balance');
  const receipt = db.prepare('SELECT * FROM bank_receipts WHERE actor=? AND request_id=?');
  const addReceipt = db.prepare('INSERT INTO bank_receipts(actor,request_id,fingerprint,outcome,action,amount,recipient,committed_revision,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  const addActivity = db.prepare('INSERT INTO bank_activity(owner,action,amount,counterparty,created_at) VALUES (?,?,?,?,?)');
  const activity = db.prepare('SELECT action,amount,counterparty,created_at AS time FROM bank_activity WHERE owner=? ORDER BY id DESC LIMIT 15');
  const prune = db.prepare('DELETE FROM bank_activity WHERE owner=? AND id NOT IN (SELECT id FROM bank_activity WHERE owner=? ORDER BY id DESC LIMIT 50)');
  const setPlayerMoney = db.prepare('UPDATE players SET money=? WHERE name=?');
  const getPlayerMoney = db.prepare('SELECT money,cash_epoch FROM players WHERE name=?');
  const readBalance = key => {
    const n = balance.get(key)?.balance ?? 0;
    if (!integer(n)) throw Error('invalid_bank_balance');
    return n;
  };
  const snapshot = key => {
    const row = account.get(key);
    if (!row || !row.state_json) return null;
    let state; try { state = JSON.parse(row.state_json); } catch { return null; }
    if (!state || typeof state !== 'object' || Array.isArray(state) || !integer(state.money) || !Number.isSafeInteger(row.revision)) return null;
    return {row,state};
  };
  const view = name => {
    const key = normalizeLogin(name);
    if (!nameValid(key) || !account.get(key)) return {ok:false,error:'invalid_account'};
    return {ok:true,balance:readBalance(key),history:activity.all(key)};
  };
  const execute = db.transaction((name, raw) => {
    const actor = normalizeLogin(name), req = parseRequest(raw);
    if (!nameValid(actor) || !req) return {ok:false,error:'invalid',requestId:raw?.requestId};
    const old = receipt.get(actor,req.requestId);
    if (old) {
      if (old.fingerprint !== req.fingerprint) return {ok:false,error:'request_reused',requestId:req.requestId};
      if (old.outcome === 'cancelled') return {ok:false,error:'cancelled',requestId:req.requestId};
      return {ok:true,replay:true,requestId:req.requestId,committedRevision:old.committed_revision};
    }
    const from = snapshot(actor);
    if (!from) return {ok:false,error:'invalid_wallet',requestId:req.requestId};
    if (from.row.revision !== req.revision) return {ok:false,error:'conflict',requestId:req.requestId};
    // Admin changes update players.money asynchronously; never overwrite one
    // with an older account snapshot while an operation is in flight.
    const live=getPlayerMoney.get(from.row.display_name);
    if (!live || !integer(live.money) || live.cash_epoch !== req.cashEpoch || live.money !== from.state.money) return {ok:false,error:'wallet_changed',requestId:req.requestId};
    const current = readBalance(actor);
    let next = current, wallet = from.state.money, dest = null;
    if (req.action === 'deposit') {
      if (wallet < req.amount) return {ok:false,error:'cash_insufficient',requestId:req.requestId};
      if (current > MAX-req.amount) return {ok:false,error:'bank_limit',requestId:req.requestId};
      next += req.amount; wallet -= req.amount;
    } else if (req.action === 'withdraw') {
      if (current < req.amount) return {ok:false,error:'bank_insufficient',requestId:req.requestId};
      if (wallet > MAX-req.amount) return {ok:false,error:'cash_limit',requestId:req.requestId};
      next -= req.amount; wallet += req.amount;
    } else {
      // A display name resolves to its permanently reserved owner; stored
      // receipts retain the exact requested name for replay/fingerprint checks.
      const targetKey = normalizeLogin(resolveRecipient(req.recipient));
      if (actor === targetKey) return {ok:false,error:'self_transfer',requestId:req.requestId};
      dest = nameValid(targetKey) ? account.get(targetKey) : null;
      if (!dest) return {ok:false,error:'recipient_not_found',requestId:req.requestId};
      if (current < req.amount) return {ok:false,error:'bank_insufficient',requestId:req.requestId};
      const target = readBalance(targetKey);
      if (target > MAX-req.amount) return {ok:false,error:'recipient_limit',requestId:req.requestId};
      put.run(targetKey,target+req.amount);
      next -= req.amount;
    }
    let revision = from.row.revision;
    if (wallet !== from.state.money) {
      // CAS protects against an earlier save, and makes every stale snapshot fail.
      const saved = accounts.save(actor,{...from.state,money:wallet},revision);
      if (!saved.ok || saved.revision !== revision+1) throw Error('bank_wallet_save_failed');
      revision = saved.revision;
      if (setPlayerMoney.run(wallet,from.row.display_name).changes !== 1) throw Error('bank_player_missing');
    }
    put.run(actor,next);
    const now=Date.now();
    addReceipt.run(actor,req.requestId,req.fingerprint,'committed',req.action,req.amount,req.recipient,revision,now);
    addActivity.run(actor,req.action,req.amount,dest?.display_name ?? '',now); prune.run(actor,actor);
    if (dest) { addActivity.run(dest.login_key,'received',req.amount,from.row.display_name,now); prune.run(dest.login_key,dest.login_key); }
    return {ok:true,replay:false,requestId:req.requestId,committedRevision:revision,recipient:dest?.display_name};
  });
  const recover = db.transaction((name, raw) => {
    const actor=normalizeLogin(name),req=parseRequest(raw);
    if (!nameValid(actor) || !req) return {ok:false,error:'invalid',requestId:raw?.requestId};
    const current=snapshot(actor);
    if (!current || current.row.revision < req.revision) return {ok:false,error:'invalid_wallet',requestId:req.requestId};
    const player=getPlayerMoney.get(current.row.display_name);
    if (!player || !integer(player.money) || !Number.isSafeInteger(player.cash_epoch) || player.cash_epoch < req.cashEpoch) return {ok:false,error:'invalid_wallet',requestId:req.requestId};
    let old=receipt.get(actor,req.requestId);
    if (old && old.fingerprint !== req.fingerprint) return {ok:false,error:'request_reused',requestId:req.requestId};
    if (!old) {
      // A durable tombstone prevents an old or delayed packet committing later.
      addReceipt.run(actor,req.requestId,req.fingerprint,'cancelled',req.action,req.amount,req.recipient,null,Date.now());
      old=receipt.get(actor,req.requestId);
    }
    return {ok:true,requestId:req.requestId,outcome:old.outcome,revision:current.row.revision,wallet:current.state.money,playerMoney:player.money,cashEpoch:player.cash_epoch,
      committedRevision:old.committed_revision,balance:readBalance(actor),history:activity.all(actor)};
  });
  return {view,execute:(name,req)=>execute(name,req),recover:(name,req)=>recover(name,req)};
}
module.exports = {createBankStore,parseRequest,MAX};
