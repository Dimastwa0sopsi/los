import './domstub';
import { strict as assert } from 'node:assert';
import * as THREE from 'three';
import { Vehicle, playerDrive } from '../src/game/vehicles';
import { VEHICLES } from '../src/game/data';
import type { Collision } from '../src/game/collision';

const clear = { pushCircle: () => null, groundAt: () => 0 } as unknown as Collision;
const input = { throttle: 1, brake: 0, steer: 0, handbrake: false, wheelie: false, up: 0 };
for (const [id, expected] of [['dualtron_mini',65],['dualtron_victor',100],['dualtron_thunder',140],['dualtron_x200',200]] as const) {
  const spec = VEHICLES[id];
  assert.equal(spec.forSale, 'scooter'); assert.equal(spec.body, 'scooter'); assert(spec.sc?.premium);
  assert.equal(Math.round(spec.maxSpeed * 3.6), expected);
  const v = new Vehicle(id, 'player');
  const wheels = v.model.wheels;
  assert(wheels.length >= 2, `${id}: both wheels exist`);
  for (const w of wheels) {
    assert(Number.isFinite(w.position.y) && w.position.y > 0 && Math.abs(w.position.x) < 0.6);
  }
  v.model.group.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(v.model.group).getSize(new THREE.Vector3());
  assert(size.x > 0.2 && size.x < 1.3 && size.y > 0.7 && size.y < 2.2 && size.z > .8 && size.z < 2.5, `${id}: sensible model size ${size.toArray()}`);
  let peak = 0;
  for (let i = 0; i < 6000; i++) {
    playerDrive(v, input, 1 / 60, clear, false, () => false);
    peak = Math.max(peak, v.speed * 3.6);
  }
  assert(peak >= expected - .2 && peak <= expected + .01, `${id}: advertised ${expected}, reached ${peak}`);
  assert(Number.isFinite(v.x) && Number.isFinite(v.z));
  console.log(`✓ ${spec.name}: ${peak.toFixed(1)} км/ч, геометрия и работающая физика`);
  v.dispose();
}
