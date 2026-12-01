import {strict as assert} from 'node:assert';
import {astar,validRoadLink,generateLayout,type WorldLayout} from '../src/game/worldgen';

// Two branches: the short branch has a damaged link; the longer branch stays usable.
const nodes=[{id:0,x:0,z:0},{id:1,x:1,z:0},{id:2,x:0,z:2},{id:3,x:2,z:0}];
const edges=[{a:0,b:1,w:4},{a:1,b:3,w:4},{a:0,b:2,w:4},{a:2,b:3,w:4}];
const adj=[[{n:1,e:0},{n:2,e:2}],[{n:0,e:0},{n:3,e:1}],[{n:0,e:2},{n:3,e:3}],[{n:1,e:1},{n:2,e:3}]];
const world={nodes,edges,adj} as unknown as WorldLayout;
assert.deepEqual(astar(world,0,3),[0,1,3]);
assert.deepEqual(astar(world,0,0),[0]);
for(const id of [-1,4,NaN,1.5]) {assert.equal(astar(world,id,id),null);assert.equal(astar(world,0,id),null);}
const variants=[
 {...world,edges:edges.map((e,i)=>i===1?undefined:e)},
 {...world,edges:edges.map((e,i)=>i===1?{...e,a:0}:e)},
 {...world,edges:edges.map((e,i)=>i===1?{...e,w:0}:e)},
 {...world,edges:edges.map((e,i)=>i===1?{...e,w:NaN}:e)},
 {...world,nodes:nodes.map((n,i)=>i===1?{...n,x:NaN}:n)},
 {...world,adj:adj.map((links,i)=>i===1?[{n:999,e:1},{n:3,e:999}]:links)},
] as unknown as WorldLayout[];
for(const w of variants) assert.deepEqual(astar(w,0,3),[0,2,3],'должен обходить повреждённый участок');
const duplicate={...world,adj:adj.map((links,i)=>i===0?[{n:1,e:999},null,...links]:links)} as unknown as WorldLayout;
assert.deepEqual(astar(duplicate,0,3),[0,1,3],'исправная запись после повреждённой остаётся доступна');
const isolated={...world,adj:adj.map((links,i)=>i===0?[]:links)} as unknown as WorldLayout;
assert.equal(astar(isolated,0,3),null);
const noOutgoing={...world,adj:adj.map((links,i)=>i===3?[]:links)} as unknown as WorldLayout;
assert.deepEqual(astar(noOutgoing,0,3),[0,1,3],'для достижения цели исходящие рёбра не требуются');
const zero={...world,nodes:nodes.map((n,i)=>i===1?{...n,x:0,z:0}:n)} as unknown as WorldLayout;
assert.deepEqual(astar(zero,0,3),[0,2,3]);
const real=generateLayout();const usable=real.nodes.filter(n=>!n.dead && real.adj[n.id]?.length);
for(let i=0;i<80;i++) {
 const a=usable[(i*37)%usable.length], b=usable[(i*97+17)%usable.length];
 const path=astar(real,a.id,b.id);if(!path)continue;
 assert.equal(path[0],a.id);assert.equal(path[path.length-1],b.id);
 for(let j=0;j<path.length-1;j++)assert(real.adj[path[j]].some(link=>link.n===path[j+1] && validRoadLink(real,path[j],link)));
}
console.log('✓ построение пути: повреждённые рёбра, обход, дубли, границы и реальные маршруты');
