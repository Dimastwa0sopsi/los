import { clamp } from './config';
import type { Collision } from './collision';
import type { VSpec } from './data';
import { newState } from './state';
import { laneOff, trafficSpawnOverlap } from './vehicles';
import { validRoadLink, type WorldLayout } from './worldgen';

export const WALK_CAR = 'pchelka';
export const WALK_MAX_SPEED = 150 / 3.6; // физика хранит м/с

/** Временный мир не читает одиночный слот и не импортирует онлайн-деньги. */
export function createWalkState(spawn: WorldLayout['playerSpawn']) {
  const state = newState('f', spawn);
  state.customized = true;
  state.money = 0;
  state.inventory = {};
  return state;
}
export function walkVehicleSpec(spec: VSpec): VSpec { return { ...spec, maxSpeed: WALK_MAX_SPEED, unbreakable: true }; }
/** Декоративные животные тоже не должны оставаться видимыми или мешать машине. */
export function removeWalkAnimals(layout: WorldLayout) {
  layout.props = layout.props.filter(p => p.t !== 'cow' && p.t !== 'chicken');
  // Не угадываем по размерам и координатам: это мог быть чужой объект или
  // старая позиция перемещённой коровы. Маркер назначается при генерации.
  layout.colliders = layout.colliders.filter(c => c.tag !== 'animal:cow');
}

/** Ближайшая свободная полоса, а не точка внутри здания или перекрёстка. */
export function offlineWalkSpawn(L: WorldLayout, col: Collision, spec: VSpec): { x: number; z: number; a: number; y: number } | null {
  let best: { x: number; z: number; a: number; y: number; d: number } | null = null;
  const origin = L.playerSpawn;
  for (const edge of L.edges) {
    if (!edge || (edge.kind !== 'city' && edge.kind !== 'avenue') || edge.id < 0 || L.edges[edge.id] !== edge || !validRoadLink(L, edge.a, { n: edge.b, e: edge.id })) continue;
    const A = L.nodes[edge.a], B = L.nodes[edge.b];
    if (A.dead || B.dead || !L.adj[edge.a]?.some(link => link?.e === edge.id && link.n === edge.b) ||
        !L.adj[edge.b]?.some(link => link?.e === edge.id && link.n === edge.a)) continue;
    const dx = B.x - A.x, dz = B.z - A.z, length = Math.hypot(dx, dz);
    if (!Number.isFinite(length) || length < Math.max(16, spec.len + 8) || edge.w < spec.wid + 1) continue;
    const ux = dx / length, uz = dz / length;
    const margin = Math.min(.4, Math.max(7, spec.len / 2 + 3) / length);
    const t = clamp(((origin.x - A.x) * ux + (origin.z - A.z) * uz) / length, margin, 1 - margin);
    const offset = Math.min(laneOff(edge.kind), Math.max(0, edge.w / 2 - spec.wid / 2 - .4));
    for (const direction of [1, -1]) {
      const x = A.x + dx * t - uz * offset * direction;
      const z = A.z + dz * t + ux * offset * direction;
      const a = Math.atan2(ux * direction, uz * direction);
      const distance = Math.hypot(x - origin.x, z - origin.z);
      if (best && distance >= best.d) continue;
      const car = { x, z, heading: a, len: spec.len, wid: spec.wid };
      // На сухой дороге (или на настиле моста), а не сразу в воде.
      const wet = [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([along, side]) => {
        const px = x + ux * along * spec.len / 2 - uz * side * spec.wid / 2;
        const pz = z + uz * along * spec.len / 2 + ux * side * spec.wid / 2;
        if (L.bridges.some(b => px > b.x0 && px < b.x1 && pz > b.z0 && pz < b.z1)) return false;
        if (L.pools.some(p => Math.abs(px - p.x) < p.w / 2 - .15 && Math.abs(pz - p.z) < p.d / 2 - .15)) return true;
        return L.river.depth(px, pz) > .12;
      });
      if (wet) continue;
      const reach = Math.hypot(spec.len, spec.wid) / 2 + .5;
      const blocked = col.query(x, z, reach).some(box => box.y1 > .55 && box.y0 < spec.hei && trafficSpawnOverlap(car, {
        x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2,
        heading: 0, len: box.z1 - box.z0, wid: box.x1 - box.x0,
      }, .25));
      if (blocked) continue;
      best = { x, z, a, y: col.groundAt(x, z, 0, .6, .5), d: distance };
    }
  }
  return best ? { x: best.x, z: best.z, a: best.a, y: best.y } : null;
}
