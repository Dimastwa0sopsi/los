import './domstub';
import {strict as assert} from 'node:assert';
import * as THREE from 'three';
import {Game} from '../src/game/game';

(async()=>{
 const now=performance.now(), remote:any={id:2,x:900,y:0,z:700,a:0,ikey:''};
 const peer:any={id:2,st:{x:900,y:0,z:700,i:''},stT:now};
 let stopped=0,ended=0,closed=0,releases=0,begun=0,lease=true,listening=0,voiceTicks=0,micStarts=0;
 const net:any={id:1,gameAdmin:true,sessionReady:true,ready:true,voiceSupported:true,players:new Map([[2,peer]]),
  beginGameAdminWatch:async(id:number)=>{begun++;return id===2;},renewGameAdminWatch:()=>lease,
  endGameAdminWatch:()=>ended++,displayName:()=> 'Игрок',setMoney(){},requestOfflineVehicles(){}};
 const voice:any={active:false,stop:()=>{stopped++;voice.active=false;},startListening:()=>{listening++;voice.active=true;},
  tick:()=>voiceTicks++,start:()=>micStarts++};
 const g:any=Object.create(Game.prototype);
 Object.assign(g,{online:true,net,remotes:new Map([[2,remote]]),spectateId:null,spectateStarting:false,spectateAttempt:0,spectatePendingNet:null,
  disposed:false,interior:null,inVeh:null,rideRemote:null,rideOn:null,settings:{voiceEnabled:true},netT:0,netMoveT:0,pedNetT:0,
  px:10,py:0,pz:20,camYaw:0,state:{health:100,money:20000},player:{root:{visible:true}},
  input:{releaseAll:()=>releases++},voice,camera:new THREE.PerspectiveCamera(),
  closePanel:()=>closed++,followSky:()=>{},toast:()=>{},col:{ray:()=>null},isWater:()=>false,
  updateCarPuppets(){},updateRemotes(){},updateOfflineParked(){}});
 assert(await g.startSpectate(2));assert.equal(begun,1);assert.equal(stopped,1);assert.equal(closed,1);assert.equal(g.spectateId,2);
 g.updateCamera(1/30);assert.equal(g.px,10);assert.equal(g.pz,20);assert.equal(g.player.root.visible,false);
 assert(Math.hypot(g.camera.position.x-remote.x,g.camera.position.z-remote.z)<7,'camera follows the remote, not the real avatar');
 g.updateNet(.01);g.toggleVoice();assert.equal(listening,0);assert.equal(voiceTicks,0);assert.equal(micStarts,0,'watching cannot restart voice');
 g.stopSpectate();assert.equal(g.spectateId,null);assert.equal(ended,1);assert.equal(g.player.root.visible,true);assert(releases>=2);
 g.updateNet(.01);assert.equal(listening,1);assert.equal(voiceTicks,1,'ordinary listening resumes only after watching stops');
 g.inVeh={};assert.equal(await g.startSpectate(2),false);assert.equal(begun,1);g.inVeh=null;
 peer.stT=performance.now()-6000;assert.equal(await g.startSpectate(2),false);peer.stT=performance.now();
 assert(await g.startSpectate(2));lease=false;g.updateCamera(1/30);assert.equal(g.spectateId,null,'lost lease stops the camera before server visibility can expire');
 lease=true;peer.stT=performance.now();assert(await g.startSpectate(2));remote.ikey='12::';g.updateCamera(1/30);assert.equal(g.spectateId,null,'the camera stops at an interior');remote.ikey='';
 const deferred:((v:boolean)=>void)[]=[];net.beginGameAdminWatch=()=>new Promise<boolean>(r=>deferred.push(r));
 const inFlight=g.startSpectate(2);g.updateNet(.01);g.toggleVoice();
 assert.equal(listening,1);assert.equal(voiceTicks,1);assert.equal(micStarts,0,'voice stays off while the lease is pending');
 const endBeforeSecond=ended;assert.equal(await g.startSpectate(2),false);assert.equal(ended,endBeforeSecond,'a second click does not cancel the first');
 g.inVeh={};deferred.shift()!(true);assert.equal(await inFlight,false);assert.equal(g.spectateId,null,'a changed player state during authorization must not start watching');g.inVeh=null;
 // Damage invalidates an outstanding authorization. A late acknowledgement of
 // the old attempt must not cancel a new authorization on the same socket.
 const old=g.startSpectate(2);g.damagePlayer(1);const afterDamage=ended;
 assert.equal(g.spectateStarting,false);const current=g.startSpectate(2);
 deferred.shift()!(true);assert.equal(await old,false);assert.equal(ended,afterDamage);assert.equal(g.spectateStarting,true);
 deferred.shift()!(true);assert(await current);assert.equal(g.spectateId,2);
 g.damagePlayer(1);assert.equal(g.spectateId,null);assert(ended>=6,'all stopped or rejected leases are released');
 // Both a pending authorization and an active watch must stop gifts locally,
 // before *any* balance/inventory mutation or network transmission. Once the
 // watch has ended, the ordinary legacy transfer path remains available.
 const sent:unknown[][]=[],notices:string[]=[];let saves=0;
 const transfer:any=Object.create(Game.prototype);
 Object.assign(transfer,{bankSync:false,spectateStarting:true,spectateId:null,
  state:{money:200,inventory:{bread:5},look:{mask:false}},weapon:'fists',
  net:{findByNick:()=>({nick:'Target'}),sendGift:(...args:unknown[])=>sent.push(args)},
  sysMsg:(s:string)=>notices.push(s),sound:{coin(){}},save:()=>{saves++;return true;}});
 const refuse=()=>{
  transfer.giveMoney('Target',50);transfer.giveItem('Target','bread',2);
  assert.equal(transfer.state.money,200);assert.equal(transfer.state.inventory.bread,5);
  assert.equal(sent.length,0);assert.equal(saves,0);
 };
 refuse();transfer.spectateStarting=false;transfer.spectateId=2;refuse();
 assert(notices.every(s=>s.includes('завершите наблюдение')));
 transfer.spectateId=null;transfer.giveMoney('Target',50);transfer.giveItem('Target','bread',2);
 assert.equal(transfer.state.money,150);assert.equal(transfer.state.inventory.bread,3);
 assert.deepEqual(sent,[['money',50,0,'Target'],['item','bread',2,'Target']]);assert.equal(saves,2);
 console.log('✓ spectator game: stationary avatar, camera, lease, voice suppression, damage and session-race cleanup');
 console.log('✓ gifts: pending/active observation refuses before wallet or inventory changes; ordinary sending resumes afterwards');
})().catch(e=>{console.error(e);process.exitCode=1;});
