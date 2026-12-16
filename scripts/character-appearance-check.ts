import './domstub';
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {Character,specialMat} from '../src/game/character';
import {BEARDS,defaultLook,HAIR_STYLES,type Look} from '../src/game/data';
import {packLook,unpackLook} from '../src/game/lookWire';
import {randomLook} from '../src/game/npc';
import {newState,saveState,loadState} from '../src/game/state';

const hairMesh=(c:Character)=>c.head.getObjectByName('character-hair')?.children[0] as THREE.Mesh|undefined;
const faceMesh=(c:Character)=>c.head.getObjectByName('character-face') as THREE.Mesh;
const legacy:Partial<Look>={brows:'angry',browColor:'#000000',nose:'hooked',lips:'wide',lipColor:'#ff0000',
  face:'heart',eyeShape:'sleepy',lashes:'dramatic',marks:'wrinkles',cheeks:'high'};
const assertFaceVisible=(c:Character,label:string)=>{
  c.root.updateMatrixWorld(true);
  for(const [x,y,feature] of [[-.043,.142,'left eye'],[.043,.142,'right eye']] as const) {
    const origin=new THREE.Vector3(x,y,1).applyMatrix4(c.head.matrixWorld);
    const direction=new THREE.Vector3(0,0,-1).transformDirection(c.head.matrixWorld);
    const hit=new THREE.Raycaster(origin,direction).intersectObjects(c.head.children,true)[0];
    assert.equal(hit?.object.name,'character-face',`${label}: hair or accessory covers ${feature}`);
  }
};
const hairShapes=new Set<string>();
for(const gender of ['f','m'] as const) for(const {id} of HAIR_STYLES) {
  const color=gender==='f'?'#d9b26a':'#4a2f1b', c=new Character({...defaultLook(gender),hair:id,hairColor:color});
  const hair=hairMesh(c),face=faceMesh(c);
  assert(face?.isMesh,`${gender}/${id}: missing face`);
  assert.deepEqual(face.scale.toArray(),[.215,.245,1],`${gender}/${id}: classic square face proportions`);
  assert.deepEqual(face.position.toArray(),[0,.13,.1155]);
  if(id==='bald') assert.equal(hair,undefined,'bald remains a deliberate no-hair option');
  else {
    assert(hair,`${gender}/${id}: missing hair`);
    assert.equal(hair.parent?.children.length,1,`${id}: a style should be one draw call`);
    assert.equal(hair.userData.hairStyle,id);
    const mat=hair.material as THREE.MeshLambertMaterial;
    assert(mat.vertexColors);assert.equal(mat.color.getHexString(),new THREE.Color(color).getHexString());
    const geo=hair.geometry,positions=geo.getAttribute('position'),normals=geo.getAttribute('normal'),uv=geo.getAttribute('uv');
    assert(positions.count>100 && positions.count<12000,`${id}: unexpected geometry size ${positions.count}`);
    assert.equal(positions.count,normals.count);assert.equal(positions.count,uv.count);
    for(let i=0;i<positions.count;i++)
      for(const n of [positions.getX(i),positions.getY(i),positions.getZ(i),normals.getX(i),normals.getY(i),normals.getZ(i),uv.getX(i),uv.getY(i)])
        assert(Number.isFinite(n),`${id}: non-finite geometry`);
    const hash=createHash('sha256').update(Buffer.from(positions.array.buffer,positions.array.byteOffset,positions.array.byteLength)).digest('hex');
    if(gender==='f') {assert(!hairShapes.has(hash),`${id} duplicates another hairstyle`);hairShapes.add(hash);}
  }
  assertFaceVisible(c,`${gender}/${id}`); c.dispose();
}
assert.equal(hairShapes.size,HAIR_STYLES.length-1);
for(const gender of ['f','m'] as const) {
  const normal=new Character({...defaultLook(gender),hair:'bald'}), saved=new Character({...defaultLook(gender),...legacy,hair:'bald'});
  assert.equal(faceMesh(normal).geometry,faceMesh(saved).geometry,'legacy options must not alter the head');
  assert.equal(faceMesh(normal).material,faceMesh(saved).material,'legacy options must not select a different face texture');
  normal.dispose();saved.dispose();
}
const storage=new Map<string,string>();
(globalThis as any).localStorage={setItem:(k:string,v:string)=>storage.set(k,v),getItem:(k:string)=>storage.get(k)??null,removeItem:(k:string)=>storage.delete(k)};
const oldSave=newState('f',{x:0,z:0,a:0});oldSave.look={...oldSave.look,...legacy,hair:'bob',acc:'cat_ears'};
saveState(oldSave);const loaded=loadState();assert(loaded);
assert.equal(loaded.look.marks,'wrinkles','loading must not destructively erase old save data');
assert.equal(loaded.look.hair,'bob');assert.equal(loaded.look.acc,'cat_ears');
const loadedCharacter=new Character(loaded.look), cleanCharacter=new Character({...defaultLook('f'),hair:'bob',acc:'cat_ears'});
assert.equal(faceMesh(loadedCharacter).material,faceMesh(cleanCharacter).material,'retired saved settings must stay invisible after loading');
loadedCharacter.dispose();cleanCharacter.dispose();
// Shared geometry/materials survive changes to one player and keep the special
// animated hair material used by limited items.
const a=new Character({...defaultLook('f'),hair:'wavy',hairColor:'#ec4899'});
const b=new Character({...defaultLook('m'),hair:'wavy',hairColor:'#3b82f6'});
const ga=hairMesh(a)!.geometry,gb=hairMesh(b)!.geometry;assert.equal(ga,gb);
let disposed=0;ga.addEventListener('dispose',()=>disposed++);
const oldColor=(hairMesh(b)!.material as THREE.MeshLambertMaterial).color.getHexString();
for(const color of ['@rainbow','@gold','@neon','@fire']) {
  a.setLook({...a.look,hair:'wavy',hairColor:color});
  assert.equal(hairMesh(a)!.geometry,ga);
  const material=hairMesh(a)!.material as THREE.MeshStandardMaterial;
  if(color==='@gold') {
    assert.notEqual(material,specialMat(color),'golden hair must not alter the shared clothing material');
    assert(material.userData.special && material.metalness<1 && material.color.equals((specialMat(color) as THREE.MeshStandardMaterial).color));
    const another=new Character({...defaultLook('f'),hair:'long',hairColor:color});
    assert.equal(hairMesh(another)!.material,material,'golden hair material must be shared');another.dispose();
  } else assert.equal(material,specialMat(color),`${color} should retain its limited material`);
}
a.setLook({...a.look,hairColor:'@rainbow'});
assert.equal((hairMesh(b)!.material as THREE.MeshLambertMaterial).color.getHexString(),oldColor);
a.pose('walk',1,1);a.dispose();b.dispose();assert.equal(disposed,0,'shared hair geometry must survive a rebuild/disposal');
const unknown=new Character({...defaultLook('m'),hair:'not_a_known_style'}),short=new Character({...defaultLook('m'),hair:'short'});
assert.equal(hairMesh(unknown)!.geometry,hairMesh(short)!.geometry,'unknown IDs reuse the bounded short-hair fallback');
unknown.dispose();short.dispose();

// Every existing headwear ID fits every hair silhouette and leaves both eyes
// and mouth uncovered. Merged accessory geometry is owned by the avatar.
for(const gender of ['f','m'] as const) for(const {id:hair} of HAIR_STYLES)
  for(const acc of ['cat_ears','crown','halo','cap','los_cap','phones']) {
    const ch=new Character({...defaultLook(gender),hair,acc});
    const group=ch.head.getObjectByName('character-accessory');assert(group,`${hair}/${acc}: missing accessory`);
    assert.equal(group.userData.accessory,acc);assertFaceVisible(ch,`${gender}/${hair}/${acc}`);
    let owned:THREE.BufferGeometry|undefined;
    group.traverse(o=>{const m=o as THREE.Mesh;if(m.isMesh&&m.userData.merged)owned=m.geometry;});
    let freed=0;owned?.addEventListener('dispose',()=>freed++);
    ch.setLook({...ch.look,acc:undefined});if(owned)assert.equal(freed,1,`${hair}/${acc}: owned geometry not freed`);
    ch.dispose();
  }
const equipped=new Character({...defaultLook('f'),acc:'cat_ears',wings:true,mask:true});
assert(equipped.head.getObjectByName('character-mask'));assert(equipped.torso.getObjectByName('character-wings'));
equipped.dispose();

// The complete published 17-field packet is unchanged. Retired settings are
// ignored even if a future/older sender appends data, while old saves are kept.
for(const gender of ['m','f'] as const) for(const beard of BEARDS.map(x=>x.id)) {
  const look={...defaultLook(gender),...legacy,hair:'braid',eyes:'#3b6ea5',height:1.1,build:.9,beard,acc:'cat_ears',mask:true,wings:true};
  const wire=packLook(look);
  assert.deepEqual(wire,[gender,look.skin,'braid',look.hairColor,look.top,look.topColor,look.bottom,look.bottomColor,look.shoes,'#3b6ea5','1.1','0.9',beard,'wide','cat_ears','1','1']);
  const unpacked=unpackLook([...wire,'angry','#000000','hooked','#ff0000','heart','sleepy','dramatic','wrinkles','high']);
  for(const key of ['hair','eyes','height','build','beard','lips','acc','mask','wings'] as const)
    assert.equal(unpacked[key],look[key],`${gender}: ${key} lost on the wire`);
  for(const key of ['brows','browColor','nose','lipColor','face','eyeShape','lashes','marks','cheeks'] as const)
    assert.equal(unpacked[key],undefined,`${key}: retired appearance must not be transmitted`);
  const oldPeer=unpackLook(wire.slice(0,9));
  for(const key of ['gender','skin','hair','hairColor','top','topColor','bottom','bottomColor','shoes'] as const)
    assert.equal(oldPeer[key],look[key],`${gender}: nine-field peer lost ${key}`);
  assert.equal(oldPeer.eyes,undefined);assert.equal(oldPeer.beard,undefined);assert.equal(oldPeer.mask,false);
  assert.deepEqual(unpackLook(wire),unpackLook([...wire,'angry','#000000','hooked','#ff0000','heart','sleepy','dramatic','wrinkles','high']),
    'extended 26-field packets must render like the released 17-field packet');
}
// Non-retired seeded NPC choices remain identical to release 3329de8. The
// discarded face choices must not shift the RNG sequence and change outfits.
const npcHash=createHash('sha256');
const npcKeys=['gender','skin','hair','hairColor','top','topColor','bottom','bottomColor','shoes','eyes','beard'] as const;
for(const swim of [false,true]) for(let seed=1;seed<=200;seed++) {
  const look=randomLook(swim,seed);npcHash.update(JSON.stringify(npcKeys.map(key=>look[key])));
  for(const key of ['face','eyeShape','lashes','marks','cheeks','brows','nose','lips','lipColor'] as const)
    assert.equal(look[key],undefined,`NPC generated retired ${key}`);
}
assert.equal(npcHash.digest('hex'),'c22308393d02ffe0b8888483d64887d963418675b63ec3b816df18d49d454162');
console.log(`✓ ${HAIR_STYLES.length} classic hair styles × both genders; classic face; accessories; shared resources; NPC RNG and published wire format`);
