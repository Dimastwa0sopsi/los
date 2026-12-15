'use strict';
// Player-to-player deliveries. The order ledger and the two players' account
// snapshots use the same SQLite connection. Marker transitions require exact
// debit, grant and payout deltas, and deliberately reject unrelated changes to
// those fields in the same snapshot. This is not server authority: the rest of
// the game still accepts client cash/inventory and reported positions can be
// spoofed. The client-side checkpoint/recovery/UI are unfinished. Never enable
// on a real database; switching it off also blocks saves with pending markers.
const {normalizeLogin} = require('./account-store.cjs');
const MAX_PENDING = 5, MAX_ITEMS = 20, REWARD = 75, DELIVERY_FEE = 5, MAX_MONEY = 2_147_483_647;
const OPEN_TIMEOUT = 2 * 60_000, LEASE = 10 * 60_000;
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const nameValid = n => /^[\p{L}\p{N} _.-]{2,16}$/u.test(n);
const object = o => !!o && typeof o === 'object' && !Array.isArray(o);
class CourierError extends Error { constructor(message) { super(message); this.code='courier_conflict'; } }
const fail = message => { throw new CourierError(message); };

function createCourierStore(db, itemPrices) {
  if (!(itemPrices instanceof Map) || !itemPrices.size || [...itemPrices].some(([id,price]) =>
    typeof id !== 'string' || !/^[a-z0-9_]{1,64}$/.test(id) || !Number.isSafeInteger(price) || price < 0 || price > MAX_MONEY)) {
    throw TypeError('trusted item prices required');
  }
  db.exec(`CREATE TABLE IF NOT EXISTS player_deliveries (
    id TEXT PRIMARY KEY, buyer TEXT NOT NULL, buyer_display TEXT NOT NULL,
    from_id INTEGER NOT NULL, items_json TEXT NOT NULL, place TEXT NOT NULL,
    reward INTEGER NOT NULL, status TEXT NOT NULL, worker TEXT,
    created_at INTEGER NOT NULL, lease_until INTEGER NOT NULL DEFAULT 0,
    buyer_granted INTEGER NOT NULL DEFAULT 0, worker_paid INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS player_deliveries_buyer ON player_deliveries(buyer,buyer_granted);
  CREATE INDEX IF NOT EXISTS player_deliveries_worker ON player_deliveries(worker,worker_paid);
  CREATE INDEX IF NOT EXISTS player_deliveries_status ON player_deliveries(status,created_at);`);
  const byId=db.prepare('SELECT * FROM player_deliveries WHERE id=?');
  const add=db.prepare("INSERT INTO player_deliveries(id,buyer,buyer_display,from_id,items_json,place,reward,status,created_at) VALUES (?,?,?,?,?,?,?,'open',?)");
  const grant=db.prepare('UPDATE player_deliveries SET buyer_granted=1 WHERE id=? AND buyer=? AND buyer_granted=0');
  const paid=db.prepare('UPDATE player_deliveries SET worker_paid=1 WHERE id=? AND worker=? AND worker_paid=0');
  const expire=db.prepare("UPDATE player_deliveries SET status='fallback',worker=NULL,lease_until=0 WHERE (status='open' AND created_at<=?) OR (status IN ('claimed','picked') AND lease_until<=?)");
  const open=db.prepare("SELECT * FROM player_deliveries WHERE status='open' AND buyer<>? ORDER BY created_at,id LIMIT 40");
  const mine=db.prepare("SELECT * FROM player_deliveries WHERE worker=? AND worker_paid=0 AND status IN ('claimed','picked','delivered') ORDER BY created_at,id LIMIT 5");
  const buying=db.prepare('SELECT * FROM player_deliveries WHERE buyer=? AND buyer_granted=0 ORDER BY created_at,id LIMIT 5');
  const setClaim=db.prepare("UPDATE player_deliveries SET status='claimed',worker=?,lease_until=? WHERE id=? AND status='open'");
  const setPickup=db.prepare("UPDATE player_deliveries SET status='picked',lease_until=? WHERE id=? AND status='claimed' AND worker=?");
  const setDeliver=db.prepare("UPDATE player_deliveries SET status='delivered',lease_until=0 WHERE id=? AND status='picked' AND worker=?");
  const setCancel=db.prepare("UPDATE player_deliveries SET status='open',worker=NULL,lease_until=0 WHERE id=? AND worker=? AND status IN ('claimed','picked')");
  const view = r => ({id:r.id,buyer:r.buyer_display,from:r.from_id,place:r.place,pay:r.reward,status:r.status,created:r.created_at});
  const expireAt = now => expire.run(now-OPEN_TIMEOUT,now);
  function buyerOrders(state) {
    const out=new Map(), orders=state?.svc?.deliveries;
    if (orders === undefined) return out;
    if (!Array.isArray(orders)) fail('invalid deliveries');
    for (const o of orders) {
      if (!object(o) || o.online === undefined) continue; // pre-existing timed orders are untouched
      if (!object(o.online) || typeof o.online.id !== 'string' || !ID.test(o.online.id) || out.has(o.online.id)
        || !Number.isSafeInteger(o.online.from) || o.online.from < 0 || o.online.from > 100_000
        || o.kind !== 'store' || o.due !== Number.MAX_SAFE_INTEGER || typeof o.place !== 'string' || o.place.length > 80
        || !Array.isArray(o.items) || o.items.length < 1 || o.items.length > MAX_ITEMS
        || !o.items.every(id => typeof id==='string' && itemPrices.has(id))) fail('invalid online order');
      out.set(o.online.id,o);
    }
    if (out.size>MAX_PENDING) fail('too many online orders');
    return out;
  }
  function workerOrders(state) {
    const out=new Map(), orders=state?.courier?.orders;
    if (orders === undefined) return out;
    if (!Array.isArray(orders)) fail('invalid courier profile');
    for (const o of orders) {
      if (!object(o) || o.online === undefined) continue;
      if (!object(o.online) || typeof o.id !== 'string' || !ID.test(o.id) || out.has(o.id)
        || typeof o.online.buyer !== 'string' || !nameValid(normalizeLogin(o.online.buyer))
        || !Number.isSafeInteger(o.from) || !Number.isSafeInteger(o.to) || !Number.isSafeInteger(o.unit)
        || !Number.isSafeInteger(o.pay) || !['pickup','drop'].includes(o.stage)) fail('invalid assigned order');
      out.set(o.id,o);
    }
    return out;
  }
  // Must be called in the SAME outer transaction as the account CAS. Any
  // rejected snapshot throws; the caller rolls back both account and ledger.
  function applySnapshot(name, display, previous, next, now=Date.now()) {
    const actor=normalizeLogin(name);
    if (!nameValid(actor)) fail('invalid account');
    const before=buyerOrders(previous), after=buyerOrders(next);
    const additions=[], grants=[], payments=[], credits=new Map();
    let cashDelta=0, checkCash=false;
    const matchesBuyer=(row,o) => row && row.buyer===actor && row.from_id===o.online.from
      && row.place===o.place && row.items_json===JSON.stringify(o.items);
    const matchesWorker=(row,o) => row && normalizeLogin(o.online.buyer)===row.buyer
      && o.from===row.from_id && o.to===row.from_id && o.unit===0 && o.pay===row.reward;
    for (const [id,o] of after) {
      const old=before.get(id);
      if (old) {
        if (old.kind!==o.kind || old.due!==o.due || old.place!==o.place || old.online.id!==o.online.id
          || old.online.from!==o.online.from || JSON.stringify(old.items)!==JSON.stringify(o.items)) fail('paid order was altered');
        const row=byId.get(id); if (!matchesBuyer(row,o) || row.buyer_granted) fail('missing paid order');
      } else {
        if (byId.get(id)) fail('order id reused');
        const cost=o.items.reduce((total,id)=>total+itemPrices.get(id),DELIVERY_FEE);
        if (!Number.isSafeInteger(cost) || cost > MAX_MONEY) fail('invalid order cost');
        cashDelta-=cost; checkCash=true; additions.push([id,o]);
      }
    }
    for (const [id,o] of before) if (!after.has(id)) {
      const row=byId.get(id);
      if (!matchesBuyer(row,o) || row.buyer_granted || !['delivered','fallback'].includes(row.status)) fail('delivery not completed');
      for (const item of o.items) credits.set(item,(credits.get(item) || 0)+1);
      grants.push(id);
    }
    const oldJobs=workerOrders(previous), jobs=workerOrders(next);
    for (const [id,o] of jobs) {
      const row=byId.get(id), old=oldJobs.get(id);
      // An expired/cancelled job may remain in a snapshot until the client
      // receives the fresh list; it can still be saved but not advanced.
      if (!matchesWorker(row,o)) fail('assignment mismatch');
      if (!old && (row.worker!==actor || row.worker_paid || !['claimed','picked','delivered'].includes(row.status))) fail('assignment not claimed');
      if (old && (JSON.stringify(old.online)!==JSON.stringify(o.online) || old.from!==o.from || old.to!==o.to || old.unit!==o.unit || old.pay!==o.pay)) fail('assignment altered');
      if ((!old || old.stage!==o.stage) && o.stage==='drop' && (row.worker!==actor || !['picked','delivered'].includes(row.status))) fail('order not picked up');
      if (old?.stage==='drop' && o.stage==='pickup') fail('assignment stage reversed');
    }
    for (const [id,o] of oldJobs) if (!jobs.has(id)) {
      const row=byId.get(id);
      if (!matchesWorker(row,o)) fail('missing assignment');
      if (row.worker===actor && row.status==='delivered' && !row.worker_paid) {
        cashDelta+=row.reward; checkCash=true; payments.push(id);
      } else if (row.worker===actor && ['claimed','picked'].includes(row.status)) fail('assignment still active');
      else if (row.worker===actor) fail('cannot remove assignment');
    }
    // This comparison protects these marker transitions from accidental lost
    // debits/grants/rewards only. It cannot prove that either baseline came
    // from legitimate gameplay. A future client must checkpoint and freeze
    // unrelated activity; until then a mixed snapshot fails closed.
    if (checkCash) {
      const prior=previous?.money, value=next?.money, expected=prior+cashDelta;
      const debit=additions.reduce((sum,[,o])=>sum+o.items.reduce((part,id)=>part+itemPrices.get(id),DELIVERY_FEE),0);
      if (!Number.isSafeInteger(prior) || prior<debit || prior>MAX_MONEY || !Number.isSafeInteger(value)
          || !Number.isSafeInteger(expected) || expected<0 || expected>MAX_MONEY || value!==expected) fail('cash delta mismatch');
    }
    if (credits.size) {
      if (!object(previous?.inventory) || !object(next?.inventory)) fail('invalid inventory');
      for (const [id,count] of credits) {
        const before=Object.hasOwn(previous.inventory,id) ? previous.inventory[id] : 0;
        const after=Object.hasOwn(next.inventory,id) ? next.inventory[id] : 0;
        if (!Number.isSafeInteger(before) || before<0 || before>MAX_MONEY || !Number.isSafeInteger(after)
            || after!==before+count || after>MAX_MONEY) fail('inventory delta mismatch');
      }
    }
    for (const [id,o] of additions) add.run(id,actor,display,o.online.from,JSON.stringify(o.items),o.place,REWARD,now);
    for (const id of grants) if (grant.run(id,actor).changes!==1) fail('delivery already granted');
    for (const id of payments) if (paid.run(id,actor).changes!==1) fail('reward already claimed');
  }
  function list(name,now=Date.now()) {
    const actor=normalizeLogin(name); if (!nameValid(actor)) return {ok:false,error:'invalid'};
    expireAt(now);
    return {ok:true,available:open.all(actor).map(view),assigned:mine.all(actor).map(view),purchases:buying.all(actor).map(view)};
  }
  const claimTx=db.transaction((name,id,now) => {
    const actor=normalizeLogin(name); expireAt(now);
    const r=byId.get(id); if (!r || !nameValid(actor) || r.buyer===actor) return {ok:false,error:'invalid'};
    if (r.worker===actor && ['claimed','picked','delivered'].includes(r.status)) return {ok:true,replay:true};
    if (r.status!=='open') return {ok:false,error:'unavailable'};
    const row=db.prepare('SELECT state_json FROM accounts WHERE login_key=?').get(actor);
    let state; try { state=JSON.parse(row?.state_json || 'null'); } catch { return {ok:false,error:'invalid_profile'}; }
    const p=state?.courier;
    if (!p || !p.wearing || !['yandostavka','raketa','volnah'].includes(p.company) || !Array.isArray(p.orders) || !state.apps?.includes('courier')) return {ok:false,error:'off_shift'};
    const local=p.orders.filter(o=>!o?.online).length, assigned=mine.all(actor).length;
    if (local+assigned>=MAX_PENDING) return {ok:false,error:'full'};
    if (setClaim.run(actor,now+LEASE,id).changes!==1) return {ok:false,error:'unavailable'};
    return {ok:true};
  });
  const pickupTx=db.transaction((name,id,near,now) => {
    const actor=normalizeLogin(name); expireAt(now); const r=byId.get(id);
    if (!r || r.worker!==actor) return {ok:false,error:'unavailable'};
    if (['picked','delivered'].includes(r.status)) return {ok:true,replay:true};
    if (r.status!=='claimed' || !near(r.from_id)) return {ok:false,error:'not_at_store'};
    return setPickup.run(now+LEASE,id,actor).changes ? {ok:true} : {ok:false,error:'unavailable'};
  });
  const deliverTx=db.transaction((name,id,near,now) => {
    const actor=normalizeLogin(name); expireAt(now); const r=byId.get(id);
    if (!r || r.worker!==actor) return {ok:false,error:'unavailable'};
    if (r.status==='delivered') return {ok:true,replay:true};
    if (r.status!=='picked') return {ok:false,error:'not_picked'};
    if (!near(r.buyer_display)) return {ok:false,error:'recipient_not_near'};
    return setDeliver.run(id,actor).changes ? {ok:true} : {ok:false,error:'unavailable'};
  });
  const cancelTx=db.transaction((name,id,now) => {
    const actor=normalizeLogin(name); expireAt(now); const r=byId.get(id);
    if (!r) return {ok:false,error:'invalid'};
    if (r.status==='open' && r.worker===null) return {ok:true,replay:true};
    if (r.worker!==actor || !['claimed','picked'].includes(r.status)) return {ok:false,error:'unavailable'};
    return setCancel.run(id,actor).changes ? {ok:true} : {ok:false,error:'unavailable'};
  });
  return {applySnapshot,list,claim:(n,id,t=Date.now())=>claimTx(n,id,t),
    pickup:(n,id,near,t=Date.now())=>pickupTx(n,id,near,t),deliver:(n,id,near,t=Date.now())=>deliverTx(n,id,near,t),
    cancel:(n,id,t=Date.now())=>cancelTx(n,id,t)};
}
module.exports={createCourierStore,CourierError,MAX_PENDING,MAX_ITEMS,REWARD,OPEN_TIMEOUT,LEASE};
