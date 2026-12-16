import './domstub';
import { generateLayout, COMFORT_TOWN, astar } from '../src/game/worldgen';
import { buildInterior, interiorForBuilding } from '../src/game/interiors';
import { Collision } from '../src/game/collision';
import {segDist} from '../src/game/config';
import {parkingMarkHeight} from '../src/game/worldMesh';
import { strict as assert } from 'node:assert';
const L = generateLayout();
const towers = L.buildings.filter(b => b.comfort);
const shops = L.buildings.filter(b => b.name.includes('«Уютный»') && !b.comfort);
assert.equal(towers.length, 6); assert.equal(shops.length, 4);
assert(towers.every(b => b.kind === 'apartment' && b.enter && interiorForBuilding(b.kind) === 'hall'));
assert(shops.every(b => b.enter && interiorForBuilding(b.kind)));
assert(L.lots.some(l => l.name.includes('Уютный') && l.spaces.length >= 20));
for (const b of [...towers, ...shops]) {
  assert(b.x >= COMFORT_TOWN.x0 && b.x <= COMFORT_TOWN.x1 && b.z >= COMFORT_TOWN.z0 && b.z <= COMFORT_TOWN.z1);
  assert(!L.colliders.some(c => c.tag !== 'b' + b.id && c.y1 > 1 && b.door.x > c.x0 - .35 && b.door.x < c.x1 + .35 && b.door.z > c.z0 - .35 && b.door.z < c.z1 + .35), `${b.name}: заблокирован вход`);
}
const townNode=L.nodes.find(n=>n.x===1250 && n.z===-190); const cityNode=L.nodes.find(n=>n.gi===18 && n.gj===0);
assert(townNode && cityNode && astar(L, cityNode.id, townNode.id), 'нет связи с городом');
// Parking stripes sit above the actual driveway and cars do not block the approach.
const lot=L.lots.find(l=>l.name==='Парковка «Уютный»')!;
const pave=L.props.find(p=>p.t==='driveway' && p.x===1180 && p.z===-48)!;
assert(pave && pave.d===26 && pave.z-pave.d/2<=-60.5,'парковка не соединяется с дорогой');
assert(parkingMarkHeight(lot.name)-.01>.04,'разметка скрыта под покрытием парковки');
assert(lot.spaces.every(s=>s.z===-42 && s.x>=lot.x0+2 && s.x<=lot.x1-2));
for(const s of lot.spaces) assert(!L.colliders.some(c=>c.y1>.5 && s.x+1>c.x0 && s.x-1<c.x1 && s.z+2.5>c.z0 && s.z-2.5<c.z1),'место парковки занято препятствием');
// Each entrance has a clear path whose end reaches the correct road edge.
for(const b of [...towers,...shops]){
 const p=L.props.find(p=>p.t==='path' && Math.abs(p.x-b.door.x)<.01 && Math.abs(p.z-(b.door.z+(b.comfort?-125:-194.4))/2)<.05);
 assert(p && p.w===2.2,`нет дорожки к входу ${b.name}`);
 for(let z=p.z-p.d!/2+.4;z<p.z+p.d!/2-.4;z+=.5){
  assert(!L.colliders.some(c=>c.tag!=='b'+b.id && c.y1>.5 && b.door.x+.35>c.x0 && b.door.x-.35<c.x1 && z+.35>c.z0 && z-.35<c.z1),`дорожка заблокирована ${b.name}`);
 }
}
const mine=L.buildings.find(b=>b.kind==='mine')!;assert.equal(mine.id,1189,'идентификатор старой шахты изменился');
const mineEnd=L.nodes.find(n=>n.x===1450 && n.z===-140)!;
assert(mineEnd && townNode && astar(L,townNode.id,mineEnd.id),'к шахте нет связанного маршрута');
assert(Math.abs(mineEnd.x-mine.door.x)<.01 && Math.abs(mineEnd.z-mine.door.z)<14,'дорога не доходит до площадки входа');
for(const s of L.roadSegments.filter(s=>Math.min(s.ax,s.bx)>=1250 && Math.max(s.ax,s.bx)<=1450 && Math.min(s.az,s.bz)>=-190 && Math.max(s.az,s.bz)<=-140 && Math.max(s.ax,s.bx)>1250)){
 for(let t=0;t<=1;t+=.02){const x=s.ax+(s.bx-s.ax)*t,z=s.az+(s.bz-s.az)*t;
  assert(!L.colliders.some(c=>c.y1>.6 && x+3>c.x0 && x-3<c.x1 && z+3>c.z0 && z-3<c.z1),'дорога к шахте перекрыта');
 }
}
const greenery=L.props.filter(p=>p.v===90812);assert(greenery.length>=50,'добавлено слишком мало природы');
for(const p of greenery){
 assert(!L.roadSegments.some(s=>segDist(p.x,p.z,s.ax,s.az,s.bx,s.bz).d<s.w/2+7),'дерево слишком близко к дороге');
 assert(!L.props.some(q=>(q.t==='path'||q.t==='driveway') && Math.abs(p.x-q.x)<(q.w??3)/2+4 && Math.abs(p.z-q.z)<(q.d??3)/2+4),'дерево на дорожке или проезде');
 assert(!L.lots.some(q=>p.x>q.x0-5 && p.x<q.x1+5 && p.z>q.z0-5 && p.z<q.z1+5),'дерево на парковке');
}
// All four bays stay clear; in a standard block the central lane connects
// both streets and a parked car never occupies an entrance threshold.
for (const p of L.props.filter(p=>p.t==='courtpark')) {
  assert.equal(p.d,12);
  for (const dx of [-6.5,6.5]) for (const dz of [-3,3]) {
    const x=p.x+dx,z=p.z+dz;
    assert(!L.colliders.some(c=>c.y1>.55 && c.y0<1.5 && x+1.2>c.x0 && x-1.2<c.x1 && z+2.3>c.z0 && z-2.3<c.z1), 'парковочное место занято');
    assert(!L.buildings.some(b=>b.kind==='apartment' && Math.abs(x-b.door.x)<1.8 && Math.abs(z-b.door.z)<2.8),'машина закрывает подъезд');
  }
  if(p.z>=0)for(let z=p.z-23;z<=p.z+23;z+=.5)
    assert(!L.colliders.some(c=>c.y1>.6 && c.y0<1.5 && p.x+1.1>c.x0 && p.x-1.1<c.x1 && z+.1>c.z0 && z-.1<c.z1),'дворовой проезд заблокирован');
}
assert(!L.buildings.some(b=>b.kind==='ozgim'),'OZGIM заменён обычными магазинами одежды');
const it = buildInterior('hall', { seed: 1 });
const col = new Collision(it.colliders,4);
const cx = (it.bounds.x0+it.bounds.x1)/2, cz=(it.bounds.z0+it.bounds.z1)/2;
for (let z=5.8,y=0; z>=-2.2; z-=.05) {
  const p={x:cx+2.9,z:cz+z}; col.pushCircle(p,.33,y,1.7,.45);
  assert(Math.abs(p.x-(cx+2.9))<.02 && Math.abs(p.z-(cz+z))<.02, `лестница заблокирована на ${z}`);
  y=col.groundAt(p.x,p.z,y,.45,.25);
  if(z < -2.1) assert.equal(y,3);
}
for (const key of ['apt0','apt1','apt2','apt3','apt4','apt5','lift0','lift1','lift2']) {
  const p=it.doorSpots[key]; assert(p, `нет точки ${key}`);
  assert(!col.solidAt(p.x,p.y+1,p.z), `${key}: точка внутри стены`);
}
assert.equal(it.doorSpots.lift0.y,0); assert.equal(it.doorSpots.lift1.y,3); assert.equal(it.doorSpots.lift2.y,6);
let y=3;
for(let z=-1.8;z<=5.4;z+=.05) {
  const p={x:cx-2.9,z:cz+z};col.pushCircle(p,.33,y,1.7,.45);
  assert(Math.abs(p.x-(cx-2.9))<.02 && Math.abs(p.z-(cz+z))<.02,`вторая лестница заблокирована ${z}, y=${y}`);
  y=col.groundAt(p.x,p.z,y,.45,.25);
}
assert.equal(y,6,'лестница до третьего этажа');
it.dispose(); console.log('✓ «Уютный»: дома, магазины, парковка, дороги и подъезд');
