import './domstub';
import React from 'react';
import TestRenderer,{act} from 'react-test-renderer';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {Game} from '../src/game/game';
import {makeSpawnCat} from '../src/game/spawnCatModel';
import {CAT_GUIDE_TOPICS,CAT_TALK_DISTANCE,spawnCatBench} from '../src/game/spawnCatGuide';
import {GamePanel} from '../src/ui/Panels';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const L=generateLayout(), spot=spawnCatBench(L.playerSpawn), col=new Collision(L.colliders);
assert(Math.hypot(spot.x-L.playerSpawn.x,spot.z-L.playerSpawn.z)<7,'лавочка должна быть у спавна');
assert.equal(L.props.filter(p=>p.t==='bench'&&p.x===spot.x&&p.z===spot.z&&p.r===spot.r).length,1,'одна лавочка для кота');
assert(!col.query(L.playerSpawn.x,L.playerSpawn.z,.35).some(b=>b.y1>.5&&b.y0<1.8),'лавочка не перекрывает спавн');
const front={x:spot.x,z:spot.z+1.3};
assert(!col.query(front.x,front.z,.3).some(b=>b.y1>.5&&b.y0<1.8),'к котику можно подойти спереди');
assert(Math.hypot(front.x-spot.x,front.z-spot.z)<CAT_TALK_DISTANCE);
const model=makeSpawnCat();model.position.set(spot.x,.49,spot.z);model.rotation.y=spot.r;
for(const part of ['body','head','eye','mouth','ear','hat','hat-brim','hat-pompom','tail'])assert(model.getObjectByName(part),`нет детали ${part}`);
assert.equal(model.children.filter(c=>c.name==='eye').length,2);assert.equal(model.children.filter(c=>c.name==='mouth').length,2);
const g=Object.create(Game.prototype) as any;let opened:any=null;
Object.assign(g,{px:front.x,pz:front.z,py:.15,intro:false,rideRemote:null,furnitureSeat:null,lying:false,inVeh:null,interior:null,rideOn:null,state:{camp:null},spawnCat:model,openPanel:(p:any)=>{opened=p;}});
const prompt=g.findPrompt();assert(prompt && prompt.keys.includes('E') && prompt.text.includes('котиком'));prompt.act();assert.equal(opened.type,'catGuide');
const text=(n:any):string=>typeof n==='string'?n:typeof n==='number'?String(n):!n?'':Array.isArray(n)?n.map(text).join(' '):text(n.children);
(async()=>{
 let closed=false,view!:TestRenderer.ReactTestRenderer;
 await act(async()=>{view=TestRenderer.create(<GamePanel g={{getState:()=>({})} as any} panel={{type:'catGuide'}} close={()=>{closed=true;}}/>)});
 assert(text(view.toJSON()).includes('Мурчик'));assert.equal(view.root.findAllByProps({'aria-pressed':true}).length,1);
 for(const topic of CAT_GUIDE_TOPICS){
  const button=view.root.findAllByType('button').find(b=>text(b.children)===topic.label);assert(button,topic.id);
  await act(async()=>button.props.onClick());
  assert(text(view.root.findByProps({'aria-live':'polite'}).children).includes(topic.text),topic.id);
 }
 assert(CAT_GUIDE_TOPICS.find(x=>x.id==='food')?.text.includes('вкусным кормом'));
 await act(async()=>view.root.findByProps({'aria-label':'Закрыть'}).props.onClick());assert(closed);
 await act(async()=>view.unmount());
 console.log('✓ котик у спавна: лавочка, подход, модель, E и темы разговора');
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
