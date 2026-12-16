import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {buildInterior,interiorForBuilding,type Interior} from '../src/game/interiors';
import {generateLayout} from '../src/game/worldgen';
import {newState} from '../src/game/state';
import {makeCourierOrder} from '../src/game/courier';

const layout=generateLayout(), again=generateLayout();
const relevant=layout.buildings.filter(b=>b.enter&&!b.removed&&['office','apartment','shop24','supermarket','cafe','pharmacy'].includes(b.kind));
assert(relevant.length>20);
for(const b of relevant){
  assert.equal(layout.buildings[b.id],b,'building IDs are array indices');
  const other=again.buildings[b.id];
  assert.deepEqual([other.kind,other.door.x,other.door.z],[b.kind,b.door.x,b.door.z],'IDs survive world regeneration');
  assert(interiorForBuilding(b.kind));
}
// Four-neighbour walkable grid with player-radius clearance at a given floor.
// Start at the entrance (or the second-floor elevator) and only accept a cell
// where the real game's prompt resolves to the desired courier interaction.
function cells(it:Interior, start:{x:number;z:number}, y:number) {
  const step=.25,b=it.bounds,nx=Math.ceil((b.x1-b.x0)/step),nz=Math.ceil((b.z1-b.z0)/step);
  const key=(i:number,j:number)=>j*nx+i,seen=new Uint8Array(nx*nz),q:[number,number][]=[];
  const free=(i:number,j:number)=>{
    const x=b.x0+(i+.5)*step,z=b.z0+(j+.5)*step;
    return !it.colliders.some(c=>c.y1>y+.45 && c.y0<y+1.7 && x>c.x0-.34 && x<c.x1+.34 && z>c.z0-.34 && z<c.z1+.34);
  };
  const sx=Math.floor((start.x-b.x0)/step),sz=Math.floor((start.z-b.z0)/step);
  assert(sx>=0&&sx<nx&&sz>=0&&sz<nz&&free(sx,sz),'starting cell is walkable');
  q.push([sx,sz]);seen[key(sx,sz)]=1;
  for(let k=0;k<q.length;k++)for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){
    const i=q[k][0]+di,j=q[k][1]+dj;if(i<0||i>=nx||j<0||j>=nz||seen[key(i,j)]||!free(i,j))continue;
    seen[key(i,j)]=1;q.push([i,j]);
  }
  return q.map(([i,j])=>({x:b.x0+(i+.5)*step,z:b.z0+(j+.5)*step}));
}
const game=Object.create(Game.prototype) as any;
const s=newState('m',layout.playerSpawn);
s.courier={company:'raketa',wearing:true,previous:{top:s.look.top,topColor:s.look.topColor,bottom:s.look.bottom,bottomColor:s.look.bottomColor,shoes:s.look.shoes},orders:[],completed:0};
Object.assign(game,{L:layout,state:s,vehicles:[],job:null,rideRemote:null,inVeh:null,panel:null,lying:false,intro:null,courierHold:{id:'',t:0},sound:{door(){}}});
const probe=(points:{x:number;z:number}[],y:number,predicate:(p:any)=>boolean)=>{
  game.py=y;
  for(const p of points){game.px=p.x;game.pz=p.z;const prompt=game.findPrompt();if(prompt&&predicate(prompt))return p;}
  return null;
};
const officeBuilding=relevant.find(b=>b.kind==='office')!,office=buildInterior('office',{layout});
Object.assign(game,{interior:office,interiorKind:'office'});s.location={b:officeBuilding.id};
assert(probe(cells(office,office.spawn,0),0,p=>p.text.includes('курьерская служба')),'HR is reachable from the office entrance');
office.dispose();
for(const kind of ['shop24','supermarket','cafe','pharmacy'] as const){
  const b=relevant.find(b=>b.kind===kind)!;assert(b);
  const it=buildInterior(interiorForBuilding(kind)!,{layout,seed:b.id});
  Object.assign(game,{interior:it,interiorKind:kind});s.location={b:b.id};
  s.courier!.orders=[{id:'test',from:b.id,to:0,unit:0,pay:100,stage:'pickup'}];s.courier!.selected='test';
  assert(probe(cells(it,it.spawn,0),0,p=>p.text.includes('забрать заказ у продавца')),`${kind}: reachable cashier pickup prompt`);
  it.dispose();
}
const home=relevant.find(b=>b.kind==='apartment')!,hall=buildInterior('hall',{layout,seed:home.id});
Object.assign(game,{interior:hall,interiorKind:'hall'});s.location={b:home.id};
const ground=cells(hall,hall.spawn,0),lift=hall.doorSpots.lift0,upper=hall.doorSpots.lift1;
assert(lift && upper);
const liftPoint=probe(ground,0,p=>p.text.includes('Лифт на второй этаж'));assert(liftPoint,'elevator reachable from hall entrance');
game.findPrompt().act();assert.equal(game.py,3,'the real elevator action reaches the second floor');
const upstairs=cells(hall,upper,3), third=hall.doorSpots.lift2;
assert(third && third.y===6,'third-floor lift spot exists');
const thirdFloor=cells(hall,third,6);
for(let unit=0;unit<6;unit++){
  const order={id:'test',from:0,to:home.id,unit,pay:100,stage:'drop' as const};
  s.courier!.orders=[order];s.courier!.selected=order.id;
  const floor=unit<2?0:unit<4?3:6,point=probe(floor===0?ground:floor===3?upstairs:thirdFloor,floor,p=>p.hold && p.text.includes(`квартира ${unit+1}`));
  assert(point,`apartment ${unit+1} has a reachable, correctly prioritised delivery prompt`);
}
hall.dispose();
for(let i=0;i<200;i++){
  const o=makeCourierOrder(layout.buildings,officeBuilding.x,officeBuilding.z,Math.random,`o_${i}`)!;
  assert(o && layout.buildings[o.from].enter && layout.buildings[o.to].enter);
  assert.equal(interiorForBuilding(layout.buildings[o.to].kind),'hall');
  assert(o.unit>=0&&o.unit<4 && o.pay>0&&o.pay<=10000);
}
console.log(`✓ ${relevant.length} route buildings keep stable IDs; office and all four shop cashiers have reachable prompts`);
console.log('✓ all six apartment doors are reachable on their actual floors, including the working elevator');
