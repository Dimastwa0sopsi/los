/* Проверка каталога сервера и фактической выдачи в Game без браузера. */
import './domstub';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/game/game';
import { ITEMS } from '../src/game/data';

const section = readFileSync('server/server.js', 'utf8').split('const ITEMS = [')[1]?.split('\n];')[0];
assert(section, 'server item catalogue not found');
const serverItems = new Map<string, {name:string; icon:string; price:number}>();
const pattern = /\['([^']+)',\s*'([^']+)',\s*'([^']+)',\s*(\d+),\s*'[^']+'\]/g;
for (const match of section.matchAll(pattern)) {
  assert(!serverItems.has(match[1]), 'duplicate server item ' + match[1]);
  serverItems.set(match[1], {name:match[2], icon:match[3], price:Number(match[4])});
}
assert.deepEqual([...serverItems.keys()].sort(), Object.keys(ITEMS).sort(), 'server and client must list the same items');
for (const [id, item] of Object.entries(ITEMS)) {
  const remote = serverItems.get(id)!;
  assert.equal(remote.name, item.name, id + ' name');
  assert.equal(remote.icon, item.icon, id + ' icon');
  assert.equal(remote.price, item.price, id + ' price');
}

const g = Object.create(Game.prototype) as any;
g.state = { inventory:{water:1}, ammoBy:{p:7}, look:{} };
g.toast = () => {}; g.sound = {coin:()=>{}}; g.ensureOwnedMask = () => {};
assert(g.grantItem('bread',200));
assert.equal(g.state.inventory.bread,200);
assert(g.grantItem('bread',1));
assert.equal(g.state.inventory.bread,201);
assert(g.grantItem('ammo',200));
assert.equal(g.state.ammoBy.p,6007, 'ammo packs must become usable rounds');
assert.equal(g.state.inventory.ammo,undefined);
assert(g.grantItem('shells',1));
assert.equal(g.state.ammoBy.s,16);
assert(g.takeItem('ammo',2));
assert.equal(g.state.ammoBy.p,5947);
assert(g.grantItem('flashlight',1));
assert(g.grantItem('speaker_10',1));
assert.equal(g.state.inventory.flashlight,1);
assert.equal(g.state.inventory.speaker_10,1);
assert.equal(g.grantItem('nonexistent',1),false);
console.log(`✓ ${serverItems.size} предметов: каталог сервера совпадает с игрой, выдача и патроны работают в Game`);
