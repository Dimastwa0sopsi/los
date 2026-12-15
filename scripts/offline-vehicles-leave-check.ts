import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {Vehicle} from '../src/game/vehicles';
import {SAVE_KEY} from '../src/game/config';
import {MemoryStorage} from './memory-storage';
const storage=new MemoryStorage();(globalThis as any).localStorage=storage;
async function main(){
 const g=Object.create(Game.prototype) as any;
 let closed=0,swapped=0;
 const net:any={id:1,players:new Map([[1,{}]]),offlineVehicles:[{owner:2,vehicles:[['saved','lada','#aabbcc',10,0,15,0,'']],plates:[]}],sessionReady:true,accountSaved:true,close:()=>{closed++;}};
 Object.assign(g,{parkedInscribed:new Map(),offlineParkedOwners:new Set(),vehicles:[],px:10,pz:15,interior:null,drawDist:()=>100,col:{groundAt:()=>0},net,
 addVehicle:(v:Vehicle)=>g.vehicles.push(v),removeVehicle:(v:Vehicle)=>{const i=g.vehicles.indexOf(v);if(i>=0)g.vehicles.splice(i,1);v.dispose();},
 online:true,onlineRequired:false,onlineExitPending:false,economyLabPaused:false,panel:null,input:{enabled:true,releaseAll:()=>{}},save:()=>{},toast:()=>{},
 voice:{stop:()=>{}},remoteRadios:{clear:()=>{}},remotes:new Map(),peds:{clearPuppets:()=>{},onlineMode:true},removeCarPuppets:()=>{},
 state:{look:{gender:'m'}},L:{playerSpawn:{x:0,z:0,a:0}},swapState:()=>{swapped++;g.online=false;},setupQuest:()=>{},cb:{}});
 g.updateOfflineParked();assert.equal(g.vehicles.length,1);
 // A second visual whose owner is missing from the remote map is also cleaned.
 g.updateParkedInscribed(3,[],[],[['other','lada','#aabbcc',12,0,15,0,'']],[]);
 const own=new Vehicle('lada','owned');g.addVehicle(own);
 net.sessionReady=false;await g.leaveOnline();assert.equal(g.vehicles.length,3,'без подтверждения нельзя завершать выход');assert.equal(closed,0);
 net.sessionReady=true;net.accountSaved=true;
 storage.setItem(SAVE_KEY,'{damaged');await g.leaveOnline();
 assert.equal(storage.getItem(SAVE_KEY),'{damaged');assert.equal(closed,0);assert.equal(g.vehicles.length,3,'повреждённый соло-слот не перезаписываем');
 storage.removeItem(SAVE_KEY);await g.leaveOnline();
 assert.equal(closed,1);assert.equal(swapped,1);assert.deepEqual(g.vehicles,[own]);
 assert.equal(g.parkedInscribed.size,0);assert.equal(g.offlineParkedOwners.size,0);assert.equal(g.net,null);
 own.dispose();
 console.log('✓ выход из онлайна: чужие припаркованные копии удаляются, своя машина не затронута');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
