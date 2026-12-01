import './domstub';
import {strict as assert} from 'node:assert';
import * as THREE from 'three';
import {VehicleModel} from '../src/game/vehicleModel';
import {VEHICLES} from '../src/game/data';
function contains(item:{tpl:THREE.BufferGeometry;m:THREE.Matrix4}, point:THREE.Vector3){
 if(!item.tpl.boundingBox)item.tpl.computeBoundingBox();
 return item.tpl.boundingBox!.containsPoint(point.clone().applyMatrix4(item.m.clone().invert()));
}
for(const spec of Object.values(VEHICLES).filter(s=>s.body==='van')){
 const m=new VehicleModel(spec.id),L=spec.len,W=spec.wid,H=spec.hei,belt=H*.45;
 const chassis=m.parts.filter(p=>p.name==='chassis').flatMap(p=>p.items);
 const posts=[-L*.46,-L*.31,-L*.08,L*.12,L*.32];
 for(const side of [-1,1]) for(let i=0;i<posts.length-1;i++){
  const z=(posts[i]+posts[i+1])/2,y=(belt+.31+H-.25)/2;
  assert(!chassis.some(part=>contains(part,new THREE.Vector3(side*(W/2-.07),y,z))),`${spec.id} окно перекрыто кузовом`);
  const p=m.glassPanes.find(p=>p.side===(side>0?'left':'right')&&Math.abs(p.m.elements[14]-z)<1e-6);assert(p,`${spec.id} нет бокового стекла`);
 }
 for(const side of [-1,1]){
  const x=side*(W/2-.14+.04)/2,y=(belt+.31+H-.25)/2;
  assert(!chassis.some(part=>contains(part,new THREE.Vector3(x,y,-L/2+.06))),`${spec.id} заднее окно перекрыто`);
 }
 assert.equal(m.glassPanes.filter(p=>p.side==='front').length,1);
 assert.equal(m.glassPanes.filter(p=>p.side==='rear').length,2);
 const y=(belt+.31+H-.25)/2,z=(posts[2]+posts[3])/2;
 const target=m.glassPanes.find(p=>p.side==='left'&&Math.abs(p.m.elements[14]-z)<1e-6)!;
 assert.equal(m.breakWindowAt(W/2,y,z),'left');assert(target.broken);assert.equal(m.glassPanes.filter(p=>p.broken).length,1);
 m.setLights(true);assert(target.broken);
 const brokenIndex=m.glassPanes.indexOf(target), oldMeshes=m.glassPanes.map(p=>p.mesh).filter(Boolean);
 m.applyTuning({...m.tuning,rims:1});assert.equal(m.glassPanes.filter(p=>p.broken).length,1);assert(m.glassPanes[brokenIndex].broken);
 assert(oldMeshes.every(mesh=>!mesh!.parent),'старые стёкла удалены при перестройке');
 m.repairGlass();assert.equal(m.glassLeft(),m.glassPanes.length);
 // После полной перестройки разбитое стекло не имело меша до ремонта.
 assert(m.glassPanes.every(p=>p.mesh?.visible),`${spec.id}: ремонт восстанавливает все стёкла`);
 assert(m.setExperimentalTrunkAnimation(true));assert(m.body.getObjectByName('experimental-trunk-pivot'));
 m.dispose();
}
for(const spec of Object.values(VEHICLES).filter(s=>s.body==='bus')){
 const m=new VehicleModel(spec.id),L=spec.len,W=spec.wid,H=spec.hei,belt=H*.49,roof=H*.88;
 const chassis=m.parts.filter(p=>p.name==='chassis').flatMap(p=>p.items);
 assert(chassis.some(part=>contains(part,new THREE.Vector3(0,(.56+belt)/2,L/2-.07))),`${spec.id}: отсутствует передняя панель`);
 assert(!chassis.some(part=>contains(part,new THREE.Vector3(0,(belt+roof)/2,L/2-.06))),`${spec.id}: лобовое перекрыто`);
 for(const sx of [-1,1])assert(chassis.some(part=>contains(part,new THREE.Vector3(sx*(W/2-.06),(belt+roof)/2,L/2-.06))),`${spec.id}: нет стойки`);
 assert(m.glassPanes.some(p=>p.side==='front'));assert(m.setExperimentalTrunkAnimation(true));assert(m.body.getObjectByName('experimental-trunk-pivot'));
 m.breakWindow('front');m.setLights(true);assert(m.glassPanes.find(p=>p.side==='front')!.broken);
 m.applyTuning({...m.tuning,rims:1});assert(m.glassPanes.find(p=>p.side==='front')!.broken);
 m.repairGlass();assert(m.glassPanes.find(p=>p.side==='front')!.mesh?.visible);m.dispose();
}
for(const id of ['lada','titan']){
 const m=new VehicleModel(id);assert(m.breakWindow('front'));const count=m.glassPanes.length;
 const old=m.glassPanes.map(p=>p.mesh).filter(Boolean);m.applyTuning({...m.tuning,rims:1});
 assert.equal(m.glassPanes.length,count);assert(m.glassPanes.find(p=>p.side==='front')!.broken);assert(old.every(mesh=>!mesh!.parent));
 m.repairGlass();assert(m.glassPanes.every(p=>p.mesh?.visible));m.dispose();
}
console.log('✓ автобусы: передняя панель и открытое лобовое; микроавтобусы: отдельные проёмы, стёкла и повреждения');
