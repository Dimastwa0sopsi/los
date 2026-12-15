import './domstub';
import { strict as assert } from 'node:assert';
import { Game } from '../src/game/game';
import { newState, loadState, saveState } from '../src/game/state';
import { SAVE_KEY } from '../src/game/config';
import { KIOSK_TYPES } from '../src/game/data';
import { runCommand } from '../src/game/commands';

let failWrite = false; let writes = 0; let failOnWrite = -1; const data = new Map<string, string>();
(globalThis as any).localStorage = {
  setItem(key: string, value: string) { writes++; if (failWrite || writes === failOnWrite) throw new Error('quota'); data.set(key, value); },
  getItem(key: string) { return data.get(key) ?? null; },
  removeItem(key: string) { data.delete(key); },
};
const state = newState('m', {x:0,z:0,a:0}); state.money = 1_000_000;
const messages: string[] = [];
const g = Object.create(Game.prototype) as any;
Object.assign(g, {state, online:false, onlineRequired:false, economyLabPaused:false, interior:null, vehicles:[],
  L:{kiosks:[{id:0,type:0,x:0,z:0}]}, playerWorldPos:()=>({x:0,z:0,a:0}),
  toast:(s:string)=>messages.push(s),sysMsg:(s:string)=>messages.push(s),sound:{coin(){},error(){}}});
assert(g.save()); const initial = loadState()!; assert.equal(initial.money,1_000_000);
failWrite = true; g.buyKiosk(0); assert.equal(state.money,1_000_000); assert.equal(state.kiosks.length,0);
assert.match(messages.at(-1)!,/Покупка отменена/); assert.equal(loadState()!.money,initial.money);
failWrite = false; g.buyKiosk(0); assert.equal(state.money,1_000_000-KIOSK_TYPES[0].price);
assert.equal(loadState()!.kiosks.length,1); assert.equal(loadState()!.money,state.money);
const kiosk=state.kiosks[0]; kiosk.acc=300; assert(g.save());
failWrite = true; const balance=state.money; g.collectKiosks(0); assert.equal(kiosk.acc,300); assert.equal(state.money,balance);
assert.equal(loadState()!.kiosks[0].acc,300); assert.match(messages.at(-1)!,/не удалось сохранить/);
runCommand(g,'/bizclose 1'); assert(!kiosk.closed); assert.equal(kiosk.acc,300); assert.equal(state.money,balance); assert.match(messages.at(-1)!,/Изменение отменено/);
failWrite=false; g.collectKiosks(0); assert.equal(kiosk.acc,0); assert.equal(loadState()!.money,balance+300);
assert.equal(loadState()!.kiosks[0].acc,0); runCommand(g,'/bizclose 1'); assert.equal(loadState()!.kiosks[0].closed,true);
failWrite=true; const previousLast=kiosk.last; runCommand(g,'/bizopen 1'); assert(kiosk.closed); assert.equal(kiosk.last,previousLast);
assert(loadState()!.kiosks[0].closed); assert.match(messages.at(-1)!,/Изменение отменено/);
failWrite=false; runCommand(g,'/bizopen 1'); assert.equal(loadState()!.kiosks[0].closed,false);
// A close collects first; if the subsequent status write fails, only closing rolls back.
kiosk.acc=12; assert(g.save()); const beforeClose=state.money; failOnWrite=writes+2;
runCommand(g,'/bizclose 1'); assert.equal(state.money,beforeClose+12); assert.equal(kiosk.acc,0); assert.equal(kiosk.closed,false);
assert.equal(loadState()!.money,beforeClose+12); assert.equal(loadState()!.kiosks[0].closed,false); assert.match(messages.at(-1)!,/Изменение отменено/);
failOnWrite=-1;
g.onlineRequired=true; const prior=state.money; state.kiosks=[]; g.buyKiosk(0); assert.equal(state.money,prior); assert.equal(state.kiosks.length,0);
const circular:any={}; circular.self=circular; assert.equal(saveState(circular),false);
// Online path still sends the snapshot even if browser storage fails; this is not an acknowledgement.
let sent=0; g.online=true; g.onlineRequired=false; g.net={saveAccount(){sent++;}}; failWrite=true;
assert.equal(g.save(),false); assert.equal(sent,1);

// Upgrade a real serialized old save, then save/reload repeatedly. A failed
// write followed by a restart must leave the original balance and old rate
// available for exactly one successful settlement.
const realNow = Date.now; let time = 1_800_000_000_000;
Date.now = () => time;
try {
  failWrite = false;
  const legacy = newState('m', {x:0,z:0,a:0}); legacy.money = 10_000;
  legacy.kiosks = [
    {id:0, last:time - 210_000, acc:500},
    {id:1, last:time - 210_000, acc:33, closed:true},
  ];
  assert(saveState(legacy)); const oldBytes = data.get(SAVE_KEY);
  const upgraded = Object.create(Game.prototype) as any;
  Object.assign(upgraded, {state:loadState(), online:false, onlineRequired:false, economyLabPaused:false, interior:null, vehicles:[],
    L:{kiosks:[{id:0,type:0,x:0,z:0},{id:1,type:1,x:1,z:1}]}, playerWorldPos:()=>({x:0,z:0,a:0}),
    toast:(s:string)=>messages.push(s),sound:{coin(){},error(){}}});
  upgraded.updateKiosks();
  assert.equal(upgraded.state.kiosks[0].acc,920); // 500 + 3 legacy minutes × 140
  assert.equal(upgraded.state.kiosks[1].acc,33, 'closed kiosk earns nothing during migration');
  failWrite = true; assert.equal(upgraded.save(),false); assert.equal(data.get(SAVE_KEY),oldBytes, 'failed save leaves legacy bytes intact');
  upgraded.state = loadState(); failWrite = false; upgraded.updateKiosks();
  assert.equal(upgraded.state.kiosks[0].acc,920, 'replaying an uncommitted migration does not double-credit');
  assert(upgraded.save());
  upgraded.state = loadState(); upgraded.updateKiosks();
  assert.equal(upgraded.state.kiosks[0].acc,920); assert.equal(upgraded.state.kiosks[0].incomeVersion,2);
  assert.equal(upgraded.state.kiosks[1].incomeVersion,2);
  time += 3_599_999; upgraded.updateKiosks(); assert.equal(upgraded.state.kiosks[0].acc,920);
  time += 1; upgraded.updateKiosks(); assert.equal(upgraded.state.kiosks[0].acc,990);
  assert(upgraded.save()); upgraded.state = loadState(); upgraded.updateKiosks();
  assert.equal(upgraded.state.kiosks[0].acc,990, 'saved hourly credit cannot repeat after reload');
  assert.equal(upgraded.state.kiosks[1].acc,33);
  upgraded.collectKiosks(); assert.equal(upgraded.state.money,11_023);
  upgraded.state = loadState(); upgraded.updateKiosks();
  assert.equal(upgraded.state.money,11_023); assert.deepEqual(upgraded.state.kiosks.map((k:any)=>k.acc),[0,0]);
  time += 3_600_000; upgraded.updateKiosks(); assert.deepEqual(upgraded.state.kiosks.map((k:any)=>k.acc),[70,0]);
} finally { Date.now = realNow; failWrite = false; }
console.log('✓ одиночный бизнес: ошибки записи, откат покупки/сбора/статуса, повтор и чтение сохранения');
console.log('✓ старое сохранение: однократный переход, ошибка записи, два reload и доход 70/час');
