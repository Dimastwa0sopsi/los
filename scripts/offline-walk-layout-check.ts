import { strict as assert } from 'node:assert';
import { Collision } from '../src/game/collision';
import { VEHICLES } from '../src/game/data';
import { offlineWalkSpawn, removeWalkAnimals, WALK_CAR } from '../src/game/offlineWalk';
import { generateLayout, type Box, type WorldLayout } from '../src/game/worldgen';

const layout = generateLayout();
const cows = layout.props.filter(p => p.t === 'cow');
const chickens = layout.props.filter(p => p.t === 'chicken');
const cowBoxes = layout.colliders.filter(b => b.tag === 'animal:cow');
assert(cows.length > 0 && chickens.length > 0);
assert.equal(cowBoxes.length, cows.length, 'у каждой коровы ровно один подписанный коллайдер');
for (const cow of cows) {
  assert.equal(cowBoxes.filter(box => Math.abs((box.x0 + box.x1) / 2 - cow.x) < 1e-6 && Math.abs((box.z0 + box.z1) / 2 - cow.z) < 1e-6).length, 1,
    'коллайдер остаётся у коровы даже после переноса');
}
const keep: Box = { x0: cows[0].x - .5, x1: cows[0].x + .5, z0: cows[0].z - .5, z1: cows[0].z + .5, y0: 0, y1: 1.5 };
layout.colliders.push(keep); // совпадающая по размеру и месту чужая геометрия
const before = layout.colliders.length;
removeWalkAnimals(layout);
assert.equal(layout.props.filter(p => p.t === 'cow' || p.t === 'chicken').length, 0);
assert.equal(layout.colliders.length, before - cows.length);
assert(layout.colliders.includes(keep), 'чужую геометрию не удаляем по совпадающим размерам');
assert.equal(layout.colliders.filter(b => b.tag === 'animal:cow').length, 0);
const spot = offlineWalkSpawn(layout, new Collision(layout.colliders), VEHICLES[WALK_CAR]);
assert(spot && Number.isFinite(spot.x) && Number.isFinite(spot.z) && Number.isFinite(spot.y), 'в реальном мире есть спавн');
assert(layout.river.depth(spot.x, spot.z) <= .12);

// Small controlled road: both lanes are candidates; only dry, unobstructed,
// connected roads qualify. Bridge coverage must include the whole car.
function road(): WorldLayout {
  return {
    playerSpawn: { x: 0, z: 0, a: 0 },
    nodes: [{ id: 0, x: -30, z: 0, light: false }, { id: 1, x: 30, z: 0, light: false }],
    edges: [{ id: 0, a: 0, b: 1, kind: 'city', w: 12 }],
    adj: [[{ n: 1, e: 0 }], [{ n: 0, e: 0 }]],
    bridges: [], pools: [], river: { center: () => 0, half: 5, depth: () => 0 },
  } as unknown as WorldLayout;
}
const car = VEHICLES[WALK_CAR];
const test = (L: WorldLayout, boxes: Box[] = []) => offlineWalkSpawn(L, new Collision(boxes), car);
const baseline = road(); assert.equal(test(baseline)?.z, 3);
const river = road(); river.river.depth = () => 2;
assert.equal(test(river), null, 'не ставим машину в реку');
river.bridges.push({ x0: -10, x1: 10, z0: 0, z1: 10, y: 0 });
assert.equal(test(river)?.z, 3, 'полностью покрытый настил моста сухой');
river.bridges[0] = { x0: -1, x1: 1, z0: 2, z1: 4, y: 0 };
assert.equal(test(river), null, 'мост под центром, но не под углами машины, не подходит');
const pool = road(); pool.pools.push({ x: 0, z: 3, w: 12, d: 5, rim: .3 });
assert.equal(test(pool)?.z, -3, 'бассейн на одной полосе — выбираем другую');
const oneWall = [{ x0: -3, x1: 3, z0: 1.5, z1: 4.5, y0: 0, y1: 3 }];
assert.equal(test(road(), oneWall)?.z, -3, 'стена на одной полосе — выбираем другую');
assert.equal(test(road(), [{ x0: -5, x1: 5, z0: -6, z1: 6, y0: 0, y1: 3 }]), null, 'внутрь стены не спавним');
assert.equal(test(road(), [{ x0: -5, x1: 5, z0: -6, z1: 6, y0: 5, y1: 6 }])?.z, 3, 'высокая балка не блокирует дорогу');
const orphan = road(); orphan.adj[1] = [];
assert.equal(test(orphan), null, 'оторванное от графа ребро не считается дорогой');
const narrow = road(); narrow.edges[0].w = 1;
assert.equal(test(narrow), null, 'слишком узкое ребро не подходит');
console.log(`✓ спавн ${spot.x.toFixed(1)},${spot.z.toFixed(1)}: вода, бассейн, мост, препятствия; удалены ${cows.length} коров и их коллайдеры`);
