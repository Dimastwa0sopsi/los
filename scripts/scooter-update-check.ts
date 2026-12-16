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

const compact = new Vehicle('s_ess','player'), beast = new Vehicle('dualtron_x200','player');
const sizeOf=(v:Vehicle)=>{v.model.group.updateMatrixWorld(true);return new THREE.Box3().setFromObject(v.model.group).getSize(new THREE.Vector3());};
const little=sizeOf(compact), large=sizeOf(beast);
assert(VEHICLES.s_ess.sc?.frontDrive);
assert(little.x < large.x*.6 && little.y < large.y*.7 && little.z < large.z*.7, `compact vs beast silhouettes: ${little.toArray()} / ${large.toArray()}`);
assert.equal(Math.round(VEHICLES.s_ess.maxSpeed*3.6),18);
compact.speed=4; compact.wheelie=.23;
const initial=compact.speed;
for(let i=0;i<90;i++) playerDrive(compact,{...input,wheelie:true},1/60,clear,false,()=>false);
assert(compact.wheelie>.08 && compact.speed < initial, 'throttle cannot accelerate while the driven front wheel is raised');
for(let i=0;i<480;i++) playerDrive(compact,{...input,wheelie:false},1/60,clear,false,()=>false);
assert(compact.wheelie<.08 && compact.speed>4.5, 'power returns after the wheel touches down');
const other=new Vehicle('dualtron_victor','player');other.speed=4;other.wheelie=.23;
for(let i=0;i<30;i++)playerDrive(other,{...input,wheelie:true},1/60,clear,false,()=>false);
assert(other.speed>4, 'front-drive limitation does not affect other scooters');
const shapes=new Set<string>();
for(const spec of Object.values(VEHICLES).filter(s=>s.forSale==='scooter')) {
  const c=spec.sc!;shapes.add([c.r,c.deck,c.deckWidth,c.handleHeight,c.seat,c.dual,c.style].join('|'));
}
assert(shapes.size>=22, `catalogue has distinct silhouettes (${shapes.size})`);
compact.dispose(); beast.dispose(); other.dispose();
console.log(`✓ compact front-drive stunt loses power; power recovers on landing; ${shapes.size} distinct scooter silhouettes`);

// The handlebar and screen must turn with the wheel, in the same direction
// as the actual trajectory, and survive lighting/tuning rebuilds.
for(const spec of Object.values(VEHICLES).filter(s=>s.body==='scooter')) {
  const v=new Vehicle(spec.id,'player');
  const pivot=v.model.group.getObjectByName('scooter-steering');
  const display=v.model.group.getObjectByName('scooter-instrument-display');
  assert(pivot && display && display.parent===pivot,`${spec.id}: steering and display attached`);
  const front=v.model.frontWheels[0];assert(front);
  for(const turn of [-1,1,0]) {
    v.model.animate(0,turn);
    assert.equal(pivot.rotation.y,-turn*.5,`${spec.id}: handlebar angle`);
    assert.equal(front.rotation.y,pivot.rotation.y,`${spec.id}: wheel follows handlebar`);
  }
  v.model.animate(0,1);v.model.setLights(true);
  assert.equal(display.parent,pivot);assert.equal(pivot.rotation.y,-.5);
  assert(pivot.children.some(o=>(o as THREE.Mesh).isMesh && o!==display),`${spec.id}: steering mesh survived rebuild`);
  v.model.applyTuning({...v.model.tuning,rims:v.model.tuning.rims+1});
  const rebuilt=v.model.group.getObjectByName('scooter-steering');assert(rebuilt && rebuilt!==pivot);
  v.model.animate(0,-1);
  assert.equal(rebuilt.rotation.y,.5);assert.equal(v.model.frontWheels[0].rotation.y,.5);
  v.dispose();
}
for(const steer of [-1,1]) {
  const v=new Vehicle('scooter','player');v.speed=4;
  for(let i=0;i<60;i++) playerDrive(v,{...input,steer},1/60,clear,false,()=>false);
  v.sync();
  assert(Math.sign(v.heading)===-steer, 'body rotates toward actual turn');
  assert(Math.sign(v.model.group.rotation.y)===-steer, 'visible scooter follows its heading');
  assert(Math.sign(v.model.frontWheels[0].rotation.y)===-steer, 'wheel matches trajectory');
  v.dispose();
}
console.log('✓ all scooter handlebars, screens and front wheels follow left/right steering and survive rebuilds');
