import './domstub';
import {strict as assert} from 'node:assert';
import {Vehicle} from '../src/game/vehicles';
import {VEHICLES} from '../src/game/data';
for(const body of ['sedan','sport','suv','bus','truck','semi','moto','scooter','quad','combine'] as const){
 const spec=Object.values(VEHICLES).find(s=>s.body===body);if(!spec)continue;
 const v=new Vehicle(spec.id,'traffic'),copy=new Vehicle(spec.id,'npcpuppet');
 v.hasDriver=true;v.addDummyDriver(123);copy.addDummyDriver(123);
 const c=v.dummyCharacter!,s=v.model.driver;assert(c,body);assert.deepEqual(c.look,copy.dummyCharacter!.look);
 assert.equal(v.dummy,c.root);assert.equal(c.root.parent,v.model.body);assert.equal(c.root.position.x,s.x);assert.equal(c.root.position.y,s.y);assert.equal(c.root.position.z,s.z);assert.equal(c.root.scale.x,s.scale);
 assert.equal(c.blob.visible,false);assert(c.hipL.rotation.x!==0 || body==='scooter',`${body}: pose`);assert(c.shL.rotation.x!==0);
 v.model.setLights(true);assert.equal(c.root.parent,v.model.body,`${body}: rebuild`);
 assert.equal(v.hitOccupant(200),'dead');assert.equal(v.dummy,null);assert.equal(v.dummyCharacter,null);assert.equal(c.root.parent,null);
 copy.dispose();assert.equal(copy.dummy,null);v.dispose();
}
const police=new Vehicle('police','police');police.addDummyDriver(22);assert.equal(police.dummyCharacter?.look.topColor,'#1e3a8a');police.dispose();
console.log('✓ водители NPC: скины, позы, сиденья, сетевой seed, удаление и повреждение');
