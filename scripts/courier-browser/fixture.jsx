// Non-production browser fixture: real courier methods/UI and an isolated
// WebGL stage, without loading the full game world or starting a network game.
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import * as THREE from 'three';
import '../../src/index.css';
import {Game} from '../../src/game/game';
import {Character} from '../../src/game/character';
import {Vehicle} from '../../src/game/vehicles';
import {defaultLook} from '../../src/game/data';
import {RNG} from '../../src/game/config';
import {newState} from '../../src/game/state';
import {generateLayout} from '../../src/game/worldgen';
import {buildInterior} from '../../src/game/interiors';
import {makeCourierCutscene} from '../../src/game/courierCutscene';
import {CourierHr} from '../../src/ui/Work';
import {Tablet} from '../../src/ui/Tablet';
import {InventoryGrid} from '../../src/ui/InventoryGrid';

const layout=generateLayout(),officeBuilding=layout.buildings.find(b=>b.kind==='office'&&b.enter);
const office=buildInterior('office',{layout}),state=newState('f',layout.playerSpawn),messages=[];
state.location={b:officeBuilding.id};
const game=Object.create(Game.prototype);
Object.assign(game,{
  disposed:false,initializing:false,online:false,onlineRequired:false,offlineWalk:false,economyLabPaused:false,bankSync:false,onlineExitPending:false,
  state,L:layout,vehicles:[],rng:new RNG(15),job:null,inVeh:null,rideRemote:null,interior:office,interiorKind:'office',
  panel:{type:'courierhr'},px:office.spawn.x,pz:office.spawn.z,py:0,pa:office.spawn.a,
  player:new Character(state.look),sound:{click(){},door(){},coin(){},error(){}},toast:text=>messages.push(text),
});
const api={game,messages};window.courierFixture=api;

function Stage(){
  const mount=useRef(null);
  useEffect(()=>{
    const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    renderer.setPixelRatio(1);renderer.setSize(1000,650);renderer.setClearColor('#b6c6ce');
    mount.current.appendChild(renderer.domElement);
    let cleanup=()=>{};
    const aspect=1000/650;
    api.draw=(kind,param)=>{
      cleanup();
      if(kind==='cutscene'){
        const cut=makeCourierCutscene(game.state.look,'#facc15',aspect);cut.update(param);
        renderer.render(cut.scene,cut.camera);cleanup=()=>cut.dispose();
        return {lid:cut.scene.getObjectByName('bag-lid-hinge').rotation.x,parcel:cut.scene.getObjectByName('delivery-parcel').visible};
      }
      const scene=new THREE.Scene();scene.background=new THREE.Color('#c4d6de');
      scene.add(new THREE.HemisphereLight(0xffffff,0x687f8c,2));
      const light=new THREE.DirectionalLight(0xffffff,1.5);light.position.set(3,6,4);scene.add(light);
      const geo=new THREE.PlaneGeometry(20,20),mat=new THREE.MeshLambertMaterial({color:'#8caaa0'});
      const floor=new THREE.Mesh(geo,mat);floor.rotation.x=-Math.PI/2;floor.position.y=-.02;scene.add(floor);
      const camera=new THREE.PerspectiveCamera(40,aspect,.05,100);let object;
      if(kind==='vehicle'){
        const v=new Vehicle(param,'player');object=v.model.group;scene.add(object);
        camera.position.set(2.6,1.8,3.2);camera.lookAt(0,.65,0);cleanup=()=>{v.dispose();geo.dispose();mat.dispose();};
      } else {
        const gender=param?.gender??'f',look=defaultLook(gender);
        if(kind==='beach')Object.assign(look,{top:'swim',bottom:'swim',topColor:gender==='f'?'#db2777':'#1d4ed8',bottomColor:gender==='f'?'#db2777':'#1d4ed8',shoes:'@barefoot'});
        else Object.assign(look,{top:'shirt',topColor:'#facc15',bottom:'trousers',bottomColor:'#a16207',shoes:'#111827'});
        const c=new Character(look);if(kind==='bag')c.setCourierBag('#facc15');scene.add(c.root);c.pose('idle',0);
        camera.position.set(2,1.6,kind==='bag'?-3.2:3.2);camera.lookAt(0,1,0);cleanup=()=>{c.dispose();geo.dispose();mat.dispose();};
      }
      renderer.render(scene,camera);return {ok:true};
    };
    api.draw('cutscene',0);
    return()=>{cleanup();renderer.dispose();renderer.domElement.remove();delete api.draw;};
  },[]);
  return <div ref={mount} id="stage"/>;
}
function App(){
  const [screen,setScreen]=useState('interview');
  api.show=name=>{if(name==='interview')game.panel={type:'courierhr'};setScreen(name);};
  return <div className="lg-game" style={{background:'#344b54',minHeight:'100vh'}}>
    {screen==='interview'&&<CourierHr g={game} close={()=>{game.panel=null;setScreen('done');}}/>}
    {screen==='done'&&<div>Собеседование закончено</div>}
    {screen==='store'&&<Tablet key="store" g={game} close={()=>setScreen('done')} initial="store"/>}
    {screen==='courier'&&<Tablet key="courier" g={game} close={()=>setScreen('done')} initial="courier"/>}
    {screen==='inventory'&&<div style={{padding:20,overflow:'auto',maxHeight:'100vh'}}><InventoryGrid g={game}/></div>}
    {screen==='stage'&&<Stage/>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
