import './domstub';
import {strict as assert} from 'node:assert';
import {IB} from '../src/game/interiors';
import {lampGrid,floorBorder,coatRack} from '../src/game/interiorDetail';

// Inspect the actual batched fixture geometry, not just the helper arguments.
for(const panel of [true,false])for(const [W,D,H] of [[10,8,3.2],[24,20,4.5]] as const){
 const ib=new IB();lampGrid(ib,W,D,H,4.6,panel);
 assert(ib.fixtures>0);assert.equal(ib.cols.length,0,'потолочные светильники не перекрывают проход');
 let highest=-Infinity,lowest=Infinity;
 for(const b of ib.b.bufs.values())for(let i=1;i<b.pos.length;i+=3){highest=Math.max(highest,b.pos[i]);lowest=Math.min(lowest,b.pos[i]);}
 assert(Math.abs(highest-H)<1e-8,`светильник не прикреплён к потолку ${panel}: ${highest}/${H}`);
 assert(lowest>=0 && lowest<H,'светильник ниже потолка и выше пола');
}
for(const [W,D] of [[10,8],[15,24],[30,12]] as const){
 const parts:any[][]=[],ib={f:(...args:any[])=>parts.push(args)} as unknown as IB;
 floorBorder(ib,W,D);assert.equal(parts.length,4);assert(parts.every(p=>p[7]===false));
 const [rear,front,left,right]=parts;
 for(const side of [left,right])for(const end of [rear,front]){
  assert(Math.abs(Math.abs(side[1])-end[4]/2)<1e-9,'полоса пола не доходит до угла по X');
  assert(Math.abs(Math.abs(end[3])-side[6]/2)<1e-9,'полоса пола не доходит до угла по Z');
 }
 const real=new IB();floorBorder(real,W,D);assert.equal(real.cols.length,0);
}
{
 const parts:any[][]=[],cylinders:any[][]=[];
 const ib={f:(...args:any[])=>parts.push(args),cyl:(...args:any[])=>cylinders.push(args)} as unknown as IB;
 coatRack(ib,2,-3);assert.equal(cylinders.length,2);assert.equal(parts.length,5);
 for(const hook of parts.slice(0,4)){
  const a=hook[8], dx=hook[1]-2,dz=hook[3]+3;
  assert(Math.abs(dx-Math.sin(a)*.15)<1e-9 && Math.abs(dz-Math.cos(a)*.15)<1e-9,'крючок не направлен от стойки');
  assert(Math.abs(dx-Math.sin(a)*hook[6]/2)<1e-9 && Math.abs(dz-Math.cos(a)*hook[6]/2)<1e-9,'крючок не касается стойки');
  assert.equal(hook[7],false);
 }
 const real=new IB();coatRack(real,2,-3);assert.equal(real.cols.length,1,'коллайдер только у основания');
}
console.log('✓ интерьер: светильники у потолка, соединённые полосы пола и прикреплённые крючки');
