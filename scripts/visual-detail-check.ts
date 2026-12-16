import './domstub';
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {Character} from '../src/game/character';
import {defaultLook,defaultTuning} from '../src/game/data';
import {VehicleModel} from '../src/game/vehicleModel';

// Body-only fingerprints were captured from released commit 3329de8. The head
// and optional wings are excluded because their appearance intentionally changes.
function fingerprint(ch:Character, omitHead=false) {
  ch.root.updateMatrixWorld(true);
  const hash=createHash('sha256');
  ch.root.traverse(o=>{
    if(omitHead) for(let p:THREE.Object3D|null=o;p;p=p.parent) if(p===ch.head || p.name==='character-wings')return;
    const m=o as THREE.Mesh;
    if(!m.isMesh)return;
    const material=m.material as THREE.MeshLambertMaterial;
    hash.update(JSON.stringify({matrix:m.matrixWorld.toArray(),color:material.color?.getHex(),part:m.userData.clothingPart||''}));
    for(const key of ['position','normal','uv']) {
      const a=m.geometry.getAttribute(key);
      if(a)hash.update(Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength));
    }
  });
  return hash.digest('hex');
}
const regular=new Character(defaultLook('m'));
const swim=new Character({...defaultLook('m'),top:'swim',bottom:'swim',shoes:'@barefoot'});
assert.equal(fingerprint(regular,true),'f3d6aa55bab5001d85fdb6270a98c5a61b9036cab4731b6c82e35883e3b35390','male everyday body must remain unchanged');
assert.equal(fingerprint(swim,true),'b86f5a127d937cc8a2b0a660bad662460035b054043925d6cf6ad3a43d0ac188','male swim body must remain unchanged');
regular.dispose();swim.dispose();
// Ordinary female clothing matches the pre-redesign geometry; swimwear is
// intentionally still the separately improved model below.
const previousFemale = new Character({...defaultLook('f'),hair:'bun'});
assert.equal(fingerprint(previousFemale,true),'705b6c532e05fe756b7608851b52a91b295491849e65ece23aac8ffcb330a5fd','ordinary female outfit restored');
previousFemale.dispose();
const femaleLook={...defaultLook('f'),hair:'bun',top:'swim',bottom:'swim',shoes:'@barefoot'};
const female=new Character(femaleLook);
const fabric=(ch:Character,part:string)=>{const out:THREE.Mesh[]=[];ch.root.traverse(o=>{const m=o as THREE.Mesh;if(m.isMesh&&m.userData.clothingPart===part)out.push(m);});return out;};
assert(fabric(female,'top').length && fabric(female,'bottom').length,'swim fabric remains separately identified');
// Cast against the direct torso/hip surfaces, in local coordinates transformed
// through the real animated hierarchy. Both cups and both sides of the lower
// garment must be in front of the body through common poses; reversed triangles
// or a z-fighting overlay would fail even when a mesh merely exists.
function hits(ch:Character,group:THREE.Object3D,origin:THREE.Vector3,direction:THREE.Vector3) {
  ch.root.updateMatrixWorld(true);
  return new THREE.Raycaster(origin.applyMatrix4(group.matrixWorld),direction.transformDirection(group.matrixWorld))
    .intersectObjects(group.children.filter(o=>(o as THREE.Mesh).isMesh),false);
}
for(const pose of ['idle','walk','run','swim','tread','sitbench','dance1'] as const) for(const phase of [0,.7,1.6,3.1,4.8]) {
  female.pose(pose,phase,phase);
  for(const x of [-.09,.09]) for(const y of [.34,.37,.40]) {
    const list=hits(female,female.torso,new THREE.Vector3(x,y,1),new THREE.Vector3(0,0,-1));
    assert.equal(list[0]?.object.userData.clothingPart,'top',`${pose}/${phase}: cup is not front-facing`);
    const skin=list.find(h=>!h.object.userData.clothingPart);
    assert(skin && skin.distance-list[0].distance>.005 && skin.distance-list[0].distance<.05,`${pose}/${phase}: cup collides with or floats off the torso`);
  }
  for(const side of [-1,1]) {
    const list=hits(female,female.hips,new THREE.Vector3(0,-.02,side),new THREE.Vector3(0,0,-side));
    assert.equal(list[0]?.object.userData.clothingPart,'bottom',`${pose}/${phase}: missing front/back garment`);
    const skin=list.find(h=>!h.object.userData.clothingPart);
    assert(skin && skin.distance-list[0].distance>.002 && skin.distance-list[0].distance<.02,`${pose}/${phase}: lower garment is misplaced`);
  }
}
// The mirrored neckline piping must be the first visible surface on the cup
// edge, not merely a contrasting colour buried inside the merged geometry.
female.pose('idle',0,0);
for(const side of [-1,1]) {
  const hit=hits(female,female.torso,new THREE.Vector3(side*.0785,.4075,1),new THREE.Vector3(0,0,-1))[0];
  const mesh=hit?.object as THREE.Mesh, colors=mesh?.geometry.getAttribute('color'), index=hit?.face?.a;
  assert.equal(mesh?.userData.clothingPart,'top');assert(colors && index!==undefined,'visible piping must have a colour');
  const color=new THREE.Color().setRGB(colors.getX(index),colors.getY(index),colors.getZ(index));
  assert.equal('#'+color.getHexString(),'#edb3c4','contrasting piping follows each neckline');
}
// Changing either colour must rebuild only that character, without changing a
// second player/NPC using the same shared geometry and materials.
const otherFemale=new Character({...femaleLook,topColor:'#1d4ed8',bottomColor:'#16a34a'});
const otherBefore=fingerprint(otherFemale), oldTop=fabric(female,'top')[0].geometry;let oldGarmentDisposed=0;
oldTop.addEventListener('dispose',()=>oldGarmentDisposed++);
female.setLook({...femaleLook,topColor:'#dc2626',bottomColor:'#111827'});
assert.equal(oldGarmentDisposed,1,'rebuilding the appearance disposes the old merged geometry');
assert.equal(fingerprint(otherFemale),otherBefore,'another player is unaffected by a colour change');
female.setWet(3);assert([...fabric(female,'top'),...fabric(female,'bottom')].every(m=>(m.material as THREE.Material).userData.wetClothing));
female.setWet(0);assert([...fabric(female,'top'),...fabric(female,'bottom')].every(m=>!(m.material as THREE.Material).userData.wetClothing));
female.dispose();otherFemale.dispose();
const special=new Character({...femaleLook,topColor:'@rainbow',bottomColor:'@gold'});
for(const x of [-.09,.09]) {
  const list=hits(special,special.torso,new THREE.Vector3(x,.37,1),new THREE.Vector3(0,0,-1));
  assert.equal(list[0]?.object.userData.clothingPart,'top');
  assert((list[0]?.object as THREE.Mesh).geometry.getAttribute('uv'),'patterned fabric has texture coordinates');
}
special.dispose();
// Numeric hex colours, including shorthand, must retain a readable contrast
// on both seams after the separate pieces have been merged into clothing.
for(const [color,trim] of [['#f8f8f8','#d6d8da'],['#101010','#b9b1b5'],['#123','#b9b2b7']] as const) {
  const ch=new Character({...femaleLook,topColor:color,bottomColor:color});
  for(const part of ['top','bottom']) {
    const swatches=new Set<string>();
    for(const mesh of fabric(ch,part)) {
      const attr=mesh.geometry.getAttribute('color');
      if(attr) for(let i=0;i<attr.count;i++) swatches.add('#'+new THREE.Color().setRGB(attr.getX(i),attr.getY(i),attr.getZ(i)).getHexString());
      else {const mat=mesh.material as THREE.MeshLambertMaterial;if(mat.color)swatches.add('#'+mat.color.getHexString());}
    }
    assert(swatches.has(trim),`${part} seam for ${color} should use contrasting ${trim}`);
  }
  ch.dispose();
}

const first=new VehicleModel('lada','#222222',{...defaultTuning(),neon:'#ff00e5'});
const second=new VehicleModel('lada','#333333',{...defaultTuning(),neon:'#00ccff'});
assert(first.neon && second.neon);
const a=first.neon.material as THREE.MeshBasicMaterial, b=second.neon.material as THREE.MeshBasicMaterial;
assert.notEqual(a,b); assert.equal(a.map,b.map,'falloff texture is shared, material colour is per car');
assert.equal(a.blending,THREE.AdditiveBlending);assert.equal(a.depthWrite,false);
const tex=a.map as THREE.DataTexture, pixels=tex.image.data as Uint8Array, w=tex.image.width;
const alpha=(x:number,y:number)=>pixels[(y*w+x)*4+3];
assert.equal(alpha(0,0),0);assert.equal(alpha(0,w/2),0);
assert(alpha(w/2,w/2)>alpha(w/4,w/2) && alpha(w/4,w/2)>0,'the light fades to a transparent edge');
let oldDisposed=0;a.addEventListener('dispose',()=>oldDisposed++);
first.applyTuning({...defaultTuning(),neon:'#22ff66'});assert.equal(oldDisposed,1);
const next=first.neon!.material as THREE.Material;let nextDisposed=0;next.addEventListener('dispose',()=>nextDisposed++);
first.dispose();assert.equal(nextDisposed,1);assert.equal((second.neon!.material as THREE.MeshBasicMaterial).color.getHex(),new THREE.Color('#00ccff').getHex());
second.dispose();
console.log('✓ male body unchanged; female outfit and swim details; soft, isolated vehicle underglow');
