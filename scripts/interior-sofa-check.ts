import './domstub';
import {strict as assert} from 'node:assert';
import {IB,buildInterior} from '../src/game/interiors';
for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2,Math.PI/4]){
 const parts:any[][]=[],fake={f:(...args:any[])=>parts.push(args)};
 IB.prototype.sofa.call(fake as any,2,-3,2,angle,'#735342');
 const [seat,back,...details]=parts;assert.deepEqual(seat.slice(4,7),[2,.45,.9]);assert.equal(seat[7],true);assert.equal(seat[8],angle);
 assert.deepEqual(back.slice(4,7),[2,.45,.2]);assert.equal(back[8],angle);
 const nx=Math.sin(angle),nz=Math.cos(angle),tx=Math.cos(angle),tz=-Math.sin(angle);
 assert(Math.abs((back[1]-2)*nx+(back[3]+3)*nz+.38)<1e-9);
 for(const [i,arm] of details.slice(0,2).entries()){
  const d=(arm[1]-2)*tx+(arm[3]+3)*tz;assert(Math.abs(d-(i? .9:-.9))<1e-9);assert.equal(arm[8],angle);
 }
 const ib=new IB();ib.sofa(2,-3,2,angle,'#735342');assert.equal(ib.cols.length,1);
 const col=ib.cols[0];assert(Math.abs(col.x1-col.x0-(Math.abs(Math.cos(angle))*2+Math.abs(Math.sin(angle))*.9))<1e-8);
 assert(Math.abs(col.z1-col.z0-(Math.abs(Math.sin(angle))*2+Math.abs(Math.cos(angle))*.9))<1e-8);
}
const original=IB.prototype.sofa;const calls:any[][]=[];
try {
 IB.prototype.sofa=function(...args){calls.push(args);return original.apply(this,args);};
 for(const kind of ['banya','house_city','house_village'] as const){
  calls.length=0;const interior=buildInterior(kind,{seed:1});
  assert(calls.some(args=>args[2]===2 && args[4]==='#735342'),`${kind}: диван должен совпадать с баней`);
  assert.equal(interior.seats.filter(s=>s.kind==='sofa').length,2,`${kind}: места для сидения`);interior.dispose();
 }
 for(const kind of ['cafe','mallfood'] as const){
  calls.length=0;const interior=buildInterior(kind,{seed:1});
  assert.equal(calls.filter(args=>args[0]===-5.6 && args[1]===1.8).length,1,`${kind}: диван не дублируется`);
  interior.dispose();
 }
}finally{IB.prototype.sofa=original;}
console.log('✓ диван у телевизора как в бане: размеры, цвет, сиденья и коллайдер при повороте; без дублей в кафе');
