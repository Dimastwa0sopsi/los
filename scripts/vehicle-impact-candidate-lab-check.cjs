'use strict';
const assert=require('node:assert/strict');
const {createImpactCandidateLab}=require('../server/vehicle-impact-candidate-lab.cjs');
const frame=42,from=1000,to=2000;
const car={id:'vehicle-1',driver:'alice',session:'session-A',world:'street',frame,from,to,
 start:{x:0,z:-10},end:{x:0,z:10},heading:0,endHeading:0,len:4,wid:2,y0:0,y1:2,maxSpeed:25};
const person={id:'bob',kind:'player',world:'street',frame,from,to,start:{x:0,z:0},end:{x:0,z:0},
 heading:0,endHeading:0,len:.8,wid:.8,y0:0,y1:1.8,maxSpeed:8};
let time=2100,vehicle={...car},target={...person},visible=true,wallChecks=0;
const create=(capacity=8)=>createImpactCandidateLab({resolveVehicle:()=>vehicle,resolveTarget:()=>target,
 clearPath:()=>{wallChecks++;return visible;},now:()=>time,maxAgeMs:250,capacity});
const request={eventId:'event-1',driver:'alice',session:'session-A',targetId:'bob',frame};
{
 const evaluate=create();let r=evaluate(request);assert.equal(r.status,'candidate');assert.equal(r.replayed,false);assert(Math.abs(r.fraction-.38)<1e-9);assert.equal(wallChecks,1);
 assert.equal(evaluate(request).replayed,true);assert.equal(wallChecks,1,'повтор не должен создавать вторую проверку/кандидат');
 assert.equal(evaluate({...request,targetId:'another'}).reason,'event_conflict');
 assert.equal(evaluate({...request,eventId:'new'}).reason,'pair_frame_already_processed');
}
for(const [name,alter] of [
 ['wrong session',()=>{vehicle.session='other';}],['different world',()=>{target.world='building';}],
 ['different frame',()=>{target.frame=43;}],['mismatched times',()=>{target.from=1100;}],
 ['stale',()=>{time=3000;}],['future',()=>{time=1900;}],['rotation',()=>{vehicle.endHeading=.1;}],
 ['false speed',()=>{vehicle.maxSpeed=2;}],['higher floor',()=>{target.y0=4;target.y1=6;}],
 ['invalid dimensions',()=>{vehicle.len=NaN;}],['blocked by trusted world',()=>{visible=false;}],
 ['wrong target',()=>{target.id='charlie';}],['unknown target kind',()=>{target.kind='building';}],['same object',()=>{target.id=vehicle.id;}],
]) {
 vehicle={...car};target={...person};time=2100;visible=true;alter();
 const evaluate=create();const r=evaluate(name==='same object'?{...request,targetId:vehicle.id}:request);
 assert.equal(r.status,'rejected',name);
}
vehicle={...car};target={...person};time=2100;visible=true;
{
 const evaluate=create(1);assert.equal(evaluate(request).status,'candidate');
 assert.equal(evaluate(request).replayed,true,'повторы доступны даже при полной таблице');
 assert.equal(evaluate({...request,eventId:'event-2',targetId:'charlie'}).reason,'ledger_full');
}
{
 const evaluate=create();visible=false;assert.equal(evaluate(request).reason,'blocked_or_unverified');
 visible=true;assert.equal(evaluate(request).status,'candidate','отказ не должен записывать кандидата');
}
{
 // Both drivers request the same vehicle collision, using different server ids.
 const a={...car,id:'car-A',driver:'alice',session:'A'};
 const b={...car,id:'car-B',driver:'bob',session:'B',start:{x:0,z:10},end:{x:0,z:-10}};
 const vehicles={alice:a,bob:b},objects={'car-A':{...a,kind:'vehicle'},'car-B':{...b,kind:'vehicle'}};
 const evaluate=createImpactCandidateLab({resolveVehicle:d=>vehicles[d],resolveTarget:id=>objects[id],clearPath:()=>true,now:()=>2100,maxAgeMs:250});
 const first=evaluate({eventId:'a',driver:'alice',session:'A',targetId:'car-B',frame});
 assert.equal(first.status,'candidate');
 const reverse=evaluate({eventId:'b',driver:'bob',session:'B',targetId:'car-A',frame});
 assert.equal(reverse.reason,'pair_frame_already_processed','обратная пара не должна повторно учитываться');
 assert.equal(evaluate({eventId:'a',driver:'alice',session:'A',targetId:'car-B',frame}).replayed,true);
}
assert.throws(()=>createImpactCandidateLab({resolveVehicle:()=>{},resolveTarget:()=>{},clearPath:()=>{},now:()=>0,maxAgeMs:Infinity}),TypeError);
console.log('✓ лаборатория кандидата наезда: сессии, время, геометрия, стены через доверенный callback и повторы');
