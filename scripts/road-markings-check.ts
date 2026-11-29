import {strict as assert} from 'node:assert';
import {crosswalksForEdge} from '../src/game/roadMarkings';
import {visibleRoadIntervals} from '../src/game/roadSurface';
import {generateLayout,type WorldLayout} from '../src/game/worldgen';
const fake={nodes:[{id:0,x:0,z:0,gi:1},{id:1,x:60,z:0,gi:2}],edges:[{id:0,a:0,b:1,kind:'city',w:12}],adj:[[{},{},{}],[{},{},{}]]} as unknown as WorldLayout;
let out=crosswalksForEdge(fake,0,[[0,1]],.1,.9);
assert.equal(out.length,2);assert.equal(out[0].node,0);assert.equal(out[1].node,1);
assert(Math.abs(out[0].ax-9.2)<1e-8 && Math.abs(out[0].bx-6.2)<1e-8);
assert(Math.abs(out[1].ax-50.8)<1e-8 && Math.abs(out[1].bx-53.8)<1e-8);
assert.equal(out[0].width,11.4);
assert.equal(crosswalksForEdge(fake,0,[[.15,1]],.1,.9).length,1,'частично скрытый переход не рисуется');
assert.equal(crosswalksForEdge(fake,0,[[.2,.8]],.1,.9).length,0,'нет переходов на скрытой дороге');
assert.equal(crosswalksForEdge(fake,0,[[0,1]],.49,.51).length,0,'короткий остаток не вмещает переход');
(fake.adj[0] as unknown[]).pop();assert.equal(crosswalksForEdge(fake,0,[[0,1]],.1,.9).length,1,'нет перехода на сквозной улице без перекрёстка');
fake.nodes[1].gi=undefined;assert.equal(crosswalksForEdge(fake,0,[[0,1]],.1,.9).length,0,'нет перехода вне городского узла');
const L=generateLayout();let count=0;
for(const e of L.edges){
 const a=L.nodes[e.a],b=L.nodes[e.b],len=Math.hypot(b.x-a.x,b.z-a.z);if(!len)continue;
 const trimA=a.gi!==undefined?6/len:0,trimB=b.gi!==undefined?6/len:0;
 const visible=visibleRoadIntervals(L.roadSegments,e.id);
 for(const c of crosswalksForEdge(L,e.id,visible,trimA,1-trimB)){
  assert(L.nodes[c.node].gi!==undefined && L.adj[c.node].length>=3);
  assert(Math.abs(Math.hypot(c.bx-c.ax,c.bz-c.az)-3)<1e-6);
  assert(c.width<=e.w);count++;
 }
}
assert(count>100,'на реальной карте должны остаться городские переходы');
console.log(`✓ дорожная разметка: ${count} переходов на видимых участках у перекрёстков`);
