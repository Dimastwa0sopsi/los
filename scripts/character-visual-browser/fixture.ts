// Small deterministic WebGL stage using the real character and the same
// lighting/colour pipeline as Game. Cameras and lighting are staged for tests.
import * as THREE from 'three';
import { Character } from '../../src/game/character';
import { BEARDS, EYE_COLORS, HAIR_STYLES, defaultLook, SKINS, type Look } from '../../src/game/data';

const renderer = new THREE.WebGLRenderer({ antialias:true, preserveDrawingBuffer:true });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth,window.innerHeight);
renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.05;
document.body.appendChild(renderer.domElement);
const scene=new THREE.Scene();scene.background=new THREE.Color('#d7e5f2');
const hemi=new THREE.HemisphereLight(0xcfe8ff,0x55634a,.9);scene.add(hemi);
const sun=new THREE.DirectionalLight(0xffffff,1.6);sun.position.set(3,7,4);scene.add(sun);
const camera=new THREE.PerspectiveCamera(32,window.innerWidth/window.innerHeight,.06,600);
const character=new Character(defaultLook('f'));scene.add(character.root);

interface ViewOptions {
  gender?:'m'|'f'; hair?:string; hairColor?:string; skin?:string; angle?:number;
  lighting?:'day'|'back'|'night'; close?:boolean; wide?:boolean; full?:boolean; pose?:'idle'|'walk'|'run'|'sitbench'; phase?:number; look?:Partial<Look>;
}
function render(opts:ViewOptions={}) {
  const gender=opts.gender??'f';
  const look={...defaultLook(gender),...opts.look,...(opts.hair?{hair:opts.hair}:{}),
    ...(opts.hairColor?{hairColor:opts.hairColor}:{}),...(opts.skin?{skin:opts.skin}:{})};
  character.setLook(look);character.pose(opts.pose??'idle',opts.pose ? 1 : 0,opts.phase??0);character.root.rotation.y=opts.angle??0;
  const lighting=opts.lighting??'day';
  if(lighting==='night') {hemi.intensity=.32;sun.intensity=.15;sun.position.set(3,7,4);}
  else {hemi.intensity=.9;sun.intensity=1.6;sun.position.set(lighting==='back'?-3:3,7,lighting==='back'?-5:4);}
  if(opts.full){camera.position.set(0,1.05,4.5);camera.lookAt(0,1.02,0);}
  else if(opts.close){camera.position.set(0,1.67,.92);camera.lookAt(0,1.66,0);}
  else if(opts.wide){camera.position.set(0,1.57,2.15);camera.lookAt(0,1.53,0);}
  else {camera.position.set(0,1.52,1.65);camera.lookAt(0,1.50,0);}
  camera.updateProjectionMatrix();character.root.updateMatrixWorld(true);renderer.render(scene,camera);
  const face=character.head.getObjectByName('character-face') as THREE.Mesh | undefined;
  const canvas=((face?.material as THREE.MeshLambertMaterial)?.map?.image) as HTMLCanvasElement|undefined;
  const ctx=canvas?.getContext('2d');
  const samples=(points:[number,number][])=>points.map(([x,y])=>ctx?Array.from(ctx.getImageData(x,y,1,1).data):null);
  const data=ctx?.getImageData(0,0,canvas!.width,canvas!.height).data;
  let textureHash=2166136261;
  if(data)for(let i=0;i<data.length;i++)textureHash=Math.imul(textureHash^data[i],16777619)>>>0;
  // Compare actual rendered pixels on unmarked forehead and chin points.
  // Both have the same normal and light, so a baked-in gradient is visible.
  const gl=renderer.getContext();
  const pixel=(x:number,y:number)=>{
    const p=character.head.localToWorld(new THREE.Vector3(x,y,.1165)).project(camera);
    const px=Math.max(0,Math.min(gl.drawingBufferWidth-1,Math.floor((p.x*.5+.5)*gl.drawingBufferWidth)));
    const py=Math.max(0,Math.min(gl.drawingBufferHeight-1,Math.floor((p.y*.5+.5)*gl.drawingBufferHeight)));
    const out=new Uint8Array(4);gl.readPixels(px,py,1,1,gl.RGBA,gl.UNSIGNED_BYTE,out);return [...out];
  };
  const ids=(items:{id:string}[])=>items.map(item=>item.id);
  return {look,hairIds:ids(HAIR_STYLES),skins:SKINS,eyes:EYE_COLORS,beards:ids(BEARDS),
    canvasSize:canvas?[canvas.width,canvas.height]:null,samples:samples([[2,2],[4,120],[124,120],[4,64],[124,64]]),
    classicLip:samples([[64,90]])[0],textureHash,
    renderedSkin:[pixel(0,.20),pixel(0,.025)],renderedHair:pixel(0,.275),triangles:renderer.info.render.triangles};
}
function visiblePixels(name:string) {
  const part=character.root.getObjectByName(name);if(!part)return 0;
  const gl=renderer.getContext(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
  const capture=()=>{renderer.render(scene,camera);const pixels=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
  const a=capture();part.visible=false;const b=capture();part.visible=true;renderer.render(scene,camera);
  let changed=0;for(let i=0;i<a.length;i+=4)if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>8)changed++;
  return changed;
}
function crowdStats(count=48) {
  // A staged crowd uses the real Character. Record draw/triangle counts rather
  // than claiming a device FPS from Chromium's software renderer.
  const before=renderer.info.memory.geometries, oldPos=camera.position.clone(), oldQuat=camera.quaternion.clone();
  const crowd:Character[]=[],styles=['short','buzz','side','long','bob','ponytail','bun','bald'];
  const hairGeometries=new Set<THREE.BufferGeometry>();character.root.visible=false;
  const start=performance.now();
  try {
    for(let i=0;i<count;i++) {
      const gender=i%2?'f':'m',ch=new Character({...defaultLook(gender),hair:styles[i%styles.length]});
      ch.root.position.set((i%6-2.5)*.58,0,-Math.floor(i/6)*.55);
      ch.pose('walk',1,i*.3);scene.add(ch.root);crowd.push(ch);
      const mesh=ch.head.getObjectByName('character-hair')?.children[0] as THREE.Mesh|undefined;
      if(mesh)hairGeometries.add(mesh.geometry);
    }
    const buildMs=performance.now()-start;
    camera.position.set(0,5.7,14);camera.lookAt(0,1,-1.5);camera.updateProjectionMatrix();
    const drawStart=performance.now();renderer.render(scene,camera);
    const stats={count,buildMs,renderMs:performance.now()-drawStart,calls:renderer.info.render.calls,
      triangles:renderer.info.render.triangles,hairGeometries:hairGeometries.size,geometriesDuring:renderer.info.memory.geometries};
    for(const ch of crowd)ch.dispose();crowd.length=0;
    renderer.render(scene,camera);
    return {...stats,geometriesBefore:before,geometriesAfter:renderer.info.memory.geometries};
  } finally {
    for(const ch of crowd)ch.dispose();character.root.visible=true;camera.position.copy(oldPos);camera.quaternion.copy(oldQuat);
    renderer.render(scene,camera);
  }
}
(window as any).characterFixture={render,visiblePixels,crowdStats,visibleHairPixels:()=>visiblePixels('character-hair')};
render();
