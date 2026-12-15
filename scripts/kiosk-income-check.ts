import './domstub';
import { strict as assert } from 'node:assert';
import { advanceKioskIncome, advanceHourlyKioskIncome, kioskPayout, KIOSK_BALANCE_LIMIT as MAX } from '../src/game/kioskIncome';
import { Game } from '../src/game/game';
import { runCommand } from '../src/game/commands';
import { KIOSK_TYPES, KIOSK_HOURLY_INCOME, KIOSK_PERIOD } from '../src/game/data';

const k = { id: 0, last: 100_000, acc: 0, closed: false };
const step = (now: number) => advanceKioskIncome(k, 10, 60_000, 2, now);
assert(step(159_999)); assert.equal(k.acc, 0); assert.equal(k.last, 100_000);
assert(step(160_000)); assert.equal(k.acc, 10); assert.equal(k.last, 160_000);
assert(step(160_001)); assert.equal(k.acc, 10);
assert(step(100_000)); assert.equal(k.last, 160_000); assert.equal(k.acc, 10, 'откат часов не начисляет доход');
assert(step(1_000_000)); assert.equal(k.acc, 20); assert.equal(k.last, 1_000_000);
k.acc = 50; assert(step(1_060_000)); assert.equal(k.acc, 50, 'старые накопления выше нового лимита не пропадают');
k.closed = true; assert(step(1_120_000)); assert.equal(k.acc, 50); assert.equal(k.last, 1_120_000);
const beforeInvalid = { ...k }; assert(!advanceKioskIncome(k, NaN, 60_000, 2, 1_200_000)); assert.deepEqual(k, beforeInvalid);
assert(!advanceKioskIncome({ ...k, acc: -1 }, 10, 60_000, 2, 1_200_000));
const rows = [{id:0,last:0,acc:5}, {id:1,last:0,acc:7}];
assert.deepEqual(kioskPayout(rows, MAX - 12), {ok:true, amount:12, entries:rows});
assert.deepEqual(kioskPayout(rows, MAX - 11), {ok:false,reason:'limit'}); assert.deepEqual(rows.map(r=>r.acc), [5,7]);
assert.deepEqual(kioskPayout(rows, MAX - 5, 0), {ok:true,amount:5,entries:[rows[0]]});
assert.deepEqual(kioskPayout([{id:0,last:0,acc:NaN}], 0), {ok:false,reason:'invalid'});
assert.deepEqual(kioskPayout(rows, NaN), {ok:false,reason:'invalid'});
assert.deepEqual(kioskPayout([null as any], 0), {ok:false,reason:'invalid'});
assert.deepEqual(kioskPayout([rows[0], {...rows[0]}], 0), {ok:false,reason:'invalid'});

// Preserve and settle the old minute-based balance once, then use 70/hour.
const legacy: any = {id:0,last:100_000,acc:500,stock:0};
assert(advanceHourlyKioskIncome(legacy,140,280_000));
assert.equal(legacy.acc,920); assert.equal(legacy.last,280_000); assert.equal(legacy.incomeVersion,2);
assert(advanceHourlyKioskIncome(legacy,140,280_000+3_599_999)); assert.equal(legacy.acc,920);
assert(advanceHourlyKioskIncome(legacy,140,280_000+3_600_000)); assert.equal(legacy.acc,990, 'empty stock does not stop fixed income');
assert(advanceHourlyKioskIncome(legacy,140,280_000+3_600_000)); assert.equal(legacy.acc,990, 'same interval is not paid twice');
const oldBalance:any={id:0,last:0,acc:50_000,incomeVersion:2};
assert(advanceHourlyKioskIncome(oldBalance,140,200*3_600_000));
assert.equal(oldBalance.acc,64_000, 'legacy cash above the old cap and >120 hours still earn income');
const capped:any={id:0,last:0,acc:MAX-50,incomeVersion:2};
assert(advanceHourlyKioskIncome(capped,140,7_200_000)); assert.equal(capped.last,0);
capped.acc=0; assert(advanceHourlyKioskIncome(capped,140,7_200_000));
assert.equal(capped.acc,140, 'uncredited periods remain after the wallet limit is reached');
const closed:any={id:0,last:1_000,acc:123,closed:true};
assert(advanceHourlyKioskIncome(closed,140,600_000)); assert.equal(closed.acc,123); assert.equal(closed.last,600_000);
assert(advanceHourlyKioskIncome(closed,140,100)); assert.equal(closed.last,600_000);
const legacyFuture:any={id:0,last:600_000,acc:123,closed:true};
assert(advanceHourlyKioskIncome(legacyFuture,140,100)); assert.equal(legacyFuture.last,600_000, 'legacy migration cannot rewind a closed kiosk');

const realNow = Date.now; let time = 1_000_000; Date.now = () => time;
try {
  const messages:string[] = []; let saves = 0;
  const g = Object.create(Game.prototype) as any;
  Object.assign(g,{online:false,L:{kiosks:[{id:0,type:0}]},state:{money:MAX-5,kiosks:[{id:0,last:time,acc:10,closed:false}]},
    sysMsg:(s:string)=>messages.push(s),toast:(s:string)=>messages.push(s),
    save:()=>{saves++; return true;},sound:{coin(){}}});
  const own = g.state.kiosks[0];
  g.collectKiosks(); assert.equal(own.acc,10); assert.equal(g.state.money,MAX-5); assert.equal(saves,0); assert.match(messages.at(-1)!,/останется в кассе/);
  g.state.money = 0; g.collectKiosks(); assert.equal(own.acc,0); assert.equal(g.state.money,10); assert.equal(saves,1);
  const start = own.last; time += 20_000;
  runCommand(g, '/bizopen'); assert.equal(own.last,start, 'повторное открытие не обнуляет частичный период'); assert.equal(saves,1);
  runCommand(g, '/bizclose 99'); assert.equal(own.closed,false); assert.equal(saves,1);
  runCommand(g, '/bizclose 1oops'); assert.equal(own.closed,false); assert.equal(saves,1);
  time += KIOSK_PERIOD * 1000 - 20_000; runCommand(g, '/bizclose 1'); assert(own.closed); assert.equal(g.state.money,10 + KIOSK_HOURLY_INCOME);
  const saved = saves; runCommand(g, '/bizclose 1'); assert.equal(saves,saved);
  time += 600_000; g.updateKiosks(); assert.equal(own.acc,0);
  runCommand(g, '/bizopen 1'); assert.equal(own.last,time); assert.equal(own.closed,false);
  time += KIOSK_PERIOD * 1000 - 1; g.updateKiosks(); assert.equal(own.acc,0);
  time += 1; g.updateKiosks(); assert.equal(own.acc,KIOSK_HOURLY_INCOME);
  g.state.money = MAX; const retained = own.acc;
  runCommand(g, '/bizclose 1'); assert(own.closed); assert.equal(own.acc,retained,'доход остаётся в кассе, если баланс полон');
  g.state.money = 0; g.collectKiosks(0); assert.equal(own.acc,0); assert.equal(g.state.money,retained);
  g.state.kiosks.push({id:999999,last:time,acc:123}); assert.doesNotThrow(()=>g.updateKiosks());
  const cashBefore = g.state.money; g.collectKiosks(); assert.equal(g.state.money,cashBefore); assert.equal(g.state.kiosks[1].acc,123); assert.match(messages.at(-1)!,/повреждены/);
} finally { Date.now = realNow; }
console.log('✓ доход ларьков: периоды, откат часов, лимиты, закрытие и открытие без потери денег');
