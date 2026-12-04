import {strict as assert} from 'node:assert';
import {Collision} from '../src/game/collision';
import {generateLayout} from '../src/game/worldgen';
import {clearPoliceWalkSegmentLab as clear} from '../src/game/policeWalkCollisionLab';
const col=new Collision([{x0:1,x1:1.1,y0:0,y1:2,z0:-2,z1:2},{x0:-3,x1:3,y0:-1,y1:0,z0:-3,z1:3}],4);
const p=(x:number,y:number,z:number)=>({x,y,z});
assert(clear(col,p(0,0,0),p(.5,0,0)));
assert(!clear(col,p(.5,0,0),p(.9,0,0)),'стена с запасом на радиус');
assert(clear(col,p(.5,3,0),p(.9,3,0)),'уровень выше стены');
assert(!clear(col,p(0,0,0),p(2,0,0)),'слишком длинный шаг запрещён');
assert(!clear(col,p(0,0,0),p(.1,1,0)),'изменение высоты не поддерживается');
assert(!clear(col,p(NaN,0,0),p(0,0,0)));
// Exercise the server movement simulator against the real Collision adapter.
const {createPoliceWalkSimulationLab}=require('../server/police-walk-simulation-lab.cjs');
let now=1000;const sim=createPoliceWalkSimulationLab({clock:()=>now,spawnFor:()=>p(0,0,0),sessionActive:()=>true,canMove:()=>true,clearSegment:(_actor:string,a:ReturnType<typeof p>,b:ReturnType<typeof p>)=>clear(col,a,b)});
assert(sim.attach('alice','s').ok);
for(let i=0;i<20;i++){assert(sim.submit('alice','s',{seq:i,x:1,z:0}).ok);now+=100;sim.step('alice');}
assert(sim.snapshot('alice').player.x<.68,'шаги не проходят сквозь стену');
const L=generateLayout(),real=new Collision(L.colliders);
const box=L.colliders.find(b=>b.y0<=0 && b.y1>1.7 && b.x1-b.x0>1 && b.z1-b.z0>1)!;assert(box);
const inside=p((box.x0+box.x1)/2,0,(box.z0+box.z1)/2);
assert(!clear(real,inside,inside),'реальный коллайдер здания непроходим');
console.log('✓ проверка шага пешком: реальные коллайдеры, радиус, высота и запрет длинного перемещения');
