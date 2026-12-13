import * as THREE from 'three';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { FontLoader, type FontData } from 'three/examples/jsm/loaders/FontLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import droidSansBold from 'three/examples/fonts/droid/droid_sans_bold.typeface.json';
import { Batcher, M, T } from './geom';
import { mat } from './textures';
import type { Building, Kiosk } from './worldgen';

// Droid Sans Bold, Copyright (C) 2008 The Android Open Source Project,
// Apache-2.0. The font and its notices are shipped with Three.js; see
// docs/licenses/droid-font-NOTICE.txt. Unlike a textured plaque, each glyph
// below has real front, back and side geometry, including Cyrillic letters.
const font = new FontLoader().parse(droidSansBold as unknown as FontData);
const privateOutbuildings = new Set(['house', 'vhouse', 'garage', 'greenhouse', 'banya', 'barn', 'coop', 'livestock', 'vguntruck']);

/** Public/commercial buildings and named residential complexes, not generic homes. */
export function roofSignLabel(b: Building): string | null {
  if (b.removed || !b.name.trim() || privateOutbuildings.has(b.kind)) return null;
  if (b.kind === 'apartment' && !/^ЖК(?:\s|$)/iu.test(b.name)) return null;
  if (b.kind === 'farm' && /^Дом(?:\s|$)/iu.test(b.name)) return null;
  return b.name.trim().toLocaleUpperCase('ru-RU');
}

/** Keep the important, unique names, but avoid a sign on every identical
 * residential block or office tower. Selection is stable for a given layout. */
export function selectBuildingSigns(buildings: Building[]): Set<number> {
  const selected = new Set<number>();
  const previous = new Map<string, Building[]>();
  for (const b of buildings) {
    const label = roofSignLabel(b);
    if (!label) continue;
    // Numbered buildings in one complex share its name; do not repeat it on
    // every tower. All ordinary, unnamed homes remain untouched.
    const key = `${b.kind}:${label.replace(/\s*·\s*ДОМ\s+\d+$/u, '')}`;
    const spacing = b.kind === 'apartment' ? 135 : b.kind === 'tower' ? 150 : b.kind === 'warehouse' ? 90 : 45;
    const same = previous.get(key) ?? [];
    if (same.some(other => Math.hypot(other.x - b.x, other.z - b.z) < spacing)) continue;
    same.push(b); previous.set(key, same); selected.add(b.id);
  }
  return selected;
}

/** High buildings carry their remaining letters on the entrance-facing wall. */
export function wallSign(b: Building): boolean { return b.h >= 20; }

/** Reserved facade band used both by letters and balcony placement. */
export function wallSignBand(b: Building): { bottom: number; top: number } {
  const frontWidth = Math.abs(Math.cos(b.door.a)) > 0.5 ? b.w : b.d;
  const height = Math.max(1, Math.min(2.5, b.h * 0.13, frontWidth * 0.22));
  return { bottom: b.h - height - 1, top: b.h - 1 };
}

type LetterGeometry = { geometry: THREE.BufferGeometry; width: number; height: number; depth: number };
type SignKind = 'building' | 'kiosk';
type SignInstance = { matrix: THREE.Matrix4; color: THREE.Color; id: number; kind: SignKind; label: string };
type SignPlacement = {
  label: string; id: number; kind: SignKind; color: string;
  x: number; z: number; angle: number; base: number; maxWidth: number; maxHeight: number;
};

/** Use a balanced two-line label only when it makes long names more legible. */
function splitLabel(label: string): string[] | null {
  const words = label.split(/\s+/);
  if (words.length < 2) return null;
  let result: string[] | null = null, best = Infinity;
  for (let i = 1; i < words.length; i++) {
    if (words[i] === '·' || words[i - 1] === '·') continue;
    const first = words.slice(0, i).join(' '), second = words.slice(i).join(' ');
    const score = Math.max(first.length, second.length) + Math.abs(first.length - second.length) * 0.15;
    if (score < best) { best = score; result = [first, second]; }
  }
  return result;
}

function createLetters(lines: string[]): LetterGeometry {
  const parts = lines.map((line, i) => {
    const g = new TextGeometry(line, { font, size: 1, depth: 0.15, curveSegments: 3, bevelEnabled: false });
    g.computeBoundingBox();
    const box = g.boundingBox!;
    // Centre each line independently; the text extrusion is centred in depth.
    g.translate(-(box.min.x + box.max.x) / 2, (lines.length - i - 1) * 1.15, -0.075);
    return g;
  });
  const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts)!;
  if (parts.length > 1) parts.forEach(g => g.dispose());
  geometry.computeBoundingBox();
  geometry.translate(0, -geometry.boundingBox!.min.y, 0);
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  return { geometry, width: size.x, height: size.y, depth: size.z };
}

function letterColor(kind: Building['kind']): string {
  if (kind === 'cityhall' || kind === 'vadmin') return '#f4cf78';
  if (kind === 'police') return '#a6d9ff';
  if (kind === 'hospital') return '#fff3ed';
  if (kind === 'bank') return '#adf3d1';
  return '#f5f7fa';
}

/**
 * Collect text instances by chunk and label. Repeated buildings share one
 * extruded geometry rather than copying hundreds of glyph meshes, while the
 * chunks retain the world's normal distance/frustum culling.
 */
export class RoofSigns {
  private geometries = new Map<string, LetterGeometry>();
  private chunks = new Map<string, Map<string, SignInstance[]>>();
  constructor(private selected: ReadonlySet<number>) {}

  private letters(lines: string[]): LetterGeometry {
    const key = lines.join('\n');
    let found = this.geometries.get(key);
    if (!found) { found = createLetters(lines); this.geometries.set(key, found); }
    return found;
  }

  private placeLetters(p: SignPlacement, chunk: string): number {
    const single = this.letters([p.label]);
    let selected = single, key = p.label;
    let scale = Math.min(p.maxWidth / single.width, p.maxHeight / single.height);
    const split = splitLabel(p.label);
    if (split) {
      const two = this.letters(split);
      const twoScale = Math.min(p.maxWidth / two.width, p.maxHeight / two.height);
      if (twoScale > scale * 1.08) { selected = two; key = split.join('\n'); scale = twoScale; }
    }
    const matrix = M(p.x, p.base, p.z, p.angle, scale, scale, scale).clone();
    let group = this.chunks.get(chunk);
    if (!group) { group = new Map(); this.chunks.set(chunk, group); }
    const instances = group.get(key) ?? [];
    instances.push({ matrix, color: new THREE.Color(p.color), id: p.id, kind: p.kind, label: p.label });
    group.set(key, instances);
    return selected.width * scale;
  }

  private supports(batch: Batcher, x: number, z: number, angle: number, base: number, width: number,
    roofHeight: (x: number, z: number) => number): void {
    // Slender rail and feet hold individual letters up; there is no flat signboard.
    batch.add('c:#475569', T.box, M(x, base - 0.075, z, angle, width + 0.3, 0.12, 0.15));
    for (const side of [-1, 1]) {
      const shift = side * width * 0.38;
      const px = x + Math.cos(angle) * shift, pz = z - Math.sin(angle) * shift;
      const roof = roofHeight(px, pz);
      const height = Math.max(0.12, base - 0.12 - roof);
      batch.box('c:#475569', px, roof, pz, 0.13, height, 0.13);
    }
  }

  add(bd: Building, batch: Batcher, chunk: string): void {
    const label = roofSignLabel(bd);
    if (!label || !this.selected.has(bd.id)) return;
    const a = bd.door.a, ox = Math.sin(a), oz = Math.cos(a);
    const frontAlongX = Math.abs(oz) > 0.5;
    const frontWidth = frontAlongX ? bd.w : bd.d;
    const frontDepth = frontAlongX ? bd.d : bd.w;
    const onWall = wallSign(bd);
    const band = wallSignBand(bd);
    const maxHeight = onWall ? band.top - band.bottom : Math.max(1, Math.min(3.2, bd.h * 0.13, frontWidth * 0.22));
    // High rises: real extruded letters on the front wall, below the roofline.
    // Low buildings: retain the existing supported roof signs.
    const offset = onWall ? frontDepth / 2 + 0.32 : bd.roof === 'flat' ? Math.max(0, frontDepth / 2 - 0.25) : 0;
    const x = bd.x + ox * offset, z = bd.z + oz * offset;
    const base = onWall ? band.bottom : bd.h + (bd.roof === 'flat' ? 1.25 : 0.25);
    const width = this.placeLetters({ label, id: bd.id, kind: 'building', color: letterColor(bd.kind), x, z, angle: a, base,
      maxWidth: Math.max(0.6, frontWidth - 0.8), maxHeight }, chunk);
    if (!onWall) this.supports(batch, x, z, a, base, width, (px, pz) => {
      if (bd.roof !== 'gable') return bd.h + 0.34;
      const cross = bd.w >= bd.d ? Math.abs(pz - bd.z) / (bd.d / 2) : Math.abs(px - bd.x) / (bd.w / 2);
      return bd.h * (1 - 0.38 * Math.min(1, cross));
    });
  }

  /** Kiosks are shops too, although the world stores them as props, not buildings. */
  addKiosk(k: Kiosk, name: string, batch: Batcher, chunk: string): void {
    const label = name.trim().toLocaleUpperCase('ru-RU');
    if (!label) return;
    const a = k.a, x = k.x + Math.sin(a) * 0.9, z = k.z + Math.cos(a) * 0.9, base = 3.04;
    const width = this.placeLetters({ label, id: k.id, kind: 'kiosk', color: '#f5f7fa', x, z, angle: a, base,
      maxWidth: 2.55, maxHeight: 0.78 }, chunk);
    this.supports(batch, x, z, a, base, width, () => 2.725);
  }

  attach(chunk: string, parent: THREE.Group): void {
    const group = this.chunks.get(chunk);
    if (!group) return;
    for (const [key, instances] of group) {
      const geometry = this.geometries.get(key)!.geometry;
      const mesh = new THREE.InstancedMesh(geometry, mat('roofLetters'), instances.length);
      mesh.name = 'roof-sign ' + key.replace(/\n/g, ' / ');
      mesh.userData.roofSignIds = instances.map(v => v.id);
      mesh.userData.roofSignKinds = instances.map(v => v.kind);
      mesh.userData.roofSignLabel = instances[0].label;
      instances.forEach((v, i) => { mesh.setMatrixAt(i, v.matrix); mesh.setColorAt(i, v.color); });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      parent.add(mesh);
    }
    this.chunks.delete(chunk);
  }
}
