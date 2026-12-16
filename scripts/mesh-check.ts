/* Сборка геометрии мира без браузера: щиты действительно строятся, панель висит
 * над землёй, столбы доходят до рамы, чанки собираются.  npm run check:mesh
 */
import './domstub';
import * as THREE from 'three';
import { generateLayout } from '../src/game/worldgen';
import { buildWorldMeshes } from '../src/game/worldMesh';

const L = generateLayout();
let fail = 0;
const t = (name: string, ok: boolean, extra = '') => {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!ok) fail++;
};

async function main() {
const W = await buildWorldMeshes(L, () => {});
t('аукцион построен отдельно и скрыт до включения онлайн', W.auctionGroup.parent === W.root && !W.auctionGroup.visible && W.auctionGroup.children.length > 0);
t('прибой имеет прозрачный материал, а не фиолетовый fallback', !!W.shore && W.shore.userData.matKey === 'foam' && (W.shore.material as THREE.MeshLambertMaterial).transparent && (W.shore.material as THREE.MeshLambertMaterial).color.getHex() !== 0xff00ff);
// Two strips (six vertices each) are emitted per section of shoreline. Their
// UVs must continue across sections, including where the bank curves.
const foamUv = W.shore?.geometry.getAttribute('uv');
let foamContinuous = !!foamUv && foamUv.count > 12 && foamUv.count % 12 === 0, previousFoamEnd: number | undefined;
if (foamUv) for (let i = 0; i < foamUv.count; i += 12) {
  const range = (start:number) => { const vs=Array.from({length:6},(_,j)=>foamUv.getY(start+j)); return [Math.min(...vs),Math.max(...vs)]; };
  const [a,b] = range(i), [c,d] = range(i+6);
  if (Math.abs(a-c)>1e-5 || Math.abs(b-d)>1e-5 || (previousFoamEnd !== undefined && Math.abs(a-previousFoamEnd)>1e-5)) foamContinuous=false;
  previousFoamEnd=b;
}
t('текстура прибоя непрерывна на изгибах берега', foamContinuous);
t('чанки мира собраны', W.chunks.length > 100, `${W.chunks.length}`);
const facades:THREE.Object3D[]=[];
W.root.traverse(o=>{if(typeof o.userData.matKey==='string' && o.userData.matKey.startsWith('facade:')) facades.push(o);});
t('фасады используют плоские текстуры с окнами', facades.length>0 && facades.every(o=>!!(o as THREE.Mesh).material));
let volumeWindows=0;W.root.traverse(o=>{if(o.name==='building-windows-lit'||o.name==='building-windows-dark')volumeWindows++;});
t('объёмные оконные инстансы больше не строятся',volumeWindows===0);
t('щитов в геометрии столько же, сколько в лейауте', W.billboards.length === L.billboards.length, `${W.billboards.length}`);
t('у щитов есть лицевые панели', W.billboards.every((b) => b.mesh && b.mesh.isMesh));
const heights = W.billboards.map((b) => b.mesh.position.y);
t('панели висят над землёй', Math.min(...heights) > 3, `низ ${Math.min(...heights).toFixed(1)} м`);
t('панели не выше столбов', W.billboards.every((b) => {
  const def = L.billboards.find((d) => d.id === b.id)!;
  return b.mesh.position.y + def.h / 2 <= 3.2 + def.h + 0.7;
}));
t('все панели повёрнуты лицом к дороге', W.billboards.every((b) => {
  const def = L.billboards.find((d) => d.id === b.id)!;
  return Math.abs(b.mesh.rotation.y - def.rot) < 1e-6;
}));
t('светофоры в парке не строятся', W.lights.every((l) => {
  const bp = L.bigParks[0];
  return !(l.x > bp.x0 - 1 && l.x < bp.x1 + 1 && l.z > bp.z0 - 1 && l.z < bp.z1 + 1);
}), `${W.lights.length} перекрёстков со светофором`);

const beachLot = L.lots.find(l => l.name === 'Парковка у пляжа');
t('у пляжа размечены 20 мест и оставлен свободный въезд', !!beachLot && beachLot.spaces.length === 20 && beachLot.spaces.every(s => s.z !== 455 || Math.abs(s.x + 132) >= 10));
t('рабочий автобус не перекрывает декоративный', !L.staticVehicles.some(v => v.tag === 'bus-depot'));

W.root.updateMatrixWorld(true);
const ground: THREE.Object3D[] = [];
W.root.traverse(o => { if (o.userData.matKey === 'tex:grass' || o.userData.matKey === 'tex:asphalt') ground.push(o); });
const ray = new THREE.Raycaster();
// Inspect the actual batched boardwalk geometry, not just the prop position:
// every plank must lie in the jetty's forward direction and reach the water.
const jetty = L.props.find(p => p.t === 'jetty');
const boardwalk: THREE.Object3D[] = [];
W.root.traverse(o => { if (o.userData.matKey === 'tex:boardwalk') boardwalk.push(o); });
if (jetty) {
  const a = jetty.r ?? 0, dx = Math.sin(a), dz = Math.cos(a), start = 2.4;
  const endX = jetty.x + dx * (start + 6), endZ = jetty.z + dz * (start + 6);
  const hits = Array.from({length:6},(_,i) => {
    const along = start + i * 1.2;
    ray.set(new THREE.Vector3(jetty.x + dx * along, 1, jetty.z + dz * along), new THREE.Vector3(0,-1,0));
    return ray.intersectObjects(boardwalk,false).some(hit => Math.abs(hit.point.y - .22) < .005);
  });
  t('доски схода повёрнуты к воде и соединены с берегом', L.river.depth(jetty.x,jetty.z) === 0 && L.river.depth(endX,endZ) > 0 && hits.every(Boolean), `${hits.filter(Boolean).length}/6 досок`);
} else t('сход к воде существует', false);
let covered = 0;
for (const pool of L.pools) {
  ray.set(new THREE.Vector3(pool.x, 2, pool.z), new THREE.Vector3(0, -1, 0));
  if (ray.intersectObjects(ground, false).some(hit => hit.point.y > -0.1)) covered++;
}
t('земля не перекрывает городские бассейны', covered === 0, `закрыто ${covered} из ${L.pools.length}`);

console.log(fail ? `✗ провалов: ${fail}` : '✓ геометрия мира в порядке');
process.exit(fail ? 1 : 0);
}
void main();
