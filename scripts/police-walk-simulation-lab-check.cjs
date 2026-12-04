'use strict';
const assert=require('node:assert/strict');const {createPoliceWalkSimulationLab}=require('../server/police-walk-simulation-lab.cjs');
let now=1000,session=true,free=true,fail=false;
// A test wall spans x=[.6,.8]. Collision sees every short server step.
const sim=createPoliceWalkSimulationLab({clock:()=>now,spawnFor:()=>({x:0,y:0,z:0}),sessionActive:(_a,s)=>session&&s==='s1',canMove:()=>free,
 clearSegment:(_actor,a,b)=>{if(fail)throw Error('unavailable');return !(a.x<.8&&b.x>.6);}});
assert(!sim.attach('Alice','s1').ok);assert(sim.attach('alice','s1').ok);assert.equal(sim.attach('alice','s1').error,'already_attached');
assert.equal(sim.submit('alice','wrong',{seq:1,x:1,z:0}).error,'unavailable');
assert.equal(sim.submit('alice','s1',{seq:1,x:1,z:0,teleport:100}).error,'invalid_input');
for(const x of [NaN,Infinity,1.01,-1.01])assert.equal(sim.submit('alice','s1',{seq:1,x,z:0}).error,'invalid_input');
assert(sim.submit('alice','s1',{seq:1,x:1,z:0}).ok);assert.equal(sim.submit('alice','s1',{seq:1,x:1,z:0}).error,'invalid_input');
now+=100;assert(Math.abs(sim.step('alice').player.x-.4)<1e-8);
now+=100;const hit=sim.step('alice').player;assert(hit.x<=.6 && hit.x>=.4);assert(hit.speed<4);
now+=5000;assert.equal(sim.step('alice').player.x,hit.x,'устаревший ввод не переносит игрока');
const at=now;assert(sim.submit('alice','s1',{seq:2,x:0,z:1}).ok);assert.equal(sim.step('alice').player.z,0,'ввод не применяется задним числом');
now+=100;assert(Math.abs(sim.step('alice').player.z-.4)<1e-8);free=false;
now+=100;const detained=sim.step('alice').player;assert(Math.abs(detained.z-.4)<1e-8);assert.equal(sim.submit('alice','s1',{seq:3,x:0,z:1}).error,'unavailable');
free=true;now+=100;assert(Math.abs(sim.step('alice').player.z-.4)<1e-8,'старое управление не возобновляется после освобождения');
assert(sim.submit('alice','s1',{seq:3,x:0,z:1}).ok);fail=true;now+=100;assert(Math.abs(sim.step('alice').player.z-.4)<1e-8);fail=false;
session=false;now+=100;assert.equal(sim.submit('alice','s1',{seq:4,x:0,z:1}).error,'unavailable');sim.step('alice');session=true;
assert(!sim.detach('alice','other'));assert(sim.detach('alice','s1'));assert.equal(sim.step('alice').error,'not_found');
now=at;assert(sim.attach('alice','s1').ok);assert(sim.submit('alice','s1',{seq:1,x:1,z:1}).ok);now+=100;
const diag=sim.step('alice').player;assert(Math.abs(Math.hypot(diag.x,diag.z)-.4)<1e-8,'диагональ не ускоряет');
const copy=sim.snapshot('alice');copy.player.x=999;assert.notEqual(sim.snapshot('alice').player.x,999);
// A revocation at the same clock tick must invalidate snapshots and held input.
assert(sim.submit('alice','s1',{seq:2,x:0,z:1}).ok);free=false;assert.equal(sim.snapshot('alice').active,false);sim.step('alice');free=true;
const before=sim.snapshot('alice').player.z;now+=100;assert.equal(sim.step('alice').player.z,before);
now+=100;assert(sim.submit('alice','s1',{seq:3,x:0,z:1}).ok);now-=50;
assert.equal(sim.step('alice').error,'invalid_clock');now+=150;assert.equal(sim.step('alice').player.z,before,'откат часов не возобновляет старый ввод');
console.log('✓ лаборатория движения: серверный шаг, лимит скорости, стена, сессии, задержание и устаревший ввод');
