// Модель персонажа: лицо, причёски, одежда, позы
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { type Look, DRESSES, LONG_SLEEVE_TOPS } from './data';
import { mat, getTex } from './textures';
import { makeHair } from './characterHair';

const UB = new THREE.BoxGeometry(1, 1, 1);
const FACE = new THREE.PlaneGeometry(1, 1);
const faceMats = new Map<string, THREE.Material>();
function faceMat(L: Look) {
  // Old saves can still contain the retired face-detail fields. Do not use
  // them in the key or drawing: the same simple face is used everywhere.
  const k = ['face', L.gender, L.skin, L.eyes ?? '#3b6ea5', 'straight', '#3a2a1a', 'straight', 'full', '',
    'oval', 'almond', L.gender === 'f' ? 'soft' : 'none', 'none', L.gender === 'f' ? 'soft' : 'flat'].join('_');
  let m = faceMats.get(k);
  if (!m) { m = new THREE.MeshLambertMaterial({ map: getTex(k) }); faceMats.set(k, m); }
  return m;
}
let losCapMat: THREE.Material | undefined;
function capLogo(): THREE.Material {
  if (losCapMat) return losCapMat;
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 64;
  const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#182230'; ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#facc15'; ctx.font = 'bold 35px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('LOS GOROD', 128, 32);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
  return losCapMat = new THREE.MeshLambertMaterial({ map: tex });
}
let lgLogoMaterial: THREE.Material | undefined;
function lgShirtLogo(): THREE.Material {
  if (lgLogoMaterial) return lgLogoMaterial;
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 128;
  const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#101014'; ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 95px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('LG', 128, 68);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return lgLogoMaterial = new THREE.MeshLambertMaterial({ map: texture });
}
const SPH = new THREE.SphereGeometry(1, 10, 8);
// Lightweight shared garment meshes. They fit the game's deliberately angular
// body rather than placing spherical objects on top of it. The small raised
// centre gives each cup shape while keeping its edges on the chest surface.
function swimPanel(points: readonly (readonly [number, number, number])[], indices: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap(([x,y]) => [(x + .2) / .4, (y + .1) / .6]), 2));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}
const SWIM_CUPS = ([-1, 1] as const).map(side => {
  const points: [number,number,number][] = [
    [.01,.32,.119],[.17,.32,.119],[.165,.36,.117],[.142,.435,.115],
    [.111,.43,.118],[.046,.385,.118],[.09,.365,.143],
  ].map(([x,y,z]) => [x * side,y,z]);
  const triangles = [0,1,6,1,2,6,2,3,6,3,4,6,4,5,6,5,0,6];
  // A reflection changes the winding; keep both cups front-facing after the
  // character's meshes are merged for rendering and animated as one torso.
  if (side < 0) for (let i=0;i<triangles.length;i+=3) [triangles[i+1],triangles[i+2]]=[triangles[i+2],triangles[i+1]];
  return swimPanel(points,triangles);
});
const SWIM_BOTTOM = swimPanel([
  [-.155,.04,.113],[-.055,-.075,.113],[.055,-.075,.113],[.155,.04,.113],
], [0,1,2,0,2,3]);
function sp(parent: THREE.Object3D, color: string, rx: number, ry: number, rz: number, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(SPH, color.startsWith('@') ? specialMat(color) : mat('c:' + color)); m.scale.set(rx, ry, rz); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
const specialMats = new Map<string, THREE.Material>();
function stripeTex(colors: string[], vertical = false, stars = false) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d')!;
  if (stars) { g.fillStyle = '#0b0530'; g.fillRect(0, 0, 64, 64); const gr = g.createRadialGradient(20, 24, 2, 32, 32, 44); gr.addColorStop(0, 'rgba(168,85,247,0.9)'); gr.addColorStop(0.5, 'rgba(59,130,246,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); g.fillStyle = '#fff'; for (let i = 0; i < 40; i++) g.fillRect((i * 37) % 64, (i * 53) % 64, 1 + (i % 7 === 0 ? 1 : 0), 1 + (i % 7 === 0 ? 1 : 0)); }
  else { const n = colors.length; colors.forEach((col, i) => { g.fillStyle = col; if (vertical) g.fillRect(0, (i * 64) / n, 64, 64 / n + 1); else g.fillRect((i * 64) / n, 0, 64 / n + 1, 64); }); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
/** особые «лимитированные» материалы: @rainbow @gold @neon @galaxy @chrome @fire */
export function specialMat(key: string): THREE.Material {
  let m = specialMats.get(key); if (m) return m;
  switch (key) {
    case '@rainbow': m = new THREE.MeshLambertMaterial({ map: stripeTex(['#ff0040', '#ff8c00', '#ffe600', '#22e05a', '#00b4ff', '#8a2be2'], true), emissive: 0x555555, emissiveMap: stripeTex(['#ff0040', '#ff8c00', '#ffe600', '#22e05a', '#00b4ff', '#8a2be2'], true) }); break;
    case '@lgshirt': m = new THREE.MeshLambertMaterial({ color: 0x101014 }); break;
    case '@pinkslippers': m = new THREE.MeshLambertMaterial({ color: 0xf472b6 }); break;
    case '@fire': m = new THREE.MeshLambertMaterial({ map: stripeTex(['#ffe259', '#ffa751', '#ff512f', '#dd2476'], true), emissive: 0x551100 }); break;
    case '@galaxy': m = new THREE.MeshLambertMaterial({ map: stripeTex([], false, true), emissive: 0x1a0b40 }); break;
    case '@gold': m = new THREE.MeshStandardMaterial({ color: 0xffc83d, metalness: 1, roughness: 0.22 }); break;
    case '@chrome': m = new THREE.MeshStandardMaterial({ color: 0xf2f4f7, metalness: 1, roughness: 0.08 }); break;
    case '@neon': m = new THREE.MeshBasicMaterial({ color: 0x39ff14 }); break;
    default: m = mat('c:#ff00ff');
  }
  m.userData.special = true; specialMats.set(key, m); return m;
}
const hairMats = new Map<string,THREE.Material>();
function hairMat(color:string):THREE.Material {
  if (color === '@gold') {
    // Fully metallic objects need an environment map, which the game does not
    // provide. Keep the clothing material unchanged and give golden hair a
    // diffuse component so it actually looks gold under the game's lights.
    let m=hairMats.get(color);
    if (!m) {
      const gold=(specialMat(color) as THREE.MeshStandardMaterial).clone();
      gold.metalness=.35; gold.roughness=.35; gold.vertexColors=true;
      hairMats.set(color,m=gold);
    }
    return m;
  }
  if(color.startsWith('@')) return specialMat(color);
  let m=hairMats.get(color);
  if(!m){m=new THREE.MeshLambertMaterial({color,vertexColors:true});hairMats.set(color,m);}
  return m;
}
function bx(parent: THREE.Object3D, color: string, w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0) {
  const m = new THREE.Mesh(UB, color.startsWith('@') ? specialMat(color) : mat('c:' + color));
  m.scale.set(w, h, d); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true;
  parent.add(m); return m;
}
type ClothingPart = 'top' | 'bottom';
function clothing<T extends THREE.Mesh>(mesh: T, part: ClothingPart): T { mesh.userData.clothingPart = part; return mesh; }
function swimMesh(parent:THREE.Object3D,geometry:THREE.BufferGeometry,color:string,part:ClothingPart) {
  const mesh=clothing(new THREE.Mesh(geometry,color.startsWith('@') ? specialMat(color) : mat('c:'+color)),part);
  mesh.castShadow=true;parent.add(mesh);return mesh;
}
function swimStrap(parent:THREE.Object3D,color:string,from:THREE.Vector3,to:THREE.Vector3,width:number,part:ClothingPart) {
  const delta=to.clone().sub(from), mid=from.clone().add(to).multiplyScalar(.5);
  const mesh=clothing(bx(parent,color,width,delta.length(),.006,mid.x,mid.y,mid.z),part);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());return mesh;
}
function swimTrim(color:string):string {
  // A subtle contrasting seam remains readable on dark and very light fabrics.
  if (!/^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(color)) return '#fff1dc';
  const c=new THREE.Color(color), light=.2126*c.r+.7152*c.g+.0722*c.b;
  return '#'+c.lerp(new THREE.Color(light>.6 ? '#475569' : '#fff5fa'),light>.6 ? .3 : .48).getHexString();
}
const VC_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const wetMaterials = new WeakMap<THREE.Material, THREE.Material>();
function wetMaterial(dry: THREE.Material): THREE.Material {
  let wet = wetMaterials.get(dry);
  if (wet) return wet;
  const m = dry as THREE.MeshLambertMaterial;
  // A broad, cool highlight stays visible on the game's flat-shaded clothes
  // even when the noon sun is high; a very narrow mirror highlight disappeared
  // almost everywhere. Wet fabric is also a little darker than dry fabric.
  const wetColor = (m.color ?? new THREE.Color(0xffffff)).clone().multiplyScalar(0.82);
  wet = new THREE.MeshPhongMaterial({ color: wetColor, map: m.map ?? null,
    vertexColors: m.vertexColors, side: m.side, transparent: m.transparent, opacity: m.opacity,
    depthWrite: m.depthWrite, shininess: 12, specular: 0xb9dbe5 });
  wet.userData.wetClothing = true;
  wetMaterials.set(dry, wet);
  return wet;
}
/** Merge skin and each clothing part separately so only fabric can become glossy. */
function mergeChildren(g: THREE.Object3D, keep: THREE.Object3D[]) {
  const eligible = g.children.filter((c) => (c as THREE.Mesh).isMesh && !keep.includes(c) && !((c as THREE.Mesh).material as THREE.MeshLambertMaterial).map && !((c as THREE.Mesh).material as THREE.Material).userData?.special) as THREE.Mesh[];
  for (const part of [undefined, 'top', 'bottom'] as const) {
    const ms = eligible.filter(m => m.userData.clothingPart === part);
    if (ms.length < 2) continue;
    const pos: number[] = [], nor: number[] = [], col: number[] = [];
    const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (const m of ms) {
      m.updateMatrix(); nm.getNormalMatrix(m.matrix);
      const c = ((m.material as THREE.MeshLambertMaterial).color ?? new THREE.Color(1, 1, 1));
      const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
      const P = geo.getAttribute('position'), N = geo.getAttribute('normal');
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m.matrix); n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); }
      if (geo !== m.geometry) geo.dispose();
      g.remove(m);
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    bg.computeBoundingSphere();
    const mesh = new THREE.Mesh(bg, VC_MAT); mesh.castShadow = true; mesh.userData.merged = true;
    if (part) mesh.userData.clothingPart = part;
    g.add(mesh);
  }
}
// Shared shapes for accessories: small bevels and tapered ears/feathers fit
// the original angular character rather than using large rectangular slabs.
function accessoryShape(kind: 'ear' | 'feather') {
  const shape = new THREE.Shape();
  if (kind === 'ear') {
    shape.moveTo(-.5, -.5); shape.lineTo(.5, -.5); shape.lineTo(0, .5); shape.closePath();
  } else {
    shape.moveTo(-.5, -.5); shape.lineTo(.5, -.5); shape.lineTo(.46, .20);
    shape.quadraticCurveTo(.38, .48, 0, .5); shape.quadraticCurveTo(-.38, .48, -.46, .20); shape.closePath();
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 3 });
  g.translate(0, 0, -.5); return g;
}
const EAR = accessoryShape('ear'), FEATHER = accessoryShape('feather');
const SOFT_ACCESSORY = new RoundedBoxGeometry(1, 1, 1, 1, .12);
const HALO = new THREE.TorusGeometry(.13, .011, 6, 28);
const HALO_MAT = new THREE.MeshBasicMaterial({ color: '#fff0ae' });
HALO_MAT.userData.special = true;
const PHONE_BAND = new THREE.TorusGeometry(1, .07, 6, 20, Math.PI);
function accessoryMesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, color: string,
  w: number, h: number, d: number, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(geometry, color.startsWith('@') ? specialMat(color) : mat('c:' + color));
  mesh.scale.set(w, h, d); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); return mesh;
}
function addWings(torso: THREE.Group) {
  const wings = new THREE.Group(); wings.name = 'character-wings'; torso.add(wings);
  for (const side of [-1, 1]) {
    // A continuous upper wing with overlapping, rounded feather tips below it.
    // The old model was five isolated rectangular bars.
    for (let i = 0; i < 5; i++) {
      const length = [.25, .29, .32, .30, .25][i];
      const feather = accessoryMesh(wings, FEATHER, i % 2 ? '#e8eefb' : '#f9fbff', .105, length, .036,
        side * (.18 + i * .07), .31 + i * .015, -.17 - i * .001);
      feather.rotation.z = Math.PI + side * .35;
    }
    const shoulder = accessoryMesh(wings, SOFT_ACCESSORY, '#f9fbff', .36, .105, .05, side * .29, .42, -.155);
    shoulder.rotation.z = side * .12;
  }
  mergeChildren(wings, []);
}
function addMask(head: THREE.Group) {
  const mask = new THREE.Group(); mask.name = 'character-mask'; head.add(mask);
  accessoryMesh(mask, SOFT_ACCESSORY, '#26313d', .23, .09, .026, 0, .075, .13);
  bx(mask, '#64748b', .19, .004, .004, 0, .075, .145);
  for (const side of [-1, 1]) bx(mask, '#26313d', .016, .025, .17, side * .111, .085, .025);
  mergeChildren(mask, []);
}
function addHeadAccessory(head: THREE.Group, id: string | undefined, hairTop: number) {
  if (!id || !['cat_ears', 'crown', 'halo', 'cap', 'los_cap', 'phones'].includes(id)) return;
  const g = new THREE.Group(); g.name = 'character-accessory'; g.userData.accessory = id; head.add(g);
  const top = Math.max(.255, hairTop);
  switch (id) {
    case 'cat_ears':
      bx(g, '#252c38', .27, .015, .052, 0, top + .005, 0);
      for (const side of [-1, 1]) {
        accessoryMesh(g, EAR, '#252c38', .09, .105, .03, side * .09, top + .067, .005);
        accessoryMesh(g, EAR, '#f5a6c7', .052, .066, .004, side * .09, top + .069, .022);
        sp(g, '#e9b83f', .012, .012, .012, side * .12, top - .006, .018);
      }
      break;
    case 'crown':
      bx(g, '#e7ae30', .24, .035, .025, 0, top + .018, .115);
      bx(g, '#e7ae30', .24, .035, .025, 0, top + .018, -.115);
      for (const side of [-1, 1]) bx(g, '#e7ae30', .025, .035, .21, side * .108, top + .018, 0);
      for (const x of [-.085, 0, .085]) accessoryMesh(g, EAR, '#f1bd43', .065, .07, .024, x, top + .069, .115);
      bx(g, '#d83c4b', .028, .025, .006, 0, top + .018, .131);
      break;
    case 'halo': {
      const halo = new THREE.Mesh(HALO, HALO_MAT); halo.rotation.x = Math.PI / 2; halo.position.y = top + .145; g.add(halo); break;
    }
    case 'cap': case 'los_cap': {
      accessoryMesh(g, SOFT_ACCESSORY, '#182230', .26, .10, .265, 0, top + .025, 0);
      accessoryMesh(g, SOFT_ACCESSORY, '#182230', .23, .018, .14, 0, top + .003, .175);
      if (id === 'los_cap') {
        // Lift the lettering above the projecting brim so it stays legible
        // from the normal player camera, not just a high-angle view.
        const logo = new THREE.Mesh(FACE, capLogo()); logo.scale.set(.17, .032, 1); logo.position.set(0, top + .049, .1335); g.add(logo);
      } else bx(g, '#8b70f8', .065, .025, .004, 0, top + .049, .134);
      break;
    }
    case 'phones': {
      const band = accessoryMesh(g, PHONE_BAND, '#202b3a', .154, top - .145 + .012, .055, 0, .145, 0);
      band.rotation.z = 0;
      for (const side of [-1, 1]) {
        accessoryMesh(g, SOFT_ACCESSORY, '#202b3a', .045, .092, .105, side * .153, .145, 0);
        bx(g, '@neon', .032, .060, .006, side * .153, .145, .055);
      }
      break;
    }
  }
  mergeChildren(g, []);
}
const clampN = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export type Pose = 'idle' | 'walk' | 'run' | 'drive' | 'ride' | 'passenger' | 'punch' | 'lie' | 'carry' | 'smoke' | 'shoot' | 'swim' | 'sitbench' | 'sitpc' | 'handshake' | 'dead' | 'fall'
  | 'dance1' | 'dance2' | 'dance3' | 'dance4' | 'dance5' | 'wave' | 'clap' | 'sit' | 'liedown' | 'pushup' | 'scoot' | 'ridepass' | 'tread' | 'selfie'
  | 'handsup' | 'guard' | 'jab' | 'cross' | 'hook' | 'block' | 'flinch' | 'aim' | 'knock' | 'crouch' | 'crouchwalk' | 'crouchaim'
  | 'cover' | 'coverwalk' | 'coveraim' | 'bow' | 'salute' | 'point' | 'think' | 'stretch' | 'cheer'
  | 'slash' | 'stab' | 'thrust'
  | 'dance6' | 'dance7' | 'dance8' | 'dance9' | 'dance10' | 'dance11' | 'dance12';

export class Character {
  root = new THREE.Group();
  hips = new THREE.Group(); torso = new THREE.Group(); head = new THREE.Group();
  shL = new THREE.Group(); shR = new THREE.Group(); elL = new THREE.Group(); elR = new THREE.Group();
  hipL = new THREE.Group(); hipR = new THREE.Group(); knL = new THREE.Group(); knR = new THREE.Group();
  hand = new THREE.Group(); // предмет в правой руке
  /** контейнер оружия: поворот, чтобы ствол шёл вдоль руки (иначе модель «смотрит» вверх) */
  itemG = new THREE.Group();
  carryBox: THREE.Mesh;
  look: Look; blob!: THREE.Mesh;
  private visual = new THREE.Group();
  private wetFlags = 0;
  private courierBagColor: string | null = null;
  private courierBag: THREE.Group | null = null;
  constructor(look: Look) {
    this.look = look;
    this.root.add(this.visual);
    this.carryBox = new THREE.Mesh(UB, mat('c:#a16207'));
    this.carryBox.scale.set(0.5, 0.35, 0.4); this.carryBox.visible = false;
    const blob = new THREE.Mesh(FACE, mat('blob')); blob.rotation.x = -Math.PI / 2; blob.scale.set(0.9, 0.9, 1); blob.position.y = 0.03; blob.renderOrder = 1;
    this.blob = blob; this.root.add(blob);
    this.build();
  }
  setLook(look: Look) { this.look = look; this.build(); }
  /** The insulated courier bag follows the torso, including riding and walking. */
  setCourierBag(color: string | null) {
    if (color !== null && !/^#[0-9a-f]{6}$/i.test(color)) color = null;
    if (color === this.courierBagColor && (!color || this.courierBag?.parent === this.torso)) return;
    this.courierBag?.removeFromParent(); this.courierBag = null; this.courierBagColor = color;
    if (!color) return;
    const bag = new THREE.Group(); bag.name = 'courier-bag'; bag.userData.courierBag = true;
    bx(bag, color, 0.48, 0.54, 0.30, 0, 0.27, -0.25);
    bx(bag, '#1f2937', 0.49, 0.055, 0.31, 0, 0.56, -0.25);
    bx(bag, '#f8fafc', 0.30, 0.055, 0.012, 0, 0.31, -0.405);
    for (const side of [-1, 1]) bx(bag, '#1f2937', 0.04, 0.38, 0.03, side * 0.16, 0.32, -0.12, -0.18);
    this.torso.add(bag); this.courierBag = bag;
  }
  setWet(flags: number) {
    flags = Number.isInteger(flags) ? flags & 3 : 0;
    if (flags === this.wetFlags) return;
    this.wetFlags = flags; this.applyWet();
  }
  private applyWet() {
    this.visual.traverse(o => {
      const mesh = o as THREE.Mesh;
      const part = mesh.userData.clothingPart as ClothingPart | undefined;
      if (!mesh.isMesh || !part || Array.isArray(mesh.material)) return;
      const dry = (mesh.userData.dryClothingMaterial ??= mesh.material) as THREE.Material;
      mesh.material = (this.wetFlags & (part === 'top' ? 1 : 2)) ? wetMaterial(dry) : dry;
    });
  }
  private build() {
    const L = this.look;
    this.visual.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.merged) m.geometry.dispose(); });
    this.visual.clear();
    this.visual.scale.setScalar(1);
    const f = L.gender === 'f';
    const skin = L.skin, top = L.topColor, bot = L.bottomColor;
    const sleeves = LONG_SLEEVE_TOPS.has(L.top);
    const bareTop = L.top === 'swim';
    const dress = DRESSES.has(L.top);
    const shortsLike = L.bottom === 'shorts' || L.bottom === 'sportshorts' || L.bottom === 'bermuda' || L.bottom === 'skirt' || L.bottom === 'swim' || dress;
    const skirtLen: Record<string, number> = { dress: 0.32, minidress: 0.2, sundress: 0.42, cocktail: 0.36, evening: 0.86 };
    const bareArms = bareTop || L.top === 'tank' || dress;
    this.visual.add(this.hips);
    this.hips.position.set(0, 0.92, 0);
    this.hips.clear(); this.torso.clear(); this.head.clear();
    [this.shL, this.shR, this.elL, this.elR, this.hipL, this.hipR, this.knL, this.knR, this.hand].forEach((g) => g.clear());
    // The same tailored cut is used by the player, other players and beach
    // NPCs. It follows the animated hip group and retains the chosen colour.
    const bikiniBottom = f && L.bottom === 'swim' && !dress;
    if (bikiniBottom) {
      const trim=swimTrim(bot);
      bx(this.hips, skin, 0.36, 0.16, 0.22);
      clothing(bx(this.hips, bot, 0.365, 0.022, 0.224, 0, 0.04, 0), 'bottom');
      swimMesh(this.hips,SWIM_BOTTOM,bot,'bottom');
      swimMesh(this.hips,SWIM_BOTTOM,bot,'bottom').rotation.y=Math.PI;
      // Thin diagonal seams replace the old stair-stepped rectangular panels.
      for (const side of [-1,1]) for (const face of [-1,1])
        swimStrap(this.hips,trim,new THREE.Vector3(side*.15,.036,face*.117),new THREE.Vector3(side*.055,-.071,face*.117),.005,'bottom');
    } else bx(this.hips, dress ? top : bot, f ? 0.36 : 0.34, 0.16, 0.22, 0, 0.0, 0);
    if (dress) {
      const len = skirtLen[L.top] ?? 0.32, flare = L.top === 'cocktail' ? 0.5 : L.top === 'evening' ? 0.46 : 0.42;
      bx(this.hips, top, flare - 0.04, len * 0.55, 0.27, 0, -0.04 - len * 0.27, 0);
      bx(this.hips, top, flare, len * 0.5, 0.31, 0, -0.04 - len * 0.75, 0);
      if (L.top === 'cocktail') bx(this.hips, '#111', 0.37, 0.04, 0.23, 0, 0.05, 0); // пояс
    } else if (L.bottom === 'skirt') bx(this.hips, bot, f ? 0.42 : 0.4, 0.32, 0.27, 0, -0.18, 0);
    // The hip pieces are clothing (dress fabric belongs to the top).
    if (!bikiniBottom) for (const o of this.hips.children) if ((o as THREE.Mesh).isMesh) clothing(o as THREE.Mesh, dress ? 'top' : 'bottom');
    // торс
    this.hips.add(this.torso); this.torso.position.set(0, 0.06, 0);
    const tc = bareTop ? skin : top;
    const waist = bx(this.torso, tc, f ? 0.3 : 0.36, 0.26, 0.2, 0, 0.13, 0);
    const chest = bx(this.torso, tc, f ? 0.36 : 0.42, 0.24, 0.22, 0, 0.36, 0);
    if (!bareTop) { clothing(waist, 'top'); clothing(chest, 'top'); }
    if (bareTop && f) {
      // Contoured panels and connected front/shoulder/back straps replace the
      // old rigid slab (and the conspicuous floating spheres). All the pieces
      // are clothing on the torso, so they move and recolour together.
      const trim=swimTrim(top);
      clothing(bx(this.torso, top, .35, .022, .225, 0, .32, 0), 'top');
      clothing(bx(this.torso, trim, .34, .006, .228, 0, .309, 0), 'top');
      for (const geometry of SWIM_CUPS) swimMesh(this.torso,geometry,top,'top');
      for (const side of [-1,1]) {
        swimStrap(this.torso,top,new THREE.Vector3(side*.142,.427,.12),new THREE.Vector3(side*.142,.482,.112),.014,'top');
        clothing(bx(this.torso,top,.014,.009,.225,side*.142,.482,0),'top');
        clothing(bx(this.torso,top,.014,.16,.009,side*.142,.402,-.113),'top');
        // Fine piping follows the angled neckline instead of cutting across
        // the shaped fabric. It stays just above the cup as the torso moves.
        const edge = [new THREE.Vector3(side*.012,.326,.123), new THREE.Vector3(side*.046,.385,.122),
          new THREE.Vector3(side*.111,.43,.122), new THREE.Vector3(side*.142,.435,.12)];
        for (let i=1;i<edge.length;i++) swimStrap(this.torso,trim,edge[i-1],edge[i],.004,'top');
      }
      clothing(sp(this.torso,trim,.012,.009,.006,0,.332,.123),'top');
    }
    if (dress && (L.top === 'sundress' || L.top === 'evening' || L.top === 'cocktail')) { bx(this.torso, skin, f ? 0.34 : 0.4, 0.07, 0.205, 0, 0.455, 0); for (const sx of [1, -1]) bx(this.torso, top, 0.03, 0.08, 0.21, sx * 0.1, 0.48, 0); } // открытые плечи и бретели
    if (L.top === 'evening') bx(this.torso, '#e5e7eb', 0.04, 0.04, 0.02, 0.06, 0.38, 0.12); // брошь
    if (f && !bareTop) clothing(bx(this.torso, tc, 0.28, 0.1, 0.06, 0, 0.36, 0.12), 'top');
    if (L.top === 'tshirt' && L.topColor === '@lgshirt') {
      const logo = new THREE.Mesh(FACE, lgShirtLogo());
      logo.scale.set(0.2, 0.11, 1); logo.position.set(0, 0.36, f ? 0.155 : 0.1115); this.torso.add(logo);
    }
    if (L.wings) addWings(this.torso);
    if (L.top === 'suit') { bx(this.torso, '#f8fafc', 0.1, 0.3, 0.01, 0, 0.3, 0.111); bx(this.torso, '#7f1d1d', 0.04, 0.24, 0.012, 0, 0.3, 0.115); }
    if (L.top === 'hoodie') bx(this.torso, top, 0.3, 0.12, 0.12, 0, 0.5, -0.12);
    if (L.top === 'striped_sweater') for (let i = 0; i < 3; i++) bx(this.torso, '#f1f5f9', 0.34, 0.027, 0.012, 0, 0.18 + i * 0.1, 0.116);
    if (L.top === 'jersey') { bx(this.torso, '#f8fafc', 0.12, 0.07, 0.012, 0, 0.37, 0.116); bx(this.torso, '#f8fafc', 0.34, 0.025, 0.012, 0, 0.18, 0.116); }
    if (L.top === 'utility_vest' || L.top === 'leather_jacket' || L.top === 'overshirt') {
      bx(this.torso, '#1f2937', 0.018, 0.38, 0.015, 0, 0.26, 0.116);
      for (const side of [-1, 1]) bx(this.torso, '#374151', 0.09, 0.09, 0.02, side * 0.1, 0.23, 0.12);
    }
    if (L.top === 'apron') { bx(this.torso, '#f8fafc', 0.26, 0.35, 0.025, 0, 0.21, 0.12); bx(this.torso, '#94a3b8', 0.16, 0.065, 0.02, 0, 0.12, 0.14); }

    // шея и голова
    bx(this.torso, skin, 0.1, 0.08, 0.1, 0, 0.51, 0);
    this.torso.add(this.head); this.head.position.set(0, 0.55, 0);
    // Exact default face geometry from 0.6.50. Saved, retired face-detail
    // choices no longer change it; eye colour and beard remain supported.
    bx(this.head, skin, .22, .25, .23, 0, .13, 0);
    const face = new THREE.Mesh(FACE, faceMat(L));
    face.name = 'character-face'; face.scale.set(.215, .245, 1); face.position.set(0, .13, .1155); this.head.add(face);
    bx(this.head, skin, .045, .06, .052, 0, .11, .13);
    bx(this.head, f ? '#c2185b' : '#8a4a3a', .082, .024, .012, 0, .062, .118);
    if (f) bx(this.head, '#f8c6cf', .082 * .62, .008, .014, 0, .075, .119);
    bx(this.head, skin, .03, .06, .05, .115, .13, 0);
    bx(this.head, skin, .03, .06, .05, -.115, .13, 0);
    const bc = L.hairColor, bd = L.beard ?? 'none';
    if (bd === 'stubble') { bx(this.head, bc, .21, .1, .02, 0, .03, .108); bx(this.head, bc, .05, .03, .02, .055, .075, .117); bx(this.head, bc, .05, .03, .02, -.055, .075, .117); }
    if (bd === 'goatee') { bx(this.head, bc, .07, .075, .03, 0, .025, .115); bx(this.head, bc, .06, .018, .03, 0, .072, .12); }
    if (bd === 'full') { bx(this.head, bc, .215, .13, .03, 0, .02, .106); bx(this.head, bc, .19, .05, .03, 0, .085, .112); for (const sx of [1,-1]) bx(this.head, bc, .03, .11, .06, sx * .108, .05, .06); }
    if (bd === 'mustache') bx(this.head, bc, .1, .024, .03, 0, .083, .122);
    if (L.mask) addMask(this.head);
    this.buildHair();
    // руки
    for (const [sh, el, sg] of [[this.shL, this.elL, 1], [this.shR, this.elR, -1]] as const) {
      this.torso.add(sh); sh.position.set(sg * (f ? 0.22 : 0.26), 0.44, 0);
      const upper = bx(sh, bareArms ? skin : top, 0.1, 0.3, 0.11, 0, -0.14, 0);
      if (!bareArms) clothing(upper, 'top');
      sh.add(el); el.position.set(0, -0.29, 0);
      const lower = bx(el, sleeves ? top : skin, 0.09, 0.26, 0.1, 0, -0.12, 0);
      if (sleeves && !bareTop) clothing(lower, 'top');
      bx(el, skin, 0.08, 0.08, 0.09, 0, -0.29, 0.0);
    }
    this.elR.add(this.hand); this.hand.position.set(0, -0.3, 0.05);
    this.itemG.rotation.x = Math.PI / 2; // +Z оружия → вниз по руке (вперёд при позе прицеливания)
    this.hand.add(this.itemG);
    this.hand.add(this.carryBox);
    // ноги
    for (const [hp, kn, sg] of [[this.hipL, this.knL, 1], [this.hipR, this.knR, -1]] as const) {
      this.hips.add(hp); hp.position.set(sg * 0.09, -0.04, 0);
      if (shortsLike) {
        const thigh = bx(hp, dress || L.bottom === 'skirt' || (L.bottom === 'swim' && f) ? skin : bot, 0.14, 0.2, 0.15, 0, -0.1, 0);
        if (!dress && L.bottom !== 'skirt' && L.bottom !== 'swim') clothing(thigh, 'bottom');
        bx(hp, skin, 0.12, 0.26, 0.13, 0, -0.32, 0);
      } else clothing(bx(hp, bot, 0.14, 0.46, 0.15, 0, -0.22, 0), 'bottom');
      if (L.bottom === 'patched_jeans') bx(hp, '#94a3b8', 0.09, 0.11, 0.012, 0, -0.23, 0.08);
      if (L.bottom === 'workpants') bx(hp, '#57534e', 0.06, 0.13, 0.03, sg * 0.075, -0.18, 0);
      hp.add(kn); kn.position.set(0, -0.44, 0);
      const shin = bx(kn, shortsLike ? skin : bot, 0.12, 0.42, 0.13, 0, -0.2, 0);
      if (!shortsLike) clothing(shin, 'bottom');
      bx(kn, L.shoes === '@barefoot' ? skin : L.shoes, L.shoes === '@pinkslippers' ? 0.16 : 0.13, 0.08, 0.26, 0, -0.43, 0.05);
      if (L.shoes === '@pinkslippers') bx(kn, '#fbcfe8', 0.14, 0.04, 0.12, 0, -0.38, 0.105);
    }
    for (const g of [this.hips, this.torso, this.head, this.shL, this.shR, this.elL, this.elR, this.hipL, this.hipR, this.knL, this.knR]) mergeChildren(g, [this.carryBox]);
    this.applyWet();
    if (this.item !== 'none') this.setItem(this.item);
    // build() replaces the torso, so reattach the optional bag afterwards.
    if (this.courierBagColor) this.setCourierBag(this.courierBagColor);
  }
  private buildHair() {
    const hair = makeHair(this.look.hair, hairMat(this.look.hairColor));
    if (hair) this.head.add(hair.group);
    addHeadAccessory(this.head, this.look.acc, hair?.top ?? .255);
  }
  item = 'none';
  setItem(kind: string) {
    this.item = kind;
    this.itemG.children.slice().forEach((ch) => this.itemG.remove(ch));
    this.carryBox.visible = false;
    const H = this.itemG, M = '#1f2023', W = '#6b4423', S = '#3a3d42';
    // ствол направлен по +Z руки (вперёд при позе прицеливания)
    switch (kind) {
      case 'pistol': bx(H, M, 0.04, 0.12, 0.05, 0, -0.02, 0.02); bx(H, S, 0.045, 0.05, 0.2, 0, 0.04, 0.08); break;
      case 'revolver': bx(H, W, 0.04, 0.12, 0.05, 0, -0.03, 0.0); bx(H, S, 0.06, 0.06, 0.07, 0, 0.04, 0.05); bx(H, '#9ca3af', 0.03, 0.03, 0.22, 0, 0.055, 0.17); break;
      case 'smg': bx(H, M, 0.045, 0.09, 0.32, 0, 0.04, 0.1); bx(H, M, 0.035, 0.18, 0.045, 0, -0.07, 0.12); bx(H, S, 0.025, 0.025, 0.1, 0, 0.06, 0.3); bx(H, M, 0.03, 0.06, 0.12, 0, 0.03, -0.1); break;
      case 'shotgun': bx(H, W, 0.05, 0.08, 0.3, 0, 0.0, -0.18); bx(H, M, 0.05, 0.07, 0.2, 0, 0.04, 0.05); bx(H, S, 0.035, 0.035, 0.55, 0, 0.07, 0.38); bx(H, W, 0.05, 0.05, 0.16, 0, 0.02, 0.3); break;
      case 'rifle': bx(H, W, 0.05, 0.08, 0.26, 0, -0.01, -0.17); bx(H, M, 0.05, 0.09, 0.32, 0, 0.04, 0.1); bx(H, M, 0.035, 0.17, 0.06, 0, -0.07, 0.14, 0.35); bx(H, W, 0.05, 0.05, 0.16, 0, 0.03, 0.3); bx(H, S, 0.025, 0.025, 0.24, 0, 0.065, 0.45); break;
      case 'sniper': bx(H, W, 0.05, 0.09, 0.32, 0, -0.01, -0.18); bx(H, M, 0.05, 0.07, 0.34, 0, 0.04, 0.12); bx(H, S, 0.025, 0.025, 0.6, 0, 0.06, 0.55); bx(H, M, 0.05, 0.05, 0.22, 0, 0.13, 0.12); bx(H, '#60a5fa', 0.04, 0.04, 0.01, 0, 0.13, 0.235); break;
      case 'flashlight': bx(H, '#26313d', 0.07, 0.07, 0.23, 0, 0, 0.08); bx(H, '#fef3b0', 0.08, 0.08, 0.025, 0, 0, 0.21); break;
      case 'cig': bx(H, '#f5f5f5', 0.012, 0.012, 0.08, 0.02, 0.02, 0.06); bx(H, '#ff5722', 0.014, 0.014, 0.012, 0.02, 0.02, 0.105); break;
      case 'cash': bx(H, '#3f9a4a', 0.12, 0.03, 0.06, 0, 0, 0.05); break;
      case 'rod':
        bx(H, '#67452d', 0.045, 0.045, 0.3, 0, 0, 0.08);
        bx(H, '#273746', 0.025, 0.025, 1.35, 0, 0, 0.85);
        bx(H, '#94a3b8', 0.012, 0.012, 0.65, 0, 0, 1.85);
        sp(H, '#64748b', 0.07, 0.07, 0.035, 0, -0.07, 0.14);
        break;
      case 'knife': bx(H, '#1f2937', 0.035, 0.035, 0.11, 0, 0, -0.01); bx(H, '#d6d3d1', 0.012, 0.045, 0.22, 0, 0.01, 0.16); bx(H, '#9ca3af', 0.055, 0.012, 0.02, 0, 0, 0.05); break;
      case 'machete': bx(H, '#3f2a17', 0.04, 0.04, 0.13, 0, 0, -0.02); bx(H, '#cbd5e1', 0.02, 0.075, 0.42, 0, 0.02, 0.28); bx(H, '#e5e7eb', 0.022, 0.02, 0.4, 0, 0.06, 0.3); break;
      case 'phone': bx(H, '#111827', 0.075, 0.15, 0.012, 0, 0.02, 0.06); bx(H, '#60a5fa', 0.065, 0.13, 0.004, 0, 0.02, 0.054); break;
    }
  }
  /** t — время в секундах, k — фаза ходьбы, lean — наклон */
  pose(p: Pose, t: number, phase = 0, lean = 0, move = 0) {
    if (this.look.hairColor === '@rainbow') {
      const rainbow = specialMats.get('@rainbow') as THREE.MeshLambertMaterial | undefined;
      if (rainbow?.map) rainbow.map.offset.y = (performance.now() / 5000) % 1;
      if (rainbow?.emissiveMap) rainbow.emissiveMap.offset.y = (performance.now() / 5000) % 1;
    }
    const s = Math.sin(phase);
    this.visual.rotation.set(0, 0, 0); this.visual.position.set(0, 0, 0);
    this.hips.position.set(0, 0.92, 0); this.hips.rotation.set(0, 0, 0);
    this.torso.rotation.set(0, 0, 0); this.head.rotation.set(0, 0, 0);
    const zero = (g: THREE.Group) => g.rotation.set(0, 0, 0);
    [this.shL, this.shR, this.elL, this.elR, this.hipL, this.hipR, this.knL, this.knR].forEach(zero);
    this.carryBox.visible = false;
    this.blob.visible = !['drive', 'passenger', 'ride', 'ridepass', 'swim', 'tread', 'lie', 'liedown', 'pushup', 'scoot'].includes(p);
    switch (p) {
      case 'idle': {
        const b = Math.sin(t * 1.6) * 0.02;
        this.torso.rotation.x = b; this.shL.rotation.z = 0.06; this.shR.rotation.z = -0.06; this.elL.rotation.x = -0.1; this.elR.rotation.x = -0.1;
        break;
      }
      case 'walk': case 'run': {
        const a = p === 'run' ? 0.9 : 0.55;
        this.hipL.rotation.x = s * a; this.hipR.rotation.x = -s * a;
        this.knL.rotation.x = Math.max(0, -s) * a * 1.4; this.knR.rotation.x = Math.max(0, s) * a * 1.4;
        this.shL.rotation.x = -s * a * 0.9; this.shR.rotation.x = s * a * 0.9;
        this.elL.rotation.x = -0.3 - (p === 'run' ? 0.9 : 0); this.elR.rotation.x = -0.3 - (p === 'run' ? 0.9 : 0);
        this.hips.position.y = 0.92 + Math.abs(Math.cos(phase)) * (p === 'run' ? 0.06 : 0.03);
        if (p === 'run') this.torso.rotation.x = 0.18;
        break;
      }
      case 'drive': case 'passenger': {
        this.hips.position.y = 0; // относительно сиденья
        this.hipL.rotation.x = -1.45; this.hipR.rotation.x = -1.45; this.knL.rotation.x = 1.35; this.knR.rotation.x = 1.35;
        this.torso.rotation.x = -0.12;
        if (p === 'drive') { this.shL.rotation.x = -1.05; this.shR.rotation.x = -1.05; this.shL.rotation.z = -0.25; this.shR.rotation.z = 0.25; this.elL.rotation.x = -0.55; this.elR.rotation.x = -0.55; this.shL.rotation.x += lean * 0.3; this.shR.rotation.x -= lean * 0.3; }
        else { this.shL.rotation.x = -0.4; this.shR.rotation.x = -0.4; this.elL.rotation.x = -0.9; this.elR.rotation.x = -0.9; }
        break;
      }
      case 'ride': {
        this.hips.position.y = 0;
        this.hipL.rotation.x = -1.15; this.hipR.rotation.x = -1.15; this.hipL.rotation.z = 0.3; this.hipR.rotation.z = -0.3;
        this.knL.rotation.x = 1.5; this.knR.rotation.x = 1.5;
        this.torso.rotation.x = 0.38; this.head.rotation.x = -0.3;
        this.shL.rotation.x = -1.25; this.shR.rotation.x = -1.25; this.shL.rotation.z = -0.15; this.shR.rotation.z = 0.15; this.elL.rotation.x = -0.25; this.elR.rotation.x = -0.25;
        this.torso.rotation.z = lean * 0.4;
        break;
      }
      case 'slash': case 'stab': case 'thrust': {
        const k = Math.sin(clampN(phase, 0, 1) * Math.PI);
        this.hips.position.y = 0.9; this.torso.rotation.x = 0.14;
        // ноги в стойке
        this.hipL.rotation.x = -0.22; this.hipR.rotation.x = 0.26; this.knL.rotation.x = 0.3; this.knR.rotation.x = 0.24;
        // левая рука прикрывает
        this.shL.rotation.x = -0.85 - 0.25 * k; this.elL.rotation.x = -1.5; this.shL.rotation.z = -0.2;
        // правая рука с клинком
        this.shR.rotation.z = 0.12;
        if (p === 'slash') {
          this.shR.rotation.x = -1.15 - 0.35 * k; this.shR.rotation.y = 0.9 - 1.9 * k;
          this.elR.rotation.x = -0.35 - 0.5 * (1 - k); this.torso.rotation.y = 0.55 - 0.9 * k;
        } else if (p === 'stab') {
          this.shR.rotation.x = -1.5 + 0.55 * k; this.elR.rotation.x = -1.05 + 0.95 * k;
          this.torso.rotation.y = 0.35 * k; this.torso.rotation.x = 0.14 + 0.2 * k;
        } else {
          this.shR.rotation.x = -0.65 - 0.75 * k; this.elR.rotation.x = -0.5; this.torso.rotation.y = -0.3 * k;
          this.hips.position.y = 0.9 + 0.06 * k;
        }
        break;
      }
      case 'punch': {
        const k = Math.sin(Math.min(1, phase) * Math.PI);
        this.shR.rotation.x = -1.55 * k; this.elR.rotation.x = -0.6 * (1 - k); this.torso.rotation.y = 0.35 * k;
        this.shL.rotation.x = -0.9; this.elL.rotation.x = -1.6;
        break;
      }
      case 'guard': case 'block': case 'jab': case 'cross': case 'hook': case 'flinch': {
        // ноги: стойка или шаги
        const legs = move > 0.05 ? Math.sin(phase) * 0.45 * Math.min(1, move) : 0;
        this.hipL.rotation.x = legs - 0.15; this.hipR.rotation.x = -legs + 0.2; this.knL.rotation.x = 0.3 + Math.max(0, -legs); this.knR.rotation.x = 0.3 + Math.max(0, legs);
        this.hips.position.y = 0.88; this.torso.rotation.x = 0.12; this.head.rotation.x = -0.08;
        // защитная стойка рук
        this.shL.rotation.x = -1.05; this.elL.rotation.x = -1.85; this.shL.rotation.z = -0.15;
        this.shR.rotation.x = -0.95; this.elR.rotation.x = -1.95; this.shR.rotation.z = 0.15;
        const k = Math.sin(clampN(phase, 0, 1) * Math.PI); // 0→1→0
        if (p === 'jab') { this.shL.rotation.x = -1.05 - 0.5 * k; this.elL.rotation.x = -1.85 * (1 - k); this.torso.rotation.y = -0.25 * k; }
        if (p === 'cross') { this.shR.rotation.x = -0.95 - 0.62 * k; this.elR.rotation.x = -1.95 * (1 - k); this.torso.rotation.y = 0.45 * k; this.hipR.rotation.x -= 0.15 * k; }
        if (p === 'hook') { this.torso.rotation.y = 0.55 - 1.3 * k; this.shR.rotation.x = -1.45; this.shR.rotation.z = 0.15 + 1.0 * k; this.elR.rotation.x = -1.45; this.hips.position.y = 0.85; }
        if (p === 'block') { this.shL.rotation.x = -1.75; this.elL.rotation.x = -2.1; this.shL.rotation.z = -0.45; this.shR.rotation.x = -1.75; this.elR.rotation.x = -2.1; this.shR.rotation.z = 0.45; this.head.rotation.x = 0.25; this.torso.rotation.x = 0.25; }
        if (p === 'flinch') { this.torso.rotation.x = -0.35 * k; this.head.rotation.x = -0.45 * k; this.shL.rotation.z = -0.6 * k; this.shR.rotation.z = 0.6 * k; this.hips.position.z = -0.08 * k; }
        break;
      }
      case 'cover': case 'coverwalk': case 'coveraim': {
        // спина прижата к стене (GTA V): корпус отклонён назад, локти согнуты у груди,
        // ноги слегка согнуты; при движении вдоль стены переступает, при прицеле выглядывает
        const step = p === 'coverwalk' ? Math.sin(phase) * 0.45 : 0;
        const breath = Math.sin(t * 1.7) * 0.02;
        this.hips.position.y = 0.86 - breath; this.hips.rotation.z = 0;
        this.visual.rotation.x = -0.1;                     // спина ближе к стене, плечи отведены
        this.torso.rotation.x = -0.06 + breath;
        this.head.rotation.x = 0.02; this.head.rotation.y = p === 'coveraim' ? -0.25 : 0;
        this.hipL.rotation.x = -0.32 + step; this.hipR.rotation.x = -0.18 - step;
        this.knL.rotation.x = 0.55 - step * 0.7; this.knR.rotation.x = 0.4 + step * 0.7;
        this.hipL.rotation.z = 0.08; this.hipR.rotation.z = -0.08;
        if (p === 'coveraim') {
          // выглядываем из-за укрытия: правая рука с оружием поднята, корпус чуть вбок
          this.torso.rotation.z = 0.1;
          this.shR.rotation.x = -1.5; this.elR.rotation.x = -0.08; this.shR.rotation.z = 0.1;
          this.shL.rotation.x = -1.1; this.elL.rotation.x = -1.5; this.shL.rotation.z = -0.4;
        } else {
          this.shL.rotation.x = -0.9; this.elL.rotation.x = -1.55; this.shL.rotation.z = -0.28;
          this.shR.rotation.x = -0.8; this.elR.rotation.x = -1.6; this.shR.rotation.z = 0.28;
        }
        break;
      }
      case 'handshake': { const k = Math.sin(t * 5) * 0.1; this.shR.rotation.x = -1.25 + k; this.shR.rotation.z = 0.15; this.elR.rotation.x = -0.85; this.torso.rotation.x = 0.07; break; }
      case 'bow': { const k = (Math.sin(t * 1.6) + 1) / 2; this.torso.rotation.x = 0.15 + k * 0.8; this.head.rotation.x = -0.1 + k * 0.2; this.shL.rotation.z = 0.25; this.shR.rotation.z = -0.25; this.hipL.rotation.x = -0.1; break; }
      case 'salute': this.shR.rotation.x = -1.85; this.shR.rotation.z = 0.95; this.elR.rotation.x = -2.05; this.torso.rotation.x = -0.04; this.head.rotation.x = -0.06; this.hipL.rotation.x = 0; break;
      case 'point': { const k = Math.sin(t * 1.4) * 0.1; this.shR.rotation.x = -1.55 + k; this.elR.rotation.x = -0.05; this.shR.rotation.z = 0.05; this.torso.rotation.y = 0.12; this.head.rotation.y = 0.15; break; }
      case 'think': this.shR.rotation.x = -0.95; this.shR.rotation.z = 0.55; this.elR.rotation.x = -2.35; this.head.rotation.x = 0.14; this.torso.rotation.x = 0.06; this.shL.rotation.z = 0.12; this.hips.rotation.z = Math.sin(t * 0.9) * 0.03; break;
      case 'stretch': { const k = Math.sin(t * 1.8); this.shL.rotation.z = 1.35 + k * 0.35; this.shR.rotation.z = -1.35 + k * 0.35; this.elL.rotation.x = -0.25; this.elR.rotation.x = -0.25; this.torso.rotation.z = k * 0.14; this.hips.rotation.z = -k * 0.1; this.head.rotation.x = -0.15; break; }
      case 'cheer': { const k = Math.abs(Math.sin(t * 5)); this.shL.rotation.x = -2.5 - k * 0.4; this.shR.rotation.x = -2.5 - k * 0.4; this.shL.rotation.z = -0.35; this.shR.rotation.z = 0.35; this.elL.rotation.x = -0.4 - k * 0.5; this.elR.rotation.x = -0.4 - k * 0.5; this.hips.position.y = 0.92 + k * 0.05; this.head.rotation.x = -0.25; break; }
      case 'handsup': this.shL.rotation.x = -2.9; this.shR.rotation.x = -2.9; this.shL.rotation.z = -0.3; this.shR.rotation.z = 0.3; this.elL.rotation.x = -0.5; this.elR.rotation.x = -0.5; this.head.rotation.x = 0.1; break;
      case 'crouch': case 'crouchwalk': case 'crouchaim': {
        const mvk = p === 'crouchwalk' || (p === 'crouchaim' && move > 0.05) ? Math.sin(phase) * 0.35 : 0;
        this.hips.position.y = 0.52;
        this.hipL.rotation.x = -1.35 + mvk; this.hipR.rotation.x = -0.75 - mvk; this.knL.rotation.x = 2.05 - mvk * 0.5; this.knR.rotation.x = 1.6 + mvk * 0.5;
        this.hipR.rotation.z = -0.1; this.hipL.rotation.z = 0.08;
        this.torso.rotation.x = 0.32; this.head.rotation.x = -0.28;
        if (p === 'crouchaim') { const pt = clampN(lean, -0.9, 0.9); this.shR.rotation.x = -1.57 - pt - 0.3; this.shL.rotation.x = -1.45 - pt - 0.3; this.shL.rotation.z = -0.62; this.elL.rotation.x = -0.25; }
        else { this.shL.rotation.x = -0.5 + mvk * 0.6; this.shR.rotation.x = -0.5 - mvk * 0.6; this.elL.rotation.x = -0.9; this.elR.rotation.x = -0.9; }
        break;
      }
      case 'aim': {
        const legs = move > 0.05 ? Math.sin(phase) * 0.5 * Math.min(1, move) : 0;
        this.hipL.rotation.x = legs; this.hipR.rotation.x = -legs; this.knL.rotation.x = Math.max(0, -legs) * 1.2; this.knR.rotation.x = Math.max(0, legs) * 1.2;
        const pt = clampN(lean, -0.9, 0.9);
        this.torso.rotation.y = 0.12; this.head.rotation.x = -pt * 0.5;
        this.shR.rotation.x = -1.57 - pt; this.elR.rotation.x = 0;
        this.shL.rotation.x = -1.45 - pt; this.shL.rotation.z = -0.62; this.elL.rotation.x = -0.25;
        break;
      }
      case 'knock': this.visual.rotation.x = -Math.PI / 2 * clampN(phase, 0, 1); this.visual.position.set(0, 0.12 * clampN(phase, 0, 1), 0.85 * clampN(phase, 0, 1)); this.shL.rotation.z = 0.9; this.shR.rotation.z = -0.7; break;
      case 'shoot': this.shR.rotation.x = -1.57; this.head.rotation.y = 0; this.shL.rotation.x = -1.3; this.shL.rotation.z = -0.5; break;
      case 'carry': this.shL.rotation.x = -1.0; this.shR.rotation.x = -1.0; this.elL.rotation.x = -0.6; this.elR.rotation.x = -0.6; this.shL.rotation.z = -0.25; this.shR.rotation.z = 0.25;
        this.hipL.rotation.x = s * 0.4; this.hipR.rotation.x = -s * 0.4; this.carryBox.visible = true; this.carryBox.position.set(-0.18, -0.05, 0.25); break;
      case 'smoke': {
        const k = (Math.sin(t * 1.3) + 1) / 2;
        this.shR.rotation.x = -0.4 - k * 0.5; this.elR.rotation.x = -1.6 - k * 0.6; this.shR.rotation.z = 0.3; break;
      }
      case 'lie': this.visual.rotation.x = -Math.PI / 2; this.visual.position.set(0, 0.12, 0.85); this.shL.rotation.z = 0.2; this.shR.rotation.z = -0.2; break;
      case 'dead': case 'fall': this.visual.rotation.x = -Math.PI / 2; this.visual.position.set(0, 0.12, 0.85); this.shL.rotation.z = 1.2; this.shR.rotation.z = -1.0; this.hipL.rotation.z = 0.2; break;
      case 'sitpc': case 'sitbench': this.hips.position.y = 0.5; this.hipL.rotation.x = -1.5; this.hipR.rotation.x = -1.5; this.knL.rotation.x = 1.5; this.knR.rotation.x = 1.5; this.shL.rotation.x = p === 'sitpc' ? -1.05 + Math.sin(t * 7) * 0.08 : -0.3; this.shR.rotation.x = p === 'sitpc' ? -1.05 + Math.cos(t * 8) * 0.08 : -0.3; if (p === 'sitpc') { this.elL.rotation.x = -0.8; this.elR.rotation.x = -0.8; } break;
      case 'swim': // кроль у поверхности: тело горизонтально, голова над водой
        this.visual.rotation.x = 1.38; this.visual.position.set(0, 0.05, -0.75);
        this.head.rotation.x = -0.9; this.shL.rotation.x = -2.6 + s * 1.2; this.shR.rotation.x = -2.6 - s * 1.2; this.elL.rotation.x = -0.3; this.elR.rotation.x = -0.3;
        this.hipL.rotation.x = s * 0.35; this.hipR.rotation.x = -s * 0.35; break;
      case 'tread': { // держится на воде вертикально
        const k = Math.sin(t * 3);
        this.visual.position.y = -1.22 + k * 0.03; this.shL.rotation.z = 0.9 + k * 0.3; this.shR.rotation.z = -0.9 - k * 0.3; this.elL.rotation.x = -0.5; this.elR.rotation.x = -0.5;
        this.hipL.rotation.x = -0.3 + k * 0.4; this.hipR.rotation.x = -0.3 - k * 0.4; this.knL.rotation.x = 0.6; this.knR.rotation.x = 0.6; break;
      }
      case 'scoot': // стоя на самокате
        this.hips.position.y = 0.92; this.hipL.rotation.x = -0.12; this.hipR.rotation.x = 0.18; this.knL.rotation.x = 0.2; this.knR.rotation.x = 0.1;
        this.torso.rotation.x = 0.1 + Math.max(0, -lean) * 0; this.torso.rotation.z = lean * 0.5;
        this.shL.rotation.x = -0.95; this.shR.rotation.x = -0.95; this.shL.rotation.z = -0.22; this.shR.rotation.z = 0.22; this.elL.rotation.x = -0.35; this.elR.rotation.x = -0.35; break;
      case 'ridepass': // пассажир на мотоцикле держится за водителя
        this.hips.position.y = 0; this.hipL.rotation.x = -1.2; this.hipR.rotation.x = -1.2; this.hipL.rotation.z = 0.32; this.hipR.rotation.z = -0.32; this.knL.rotation.x = 1.55; this.knR.rotation.x = 1.55;
        this.torso.rotation.x = 0.3; this.torso.rotation.z = lean * 0.4; this.shL.rotation.x = -1.05; this.shR.rotation.x = -1.05; this.shL.rotation.z = 0.35; this.shR.rotation.z = -0.35; this.elL.rotation.x = -0.6; this.elR.rotation.x = -0.6; break;
      case 'dance1': { // диско: рука вверх-вниз по диагонали, бёдра качаются
        const b = Math.sin(t * 7), h = Math.sin(t * 3.5);
        this.hips.rotation.z = h * 0.12; this.hips.position.y = 0.9 + Math.abs(b) * 0.04; this.torso.rotation.z = -h * 0.15;
        this.shR.rotation.x = h > 0 ? -2.8 : -0.3; this.shR.rotation.z = h > 0 ? 0.4 : -0.3; this.elR.rotation.x = 0;
        this.shL.rotation.z = 0.15; this.elL.rotation.x = -1.4; this.hipL.rotation.x = Math.max(0, b) * 0.4; this.knL.rotation.x = Math.max(0, b) * 0.6; break;
      }
      case 'dance2': { // робот: рывками по 4 позам
        const st = Math.floor(t * 3) % 4;
        this.shL.rotation.x = [-1.57, 0, -1.57, -0.8][st]; this.elL.rotation.x = [-1.57, 0, 0, -1.57][st];
        this.shR.rotation.x = [0, -1.57, -0.8, -1.57][st]; this.elR.rotation.x = [0, -1.57, -1.57, 0][st];
        this.head.rotation.y = [0.5, -0.5, 0, 0][st]; this.torso.rotation.y = [0.2, -0.2, 0.2, -0.2][st]; this.hips.position.y = 0.9; break;
      }
      case 'dance3': { // хип-хоп: пружинит, руки перед собой
        const b = Math.abs(Math.sin(t * 5));
        this.hips.position.y = 0.82 + b * 0.08; this.hipL.rotation.x = -0.4 * (1 - b); this.hipR.rotation.x = -0.4 * (1 - b); this.knL.rotation.x = 0.8 * (1 - b); this.knR.rotation.x = 0.8 * (1 - b);
        this.torso.rotation.x = 0.25; this.head.rotation.x = Math.sin(t * 10) * 0.15;
        this.shL.rotation.x = -1.1 + Math.sin(t * 5) * 0.4; this.shR.rotation.x = -1.1 - Math.sin(t * 5) * 0.4; this.elL.rotation.x = -1.2; this.elR.rotation.x = -1.2; this.shL.rotation.z = 0.4; this.shR.rotation.z = -0.4; break;
      }
      case 'dance4': { // волна: руки по очереди, волна телом
        const w = t * 4;
        this.shL.rotation.z = 1.4 + Math.sin(w) * 0.5; this.shR.rotation.z = -1.4 + Math.sin(w + 1.2) * 0.5; this.elL.rotation.z = Math.sin(w + 0.6) * 0.8; this.elR.rotation.z = Math.sin(w + 1.8) * 0.8;
        this.torso.rotation.z = Math.sin(w + 2.4) * 0.12; this.hips.rotation.z = Math.sin(w + 3) * 0.1; this.head.rotation.z = Math.sin(w + 3.6) * 0.15; break;
      }
      case 'dance5': // кружение с раскинутыми руками
        this.visual.rotation.y = t * 4; this.shL.rotation.z = 1.5; this.shR.rotation.z = -1.5; this.hips.position.y = 0.92 + Math.abs(Math.sin(t * 8)) * 0.04;
        this.hipL.rotation.x = Math.sin(t * 8) * 0.3; this.hipR.rotation.x = -Math.sin(t * 8) * 0.3; this.head.rotation.x = -0.2; break;
      case 'dance6': { // твист: колени вместе, бёдра крутятся, руки-«крендель»
        const w = Math.sin(t * 6);
        this.hips.rotation.y = w * 0.55; this.torso.rotation.y = -w * 0.4;
        this.hipL.rotation.x = -0.15; this.hipR.rotation.x = -0.15; this.knL.rotation.x = 0.3; this.knR.rotation.x = 0.3;
        this.shL.rotation.x = -1.0; this.shR.rotation.x = -1.0; this.shL.rotation.z = -0.6 - w * 0.3; this.shR.rotation.z = 0.6 + w * 0.3;
        this.elL.rotation.x = -1.9; this.elR.rotation.x = -1.9; this.head.rotation.z = w * 0.18; this.hips.position.y = 0.9 + Math.abs(w) * 0.03; break;
      }
      case 'dance7': { // макарена: руки по очереди вперёд, потом бёдра
        const st = Math.floor(t * 4) % 4;
        const arm = (sh: THREE.Group, el: THREE.Group, on: boolean) => { sh.rotation.x = on ? -1.6 : -0.1; el.rotation.x = on ? -0.15 : -0.9; };
        arm(this.shL, this.elL, st === 0); arm(this.shR, this.elR, st === 1);
        if (st === 2) { this.shL.rotation.x = -0.2; this.elL.rotation.x = -0.2; this.shR.rotation.x = -0.2; this.elR.rotation.x = -0.2; }
        this.hips.position.y = 0.9 + (st === 2 ? 0.02 : 0); this.hips.rotation.z = st === 3 ? Math.sin(t * 12) * 0.12 : 0;
        this.head.rotation.y = [-0.3, 0.3, 0, 0][st]; break;
      }
      case 'dance8': { // лунная походка: пятки скользят, руки плывут
        const w = t * 2.2;
        this.hipL.rotation.x = Math.sin(w) * 0.5; this.hipR.rotation.x = -Math.sin(w) * 0.5;
        this.knL.rotation.x = Math.max(0, Math.sin(w)) * 0.5; this.knR.rotation.x = Math.max(0, -Math.sin(w)) * 0.5;
        this.shL.rotation.x = -0.2 + Math.sin(w) * 0.35; this.shR.rotation.x = -0.2 - Math.sin(w) * 0.35;
        this.elL.rotation.x = -0.7; this.elR.rotation.x = -0.7;
        this.torso.rotation.y = Math.sin(w * 0.5) * 0.2; this.hips.position.y = 0.88; this.head.rotation.y = Math.sin(w * 0.5) * 0.25; break;
      }
      case 'dance9': { // тектоник: жёсткие углы рук и подскок
        const st = Math.floor(t * 5) % 3, j = Math.abs(Math.sin(t * 10));
        this.hips.position.y = 0.86 + j * 0.09;
        this.shL.rotation.x = [-2.6, -0.6, -1.4][st]; this.shR.rotation.x = [-0.6, -2.6, -1.4][st];
        this.shL.rotation.z = [-0.9, 0.1, -1.3][st]; this.shR.rotation.z = [0.1, 0.9, 1.3][st];
        this.elL.rotation.x = [-1.6, -0.1, -1.9][st]; this.elR.rotation.x = [-0.1, -1.6, -1.9][st];
        this.torso.rotation.z = Math.sin(t * 5) * 0.2; this.head.rotation.z = -Math.sin(t * 5) * 0.2; break;
      }
      case 'dance10': { // реггетон: круг бёдрами и руками по воздуху
        const w = t * 5;
        this.hips.rotation.z = Math.cos(w) * 0.2; this.hips.rotation.x = Math.sin(w) * 0.1; this.hips.position.y = 0.86;
        this.torso.rotation.z = -Math.cos(w) * 0.14; this.torso.rotation.y = Math.sin(w) * 0.3;
        this.hipL.rotation.x = -0.25; this.hipR.rotation.x = -0.25; this.knL.rotation.x = 0.45; this.knR.rotation.x = 0.45;
        this.shR.rotation.x = -2.2 + Math.sin(w) * 0.5; this.elR.rotation.x = -0.6; this.shL.rotation.x = -1.2; this.elL.rotation.x = -1.6;
        this.head.rotation.y = Math.sin(w) * 0.25; break;
      }
      case 'dance11': { // брейк: вращение вокруг себя с «качалкой» руками
        this.visual.rotation.y = t * 5.5;
        const w = Math.sin(t * 6);
        this.hips.position.y = 0.84 + Math.abs(w) * 0.06;
        this.torso.rotation.x = 0.2; this.head.rotation.x = -0.2;
        this.shL.rotation.x = -1.9 - w * 0.5; this.shR.rotation.x = -1.9 + w * 0.5;
        this.elL.rotation.x = -1.2; this.elR.rotation.x = -1.2;
        this.hipL.rotation.x = -0.3 + w * 0.3; this.hipR.rotation.x = -0.3 - w * 0.3; this.knL.rotation.x = 0.5; break;
      }
      case 'dance12': { // фламенко: руки над головой, каблук стучит
        const w = Math.sin(t * 7), beat = Math.sin(t * 3.5) > 0.6;
        this.hips.position.y = 0.94;
        this.shL.rotation.x = -2.9 + w * 0.15; this.shR.rotation.x = -2.9 - w * 0.15;
        this.shL.rotation.z = -0.35; this.shR.rotation.z = 0.35; this.elL.rotation.x = -0.5; this.elR.rotation.x = -0.5;
        this.torso.rotation.y = w * 0.35; this.head.rotation.z = -w * 0.12;
        this.hipR.rotation.x = beat ? -0.55 : -0.1; this.knR.rotation.x = beat ? 0.7 : 0.2;
        this.hipL.rotation.x = 0.1; this.knL.rotation.x = 0.15; break;
      }
      case 'selfie': this.shR.rotation.x = -1.75; this.shR.rotation.z = 0.25; this.elR.rotation.x = -0.35; this.head.rotation.x = -0.05; this.shL.rotation.z = 0.12; this.hips.rotation.z = 0.05; break;
      case 'wave': this.shR.rotation.x = -2.9; this.shR.rotation.z = 0.25 + Math.sin(t * 9) * 0.35; this.elR.rotation.z = Math.sin(t * 9) * 0.3; this.head.rotation.y = 0.1; break;
      case 'clap': { const k = (Math.sin(t * 12) + 1) / 2; this.shL.rotation.x = -1.3; this.shR.rotation.x = -1.3; this.shL.rotation.z = -0.25 - k * 0.3; this.shR.rotation.z = 0.25 + k * 0.3; this.elL.rotation.x = -0.4; this.elR.rotation.x = -0.4; break; }
      case 'sit': // сидя на земле
        this.hips.position.y = 0.18; this.hipL.rotation.x = -1.45; this.hipR.rotation.x = -1.3; this.knL.rotation.x = 0.3; this.knR.rotation.x = 0.9;
        this.torso.rotation.x = -0.15; this.shL.rotation.x = 0.5; this.shR.rotation.x = 0.5; this.elL.rotation.x = -0.2; this.elR.rotation.x = -0.2; break;
      case 'liedown': // на спине, руки за головой
        this.visual.rotation.x = Math.PI / 2; this.visual.position.set(0, 0.14, -0.85); this.shL.rotation.x = -2.8; this.shR.rotation.x = -2.8; this.elL.rotation.x = -2.2; this.elR.rotation.x = -2.2; this.knL.rotation.x = 0.6; this.hipL.rotation.x = -0.6; break;
      case 'pushup': { // отжимания
        const k = (Math.sin(t * 4) + 1) / 2;
        this.visual.rotation.x = 1.25 + k * 0.12; this.visual.position.set(0, 0.06 + (1 - k) * 0.12, -0.2);
        this.shL.rotation.x = -1.6 + (1 - k) * 0.9; this.shR.rotation.x = -1.6 + (1 - k) * 0.9; this.elL.rotation.x = -(1 - k) * 1.6; this.elR.rotation.x = -(1 - k) * 1.6;
        this.shL.rotation.z = -0.3; this.shR.rotation.z = 0.3; this.head.rotation.x = -0.6; break;
      }
    }

  }
  dispose() { this.root.parent?.remove(this.root); this.visual.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.merged) m.geometry.dispose(); }); }
}
