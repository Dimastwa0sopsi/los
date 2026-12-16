import './domstub';
import { strict as assert } from 'node:assert';
import * as THREE from 'three';
import { changeBeachOutfit, changeWornLook, soakWornClothes, wetClothingFlags, WET_CLOTHES_MS, WET_ENERGY_MULTIPLIER } from '../src/game/beachClothes';
import { Character } from '../src/game/character';
import { Game } from '../src/game/game';
import { newState, saveState, loadState } from '../src/game/state';
import { MemoryStorage } from './memory-storage';
import { generateLayout } from '../src/game/worldgen';
import { Collision } from '../src/game/collision';

(globalThis as any).localStorage = new MemoryStorage();
const now = Date.now();
assert.equal(WET_CLOTHES_MS, 300_000); assert.equal(WET_ENERGY_MULTIPLIER, 1.2);
for (const gender of ['m', 'f'] as const) {
  const s = newState(gender, {x:0,z:0,a:0});
  const original = {...s.look};
  soakWornClothes(s, now);
  assert.equal(wetClothingFlags(s, now), 3);
  assert.equal(wetClothingFlags(s, now + WET_CLOTHES_MS - 1), 3);
  assert.equal(wetClothingFlags(s, now + WET_CLOTHES_MS), 0);
  soakWornClothes(s, now + 1000);
  assert.equal(wetClothingFlags(s, now + WET_CLOTHES_MS), 3, 'last contact extends timer');
  changeWornLook(s, {...s.look, top:'hoodie'}, now+2000);
  assert.equal(wetClothingFlags(s, now+2000), 2, 'other garment starts dry');
  changeWornLook(s, {...s.look, top:original.top}, now+3000);
  assert.equal(wetClothingFlags(s, now+3000), 3, 'putting the wet item back preserves its timer');
  assert.equal(changeBeachOutfit(s, now+4000), 'swim');
  assert.equal(s.look.top, 'swim'); assert.equal(s.look.bottom, 'swim'); assert.equal(s.look.shoes, '@barefoot');
  soakWornClothes(s, now+5000); assert.equal(wetClothingFlags(s, now+5000), 0);
  s.look = {...s.look, hairColor:'#ff0000'};
  assert(saveState(s)); const restored = loadState()!;
  assert(restored.beachOutfit); assert.equal(restored.beachOutfit.top, original.top);
  assert.equal(changeBeachOutfit(restored, now+6000), 'restore');
  assert.equal(restored.look.gender,gender); assert.equal(restored.look.hairColor,'#ff0000');
  for (const k of ['top','topColor','bottom','bottomColor','shoes'] as const) assert.equal(restored.look[k], original[k]);
  assert.equal(wetClothingFlags(restored,now+6000),3);
  assert.equal(wetClothingFlags(restored,now+WET_CLOTHES_MS+1001),0);

  // A local character and a remote character use the same fabric-only material path.
  for (const color of ['#123456','@rainbow','@gold']) {
    const look={...original,topColor:color}; const ch=new Character(look);
    const fabric=(part:string)=>{const a:THREE.Mesh[]=[];ch.root.traverse(o=>{const m=o as THREE.Mesh;if(m.isMesh&&m.userData.clothingPart===part)a.push(m);});return a;};
    const top=fabric('top'),bottom=fabric('bottom'); assert(top.length && bottom.length);
    const dry=top.map(m=>m.material); const bottomDry=bottom.map(m=>m.material);
    ch.setWet(1); top.forEach(m=>assert((m.material as THREE.Material).userData.wetClothing));
    bottom.forEach((m,i)=>assert.equal(m.material,bottomDry[i]));
    ch.setLook({...look, hair:'short'}); assert(fabric('top').every(m=>(m.material as THREE.Material).userData.wetClothing));
    ch.setWet(0); assert(fabric('top').every(m=>!(m.material as THREE.Material).userData.wetClothing));
    // Repeated toggling reuses materials rather than allocating per frame.
    ch.setLook(look); ch.setWet(1); const wet= fabric('top').map(m=>m.material); ch.setWet(0); ch.setWet(1);
    assert.deepEqual(fabric('top').map(m=>m.material),wet); assert(dry.length>0); ch.dispose();
  }
  const g = Object.create(Game.prototype) as any;
  const dryState = newState(gender,{x:0,z:0,a:0});
  Object.assign(g,{state:dryState,panel:null,lying:false,input:{down:()=>false,vDown:()=>false},smokeT:0,drugT:0});
  g.survival(10); const dryCost=90-dryState.energy;
  dryState.energy=90; soakWornClothes(dryState); g.survival(10);
  assert(Math.abs((90-dryState.energy) / dryCost - 1.2) < 1e-8, 'wet energy cost');
  console.log(`✓ ${gender}: кабинка, пять минут, гардероб, сохранение, материалы и расход энергии`);
}

const layout=generateLayout(), col=new Collision(layout.colliders);
const cabins=layout.props.filter(p=>p.t==='cabin'); assert(cabins.length>0);
for(const cabin of cabins) {
  const p={x:cabin.x,z:cabin.z-1.45};
  col.pushCircle(p,.35,0,1.7,.45);
  const game=Object.create(Game.prototype) as any;
  Object.assign(game,{px:p.x,pz:p.z,py:0,L:layout,state:newState('m',{x:0,z:0,a:0})});
  const prompt=game.findPrompt();
  assert(prompt?.text.includes('переодеться'),`reachable booth prompt at ${cabin.x}, ${cabin.z}`);
}
// Walk a standing player's collision circle through the actual open fronts,
// not just to the prompt. Both shower bays need an unobstructed approach.
function clearApproach(label:string,x0:number,z0:number,x1:number,z1:number) {
  for(let i=0;i<=40;i++) {
    const expected={x:x0+(x1-x0)*i/40,z:z0+(z1-z0)*i/40}, p={...expected};
    col.pushCircle(p,.3,0,1.7,.45);
    assert(Math.hypot(p.x-expected.x,p.z-expected.z)<1e-6,`${label}: blocked at ${expected.x}, ${expected.z}`);
  }
}
for(const cabin of cabins) clearApproach('cabin',cabin.x,cabin.z-2,cabin.x,cabin.z-.2);
const showers=layout.props.filter(p=>p.t==='shower');assert.equal(showers.length,cabins.length);
for(const shower of showers) {
  for(const side of [-.75,.75]) clearApproach('shower',shower.x+side,shower.z-2,shower.x+side,shower.z-.2);
  const bin=layout.props.find(p=>p.t==='trash' && Math.abs(p.x-(shower.x+2.2))<1e-6 && Math.abs(p.z-(shower.z-2))<1e-6);
  assert(bin,'the bin is moved aside, not deleted');
  const hasBox=(x:number)=>layout.colliders.some(b=>Math.abs((b.x0+b.x1)/2-x)<1e-6 &&
    Math.abs((b.z0+b.z1)/2-(shower.z-2))<1e-6 && Math.abs(b.x1-b.x0-.5)<1e-6 && b.y1===.9);
  assert(hasBox(bin.x) && !hasBox(shower.x+1.2),'bin collider follows its visible location');
}
clearApproach('route to fishing shop',-172,520,-147,520);
console.log(`✓ ${cabins.length} кабинок, ${showers.length*2} душевых проходов и путь к магазину свободны от коллизий`);
