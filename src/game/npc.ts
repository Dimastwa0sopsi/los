// Пешеходы: тротуары и переходы, деревни, пляж (день/ночь), реакции на удары
import * as THREE from 'three';
import { Character, type Pose } from './character';
import { type Look, SKINS, HAIR_COLORS, CLOTH_COLORS, EYE_COLORS, FACE_SHAPES, EYE_SHAPES, CHEEKS, FACE_MARKS, LIP_COLORS } from './data';
import { CELL, ROAD_W, SIDEWALK, N, RNG, clamp, angleDiff } from './config';
import type { WorldLayout } from './worldgen';
import type { Collision } from './collision';
import { BeachNavigation, type BeachPoint } from './beachNavigation';

/** Obstacles intersecting the walking body, excluding low steps and ceilings. */
export function pedestrianObstacle(col: Collision, x: number, z: number, y: number) {
  return col.query(x,z,.3).some(b => b.y1 > y + .35 && b.y0 < y + 1.8);
}

export type PedKind = 'city' | 'village' | 'beach' | 'park' | 'static' | 'vendor' | 'puppet';
interface BeachPedRoute {
  exit: BeachPoint;
  /** A hidden visitor waits before walking back in; undefined means not waiting. */
  arrivalDelay?: number;
  waypoints?: BeachPoint[];
  goalX?: number; goalZ?: number;
  /** Last position adopted from a previous owner, used for a bounded edge margin. */
  transferAnchor?: BeachPoint;
  retry: number; best: number; stalled: number;
}
export const POSE_CODES: Pose[] = ['idle', 'walk', 'run', 'lie', 'swim', 'shoot', 'dead', 'guard', 'jab', 'cross', 'hook', 'block', 'flinch', 'knock', 'sitbench', 'punch'];
/** Local Manhattan radius used both to select an owner and send their peds. */
export const NPC_OWNERSHIP_RADIUS = 200;
/** Non-city NPCs normally simulate to this distance, beyond the render range. */
export const NPC_SIMULATION_RADIUS = 220;
/** Margin outside a beach visitor's maximum render distance for other players. */
export const BEACH_OBSERVER_RADIUS = 150;
/** Bounds for the beach-only, constant-heading vehicle steering hint. */
export const BEACH_VEHICLE_LOOKAHEAD_SECONDS = 2.5;
export const BEACH_VEHICLE_LOOKAHEAD_DISTANCE = 25;
/** Bound cosmetic relay traffic while allowing a full beach and city crowd. */
export const PED_SNAPSHOT_LIMIT = 64;
// An omitted snapshot may race the new owner's next frame. Only retain a
// recently observed source just outside the boundary, and never indefinitely.
const BEACH_HANDOVER_GRACE_MS = 750;
const BEACH_HANDOVER_FRESH_MS = 1000;
const BEACH_HANDOVER_EDGE_MARGIN = NPC_SIMULATION_RADIUS - NPC_OWNERSHIP_RADIUS;
interface BeachOutsideObservation { seed:number; distance:number }
export interface Ped {
  char: Character; kind: PedKind; x: number; z: number; y: number; a: number; speed: number;
  state: 'walk' | 'idle' | 'flee' | 'fight' | 'down' | 'lie' | 'swim' | 'leave' | 'gone' | 'stand' | 'hands' | 'knocked' | 'dance';
  stagger: number; atkT: number; atkKind: number; atkHit: boolean; blockT: number; knockT: number; combo: number; comboMax: number; strafe: number; hurtFlash: number;
  hp: number; phase: number; timer: number; tx: number; tz: number;
  // город: квартал и угол
  bi: number; bj: number; corner: number; crossing: boolean; waitAxisEW: boolean | null; crossNode: number;
  // деревня/пляж
  homeX: number; homeZ: number; spot: number; lineA?: { x: number; z: number }; lineB?: { x: number; z: number };
  beachRoute?: BeachPedRoute;
  /** парк: центр парка и его границы — гуляем только внутри */
  park?: { cx: number; cz: number; r: number };
  attackCd: number; role?: string; brave: boolean; active: boolean;
  /** объезд препятствий: выбранная сторона обхода и время «прилипания» к ней */
  steerSide?: number; steerT?: number; steerA?: number; stuckT?: number;
  /** запас «испуга»: пока > 0, повторно не пугаем */
  scareT?: number;
  foe?: number; hitByMe?: number; dropped?: boolean; seed: number; uid: number; lastPose: Pose; lastPh: number; owner?: number; netT?: number; netPose?: number; netPh?: number; netKind?: number; tx2?: number; tz2?: number; ta?: number;
}

export type PedVehicleMotion = {x:number; y?:number; z:number; heading:number; speed:number};
export type PedVehicle = {x:number; y?:number; z:number; height?:number; speed:number; r:number; heading?:number; length?:number; width?:number; mine?:boolean; previous?:PedVehicleMotion; canHit?:boolean};
export interface PedestrianContext {
  px: number; pz: number; py: number; playerVisible: boolean;
  otherPlayers?: readonly {x:number; y?:number; z:number}[];
  /** Street observers, including players in vehicles, for off-screen transitions. */
  observers?: readonly {x:number; z:number}[];
  /** Authenticated local ID, used for best-effort beach ownership handover. */
  ownerId?: number;
  /** Reject a source already known to have disconnected or entered an interior. */
  isOutdoorOwner?: (id:number) => boolean;
  /** Lowest-ID outdoor peer currently suppressing this point, if known. */
  beachYieldOwner?: (x:number, z:number) => number | undefined;
  lightState: (node: number, ew: boolean) => string;
  hitPlayer: (dmg: number, fx: number, fz: number, heavy: boolean) => boolean;
  foePos?: (id: number) => { x: number; z: number } | null;
  suppress?: (x: number, z: number) => boolean;
  hitFoe?: (id: number, dmg: number, fx: number, fz: number, heavy: boolean) => void;
  inside: boolean; viewDist: number;
  obstacles: (x: number, z: number, y: number) => boolean;
  vehicles: PedVehicle[];
}
/** Local movement only: ignore teleports and data without trustworthy geometry. */
export function pedestrianVehicleHit(p: {x:number;y:number;z:number}, v: PedVehicle, dt: number) {
  // Interpolated network copies are useful for avoidance, but cannot prove
  // a hit on a locally simulated pedestrian.
  if (v.canHit === false || !Number.isFinite(v.speed) || Math.abs(v.speed) <= 4) return false;
  const oriented = v.heading !== undefined && Number.isFinite(v.heading) && v.length !== undefined && Number.isFinite(v.length) && v.length > 0 && v.width !== undefined && Number.isFinite(v.width) && v.width > 0;
  const overlaps=(x:number,z:number,y:number|undefined,heading:number|undefined) => {
    if (!samePedLevel(p.y,y,v.height)) return false;
    if (!oriented || heading === undefined) return Math.hypot(x-p.x,z-p.z)<v.r+.4;
    const dx=p.x-x,dz=p.z-z,fx=Math.sin(heading),fz=Math.cos(heading);
    const along=Math.max(0,Math.abs(dx*fx+dz*fz)-v.length!/2);
    const side=Math.max(0,Math.abs(dx*fz-dz*fx)-v.width!/2);
    return Math.hypot(along,side)<.4;
  };
  // End position is always tested, even when motion is unusable.
  if (overlaps(v.x,v.z,v.y,v.heading)) return true;
  const prev=v.previous;
  if (!oriented || !prev || ![prev.x,prev.z,prev.heading,prev.speed,v.x,v.z,dt].every(Number.isFinite) || dt<=0 || dt>.1) return false;
  const dx=v.x-prev.x,dz=v.z-prev.z,distance=Math.hypot(dx,dz);
  // A relocation/spawn is not a driven path. Bound both displacement and work.
  if (distance>Math.min(12,Math.max(Math.abs(prev.speed),Math.abs(v.speed))*dt+.4)) return false;
  const fraction=distance>0 ? clamp(((p.x-prev.x)*dx+(p.z-prev.z)*dz)/(distance*distance),0,1) : 0;
  if (Math.hypot(prev.x+dx*fraction-p.x,prev.z+dz*fraction-p.z)>Math.hypot(v.length!,v.width!)/2+.4) return false;
  const diff=v.heading!-prev.heading;
  if(!Number.isFinite(diff))return false;
  const turn=Math.atan2(Math.sin(diff),Math.cos(diff));
  const count=Math.max(1,Math.ceil(distance/.2),Math.ceil(Math.abs(turn)/.05));
  if (count>96) return false;
  for(let i=0;i<count;i++) {
    const t=i/count;
    const y=Number.isFinite(prev.y) && Number.isFinite(v.y) ? prev.y!+(v.y!-prev.y!)*t : undefined;
    if (overlaps(prev.x+dx*t,prev.z+dz*t,y,prev.heading+turn*t)) return true;
  }
  return false;
}

// Unknown height is treated conservatively as a potential overlap. A small
// margin avoids missing contacts while objects interpolate or cross a slope.
function samePedLevel(y: number, otherY: number | undefined, otherHeight: number | undefined) {
  if (!Number.isFinite(y) || !Number.isFinite(otherY) || !Number.isFinite(otherHeight) || otherHeight! <= 0) return true;
  return y < otherY! + otherHeight! + .5 && otherY! < y + 1.8 + .5;
}
const rng = new RNG(4242);
export function randomLook(swim = false, seed?: number): Look {
  const r = seed === undefined ? rng : new RNG(seed * 7919 + 13);
  const f = r.chance(0.5);
  return {
    gender: f ? 'f' : 'm', skin: r.pick(SKINS), hair: f ? r.pick(['long', 'bob', 'ponytail', 'bun']) : r.pick(['short', 'buzz', 'side', 'bald', 'short']),
    hairColor: r.pick(HAIR_COLORS.slice(0, 6)), top: swim ? 'swim' : f && r.chance(0.25) ? 'dress' : r.pick(['tshirt', 'hoodie', 'shirt', 'suit', 'tank']),
    topColor: r.pick(CLOTH_COLORS), bottom: swim ? (f ? 'swim' : 'shorts') : f && r.chance(0.3) ? 'skirt' : r.pick(['jeans', 'trousers', 'shorts']),
    bottomColor: r.pick(CLOTH_COLORS), shoes: r.pick(swim ? ['@barefoot'] : ['#111', '#fff', '#78350f', '#1e3a8a']), eyes: r.pick(EYE_COLORS),
    face: r.pick(FACE_SHAPES).id, eyeShape: r.pick(EYE_SHAPES).id, cheeks: r.pick(CHEEKS).id,
    lashes: f ? r.pick(['none', 'soft', 'long', 'dramatic', 'lower']) : 'none',
    marks: r.chance(0.35) ? r.pick(FACE_MARKS).id : 'none',
    brows: r.pick(['straight', 'arched', 'thin', 'thick', 'angry']), nose: r.pick(['straight', 'small', 'wide', 'hooked', 'long']),
    lips: r.pick(['full', 'thin', 'wide', 'bow']), lipColor: r.pick(LIP_COLORS),
    beard: f ? 'none' : r.pick(['none', 'none', 'stubble', 'goatee', 'full', 'mustache']),
  };
}
const corner = (i: number, j: number, c: number) => {
  // углы тротуарного кольца: 0 NW,1 NE,2 SE,3 SW
  const x0 = i * CELL + ROAD_W / 2 + SIDEWALK / 2, z0 = j * CELL + ROAD_W / 2 + SIDEWALK / 2;
  const x1 = (i + 1) * CELL - ROAD_W / 2 - SIDEWALK / 2, z1 = (j + 1) * CELL - ROAD_W / 2 - SIDEWALK / 2;
  return [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }][c];
};

export const POSE_HANDS = 'handsup';
const NPC_ATK: { pose: Pose; dur: number; hitAt: number; dmg: number; range: number; lunge: number }[] = [
  { pose: 'jab', dur: 0.42, hitAt: 0.45, dmg: 4.5, range: 1.35, lunge: 0.25 },
  { pose: 'cross', dur: 0.48, hitAt: 0.5, dmg: 6, range: 1.4, lunge: 0.3 },
  { pose: 'hook', dur: 0.75, hitAt: 0.55, dmg: 11, range: 1.35, lunge: 0.35 },
];
/** пересечение луча с вертикальным цилиндром; возвращает t или null */
export function rayCylinder(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, cx: number, cy: number, cz: number, r: number, h: number): number | null {
  const fx = ox - cx, fz = oz - cz;
  const a = dx * dx + dz * dz; if (a < 1e-9) return null;
  const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * a * c; if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) { if (t < 0) continue; const y = oy + dy * t - cy; if (y >= 0 && y <= h) return t; }
  return null;
}
export class PedSystem {
  onlineMode = false;
  onDeath: ((p: Ped, byPlayer: boolean) => void) | null = null;
  peds: Ped[] = [];
  group = new THREE.Group();
  L: WorldLayout;
  private dayBeach = true;
  // Отдельный генератор позиций: раскладка отдыхающих меняется при каждом запуске,
  // но не меняет фиксированные идентификаторы NPC или геометрию мира.
  private beachRandom = new RNG(Math.floor(Math.random() * 0x100000000));
  private beachNavigation?: BeachNavigation;
  // Only sources observed outside our ownership area are eligible for a
  // best-effort handover; this avoids reviving a late, stale snapshot when a
  // new client joins an area we already own.
  private beachSeenOutside = new Map<string, BeachOutsideObservation>();
  // Detached, invisible models awaiting at most one brief ownership race.
  private beachPending = new Map<string, {source:Ped; missingAt:number; observed:BeachOutsideObservation}>();
  private beachClaims = new Map<string, {x:number; z:number; seed:number; time:number; missingAt?:number}>();
  // Rebuilt each tick; hints never create NPCs and only describe suppressed
  // local departures already omitted from the normal cosmetic snapshot.
  private beachYields: {ped:Ped; to:number}[] = [];
  constructor(L: WorldLayout) { this.L = L; }
  private uidN = 0;
  private make(kind: PedKind, look?: Look, seed?: number): Ped {
    const sd = seed ?? Math.floor(rng.next() * 1e6);
    const char = new Character(look ?? randomLook(kind === 'beach', sd));
    this.group.add(char.root);
    const p: Ped = { char, kind, x: 0, z: 0, y: 0, a: 0, speed: 1.3 + rng.next() * 0.5, state: 'walk', hp: 100, phase: rng.next() * 6, timer: 0, tx: 0, tz: 0, bi: 0, bj: 0, corner: 0, crossing: false, waitAxisEW: null, crossNode: -1, homeX: 0, homeZ: 0, spot: 0, attackCd: 0, brave: rng.chance(0.4), active: true, seed: sd, uid: this.uidN++, lastPose: 'idle', lastPh: 0, stagger: 0, atkT: 0, atkKind: 0, atkHit: false, blockT: 0, knockT: 0, combo: 0, comboMax: 2, strafe: rng.chance(0.5) ? 1 : -1, hurtFlash: 0 };
    this.peds.push(p);
    return p;
  }
  /** создать пул пешеходов */
  init(cityCount: number, playerX: number, playerZ: number) {
    for (let i = 0; i < cityCount; i++) { const p = this.make('city'); this.respawnCity(p, playerX, playerZ, true); }
    // деревни: по 3 жителя
    for (const v of this.L.villages) for (let k = 0; k < 3; k++) {
      const p = this.make('village');
      const L = Math.hypot(v.ex - v.sx, v.ez - v.sz); const nx = -(v.ez - v.sz) / L, nz = (v.ex - v.sx) / L;
      const side = k % 2 ? 4.8 : -4.8;
      p.lineA = { x: v.sx + nx * side + (v.ex - v.sx) * 0.1, z: v.sz + nz * side + (v.ez - v.sz) * 0.1 };
      p.lineB = { x: v.sx + nx * side + (v.ex - v.sx) * 0.9, z: v.sz + nz * side + (v.ez - v.sz) * 0.9 };
      const t = rng.next(); p.x = p.lineA.x + (p.lineB.x - p.lineA.x) * t; p.z = p.lineA.z + (p.lineB.z - p.lineA.z) * t;
      p.tx = k % 3 === 0 ? p.lineA.x : p.lineB.x; p.tz = k % 3 === 0 ? p.lineA.z : p.lineB.z; p.speed = 1.1;
    }
    // парк «Ракета»: гуляющие семьями, дети у площадки, парочки на кольце
    for (const bp of this.L.bigParks) {
      const cx = (bp.x0 + bp.x1) / 2, cz = (bp.z0 + bp.z1) / 2;
      const inner = Math.min(bp.x1 - bp.x0, bp.z1 - bp.z0) / 2 - 6;
      const total = 22;
      for (let k = 0; k < total; k++) {
        const p = this.make('park');
        p.park = { cx, cz, r: Math.min(30, inner) };
        p.homeX = cx; p.homeZ = cz;
        // 0–1 балованные дети у площадки, 2–3 «на лавочке», остальные гуляют
        p.spot = k < 3 ? 0 : k < 6 ? 1 : 2;
        if (p.spot === 0) {
          p.x = bp.x1 - 26 + (rng.next() - 0.5) * 8; p.z = bp.z0 + 14 + (rng.next() - 0.5) * 8;
          p.state = 'walk'; p.speed = 1.9 + rng.next() * 0.5;
        } else if (p.spot === 1) {
          const a = (k / total) * Math.PI * 2;
          p.x = cx + Math.cos(a) * 13.8; p.z = cz + Math.sin(a) * 13.8;
          p.state = 'idle'; p.timer = 6 + rng.next() * 10; p.a = -a;
        } else {
          const a = rng.next() * Math.PI * 2;
          const rr = 20 + rng.next() * 9;
          p.x = cx + Math.cos(a) * rr; p.z = cz + Math.sin(a) * rr;
          p.state = 'walk'; p.speed = 1.15 + rng.next() * 0.4;
        }
        const t = this.parkTarget(p);
        p.tx = t.x; p.tz = t.z;
        p.y = 0.17;
      }
    }
    // Пляжные точки каждый запуск другие, но не внутри коллайдера или друг друга.
    // Доступность выхода проверяется по той же статической геометрии, что и маршрут.
    const b = this.L.beach, nav = this.beachNavigation = new BeachNavigation(this.L);
    const homes: BeachPoint[] = [], exits: BeachPoint[] = [];
    for (let k = 0; k < 26; k++) {
      const mode = k % 4; // 0 лежит, 1 стоит, 2 гуляет, 3 плавает
      const br = this.beachRandom;
      // Несколько разнесённых точек на променаде у центрального прохода.
      const desiredExit = { x: b.x1 + 4 + (k % 2) * 3, z: 468 + Math.floor(k / 2) * 2 };
      const exit = nav.nearby(desiredExit, q => q.x > b.x1 && q.x < b.x1 + 16 && q.z > 460 && q.z < 500 &&
        exits.every(e => Math.hypot(e.x - q.x, e.z - q.z) >= 1.5));
      if (!exit) continue; // не создавать персонажа в занятом проходе
      const valid = (q: BeachPoint) => {
        const depth = this.L.river.depth(q.x, q.z);
        return (mode === 3 ? depth >= 0.55 : depth === 0) && nav.free(q) &&
          Math.hypot(q.x - playerX, q.z - playerZ) >= 1.2 &&
          homes.every(h => Math.hypot(h.x - q.x, h.z - q.z) >= 2) && !!nav.route(q, exit);
      };
      let home: BeachPoint | null = null;
      for (let tries = 0; tries < 80 && !home; tries++) {
        const z = b.z0 + 18 + br.next() * (b.z1 - b.z0 - 36);
        const bank = this.L.river.center(z) + this.L.river.half;
        const x = mode === 3 ? bank - 12 - br.next() * 12 : bank + 10 + br.next() * Math.max(1, b.x1 - bank - 25);
        const q = { x, z }; if (valid(q)) home = q;
      }
      // Bounded fallback for an unusually unlucky random sequence.
      for (let z = b.z0 + 18; z <= b.z1 - 18 && !home; z += 3) {
        const bank = this.L.river.center(z) + this.L.river.half;
        for (const offset of mode === 3 ? [-12, -16, -20, -24] : [10, 14, 18, 22, 26]) {
          const q = { x: bank + offset, z };
          if (q.x < b.x1 - 8 && valid(q)) { home = q; break; }
        }
      }
      if (!home) continue;
      exits.push(exit); homes.push(home);
      const p = this.make('beach');
      p.homeX = p.x = home.x; p.homeZ = p.z = home.z; p.a = br.next() * Math.PI * 2;
      p.spot = mode; p.speed = 1.0;
      p.beachRoute = { exit, retry: 0, best: Infinity, stalled: 0 };
      this.beachActivity(p);
    }
  }
  /** Restore the visitor's day activity after a completed return. */
  private beachActivity(p: Ped) {
    p.timer = 0;
    p.state = p.spot === 0 ? 'lie' : p.spot === 1 ? 'stand' : p.spot === 3 ? 'swim' : 'walk';
    if (p.state === 'walk' || p.state === 'swim') this.beachNextTarget(p, 1);
    else { p.tx = p.homeX; p.tz = p.homeZ; }
    this.resetBeachRoute(p);
  }
  private resetBeachRoute(p: Ped) {
    const route = p.beachRoute;
    if (route) { route.waypoints = undefined; route.retry = 0; route.best = Infinity; route.stalled = 0; }
    p.steerT = 0; p.steerA = undefined; p.stuckT = 0;
  }
  /** Keep the patrol parallel to the curved shoreline and off solid props. */
  private beachNextTarget(p: Ped, direction: number) {
    const b = this.L.beach, swimming = p.spot === 3;
    const z = clamp(p.homeZ + direction * (swimming ? 5 : 25), b.z0 + 8, b.z1 - 8);
    const offset = p.homeX - (this.L.river.center(p.homeZ) + this.L.river.half);
    const q = { x: this.L.river.center(z) + this.L.river.half + offset, z };
    const target = this.beachNavigation?.nearby(q, pt => pt.z > b.z0 && pt.z < b.z1 && pt.x < b.x1 - 6 &&
      (swimming ? this.L.river.depth(pt.x, pt.z) >= 0.55 : this.L.river.depth(pt.x, pt.z) === 0));
    p.tx = target?.x ?? p.homeX; p.tz = target?.z ?? p.homeZ;
    this.resetBeachRoute(p);
  }
  /** новая точка прогулки в парке: кольцо, аллея или площадь у ракеты */
  parkTarget(p: Ped): { x: number; z: number } {
    const pk = p.park ?? { cx: p.x, cz: p.z, r: 26 };
    const roll = rng.next();
    if (roll < 0.45) {                                  // прогулочное кольцо
      const a = rng.next() * Math.PI * 2, rr = pk.r + (rng.next() - 0.5) * 2.4;
      return { x: pk.cx + Math.cos(a) * rr, z: pk.cz + Math.sin(a) * rr };
    }
    if (roll < 0.75) {                                  // аллея: строго по оси
      const along = (rng.next() - 0.5) * 2 * (pk.r + 18);
      return rng.chance(0.5) ? { x: pk.cx + along, z: pk.cz + (rng.next() - 0.5) * 2 }
        : { x: pk.cx + (rng.next() - 0.5) * 2, z: pk.cz + along };
    }
    const a = rng.next() * Math.PI * 2, rr = 4 + rng.next() * (pk.r - 6);
    return { x: pk.cx + Math.cos(a) * rr, z: pk.cz + Math.sin(a) * rr };
  }
  addQuest(look: Look, x: number, z: number, a: number, role: string, brave = false) { const p = this.make('vendor', look); p.x = x; p.z = z; p.a = a; p.homeX = x; p.homeZ = z; p.y = 0.15; p.role = role; p.state = brave ? 'fight' : 'stand'; p.brave = brave; p.attackCd = 1; return p; }
  initVendors() {
    for (const v of this.L.vendors) { const p = this.make('vendor'); p.x = v.x; p.z = v.z; p.a = v.a; p.homeX = v.x; p.homeZ = v.z; p.state = 'stand'; p.role = 'vendor'; p.y = 0.15; }
  }
  addStatic(look: Look, x: number, z: number, a: number, role: string, y = 0) {
    const p = this.make('static', look); p.x = x; p.z = z; p.a = a; p.y = y; p.state = 'stand'; p.role = role; p.homeX = x; p.homeZ = z;
    return p;
  }
  removePed(p: Ped) { p.char.dispose(); this.peds.splice(this.peds.indexOf(p), 1); }
  respawnCity(p: Ped, px: number, pz: number, initial = false) {
    // квартал рядом с игроком, но вне непосредственной видимости (кроме первичного)
    for (let tries = 0; tries < 12; tries++) {
      const ci = clamp(Math.floor(px / CELL) + rng.int(-3, 3), 0, N - 1), cj = clamp(Math.floor(pz / CELL) + rng.int(-3, 3), 0, N - 1);
      const c = rng.int(0, 3);
      const pt = corner(ci, cj, c), nx = corner(ci, cj, (c + 1) % 4);
      const t = rng.next();
      const x = pt.x + (nx.x - pt.x) * t, z = pt.z + (nx.z - pt.z) * t;
      const d = Math.hypot(x - px, z - pz);
      if (!initial && d < 45) continue;
      p.bi = ci; p.bj = cj; p.corner = (c + 1) % 4; p.x = x; p.z = z; p.tx = nx.x; p.tz = nx.z;
      p.state = 'walk'; p.hp = 100; p.crossing = false; p.stagger = 0; p.atkT = 0; p.knockT = 0; p.blockT = 0; p.waitAxisEW = null; p.y = 0.15; p.char.root.visible = true;
      return;
    }
  }
  /** Днём посетители возвращаются по отдельным точкам, ночью уходят. */
  setBeachDay(day: boolean) {
    if (day === this.dayBeach) return;
    this.dayBeach = day; this.beachYields.length = 0;
    let index = 0;
    for (const p of this.peds) if (p.kind === 'beach' && p.beachRoute) {
      const route = p.beachRoute;
      // A previous night's handover must not extend a later day's snapshot.
      route.transferAnchor = undefined;
      if (!day) {
        route.arrivalDelay = undefined;
        if (p.state !== 'gone') { p.state = 'leave'; p.tx = route.exit.x; p.tz = route.exit.z; p.timer = 0; }
      } else if (p.state === 'gone') {
        // Никакой общей точки телепорта: появляемся постепенно и только в свободном месте.
        route.arrivalDelay = index * 0.5;
        p.active = false; p.char.root.visible = false;
      } else {
        // Если рассвет застал по дороге, разворачиваемся на месте.
        p.state = 'walk'; p.tx = p.homeX; p.tz = p.homeZ; p.timer = -1;
      }
      this.resetBeachRoute(p);
      index++;
    }
  }
  /** Do not materialize an arriving visitor on a player, vehicle or NPC. */
  private beachPointOccupied(p: Ped, ctx: PedestrianContext, point: BeachPoint, ignore?: Ped): boolean {
    const { x, z } = point;
    if (ctx.obstacles(x, z, p.y) || ctx.suppress?.(x, z)) return true;
    if (ctx.playerVisible && samePedLevel(p.y, ctx.py, 1.8) && Math.hypot(x - ctx.px, z - ctx.pz) < 1.1) return true;
    if (ctx.otherPlayers?.some(o => samePedLevel(p.y, o.y, 1.8) && Math.hypot(x - o.x, z - o.z) < 1.1)) return true;
    for (const v of ctx.vehicles) {
      if (!samePedLevel(p.y, v.y, v.height)) continue;
      const dx = x - v.x, dz = z - v.z;
      if (v.heading !== undefined && v.length !== undefined && v.width !== undefined) {
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
        if (Math.abs(dx * fx + dz * fz) < v.length / 2 + 0.6 && Math.abs(dx * fz - dz * fx) < v.width / 2 + 0.6) return true;
      } else if (Math.hypot(dx, dz) < v.r + 0.6) return true;
    }
    for (const other of this.peds) {
      if (other === p || other === ignore || other.state === 'gone' || other.state === 'down' || other.state === 'knocked') continue;
      if (this.onlineMode && other.kind !== 'puppet' && other.role !== 'police') continue;
      if (other.kind === 'static' || (other.kind === 'puppet' && performance.now() - (other.netT ?? 0) >= 3000)) continue;
      if (other.kind !== 'puppet' && ctx.suppress?.(other.x, other.z)) continue;
      if (samePedLevel(p.y, other.kind === 'puppet' ? undefined : other.y, 1.8) && Math.hypot(x - other.x, z - other.z) < 1.1) return true;
    }
    return false;
  }
  private dropPendingBeach(key: string) {
    const pending=this.beachPending.get(key);
    if (pending) { pending.source.char.dispose(); this.beachPending.delete(key); }
  }
  private clearPendingBeach() {
    for (const key of this.beachPending.keys()) this.dropPendingBeach(key);
  }
  private expirePendingBeach(now: number) {
    for (const [key, pending] of this.beachPending)
      if (now-pending.missingAt >= BEACH_HANDOVER_GRACE_MS || now-(pending.source.netT ?? 0) >= 3000) this.dropPendingBeach(key);
  }
  /**
   * Continue a freshly observed outgoing beach NPC when this client becomes
   * its lower-ID owner after already retiring its own visitors. This uses the
   * existing cosmetic snapshot, not a server-authoritative transfer: stale or
   * unavailable snapshots, occupied positions and full local pools are skipped.
   */
  private handoverBeachDepartures(ctx: PedestrianContext) {
    const id = ctx.ownerId, now = performance.now();
    if (!Number.isSafeInteger(id) || ctx.inside || this.onlineMode) {
      this.beachSeenOutside.clear(); this.clearPendingBeach(); this.beachClaims.clear(); return;
    }
    this.expirePendingBeach(now);
    for (const [key, claim] of this.beachClaims) {
      if (now-claim.time >= 3000 || (claim.missingAt!==undefined && now-claim.missingAt>=BEACH_HANDOVER_GRACE_MS) ||
          Math.abs(claim.x-ctx.px) + Math.abs(claim.z-ctx.pz) > NPC_OWNERSHIP_RADIUS ||
          ctx.suppress?.(claim.x,claim.z)) this.beachClaims.delete(key);
    }
    if (this.dayBeach || !this.beachNavigation) { this.beachSeenOutside.clear(); this.clearPendingBeach(); return; }
    for (const key of this.beachSeenOutside.keys()) if (!this.puppets.has(key)) this.beachSeenOutside.delete(key);
    const b = this.L.beach;
    const sources: [string,Ped][] = [...this.puppets, ...[...this.beachPending].map(([key,pending]):[string,Ped]=>[key,pending.source])];
    for (const [key, source] of sources) {
      const x=source.tx2, z=source.tz2, seed=source.seed, pose=source.netPose;
      if (!Number.isSafeInteger(source.owner) || source.owner! <= id! || (ctx.isOutdoorOwner && !ctx.isOutdoorOwner(source.owner!)) ||
          !Number.isSafeInteger(source.uid) || source.uid < 0 ||
          source.netKind !== 2 || !Number.isSafeInteger(seed) || seed < 0 || seed > 1_000_000 ||
          (pose !== POSE_CODES.indexOf('walk') && pose !== POSE_CODES.indexOf('swim')) ||
          !Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(source.ta) || now-(source.netT ?? 0) >= 3000 ||
          x! < b.x0-35 || x! > b.x1+20 || z! < b.z0-35 || z! > b.z1+35) {
        this.beachSeenOutside.delete(key); this.dropPendingBeach(key); continue;
      }
      const pending=this.beachPending.get(key);
      const distance = Math.abs(x!-ctx.px) + Math.abs(z!-ctx.pz);
      if (distance > NPC_OWNERSHIP_RADIUS) {
        if (!pending) this.beachSeenOutside.set(key,{seed,distance});
        continue;
      }
      if ((pending?.observed ?? this.beachSeenOutside.get(key))?.seed !== seed || ctx.suppress?.(x!,z!)) continue;
      const point={x:x!,z:z!};
      // A different number of city peds gives each client different local UIDs.
      // Pick a retired beach slot by route, never by the sender's UID.
      const slots=this.peds.filter(p=>p.kind==='beach' && p.state==='gone' && !!p.beachRoute)
        .sort((a,c)=>{
          const swimBias = pose === POSE_CODES.indexOf('swim') ? Number(c.spot===3)-Number(a.spot===3) : 0;
          return swimBias || Math.hypot(a.beachRoute!.exit.x-x!,a.beachRoute!.exit.z-z!) - Math.hypot(c.beachRoute!.exit.x-x!,c.beachRoute!.exit.z-z!);
        });
      for (const p of slots) {
        if (this.beachPointOccupied(p,ctx,point,source)) continue;
        const route=p.beachRoute!, path=this.beachNavigation.route(point,route.exit);
        if (!path) continue;
        p.x=x!; p.z=z!; p.a=source.ta!; p.seed=seed;
        // Reuse the already-rendered network character instead of rebuilding
        // many models in the same handover frame. Removing the source below
        // disposes the retired slot's old character, not the transferred one.
        const retired=p.char; p.char=source.char; source.char=retired;
        p.state='leave'; p.timer=0; p.active=true; p.hp=100; p.foe=undefined;
        p.stagger=0; p.atkT=0; p.atkKind=0; p.atkHit=false; p.blockT=0; p.knockT=0; p.combo=0;
        p.hurtFlash=0; p.attackCd=0; p.scareT=0; p.hitByMe=undefined; p.dropped=false;
        p.phase=Number.isFinite(source.netPh) ? source.netPh! : 0;
        p.tx=route.exit.x; p.tz=route.exit.z; p.lastPose=POSE_CODES[pose!]; p.lastPh=p.phase;
        route.arrivalDelay=undefined; this.resetBeachRoute(p);
        route.transferAnchor=point;
        route.goalX=p.tx; route.goalZ=p.tz; route.waypoints=path;
        // Keep the source hidden locally while the other client learns about
        // the new owner. It normally disappears on the next empty snapshot.
        this.beachClaims.set(key,{x:x!,z:z!,seed,time:now});
        this.beachSeenOutside.delete(key); this.puppets.delete(key);
        if (pending) {
          // The pending source was detached from the update list already; its
          // swapped-in retired model still needs the normal disposal.
          this.beachPending.delete(key); source.char.dispose();
        } else this.removePed(source);
        break;
      }
    }
  }
  update(dt: number, t: number, ctx: PedestrianContext) {
    this.beachYields.length=0;
    this.handoverBeachDepartures(ctx);
    for (const p of this.peds) {
      const route = p.kind === 'beach' ? p.beachRoute : undefined;
      let far = Math.abs(p.x - ctx.px) + Math.abs(p.z - ctx.pz);
      const homeFar = route ? Math.abs(p.homeX - ctx.px) + Math.abs(p.homeZ - ctx.pz) : Infinity;
      const observers = ctx.observers ?? ctx.otherPlayers ?? [];
      const unseen = (x:number, z:number) =>
        (ctx.inside || Math.abs(x-ctx.px) + Math.abs(z-ctx.pz) > Math.min(ctx.viewDist, 140) + 10) &&
        observers.every(o => Math.abs(x-o.x) + Math.abs(z-o.z) > BEACH_OBSERVER_RADIUS);
      // The arrival's entrance or current position can be visible even when
      // its destination is not. Only fast-forward when all are unobserved.
      const unobservedArrival = !!route && this.dayBeach &&
        (p.state === 'gone' || (p.state === 'walk' && p.timer === -1)) &&
        unseen(p.homeX,p.homeZ) && unseen(route.exit.x,route.exit.z) && (p.state === 'gone' || unseen(p.x,p.z));
      // A distant lower-ID client may soon take ownership from somebody who is
      // watching this departure. Keep its outdoor route moving instead of
      // instantly discarding it and sending an empty snapshot on handover. If
      // the client is indoors, retain the departure but don't simulate it there.
      const watchedDeparture = !!route && !this.dayBeach && p.state === 'leave' &&
        observers.some(o => Math.abs(p.x-o.x) + Math.abs(p.z-o.z) <= BEACH_OBSERVER_RADIUS);
      if (route && !this.dayBeach && p.state === 'leave' && (ctx.inside || far > NPC_SIMULATION_RADIUS) && !watchedDeparture) {
        // Без наблюдателей не симулируем весь далёкий путь, но ночь всё равно наступает.
        p.state = 'gone'; p.active = false; p.char.root.visible = false;
      }
      if (route && this.dayBeach && p.state === 'gone' && route.arrivalDelay !== undefined) {
        if (unobservedArrival && !this.beachPointOccupied(p, ctx, { x: p.homeX, z: p.homeZ })) {
          // За пределами видимости можно сразу восстановить дневную сцену.
          p.x = p.homeX; p.z = p.homeZ; route.arrivalDelay = undefined; this.beachActivity(p);
          far = homeFar;
        } else {
          route.arrivalDelay -= Math.max(0, dt);
          if (route.arrivalDelay > 0 || this.beachPointOccupied(p, ctx, route.exit)) { p.active = false; p.char.root.visible = false; continue; }
          p.x = route.exit.x; p.z = route.exit.z; p.state = 'walk'; p.tx = p.homeX; p.tz = p.homeZ; p.timer = -1;
          route.arrivalDelay = undefined; this.resetBeachRoute(p);
          far = Math.abs(p.x - ctx.px) + Math.abs(p.z - ctx.pz);
        }
      }
      if (route && this.dayBeach && p.state === 'walk' && p.timer === -1 && far > NPC_SIMULATION_RADIUS && unobservedArrival &&
          !this.beachPointOccupied(p, ctx, { x: p.homeX, z: p.homeZ })) {
        p.x = p.homeX; p.z = p.homeZ; this.beachActivity(p); far = homeFar;
      }
      if (p.state === 'gone') { p.active = false; p.char.root.visible = false; continue; }
      if (this.onlineMode && p.kind !== 'puppet' && p.role !== 'police') { p.active = false; p.char.root.visible = false; continue; }
      if (p.kind === 'static') { p.active = ctx.inside; } else if (p.kind === 'puppet') { p.active = !ctx.inside && performance.now() - (p.netT ?? 0) < 3000; } else p.active = !ctx.inside;
      if (!p.active) { p.char.root.visible = false; continue; }
      if (p.kind !== 'puppet' && p.kind !== 'static' && ctx.suppress?.(p.x, p.z)) {
        p.active = false; p.char.root.visible = false;
        if (route && !this.dayBeach && p.state==='leave') {
          const to=ctx.beachYieldOwner?.(p.x,p.z);
          if (Number.isSafeInteger(to) && to!>=0 && Number.isSafeInteger(ctx.ownerId) && to!<ctx.ownerId!) this.beachYields.push({ped:p,to:to!});
        }
        continue;
      }
      if (p.kind === 'city' && far > 260) { this.respawnCity(p, ctx.px, ctx.pz); continue; }
      const visible = far < Math.min(ctx.viewDist, 140);
      p.char.root.visible = visible;
      if (p.kind === 'puppet') { this.updatePuppet(p, dt, t, visible); continue; }
      // Возвращающийся к видимому месту отдыха и наблюдаемый уходящий гость
      // продолжают путь за обычной границей симуляции.
      if (far > NPC_SIMULATION_RADIUS && p.kind !== 'city' && !watchedDeparture && !(route && this.dayBeach && p.state === 'walk' && p.timer === -1)) continue;
      p.attackCd -= dt;
      if (p.scareT && p.scareT > 0) p.scareT -= dt;
      let moving = false; let pose: Pose = 'idle'; let ph = -1; let mv = 0;
      // ---- steering: идём к цели, а встречную преграду объезжаем стороной ----
      // Если уже оказались внутри чужого радиуса, разрешаем уходить наружу,
      // иначе два персонажа, появившиеся рядом, могут навсегда застрять.
      const enters = (x: number, z: number, ox: number, oz: number, radius: number) => {
        const next = Math.hypot(x - ox, z - oz);
        return next < radius && next <= Math.hypot(p.x - ox, p.z - oz) + 1e-5;
      };
      const nearDynamic = (x: number, z: number) => {
        for (const v of ctx.vehicles) {
          if (!samePedLevel(p.y,v.y,v.height)) continue;
          const reach = v.length !== undefined && v.width !== undefined ? Math.hypot(v.length, v.width) / 2 + .5 : v.r + 1;
          if (Math.abs(v.x - x) > reach || Math.abs(v.z - z) > reach) continue;
          if (v.heading !== undefined && v.length !== undefined && v.width !== undefined) {
            // Расширенный прямоугольник кузова вместо большого круга: у обочины
            // остаётся проход, а грузовики учитываются по реальным габаритам.
            const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
            const clearance = (px: number, pz: number) => {
              const dx = px-v.x, dz = pz-v.z;
              const along = Math.abs(dx*fx + dz*fz) - v.length!/2 - .45;
              const across = Math.abs(dx*fz - dz*fx) - v.width!/2 - .45;
              return Math.max(along, across);
            };
            const next = clearance(x,z);
            if (next < 0 && next <= clearance(p.x,p.z) + 1e-5) return true;
          } else if (enters(x, z, v.x, v.z, v.r + 0.45)) return true;
        }
        if (ctx.playerVisible && samePedLevel(p.y,ctx.py,1.8) && enters(x, z, ctx.px, ctx.pz, 0.85)) return true;
        for (const other of ctx.otherPlayers ?? []) if (samePedLevel(p.y,other.y,1.8) && enters(x, z, other.x, other.z, 0.85)) return true;
        for (const other of this.peds) {
          if (other === p || other.state === 'gone' || other.state === 'down' || other.state === 'knocked') continue;
          if (this.onlineMode && other.kind !== 'puppet' && other.role !== 'police') continue;
          if (other.kind !== 'static' && other.kind !== 'puppet' && ctx.suppress?.(other.x, other.z)) continue;
          if ((other.kind === 'static') !== ctx.inside && other.kind !== 'puppet') continue;
          if (other.kind === 'puppet' && (ctx.inside || performance.now() - (other.netT ?? 0) >= 3000)) continue;
          if (!samePedLevel(p.y,other.kind === 'puppet' ? undefined : other.y,1.8)) continue;
          if (Math.abs(other.x-x)>1.2 || Math.abs(other.z-z)>1.2) continue;
          if (enters(x, z, other.x, other.z, 0.8)) return true;
        }
        return false;
      };
      const toward = (tx: number, tz: number, sp: number) => {
        const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
        if (d < 0.05) return d;
        const want = Math.atan2(dx, dz);
        const step = Math.min(d, sp * dt);
        if (p.kind === 'static') {
          p.x += Math.sin(want) * step; p.z += Math.cos(want) * step;
          p.a += clamp(angleDiff(p.a, want), -6 * dt, 6 * dt);
          moving = true; return d;
        }
        // A moving vehicle can enter the pedestrian's path between frames even
        // when every probe against its current footprint is clear. For beach
        // routes, conservatively project nearby cars and candidate walking
        // directions for at most 2.5 s / 25 m. This is a steering hint, not a
        // collision guarantee: a driver may turn, accelerate or arrive late.
        const movingCars: {v:PedVehicle; fx:number; fz:number; halfLength:number; halfWidth:number; horizon:number}[] = [];
        if (p.kind === 'beach') for (const v of ctx.vehicles) {
          if (!samePedLevel(p.y,v.y,v.height) || v.heading === undefined || !Number.isFinite(v.heading) ||
              v.length === undefined || !Number.isFinite(v.length) || v.length <= 0 ||
              v.width === undefined || !Number.isFinite(v.width) || v.width <= 0 ||
              !Number.isFinite(v.speed) || Math.abs(v.speed) <= .3) continue;
          const horizon = Math.min(BEACH_VEHICLE_LOOKAHEAD_SECONDS, BEACH_VEHICLE_LOOKAHEAD_DISTANCE / Math.abs(v.speed));
          const halfLength = v.length / 2 + 1, halfWidth = v.width / 2 + 1;
          const broad = Math.hypot(halfLength,halfWidth) + (Math.abs(v.speed) + sp) * horizon;
          if (Math.abs(v.x-p.x) > broad || Math.abs(v.z-p.z) > broad) continue;
          movingCars.push({v,fx:Math.sin(v.heading),fz:Math.cos(v.heading),halfLength,halfWidth,horizon});
        }
        const movingBeachRisk = (ang: number) => {
          const pxv = Math.sin(ang), pzv = Math.cos(ang);
          for (const {v,fx,fz,halfLength,halfWidth,horizon} of movingCars) {
            for (let j=1;j<=10;j++) {
              const t=horizon*j/10, cx=v.x+fx*v.speed*t, cz=v.z+fz*v.speed*t;
              const travel=Math.min(d,sp*t), dx=p.x-cx, dz=p.z-cz;
              const still=Math.max(Math.abs(dx*fx+dz*fz)-halfLength,Math.abs(dx*fz-dz*fx)-halfWidth);
              const mx=dx+pxv*travel, mz=dz+pzv*travel;
              const moving=Math.max(Math.abs(mx*fx+mz*fz)-halfLength,Math.abs(mx*fz-mz*fx)-halfWidth);
              // If a vehicle is already bearing down on the current position,
              // allow directions that improve clearance so the NPC can escape.
              if (moving < 0 && moving <= still + 1e-5) return true;
            }
          }
          return false;
        };
        const probe = (ang: number, dist = step) => {
          if (movingCars.length && movingBeachRisk(ang)) return null;
          // Проверяем весь отрезок, а не только его конец: при длинном кадре
          // пешеход иначе мог перепрыгнуть через тонкую стену или машину.
          const segments = Math.max(1, Math.ceil(dist / 0.2));
          for (let i = 1; i <= segments; i++) {
            const t = dist * i / segments;
            const x = p.x + Math.sin(ang) * t, z = p.z + Math.cos(ang) * t;
            if (ctx.obstacles(x, z, p.y) || nearDynamic(x, z)) return null;
          }
          return { x: p.x + Math.sin(ang) * dist, z: p.z + Math.cos(ang) * dist };
        };
        // 1) продолжаем уже начатый обход: он «прилипает» на ~0.8 с, чтобы NPC не дёргался
        if (p.steerT && p.steerT > 0 && p.steerA !== undefined) {
          const f = probe(p.steerA);
          if (f) {
            p.x = f.x; p.z = f.z; p.steerT -= dt;
            p.a += clamp(angleDiff(p.a, p.steerA), -9 * dt, 9 * dt);
            p.stuckT = Math.max(0, (p.stuckT ?? 0) - dt * 2);
            moving = true; return d;
          }
          p.steerT = 0;
        }
        const side = p.steerSide ?? (p.seed % 2 === 0 ? 1 : -1);
        // 2) смотрим вперёд: свободен ли путь на полметра (а не вплотную)
        const look = Math.min(d, Math.max(step, 0.5));
        const ahead = probe(want, look);
        if (ahead) {
          const f = probe(want);
          if (f) {
            p.x = f.x; p.z = f.z;
            p.a += clamp(angleDiff(p.a, want), -7 * dt, 7 * dt);
            p.stuckT = Math.max(0, (p.stuckT ?? 0) - dt * 1.6);
            moving = true; return d;
          }
        }
        // 3) обход: чуть назад-вбок (чтобы не тереться о стену), затем глубже; сторона запоминается
        for (const o of [1.75, 1.35, 2.1, 2.6]) for (const sgn of [side, -side]) {
          const ang = want + o * sgn;
          if (!probe(ang, look)) continue;
          const f = probe(ang);
          if (!f) continue;
          p.x = f.x; p.z = f.z;
          p.steerA = ang; p.steerT = 0.8; p.steerSide = sgn;
          p.a += clamp(angleDiff(p.a, ang), -9 * dt, 9 * dt);
          p.stuckT = Math.max(0, (p.stuckT ?? 0) - dt * 1.2);
          moving = true; return d;
        }
        // 4) зажали со всех сторон: разворачиваемся и копим «застревание»
        p.a += clamp(angleDiff(p.a, want + (side > 0 ? 1.9 : -1.9)), -7 * dt, 7 * dt);
        p.stuckT = (p.stuckT ?? 0) + dt;
        moving = true; return d;
      };
      const beachToward = (sp: number) => {
        const distance = Math.hypot(p.tx - p.x, p.tz - p.z);
        if (!route || !this.beachNavigation || distance < 0.3) return toward(p.tx, p.tz, sp);
        if (route.goalX !== p.tx || route.goalZ !== p.tz) {
          route.goalX = p.tx; route.goalZ = p.tz; this.resetBeachRoute(p);
        }
        if (route.retry > 0) { route.retry -= dt; return distance; }
        if (!route.waypoints) {
          const path = this.beachNavigation.route({ x: p.x, z: p.z }, { x: p.tx, z: p.tz });
          if (!path) { route.retry = 2; return distance; }
          route.waypoints = path; route.best = Infinity; route.stalled = 0;
        }
        const next = route.waypoints[0];
        if (!next) return distance;
        toward(next.x, next.z, sp);
        const remaining = Math.hypot(next.x - p.x, next.z - p.z);
        if (remaining < 0.3 && route.waypoints.length > 1) {
          route.waypoints.shift(); route.best = Infinity; route.stalled = 0;
        } else if (remaining < route.best - 0.15) {
          route.best = remaining; route.stalled = 0;
        } else if ((route.stalled += dt) > 8) {
          // Локальный обход может кружить вокруг временной преграды без
          // полного прекращения движения. Перестраиваем маршрут, не проходя сквозь неё.
          this.resetBeachRoute(p); p.steerSide = -(p.steerSide ?? (p.seed % 2 === 0 ? 1 : -1));
        }
        return distance;
      };
      // удар машиной
      if (p.state !== 'down' && p.kind !== 'static') for (const v of ctx.vehicles) {
        if (pedestrianVehicleHit(p,v,dt)) { p.state = 'down'; p.timer = 12; p.hp = 0; p.atkT = 0; this.onDeath?.(p, !!v.mine); break; }
      }
      switch (p.state) {
        case 'walk': {
          if (p.kind === 'city' && p.waitAxisEW !== null) pose = 'idle';
          if (p.kind === 'city') {
            if (p.waitAxisEW !== null) { p.timer -= dt; if (p.timer <= 0) p.waitAxisEW = null; break; }
            const d = toward(p.tx, p.tz, p.speed);
            if (p.crossing) {
              if (d < 0.3) { p.crossing = false; }
            } else if (d < 0.3) this.nextCity(p, ctx);
          } else if (p.kind === 'village' && p.lineA && p.lineB) {
            const d = toward(p.tx, p.tz, p.speed);
            if (d < 0.3) { const atA = Math.hypot(p.tx - p.lineA.x, p.tz - p.lineA.z) < 1; p.tx = atA ? p.lineB.x : p.lineA.x; p.tz = atA ? p.lineB.z : p.lineA.z; p.state = 'idle'; p.timer = 3 + rng.next() * 4; }
          } else if (p.kind === 'park') {
            const d = toward(p.tx, p.tz, p.speed);
            if (d < 0.6 || (p.stuckT ?? 0) > 1.5) {
              // остановились полюбоваться / поболтать — и дальше
              p.state = rng.chance(0.35) ? 'idle' : 'walk';
              p.timer = 2 + rng.next() * 6;
              const t = this.parkTarget(p);
              p.tx = t.x; p.tz = t.z;
            }
          } else if (p.kind === 'beach') {
            const deep = this.L.river.depth(p.x, p.z) >= 0.55;
            const d = beachToward(deep ? 0.65 : p.speed);
            if (d < 0.4) {
              if (p.timer === -1) this.beachActivity(p);
              else this.beachNextTarget(p, p.tz > p.homeZ ? -1 : 1);
            }
          }
          pose = 'walk';
          if (p.waitAxisEW !== null) { moving = false; pose = 'idle'; }
          break;
        }
        case 'idle': p.timer -= dt; if (p.timer <= 0) p.state = 'walk'; break;
        case 'stand': pose = 'idle'; break;
        case 'dance': { p.phase += dt * 5.2; pose = (['dance1', 'dance3', 'dance5', 'dance9'] as const)[p.seed % 4]; break; }
        case 'lie': pose = 'lie'; break;
        case 'swim': {
          // Небольшой заплыв вдоль берега, не выходя в фарватер.
          pose = 'swim'; p.phase += dt * 3;
          const d = beachToward(0.65);
          if (d < 0.4) this.beachNextTarget(p, p.tz > p.homeZ ? -1 : 1);
          break;
        }
        case 'hands': pose = 'handsup'; p.timer -= dt; if (p.timer <= 0) p.state = 'stand'; break;
        case 'leave': {
          const deep = p.kind === 'beach' && this.L.river.depth(p.x, p.z) >= 0.55;
          const d = p.kind === 'beach' ? beachToward(deep ? 0.65 : 1.4) : toward(p.tx, p.tz, 1.4);
          pose = 'walk'; if (d < 0.5) { p.state = 'gone'; p.active = false; p.char.root.visible = false; }
          break;
        }
        case 'flee': {
          const ff = p.foe !== undefined ? ctx.foePos?.(p.foe) ?? null : null;
          const ax = p.x - (ff ? ff.x : ctx.px), az = p.z - (ff ? ff.z : ctx.pz), l = Math.hypot(ax, az) || 1;
          toward(p.x + (ax / l) * 5, p.z + (az / l) * 5, 5.2); pose = 'run';
          p.timer -= dt; if (p.timer <= 0) { p.state = p.kind === 'static' || p.kind === 'vendor' ? 'stand' : 'walk'; if (p.kind === 'static' || p.kind === 'vendor') { p.x = p.homeX; p.z = p.homeZ; } else if (p.kind === 'city') this.respawnCity(p, ctx.px, ctx.pz, true); }
          break;
        }
        case 'fight': {
          const fp = p.foe !== undefined ? ctx.foePos?.(p.foe) ?? null : null;
          if (p.foe !== undefined && !fp) p.foe = undefined;
          const tgx = fp ? fp.x : ctx.px, tgz = fp ? fp.z : ctx.pz;
          const dx = tgx - p.x, dz = tgz - p.z, d = Math.hypot(dx, dz) || 0.01;
          const face = Math.atan2(dx, dz);
          if (d > 30 || (!fp && !ctx.playerVisible)) { p.state = p.kind === 'static' || p.kind === 'vendor' ? 'stand' : 'walk'; p.atkT = 0; break; }
          if (p.hp < 25 && !p.brave && p.role !== 'police') { p.state = 'flee'; p.timer = 8; p.atkT = 0; break; }
          if (p.stagger > 0) { p.stagger -= dt; pose = 'flinch'; ph = 1 - p.stagger / 0.35; break; }
          if (p.atkT > 0) {
            const A = NPC_ATK[p.atkKind]; p.atkT -= dt; const prog = 1 - p.atkT / A.dur;
            pose = A.pose; ph = prog;
            p.a += clamp(angleDiff(p.a, face), -4 * dt, 4 * dt);
            if (prog < 0.5) { const st = A.lunge * dt / (A.dur * 0.5); const nx = p.x + Math.sin(p.a) * st, nz = p.z + Math.cos(p.a) * st; if (d > 0.75 && !ctx.obstacles(nx, nz, p.y)) { p.x = nx; p.z = nz; } }
            if (!p.atkHit && prog >= A.hitAt) {
              p.atkHit = true;
              if (d < A.range && Math.abs(angleDiff(p.a, face)) < 0.9) { const dm = A.dmg * (0.85 + rng.next() * 0.3); if (fp && p.foe !== undefined) ctx.hitFoe?.(p.foe, dm, p.x, p.z, p.atkKind === 2); else ctx.hitPlayer(dm, p.x, p.z, p.atkKind === 2); }
            }
            break;
          }
          if (p.blockT > 0) { p.blockT -= dt; pose = 'block'; p.a += clamp(angleDiff(p.a, face), -6 * dt, 6 * dt); break; }
          p.a += clamp(angleDiff(p.a, face), -6 * dt, 6 * dt);
          if (d > 1.15) {
            const sp = d > 4 ? 3.6 : 1.8;
            const nx = p.x + (dx / d) * sp * dt, nz = p.z + (dz / d) * sp * dt;
            if (!ctx.obstacles(nx, nz, p.y)) { p.x = nx; p.z = nz; } else p.strafe *= -1;
            moving = true; pose = d > 4 ? 'run' : 'guard'; mv = 1; if (pose === 'run') ph = -1;
          } else {
            // кружит вокруг цели
            const sx = (-dz / d) * p.strafe * 0.7 * dt, sz = (dx / d) * p.strafe * 0.7 * dt;
            if (!ctx.obstacles(p.x + sx, p.z + sz, p.y)) { p.x += sx; p.z += sz; } else p.strafe *= -1;
            if (d < 0.7) { p.x -= (dx / d) * 0.6 * dt; p.z -= (dz / d) * 0.6 * dt; }
            pose = 'guard'; mv = 0.5; moving = true;
            if (rng.chance(dt * 0.3)) p.strafe *= -1;
            if (p.attackCd <= 0) {
              p.atkKind = p.combo >= p.comboMax - 1 ? 2 : p.combo % 2;
              p.atkT = NPC_ATK[p.atkKind].dur; p.atkHit = false; p.combo++;
              if (p.atkKind === 2) { p.combo = 0; p.comboMax = 2 + rng.int(0, 2); p.attackCd = 1.4 + rng.next() * 1.0; }
              else p.attackCd = NPC_ATK[p.atkKind].dur + 0.12 + rng.next() * 0.25;
            }
          }
          break;
        }
        case 'knocked': {
          p.knockT -= dt;
          const total = 2.4;
          const el = total - p.knockT;
          pose = 'knock'; ph = p.knockT < 0.45 ? p.knockT / 0.45 : Math.min(1, el / 0.25);
          if (p.knockT <= 0) { p.state = p.brave || p.role === 'police' ? 'fight' : 'flee'; p.timer = 8; p.attackCd = 0.6; }
          break;
        }
        case 'down': { pose = 'dead'; p.timer -= dt; if (p.timer <= 0) { if (p.kind === 'city') this.respawnCity(p, ctx.px, ctx.pz); else { p.state = p.kind === 'static' || p.kind === 'vendor' || p.kind === 'beach' ? 'stand' : 'walk'; p.hp = 100; if (p.kind === 'static' || p.kind === 'vendor') { p.x = p.homeX; p.z = p.homeZ; } } } break; }
      }
      // если NPC застрял в геометрии — меняем маршрут/цель, а не стоим на месте
      if (p.kind !== 'static' && (p.stuckT ?? 0) > 2.2) this.unstick(p, ctx);
      // Купальщик действительно выплывает на берег и снова плывёт на обратном
      // пути; поза и сетевой снимок переключаются по глубине, а не по таймеру.
      if (p.kind === 'beach' && (p.state === 'walk' || p.state === 'leave' || p.state === 'swim') && this.L.river.depth(p.x, p.z) >= 0.55) {
        if (pose !== 'swim') p.phase += dt * 3;
        pose = 'swim';
      }
      if (moving && pose === 'walk') p.phase += dt * p.speed * 4.2;
      if (moving && pose === 'run') p.phase += dt * 11;
      if (moving && pose === 'guard') p.phase += dt * 7;
      if (visible) {
        p.char.root.position.set(p.x, pose === 'swim' && p.kind === 'beach' ? this.L.waterY : p.y + (p.kind === 'beach' && p.state === 'lie' ? 0.12 : 0), p.z);
        p.char.root.rotation.y = p.a;
        p.char.pose(pose, t + p.phase, ph >= 0 ? ph : p.phase, 0, mv);
      }
      p.lastPose = pose; p.lastPh = ph >= 0 ? ph : p.phase;
    }
  }
  /** застрял: разворачиваем, меняем сторону обхода и выбираем новую цель */
  private unstick(p: Ped, ctx: { px: number; pz: number; lightState: (node: number, ew: boolean) => string }) {
    p.stuckT = 0;
    p.steerSide = -(p.steerSide ?? (p.seed % 2 === 0 ? 1 : -1));
    p.steerT = 0; p.steerA = undefined;
    p.blockT = 0;
    if (p.kind === 'city') { this.nextCity(p, ctx); return; }
    if (p.kind === 'village' && p.lineA && p.lineB) {
      const toA = Math.hypot(p.tx - p.lineA.x, p.tz - p.lineA.z) < 1;
      p.tx = toA ? p.lineB.x : p.lineA.x; p.tz = toA ? p.lineB.z : p.lineA.z;
      p.state = 'walk'; return;
    }
    if (p.kind === 'park') { const t = this.parkTarget(p); p.tx = t.x; p.tz = t.z; p.state = 'walk'; return; }
    if (p.kind === 'beach') { this.resetBeachRoute(p); return; }
    const a = rng.next() * Math.PI * 2, r = 6 + rng.next() * 8;
    p.tx = ctx.px + Math.cos(a) * r; p.tz = ctx.pz + Math.sin(a) * r;
    p.state = 'walk';
  }
  private nextCity(p: Ped, ctx: { lightState: (node: number, ew: boolean) => string }) {
    // на углу: продолжить по кольцу или перейти улицу по зебре
    const c = p.corner;
    if (rng.chance(0.35)) {
      // переход: из угла c в соседний квартал
      const opts: { di: number; dj: number; nc: number; ew: boolean; node: [number, number] }[] = [];
      const i = p.bi, j = p.bj;
      // угол 0 (NW): на север (j-1, угол 3) — пересекаем дорогу вдоль X (движение EW); на запад (i-1, угол 1) — дорога вдоль Z
      if (c === 0) { opts.push({ di: 0, dj: -1, nc: 3, ew: true, node: [i, j] }, { di: -1, dj: 0, nc: 1, ew: false, node: [i, j] }); }
      if (c === 1) { opts.push({ di: 0, dj: -1, nc: 2, ew: true, node: [i + 1, j] }, { di: 1, dj: 0, nc: 0, ew: false, node: [i + 1, j] }); }
      if (c === 2) { opts.push({ di: 0, dj: 1, nc: 1, ew: true, node: [i + 1, j + 1] }, { di: 1, dj: 0, nc: 3, ew: false, node: [i + 1, j + 1] }); }
      if (c === 3) { opts.push({ di: 0, dj: 1, nc: 0, ew: true, node: [i, j + 1] }, { di: -1, dj: 0, nc: 2, ew: false, node: [i, j + 1] }); }
      const valid = opts.filter((o) => i + o.di >= 0 && i + o.di < N && j + o.dj >= 0 && j + o.dj < N);
      if (valid.length) {
        const o = rng.pick(valid);
        const nodeId = o.node[1] * (N + 1) + o.node[0];
        const node = this.L.nodes[nodeId];
        // пешеход идёт, когда для машин, пересекающих зебру, горит красный
        if (node.light) {
          const st = ctx.lightState(nodeId, o.ew);
          if (st !== 'red') { p.waitAxisEW = o.ew; p.crossNode = nodeId; p.timer = 1.5; return; }
        }
        p.waitAxisEW = null;
        p.bi = i + o.di; p.bj = j + o.dj; p.corner = o.nc;
        const tgt = corner(p.bi, p.bj, o.nc); p.tx = tgt.x; p.tz = tgt.z; p.crossing = true;
        return;
      }
    }
    p.corner = (c + 1) % 4;
    const nx = corner(p.bi, p.bj, p.corner); p.tx = nx.x; p.tz = nx.z;
    if (rng.chance(0.08)) { p.state = 'idle'; p.timer = 2 + rng.next() * 3; }
  }
  /** ближайшая цель для удара в секторе перед игроком */
  target(px: number, pz: number, a: number, range: number, cone: number): Ped | null {
    let best: Ped | null = null, bs = Infinity;
    for (const p of this.peds) {
      if (!p.active || p.state === 'gone' || p.state === 'down' || !p.char.root.visible) continue;
      const dx = p.x - px, dz = p.z - pz, d = Math.hypot(dx, dz);
      if (d > range) continue;
      const ad = Math.abs(angleDiff(a, Math.atan2(dx, dz)));
      if (ad > cone) continue;
      const score = d + ad * 1.5;
      if (score < bs) { bs = score; best = p; }
    }
    return best;
  }
  /** игрок начал атаку — бойцы рядом могут поставить блок */
  onPlayerAttack(px: number, pz: number) {
    for (const p of this.peds) if (p.state === 'fight' && p.atkT <= 0 && p.stagger <= 0 && Math.hypot(p.x - px, p.z - pz) < 2.2 && rng.chance(p.brave ? 0.35 : 0.2)) p.blockT = 0.45 + rng.next() * 0.25;
  }
  /** урон NPC; возвращает результат */
  damage(p: Ped, dmg: number, fx: number, fz: number, o: { heavy?: boolean; gun?: boolean; obstacles?: (x: number, z: number) => boolean; foe?: number } = {}): 'blocked' | 'hit' | 'knocked' | 'down' {
    if (p.state === 'down') return 'down';
    p.foe = o.foe;
    const dx = p.x - fx, dz = p.z - fz, l = Math.hypot(dx, dz) || 1;
    const facing = Math.abs(angleDiff(p.a, Math.atan2(-dx, -dz))) < 1.2;
    let res: 'blocked' | 'hit' | 'knocked' | 'down' = 'hit';
    if (!o.gun && p.blockT > 0 && facing) { dmg *= 0.2; res = 'blocked'; }
    p.hp -= dmg; p.hurtFlash = 0.2;
    // отброс
    const push = res === 'blocked' ? 0.15 : o.heavy ? 0.7 : 0.3;
    const nx = p.x + (dx / l) * push, nz = p.z + (dz / l) * push;
    if (!o.obstacles || !o.obstacles(nx, nz)) { p.x = nx; p.z = nz; }
    if (p.state === 'lie' || p.state === 'swim' || p.state === 'stand' || p.state === 'hands') p.y = p.kind === 'static' ? p.y : p.y;
    if (p.hp <= 0) { p.state = 'down'; p.timer = 20; p.atkT = 0; this.onDeath?.(p, o.foe === undefined); this.panic(p.x, p.z, o.gun ? 30 : 10, p); return 'down'; }
    if (res !== 'blocked') {
      p.atkT = 0; p.blockT = 0;
      if (o.heavy && (p.hp < 55 || rng.chance(0.35)) && p.state !== 'knocked') { p.state = 'knocked'; p.knockT = 2.4; res = 'knocked'; }
      else p.stagger = 0.35;
    }
    if (p.state !== 'knocked') {
      const fight = p.role === 'police' || (!o.gun && p.brave && p.role !== 'cashier' && p.role !== 'customer');
      if (p.state !== 'fight' || !fight) { p.state = fight ? 'fight' : 'flee'; p.timer = 8; p.attackCd = 0.5 + rng.next() * 0.4; }
    }
    this.panic(p.x, p.z, o.gun ? 30 : 10, p);
    return res;
  }
  /** на пешехода навели ствол: он пугается — бежит, а кассир/продавец поднимает руки */
  scareAt(ax: number, ay: number, az: number, dx: number, dy: number, dz: number, maxD: number): Ped | null {
    const hit = this.shoot(ax, ay, az, dx, dy, dz, maxD);
    if (!hit) return null;
    const p = hit.ped;
    if (!p.active || p.state === 'down' || p.state === 'knocked' || p.state === 'gone' || p.state === 'fight' || p.state === 'lie' || p.state === 'swim') return null;
    if (p.role === 'police') return null;             // полицейский не боится ствола
    if ((p.scareT ?? 0) > 0) return p;
    p.scareT = 1.6;
    if (p.kind === 'static' || p.kind === 'vendor' || p.role === 'cashier' || p.role === 'customer') {
      p.state = 'hands'; p.timer = 3.5 + Math.random() * 2;
    } else {
      p.state = 'flee'; p.timer = 5 + Math.random() * 4; p.foe = undefined;
    }
    this.panic(p.x, p.z, 12, p);
    return p;
  }
  /** паника свидетелей */
  panic(x: number, z: number, r: number, except?: Ped) {
    for (const o of this.peds) {
      if (o === except || !o.active || o.state === 'down' || o.state === 'knocked' || o.state === 'fight' || o.state === 'gone') continue;
      if (Math.hypot(o.x - x, o.z - z) > r) continue;
      if (r > 15 || !o.brave) { o.state = 'flee'; o.timer = 6 + rng.next() * 4; }
    }
  }
  /** луч выстрела: вертикальный цилиндр персонажа; head — попадание в голову */
  shoot(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxD: number, minD = 0): { ped: Ped; d: number; head: boolean } | null {
    let best: { ped: Ped; d: number; head: boolean } | null = null;
    for (const p of this.peds) {
      if (!p.active || p.state === 'gone' || !p.char.root.visible) continue;
      const lying = p.state === 'down' || p.state === 'lie' || (p.state === 'knocked' && p.knockT > 0.45);
      const h = lying ? 0.45 : p.state === 'swim' ? 0.6 : 1.8;
      const t = rayCylinder(ox, oy, oz, dx, dy, dz, p.x, p.y, p.z, lying ? 0.55 : 0.32, h);
      if (t === null || t < minD || t > maxD) continue;
      if (!best || t < best.d) best = { ped: p, d: t, head: !lying && oy + dy * t - p.y > 1.48 };
    }
    return best;
  }
  // ---------- синхронизация NPC по сети ----------
  /** снимок своих NPC для отправки: [uid, x, z, a, pose, phase, seed, kind] */
  snapshot(px: number, pz: number, r: number): number[][] {
    const out: number[][] = [];
    for (const p of this.peds) {
      if (p.kind === 'puppet' || p.kind === 'static' || p.state === 'gone' || !p.active) continue;
      const distance=Math.abs(p.x-px)+Math.abs(p.z-pz), anchor=p.kind==='beach' && p.state==='leave' ? p.beachRoute?.transferAnchor : undefined;
      // The previous owner's suppressed visitor can remain frozen at the
      // handover point while our adopted copy takes a step outside 200 m.
      // Publish a bounded 20 m edge margin only while that point is still in
      // our area. This is not a general enlargement of the ownership radius.
      const margin=anchor && Math.abs(anchor.x-px)+Math.abs(anchor.z-pz)<=r &&
        distance<=r+NPC_SIMULATION_RADIUS-NPC_OWNERSHIP_RADIUS;
      if (distance>r && !margin) continue;
      out.push([p.uid, Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, Math.round(p.a * 100) / 100, Math.max(0, POSE_CODES.indexOf(p.lastPose)), Math.round(p.lastPh * 100) / 100, p.seed, p.kind === 'beach' ? 2 : p.kind === 'vendor' ? 3 : 0]);
      if (out.length >= PED_SNAPSHOT_LIMIT) break;
    }
    return out;
  }
  /** Optional [local uid, appearance seed, lower-ID owner] handover hints. */
  snapshotBeachYields(px: number, pz: number, r: number): number[][] {
    if (this.dayBeach) return [];
    const out: number[][] = [];
    for (const {ped,to} of this.beachYields) {
      if (ped.kind!=='beach' || ped.state!=='leave' || ped.active || !this.peds.includes(ped) ||
          !Number.isSafeInteger(ped.uid) || ped.uid<0 || !Number.isSafeInteger(ped.seed) || ped.seed<0 || ped.seed>1_000_000 ||
          Math.abs(ped.x-px)+Math.abs(ped.z-pz)>r) continue;
      out.push([ped.uid,ped.seed,to]);
      if (out.length>=PED_SNAPSHOT_LIMIT) break;
    }
    return out;
  }
  private puppets = new Map<string, Ped>();
  /** применить снимок NPC другого игрока */
  applySnapshot(owner: number, list: number[][], hints?: unknown, recipientId?: number | null) {
    if (!Number.isSafeInteger(owner) || owner < 0) return;
    const now = performance.now(), seen = new Set<string>(), invalid = new Set<string>();
    this.expirePendingBeach(now);
    // An absent field means an old sender. An explicit (even malformed) field
    // is a complete list: only a matching uid, seed and recipient can justify
    // retaining an omitted source. Treat conflicting duplicate UIDs as invalid.
    const explicitHints=hints!==undefined, yields=new Map<number,{seed:number;to:number}|null>();
    if (Array.isArray(hints)) for (const entry of hints.slice(0,PED_SNAPSHOT_LIMIT)) {
      if (!Array.isArray(entry) || !Number.isSafeInteger(entry[0]) || entry[0]<0) continue;
      const [uid,seed,to]=entry;
      if (yields.has(uid)) { yields.set(uid,null); continue; }
      yields.set(uid,entry.length===3 && Number.isSafeInteger(seed) && seed>=0 && seed<=1_000_000 &&
        Number.isSafeInteger(to) && to>=0 && to<owner ? {seed,to} : null);
    }
    const yielded=(p:Ped) => {
      const hint=yields.get(p.uid);
      return !!hint && Number.isSafeInteger(recipientId) && hint.to===recipientId && hint.seed===p.seed;
    };
    // Cosmetic snapshots originate on another client; bound model creation and
    // reject malformed values before rendering or handing them to the AI.
    for (const r of list.slice(0,PED_SNAPSHOT_LIMIT)) {
      if (!Array.isArray(r) || !Number.isSafeInteger(r[0]) || r[0] < 0) continue;
      const [uid, x, z, rawAngle, pc, rawPhase, seed, kc] = r, key = owner + ':' + uid;
      if (r.length < 8 || !Number.isSafeInteger(seed) || seed < 0 || seed > 1_000_000 ||
          !Number.isSafeInteger(kc) || kc < 0 || kc > 3 || !Number.isSafeInteger(pc) || pc < 0 || pc >= POSE_CODES.length ||
          ![x,z,rawAngle,rawPhase].every(Number.isFinite) || Math.abs(x) > 1_000_000 || Math.abs(z) > 1_000_000) {
        // A malformed replacement is not evidence of a valid handover.
        invalid.add(key); seen.delete(key); this.beachSeenOutside.delete(key); this.dropPendingBeach(key); continue;
      }
      if (seen.has(key) || invalid.has(key)) continue;
      // angleDiff uses loops; a finite but enormous value must not freeze it.
      const a=Math.atan2(Math.sin(rawAngle),Math.cos(rawAngle));
      const ph=Math.abs(rawPhase) > 1_000_000 ? 0 : rawPhase;
      seen.add(key);
      let claim=this.beachClaims.get(key);
      if (claim && (now-claim.time>=3000 || (claim.missingAt!==undefined && now-claim.missingAt>=BEACH_HANDOVER_GRACE_MS))) {
        this.beachClaims.delete(key); claim=undefined;
      }
      // Hide only the transferred identity, briefly. A changed seed or kind
      // may be a genuinely different actor reusing this sender-local UID.
      if (claim && kc===2 && seed===claim.seed) { claim.x=x; claim.z=z; continue; }
      if (claim) this.beachClaims.delete(key);
      let p = this.puppets.get(key);
      const pending=this.beachPending.get(key);
      if (pending) {
        this.beachPending.delete(key);
        if (pending.source.seed===seed && kc===2 && (pc===POSE_CODES.indexOf('walk') || pc===POSE_CODES.indexOf('swim'))) {
          p=pending.source; this.puppets.set(key,p); this.peds.push(p); this.beachSeenOutside.set(key,pending.observed);
        } else pending.source.char.dispose();
      }
      if (!p || p.seed !== seed || (p.netKind !== undefined && p.netKind !== kc)) {
        if (p) { this.beachSeenOutside.delete(key); this.removePed(p); }
        p = this.make('puppet', randomLook(kc === 2, seed), seed);
        p.owner = owner; p.uid = uid; p.x = x; p.z = z; p.a = a; p.y = 0.15; p.role = kc === 3 ? 'vendor' : undefined;
        this.puppets.set(key, p);
      }
      p.tx2 = x; p.tz2 = z; p.ta = a; p.netPose = pc; p.netPh = ph; p.netKind=kc; p.netT = now;
    }
    // An updated sender can also withdraw a previous hint (e.g. the owner
    // changed again); do not keep a detached model until its timeout then.
    if (explicitHints) for (const [key,pending] of this.beachPending)
      if (pending.source.owner===owner && !yielded(pending.source)) this.dropPendingBeach(key);
    for (const [key, p] of this.puppets) if (p.owner === owner && !seen.has(key)) {
      const observed=this.beachSeenOutside.get(key), pose=p.netPose;
      this.puppets.delete(key); this.beachSeenOutside.delete(key);
      if (!invalid.has(key) && (!explicitHints || yielded(p)) && observed?.seed===p.seed &&
          observed.distance<=NPC_OWNERSHIP_RADIUS+BEACH_HANDOVER_EDGE_MARGIN &&
          p.netKind===2 && (pose===POSE_CODES.indexOf('walk') || pose===POSE_CODES.indexOf('swim')) &&
          now-(p.netT ?? 0)<BEACH_HANDOVER_FRESH_MS) {
        // Keep a small, invisible model cache for a possible next-frame
        // handover. Old senders omit hints, so their reason remains ambiguous;
        // updated senders must explicitly name this recipient and identity.
        p.active=false; p.char.root.visible=false;
        const index=this.peds.indexOf(p); if (index>=0) this.peds.splice(index,1);
        while (this.beachPending.size>=PED_SNAPSHOT_LIMIT) {
          const oldest=this.beachPending.keys().next().value;
          if (oldest===undefined) break;
          this.dropPendingBeach(oldest);
        }
        this.beachPending.set(key,{source:p,missingAt:now,observed});
      } else this.removePed(p);
    }
    for (const [key, claim] of this.beachClaims) if (key.startsWith(owner+':')) {
      if (invalid.has(key) || now-claim.time>=3000 || (claim.missingAt!==undefined && now-claim.missingAt>=BEACH_HANDOVER_GRACE_MS)) this.beachClaims.delete(key);
      // Allow a short in-flight replay after omission without hiding a reused
      // UID indefinitely. WebSockets normally preserve each sender's order.
      else if (!seen.has(key) && claim.missingAt===undefined) claim.missingAt=now;
    }
  }
  removeOwner(owner: number) {
    for (const [key, p] of this.puppets) if (p.owner === owner) { this.removePed(p); this.puppets.delete(key); this.beachSeenOutside.delete(key); }
    for (const [key, pending] of this.beachPending) if (pending.source.owner===owner) this.dropPendingBeach(key);
    for (const key of this.beachClaims.keys()) if (key.startsWith(owner+':')) this.beachClaims.delete(key);
  }
  clearPuppets() {
    for (const p of this.puppets.values()) this.removePed(p);
    this.puppets.clear(); this.beachSeenOutside.clear(); this.clearPendingBeach(); this.beachClaims.clear(); this.beachYields.length=0;
  }
  byUid(uid: number) { return this.peds.find((p) => p.uid === uid && p.kind !== 'puppet') ?? null; }
  private updatePuppet(p: Ped, dt: number, t: number, visible: boolean) {
    const k = Math.min(1, dt * 8);
    if (Math.hypot((p.tx2 ?? p.x) - p.x, (p.tz2 ?? p.z) - p.z) > 15) { p.x = p.tx2 ?? p.x; p.z = p.tz2 ?? p.z; }
    p.x += ((p.tx2 ?? p.x) - p.x) * k; p.z += ((p.tz2 ?? p.z) - p.z) * k; p.a += angleDiff(p.a, p.ta ?? p.a) * k;
    const pose = POSE_CODES[p.netPose ?? 0] ?? 'idle';
    if (pose === 'dead') { if (!p.dropped && p.hitByMe && performance.now() - p.hitByMe < 4000) { p.dropped = true; this.onDeath?.(p, true); } } else p.dropped = false;
    p.state = pose === 'dead' ? 'down' : pose === 'knock' ? 'knocked' : pose === 'lie' ? 'lie' : pose === 'swim' ? 'swim' : 'walk';
    p.knockT = pose === 'knock' ? 1 : 0;
    const legs = pose === 'walk' || pose === 'run' || pose === 'guard';
    if (legs) p.phase += dt * (pose === 'run' ? 11 : 6);
    if (visible) {
      p.char.root.position.set(p.x, pose === 'swim' ? this.L.waterY : p.y + (pose === 'lie' ? 0.12 : 0), p.z); p.char.root.rotation.y = p.a;
      p.char.pose(pose, t, legs ? p.phase : p.netPh ?? 0, 0, pose === 'guard' ? 1 : 0);
    }
  }
  clearStatic() { for (const p of [...this.peds]) if (p.kind === 'static') this.removePed(p); }
  dispose() {
    for (const p of this.peds) p.char.dispose();
    this.peds = []; this.puppets.clear(); this.beachSeenOutside.clear(); this.clearPendingBeach(); this.beachClaims.clear(); this.beachYields.length=0; this.group.parent?.remove(this.group);
  }
}
