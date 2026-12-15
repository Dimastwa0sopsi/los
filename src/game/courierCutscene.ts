import * as THREE from 'three';
import { Character } from './character';
import type { Look } from './data';

export const COURIER_SCENE_SECONDS = 6;
/** A self-contained, non-colliding stage: the real world remains at the hall door.
 * Nothing is awarded by the animation. The caller commits the delivery after it finishes. */
export function makeCourierCutscene(look: Look, color: string, aspect: number) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#cad4db');
  const camera = new THREE.PerspectiveCamera(46, aspect || 1, 0.05, 80);
  camera.position.set(1.15, 2.0, 6.0); camera.lookAt(-.10, 1.05, -.35);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x718096, 2.1));
  const light = new THREE.DirectionalLight(0xffffff, 1.2); light.position.set(2, 5, 4); scene.add(light);
  const geometry: THREE.BufferGeometry[] = [], materials: THREE.Material[] = [];
  const box = (parent: THREE.Object3D, name: string, c: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const geo = new THREE.BoxGeometry(w, h, d), mat = new THREE.MeshLambertMaterial({color: c});
    geometry.push(geo); materials.push(mat);
    const mesh = new THREE.Mesh(geo, mat); mesh.name = name; mesh.position.set(x,y,z); parent.add(mesh); return mesh;
  };
  // Hall wall has a genuine opening. Through it is an illuminated corridor
  // with two interior doors, not a flat texture behind the recipient.
  box(scene,'hall-floor','#88969a',8,.10,5,0,-.05,2);
  box(scene,'corridor-floor','#c9bca9',3.2,.10,5,0,-.05,-2.5);
  for (const side of [-1,1]) {
    box(scene,'hall-wall','#d5ded7',2.4,3,.16,side*2.04,1.5,0);
    box(scene,'door-frame','#f2e8d8',.10,2.3,.19,side*.87,1.15,0);
    box(scene,'corridor-wall','#eadfcd',.12,3,5,side*1.6,1.5,-2.5);
    box(scene,'corridor-door','#856647',.05,2.1,1.0,side*1.52,1.05,-2.2);
    box(scene,'corridor-door-handle','#e8d8a1',.05,.06,.07,side*1.48,1.0,-1.88);
  }
  box(scene,'lintel','#d5ded7',1.8,.8,.16,0,2.6,0);
  box(scene,'back-wall','#e2d6c5',3.2,3,.12,0,1.5,-4.95);
  box(scene,'back-door','#927254',.9,2.1,.08,0,1.05,-4.86);
  const pivot = new THREE.Group(); pivot.name='delivery-door-pivot'; pivot.position.set(-.82,0,.04); scene.add(pivot);
  box(pivot,'delivery-door','#704b31',1.64,2.15,.08,.82,1.075,0);
  box(pivot,'door-handle','#e8d8a1',.06,.06,.08,1.48,1.0,.06);
  const courier = new Character({...look}); courier.root.name='delivery-courier'; courier.setCourierBag(color);
  courier.root.position.set(-.35,0,1.15); courier.root.rotation.y=Math.PI; scene.add(courier.root);
  courier.hand.name='courier-handoff-hand';
  const recipient = new Character({gender:'f',skin:'#d9a77e',hair:'bob',hairColor:'#4b3028',top:'tshirt',topColor:'#7c3aed',bottom:'jeans',bottomColor:'#334155',shoes:'#252a30'});
  recipient.root.name='delivery-recipient'; recipient.root.position.set(.30,0,-.85); scene.add(recipient.root);
  recipient.hand.name='recipient-handoff-hand';
  const bag = new THREE.Group(); bag.name='removed-courier-bag'; scene.add(bag);
  // Five panels leave a real opening when the hinged lid lifts; the parcel
  // rises out of the bag before moving towards the recipient.
  box(bag,'bag-bottom',color,.48,.05,.30,0,.025,0);
  box(bag,'bag-inside','#273039',.39,.015,.21,0,.055,0);
  for (const side of [-1,1]) box(bag,'bag-side',color,.05,.52,.30,side*.215,.26,0);
  for (const side of [-1,1]) box(bag,'bag-wall',color,.38,.52,.045,0,.26,side*.127);
  box(bag,'bag-stripe','#f8fafc',.30,.04,.012,0,.32,.155);
  const lid = new THREE.Group(); lid.name='bag-lid-hinge'; lid.position.set(0,.52,-.15); bag.add(lid);
  box(lid,'bag-lid','#1f2937',.50,.055,.32,0,.027,.15);
  const parcel = box(scene,'delivery-parcel','#c59454',.34,.22,.25,0,1,.6);
  box(parcel,'parcel-tape','#eee0bd',.07,.225,.255,0,0,0);
  const amount = (t: number, start: number, duration: number) => {
    const a = THREE.MathUtils.clamp((t-start)/duration, 0, 1);
    return a*a*(3-2*a);
  };
  const courierHand = new THREE.Vector3(), recipientHand = new THREE.Vector3();
  const update = (t: number) => {
    pivot.rotation.y = amount(t,.3,1) * 1.32; // opens into the apartment
    recipient.root.position.z = -.9 + amount(t,.8,1.1)*.58;
    courier.pose(t < 1.55 ? 'idle' : t < 2.55 ? 'think' : 'handshake', t);
    recipient.pose(t < 3.65 ? 'idle' : 'handshake', t);
    // A lower handoff pose keeps the parcel at chest level for both characters.
    if (t >= 2.55) { courier.shR.rotation.x=-.9; courier.elR.rotation.x=-.6; }
    if (t >= 3.65) { recipient.shR.rotation.x=-.9; recipient.elR.rotation.x=-.6; }
    // Replace the backpack with the same coloured bag and lower it to the
    // floor, then open the hinged lid. This stage is independent of gameplay.
    courier.setCourierBag(t < 1.55 ? color : null);
    bag.visible=t>=1.55;
    const lowering=amount(t,1.55,.60);
    bag.position.set(THREE.MathUtils.lerp(-.35,-.95,lowering),THREE.MathUtils.lerp(.98,0,lowering),THREE.MathUtils.lerp(1.40,1.05,lowering));
    lid.rotation.x=-amount(t,2.15,.55)*1.45;
    // Track the animated hands in world space, so the parcel actually rests at
    // the courier's hand and then the recipient's, rather than floating along
    // a fixed path that diverges when their poses change.
    scene.updateMatrixWorld(true);
    courier.hand.getWorldPosition(courierHand); courierHand.z-=.08; courierHand.y+=.02;
    recipient.hand.getWorldPosition(recipientHand); recipientHand.z+=.08; recipientHand.y+=.02;
    parcel.visible=t>=2.65;
    parcel.position.set(-.95,.40,1.05).lerp(courierHand,amount(t,2.65,.65));
    parcel.position.lerp(recipientHand,amount(t,3.75,.75));
  };
  update(0);
  return {scene,camera,update,dispose() { courier.dispose(); recipient.dispose(); for (const g of geometry) g.dispose(); for(const m of materials) m.dispose(); scene.clear(); }};
}
