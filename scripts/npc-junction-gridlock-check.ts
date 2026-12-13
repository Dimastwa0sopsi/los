import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout, type Box} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {VEHICLES} from '../src/game/data';
import {AIDriver, laneOff, trafficSpawnOverlap, type AICtx} from '../src/game/vehicles';

const base = generateLayout();
const node = (i: number, j: number) => {
  const found = base.nodes.find(n => n.gi === i && n.gj === j);
  assert(found);
  return found;
};
const center = node(3, 3), ends = [node(2, 3), node(3, 2), node(4, 3), node(3, 4)];
const unlit = {...base, nodes: base.nodes.map(n => n.id === center.id ? {...n, light: false} : n)};
const lit = {...base, nodes: base.nodes.map(n => n.id === center.id ? {...n, light: true} : n)};
const shape = (v: any) => ({x: v.x, z: v.z, heading: v.heading, len: v.spec.len, wid: v.spec.wid});
const cleared = ({v, ai}: Car) => ai.k >= 1 && Math.hypot(v.x - center.x, v.z - center.z) > 20;
type Car = {v: any; ai: AIDriver};

function make(from: number, to: number, id: number | undefined, model: string, speed: number, distance: number): Car {
  const source = ends[from], dx = center.x - source.x, dz = center.z - source.z, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  const v: any = {
    id, x: center.x - ux * distance - uz * 3, y: 0, z: center.z - uz * distance + ux * 3,
    heading: Math.atan2(ux, uz), speed, steer: 0, rpm: 0, shock: 0,
    spec: VEHICLES[model], model: {group: {visible: true}},
  };
  const ai = new AIDriver();
  ai.mode = 'route'; ai.obeyLights = false; ai.route = [source.id, center.id, ends[to].id]; v.ai = ai;
  return {v, ai};
}
function context(cars: Car[], L = unlit): AICtx {
  return {L, vehicles: cars.map(c => c.v), player: {x: 1e6, z: 1e6, inVehicle: null}, lightState: () => 'green', rand: () => .5};
}
function assertSeparate(cars: Car[], label: string, frame: number) {
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    assert(!trafficSpawnOverlap(shape(cars[i].v), shape(cars[j].v), 0), `${label}: контакт ${i}/${j}, кадр ${frame}`);
  }
}
function runFour(out: number[], ids: (number | undefined)[], models: string[], speeds: number[], distances: number[], order: number[], dt: number, label: string, rotation = 0, reverseContext = false) {
  const cars = out.map((to, i) => make((i + rotation) % 4, (to + rotation) % 4, ids[i], models[i], speeds[i], distances[i]));
  const ctx = context(reverseContext ? [...cars].reverse() : cars);
  for (let frame = 0; frame < 2000; frame++) {
    for (const i of order) cars[i].ai.step(cars[i].v, dt, ctx);
    assertSeparate(cars, label, frame);
    if (cars.every(cleared)) return;
  }
  assert.fail(`${label}: пробка не разобралась; ${JSON.stringify(cars.map(({v, ai}) => ({x: v.x - center.x, z: v.z - center.z, speed: v.speed, k: ai.k})))}`);
}

// Every combination of straight/right/left from all four approaches, including
// simultaneous long vehicles and two update orders. Bodies are checked per frame.
const directions = ends.map((_, i) => [0, 1, 2, 3].filter(x => x !== i));
let fourWay = 0;
for (const a of directions[0]) for (const b of directions[1]) for (const c of directions[2]) for (const d of directions[3])
  for (const ids of [[1, 2, 3, 4], [4, 3, 2, 1], [3, 1, 4, 2]])
    for (const models of [['lada', 'lada', 'lada', 'lada'], ['lada', 'bus', 'semi', 'titan'], ['dalnoboy', 'semi', 'bus', 'titan']])
      for (const order of [[0, 1, 2, 3], [3, 2, 1, 0]]) {
        const label = `четыре направления ${JSON.stringify({out: [a, b, c, d], ids, models, order})}`;
        runFour([a, b, c, d], ids, models, [6, 6, 6, 6], [30, 30, 30, 30], order, .05, label);
        fourWay++;
      }
console.log(`✓ четырёхсторонние перекрёстки: ${fourWay} комбинаций маршрутов, габаритов и порядка обновления`);

// Previously observed three-way priority cycles and a collision hidden by the
// first, less restrictive, neighbour. Rotate and reorder the visible list.
const regressions = [
  {out: [1, 2, 1, 1], ids: [4, 3, 2, 1], models: ['bus', 'gazelka', 'dalnoboy', 'semi'], speeds: [0, 3, 10, 14], distances: [37, 45, 34, 44], order: [0, 1, 3, 2], dt: 1 / 30},
  {out: [2, 2, 3, 0], ids: [3, 1, 4, 2], models: ['gazelka', 'dalnoboy', 'semi', 'dalnoboy'], speeds: [3, 1, 12, 9], distances: [36, 43, 51, 36], order: [3, 2, 1, 0], dt: .05},
  {out: [2, 3, 1, 0], ids: [4, 3, 2, 1], models: ['lada', 'bus', 'dalnoboy', 'titan'], speeds: [8, 8, 12, 13], distances: [32, 32, 30, 49], order: [3, 2, 1, 0], dt: 1 / 30},
  {out: [1, 0, 0, 2], ids: [1, 2, 3, 4], models: ['lada', 'gazelka', 'lada', 'bus'], speeds: [10, 3, 8, 5], distances: [50, 41, 48, 31], order: [0, 1, 2, 3], dt: .05},
];
for (const [i, r] of regressions.entries()) for (let rotation = 0; rotation < 4; rotation++) for (const reverseContext of [false, true]) {
  runFour(r.out, r.ids, r.models, r.speeds, r.distances, r.order, r.dt, `регрессия ${i}/${rotation}/${reverseContext}`, rotation, reverseContext);
}
console.log('✓ циклическое ожидание трёх машин и учёт всех соседей, повороты и перестановки списка');

// Even old or synthetic objects without distinct IDs need one consistent
// ordering; the local context list is the deterministic fallback.
for (const ids of [[undefined, undefined, undefined, undefined], [7, 7, 7, 7], [2, undefined, 1, undefined]])
  for (const order of [[0, 1, 2, 3], [3, 2, 1, 0]]) for (const reverseContext of [false, true]) {
    runFour([1, 0, 3, 2], ids, ['lada', 'bus', 'semi', 'titan'], [6, 6, 6, 6], [30, 30, 30, 30], order, .05,
      `отсутствующие или одинаковые ID ${ids}/${order}/${reverseContext}`, 0, reverseContext);
  }
console.log('✓ единый порядок и при отсутствующих или одинаковых ID');

// A reproducible sample with staggered approaches, different speeds and model sizes.
let seed = 4123;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
function shuffled(values: number[]) {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
const models = ['lada', 'bus', 'semi', 'titan', 'dalnoboy', 'gazelka'];
for (let i = 0; i < 2000; i++) {
  const out = directions.map(d => d[Math.floor(random() * d.length)]);
  const selected = ends.map(() => models[Math.floor(random() * models.length)]);
  const speeds = ends.map(() => Math.floor(random() * 15)), distances = ends.map(() => 30 + Math.floor(random() * 22));
  const ids = shuffled([1, 2, 3, 4]), order = shuffled([0, 1, 2, 3]), dt = random() < .5 ? .05 : 1 / 30;
  runFour(out, ids, selected, speeds, distances, order, dt, `случай ${i}: ${JSON.stringify({out, ids, selected, speeds, distances, order, dt})}`);
}
console.log('✓ 2000 воспроизводимых сценариев с разным временем подъезда и скоростями');

type Blocker = 'vehicle' | 'pedestrian' | 'wall';
function blockedCross(from: number, turn: number, firstType: string, crossType: string, swap: boolean, reverse: boolean, kind: Blocker, releaseFrame: number | null) {
  const to = (from + turn + 4) % 4, crossFrom = (from - turn + 4) % 4, crossTo = (from + 2) % 4;
  const waiting = make(from, to, swap ? 2 : 1, firstType, 6, 35), cross = make(crossFrom, crossTo, swap ? 1 : 2, crossType, 0, 35);
  const end = ends[to], dx = end.x - center.x, dz = end.z - center.z, len = Math.hypot(dx, dz), ex = dx / len, ez = dz / len;
  const edge = unlit.edges[unlit.adj[center.id].find(x => x.n === end.id)!.e], lane = laneOff(edge.kind);
  const x = center.x + ex * 12 - ez * lane, z = center.z + ez * 12 + ex * lane;
  const obstacle: any = {id: 3, x, y: 0, z, heading: Math.atan2(ex, ez), speed: 0, steer: 0, rpm: 0, shock: 0, spec: VEHICLES.titan, model: {group: {visible: true}}};
  const wall: Box = {x0: x - Math.abs(ex) * .3 - Math.abs(ez), x1: x + Math.abs(ex) * .3 + Math.abs(ez), z0: z - Math.abs(ez) * .3 - Math.abs(ex), z1: z + Math.abs(ez) * .3 + Math.abs(ex), y0: 0, y1: 3};
  const wallShape = {x, z, heading: 0, len: wall.z1 - wall.z0, wid: wall.x1 - wall.x0};
  const personShape = {x, z, heading: 0, len: .5, wid: .5};
  const ctx = context([waiting, cross]);
  if (kind === 'vehicle') ctx.vehicles.push(obstacle);
  if (kind === 'pedestrian') ctx.pedestrians = [{x, y: 0, z}];
  if (kind === 'wall') { ctx.col = new Collision([]); ctx.col.dynamic = [wall]; }
  let blocked = true, crossedWhileBlocked = false, wasStopped = false;
  const label = `занятый выезд ${JSON.stringify({from, turn, firstType, crossType, swap, reverse, kind, releaseFrame})}`;
  for (let frame = 0; frame < 1800; frame++) {
    if (blocked && (frame === releaseFrame || (releaseFrame === null && cleared(cross)))) {
      blocked = false; ctx.vehicles = [waiting.v, cross.v]; ctx.pedestrians = [];
      if (ctx.col) ctx.col.dynamic = [];
    }
    if (reverse && frame >= 200) cross.ai.step(cross.v, .05, ctx);
    waiting.ai.step(waiting.v, .05, ctx);
    if (!reverse && frame >= 200) cross.ai.step(cross.v, .05, ctx);
    assertSeparate([waiting, cross], label, frame);
    if (blocked) {
      const obstruction = kind === 'vehicle' ? shape(obstacle) : kind === 'wall' ? wallShape : personShape;
      assert(!trafficSpawnOverlap(shape(waiting.v), obstruction, 0), `${label}: контакт с препятствием, кадр ${frame}`);
      assert(!trafficSpawnOverlap(shape(cross.v), obstruction, 0), `${label}: поперечный поток задел препятствие, кадр ${frame}`);
      if (waiting.v.speed < .1) wasStopped = true;
      if (cleared(cross)) crossedWhileBlocked = true;
    }
    if (!blocked && cleared(waiting) && cleared(cross)) {
      assert(wasStopped, `${label}: водитель не дождался освобождения выезда`);
      if (releaseFrame === null) assert(crossedWhileBlocked, `${label}: поперечный поток не проехал при занятом выезде`);
      return;
    }
  }
  assert.fail(`${label}: не продолжили движение`);
}
let blockedCases = 0;
for (let from = 0; from < 4; from++) for (const turn of [-1, 1])
  for (const first of ['lada', 'bus', 'dalnoboy']) for (const cross of ['lada', 'bus', 'dalnoboy'])
    for (const swap of [false, true]) for (const reverse of [false, true]) for (const kind of ['vehicle', 'pedestrian', 'wall'] as const) {
      blockedCross(from, turn, first, cross, swap, reverse, kind, null); blockedCases++;
      if (first !== 'bus' && cross !== 'bus') for (const release of [230, 280, 330]) {
        blockedCross(from, turn, first, cross, swap, reverse, kind, release); blockedCases++;
      }
    }
console.log(`✓ занятый выезд: ${blockedCases} сценариев с машинами, людьми и стенами; поперечный поток и возобновление`);

// Red cars must leave sufficient room for a long green vehicle turning past
// them. Change signals at several stages, then ensure both streams clear.
let lightCases = 0;
for (let from = 0; from < 4; from++) for (const redTurn of [-1, 0, 1]) for (const crossSide of [-1, 1]) for (const crossTurn of [-1, 0, 1])
  for (const redModel of ['lada', 'bus', 'dalnoboy']) for (const crossModel of ['lada', 'bus', 'dalnoboy']) for (const reverse of [false, true]) for (const changeAt of [260, 300, 340, 380, 420]) {
    const to = (from + 2 + redTurn + 4) % 4, crossFrom = (from + crossSide + 4) % 4, crossTo = (crossFrom + 2 + crossTurn + 4) % 4;
    const red = make(from, to, 1, redModel, 8, 45), cross = make(crossFrom, crossTo, 2, crossModel, 0, 32);
    red.ai.obeyLights = cross.ai.obeyLights = true;
    const redEW = from % 2 === 0, ctx = context([red, cross], lit); let phase = 0, done = false;
    ctx.lightState = (_id, ew) => (ew === redEW) === (phase === 0 || phase === 2) ? 'red' : 'green';
    const label = `светофор ${JSON.stringify({from, redTurn, crossSide, crossTurn, redModel, crossModel, reverse, changeAt})}`;
    for (let frame = 0; frame < 1300; frame++) {
      if (frame === changeAt) phase = 1;
      if (frame === changeAt + 300) phase = 2;
      if (reverse && frame >= 240) cross.ai.step(cross.v, .05, ctx);
      red.ai.step(red.v, .05, ctx);
      if (!reverse && frame >= 240) cross.ai.step(cross.v, .05, ctx);
      assertSeparate([red, cross], label, frame);
      if (cleared(red) && cleared(cross)) { done = true; break; }
    }
    assert(done, `${label}: потоки не проехали`); lightCases++;
  }
console.log(`✓ светофоры: ${lightCases} сценариев поворота и переключения сигнала без контакта`);

// If an obstruction or red stop occurred too close to the junction, it is not
// safe to ignore that vehicle for a long turn, even if it is stationary.
for (const reason of ['red', 'exit'] as const) {
  const waiting = make(0, 3, 1, 'lada', 0, 10), cross = make(1, 0, 2, 'dalnoboy', 0, 32);
  const ctx = context([waiting, cross], reason === 'red' ? lit : unlit);
  waiting.ai.obeyLights = cross.ai.obeyLights = reason === 'red';
  if (reason === 'red') ctx.lightState = (_id, ew) => ew ? 'red' : 'green';
  else ctx.pedestrians = [{x: center.x - 3, y: 0, z: center.z + 12}];
  for (let frame = 0; frame < 400; frame++) {
    waiting.ai.step(waiting.v, .05, ctx); cross.ai.step(cross.v, .05, ctx);
    assertSeparate([waiting, cross], `небезопасная остановка ${reason}`, frame);
    assert(!cleared(cross), `поворот сквозь машину, причина ${reason}`);
  }
  // Simulate removing the obstructing vehicle; the cross stream can now move.
  ctx.vehicles = [cross.v]; ctx.pedestrians = []; ctx.lightState = () => 'green';
  let passed = false;
  for (let frame = 0; frame < 800; frame++) { cross.ai.step(cross.v, .05, ctx); if (cleared(cross)) { passed = true; break; } }
  assert(passed, `поток не продолжился после удаления помехи: ${reason}`);
}
console.log('✓ слишком близко остановившуюся машину не игнорируют на опасном повороте');

// Optional diagnostic: vehicles are already close and some start at 15–20 m/s.
// These are known unresolved cases, not assertions that collisions must persist.
if (process.argv.includes('--diagnose-close-fast')) {
  const closeFast = [
    {out: [1, 2, 1, 2], ids: [4, 3, 2, 1], models: ['gazelka', 'dalnoboy', 'semi', 'bus'], speeds: [15, 15, 3, 20], distances: [55, 32, 33, 36], order: [2, 1, 3, 0], dt: 1 / 30},
    {out: [3, 3, 1, 1], ids: [1, 4, 2, 3], models: ['dalnoboy', 'gazelka', 'gazelka', 'dalnoboy'], speeds: [20, 12, 4, 17], distances: [33, 50, 44, 32], order: [2, 1, 0, 3], dt: .05},
    {out: [3, 3, 3, 2], ids: [3, 1, 2, 4], models: ['semi', 'gazelka', 'bus', 'lada'], speeds: [20, 4, 20, 7], distances: [32, 57, 34, 35], order: [1, 0, 3, 2], dt: 1 / 30},
    {out: [3, 3, 3, 1], ids: [1, 4, 2, 3], models: ['titan', 'gazelka', 'dalnoboy', 'bus'], speeds: [20, 0, 10, 20], distances: [33, 51, 38, 33], order: [0, 3, 1, 2], dt: .05},
    {out: [1, 0, 3, 0], ids: [4, 1, 2, 3], models: ['semi', 'semi', 'lada', 'gazelka'], speeds: [20, 15, 14, 15], distances: [37, 32, 32, 51], order: [3, 2, 1, 0], dt: .05},
  ];
  for (const [i, r] of closeFast.entries()) {
    const cars = r.out.map((to, from) => make(from, to, r.ids[from], r.models[from], r.speeds[from], r.distances[from]));
    const ctx = context(cars); let result = 'не проехали за 2000 кадров';
    for (let frame = 0; frame < 2000; frame++) {
      for (const j of r.order) cars[j].ai.step(cars[j].v, r.dt, ctx);
      let hit = false;
      for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) hit ||= trafficSpawnOverlap(shape(cars[a].v), shape(cars[b].v), 0);
      if (hit) { result = `контакт, кадр ${frame}`; break; }
      if (cars.every(cleared)) { result = `проехали, кадр ${frame}`; break; }
    }
    console.log(`Диагностика близкого быстрого подъезда ${i + 1}: ${result}`);
  }
}
