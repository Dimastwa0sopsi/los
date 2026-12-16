import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { HAIR_STYLES } from './data';

// The original game's recognizable block silhouettes and lengths are kept.
// A very small bevel, cleaner joins and a few restrained details soften the
// edges without replacing the hairstyles with a different, strand-heavy style.
// One shared geometry/draw call per style also keeps crowds inexpensive.
type Piece = 'block' | 'round';
const pieces: Record<Piece, THREE.BufferGeometry> = {
  block: new RoundedBoxGeometry(1, 1, 1, 1, .07),
  round: new THREE.SphereGeometry(.5, 10, 8).toNonIndexed(),
};
class HairBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private colors: number[] = [];
  add(kind: Piece, w: number, h: number, d: number, x: number, y: number, z: number, rz = 0, shade = 1) {
    const geometry = pieces[kind], p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rz)), new THREE.Vector3(w, h, d));
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix), v = new THREE.Vector3(), normal = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix); normal.fromBufferAttribute(n, i).applyMatrix3(normalMatrix).normalize();
      this.positions.push(v.x, v.y, v.z); this.normals.push(normal.x, normal.y, normal.z);
      this.uvs.push(uv.getX(i), uv.getY(i)); this.colors.push(shade, shade, shade);
    }
  }
  build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeBoundingBox(); geometry.computeBoundingSphere(); return geometry;
  }
}
const cache = new Map<string, THREE.BufferGeometry>();
const supportedStyles = new Set(HAIR_STYLES.map(style => style.id));
function styleGeometry(style: string): THREE.BufferGeometry | null {
  if (style === 'bald') return null;
  // Unknown IDs in older saves/network packets reuse one bounded fallback.
  if (!supportedStyles.has(style)) style = 'short';
  const cached = cache.get(style); if (cached) return cached;
  const b = new HairBuilder();
  const cap = () => {
    b.add('block', .25, .075, .26, 0, .275, 0);
    b.add('block', .24, .13, .05, 0, .20, -.115, 0, .95);
  };
  const fringe = (width = .23, x = 0) => b.add('block', width, .045, .035, x, .255, .118);
  const sides = (length: number, y: number) => {
    for (const side of [-1, 1]) b.add('block', .045, length, .19, side * .128, y, -.005, 0, .97);
  };
  const back = (width: number, length: number, y: number, z = -.13) => {
    b.add('block', width, length, .07, 0, y, z, 0, .96);
    // Fine inset-looking lines on the back rather than separate protruding locks.
    for (const x of [-width * .24, width * .24]) b.add('block', .004, length * .8, .0015, x, y, z - .0358, 0, .91);
  };
  switch (style) {
    case 'buzz':
      b.add('block', .23, .04, .24, 0, .265, 0); break;
    case 'short':
      b.add('block', .24, .07, .25, 0, .27, 0);
      b.add('block', .24, .14, .05, 0, .20, -.11, 0, .95);
      for (const side of [-1, 1]) b.add('block', .018, .08, .16, side * .115, .22, -.025, 0, .97);
      break;
    case 'side':
      b.add('block', .25, .08, .26, .01, .275, 0);
      b.add('block', .06, .12, .24, .10, .23, .01);
      b.add('block', .24, .16, .05, 0, .19, -.11, 0, .95);
      break;
    case 'mohawk':
      b.add('block', .06, .16, .26, 0, .33, 0); break;
    case 'long':
      cap(); back(.27, .66, -.04, -.125); sides(.46, .06); break;
    case 'verylong':
      cap(); back(.28, .95, -.18); sides(.62, -.02); break;
    case 'rocker':
      cap(); fringe(.20, .02); back(.26, .42, .08, -.12); sides(.32, .12); break;
    case 'manbun':
      cap(); b.add('round', .13, .12, .13, 0, .27, -.14);
      b.add('block', .07, .025, .045, 0, .25, -.115, 0, .8); break;
    case 'mullet':
      b.add('block', .24, .08, .25, 0, .275, 0); back(.25, .48, .02, -.12); break;
    case 'dreads':
      cap();
      for (let i = 0; i < 9; i++) {
        const a = (i / 8) * Math.PI - Math.PI / 2, len = .5 + (i % 3) * .08;
        b.add('block', .043, len, .045, Math.sin(a) * .12, .20 - len / 2, -.10 - Math.cos(a) * .03, 0, .94 + (i % 3) * .025);
      }
      break;
    case 'bob':
      b.add('block', .26, .08, .27, 0, .275, 0);
      back(.27, .26, .13, -.115); sides(.26, .13); break;
    case 'ponytail':
      cap(); b.add('block', .075, .50, .075, 0, -.03, -.17);
      b.add('round', .10, .10, .10, 0, .18, -.15);
      b.add('block', .082, .022, .082, 0, .17, -.17, 0, .72); break;
    case 'bun':
      cap(); b.add('block', .12, .10, .12, 0, .32, -.08);
      b.add('block', .085, .012, .125, 0, .31, -.08, 0, .9); break;
    case 'wavy':
      b.add('block', .255, .08, .265, 0, .275, 0);
      b.add('round', .30, .72, .14, 0, -.04, -.11, 0, .96);
      for (const side of [-1, 1]) b.add('round', .10, .60, .22, side * .12, 0, -.02, 0, .98);
      fringe(.20, .02); break;
    case 'pigtails':
      cap();
      for (const side of [-1, 1]) {
        b.add('round', .08, .08, .08, side * .13, .20, -.05);
        b.add('block', .065, .48, .065, side * .16, -.06, -.06, side * .035);
        b.add('block', .075, .018, .075, side * .14, .17, -.055, 0, .72);
      }
      break;
    case 'pixie':
      b.add('block', .245, .075, .255, 0, .27, 0);
      fringe(.16, .04); b.add('block', .245, .12, .05, 0, .20, -.11, 0, .95); break;
    case 'braid':
      cap();
      // Alternate short, overlapping angular segments rather than a row of balls.
      for (let i = 0; i < 9; i++) {
        const side = i % 2 ? -1 : 1;
        b.add('block', .07, .09, .06, side * .012, .16 - i * .064, -.16 - i * .006, side * .35, .92 + (i % 2) * .06);
      }
      b.add('block', .07, .02, .065, 0, -.395, -.213, 0, .72);
      b.add('block', .075, .075, .065, 0, -.43, -.215); break;
  }
  const geometry = b.build(); cache.set(style, geometry); return geometry;
}

/** Geometry is immutable/shared; each character owns only its group and mesh. */
export function makeHair(style: string, material: THREE.Material) {
  const geometry = styleGeometry(style); if (!geometry) return null;
  const group = new THREE.Group(); group.name = 'character-hair';
  const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = true; mesh.userData.characterHair = true; mesh.userData.hairStyle = style;
  group.add(mesh);
  return { group, top: geometry.boundingBox!.max.y };
}
