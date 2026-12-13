import './domstub';
import { strict as assert } from 'node:assert';
import * as THREE from 'three';
import droid from 'three/examples/fonts/droid/droid_sans_bold.typeface.json';
import { generateLayout, type Building } from '../src/game/worldgen';
import { buildWorldMeshes } from '../src/game/worldMesh';
import { roofSignLabel, selectBuildingSigns, wallSign } from '../src/game/roofSigns';
import { KIOSK_TYPES } from '../src/game/data';

async function main() {
  const layout = generateLayout();
  const allNamed = layout.buildings.filter(b => roofSignLabel(b) !== null);
  const chosen = selectBuildingSigns(layout.buildings);
  const buildings = allNamed.filter(b => chosen.has(b.id));
  const byId = new Map(layout.buildings.map(b => [b.id, b]));
  assert(allNamed.length > 500, 'residential complexes and establishments are eligible');
  assert(buildings.length > 30 && buildings.length < allNamed.length * 0.8, 'duplicates are reduced, not removed wholesale');
  assert.deepEqual([...chosen], [...selectBuildingSigns(layout.buildings)], 'selection is deterministic');
  assert.equal(roofSignLabel(layout.buildings.find(b => b.kind === 'cityhall')!), 'МЭРИЯ');
  assert(buildings.some(b => b.kind === 'vshop' && b.roof === 'gable'));
  assert(buildings.some(b => b.kind === 'apartment' && b.name.startsWith('ЖК')));
  assert.equal(roofSignLabel(layout.buildings.find(b => b.kind === 'apartment' && b.name === 'Дом-панелька')!), null);
  for (const kind of ['house', 'vhouse', 'garage', 'greenhouse', 'banya'] as const) {
    assert(layout.buildings.filter(b => b.kind === kind).every(b => roofSignLabel(b) === null), `${kind}: ordinary homes/outbuildings get no roof title`);
  }
  for (const b of buildings) for (const ch of roofSignLabel(b)!) {
    assert(ch in droid.glyphs, `font is missing ${JSON.stringify(ch)} from ${b.name}`);
  }
  for (const k of layout.kiosks) for (const ch of KIOSK_TYPES[k.type].name.toLocaleUpperCase('ru-RU')) {
    assert(ch in droid.glyphs, `font is missing ${JSON.stringify(ch)} from kiosk ${k.id}`);
  }
  const world = await buildWorldMeshes(layout, () => {});
  const seen = new Map<number, { mesh: THREE.InstancedMesh; index: number }>();
  const seenKiosks = new Set<number>();
  const geometries = new Set<THREE.BufferGeometry>();
  const matKeys: string[] = [];
  const comfortFrames = new Map(layout.buildings.filter(b => b.comfort).map(b => [b.id, {building:b, vertices:0, above:0}]));
  world.root.traverse(o => {
    const mesh = o as THREE.InstancedMesh;
    if (typeof o.userData.matKey === 'string') matKeys.push(o.userData.matKey);
    if (o.userData.matKey === 'c:#e5e8e8' && mesh.geometry) {
      const p = mesh.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) for (const item of comfortFrames.values()) {
        const b=item.building, x=p.getX(i), y=p.getY(i), z=p.getZ(i);
        if (Math.abs(x-b.x)<=b.w/2+.3 && Math.abs(Math.abs(z-b.z)-b.d/2-.14)<.08 && y>=3) {
          item.vertices++; if (y>b.h+1e-4) item.above++;
        }
      }
    }
    if (!mesh.isInstancedMesh || !Array.isArray(o.userData.roofSignIds)) return;
    assert(o.parent?.name.startsWith('chunk ') || o.parent === world.auctionGroup, 'letters participate in chunk/auction visibility');
    assert.equal(mesh.userData.roofSignIds.length, mesh.count);
    assert.equal(mesh.userData.roofSignKinds.length, mesh.count);
    geometries.add(mesh.geometry);
    const box = mesh.geometry.boundingBox;
    assert(box && box.max.x > box.min.x && box.max.y > box.min.y && box.max.z - box.min.z > 0.1, 'letters are extruded, not a flat texture');
    for (const [index, id] of (mesh.userData.roofSignIds as number[]).entries()) {
      const matrix = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), scale = new THREE.Vector3();
      mesh.getMatrixAt(index, matrix); matrix.decompose(pos, q, scale);
      const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      const width = (box.max.x - box.min.x) * scale.x;
      if (mesh.userData.roofSignKinds[index] === 'kiosk') {
        const k = layout.kiosks.find(v => v.id === id)!;
        assert(k && !seenKiosks.has(id), 'one roof sign per kiosk');
        assert.equal(mesh.userData.roofSignLabel, KIOSK_TYPES[k.type].name.toLocaleUpperCase('ru-RU'));
        assert(facing.x * Math.sin(k.a) + facing.z * Math.cos(k.a) > 0.9999, `kiosk ${id}: faces its counter`);
        assert(pos.y > 2.725 && width <= 2.55 + 1e-5, `kiosk ${id}: above and within the roof`);
        assert(Math.hypot(pos.x - k.x, pos.z - k.z) < 1, `kiosk ${id}: over the roof`);
        seenKiosks.add(id);
        continue;
      }
      assert.equal(mesh.userData.roofSignKinds[index], 'building');
      const b = byId.get(id)!;
      assert(b && !seen.has(id), 'one roof sign per selected building');
      assert.equal(mesh.userData.roofSignLabel, roofSignLabel(b));
      assert(facing.x * Math.sin(b.door.a) + facing.z * Math.cos(b.door.a) > 0.9999, `${b.name}: faces its entrance`);
      if (wallSign(b)) {
        const depth = Math.abs(Math.cos(b.door.a)) > 0.5 ? b.d : b.w;
        assert(pos.y > 0 && pos.y + (box.max.y - box.min.y) * scale.y <= b.h - 0.99, `${b.name}: below roofline on facade`);
        assert(Math.abs((pos.x-b.x)*Math.sin(b.door.a)+(pos.z-b.z)*Math.cos(b.door.a) - (depth/2+0.32)) < 1e-4, `${b.name}: on entrance facade`);
      } else assert(pos.y > b.h, `${b.name}: above the roof`);
      const frontWidth = Math.abs(Math.cos(b.door.a)) > 0.5 ? b.w : b.d;
      assert(width <= frontWidth - 0.8 + 1e-5, `${b.name}: fits the roof width`);
      seen.set(id, { mesh, index });
    }
  });
  assert.equal(seen.size, buildings.length); assert(buildings.every(b => seen.has(b.id)));
  assert.equal(seenKiosks.size, layout.kiosks.length); assert(layout.kiosks.every(k => seenKiosks.has(k.id)));
  for (const k of layout.kiosks) {
    const kt = KIOSK_TYPES[k.type];
    assert(!matKeys.includes(`sign:${kt.name}|${kt.color}`), `${kt.name}: no old kiosk plaque`);
  }
  for (const {building,vertices,above} of comfortFrames.values()) {
    assert(vertices>0, `${building.name}: facade frames were checked`);
    assert.equal(above,0,`${building.name}: facade frames must not obscure rooftop letters`);
  }
  console.log(`  selected=${seen.size}, eligible=${allNamed.length}, shared geometries=${geometries.size}`);
  assert(geometries.size < seen.size, 'repeated names share geometry for mobile memory');
  for (const kind of ['cityhall', 'police', 'hospital', 'bank', 'vshop', 'parkade', 'auction'] as const) {
    const b: Building = layout.buildings.find(v => v.kind === kind)!;
    assert(seen.has(b.id), `${kind} gets a rooftop sign`);
    assert(!matKeys.some(k => k.startsWith(`sign:${b.name}|`)), `${kind}: no old facade name plaque`);
  }
  assert(!matKeys.some(k => k.startsWith('sign:P · ПАРКИНГ «ЯРУС»|') || k.startsWith('sign:УЮТНЫЙ · ПОДЪЕЗД|')));
  assert.equal(world.auctionGroup.visible, false, 'auction and its sign stay hidden offline');
  assert(world.auctionGroup.children.some(c => Array.isArray(c.userData.roofSignIds)));
  console.log(`✓ 3D-вывески: ${seen.size} из ${allNamed.length} зданий и ${seenKiosks.size} ларьков, ${geometries.size} общих геометрий; фасады, крыши и кириллица`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
