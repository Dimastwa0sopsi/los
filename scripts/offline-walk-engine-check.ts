import './domstub';
import { strict as assert } from 'node:assert';
import type * as THREE from 'three';
import { Game } from '../src/game/game';
import { defaultSettings, SAVE_KEY } from '../src/game/config';
import { defaultLook, VEHICLES } from '../src/game/data';
import { Collision } from '../src/game/collision';
import { WALK_CAR, WALK_MAX_SPEED, offlineWalkSpawn } from '../src/game/offlineWalk';
import { playerDrive, Vehicle } from '../src/game/vehicles';

// Only the renderer is replaced: generation, collisions, input, vehicles and
// the game update loop below are the real implementation.
const win = globalThis.window as any;
Object.assign(win, { innerWidth: 1100, innerHeight: 700, devicePixelRatio: 1,
  addEventListener() {}, removeEventListener() {}, location: { search: '' } });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'test', maxTouchPoints: 0, hardwareConcurrency: 4 } });
const doc = globalThis.document as any;
const createElement = doc.createElement;
doc.createElement = (name: string) => {
  const element = createElement(name);
  Object.assign(element, { addEventListener() {}, removeEventListener() {}, remove() {} });
  return element;
};
Object.assign(doc, { addEventListener() {}, removeEventListener() {}, pointerLockElement: null, exitPointerLock() {} });
doc.body.classList = { toggle() {} };
Object.assign(globalThis, { requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
class Store {
  data = new Map<string, string>();
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
}
const store = new Store();
store.setItem(SAVE_KEY, '{"solo":"do not replace"}');
store.setItem('losgorod_save_acc_old', 'other solo slot');
store.setItem('losgorod_save_online_tester', 'online cache');
store.setItem('losgorod_ads', JSON.stringify({ city1: { text: 'соло-щит', tag: 'biz', who: 'Соло', until: 1 } }));
(globalThis as any).localStorage = store;
(globalThis as any).sessionStorage = new Store();
class HeadlessGame extends Game {
  protected createRenderer(): THREE.WebGLRenderer {
    return {
      domElement: document.createElement('canvas'), shadowMap: { enabled: false, type: 0 },
      setPixelRatio() {}, setSize() {}, render() {}, dispose() {}, forceContextLoss() {},
    } as unknown as THREE.WebGLRenderer;
  }
}

async function main() {
  const initialStorage = new Map(store.data);
  const catalog = JSON.stringify(VEHICLES[WALK_CAR]);
  const messages: string[] = [];
  let ready = 0, lastHud: any;
  const host = { clientWidth: 1100, clientHeight: 700, appendChild() {} } as unknown as HTMLElement;
  const settings = { ...defaultSettings(), quality: 'low' as const, effects: false, control: 'pc' as const };
  const g = new HeadlessGame(host, settings, {
    onProgress() {}, onHud(h) { lastHud = h; }, onPanel() {}, onToast(t) { messages.push(t); },
    onReady() { ready++; }, onIntroEnd() {}, onError(e) { throw Error(e); },
  });
  await g.init({ newGame: false, gender: 'm', onlineRequired: true, offlineWalk: true });
  const game = g as any;
  assert.equal(ready, 1);
  assert.equal(g.onlineRequired, false);
  assert.equal(g.state.look.gender, 'f');
  assert.deepEqual(g.state.look, defaultLook('f'));
  assert.equal(g.state.money, 0);
  assert.deepEqual(g.state.inventory, {});
  assert.equal(g.intro, null);
  assert.equal(g.peds.peds.length, 0);
  assert.equal(g.peds.group.children.length, 0);
  assert.equal(g.L.props.filter(p => p.t === 'cow' || p.t === 'chicken').length, 0);
  assert.equal(g.vehicles.length, 1);
  const car = g.inVeh!;
  assert(car && car.hasDriver && !g.passenger);
  assert.equal(car.spec.id, WALK_CAR);
  assert.equal(car.spec.maxSpeed, WALK_MAX_SPEED);
  assert(car.unbreakable);
  assert.equal(JSON.stringify(VEHICLES[WALK_CAR]), catalog, 'каталог машин не меняется');
  assert.equal(g.player.root.parent, car.model.body, 'персонаж сидит именно на водительском месте');
  assert.deepEqual(offlineWalkSpawn(g.L, g.col, VEHICLES[WALK_CAR]), game.walkSpawn);
  assert.equal(g.isWater(car.x, car.z), false, 'первоначальная позиция сухая');
  const spot = { ...game.walkSpawn };

  // The real update loop runs well past the traffic and autosave intervals.
  for (let i = 0; i < 650; i++) {
    if (i === 0) g.input.keys.add('KeyW');
    if (i === 90) g.input.keys.delete('KeyW');
    if (i === 300) g.state.gameTime = 23 * 60;
    if (i === 450) g.state.gameTime = 9 * 60;
    game.update(.05);
    g.input.endFrame();
    assert.equal(g.inVeh, car, `выход на кадре ${i}`);
    assert.equal(g.vehicles.length, 1, `появился транспорт на кадре ${i}`);
    assert.equal(g.peds.peds.length, 0, `появился NPC на кадре ${i}`);
  }
  assert(car.mileage > 0, 'реальная клавиатура приводит машину в движение');
  assert(lastHud?.vehicle && lastHud.vehicle.kmh <= 150);
  assert.equal(g.state.health, 100);
  assert.equal(g.state.food, 80);
  assert.equal(g.state.water, 80);
  assert.equal(g.state.energy, 90);
  assert.equal(car.fuel, 100);
  assert.equal(car.condition, 1);
  assert.equal(g.state.today, undefined, 'обычные ежедневные задания в прогулке не начисляются');
  assert.deepEqual(store.data, initialStorage, 'прогулка не пишет игровой прогресс ни при запуске, ни при автосохранении');

  // Even if a future caller accidentally attaches a quest, it cannot spawn NPCs.
  g.state.quest = { step: 4 }; car.place(-158, 480, 0); g.px = -158; g.pz = 480;
  game.updateQuest(); g.setupQuest();
  assert.equal(g.state.quest.step, 4); assert.equal(g.peds.peds.length, 0);
  delete g.state.quest; g.resetOfflineWalk();

  g.exitVehicle(); g.exitVehicle(true);
  g.input.tapV('enter'); game.handleInput(.05); g.input.endFrame();
  assert.equal(g.inVeh, car, 'обычный, принудительный и мобильный выход запрещены');

  // Driving controls still work; unrelated combat and autopilot inputs cannot
  // activate in the temporary world, even with injected inventory or a future
  // change to the vehicle catalogue.
  const tap = (action: string) => { g.input.tapV(action); game.handleInput(.05); g.input.endFrame(); };
  const lights = car.model.lightsOn, hazards = car.model.hazards;
  tap('lights'); assert.equal(car.model.lightsOn, !lights);
  tap('hazard'); assert.equal(car.model.hazards, !hazards);
  let horns = 0; game.sound.horn = () => { horns++; };
  tap('horn'); assert.equal(horns, 1);
  car.autoMode = 'D'; tap('gearDown'); assert.equal(car.autoMode, 'N');
  tap('gearUp'); assert.equal(car.autoMode, 'D');
  const supportsAutopilot = car.spec.autopilot;
  car.spec.autopilot = true; tap('autopilot'); assert.equal(g.autopilot, false);
  car.spec.autopilot = supportsAutopilot;
  g.state.inventory.pistol = 1;
  g.setWeapon('pistol'); tap('weapon');
  assert.equal(g.weapon, 'fists', 'оружие недоступно и через прямой вызов, и через управление');
  g.weapon = 'pistol'; g.state.magBy = { pistol: 3 }; g.input.tapV('attack');
  game.driveByUpdate(.05, car); g.input.endFrame();
  assert.equal(g.state.magBy.pistol, 3, 'выстрелы из машины отключены даже при подмене состояния');
  g.weapon = 'fists'; delete g.state.inventory.pistol; delete g.state.magBy;
  const health = g.state.health;
  g.damagePlayer(10000); game.crash(car, 80);
  assert.equal(g.state.health, health);
  assert.equal(car.condition, 1);
  assert.equal(g.inVeh, car);
  g.openPanel({ type: 'phone' }); assert.equal(g.panel, null);
  g.cruise = 30; car.speed = 30; g.input.keys.add('KeyW');
  g.openPanel({ type: 'settings' }); assert.equal(g.panel?.type, 'settings');
  assert.equal(car.speed, 0); assert.equal(g.cruise, 0); assert(!g.input.keys.size, 'перед вводом настроек машина останавливается'); g.closePanel();
  g.openPanel({ type: 'map', mode: 'waypoint' }); assert.equal(g.panel?.type, 'map'); g.closePanel();
  g.cruise = 20; car.speed = 20; g.stopOfflineWalkCar(); g.input.enabled = false;
  g.input.keys.add('KeyW'); g.input.setV('gas', true);
  for (let i = 0; i < 10; i++) { game.update(.05); g.input.endFrame(); }
  assert.equal(car.speed, 0, 'отключённый ввод не разгоняет машину за формой');
  assert.equal(g.cruise, 0); g.input.releaseAll(); g.input.enabled = true;
  g.enterOnline('Tester', 'f', false, false, { mode: 'login', password: 'never-send-123' });
  assert.equal(g.net, null, 'временное состояние нельзя напрямую отправить на сервер');

  // Standard vehicle physics, open surface, no tuning and no fuel. It must
  // restore fuel/condition and never exceed the 150 km/h cap.
  car.fuel = 0; car.condition = 0; car.speed = 0; car.x = 0; car.z = 0; car.y = 0; car.heading = 0;
  const clear = new Collision([]);
  let max = 0;
  for (let i = 0; i < 4000; i++) {
    playerDrive(car, { throttle: 1, brake: 0, steer: 0, handbrake: false, wheelie: false, up: 0 }, .05, clear, false, () => false);
    max = Math.max(max, car.speed * 3.6);
  }
  assert(max > 100 && max <= 150 + 1e-7, `скорость ${max}`);
  assert.equal(car.fuel, 100); assert.equal(car.condition, 1);

  // A strong real collision breaks glass on a normal car, but not this one.
  const wall = new Collision([{ x0: -5, x1: 5, z0: 2.3, z1: 2.5, y0: 0, y1: 5 }]);
  const normal = new Vehicle(WALK_CAR, 'static');
  const oldRandom = Math.random; Math.random = () => 0;
  try {
    const crash = (v: Vehicle) => {
      v.place(0, 0, 0, 0); v.speed = 20;
      return playerDrive(v, { throttle: 0, brake: 0, steer: 0, handbrake: false, wheelie: false, up: 0 }, .05, wall, false, () => false);
    };
    const intactNormal = normal.model.glassLeft(), intactWalk = car.model.glassLeft();
    assert(intactNormal > 0 && intactWalk > 0);
    assert(crash(normal).impact > 7); assert(normal.model.glassLeft() < intactNormal);
    assert(crash(car).impact > 7); assert.equal(car.model.glassLeft(), intactWalk, 'в прогулке стекло не разбивается');
  } finally { Math.random = oldRandom; normal.dispose(); }

  // Deep water is recoverable, without ejecting the driver or touching saves.
  game.waterDepthAt = () => 3; game.waterSurfaceAt = () => 1;
  for (let i = 0; i < 40; i++) game.updateVehicleSinking(.1);
  assert(car.immersion > 1);
  assert.equal(g.inVeh, car);
  car.fuel = 0; car.condition = 0; car.speed = 11;
  g.resetOfflineWalk();
  assert.equal(g.inVeh, car); assert.equal(car.immersion, 0); assert.equal(car.fuel, 100); assert.equal(car.condition, 1);
  assert.equal(car.x, spot.x); assert.equal(car.z, spot.z);
  game.px = 9000; game.pz = 9000; game.enforceWorldBounds();
  assert.equal(car.x, spot.x); assert.equal(car.z, spot.z);
  assert.equal(g.px, spot.x); assert.equal(g.pz, spot.z);
  assert.equal(g.save(), false);
  g.dispose();
  assert.deepEqual(store.data, initialStorage, 'выход из прогулки не удаляет и не заменяет сохранения');
  assert(messages.some(s => s.includes('выйти из машины нельзя')));
  console.log(`✓ реальная загрузка и 650 кадров прогулки: женщина, одна машина, нет NPC, изоляция, вода, лимит ${max.toFixed(1)} км/ч`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
