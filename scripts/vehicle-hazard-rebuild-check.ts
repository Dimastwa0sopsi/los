import './domstub';
import {strict as assert} from 'node:assert';
import {VehicleModel} from '../src/game/vehicleModel';
import {defaultTuning} from '../src/game/data';

for (const id of ['lada','titan','bus','strizh']) {
 const model=new VehicleModel(id), indicators=()=>model.meshes.filter(m=>m.userData.matKey==='vehicle:hazard');
 const marker=()=>model.meshes.find(m=>m.userData.matKey==='glow:#f59e0b');
 assert(indicators().length,`${id}: поворотники не найдены`);
 const items=model.parts.flatMap(p=>p.items.filter(i=>i.mat==='vehicle:hazard'));
 assert(items.some(i=>i.m.elements[14]>0) && items.some(i=>i.m.elements[14]<0),`${id}: поворотники нужны спереди и сзади`);
 assert(items.some(i=>i.m.elements[12]>0) && items.some(i=>i.m.elements[12]<0),`${id}: поворотники нужны с обеих сторон`);
 const check=(expected:boolean)=>assert(indicators().every(m=>m.visible===expected),`${id}: неверная фаза аварийки`);
 check(false);
 model.setLights(true);check(false);
 model.setHazard(true);check(true);
 model.updateHazard(.6);check(false);
 model.setLights(false);check(false);
 model.applyTuning({...defaultTuning(),rainbow:true});check(false);
 model.updateHazard(1);check(true);
 model.repairParts();check(true);
 model.setHazard(false);check(false);
 if (id==='titan') assert(marker()?.visible,'габаритная полоска грузовика не должна исчезать с аварийкой');
 model.rebuild();check(false);
 model.updateHazard(0);check(false);
 model.dispose();
}
console.log('✓ аварийка: состояние и фаза при перестройке легковой машины, грузовика, автобуса и мотоцикла');
