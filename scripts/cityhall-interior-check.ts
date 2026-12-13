import './domstub';
import {strict as assert} from 'node:assert';
import * as THREE from 'three';
import {generateLayout} from '../src/game/worldgen';
import {buildInterior} from '../src/game/interiors';
import {Collision} from '../src/game/collision';

const layout=generateLayout(), it=buildInterior('cityhall',{layout});
let interiorSign=false;
it.group.traverse(o=>{if(o.userData.matKey==='sign:МЭРИЯ ЛОС-ГОРОДА|#1e3a8a')interiorSign=true;});
assert(interiorSign,'the blue interior city-hall sign stays in place');
const map=it.group.getObjectByName('cityhall-map') as THREE.Mesh;
assert(map?.isMesh,'the actual layout map is present');
const material=map.material as THREE.MeshBasicMaterial;
assert(material.map?.isCanvasTexture);assert.equal((material.map!.image as HTMLCanvasElement).width,1024);
assert(Math.abs(map.rotation.y+Math.PI/2)<1e-9,'map faces the public hall on the side wall');
assert(it.acts.some(a=>a.action==='city_laws'));assert(it.acts.some(a=>a.action==='city_fines'));
assert(it.acts.some(a=>a.action==='mayor_closed'));
const ox=(it.bounds.x0+it.bounds.x1)/2,oz=(it.bounds.z0+it.bounds.z1)/2,col=new Collision(it.colliders);
assert(col.solidAt(ox-9,1,oz-7.5),'mayor office door blocks its doorway');
// Walk step-by-step with the same collision radius and step height as Game.
let y=0;
for(let z=-1.7;z>=-9.4;z-=.04){
 const p={x:ox,z:oz+z};col.pushCircle(p,.33,y,1.7,.45);
 assert(Math.abs(p.x-ox)<.02 && Math.abs(p.z-(oz+z))<.02,`stair blocked at ${z}, height ${y}`);
 y=col.groundAt(p.x,p.z,y,.45,.25);
}
assert.equal(y,3,'stairs reach the landing');
let disposed=0;map.geometry.addEventListener('dispose',()=>disposed++);material.addEventListener('dispose',()=>disposed++);material.map!.addEventListener('dispose',()=>disposed++);
it.dispose();assert.equal(disposed,3,'the dynamic map owns and disposes its canvas texture');
const hall=buildInterior('hall');assert(hall.acts.some(a=>a.action==='notice_board'));
assert(hall.colliders.some(c=>Math.abs(c.z0-(oz-1.31))<.01 && Math.abs(c.z1-(oz-1.17))<.01 && c.y0===3),'landing rail is at the floor edge');
hall.dispose();
console.log('✓ мэрия и подъезд: настоящая карта, дверь, законы, штрафы, проход по лестнице и край перил');
