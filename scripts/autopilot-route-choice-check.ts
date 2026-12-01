import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {validRoadLink,type WorldLayout} from '../src/game/worldgen';

// One long edge to the far end versus two shorter edges to the near end.
// Counting nodes selects the far end even though the car must drive far past
// the destination on the final road segment.
const nodes=[{id:0,x:-10,z:0},{id:1,x:0,z:0},{id:2,x:100,z:0},{id:3,x:100,z:100},{id:4,x:50,z:50}];
const ends=[[0,1],[1,2],[1,4],[4,3],[2,3]];
const edges=ends.map(([a,b],id)=>({id,a,b,w:12,kind:'city'}));
const adj=nodes.map(()=>[] as {n:number;e:number}[]);
for(const e of edges){adj[e.a].push({n:e.b,e:e.id});adj[e.b].push({n:e.a,e:e.id});}
const L={nodes,edges,adj} as unknown as WorldLayout;
const game=Object.create(Game.prototype) as any;game.L=L;
const car={x:-5,z:0,forward:()=>({x:1,z:0})};
const route=(x:number,z:number)=>game.routeFor(car,{x,z});
const near3=route(100,95);assert(near3);assert.deepEqual(near3.route,[0,1,4,3,2]);
assert(near3.final && Number.isFinite(near3.final.x) && Number.isFinite(near3.final.z));
const near2=route(100,5);assert(near2);assert.deepEqual(near2.route,[0,1,2,3]);
for(const ai of [near3,near2]) for(let i=1;i<ai.route.length;i++)
 assert(adj[ai.route[i-1]].some(link=>link.n===ai.route[i] && validRoadLink(L,ai.route[i-1],link)),'путь должен состоять из существующих участков');
const disconnected={...L,adj:adj.map((links,i)=>i===1?links.filter(l=>l.n===0):links)};
game.L=disconnected;assert.equal(route(100,95),null,'недостижимый пункт не должен выдавать ложный путь');
console.log('✓ автопилот и такси: выбор по расстоянию, оба конца дороги, недостижимый пункт');
