import {strict as assert} from 'node:assert';
import {generateLayout,astar} from '../src/game/worldgen';
import {generateLayout as generateBeforeBeachRefresh} from '../src/game/worldgenV4Lab';
import {beachParkingTurn,beachParkingTurnTrim,beachParkingTurnMarkings} from '../src/game/roadSurface';
const L=generateLayout(),lot=L.lots.find(l=>l.name==='Парковка у пляжа')!;
assert(lot);assert(L.beach.z0<=355 && L.beach.z1>=625,'expanded shoreline');
// The beach cleanup must not remove the six existing city delivery terminals
// or their colliders. Compare against the independently frozen prior layout.
const before=generateBeforeBeachRefresh();
const onBeach=(p:{x:number;z:number})=>p.x<L.beach.x1 && p.z>=L.beach.z0 && p.z<=L.beach.z1;
const oldCity=before.props.filter(p=>p.t==='foodbox'&&!onBeach(p));
assert.equal(oldCity.length,6);
assert.deepEqual(L.props.filter(p=>p.t==='foodbox'),oldCity);
for(const p of oldCity){
  const collider=(c:{x0:number;x1:number;z0:number;z1:number;y1:number})=>
    Math.abs(c.x0-(p.x-.55))<1e-8 && Math.abs(c.x1-(p.x+.55))<1e-8 &&
    Math.abs(c.z0-(p.z-.55))<1e-8 && Math.abs(c.z1-(p.z+.55))<1e-8 && c.y1===1.3;
  assert.equal(L.colliders.filter(collider).length,1,`city delivery terminal collider at ${p.x},${p.z}`);
}
// Conservative rotated footprints: no two sunbeds/loungers intersect each
// other after their orientation was changed to face the water.
const beds=L.props.filter(p=>p.t==='sunbed'||p.t==='lounger');
const footprint=(p:{r?:number})=>{
  const c=Math.abs(Math.cos(p.r??0)),s=Math.abs(Math.sin(p.r??0));
  return {x:(.78*c+1.9*s)/2,z:(.78*s+1.9*c)/2};
};
for(let i=0;i<beds.length;i++)for(let j=i+1;j<beds.length;j++) {
  const a=beds[i],b=beds[j],ra=footprint(a),rb=footprint(b);
  assert(!(Math.abs(a.x-b.x)<ra.x+rb.x && Math.abs(a.z-b.z)<ra.z+rb.z),`overlapping loungers ${i}/${j}`);
}
const stalls=L.props.filter(p=>p.t==='beachstall');
const market=stalls.filter(s=>s.x>=lot.x0 && s.x<=lot.x1 && s.z<lot.z0);
assert.equal(market.length,5,'the original market remains next to the lot');
assert(stalls.filter(s=>s.x===-164).length>=3,'additional stalls are along the promenade');
assert(L.props.filter(p=>p.t==='flowerbed').length>=8);assert(L.props.some(p=>p.t==='beachneon'));
assert(L.props.some(p=>p.t==='pave' && p.c==='marketstone' && p.x<-150),'path connects the market to the promenade');
const cars=L.parked.filter(v=>v.x>lot.x0&&v.x<lot.x1&&v.z>lot.z0&&v.z<lot.z1);assert(cars.length>=12,'many parked cars');
assert(cars.every(v=>v.z!==455 || Math.abs(v.x+132)>=10),'entrance is not blocked by parking');
for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++)assert(Math.hypot(cars[i].x-cars[j].x,cars[i].z-cars[j].z)>3.3,'parking spaces do not overlap');
const onRoad=(x:number,z:number)=>L.nodes.find(n=>!n.dead&&Math.abs(n.x-x)<.01&&Math.abs(n.z-z)<.01)!;
const corner=onRoad(-132,480),end=onRoad(-132,444),city=onRoad(0,480);
assert(corner&&end&&city);assert(astar(L,city.id,end.id)?.includes(corner.id),'road makes a real turn into the lot');
const turn=beachParkingTurn(L); assert(turn && turn.node===corner.id && turn.width===14);
// The road strips stop exactly at the patch boundary, not underneath it.
// Check both axes and orientations, and keep a neighbouring edge untouched.
for (const edgeId of turn.edges) {
  const e=L.edges[edgeId], a=L.nodes[e.a], b=L.nodes[e.b];
  const [start,finish]=beachParkingTurnTrim(e,turn);
  assert.equal(start+finish,turn.width/2);
  const len=Math.hypot(b.x-a.x,b.z-a.z), ux=(b.x-a.x)/len, uz=(b.z-a.z)/len;
  const near=e.a===turn.node ? {x:a.x+ux*start,z:a.z+uz*start} : {x:b.x-ux*finish,z:b.z-uz*finish};
  assert.equal(Math.max(Math.abs(near.x-turn.x),Math.abs(near.z-turn.z)),turn.width/2);
}
assert.deepEqual(beachParkingTurnTrim(L.edges.find(e=>!turn.edges.includes(e.id))!,turn),[0,0]);
const markings=beachParkingTurnMarkings(turn),half=turn.width/2;
assert.equal(markings.length,96); assert.deepEqual(beachParkingTurnMarkings(null),[]);
for(const line of markings) for(const [x,z] of line.points) {
  assert(x>=turn.x-half-1e-8 && x<=turn.x+half+1e-8 && z>=turn.z-half-1e-8 && z<=turn.z+half+1e-8,
    'paint remains inside the turn patch');
}
for(let i=0;i<markings.length;i+=24) {
  const first=markings[i].points,last=markings[i+23].points;
  assert(Math.abs(first[0][0]-(turn.x+half))<1e-8 && Math.abs(first[1][0]-(turn.x+half))<1e-8, 'paint starts at east seam');
  assert(Math.abs(last[2][1]-(turn.z-half))<1e-8 && Math.abs(last[3][1]-(turn.z-half))<1e-8, 'paint ends at south seam');
  for(let j=i;j<i+23;j++) {
    assert.deepEqual(markings[j].points[2],markings[j+1].points[1]);
    assert.deepEqual(markings[j].points[3],markings[j+1].points[0]);
  }
}
assert(end.z>lot.z0&&end.z<lot.z1&&end.x>lot.x0&&end.x<lot.x1);
assert(!L.roadSegments.some(s=>Math.min(s.ax,s.bx)<L.beach.x1 && Math.max(s.az,s.bz)>L.beach.z0 && Math.min(s.az,s.bz)<L.beach.z1),'no road continues onto the beach');
assert(!L.colliders.some(c=>c.x0<-129&&c.x1>-135&&c.z0<460&&c.z1>445&&c.y1>.4),'driving lane is clear');
assert(L.props.filter(p=>p.t==='umbrella'&&p.z>460&&p.z<500&&p.x<L.beach.x1-15).length>=8,'former road is furnished');
console.log('✓ пляжный рынок: дорога с поворотом, свободный въезд, парковка, ларьки, тропа и оформление');
