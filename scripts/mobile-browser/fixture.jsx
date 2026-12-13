// Isolated, non-production fixture: the real input and UI components are mounted
// over a lightweight game adapter, allowing Chromium to exercise native capture.
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../src/index.css';
import {Input} from '../../src/game/input';
import {defaultSettings} from '../../src/game/config';
import {defaultLook} from '../../src/game/data';
import {Hud, MapCanvas} from '../../src/ui/Hud';
import {MobileControls} from '../../src/ui/MobileControls';
import {MobileCameraLook} from '../../src/ui/MobileCameraLook';
import {CharacterEditor} from '../../src/ui/CharacterEditor';
import {TestDrive} from '../../src/ui/TestDrive';

const input = new Input(document.documentElement);
input.touchMode = true;
const events = {taps:[], equips:[], panels:[], map:[]};
const tap = input.tapV.bind(input);
input.tapV = name => { events.taps.push(name); tap(name); };
const state = {look:defaultLook('m'), limited:[]};
const game = {
  input, settings:{...defaultSettings(), control:'mobile', hints:'short', padFoot:[]},
  voice:{micOn:false, micLevel:null, connectionStatus:'ok'},
  offlineWalk:false, destination:{x:2,z:3}, gpsRoute:[], nav:{}, minimap:null, editorYaw:0,
  L:{buildings:[]},
  getState:() => state, playerWorldPos:() => ({x:10,z:20,a:0}), drawBigMap:(_canvas,view) => { game.lastMap={...view}; },
  mapClick:(x,z,mode) => events.map.push({x,z,mode}),
  openPanel:p => events.panels.push(p), setSettings:s => {game.settings=s; refresh()},
  toggleVoice:() => {game.voice.micOn=!game.voice.micOn; refresh()},
  ownedWeapons:() => ['fists','pistol','knife','shotgun'], setWeapon:id => {events.equips.push(id)},
  previewLook:() => {}, finishEditor:() => {}, revertLook:() => {}, closePanel:() => {},
  toast:() => {}, chatFocus:() => {},
};
const driving={passenger:false, heli:false, name:'Тест', kmh:0,rpm:0,gear:'D',alt:0,fuel:100,lights:false,autopilot:false,cruise:0,diag:null,canHydro:false,hydro:0};
const hud={location:'Лос-Город', nav:{dist:545,eta:23,min:0,done:0}, health:80, food:75,water:80,energy:70,
  time:'18:05',weather:'clear',money:123456,gain:0,wanted:0,chase:null,crouch:false,blocking:false,
  online:{status:'online',nick:'Игрок',players:2}, vehicle:null, hotbar:[{id:'fists',name:'Кулаки',key:1},
  {id:'pistol',name:'Пистолет',key:2},{id:'knife',name:'Нож',key:3},{id:'shotgun',name:'Дробовик',key:4}],weapon:'fists',
  prompt:null,promptKeys:[],gun:null,trip:0,hurt:0,hitMarker:false,drift:0,driftAssist:false,firstPerson:false};
let refresh = () => {};
function App(){
  const [,render]=useState(0); const [scene,setScene]=useState('foot'); const [mobile,setMobile]=useState(true);
  refresh=()=>render(n=>n+1);
  window.mobileFixture = {
    game, hud, input, events,
    scene:name=>{hud.vehicle=name==='drive'?{...driving}:name==='passenger'?{...driving,passenger:true}:null; setScene(name);},
    mobile:v=>setMobile(v), refresh,
    reset:()=>{input.enabled=true;input.releaseAll();events.taps.length=events.equips.length=events.panels.length=events.map.length=0;},
    snapshot:()=>({held:[...input.vbtn],joy:{...input.joy},lookDX:input.lookDX,lookDY:input.lookDY,zoom:input.zoomDelta,
      taps:[...events.taps],equips:[...events.equips],panels:[...events.panels],map:[...events.map],yaw:game.editorYaw, generation:input.releaseGeneration}),
  };
  return <div className="lg-game" style={{background:'linear-gradient(#627d89,#294c32 58%,#17251a)'}}>
    {(scene==='foot'||scene==='drive'||scene==='passenger') && <><Hud g={game} hud={hud} mobile={mobile}/>{mobile && <MobileControls g={game} hud={hud}/>}</>}
    {scene==='camera' && <MobileCameraLook g={game}/>}
    {scene==='map' && <MapCanvas g={game} mode="waypoint" height="100vh"/>}
    {scene==='editor' && <CharacterEditor g={game} fresh={true}/>}
    {scene==='testdrive' && <TestDrive g={game} type="lada" color="#aabbcc" close={()=>setScene('foot')}/>}
    {scene==='empty' && <input id="text-input" aria-label="Текст"/>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
