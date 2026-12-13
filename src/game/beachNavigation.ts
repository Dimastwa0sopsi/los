// Small, local pedestrian routes for the beach. This does not change the
// versioned world generator or the collision layout used by saved games.
import { Collision } from './collision';
import type { WorldLayout } from './worldgen';

export type BeachPoint = { x: number; z: number };

const STEP = 2;
const BODY = 0.3;
// Leave room for waypoint switching and the local obstacle-avoidance steering.
const CLEARANCE = 0.7;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const;
const OPPOSITE = [1, 0, 3, 2, 5, 4, 7, 6] as const;

/** Whether a segment touches an AABB expanded by the pedestrian radius. */
function intersectsBox(a: BeachPoint, b: BeachPoint, x0: number, z0: number, x1: number, z1: number): boolean {
  let lo = 0, hi = 1;
  for (const [origin, delta, min, max] of [[a.x, b.x - a.x, x0, x1], [a.z, b.z - a.z, z0, z1]]) {
    if (Math.abs(delta) < 1e-9) {
      if (origin < min || origin > max) return false;
      continue;
    }
    let t0 = (min - origin) / delta, t1 = (max - origin) / delta;
    if (t0 > t1) [t0, t1] = [t1, t0];
    lo = Math.max(lo, t0); hi = Math.min(hi, t1);
    if (lo > hi) return false;
  }
  return true;
}

class MinQueue {
  private entries: { id: number; score: number }[] = [];
  push(id: number, score: number) {
    const a = this.entries, item = { id, score };
    let i = a.length; a.push(item);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (a[parent].score <= score) break;
      a[i] = a[parent]; i = parent;
    }
    a[i] = item;
  }
  pop(): number | undefined {
    const a = this.entries;
    if (!a.length) return undefined;
    const result = a[0].id, last = a.pop()!;
    if (a.length) {
      let i = 0;
      while (true) {
        let child = i * 2 + 1;
        if (child >= a.length) break;
        if (child + 1 < a.length && a[child + 1].score < a[child].score) child++;
        if (a[child].score >= last.score) break;
        a[i] = a[child]; i = child;
      }
      a[i] = last;
    }
    return result;
  }
}

/**
 * Static beach obstacles only. Moving cars/players are still handled by the
 * ordinary per-frame pedestrian steering; they are not baked into the map.
 */
export class BeachNavigation {
  private col: Collision;
  private x0: number;
  private z0: number;
  private width: number;
  private height: number;
  private cells: Int8Array;
  private edges: Int8Array;

  constructor(L: WorldLayout) {
    const b = L.beach;
    let west = Infinity;
    for (let z = b.z0 - 30; z <= b.z1 + 30; z += 10)
      west = Math.min(west, L.river.center(z) + L.river.half);
    this.x0 = Math.floor((west - 38) / STEP) * STEP;
    this.z0 = Math.floor((b.z0 - 35) / STEP) * STEP;
    const x1 = Math.ceil((b.x1 + 18) / STEP) * STEP;
    const z1 = Math.ceil((b.z1 + 35) / STEP) * STEP;
    this.width = Math.round((x1 - this.x0) / STEP) + 1;
    this.height = Math.round((z1 - this.z0) / STEP) + 1;
    // Other city colliders and moving garage doors cannot affect this area.
    const boxes = L.colliders.filter(box => box.y1 > 0.35 && box.y0 < 1.8 &&
      box.x1 >= this.x0 - 1 && box.x0 <= x1 + 1 && box.z1 >= this.z0 - 1 && box.z0 <= z1 + 1);
    this.col = new Collision(boxes);
    this.cells = new Int8Array(this.width * this.height);
    this.edges = new Int8Array(this.width * this.height * DIRS.length);
  }

  /** Same rectangular body clearance as pedestrianObstacle, with extra margin. */
  free(p: BeachPoint, radius = CLEARANCE): boolean {
    return !this.col.query(p.x, p.z, radius).some(box =>
      box.y1 > 0.35 && box.y0 < 1.8);
  }

  private clear(a: BeachPoint, b: BeachPoint, radius = CLEARANCE): boolean {
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    const reach = Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) / 2 + radius + 1e-6;
    for (const box of this.col.query(x, z, reach)) {
      if (box.y1 <= 0.35 || box.y0 >= 1.8) continue;
      if (intersectsBox(a, b, box.x0 - radius, box.z0 - radius, box.x1 + radius, box.z1 + radius)) return false;
    }
    return true;
  }

  /** Find a nearby safe endpoint without changing its intended land/water zone. */
  nearby(p: BeachPoint, allowed: (p: BeachPoint) => boolean): BeachPoint | null {
    if (allowed(p) && this.free(p)) return p;
    for (let ring = 1; ring <= 8; ring++) for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, d = ring * 0.75;
      const q = { x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d };
      if (allowed(q) && this.free(q)) return q;
    }
    return null;
  }

  private point(id: number): BeachPoint {
    return { x: this.x0 + (id % this.width) * STEP, z: this.z0 + Math.floor(id / this.width) * STEP };
  }
  private cellFree(id: number): boolean {
    if (this.cells[id] === 0) this.cells[id] = this.free(this.point(id)) ? 1 : -1;
    return this.cells[id] === 1;
  }
  private edgeFree(id: number, next: number, direction: number): boolean {
    const k = id * DIRS.length + direction;
    if (this.edges[k] === 0) {
      const ok = this.cellFree(id) && this.cellFree(next) && this.clear(this.point(id), this.point(next));
      this.edges[k] = this.edges[next * DIRS.length + OPPOSITE[direction]] = ok ? 1 : -1;
    }
    return this.edges[k] === 1;
  }
  private nearest(p: BeachPoint, radius: number): number[] {
    const ix = Math.round((p.x - this.x0) / STEP), iz = Math.round((p.z - this.z0) / STEP);
    const candidates: {id:number; distance:number}[] = [];
    for (let ring = 0; ring <= 5; ring++) {
      for (let dz = -ring; dz <= ring; dz++) for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const x = ix + dx, z = iz + dz;
        if (x < 0 || x >= this.width || z < 0 || z >= this.height) continue;
        const id = z * this.width + x, q = this.point(id);
        if (this.cellFree(id) && this.clear(p, q, radius)) candidates.push({id,distance:Math.hypot(p.x-q.x,p.z-q.z)});
      }
      // A nearest grid point can be isolated by props even though a second
      // point is reachable; use several connections to the real position.
      if (ring >= 2 && candidates.length >= 8) break;
    }
    return candidates.sort((a,b)=>a.distance-b.distance).slice(0,16).map(c=>c.id);
  }

  /** A bounded A* route, smoothed only across segments clear of static solids. */
  route(from: BeachPoint, to: BeachPoint): BeachPoint[] | null {
    if (!this.free(from, BODY) || !this.free(to, CLEARANCE)) return null;
    if (this.clear(from, to)) return [{ ...to }];
    // A character can already be close to a wall after steering around a car;
    // its first connection needs the actual body radius, not the extra margin.
    const starts = this.nearest(from, this.free(from) ? CLEARANCE : BODY), goals = this.nearest(to, CLEARANCE);
    if (!starts.length || !goals.length) return null;
    const size = this.width * this.height;
    const dist = new Float64Array(size); dist.fill(Infinity);
    const previous = new Int32Array(size); previous.fill(-1);
    const closed = new Uint8Array(size), queue = new MinQueue(), goalSet = new Set(goals);
    const heuristic = (id: number) => { const q = this.point(id); return Math.hypot(q.x-to.x,q.z-to.z)/STEP; };
    for (const start of starts) {
      const q = this.point(start);
      dist[start] = Math.hypot(q.x-from.x,q.z-from.z)/STEP;
      queue.push(start, dist[start] + heuristic(start));
    }
    let goal: number | undefined;
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      if (closed[id]) continue;
      if (goalSet.has(id)) { goal = id; break; }
      closed[id] = 1;
      const x = id % this.width, z = Math.floor(id / this.width);
      for (let d = 0; d < DIRS.length; d++) {
        const [dx, dz] = DIRS[d], nx = x + dx, nz = z + dz;
        if (nx < 0 || nx >= this.width || nz < 0 || nz >= this.height) continue;
        const next = nz * this.width + nx;
        if (closed[next] || !this.edgeFree(id, next, d)) continue;
        const cost = dist[id] + (dx && dz ? Math.SQRT2 : 1);
        if (cost >= dist[next]) continue;
        dist[next] = cost; previous[next] = id; queue.push(next, cost + heuristic(next));
      }
    }
    if (goal === undefined) return null;
    const nodes: BeachPoint[] = [];
    for (let id = goal; id !== -1; id = previous[id]) nodes.push(this.point(id));
    nodes.reverse();
    const points = [from, ...nodes, to], result: BeachPoint[] = [];
    for (let at = 0; at < points.length - 1;) {
      // If steering left the character close to a wall, only the first grid
      // connection uses the smaller body radius; don't smooth a long corner.
      let end = at === 0 && !this.free(from) ? at + 1 : points.length - 1;
      while (end > at + 1 && !this.clear(points[at], points[end])) end--;
      result.push({ ...points[end] }); at = end;
    }
    return result;
  }
}
