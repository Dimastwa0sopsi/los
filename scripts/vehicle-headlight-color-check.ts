import './domstub';
import {strict as assert} from 'node:assert';
import * as THREE from 'three';
import {VehicleModel} from '../src/game/vehicleModel';
import {defaultTuning} from '../src/game/data';

const colors=['#fff8e0','#cfe8ff','#7fb2ff','#ffd27f','#c084fc'];
for (const id of ['lada','titan','bus','strizh']) for (const color of colors) {
 const model=new VehicleModel(id,'#223344',{...defaultTuning(),lights:color});
 const keys=()=>new Set(model.meshes.map(m=>m.userData.matKey));
 assert(keys().has('glow:#e8e4cf'),`${id} ${color}: выключенные фары`);
 model.setLights(true);
 assert(keys().has('glow:'+color),`${id} ${color}: включённые фары потеряли цвет`);
 assert.equal(model.headlightColor(),color,`${id}: цвет луча`);
 model.setLights(false);assert(keys().has('glow:#e8e4cf'));
 model.setLights(true);assert(keys().has('glow:'+color));model.dispose();
}
const rainbow=new VehicleModel('lada','#223344',{...defaultTuning(),rainbow:true});
rainbow.setLights(true);rainbow.updateRainbow(1);
const mesh=rainbow.meshes.find(m=>m.userData.matKey==='vehicle:rainbow-head')!;
const beam=new THREE.Color().set(rainbow.headlightColor());
assert(beam.equals((mesh.material as THREE.MeshBasicMaterial).color),'луч должен совпадать с цветом фар');
const previous=beam.getHex();rainbow.updateRainbow(2);beam.set(rainbow.headlightColor());assert.notEqual(beam.getHex(),previous,'луч меняет цвет со временем');
rainbow.applyTuning({...defaultTuning(),lights:'#7fb2ff'});assert.equal(rainbow.headlightColor(),'#7fb2ff');
rainbow.dispose();
console.log('✓ фары: цвет тюнинга включён и выключен, совпадение радужного луча с фарами');
