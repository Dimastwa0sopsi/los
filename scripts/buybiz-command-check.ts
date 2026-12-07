import './domstub';
import { strict as assert } from 'node:assert';
import { Game } from '../src/game/game';
import { KIOSK_TYPES } from '../src/game/data';
import { runCommand } from '../src/game/commands';

const g = Object.create(Game.prototype) as any;
const messages: string[] = [];
let saves = 0;
Object.assign(g, {
  online: false,
  L: { kiosks: [
    { id: 0, x: 1, z: 0, type: 0 },
    { id: 1, x: 15, z: 0, type: 1 },
    { id: 2, x: 120, z: 0, type: 2 },
    { id: 3, x: 121, z: 0, type: 0 },
  ] },
  state: { nick: 'Игрок', money: 10000000, kiosks: [{ id: 0, last: 1, acc: 0 }] },
  playerWorldPos: () => ({ x: 0, z: 0 }),
  toast: (s: string) => messages.push(s), sysMsg: (s: string) => messages.push(s),
  save: () => { saves++; return true; }, sound: { coin() {}, error() {} },
});
const cmd = (s: string) => { messages.length = 0; assert(runCommand(g, s)); };
const before = () => JSON.stringify({ money: g.state.money, kiosks: g.state.kiosks, saves });
const unchanged = (snapshot: string) => assert.equal(before(), snapshot);

cmd('/bizlist'); assert.match(messages[0], /ID 1:/); assert.match(messages[0], /ID 2:/); assert.match(messages[0], /государство/);
let snapshot = before();
for (const s of ['/buybiz 0', '/buybiz -1', '/buybiz 2abc', '/buybiz 2 3', '/buybiz 999999999999999999999']) {
  cmd(s); assert.match(messages[0], /Использование/); unchanged(snapshot);
}
cmd('/buybiz 99'); assert.match(messages[0], /не найден/); unchanged(snapshot);
cmd('/buybiz 1'); assert.match(messages[0], /принадлежит/); unchanged(snapshot);
cmd('/buybiz 4'); assert.match(messages[0], /далеко/); unchanged(snapshot);
g.online = true; cmd('/buybiz'); assert.match(messages[0], /Онлайн-покупка/); unchanged(snapshot);
g.buyKiosk(1); assert.match(messages.at(-1)!, /Онлайн-покупка/); unchanged(snapshot);
g.online = false;
g.buyKiosk(-1); g.buyKiosk(999); g.buyKiosk(NaN); unchanged(snapshot);
const money = g.state.money;
cmd('/buybiz'); assert.equal(g.state.kiosks.at(-1).id, 1, 'пропускаем свой ближайший объект');
assert.equal(g.state.money, money - KIOSK_TYPES[1].price); assert.equal(saves, 1);
cmd('/buybiz 3'); assert.equal(g.state.kiosks.at(-1).id, 2, 'граница 120 м включена'); assert.equal(saves, 2);
snapshot = before(); cmd('/buybiz'); assert.match(messages[0], /нет свободных/); unchanged(snapshot);
g.state.money = 0; g.L.kiosks[3].x = 2; snapshot = before();
cmd('/buybiz 4'); assert.match(messages[0], /Недостаточно/); unchanged(snapshot);
g.state.money = 10000000; cmd('/buybiz 4'); assert.equal(g.state.kiosks.at(-1).id, 3); assert.equal(saves, 3);
snapshot = before(); g.buyKiosk(3); assert.match(messages.at(-1)!, /уже ваш/); unchanged(snapshot);
g.playerWorldPos = () => ({ x: NaN, z: 0 }); cmd('/buybiz'); assert.match(messages[0], /положение/); unchanged(snapshot);
const owned = g.state.kiosks.find((k: any) => k.id === 3); owned.acc = 321; const cash = g.state.money;
g.collectKiosks(3); assert.equal(g.state.money, cash + 321); assert.equal(owned.acc, 0); assert.equal(saves, 4, 'доход сохраняется сразу');
snapshot = before(); g.collectKiosks(3); unchanged(snapshot);
console.log('✓ покупка ларька: ID, ближайший свободный, дистанция, деньги, повтор, сохранение дохода и блокировка онлайн');
