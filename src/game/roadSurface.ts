import type { RoadKind, WorldLayout } from './worldgen';

/** The two avenue strips used to overlap at exactly the same height at this
 * particular 90-degree turn. Cut them at the edge of a single square;
 * changing only the visible mesh leaves the road graph and routes intact. */
export function beachParkingTurn(L: Pick<WorldLayout, 'nodes' | 'edges' | 'adj' | 'lots'>):
  { node: number; x: number; z: number; width: number; edges: number[] } | null {
  const lot = L.lots.find(l => l.name === 'Парковка у пляжа');
  const node = L.nodes.find(n => !n.dead && Math.abs(n.x + 132) < 0.01 && Math.abs(n.z - 480) < 0.01);
  if (!lot || !node || !(node.x > lot.x0 && node.x < lot.x1 && node.z > lot.z1)) return null;
  const adjacent = L.adj[node.id];
  if (!adjacent || adjacent.length !== 2) return null;
  const edges = adjacent.map(a => L.edges[a.e]);
  if (edges.some(e => !e || e.kind !== 'avenue' || e.w !== 14)) return null;
  const dirs = adjacent.map(a => {
    const other = L.nodes[a.n];
    return { x: other.x - node.x, z: other.z - node.z };
  });
  // Only the intended axis-aligned turn receives this square. A changed layout
  // falls back to the ordinary renderer rather than trimming another road.
  if (!dirs.some(d => d.x > 14 && Math.abs(d.z) < 0.01) ||
      !dirs.some(d => d.z < -14 && Math.abs(d.x) < 0.01)) return null;
  return { node: node.id, x: node.x, z: node.z, width: 14, edges: edges.map(e => e.id) };
}

export function beachParkingTurnTrim(
  edge: { id: number; a: number; b: number }, turn: ReturnType<typeof beachParkingTurn>,
): [number, number] {
  if (!turn || !turn.edges.includes(edge.id)) return [0, 0];
  return [edge.a === turn.node ? turn.width / 2 : 0, edge.b === turn.node ? turn.width / 2 : 0];
}

/** Continuous avenue edge and double-centre paint within the square. Radii and
 * widths match the existing 256-pixel road_highway texture at each seam. The
 * annular quads share edges (rather than overlapping) to avoid z-fighting. */
export function beachParkingTurnMarkings(turn: ReturnType<typeof beachParkingTurn>):
  { key: string; points: [number, number][] }[] {
  if (!turn) return [];
  const half = turn.width / 2, cx = turn.x + half, cz = turn.z - half;
  const strips = [
    {offset:-119.5, width:5, key:'roadmark:#f0f0ec'},
    {offset:-5, width:4, key:'roadmark:#f5c518'},
    {offset:5, width:4, key:'roadmark:#f5c518'},
    {offset:119.5, width:5, key:'roadmark:#f0f0ec'},
  ];
  const out: { key: string; points: [number, number][] }[] = [];
  for (const strip of strips) {
    const radius = half + strip.offset * turn.width / 256;
    const inner = radius - strip.width * turn.width / 512, outer = radius + strip.width * turn.width / 512;
    const at = (r: number, angle: number): [number, number] => [cx + Math.cos(angle) * r, cz + Math.sin(angle) * r];
    for (let i = 0; i < 24; i++) {
      const a = Math.PI / 2 + i * Math.PI / 48, b = Math.PI / 2 + (i + 1) * Math.PI / 48;
      out.push({key:strip.key, points:[at(inner,a),at(outer,a),at(outer,b),at(inner,b)]});
    }
  }
  return out;
}

export type SurfaceSegment = { ax: number; az: number; bx: number; bz: number; kind: RoadKind };
const rank: Record<RoadKind, number> = { highway: 6, avenue: 5, city: 4, industrial: 3, village: 2, dirt: 1 };

/** Видимые части ребра. Скрываем только совпадающую ось более приоритетной дороги,
 * сохраняя исходный граф для навигации. Поперечные перекрёстки не обрезаем. */
export function visibleRoadIntervals(segments: SurfaceSegment[], index: number): [number, number][] {
  const a = segments[index];
  const dx = a.bx - a.ax, dz = a.bz - a.az, len = Math.hypot(dx, dz);
  if (len < 1e-6) return [];
  const ux = dx / len, uz = dz / len;
  let pieces: [number, number][] = [[0, 1]];
  for (let i = 0; i < segments.length && pieces.length; i++) {
    const b = segments[i];
    if (i === index || rank[b.kind] < rank[a.kind] || (rank[b.kind] === rank[a.kind] && i > index)) continue;
    const vx = b.bx - b.ax, vz = b.bz - b.az, bl = Math.hypot(vx, vz);
    if (bl < 1e-6 || Math.abs(ux * vz - uz * vx) / bl > 1e-6) continue;
    if (Math.abs((b.ax - a.ax) * uz - (b.az - a.az) * ux) > 1e-5) continue;
    const t0 = ((b.ax - a.ax) * ux + (b.az - a.az) * uz) / len;
    const t1 = ((b.bx - a.ax) * ux + (b.bz - a.az) * uz) / len;
    const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(1, Math.max(t0, t1));
    if (hi - lo < 1e-7) continue;
    pieces = pieces.flatMap(([x, y]) => hi <= x || lo >= y ? [[x, y] as [number, number]] : [
      ...(lo > x + 1e-7 ? [[x, lo] as [number, number]] : []),
      ...(hi < y - 1e-7 ? [[hi, y] as [number, number]] : []),
    ]);
  }
  return pieces;
}
