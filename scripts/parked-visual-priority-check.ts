import './domstub';
import { strict as assert } from 'node:assert';
import { selectParkedVehicles, type ParkedVehicleVisual, type ParkedVehiclePlate } from '../src/game/parkedVehicleVisual';
import { Game } from '../src/game/game';

const row = (id: string, x: number) => ({ vehicle: [id,'lada','#aabbcc',x,0,0,0,''] as ParkedVehicleVisual,
  plate: [id,'А123ВС 77',1,0] as ParkedVehiclePlate });
const items = Array.from({length:16}, (_, i) => row('car'+i,100-i));
items.unshift(row('bad',NaN));
let selected = selectParkedVehicles(items,{x:0,z:0},'car0');
assert.equal(selected.vehicles.length,12); assert.equal(selected.vehicles[0][0],'car0', 'последняя машина сохранена даже если она дальше остальных');
assert(selected.vehicles.some(v=>v[0]==='car15')); assert(!selected.vehicles.some(v=>v[0]==='bad'));
assert.deepEqual(selected.plates.map(p=>p[0]),selected.vehicles.map(v=>v[0]));
assert.deepEqual(selectParkedVehicles([...items].reverse(),{x:0,z:0},'car0'),selected,'порядок не зависит от массива');
selected = selectParkedVehicles(items,{x:0,z:0},null); assert.equal(selected.vehicles[0][0],'car15');
const badPlate=row('badplate',1); badPlate.plate=['someone','А123ВС 77',1,1];
assert.equal(selectParkedVehicles([badPlate],{x:0,z:0},null).plates.length,0);
assert.deepEqual(selectParkedVehicles(items,{x:NaN,z:0},null),{vehicles:[],plates:[]});

let saves=0, notices:string[]=[]; const own:any={uid:'car0'};
const vehicle:any={owned:own,isHeli:false,speed:0,x:20,z:30,y:0,heading:0,spec:{wid:2,len:4},forward:()=>({x:0,z:1})};
const g:any=Object.create(Game.prototype);
Object.assign(g,{state:{vehicles:[own]},inVeh:vehicle,passenger:false,soloDetained:()=>false,autopilot:false,
  scene:{add(){}},player:{root:{scale:{setScalar(){}}},setItem(){}},col:{solidAt:()=>false,groundAt:()=>0},
  headlight:{intensity:0},neonLight:{intensity:0},sound:{door(){},engine(){},heliSound(){}},
  toast:(s:string)=>notices.push(s),save:()=>{saves++;return true;}});
g.activeCol=g.col;
g.exitVehicle();assert.equal(saves,1);assert.equal(g.inVeh,null);assert.equal(vehicle.speed,0);
g.inVeh=vehicle;vehicle.speed=4;g.activeCol=g.col;
g.exitVehicle();assert.equal(saves,1);assert.equal(g.inVeh,vehicle);assert.match(notices.at(-1)!,/Остановитесь/);
vehicle.speed=0;g.passenger=true;g.exitVehicle();assert.equal(saves,1,'пассажир не сохраняет чужое положение');
g.inVeh=vehicle;g.passenger=false;g.exitVehicle(true);assert.equal(saves,1,'принудительный выход не запускает дополнительное сохранение');
console.log('✓ припаркованные машины: приоритет последней, ближайшие и запись при обычном выходе');
