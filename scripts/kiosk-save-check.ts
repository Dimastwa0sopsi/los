import './domstub';
import { strict as assert } from 'node:assert';
import { Game } from '../src/game/game';
import { newState, loadState, saveState } from '../src/game/state';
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
console.log('✓ одиночный бизнес: ошибки записи, откат покупки/сбора/статуса, повтор и чтение сохранения');
