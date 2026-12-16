import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {Game} from '../src/game/game';
import {newState} from '../src/game/state';

const layout=generateLayout(),col=new Collision(layout.colliders);
const boxes=layout.props.filter(p=>p.t==='foodbox');assert.equal(boxes.length,6);
const g=Object.create(Game.prototype) as any;
let opened:unknown=null;
Object.assign(g,{L:layout,col,vehicles:[],questPeds:{},state:newState('m',{x:0,z:0,a:0}),
  py:0,fishT:-1,online:false,openPanel:(p:unknown)=>opened=p});
for(const box of boxes) {
  let available=false;
  // Sample approaches with a standing player. Nearby shop entrances have
  // higher prompt priority, so the test must find an actual food prompt.
  for(const radius of [1.2,1.8,2.4,3]) {
    for(let i=0;i<24;i++) {
      const a=2*Math.PI*i/24, desired={x:box.x+Math.cos(a)*radius,z:box.z+Math.sin(a)*radius}, p={...desired};
      col.pushCircle(p,.35,0,1.7,.45);
      if(Math.hypot(p.x-desired.x,p.z-desired.z)>.01)continue;
      g.px=p.x;g.pz=p.z;const prompt=g.findPrompt();
      if(!prompt?.text.includes('Доставка еды'))continue;
      opened=null;prompt.act();assert.deepEqual(opened,{type:'svc',kind:'food'});available=true;break;
    }
    if(available)break;
  }
  assert(available,`no collision-free food prompt at ${box.x},${box.z}`);
}
console.log(`✓ ${boxes.length} городских автоматов: подход и открытие меню доставки`);
