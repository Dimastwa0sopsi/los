'use strict';
/*
 * Disposable-database experiment, NOT wired to server.js or the real bank.
 * The live game still accepts whole client snapshots and its old kiosk owners
 * can conflict. Never run this against a production database: importing those
 * owners, protecting account_save, client recovery and validating truck/job
 * presence all require a separate, tested migration and network adapter.
 *
 * This lab exercises the requested business rules and durable replay handling
 * on its own lab_wallets, not as a promise that live online businesses exist.
 */
const { randomBytes } = require('node:crypto');
const { normalizeLogin } = require('./account-store.cjs');
const CAPACITY = 1000, UNIT_COST = 10, HOURLY = 70, HOUR = 3_600_000;
const DRIVER_REWARD = 100, LEASE = 30 * 60_000, OFFER_TTL = 10 * 60_000;
const MAX = 2_147_483_647;
const validActor = s => /^[\p{L}\p{N} _.-]{2,16}$/u.test(s);
const validRequest = s => typeof s === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(s);
const validKiosk = s => typeof s === 'string' && /^kiosk:(?:0|[1-9]\d{0,6})$/.test(s);
const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const fail = code => { throw Object.assign(Error(code), {code}); };

/** Explicit disposable-db acknowledgement prevents accidental initialization. */
function createBusinessLogisticsLab(db, catalogue, acknowledgement) {
  if (acknowledgement !== 'DISPOSABLE_DATABASE_ONLY') throw TypeError('disposable_database_required');
  if (!db || !catalogue || catalogue.schema !== 1 || !Array.isArray(catalogue.businesses)) throw TypeError('invalid_catalogue');
  const defs = new Map();
  for (const b of catalogue.businesses) {
    if (b.kind !== 'kiosk') continue;
    if (!validKiosk(b.id) || defs.has(b.id) || !integer(b.legacyPrice,1,MAX)
        || !b.items || typeof b.items !== 'object' || Array.isArray(b.items)) throw TypeError('invalid_catalogue');
    const items = new Map();
    for (const [id,price] of Object.entries(b.items)) {
      if (!/^[a-z0-9_]{1,64}$/.test(id) || !integer(price,1,MAX-UNIT_COST)) throw TypeError('invalid_catalogue');
      // The unit costs 10 to restock; adding the existing item price makes a
      // positive margin. Retail price is server-owned, not sent by a client.
      items.set(id, UNIT_COST + price);
    }
    if (!items.size) throw TypeError('invalid_catalogue');
    defs.set(b.id,{price:b.legacyPrice,items});
  }
  if (!defs.size) throw TypeError('invalid_catalogue');
  db.exec(`CREATE TABLE IF NOT EXISTS lab2_wallets(actor TEXT PRIMARY KEY, balance INTEGER NOT NULL CHECK(balance BETWEEN 0 AND ${MAX}));
    CREATE TABLE IF NOT EXISTS lab2_earnings(actor TEXT PRIMARY KEY, balance INTEGER NOT NULL CHECK(balance BETWEEN 0 AND ${MAX}));
    CREATE TABLE IF NOT EXISTS lab2_kiosks(id TEXT PRIMARY KEY, owner TEXT NOT NULL, stock INTEGER NOT NULL CHECK(stock BETWEEN 0 AND ${CAPACITY}), income_last INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS lab2_inventory(actor TEXT NOT NULL, item TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty BETWEEN 0 AND ${MAX}), PRIMARY KEY(actor,item));
    CREATE TABLE IF NOT EXISTS lab2_supply(id INTEGER PRIMARY KEY AUTOINCREMENT, kiosk TEXT NOT NULL, owner TEXT NOT NULL, qty INTEGER NOT NULL,
      status TEXT NOT NULL, driver TEXT, token TEXT, lease_until INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS lab2_one_supply ON lab2_supply(kiosk) WHERE status IN ('open','claimed');
    CREATE TABLE IF NOT EXISTS lab2_offers(id TEXT PRIMARY KEY, kiosk TEXT NOT NULL, seller TEXT NOT NULL, buyer TEXT NOT NULL,
      price INTEGER NOT NULL, status TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS lab2_one_offer ON lab2_offers(kiosk) WHERE status='open';
    CREATE TABLE IF NOT EXISTS lab2_requests(actor TEXT NOT NULL, request_id TEXT NOT NULL, payload TEXT NOT NULL,
      outcome TEXT NOT NULL, result TEXT, PRIMARY KEY(actor,request_id));`);
  const wallet = db.prepare('SELECT balance FROM lab2_wallets WHERE actor=?');
  const setWallet = db.prepare('UPDATE lab2_wallets SET balance=? WHERE actor=?');
  const earn = db.prepare('SELECT balance FROM lab2_earnings WHERE actor=?');
  const setEarn = db.prepare('UPDATE lab2_earnings SET balance=? WHERE actor=?');
  const kiosk = db.prepare('SELECT * FROM lab2_kiosks WHERE id=?');
  const supply = db.prepare('SELECT * FROM lab2_supply WHERE id=?');
  const offerRow = db.prepare('SELECT * FROM lab2_offers WHERE id=?');
  const req = db.prepare('SELECT * FROM lab2_requests WHERE actor=? AND request_id=?');
  const putReq = db.prepare('INSERT INTO lab2_requests VALUES (?,?,?,?,?)');
  const actorKey = name => { const key=normalizeLogin(name); if (!validActor(key)) fail('invalid_actor'); return key; };
  const nowOK = now => { if (!integer(now,0,Number.MAX_SAFE_INTEGER-LEASE-OFFER_TTL)) fail('invalid_time'); return now; };
  const definition = id => { if (!validKiosk(id) || !defs.has(id)) fail('invalid_kiosk'); return defs.get(id); };
  const readWallet = name => { const row=wallet.get(name); if (!row || !integer(row.balance,0,MAX)) fail('no_wallet'); return row.balance; };
  const readEarn = name => { const row=earn.get(name); if (!row || !integer(row.balance,0,MAX)) fail('no_wallet'); return row.balance; };
  const credit = (get,set,name,amount) => {
    const value=get(name); if (!integer(amount,0,MAX) || value>MAX-amount) fail('money_limit');
    if (set.run(value+amount,name).changes!==1) throw Error('wallet_missing');
  };
  const debit = (name,amount) => {
    const value=readWallet(name); if (!integer(amount,1,MAX) || value<amount) fail('insufficient_funds');
    if (setWallet.run(value-amount,name).changes!==1) throw Error('wallet_missing');
  };
  const settle = (row,now) => {
    if (!row || !integer(row.income_last,0,Number.MAX_SAFE_INTEGER)) fail('invalid_kiosk');
    if (now<=row.income_last) return true;
    const periods=Math.floor((now-row.income_last)/HOUR), current=readEarn(row.owner);
    const n=Math.min(periods,Math.floor((MAX-current)/HOURLY));
    if (n) {
      setEarn.run(current+n*HOURLY,row.owner);
      db.prepare('UPDATE lab2_kiosks SET income_last=income_last+? WHERE id=?').run(n*HOUR,row.id);
    }
    return n===periods;
  };
  const own = (id,actor) => { definition(id); const row=kiosk.get(id); if (!row || row.owner!==actor) fail('not_owner'); return row; };
  const activeSupply = id => !!db.prepare("SELECT 1 FROM lab2_supply WHERE kiosk=? AND status IN ('open','claimed')").get(id);
  const op = (name,requestId,payload,fn) => {
    const actor=actorKey(name); if (!validRequest(requestId)) fail('invalid_request');
    const encoded=JSON.stringify(payload);
    return db.transaction(() => {
      const old=req.get(actor,requestId);
      if (old) {
        if (old.payload!==encoded) fail('request_reused');
        if (old.outcome==='cancelled') fail('request_cancelled');
        return JSON.parse(old.result);
      }
      const result=fn(actor);
      putReq.run(actor,requestId,encoded,'committed',JSON.stringify(result));
      return result;
    }).immediate();
  };
  // Resolve an uncertain operation. A cancellation is a durable tombstone:
  // a delayed original packet can no longer commit, even after a restart.
  const recover = (name,requestId,payload) => {
    const actor=actorKey(name); if (!validRequest(requestId) || !payload || typeof payload!=='object' || Array.isArray(payload)) fail('invalid_request');
    const encoded=JSON.stringify(payload);
    return db.transaction(() => {
      const old=req.get(actor,requestId);
      if (old && old.payload!==encoded) fail('request_reused');
      if (!old) { putReq.run(actor,requestId,encoded,'cancelled',null); return {outcome:'cancelled'}; }
      return old.outcome==='committed' ? {outcome:'committed',result:JSON.parse(old.result)} : {outcome:'cancelled'};
    }).immediate();
  };
  // Test setup only. This is not an account registration or legacy migration.
  function seedWallet(name,balance) {
    const actor=actorKey(name); if (!integer(balance,0,MAX)) fail('invalid_amount');
    db.transaction(() => { db.prepare('INSERT INTO lab2_wallets VALUES (?,?)').run(actor,balance); db.prepare('INSERT INTO lab2_earnings VALUES (?,0)').run(actor); }).immediate();
  }
  function purchase(name,id,requestId,now=Date.now()) {
    nowOK(now); const def=definition(id);
    return op(name,requestId,{op:'purchase',id},actor => {
      if (kiosk.get(id)) fail('owned'); debit(actor,def.price);
      db.prepare('INSERT INTO lab2_kiosks VALUES (?,?,0,?)').run(id,actor,now);
      return {id,owner:actor,stock:0,cost:def.price};
    });
  }
  function order(name,id,qty,requestId,now=Date.now()) {
    nowOK(now); definition(id); if (!integer(qty,1,CAPACITY)) fail('invalid_quantity');
    return op(name,requestId,{op:'order',id,qty},actor => {
      const row=own(id,actor); if (row.stock+qty>CAPACITY) fail('capacity');
      if (activeSupply(id)) fail('order_exists');
      if (db.prepare("SELECT 1 FROM lab2_offers WHERE kiosk=? AND status='open' AND expires>?").get(id,now)) fail('offer_open');
      const cost=qty*UNIT_COST; debit(actor,cost);
      const result=db.prepare("INSERT INTO lab2_supply(kiosk,owner,qty,status,created) VALUES (?,?,?,'open',?)").run(id,actor,qty,now);
      return {id:Number(result.lastInsertRowid),kiosk:id,qty,cost};
    });
  }
  function claim(name,id,requestId,now=Date.now()) {
    nowOK(now); if (!integer(id,1,MAX)) fail('invalid_order');
    return op(name,requestId,{op:'claim',id},actor => {
      readWallet(actor); const row=supply.get(id);
      if (!row || !(row.status==='open' || (row.status==='claimed' && row.lease_until<=now))) fail('unavailable');
      const token=randomBytes(24).toString('hex'), until=now+LEASE;
      db.prepare("UPDATE lab2_supply SET status='claimed',driver=?,token=?,lease_until=? WHERE id=?").run(actor,token,until,id);
      return {id,kiosk:row.kiosk,qty:row.qty,token,leaseUntil:until};
    });
  }
  function deliver(name,id,token,requestId,now=Date.now()) {
    nowOK(now); if (!integer(id,1,MAX) || typeof token!=='string' || !/^[a-f0-9]{48}$/.test(token)) fail('invalid_order');
    return op(name,requestId,{op:'deliver',id,token},actor => {
      const row=supply.get(id);
      if (!row || row.status!=='claimed' || row.driver!==actor || row.token!==token || row.lease_until<=now) fail('unavailable');
      const shop=kiosk.get(row.kiosk);
      if (!shop || shop.owner!==row.owner || shop.stock+row.qty>CAPACITY) fail('business_changed');
      credit(readWallet,setWallet,actor,DRIVER_REWARD);
      db.prepare('UPDATE lab2_kiosks SET stock=stock+? WHERE id=?').run(row.qty,row.kiosk);
      db.prepare("UPDATE lab2_supply SET status='delivered',token=NULL,lease_until=0 WHERE id=?").run(id);
      return {id,stock:shop.stock+row.qty,reward:DRIVER_REWARD};
    });
  }
  function cancelOrder(name,id,requestId,now=Date.now()) {
    nowOK(now); if (!integer(id,1,MAX)) fail('invalid_order');
    return op(name,requestId,{op:'cancel_order',id},actor => {
      const row=supply.get(id);
      if (!row || row.owner!==actor || !(row.status==='open' || (row.status==='claimed' && row.lease_until<=now))) fail('unavailable');
      credit(readWallet,setWallet,actor,row.qty*UNIT_COST);
      db.prepare("UPDATE lab2_supply SET status='cancelled',token=NULL,lease_until=0 WHERE id=?").run(id);
      return {id,refund:row.qty*UNIT_COST};
    });
  }
  function buyItem(name,id,item,qty,requestId,now=Date.now()) {
    nowOK(now); const def=definition(id);
    if (typeof item!=='string' || !def.items.has(item) || !integer(qty,1,CAPACITY)) fail('invalid_item');
    return op(name,requestId,{op:'buy_item',id,item,qty},actor => {
      const row=kiosk.get(id); if (!row || row.stock<qty) fail('out_of_stock');
      const cost=def.items.get(item)*qty; if (!integer(cost,1,MAX)) fail('invalid_amount');
      const previous=db.prepare('SELECT qty FROM lab2_inventory WHERE actor=? AND item=?').get(actor,item)?.qty ?? 0;
      if (!integer(previous,0,MAX-qty)) fail('inventory_limit');
      debit(actor,cost); credit(readEarn,setEarn,row.owner,cost);
      db.prepare('UPDATE lab2_kiosks SET stock=stock-? WHERE id=?').run(qty,id);
      db.prepare('INSERT INTO lab2_inventory VALUES (?,?,?) ON CONFLICT(actor,item) DO UPDATE SET qty=excluded.qty').run(actor,item,previous+qty);
      return {id,item,qty,cost,stock:row.stock-qty};
    });
  }
  function collect(name,requestId,now=Date.now()) {
    nowOK(now);
    return op(name,requestId,{op:'collect'},actor => {
      for (const row of db.prepare('SELECT * FROM lab2_kiosks WHERE owner=?').all(actor)) settle(row,now);
      const amount=readEarn(actor); if (!amount) fail('nothing_to_collect');
      credit(readWallet,setWallet,actor,amount); setEarn.run(0,actor);
      return {amount};
    });
  }
  function offer(name,id,buyer,price,requestId,now=Date.now()) {
    nowOK(now); definition(id); buyer=actorKey(buyer);
    if (!integer(price,1,MAX)) fail('invalid_price');
    return op(name,requestId,{op:'offer',id,buyer,price},seller => {
      own(id,seller); readWallet(buyer); if (buyer===seller) fail('same_actor');
      if (activeSupply(id)) fail('delivery_open');
      db.prepare("UPDATE lab2_offers SET status='expired' WHERE kiosk=? AND status='open' AND expires<=?").run(id,now);
      if (db.prepare("SELECT 1 FROM lab2_offers WHERE kiosk=? AND status='open'").get(id)) fail('offer_open');
      const offerId=randomBytes(16).toString('hex'), expires=now+OFFER_TTL;
      db.prepare("INSERT INTO lab2_offers VALUES (?,?,?,?,?,'open',?)").run(offerId,id,seller,buyer,price,expires);
      return {id:offerId,kiosk:id,seller,buyer,price,expires};
    });
  }
  function accept(name,id,requestId,now=Date.now()) {
    nowOK(now); if (typeof id!=='string' || !/^[a-f0-9]{32}$/.test(id)) fail('invalid_offer');
    return op(name,requestId,{op:'accept',id},buyer => {
      const o=offerRow.get(id); if (!o || o.buyer!==buyer) fail('offer_not_found');
      if (o.status!=='open' || o.expires<=now) fail('offer_closed');
      const row=own(o.kiosk,o.seller); if (activeSupply(o.kiosk)) fail('delivery_open');
      // Anything earned before the sale belongs to the seller, never the buyer.
      if (!settle(row,now)) fail('earnings_full');
      debit(buyer,o.price); credit(readWallet,setWallet,o.seller,o.price);
      if (db.prepare('UPDATE lab2_kiosks SET owner=?,income_last=? WHERE id=? AND owner=?').run(buyer,Math.max(now,row.income_last),o.kiosk,o.seller).changes!==1) fail('conflict');
      if (db.prepare("UPDATE lab2_offers SET status='accepted' WHERE id=? AND status='open'").run(id).changes!==1) fail('conflict');
      return {id,kiosk:o.kiosk,seller:o.seller,buyer,price:o.price,stock:row.stock};
    });
  }
  function view(name,now=Date.now()) {
    const actor=actorKey(name); nowOK(now);
    return db.transaction(() => {
      const rows=db.prepare('SELECT * FROM lab2_kiosks WHERE owner=? ORDER BY id').all(actor);
      for (const row of rows) settle(row,now);
      return {wallet:readWallet(actor),earnings:readEarn(actor),kiosks:db.prepare('SELECT * FROM lab2_kiosks WHERE owner=? ORDER BY id').all(actor),
        inventory:db.prepare('SELECT item,qty FROM lab2_inventory WHERE actor=? ORDER BY item').all(actor)};
    }).immediate();
  }
  return {seedWallet,purchase,order,claim,deliver,cancelOrder,buyItem,collect,offer,accept,recover,view};
}
module.exports={createBusinessLogisticsLab,CAPACITY,UNIT_COST,HOURLY,HOUR,DRIVER_REWARD,LEASE,OFFER_TTL,MAX};
