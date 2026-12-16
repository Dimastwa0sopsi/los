// Inspect the actual batched geometry and the unchanged collision layout.
// Browser movement is covered separately by beach-sports-browser-check.cjs.
import './domstub';
import { strict as assert } from 'node:assert';
import * as THREE from 'three';
import { BeachNavigation } from '../src/game/beachNavigation';
import { Collision } from '../src/game/collision';
import { pedestrianObstacle } from '../src/game/npc';
import { buildWorldMeshes } from '../src/game/worldMesh';
import { generateLayout } from '../src/game/worldgen';

async function main() {
  const layout = generateLayout();
  const col = new Collision(layout.colliders);
  const nets = layout.props.filter(p => p.t === 'volleyball').sort((a, b) => a.z - b.z);
  assert.equal(nets.length, 2);
  assert(Math.abs(nets[0].x - nets[1].x) < 1e-6);
  const x = (nets[0].x + nets[1].x) / 2, z = (nets[0].z + nets[1].z) / 2;
  const pad = layout.props.find(p => p.t === 'pave' && p.c === 'sand' &&
    Math.abs(p.z - z) < .01 && Math.abs(p.x - (x - 9)) < .01);
  assert(pad && pad.w === 7 && pad.d === 9);

  // Rendering must not mutate the archived data or the colliders used by Game.
  const unchanged = JSON.stringify({ props: layout.props, colliders: layout.colliders });
  const world = await buildWorldMeshes(layout, () => {});
  assert.equal(JSON.stringify({ props: layout.props, colliders: layout.colliders }), unchanged);
  world.root.updateMatrixWorld(true);
  const meshes = (key: string) => {
    const result: THREE.Object3D[] = [];
    world.root.traverse(o => { if (o.userData.matKey === key) result.push(o); });
    return result;
  };
  const sand = meshes('tex:sand'), cords = meshes('c:#d5dde5');
  const posts = meshes('c:#708395'), marking = meshes('c:#f5f1d9');
  const ray = new THREE.Raycaster();
  const down = (group: THREE.Object3D[], xx: number, zz: number) => {
    ray.set(new THREE.Vector3(xx, 1, zz), new THREE.Vector3(0, -1, 0));
    ray.near = 0; ray.far = 2;
    return ray.intersectObjects(group, false);
  };
  const across = (group: THREE.Object3D[], xx: number, yy: number, zz: number) => {
    ray.set(new THREE.Vector3(xx, yy, zz - 1), new THREE.Vector3(0, 0, 1));
    ray.near = 0; ray.far = 2;
    return ray.intersectObjects(group, false);
  };
  const onPad = (xx: number, zz: number) =>
    down(sand, xx, zz).some(hit => Math.abs(hit.point.y - (pad.h ?? .12)) < .001);
  assert(onPad(x, z), 'the actual sand court is not under the two nets');
  assert(!onPad(pad.x, pad.z), 'the old sand patch is still under the furniture');
  for (const side of [-1, 1]) {
    assert(down(marking, x + side * 3.35, z).some(hit => hit.point.y > (pad.h ?? .12)), 'missing long court line');
    assert(down(marking, x, z + side * 4.35).some(hit => hit.point.y > (pad.h ?? .12)), 'missing end court line');
  }

  // Conservative horizontal footprints for nearby furniture. This does not
  // attempt to prove that the entire beach has no visual intersections.
  for (const p of layout.props) {
    let rx = 0, rz = 0;
    if (p.t === 'umbrella') { rx = 1.4; rz = 1.4; }
    else if (p.t === 'sunbed' || p.t === 'lounger') {
      const c=Math.abs(Math.cos(p.r ?? 0)), s=Math.abs(Math.sin(p.r ?? 0));
      rx=(.78*c+1.9*s)/2; rz=(.78*s+1.9*c)/2;
    }
    else if (p.t === 'towel' || p.t === 'bench') {
      const a = p.t === 'towel' ? .2 : p.r ?? 0;
      const w = p.t === 'towel' ? .9 : p.w ?? 1.8, d = p.t === 'towel' ? 1.8 : p.d ?? .5;
      rx = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * d) / 2;
      rz = (Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * d) / 2;
    } else continue;
    const overlaps = p.x + rx > x - 3.5 && p.x - rx < x + 3.5 && p.z + rz > z - 4.5 && p.z - rz < z + 4.5;
    assert(!overlaps, `${p.t} overlaps the corrected court`);
  }

  for (const net of nets) {
    assert.equal(net.r, 0, 'this archived layout uses axis-aligned net colliders');
    const matching = layout.colliders.filter(b => Math.abs(b.x0 - (net.x - 3.7)) < 1e-6 &&
      Math.abs(b.x1 - (net.x + 3.7)) < 1e-6 && Math.abs(b.z0 - (net.z - .15)) < 1e-6 &&
      Math.abs(b.z1 - (net.z + .15)) < 1e-6 && b.y0 === 0 && b.y1 === 2.6);
    assert.equal(matching.length, 1, 'expected archived net collider');
    // The blocking surface is visible at both crouching and standing heights,
    // while spaces between strands remain see-through.
    for (const y of [.3, .9, 1.52, 2.4])
      assert(across(cords, net.x + 1.85, y, net.z).length > 0, `net is missing at y=${y}`);
    assert.equal(across(cords, net.x + 2.025, 1.52, net.z).length, 0, 'the net is a solid panel');
    for (const side of [-1, 1]) {
      assert(across(posts, net.x + side * 3.63, 1.6, net.z).length > 0, 'net support is not at its end');
      assert.equal(across(posts, net.x + side * 3.8, 1.6, net.z).length, 0, 'support extends outside collider');
    }
    // Check the existing collider from both sides and in several columns.
    for (const offset of [-2.8, -1.85, 0, 1.85, 2.8]) for (const direction of [-1, 1]) {
      const person = { x: net.x + offset, z: net.z - direction * 2 }; let contacts = 0;
      for (let i = 0; i < 50; i++) {
        person.z += direction * .1;
        if (col.pushCircle(person, .33, 0, 1.7, .45)) contacts++;
      }
      assert(contacts > 0 && direction * (person.z - net.z) < -.45, 'player passed through the net collider');
    }
  }

  // The court is empty of fixed pedestrian solids. The player-sized corridor
  // on each side of both nets is clear in this particular generated layout.
  let points = 0;
  for (let xx = x - 3; xx <= x + 3; xx += .5) for (let zz = nets[0].z + .55; zz < nets[1].z - .55; zz += .5) {
    assert(!pedestrianObstacle(col, xx, zz, 0), 'unexpected solid inside the court'); points++;
  }
  for (const side of [-1, 1]) {
    const person = { x: x + side * 4.5, z: nets[0].z - 2 };
    for (let i = 0; i < 120; i++) {
      person.z += .1;
      assert(!col.pushCircle(person, .33, 0, 1.7, .45), 'walking passage beside a net is blocked');
    }
    assert(person.z > nets[1].z + 1.9);
  }
  // In addition, the actual beach pathfinder can route from inside the court
  // to the areas behind each net. Check sampled segments, not only endpoints.
  const navigation = new BeachNavigation(layout), origin = { x, z };
  let routeSamples = 0;
  for (const goal of [{ x, z: nets[0].z - 2 }, { x, z: nets[1].z + 2 }]) {
    const route = navigation.route(origin, goal);
    assert(route?.length, 'no route out of the court');
    let prev = origin;
    for (const next of route) {
      const n = Math.ceil(Math.hypot(next.x - prev.x, next.z - prev.z) / .1);
      for (let i = 0; i <= n; i++) {
        const t = n ? i / n : 0;
        assert(!pedestrianObstacle(col, prev.x + t * (next.x - prev.x), prev.z + t * (next.z - prev.z), 0));
        routeSamples++;
      }
      prev = next;
    }
    assert(Math.hypot(prev.x - goal.x, prev.z - goal.z) < .001);
  }
  console.log(`✓ пляжная спортплощадка: покрытие и сетки на месте, ${points} точек внутри и ${routeSamples} проб маршрутов к выходам`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
