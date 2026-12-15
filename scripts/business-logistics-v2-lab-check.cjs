'use strict';
// Disposable SQLite only. This tests the lab rules, not live-client safety.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const Database = require('better-sqlite3');
const catalogue = require('../server/business-catalogue.json');
const {createBusinessLogisticsLab,CAPACITY,UNIT_COST,HOURLY,HOUR,DRIVER_REWARD,LEASE,MAX} = require('../server/business-logistics-v2-lab.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'los-biz2-lab-')), file=path.join(dir,'lab.sqlite');
const id='kiosk:0', item='water', requests=n=>`business-lab-request-${String(n).padStart(12,'0')}`;
const fails=(fn,code)=>assert.throws(fn,e=>e.code===code,code);
let db, lab;
function open() { db=new Database(file); lab=createBusinessLogisticsLab(db,catalogue,'DISPOSABLE_DATABASE_ONLY'); }
function row(id) { return db.prepare('SELECT * FROM lab2_kiosks WHERE id=?').get(id); }
try {
  db=new Database(file);
  assert.throws(()=>createBusinessLogisticsLab(db,catalogue),/disposable_database_required/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'lab2_%'").get().n,0);
  db.close(); open();
  for(const name of ['alice','bob','driver','backup']) lab.seedWallet(name,100_000);
  const price=catalogue.businesses.find(x=>x.id===id).legacyPrice;
  const base=catalogue.businesses.find(x=>x.id===id).items[item];
  const retail=UNIT_COST+base, t=1_800_000_000_000;
  const acquired=lab.purchase('alice',id,requests(1),t);
  assert.equal(acquired.cost,price); assert.equal(acquired.stock,0);
  assert.deepEqual(lab.purchase('alice',id,requests(1),t+1),acquired);
  fails(()=>lab.purchase('bob',id,requests(2),t+1),'owned');
  fails(()=>lab.buyItem('bob',id,item,1,requests(3),t+1),'out_of_stock');
  assert.equal(lab.view('alice',t+HOUR).earnings,HOURLY,'fixed income with empty stock');
  assert.equal(lab.view('alice',t+HOUR).earnings,HOURLY,'same hour cannot be paid twice');
  assert.equal(lab.view('alice',t+HOUR-1).earnings,HOURLY,'backwards clock cannot create income');

  // Payment is 10 per item, stock remains empty until a driver delivers.
  fails(()=>lab.order('alice',id,CAPACITY+1,requests(4),t+HOUR),'invalid_quantity');
  const order=lab.order('alice',id,CAPACITY,requests(5),t+HOUR);
  assert.equal(order.cost,10_000); assert.equal(row(id).stock,0);
  assert.deepEqual(lab.order('alice',id,CAPACITY,requests(5),t+HOUR),order);
  fails(()=>lab.order('alice',id,1,requests(6),t+HOUR),'order_exists');
  fails(()=>lab.offer('alice',id,'bob',40_000,requests(7),t+HOUR),'delivery_open');
  const first=lab.claim('driver',order.id,requests(8),t+HOUR+1);
  fails(()=>lab.claim('backup',order.id,requests(9),t+HOUR+2),'unavailable');
  // Reclaim after a disconnect and restart; the old lease/token is useless.
  db.close(); open();
  const second=lab.claim('backup',order.id,requests(10),t+HOUR+LEASE+2);
  assert.notEqual(first.token,second.token);
  fails(()=>lab.deliver('driver',order.id,first.token,requests(11),t+HOUR+LEASE+3),'unavailable');
  const arrived=lab.deliver('backup',order.id,second.token,requests(12),t+HOUR+LEASE+3);
  assert.equal(arrived.stock,1000); assert.equal(arrived.reward,DRIVER_REWARD);
  assert.deepEqual(lab.deliver('backup',order.id,second.token,requests(12),t+HOUR+LEASE+4),arrived);
  fails(()=>lab.deliver('backup',order.id,second.token,requests(13),t+HOUR+LEASE+4),'unavailable');
  assert.equal(lab.view('backup',t+HOUR+LEASE+4).wallet,100_000+DRIVER_REWARD);
  fails(()=>lab.order('alice',id,1,requests(14),t+HOUR+LEASE+4),'capacity');

  const sale=lab.buyItem('bob',id,item,2,requests(15),t+HOUR+LEASE+5);
  assert.equal(sale.cost,2*retail); assert.equal(sale.stock,998);
  assert.deepEqual(lab.buyItem('bob',id,item,2,requests(15),t+HOUR+LEASE+6),sale);
  assert.equal(lab.view('bob',t+HOUR+LEASE+6).inventory.find(x=>x.item===item).qty,2);
  assert.equal(lab.view('alice',t+HOUR+LEASE+6).earnings,HOURLY+2*retail,'sales revenue is added to fixed income');
  fails(()=>lab.buyItem('bob',id,item,3,requests(15),t+HOUR+LEASE+6),'request_reused');

  // Lost offer/accept responses: atomic transfer, status and receipt commit
  // together. A different request cannot accept the same offer a second time.
  const offer=lab.offer('alice',id,'bob',40_000,requests(16),t+2*HOUR);
  fails(()=>lab.accept('driver',offer.id,requests(17),t+2*HOUR),'offer_not_found');
  const trade=lab.accept('bob',offer.id,requests(18),t+2*HOUR);
  assert.equal(trade.price,40_000); assert.equal(trade.stock,998); assert.equal(row(id).owner,'bob');
  assert.deepEqual(lab.accept('bob',offer.id,requests(18),t+2*HOUR+1),trade);
  fails(()=>lab.accept('bob',offer.id,requests(19),t+2*HOUR+1),'offer_closed');
  db.close(); open();
  assert.deepEqual(lab.recover('bob',requests(18),{op:'accept',id:offer.id}),{outcome:'committed',result:trade});
  assert.equal(lab.view('bob',t+3*HOUR).wallet,100_000-2*retail-40_000);
  assert.equal(lab.view('bob',t+3*HOUR).earnings,HOURLY,'new owner earns from transfer time');
  const seller=lab.view('alice',t+3*HOUR);
  assert.equal(seller.wallet,100_000-price-10_000+40_000);
  assert.equal(seller.earnings,2*HOURLY+2*retail,'pre-sale revenue remains with seller');
  assert.equal(lab.collect('alice',requests(20),t+3*HOUR).amount,seller.earnings);
  assert.deepEqual(lab.collect('alice',requests(20),t+3*HOUR+1),{amount:seller.earnings});

  // Recover-before-execute fences a delayed packet, including after restart.
  const pending={op:'buy_item',id,item,qty:1};
  assert.deepEqual(lab.recover('alice',requests(21),pending),{outcome:'cancelled'});
  db.close(); open();
  fails(()=>lab.buyItem('alice',id,item,1,requests(21),t+3*HOUR+1),'request_cancelled');
  fails(()=>lab.buyItem('alice',id,item,2,requests(21),t+3*HOUR+1),'request_reused');
  assert.equal(row(id).stock,998);

  // SQLite failure after debit/credit rolls back the receipt and every change.
  db.exec("CREATE TRIGGER lab_fail_stock BEFORE UPDATE OF stock ON lab2_kiosks BEGIN SELECT RAISE(ABORT,'simulated failure'); END");
  const a0=lab.view('alice',t+3*HOUR+2), b0=lab.view('bob',t+3*HOUR+2);
  assert.throws(()=>lab.buyItem('alice',id,item,1,requests(22),t+3*HOUR+2),/simulated failure/);
  assert.deepEqual(lab.view('alice',t+3*HOUR+2),a0); assert.deepEqual(lab.view('bob',t+3*HOUR+2),b0);
  assert.equal(row(id).stock,998);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM lab2_requests WHERE actor=? AND request_id=?').get('alice',requests(22)).n,0);
  db.exec('DROP TRIGGER lab_fail_stock');
  assert.equal(lab.buyItem('alice',id,item,1,requests(22),t+3*HOUR+2).stock,997);

  const supply=lab.order('bob',id,3,requests(23),t+3*HOUR+3);
  assert.equal(supply.cost,30); assert.equal(row(id).stock,997);
  const refund=lab.cancelOrder('bob',supply.id,requests(24),t+3*HOUR+4);
  assert.equal(refund.refund,30); assert.deepEqual(lab.cancelOrder('bob',supply.id,requests(24),t+3*HOUR+5),refund);
  assert.equal(row(id).stock,997);
  // A capped earnings register retains uncredited time for the next collect.
  db.prepare('UPDATE lab2_earnings SET balance=? WHERE actor=?').run(MAX-50,'bob');
  const originalLast=row(id).income_last;
  lab.view('bob',t+10*HOUR);
  assert.equal(row(id).income_last,originalLast,'income time not discarded when earnings are full');
  console.log('✓ disposable SQLite: 70/hour with empty stock, 1000-capacity/10-per-item, paid orders, truck delivery and sales');
  console.log('✓ trade, lost acknowledgements, tombstones, restart, stale leases and SQLite failures are atomic in the lab');
  console.log('✓ lab only: no live migration, client save protection, online UI or trusted truck presence was tested');
} finally { if(db?.open) db.close(); fs.rmSync(dir,{recursive:true,force:true}); }
