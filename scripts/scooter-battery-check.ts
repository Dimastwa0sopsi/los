import './domstub';
import {strict as assert} from 'node:assert';
import * as THREE from 'three';
import {Vehicle,playerDrive} from '../src/game/vehicles';
import {Game} from '../src/game/game';
import {newState,readSoloSave,type OwnedVehicle} from '../src/game/state';
import {usableOnlineSnapshot} from '../src/game/onlineSnapshot';
import {defaultTuning,VEHICLES} from '../src/game/data';
import {generateLayout} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {Character} from '../src/game/character';

const clear = new Collision([]);
const gas = {throttle:1,brake:0,steer:0,handbrake:false,wheelie:false,up:0};
const v = new Vehicle('s_ess','owned');
let travelled=0;
while (travelled < 1000) {
  const x=v.x,z=v.z;
  playerDrive(v,gas,1/60,clear,false,()=>false);
  travelled+=Math.hypot(v.x-x,v.z-z);
}
assert(Math.abs((100-v.fuel)-travelled*.01)<1e-7, 'battery uses exactly 10 percentage points per kilometre travelled');
const before=v.fuel;
for(let i=0;i<60;i++) playerDrive(v,{...gas,throttle:0,brake:1},1/60,clear,false,()=>false);
v.speed=0; const stopped=v.fuel;
for(let i=0;i<60;i++) playerDrive(v,{...gas,throttle:0},1/60,clear,false,()=>false);
assert(stopped<=before && Math.abs(v.fuel-stopped)<1e-9,'standing still consumes no charge');
v.speed=0;v.fuel=0;
for(let i=0;i<120;i++) playerDrive(v,gas,1/60,clear,false,()=>false);
assert.equal(v.speed,0,'empty battery cannot propel the scooter');
const display=v.model.body.getObjectByName('scooter-instrument-display')!;
v.fuel=47.2;v.speed=10;v.sync();
assert.equal(display.userData.charge,47);assert.equal(display.userData.kmh,36);
v.model.applyTuning({...v.model.tuning,paint:'#abcdef'});v.sync();
const changed=v.model.body.getObjectByName('scooter-instrument-display')!;
assert(changed && changed.userData.charge===47 && changed.userData.kmh===36,'live screen survives a tuning rebuild');
const m4=new Vehicle('k_m4','owned');assert(m4.model.driver.y>.77,'rider hips clear the saddle');
v.dispose();m4.dispose();

const data=new Map<string,string>();let failWrite=false;
(globalThis as any).localStorage={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,val:string)=>{if(failWrite) throw Error('quota');data.set(k,String(val));},removeItem:(k:string)=>data.delete(k)};
const L=generateLayout();const house=L.buildings.find(b=>b.kind==='house'&&b.enter&&b.forSale)!;
assert(house);
const state=newState('m',{x:house.door.x,z:house.door.z,a:house.door.a});state.properties.push(`${house.id}:0`);state.money=1000;
const owned:OwnedVehicle={uid:'scooter_test',type:'k_m4',color:'#111111',tuning:defaultTuning(),condition:1,mileage:0,year:2026,fuel:42,pos:{x:house.door.x+1,z:house.door.z,a:0,y:0},missing:[],paid:1000};
state.vehicles.push(owned);
const scooter=new Vehicle(owned.type,'owned',owned.color,owned);scooter.place(owned.pos!.x,owned.pos!.z,0,0);
const scene=new THREE.Scene(),vehGroup=new THREE.Group(),player=new Character(state.look);scene.add(vehGroup,player.root);vehGroup.add(scooter.model.group);
const g=Object.create(Game.prototype) as any;
Object.assign(g,{state,L,scene,vehGroup,vehicles:[scooter],player,px:house.door.x,pz:house.door.z,py:0,pa:0,
  interior:null,interiorKind:null,inVeh:null,rideRemote:null,lying:false,carrying:false,carriedScooter:null,scooterCharges:new Map(),
  col:new Collision(L.colliders),W:{root:new THREE.Group(),chunks:[]},camera:new THREE.PerspectiveCamera(),marker:{visible:false},sun:{visible:true},
  headlight:{intensity:0},neonLight:{intensity:0},drawDist:()=>160,peds:{peds:[],clearStatic(){},addStatic(){}},sound:{door(){},coin(){},error(){},ensure(){},engine(){},heliSound(){}},questEvent(){},rng:{next:()=>.5},
  toast(){},syncCourierVisual(){},syncHomeSpeakerVisual(){},takenBy(){return null;},
  online:false,onlineRequired:false,offlineWalk:false,initializing:false,disposed:false,economyLabPaused:false,bankSync:false,
});
g.activeCol=g.col;
assert(g.pickUpScooter(scooter),'own stationary scooter can be carried');
assert.equal(scooter.model.group.parent,player.root);
const outsideFallback={...owned.pos!};
g.camera.position.set(10000,0,10000);g.updateChunks();assert(scooter.model.group.visible,'distance culling cannot hide a held scooter');
assert(!g.pedestrianVehicles().length && !g.aiCtx().vehicles.includes(scooter),'a held scooter is not a ghost obstacle');
g.previewTuning(owned.uid,{...owned.tuning,paint:'#abcdef'});
assert.deepEqual(scooter.model.group.position.toArray(),[0,.9,.64],'tuning preview preserves the hand attachment');
g.enterBuilding(house,true);assert(g.interior && g.state.location.b===house.id,'carry through the real home entrance');
g.syncScooterScene();assert.equal(scooter.model.group.parent,player.root,'interior transition does not dispose the held scooter');
assert.equal(g.chargeScooterAtHome(scooter),false,'put it down before charging');
assert(g.save());let read=readSoloSave();assert.equal(read.status,'ok');
if(read.status==='ok') assert.deepEqual(read.state.vehicles[0].scooterIndoor?.location,{b:house.id},'closing while carrying restores the scooter in this interior');
let dropped=false;
for(let z=g.interior.bounds.z0+1;z<g.interior.bounds.z1-1&&!dropped;z+=.8)for(let x=g.interior.bounds.x0+1;x<g.interior.bounds.x1-1&&!dropped;x+=.8){g.px=x;g.pz=z;g.py=0;g.pa=0;dropped=g.putDownScooter();}
assert(dropped,'there is room to put the scooter down in the actual house');
assert.equal(scooter.model.group.parent,scene);assert(owned.scooterIndoor);const indoor={...owned.scooterIndoor!};
g.px=scooter.x;g.pz=scooter.z;g.py=scooter.y;
const realNow=Date.now;let now=1000000;Date.now=()=>now;
assert(g.chargeScooterAtHome(scooter));now+=179999;g.updateScooterCharges();assert.equal(scooter.fuel,42,'not before three minutes');
failWrite=true;now++;g.updateScooterCharges();assert.equal(scooter.fuel,42,'failed persistence rolls back charging');failWrite=false;
assert(g.chargeScooterAtHome(scooter));now+=180000;g.updateScooterCharges();
assert.equal(scooter.fuel,100);assert.equal(state.money,1000,'home charging is free');Date.now=realNow;

assert.deepEqual(owned.pos,outsideFallback,'indoor parking does not overwrite outdoor fallback with interior coordinates');
g.exitInterior();g.syncScooterScene();assert.equal(scooter.model.group.visible,false,'no duplicate parked outside');
g.camera.position.set(scooter.x,0,scooter.z);g.updateChunks();assert.equal(scooter.model.group.visible,false,'outdoor distance culling cannot resurrect an indoor scooter');
assert(!g.pedestrianVehicles().length && !g.aiCtx().vehicles.includes(scooter),'an indoor scooter is not an outdoor obstacle');
assert.deepEqual(owned.scooterIndoor,indoor);
assert(g.save());read=readSoloSave();assert.equal(read.status,'ok');
if(read.status==='ok'){assert.deepEqual(read.state.vehicles[0].scooterIndoor,indoor);assert(usableOnlineSnapshot(read.state));}
g.enterBuilding(house,true);g.syncScooterScene();assert.equal(scooter.model.group.parent,scene);assert.equal(scooter.model.group.visible,true);
g.px=scooter.x;g.pz=scooter.z;g.py=scooter.y;
g.tryEnterVehicle();assert.equal(g.inVeh,scooter,'can mount the owned scooter inside the home');
const beforeRide={x:scooter.x,z:scooter.z},warnings:string[]=[];
Object.assign(g,{settings:{transmission:'auto'},input:{move:()=>({x:0,y:1}),down:()=>false,pressed:()=>false,vDown:()=>false,vPressed:()=>false},
  cruise:0,autopilot:false,driftAssist:false,buzzT:0,passenger:false,rental:null,job:null,
  isWater:()=>false,driveByUpdate(){},updateExhaust(){},toast:(t:string)=>warnings.push(t),indoorScooterWarningAt:0,
  peds:{peds:[{kind:'static',x:scooter.x,z:scooter.z}],clearStatic(){},addStatic(){}}});
for(let i=0;i<50;i++) g.updateDriving(1/60);
assert(Math.hypot(scooter.x-beforeRide.x,scooter.z-beforeRide.z)>.05,'the real driving update uses indoor collision');
assert(warnings.some(t=>t.includes('не катайтесь')),'nearby NPCs object to indoor riding');
g.exitVehicle();assert.equal(g.inVeh,null);assert.equal(owned.scooterIndoor?.x,scooter.x,'dismount saves the indoor position');
g.px=scooter.x;g.pz=scooter.z;g.py=scooter.y;
scooter.fuel=30;owned.fuel=30;assert(g.chargeScooterAtHome(scooter));
assert(g.pickUpScooter(scooter),'can pick it up after returning home');
assert.equal(g.scooterCharges.size,0,'lifting the scooter cancels charging');
scooter.fuel=30;owned.fuel=30;state.properties=[];
assert.equal(g.chargeScooterAtHome(scooter),false,'a guest cannot charge in somebody else’s home');
state.properties.push(`${house.id}:0`);
g.exitInterior();g.syncScooterScene();
assert(g.putDownScooter(),'take the same scooter outside');assert.equal(owned.scooterIndoor,undefined);assert.equal(scooter.model.group.parent,vehGroup);
scooter.fuel=30;owned.fuel=30;g.px=scooter.x;g.pz=scooter.z;g.chargeCar();
assert.equal(scooter.fuel,30,'a charger cannot be used away from a station');
const station=L.props.find(p=>p.t==='evcharger' && !L.buildings.some(b=>b.kind==='service' && Math.hypot(b.door.x-p.x,b.door.z-p.z)<20) && !L.marketLot.some(m=>Math.hypot(m.x-p.x,m.z-p.z)<30))!;
assert(station);scooter.place(station.x+2,station.z,0,0);g.px=scooter.x;g.pz=scooter.z;g.inVeh=scooter;g.passenger=false;
let panel:any;g.openPanel=(p:any)=>{panel=p;};
const chargePrompt=g.findPrompt();assert(chargePrompt?.text.includes('электрозарядка'));chargePrompt.act();assert.equal(panel.kind,'charge');
g.chargeCar();assert.equal(scooter.fuel,100);assert(state.money<1000,'charging station takes the normal fee');
assert(g.save());read=readSoloSave();assert.equal(read.status,'ok');
if(read.status==='ok') assert.equal(read.state.vehicles[0].fuel,100,'charge survives reload');
scooter.dispose();player.dispose();
console.log('✓ scooter: distance battery, empty battery, live speed/charge display and seated rider');
console.log('✓ real home entrance, carry, indoor parking, guest restriction, charging, exit and save/reload');
