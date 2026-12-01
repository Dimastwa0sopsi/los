import './domstub';
import {strict as assert} from 'node:assert';
import {IB,buildInterior} from '../src/game/interiors';
import {Collision} from '../src/game/collision';
import {Game} from '../src/game/game';
const tv=IB.prototype.tv; const tvCalls:any[][]=[];
try {
 IB.prototype.tv=function(...args){tvCalls.push(args);return tv.apply(this,args);};
 for(const kind of ['apt_eco','apt_mid','apt_lux'] as const){
  tvCalls.length=0; const it=buildInterior(kind); assert(tvCalls.some(a=>a[4]===true));
  const door=it.bathDoor!; assert(door && !door.open); const act=it.acts.find(a=>a.action==='bathroom_door')!; assert(act);
  const col=new Collision(it.colliders,4); col.dynamic.push(door.box);
  const center=(door.box.x0+door.box.x1)/2,z=(door.box.z0+door.box.z1)/2;
  assert(col.query(center,z,.1).includes(door.box));
  let msg='';const g:any={L:{buildings:[]},state:{},interior:it,activeCol:col,px:center,pz:z+1,sound:{door:()=>{}},toast:(s:string)=>msg=s};
  Game.prototype.actPrompt.call(g,'bathroom_door','').act();assert(door.open);assert(!col.query(center,z,.1).includes(door.box));
  g.pz=z;Game.prototype.actPrompt.call(g,'bathroom_door','').act();assert(door.open);assert(msg.includes('Отойдите'));
  g.pz=z-1;Game.prototype.actPrompt.call(g,'bathroom_door','').act();assert(!door.open);assert(col.query(center,z,.1).includes(door.box));
  it.dispose();
 }
} finally {IB.prototype.tv=tv;}
const plane=IB.prototype.plane;let evac=0;
try {IB.prototype.plane=function(...args){if(args[0].includes('ПЛАН ЭВАКУАЦИИ'))evac++;return plane.apply(this,args);};const hall=buildInterior('hall');assert.equal(evac,0);hall.dispose();const shop=buildInterior('shop24');assert(evac>0);shop.dispose();}finally{IB.prototype.plane=plane;}
console.log('✓ квартиры: полка, дверь и коллизия с двух сторон; план эвакуации в подъезде убран');
