import './domstub';
import {strict as assert} from 'node:assert';
import * as THREE from 'three';
import {Game} from '../src/game/game';
import {Vehicle} from '../src/game/vehicles';
import {Collision} from '../src/game/collision';
import {newState} from '../src/game/state';
import {COURIER_SCOOTER_RATE} from '../src/game/courier';
import {SCOOTER_RATE} from '../src/game/data';

const rental=new Vehicle('scooter','rental'), messages:string[]=[];
const g=Object.create(Game.prototype) as any;
const state=newState('m',{x:0,z:0,a:0});state.money=30;
state.courier={company:'yandostavka',wearing:true,previous:{top:state.look.top,topColor:state.look.topColor,bottom:state.look.bottom,bottomColor:state.look.bottomColor,shoes:state.look.shoes},orders:[],completed:0};
Object.assign(g,{
  state,px:0,pz:0,py:0,pa:0,interior:null,inVeh:null,rideRemote:null,carrying:false,camMode:null,
  vehicles:[rental],job:null,taxi:null,service:null,rental:null,col:new Collision([]),
  settings:{transmission:'auto'},input:{move:()=>({x:0,y:0}),down:()=>false,pressed:()=>false,vDown:()=>false,vPressed:()=>false},
  player:{root:new THREE.Group(),pose(){}},sound:{engine(){},door(){},gear(){}},
  headlight:{intensity:0},neonLight:{intensity:0},cruise:0,autopilot:false,driftAssist:false,buzzT:0,
  isWater:()=>false,vehicleCollisions(){},driveByUpdate(){},updateExhaust(){},toast:(text:string)=>messages.push(text),
  seat(v:Vehicle){this.inVeh=v;this.passenger=false;},exitVehicle(){this.inVeh=null;this.rental=null;},
});
g.tryEnterVehicle();assert.equal(g.inVeh,rental);assert.equal(state.money,27);
assert.equal(g.rental.rate,COURIER_SCOOTER_RATE);assert.equal(g.rental.minutes,1);assert.equal(g.rental.paid,3);
assert(messages.at(-1)?.includes('F — завершить'));
state.courier.wearing=false; // even if clothing changes mid-ride, the start rate stays fixed
g.rental.t=59.95;g.updateDriving(.1);assert.equal(state.money,24);assert.equal(g.rental.minutes,2);assert.equal(g.rental.paid,6);
state.money=2;g.rental.t=59.95;g.updateDriving(.1);assert.equal(g.inVeh,null);assert.equal(state.money,2);
state.money=8;g.tryEnterVehicle();assert.equal(g.inVeh,null,'ordinary tariff needs the full first minute');
state.money=20;g.tryEnterVehicle();assert.equal(g.rental.rate,SCOOTER_RATE);assert.equal(state.money,11);
g.rental.t=59.95;g.updateDriving(.1);assert.equal(state.money,2);assert.equal(g.rental.paid,18);assert.equal(g.rental.minutes,2);

// Exercise the real follow camera with a scooter: small oscillations in heading
// and height, wheelie/lean and camera shake do not shake or roll the view.
const cameraGame=Object.create(Game.prototype) as any;
Object.assign(cameraGame,{
  inVeh:rental,rideRemote:null,remotes:new Map(),camera:new THREE.PerspectiveCamera(65,1),tmpV:new THREE.Vector3(),
  player:{root:new THREE.Group()},firstPerson:false,fishT:-1,camMode:null,panel:null,interior:null,
  camYaw:0,camPitch:.25,camDist:6,lastLook:2,waterDepthNow:0,L:{waterY:0},
  combat:{gunOut:false,aimF:0,shake:20},weapon:'fists',dizzyT:10,drugT:10,followSky(){},
  col:{ray:(_x:number,_y:number,_z:number,_dx:number,_dy:number,_dz:number,d:number)=>d},
});
rental.x=0;rental.z=0;rental.y=0;rental.speed=6;rental.heading=0;rental.lean=0;rental.wheelie=0;
for(let i=0;i<120;i++){
  rental.heading=i%2 ? .04 : -.04;rental.y=i%2 ? .02 : -.02;rental.lean=i%2 ? .6 : -.6;rental.wheelie=.35;
  cameraGame.updateCamera(1/60);
}
assert(Math.abs(cameraGame.camYaw)<1e-9,'tiny steering oscillations are inside the dead zone');
assert(Math.abs(cameraGame.stableRideCamera.y-(rental.spec.hei*.8+.6))<.04,'small bumps do not move target vertically');
cameraGame.camera.updateMatrixWorld();assert(Math.abs(cameraGame.camera.matrixWorld.elements[1])<1e-8,'camera right vector remains level despite lean/shake');
rental.heading=1;rental.y=3;
for(let i=0;i<240;i++)cameraGame.updateCamera(1/60);
assert(cameraGame.camYaw>.8 && cameraGame.camYaw<1,'camera still follows a deliberate turn');
assert(cameraGame.stableRideCamera.y>3,'camera follows a real change of elevation');
const car=new Vehicle('lada','player');cameraGame.inVeh=car;cameraGame.updateCamera(1/60);
assert.equal(cameraGame.stableRideCamera,null,'ordinary cars do not inherit scooter camera smoothing');
rental.dispose();car.dispose();
console.log('✓ scooter rental: courier and regular rates, first/subsequent minutes, fixed session price and insufficient funds');
console.log('✓ ride camera: dead zone, level horizon, bump smoothing, elevation and deliberate turns');
