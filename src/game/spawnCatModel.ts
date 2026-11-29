import * as THREE from 'three';
import {T} from './geom';
import {mat} from './textures';

/** Little white blocky cat in a Santa hat, sitting on a bench. */
export function makeSpawnCat() {
  const group=new THREE.Group();group.name='spawn-cat-guide';
  const mesh=(name:string,geometry:THREE.BufferGeometry,color:string,x:number,y:number,z:number,sx:number,sy:number,sz:number,parent:THREE.Object3D=group)=>{
    const o=new THREE.Mesh(geometry,mat('c:'+color));o.name=name;o.position.set(x,y,z);o.scale.set(sx,sy,sz);o.castShadow=true;parent.add(o);return o;
  };
  mesh('body',T.box,'#eeeeea',0,.20,-.07,.53,.32,.72);
  for(const x of [-.17,.17])for(const z of [-.3,.29])mesh('paw',T.box,'#f5f4f0',x,.075,z,.18,.15,.22);
  mesh('head',T.box,'#f5f4f0',0,.53,.23,.47,.43,.40);
  for(const x of [-.16,.16]){
    const ear=mesh('ear',T.cone,'#f3f2ef',x,.72,.20,.095,.18,.095);ear.rotation.z=x<0?.16:-.16;
    mesh('eye',T.sphere,'#151515',x*.63,.57,.44,.027,.03,.013);
  }
  mesh('nose',T.sphere,'#292323',0,.48,.448,.016,.012,.009);
  // Two curved lines form the tiny cat-mouth, slightly in front of the face.
  for(const side of [-1,1]){
    const path=new THREE.QuadraticBezierCurve3(new THREE.Vector3(0,.466,.454),new THREE.Vector3(side*.025,.40,.455),new THREE.Vector3(side*.065,.448,.454));
    mesh('mouth',new THREE.TubeGeometry(path,12,.009,5,false),'#1b1716',0,0,0,1,1,1);
  }
  // The hat sits above the ears with a soft white brim and pompom.
  mesh('hat-brim',T.cyl,'#faf9f4',0,.765,.21,.255,.075,.215);
  const hat=mesh('hat',T.cone,'#9f1720',0,.80,.21,.235,.29,.20);hat.rotation.z=-.35;
  mesh('hat-pompom',T.sphere,'#fffdf8',.11,1.075,.21,.06,.06,.06);
  const tailPath=new THREE.CatmullRomCurve3([
    new THREE.Vector3(0,.22,-.40),new THREE.Vector3(-.18,.24,-.61),new THREE.Vector3(-.38,.38,-.75),
    new THREE.Vector3(-.43,.62,-.69),new THREE.Vector3(-.34,.73,-.58),
  ]);
  mesh('tail',new THREE.TubeGeometry(tailPath,28,.055,7,false),'#e8e8e5',0,0,0,1,1,1);
  return group;
}
