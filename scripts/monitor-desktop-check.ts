import './domstub';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { IB, buildInterior, type InteriorKind } from '../src/game/interiors';
import { mat } from '../src/game/textures';

const file=readFileSync('public/media/monitor-desktop.png');
assert.deepEqual([...file.subarray(0,8)], [137,80,78,71,13,10,26,10]);
assert.equal(file.readUInt32BE(16),878);assert.equal(file.readUInt32BE(20),513);
let src='';
(globalThis as any).Image=class {onload?:()=>void; set src(value:string){src=value;this.onload?.();}};
const material=mat('pc:desktop') as THREE.MeshBasicMaterial;
assert.equal(src,'./media/monitor-desktop.png');
assert(material.map && material.map.image.width===878 && material.map.image.height===513);
assert.equal(mat('pc:desktop'),material,'мониторы должны переиспользовать материал');
for(const ry of [0,Math.PI/2,Math.PI,-Math.PI/2]) {
 const ib=new IB();ib.pc(0,0,ry,'homepc','ПК');
 const buf=ib.b.bufs.get('pc:desktop');assert(buf,'нет изображения на экране');
 assert.equal(buf.pos.length,18);
 for(let i=0;i<buf.pos.length;i+=3){
  const x=buf.pos[i]-ib.ox,z=buf.pos[i+2]-ib.oz;
  assert(Math.abs(x*Math.sin(ry)+z*Math.cos(ry)+.12)<1e-5,'экран не на лицевой стороне');
  assert(buf.nor[i]*Math.sin(ry)+buf.nor[i+2]*Math.cos(ry)>.99,'экран повёрнут не к пользователю');
 }
 assert.equal(ib.cols.length,1,'экран не должен добавлять коллизий');
}
for(const kind of ['apt_eco','apt_mid','apt_lux','house_city','house_village','office'] as InteriorKind[]) {
 const it=buildInterior(kind,{seed:3,name:'Тест'});let count=0;
 it.group.traverse(o=>{if(o.userData.matKey==='pc:desktop')count++;});
 assert.equal(count,1,`рабочий стол отсутствует в ${kind}`);it.dispose();
}
console.log('✓ рабочий стол: исходное изображение, материал, ориентации и домашние/офисные ПК');
