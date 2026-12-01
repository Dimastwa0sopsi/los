'use strict';
const assert=require('node:assert/strict');
const {sweptImpact}=require('../server/vehicle-impact-geometry-lab.cjs');
const box=(x,z,ex,ez,heading=0,len=4,wid=2,y0=0,y1=2)=>({start:{x,z},end:{x:ex,z:ez},heading,len,wid,y0,y1});
const opts={duration:1,maxSpeedA:30,maxSpeedB:30};
const ped=(x,z,ex=x,ez=z,y=0)=>box(x,z,ex,ez,0,.8,.8,y,y+1.8);
const run=(a,b,o=opts)=>sweptImpact(a,b,o);
let result=run(box(0,-10,0,10),ped(0,0));
assert(result && Math.abs(result.fraction-.38)<1e-9,'не обнаружен быстрый проезд через пешехода');
assert.equal(run(box(0,-10,0,10),ped(2,0)),null,'ошибочный наезд рядом с машиной');
assert.equal(run(box(0,-10,0,10),ped(0,0,0,0,4)),null,'разные этажи');
assert.equal(run(box(0,0,0,10),ped(0,0)),null,'начальное пересечение не повторный удар');
assert.equal(run(box(0,0,10,0),ped(0,2.4,10,2.4)),null,'движение вдоль существующего касания');
assert.equal(run(box(0,-10,0,10),ped(0,0),{...opts,maxSpeedA:5}),null,'слишком быстрое движение');
assert.equal(run(box(0,-10,0,10),ped(0,0),{...opts,duration:0}),null);
assert.equal(run(box(0,-10,0,10),ped(0,0),{...opts,duration:2}),null);
assert.equal(run(box(0,-10,0,10,0,NaN),ped(0,0)),null);
assert.equal(run(box(0,-10,0,10,0,4,2,0,0),ped(0,0)),null);
assert.equal(run(box(0,-10,0,10,0,4,2,0,2),ped(0,0),{...opts,maxSpeedA:Infinity}),null);
// Two oncoming vehicles and a crossing at an angle.
result=run(box(0,-10,0,0),box(0,10,0,0,Math.PI));assert(result && Math.abs(result.fraction-.8)<1e-9);
result=run(box(-10,0,10,0,Math.PI/2),box(0,10,0,-10,0));assert(result && result.fraction>0 && result.fraction<1);
assert.equal(run(box(-10,5,10,5,Math.PI/2),box(0,0,0,0)),null,'пересечение линий пути в разное время');
// Symmetry for varied directions and speeds, including near misses.
for(let i=0;i<80;i++) {
 const angle=i*Math.PI/40, s=Math.sin(angle),c=Math.cos(angle);
 const a=box(-8*s,-8*c,8*s,8*c,angle),b=ped(c*(i%4),-s*(i%4));
 const x=run(a,b),y=run(b,a);assert.equal(!!x,!!y);
 if(x)assert(Math.abs(x.fraction-y.fraction)<1e-9);
}
console.log('✓ лабораторная геометрия: непрерывный проезд, этажи, поворот, скорость, касания и симметрия');
