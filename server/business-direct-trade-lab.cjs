'use strict';
/* Isolated experiment only. Requires a trusted registry, authoritative saves,
 * authenticated actor and trusted clock. Never attach to the live server. */
const { randomBytes } = require('node:crypto');
const { normalizeLogin, MAX_STATE_BYTES } = require('./account-store.cjs');
const { createRevisionHistory } = require('./account-revisions.cjs');
const MAX = 2147483647;
const fail = code => { throw Object.assign(Error(code), {code}); };
const requestOK = s => typeof s === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(s);
const actorKey = value => {
  const key = normalizeLogin(value);
  if (!key || key.length > 16 || !/^[\p{L}\p{N} _.-]{2,16}$/u.test(key)) fail('invalid_actor');
  return key;
};
function createBusinessDirectTradeLab(db, catalogue) {
  if (!catalogue || catalogue.schema !== 1 || !Array.isArray(catalogue.businesses)) throw TypeError('invalid_catalogue');
  const ids = new Set();
  for (const b of catalogue.businesses) {
    if (!b || typeof b.id !== 'string' || !/^(?:kiosk|building):(?:0|[1-9]\d{0,8})$/.test(b.id) || ids.has(b.id)) throw TypeError('invalid_catalogue');
    ids.add(b.id);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS direct_business_offers (
    id TEXT PRIMARY KEY, seller TEXT NOT NULL, buyer TEXT NOT NULL, business_id TEXT NOT NULL,
    price INTEGER NOT NULL, seller_revision INTEGER NOT NULL, expires INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('open','accepted','cancelled','expired'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS direct_business_one_open ON direct_business_offers(business_id) WHERE status='open';
  CREATE TABLE IF NOT EXISTS direct_business_requests (
    actor TEXT NOT NULL, request_id TEXT NOT NULL, payload TEXT NOT NULL, result TEXT NOT NULL,
    PRIMARY KEY(actor,request_id)
  );
  CREATE TABLE IF NOT EXISTS direct_business_cancellations (
    actor TEXT NOT NULL, request_id TEXT NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY(actor,request_id)
  );`);
  const history = createRevisionHistory(db);
  const req = db.prepare('SELECT payload,result FROM direct_business_requests WHERE actor=? AND request_id=?');
  const put = db.prepare('INSERT INTO direct_business_requests VALUES (?,?,?,?)');
  const stopped = db.prepare('SELECT payload FROM direct_business_cancellations WHERE actor=? AND request_id=?');
  const stop = db.prepare('INSERT INTO direct_business_cancellations VALUES (?,?,?)');
  const account = db.prepare('SELECT login_key,state_json,revision FROM accounts WHERE login_key=?');
  const update = db.prepare('UPDATE accounts SET state_json=?,revision=revision+1,save_id=NULL WHERE login_key=? AND revision=?');
  const business = db.prepare('SELECT owner,stock FROM business_registry WHERE business_id=?');
  const delivery = db.prepare("SELECT 1 FROM business_deliveries WHERE business_id=? AND status IN ('open','claimed')");
  const offer = db.prepare('SELECT * FROM direct_business_offers WHERE id=?');
  const clock = n => { if (!Number.isSafeInteger(n) || n < 0 || n > Number.MAX_SAFE_INTEGER - 600000) fail('invalid_time'); return n; };
  function replay(actor, requestId, payload, op) {
    if (!requestOK(requestId)) fail('invalid_request');
    const serialized = JSON.stringify(payload), old = req.get(actor,requestId);
    const cancelled = stopped.get(actor,requestId);
    if (old && cancelled) throw Error('conflicting_request_records');
    if (cancelled) fail(cancelled.payload === serialized ? 'request_cancelled' : 'request_reused');
    if (old) { if (old.payload !== serialized) fail('request_reused'); return JSON.parse(old.result); }
    const result = op(); put.run(actor,requestId,serialized,JSON.stringify(result)); return result;
  }
  function load(key, revision) {
    const row = account.get(key);
    if (!row || !row.state_json) fail('no_account_state');
    if (!Number.isSafeInteger(revision) || revision < 0 || row.revision !== revision) fail('conflict');
    let state; try { state=JSON.parse(row.state_json); } catch { fail('invalid_state'); }
    if (!state || typeof state !== 'object' || Array.isArray(state) || !Number.isSafeInteger(state.money) || state.money < 0 || state.money > MAX) fail('invalid_state');
    return {row,state};
  }
  function save(a) {
    const json=JSON.stringify(a.state);
    if (Buffer.byteLength(json,'utf8') > MAX_STATE_BYTES) fail('state_too_large');
    if (!update.run(json,a.row.login_key,a.row.revision).changes) fail('conflict');
    history.record(a.row.login_key,a.row.revision,a.row.state_json);
    history.record(a.row.login_key,a.row.revision+1,json);
  }
  function checkBusiness(id,seller) {
    if (!ids.has(id)) fail('invalid_business');
    const row=business.get(id);
    if (!row || row.owner !== seller) fail('not_owner');
    if (!Number.isSafeInteger(row.stock) || row.stock<0 || row.stock>100) fail('invalid_business');
    if (delivery.get(id)) fail('delivery_open');
    return row;
  }
  function create(seller, sellerRevision, buyer, businessId, price, requestId, now=Date.now()) {
    seller=actorKey(seller); buyer=actorKey(buyer); clock(now);
    return db.transaction(() => replay(seller,requestId,{op:'offer',sellerRevision,buyer,businessId,price},() => {
      if (seller===buyer) fail('same_actor');
      if (!Number.isSafeInteger(price) || price<1 || price>MAX) fail('invalid_price');
      load(seller,sellerRevision); if (!account.get(buyer)?.state_json) fail('no_buyer');
      checkBusiness(businessId,seller);
      db.prepare("UPDATE direct_business_offers SET status='expired' WHERE business_id=? AND status='open' AND expires<=?").run(businessId,now);
      if (db.prepare("SELECT 1 FROM direct_business_offers WHERE business_id=? AND status='open'").get(businessId)) fail('offer_exists');
      const id=randomBytes(16).toString('hex'), expires=now+600000;
      db.prepare("INSERT INTO direct_business_offers VALUES (?,?,?,?,?,?,?,'open')").run(id,seller,buyer,businessId,price,sellerRevision,expires);
      return {id,seller,buyer,businessId,price,expires,status:'open'};
    })).immediate();
  }
  function accept(buyer, offerId, buyerRevision, requestId, now=Date.now()) {
    buyer=actorKey(buyer); clock(now);
    return db.transaction(() => replay(buyer,requestId,{op:'accept',offerId,buyerRevision},() => {
      const o=offer.get(offerId);
      if (!o || o.buyer!==buyer) fail('offer_not_found');
      if (o.status!=='open') fail('offer_closed');
      if (o.expires<=now) fail('offer_expired');
      const row=checkBusiness(o.business_id,o.seller);
      const from=load(o.seller,o.seller_revision), to=load(buyer,buyerRevision);
      if (to.state.money<o.price) fail('insufficient_funds');
      if (from.state.money>MAX-o.price) fail('money_limit');
      to.state.money-=o.price; from.state.money+=o.price;
      if (!db.prepare('UPDATE business_registry SET owner=? WHERE business_id=? AND owner=? AND stock=?').run(buyer,o.business_id,o.seller,row.stock).changes) fail('conflict');
      save(from); save(to);
      if (!db.prepare("UPDATE direct_business_offers SET status='accepted' WHERE id=? AND status='open'").run(o.id).changes) fail('conflict');
      return {id:o.id,businessId:o.business_id,seller:o.seller,buyer,price:o.price,sellerRevision:from.row.revision+1,buyerRevision:to.row.revision+1,status:'accepted'};
    })).immediate();
  }
  function cancel(seller, offerId, requestId) {
    seller=actorKey(seller);
    return db.transaction(() => replay(seller,requestId,{op:'cancel',offerId},() => {
      const o=offer.get(offerId); if (!o || o.seller!==seller) fail('offer_not_found');
      if (o.status!=='open') fail('offer_closed');
      db.prepare("UPDATE direct_business_offers SET status='cancelled' WHERE id=? AND status='open'").run(offerId);
      return {id:offerId,status:'cancelled'};
    })).immediate();
  }
  // The identity is provided by a trusted authenticated adapter, never by a
  // client-selected name. The response contains only the caller's snapshot.
  function status(actor, offerId, now=Date.now()) {
    actor=actorKey(actor); clock(now);
    return db.transaction(() => {
      const o=offer.get(offerId);
      if (!o || (o.seller!==actor && o.buyer!==actor)) fail('offer_not_found');
      const a=account.get(actor); if (!a || !a.state_json) fail('no_account_state');
      let state; try { state=JSON.parse(a.state_json); } catch { fail('invalid_state'); }
      if (!state || typeof state!=='object' || Array.isArray(state) || !Number.isSafeInteger(a.revision) || a.revision<0) fail('invalid_state');
      return {id:o.id,seller:o.seller,buyer:o.buyer,businessId:o.business_id,price:o.price,expires:o.expires,
        status:o.status==='open' && o.expires<=now ? 'expired' : o.status,revision:a.revision,state};
    }).immediate();
  }
  // Resolve an uncertain accept atomically. If it hasn't committed, a durable
  // tombstone blocks that exact delayed request even across server restarts.
  function recoverAccept(buyer, offerId, buyerRevision, requestId) {
    buyer=actorKey(buyer);
    if (!requestOK(requestId) || !Number.isSafeInteger(buyerRevision) || buyerRevision<0 || typeof offerId!=='string' || !/^[a-f0-9]{32}$/.test(offerId)) fail('invalid_request');
    return db.transaction(() => {
      const o=offer.get(offerId);
      if (!o || o.buyer!==buyer) fail('offer_not_found');
      const serialized=JSON.stringify({op:'accept',offerId,buyerRevision});
      const old=req.get(buyer,requestId), cancelled=stopped.get(buyer,requestId);
      if (old && cancelled) throw Error('conflicting_request_records');
      if ((old && old.payload!==serialized) || (cancelled && cancelled.payload!==serialized)) fail('request_reused');
      const a=account.get(buyer); if (!a || !a.state_json) fail('no_account_state');
      let state; try { state=JSON.parse(a.state_json); } catch { fail('invalid_state'); }
      if (!state || typeof state!=='object' || Array.isArray(state) || !Number.isSafeInteger(a.revision) || a.revision<buyerRevision) fail('invalid_state');
      let result;
      if (old) {
        result=JSON.parse(old.result);
        if (result.id!==offerId || result.buyer!==buyer || !Number.isSafeInteger(result.buyerRevision) || result.buyerRevision<=buyerRevision || result.buyerRevision>a.revision) fail('invalid_receipt');
      } else if (!cancelled) stop.run(buyer,requestId,serialized);
      return {requestId,outcome:old?'committed':'cancelled',revision:a.revision,state,
        ...(old?{committedRevision:result.buyerRevision,result}: {})};
    }).immediate();
  }
  return {create,accept,cancel,status,recoverAccept};
}
module.exports={createBusinessDirectTradeLab};
