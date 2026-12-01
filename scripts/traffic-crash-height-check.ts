import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {trafficCrash} from '../src/game/vehicles';

const make=(x:number,z:number,y:number,len=4,role='traffic')=>({x,y,z,heading:0,speed:role==='traffic'?8:0,steer:0,role,sirens:false,isHeli:false,
 spec:{len,wid:2,hei:2},ai:{step:()=>{}},model:{group:{visible:true},animate:()=>{}},sync:()=>{}}) as any;
const a=make(0,0,0), b=make(0,2,0);b.speed=-8;
assert(trafficCrash(a,b));
assert(!trafficCrash(a,{...b,y:3}),'разные уровни');
assert(!trafficCrash(a,{...b,y:2}),'кузова только касаются по высоте');
assert(!trafficCrash(a,{...b,y:NaN}),'некорректная высота не должна удалять машины');

function run(cars:any[],inVeh:any=null) {
 const removed:any[]=[];const g=Object.create(Game.prototype) as any;
 Object.assign(g,{vehicles:cars.slice(),inVeh,passenger:false,px:0,pz:0,online:false,interior:null,trafficGoal:0,aiT:0,
 L:{villages:[]},aiCtx:()=>({}),col:{groundAt:(_x:number,_z:number,y:number)=>y},drawDist:()=>400,
 removeVehicle:(v:any)=>{removed.push(v);g.vehicles.splice(g.vehicles.indexOf(v),1);}});
 g.updateTraffic(.05);return removed;
}
{
 const lower=make(0,0,0),upper=make(0,2,6);upper.speed=-8;
 assert.deepEqual(run([lower,upper]),[],'трафик на мосту не удаляется из-за машины под мостом');
}
{
 const one=make(0,0,0),two=make(0,2,0);two.speed=-8;
 assert.equal(run([one,two]).length,2,'реальную аварию обычного трафика по-прежнему обрабатывает');
}
{
 const long=make(0,0,0,20),other=make(0,11,0,6);other.speed=-8;
 assert(trafficCrash(long,other));assert.equal(run([long,other]).length,2,'широкая фаза не пропускает длинные кузова');
}
{
 const normal=make(0,0,0),player=make(0,2,0);player.speed=-8;
 assert.deepEqual(run([normal,player],player),[],'автомобиль игрока нельзя удалить как обычный трафик');
}
{
 const normal=make(0,0,0),service=make(0,2,0,4,'service');service.speed=-8;
 assert.deepEqual(run([normal,service]),[],'служебный автомобиль нельзя удалить как обычный трафик');
}
console.log('✓ аварии NPC: высота, длинные кузова и сохранность автомобилей игрока и служб');
