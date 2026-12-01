import './domstub';
import {strict as assert} from 'node:assert';
import {generateLayout} from '../src/game/worldgen';
import {PedSystem} from '../src/game/npc';
import {AIDriver,type AICtx} from '../src/game/vehicles';
import {Collision} from '../src/game/collision';
const L=generateLayout();
for(const kind of ['wall','parked','player','remote','ped'] as const){
 const sys=new PedSystem(L);const p=(sys as any).make('village',undefined,42);p.x=0;p.z=0;p.tx=0;p.tz=10;p.state='leave';p.speed=1.4;
 if(kind==='ped'){const other=(sys as any).make('village',undefined,43);other.x=0;other.z=4;other.state='stand';}
 const ctx={px:kind==='player'?0:30,pz:kind==='player'?4:30,py:0,playerVisible:kind==='player',otherPlayers:kind==='remote'?[{x:0,z:4}]:[],lightState:()=>'',hitPlayer:()=>false,inside:false,viewDist:100,obstacles:(x:number,z:number)=>kind==='wall'&&Math.hypot(x,z-4)<0.85,vehicles:kind==='parked'?[{x:0,z:4,r:1,speed:0}]:[]};
 for(let i=0;i<600 && p.state!=='gone';i++)sys.update(1/30,i/30,ctx);
 assert.equal(p.state,'gone',`не обошёл ${kind}: ${p.x}, ${p.z}`);sys.dispose();
}
// При длинном кадре конечная точка может оказаться уже за тонким препятствием.
// Проверяем весь фактический отрезок движения, а не только новую позицию.
for (const kind of ['wall', 'vehicle'] as const) {
 const sys=new PedSystem(L); const p=(sys as any).make('village',undefined,42);
 p.x=0;p.z=0;p.tx=0;p.tz=20;p.state='leave';p.speed=1.4;
 const ctx={px:30,pz:30,py:0,playerVisible:false,lightState:()=>'',hitPlayer:()=>false,inside:false,viewDist:100,
  obstacles:(x:number,z:number)=>kind==='wall' && Math.abs(z-1.5)<0.12 && Math.abs(x)<2,
  vehicles:kind==='vehicle'?[{x:0,z:1.5,r:0.25,speed:0}]:[]};
 const x=p.x,z=p.z; sys.update(2,2,ctx);
 for(let i=1;i<=100;i++) {
  const px=x+(p.x-x)*i/100,pz=z+(p.z-z)*i/100;
  assert(!ctx.obstacles(px,pz),'пешеход пересёк тонкую стену за длинный кадр');
  if(kind==='vehicle') assert(Math.hypot(px,pz-1.5)>=0.69,'пешеход пересёк машину за длинный кадр');
 }
 sys.dispose();
}
console.log('✓ длинный кадр: пешеход не перескакивает стену и автомобиль');
const n=L.nodes.find(n=>n.gi===3 && n.gj===6 && !n.dead)!;const edge=L.adj[n.id][0],b=L.nodes[edge.n];
// Изолированный конец маршрута не должен ломать NPC-трафик: оставшийся
// участок проезжается, затем водитель останавливается.
{
 const isolated={...L,adj:L.adj.map((links,i)=>i===b.id?[]:links)};
 const make=()=>({x:n.x,y:0,z:n.z,heading:Math.atan2(b.x-n.x,b.z-n.z),speed:0,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9},model:{group:{visible:true}}}) as any;
 const cx:AICtx={L:isolated,vehicles:[],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 const v=make(),ai=new AIDriver();ai.mode='wander';ai.route=[n.id,b.id];
 ai.step(v,1/30,cx);assert.equal(ai.mode,'route','водитель должен проехать остаток маршрута');
 for(let i=0;i<1800 && ai.mode!=='idle';i++) ai.step(v,1/30,cx);
 assert.equal(ai.mode,'idle','водитель не завершил маршрут к тупику');
 const stuck=new AIDriver();stuck.mode='wander';stuck.route=[b.id];stuck.step(make(),.1,cx);assert.equal(stuck.mode,'idle');
 const bad={...isolated,adj:isolated.adj.map((links,i)=>i===b.id?[{n:999999,e:999999}]:links)};
 const broken=new AIDriver();broken.mode='wander';broken.route=[b.id];broken.step(make(),.1,{...cx,L:bad});assert.equal(broken.mode,'idle');
 console.log('✓ NPC-транспорт: изолированный и повреждённый узел не ломают маршрут');
}
// Повреждённый маршрут не должен бросать исключение, вести по чужому ребру
// или сообщать службам о прибытии. Проверяем текущий и следующий участок.
{
 const heading=Math.atan2(b.x-n.x,b.z-n.z);
 const make=()=>({x:n.x,y:0,z:n.z,heading,speed:0,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9},model:{group:{visible:true}}}) as any;
 const missingEdge={...L,edges:L.edges.map((e,i)=>i===edge.e?undefined:e)} as unknown as typeof L;
 const wrongEdge={...L,edges:L.edges.map((e,i)=>i===edge.e?{...e,a:999999}:e)};
 const zeroWidth={...L,edges:L.edges.map((e,i)=>i===edge.e?{...e,w:0}:e)};
 const missingLink={...L,adj:L.adj.map((links,i)=>i===n.id?links.filter(l=>l.n!==b.id):links)};
 const samePosition={...L,nodes:L.nodes.map((node,i)=>i===b.id?{...node,x:n.x,z:n.z}:node)};
 const invalidPosition={...L,nodes:L.nodes.map((node,i)=>i===b.id?{...node,x:NaN}:node)};
 for(const [world,route] of [[missingEdge,[n.id,b.id]],[wrongEdge,[n.id,b.id]],[zeroWidth,[n.id,b.id]],
   [missingLink,[n.id,b.id]],[samePosition,[n.id,b.id]],[invalidPosition,[n.id,b.id]],
   [L,[n.id,999999]],[L,[n.id,b.id,999999]]] as const){
  const ai=new AIDriver();ai.mode='route';ai.route=[...route];let arrivals=0;ai.onArrive=()=>{arrivals++;};
  const v=make(),cx:AICtx={L:world,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
  const r=ai.step(v,1/30,cx);assert.equal(r.target,0);assert.equal(ai.mode,'idle');assert.equal(arrivals,0);assert(!ai.arrived);
 }
 // A broken duplicate adjacency before a valid one must not hide the real edge.
 const mixed={...L,adj:L.adj.map((links,i)=>i===n.id?[{n:b.id,e:999999},...links]:links)};
 const v=make(),ai=new AIDriver();ai.mode='route';ai.route=[n.id,b.id];ai.obeyLights=false;
 const ctx:AICtx={L:mixed,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
 assert(ai.step(v,1/30,ctx).target>0 && ai.mode==='route','valid edge hidden by broken duplicate');
 // The planner must reject bad links before a service begins driving, and
 // must still find a valid duplicate after a broken adjacency entry.
 const planned=new AIDriver();
 assert.equal(planned.setRoute(mixed,n.id,b.id,null),true);
 assert.deepEqual(planned.route,[n.id,b.id]);
 const blocked={...L,adj:L.adj.map((links,i)=>i===n.id?links.map(l=>({...l,e:999999})):links)};
 const failed=new AIDriver();let failedArrival=0;failed.onArrive=()=>failedArrival++;
 assert.equal(failed.setRoute(blocked,n.id,b.id,null),false);
 assert.equal(failedArrival,0);assert.equal(failed.arrived,false);
 console.log('✓ NPC-транспорт безопасно останавливается при повреждённых участках без ложного прибытия');
}
const heading=Math.atan2(b.x-n.x,b.z-n.z), fx=Math.sin(heading),fz=Math.cos(heading);
const vehicle=()=>({x:n.x,y:0,z:n.z,heading,speed:0,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9},model:{group:{visible:true}}}) as any;
function target(pedestrians:{x:number;z:number}[]){const v=vehicle(),ai=new AIDriver();ai.route=[n.id,edge.n];ai.mode='route';ai.obeyLights=false;const ctx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>0.5,pedestrians};return ai.step(v,1/30,ctx).target;}
assert(target([{x:n.x+fx*5,z:n.z+fz*5}])<target([]),'водитель не тормозит перед пешеходом');
console.log('✓ NPC: обход препятствия, стоящей машины, игрока и пешехода; водитель тормозит перед пешеходом');
// Длинные и повёрнутые машины на пути и у обочины: проверяем настоящие
// координаты движения, а не только выбор угла на одном кадре.
for (const car of [
 {x:0,z:5,heading:0,length:4.4,width:1.9},
 {x:0,z:5,heading:Math.PI/2,length:4.4,width:1.9},
 {x:1,z:5,heading:0,length:8,width:2.5},
]) {
 const sys=new PedSystem(L); const p=(sys as any).make('village',undefined,42);
 p.x=0;p.z=-3;p.tx=0;p.tz=15;p.state='leave';
 const v={...car,speed:0,r:car.length/2};
 const ctx={px:30,pz:30,py:0,playerVisible:false,lightState:()=>'',hitPlayer:()=>false,inside:false,viewDist:100,obstacles:()=>false,vehicles:[v]};
 for(let i=0;i<1200 && p.state!=='gone';i++) {
  sys.update(1/30,i/30,ctx);
  const dx=p.x-v.x,dz=p.z-v.z,along=Math.abs(dx*Math.sin(v.heading)+dz*Math.cos(v.heading)),across=Math.abs(dx*Math.cos(v.heading)-dz*Math.sin(v.heading));
  assert(along>=v.length/2+.44 || across>=v.width/2+.44, 'пешеход вошёл в кузов');
 }
 assert.equal(p.state,'gone',`не обошёл припаркованный транспорт: ${JSON.stringify(car)}; p=${p.x},${p.z}`); sys.dispose();
}
console.log('✓ припаркованные легковые и грузовики с разной ориентацией обходятся без прохода сквозь кузов');
// Водитель должен действительно проехать стоящую машину, а не только
// выбрать ненулевой угол руля на одном кадре. Встречная машина или стена
// запрещают манёвр; внезапная опасность на встречной полосе вызывает тормоз.
{
 const a=L.nodes.find(n=>n.gi===2&&n.gj===2)!, b=L.nodes.find(n=>n.gi===3&&n.gj===2)!, c=L.nodes.find(n=>n.gi===4&&n.gj===2)!;
 const makeCar=(x:number,z:number,heading=Math.PI/2)=>({x,y:0,z,heading,speed:0,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9},model:{group:{visible:true}}}) as any;
 const setup=(parkHeading:number,parkSide:number)=>{
  const v=makeCar(a.x+4,a.z+3), parked=makeCar(a.x+25,a.z+parkSide,parkHeading);v.speed=6;
  const ai=new AIDriver();ai.route=[a.id,b.id,c.id];ai.mode='route';ai.obeyLights=false;
  const cx:AICtx={L,vehicles:[v,parked],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
  return {v,parked,ai,cx};
 };
 for(const [heading,side] of [[Math.PI/2,3],[0,4.6]] as const) {
  const {v,parked,ai,cx}=setup(heading,side);let crossed=false;
  for(let i=0;i<210;i++) {
   ai.step(v,1/30,cx);
   // Separating axes of the two oriented rectangles, no speed threshold.
   const axes=[[Math.sin(v.heading),Math.cos(v.heading)],[Math.cos(v.heading),-Math.sin(v.heading)],[Math.sin(parked.heading),Math.cos(parked.heading)],[Math.cos(parked.heading),-Math.sin(parked.heading)]];
   const overlap=axes.every(([x,z])=>{
    const radius=(o:any)=>Math.abs(Math.sin(o.heading)*x+Math.cos(o.heading)*z)*o.spec.len/2+Math.abs(Math.cos(o.heading)*x-Math.sin(o.heading)*z)*o.spec.wid/2;
    return Math.abs((parked.x-v.x)*x+(parked.z-v.z)*z)<radius(v)+radius(parked);
   });
   assert(!overlap,'водитель пересёк кузов припаркованной машины');if(v.x>parked.x+6)crossed=true;
  }
  assert(crossed,'водитель не объехал машину');
 }
 {
  const {v,ai,cx}=setup(Math.PI/2,3);
  for(let i=0;i<45;i++)ai.step(v,1/30,cx);
  const oncoming=makeCar(v.x+22,a.z-1.5,-Math.PI/2);oncoming.speed=8;cx.vehicles.push(oncoming);
  const r=ai.step(v,1/30,cx);assert.equal(r.target,0,'не тормозит перед появившимся встречным автомобилем');
 }
 {
  const {v,ai,cx}=setup(Math.PI/2,3);const oncoming=makeCar(v.x+40,a.z-1.5,-Math.PI/2);oncoming.speed=8;cx.vehicles.push(oncoming);
  ai.step(v,.5,cx);assert(Math.abs((ai as any).passingOffset)<.01,'начал объезд навстречу машине');
 }
 for(const kind of ['pedestrian','player','clear'] as const) {
  const {v,ai,cx}=setup(Math.PI/2,3);
  const lane=(ai as any).lanePt(L,a.id,b.id,false);
  const person={x:v.x+15,z:lane.z+(kind==='clear'?8:-2.25)};
  if(kind==='player')cx.player={...person,inVehicle:null};else cx.pedestrians=[person];
  ai.step(v,.5,cx);
  if(kind==='clear') assert((ai as any).passingOffset < -.1,'человек вне дороги ошибочно запрещает объезд');
  else assert(Math.abs((ai as any).passingOffset)<.01,`начал объезд через ${kind} между полосами`);
 }
 for(const [side,y0,y1,blocked] of [[-4.5,0,3,true],[-2.25,0,3,true],[8,0,3,false],[-2.25,3,4,false]] as const) {
  const {v,ai,cx}=setup(Math.PI/2,3);
  const lane=(ai as any).lanePt(L,a.id,b.id,false);
  cx.col=new Collision([{x0:v.x+7,x1:v.x+8,z0:lane.z+side-.15,z1:lane.z+side+.15,y0,y1}]);
  ai.step(v,.5,cx);
  if(blocked) assert(Math.abs((ai as any).passingOffset)<.01,'начал манёвр сквозь препятствие');
  else assert((ai as any).passingOffset<-.1,'высокое или удалённое препятствие ошибочно запретило объезд');
 }
 // Проверка препятствий относительно уровня машины, в том числе на мосту.
 for(const [y0,y1,blocked] of [[5,8,true],[0,3,false],[8,9,false]] as const) {
  const {v,ai,cx}=setup(Math.PI/2,3);v.y=5;
  const lane=(ai as any).lanePt(L,a.id,b.id,false);
  cx.col=new Collision([{x0:v.x+7,x1:v.x+8,z0:lane.z-2.4,z1:lane.z-2.1,y0,y1}]);
  ai.step(v,.5,cx);
  if(blocked) assert(Math.abs((ai as any).passingOffset)<.01,'объезд сквозь стену на уровне моста');
  else assert((ai as any).passingOffset<-.1,'стена другого уровня запретила объезд на мосту');
 }
 for(const [y0,y1,blocked] of [[5,8,true],[0,3,false],[8,9,false]] as const) {
  const {v,ai,cx}=setup(Math.PI/2,3);v.y=5;cx.vehicles=[v];
  const lane=(ai as any).lanePt(L,a.id,b.id,false);
  v.z=lane.z-4.5;(ai as any).passingOffset=-4.5;(ai as any).passingT=0;
  cx.col=new Collision([{x0:v.x-.25,x1:v.x+.25,z0:lane.z-2.4,z1:lane.z-2.1,y0,y1}]);
  ai.step(v,.1,cx);
  if(blocked) assert.equal((ai as any).passingOffset,-4.5,'возврат сквозь стену на мосту');
  else assert((ai as any).passingOffset>-4.5,'стена другого уровня запретила возврат на мосту');
 }
 {
  const {v,ai,cx}=setup(Math.PI/2,3);
  for(let i=0;i<45;i++)ai.step(v,1/30,cx);
  cx.pedestrians=[{x:v.x+15,z:a.z-1.5}];
  assert.equal(ai.step(v,1/30,cx).target,0,'не тормозит перед пешеходом во время объезда');
 }
 for (const kind of ['pedestrian','player'] as const) {
  const {v,ai,cx}=setup(Math.PI/2,3); cx.vehicles=[v];
  const lane=(ai as any).lanePt(L,a.id,b.id,false);
  v.z=lane.z-4.5; (ai as any).passingOffset=-4.5; (ai as any).passingT=0;
  const person={x:v.x+3,z:lane.z};
  if(kind==='pedestrian') cx.pedestrians=[person]; else cx.player={...person,inVehicle:null};
  ai.step(v,.1,cx);
  assert.equal((ai as any).passingOffset,-4.5,`водитель возвращается на полосу, где находится ${kind}`);
  cx.pedestrians=[];cx.player={x:1e6,z:1e6,inVehicle:null};
  ai.step(v,.1,cx);
  assert((ai as any).passingOffset > -4.5, 'не возвращается, когда полоса освободилась');
 }
 for (const kind of ['pedestrian','vehicle'] as const) {
  const {v,ai,cx}=setup(Math.PI/2,3); cx.vehicles=[v];
  const lane=(ai as any).lanePt(L,a.id,b.id,false);
  v.z=lane.z-4.5; (ai as any).passingOffset=-4.5; (ai as any).passingT=0;
  if(kind==='pedestrian') cx.pedestrians=[{x:v.x+3,z:lane.z-2.25}];
  else cx.vehicles.push(makeCar(v.x+3,lane.z-2.25));
  ai.step(v,.1,cx);
  assert.equal((ai as any).passingOffset,-4.5,`начал перестроение через ${kind} между полосами`);
 }
 for(const [rearSpeed,blocked] of [[18,true],[3,false]] as const) {
  const {v,ai,cx}=setup(Math.PI/2,3);cx.vehicles=[v];
  const lane=(ai as any).lanePt(L,a.id,b.id,false);
  v.z=lane.z-4.5;v.speed=6;(ai as any).passingOffset=-4.5;(ai as any).passingT=0;
  const rear=makeCar(v.x-20,lane.z);rear.speed=rearSpeed;cx.vehicles.push(rear);
  ai.step(v,.1,cx);
  if(blocked) assert.equal((ai as any).passingOffset,-4.5,'вернулся перед быстро приближающейся машиной');
  else assert((ai as any).passingOffset > -4.5,'далёкая медленная машина ошибочно блокирует возврат');
 }
 for(const [y0,y1,blocked] of [[0,3,true],[3,4,false],[0,.3,false]] as const) {
  const {v,ai,cx}=setup(Math.PI/2,3);cx.vehicles=[v];
  const lane=(ai as any).lanePt(L,a.id,b.id,false);
  v.z=lane.z-4.5; (ai as any).passingOffset=-4.5; (ai as any).passingT=0;
  cx.col=new Collision([{x0:v.x-.25,x1:v.x+.25,z0:lane.z-2.4,z1:lane.z-2.1,y0,y1}]);
  ai.step(v,.1,cx);
  if(blocked) assert.equal((ai as any).passingOffset,-4.5,'вернулся сквозь стену между полосами');
  else assert((ai as any).passingOffset > -4.5,'потолок или низкое препятствие ошибочно блокирует возвращение');
 }
 console.log('✓ водитель откладывает возвращение при людях, машинах и стенах на пути перестроения');
}
// Деревенская дорога: объезд только если ширины хватает, а до ближайшего
// узла остаётся достаточно места; иначе водитель продолжает тормозить.
{
 const edge=L.edges.find(e=>e.kind==='village' && e.w===8 && Math.hypot(L.nodes[e.a].x-L.nodes[e.b].x,L.nodes[e.a].z-L.nodes[e.b].z)>90)!;
 assert(edge,'нет тестовой деревенской дороги');
 const a=L.nodes[edge.a],b=L.nodes[edge.b],length=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/length,uz=(b.z-a.z)/length,nx=-uz,nz=ux,heading=Math.atan2(ux,uz);
 const make=(f:number,s:number)=>({x:a.x+ux*f+nx*s,y:0,z:a.z+uz*f+nz*s,heading,speed:0,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9},model:{group:{visible:true}}}) as any;
 const sim=(start:number,parkAt:number,wide=false)=>{
  const v=make(start,2.1),p=make(parkAt,2.1);if(wide)v.spec={...v.spec,wid:4};v.speed=5;
  const ai=new AIDriver();ai.route=[a.id,b.id];ai.mode='route';ai.obeyLights=false;
  const cx:AICtx={L,vehicles:[v,p],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
  return {v,p,ai,cx};
 };
 const t=sim(5,26);let passed=false;
 for(let i=0;i<270;i++){
  t.ai.step(t.v,1/30,t.cx);
  const f=(t.v.x-t.p.x)*ux+(t.v.z-t.p.z)*uz;
  const s=(t.v.x-t.p.x)*nx+(t.v.z-t.p.z)*nz;
  if(Math.abs(f)<3 && Math.abs(s)<2) assert.fail('столкновение при объезде на деревенской дороге');
  if(f>7)passed=true;
 }
 assert(passed,'не объехал машину на деревенской дороге');
 const near=sim(length-33,length-18);near.ai.step(near.v,.5,near.cx);
 assert(Math.abs((near.ai as any).passingOffset)<.01,'начал объезд около перекрёстка');
 const wide=sim(5,26,true);wide.ai.step(wide.v,.5,wide.cx);
 assert(Math.abs((wide.ai as any).passingOffset)<.01,'начал объезд без места для кузова');
 console.log('✓ деревенская дорога: объезд с запасом, запрет возле узла и при недостатке ширины');
}
// Проверяем коридор возврата на настоящих дорожных рёбрах, в обоих
// направлениях и с разными продольными и поперечными положениями препятствия.
{
 const edges=L.edges.filter(e=>['city','avenue','highway','village'].includes(e.kind) && Math.hypot(L.nodes[e.a].x-L.nodes[e.b].x,L.nodes[e.a].z-L.nodes[e.b].z)>30);
 const samples=edges.filter((e,i)=>i%Math.max(1,Math.floor(edges.length/12))===0).slice(0,12);
 assert(samples.length>=4,'недостаточно дорог для проверки направлений');
 let count=0;
 for(const edge of samples) for(const [from,to] of [[edge.a,edge.b],[edge.b,edge.a]] as const) {
  const a=L.nodes[from],b=L.nodes[to],len=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/len,uz=(b.z-a.z)/len,nx=-uz,nz=ux;
  const distance=edge.kind==='village'?4.2:4.5;
  for(const kind of ['pedestrian','vehicle'] as const) for(const side of [0,-distance/2,-distance,8]) {
   const ai=new AIDriver();ai.route=[from,to];ai.mode='route';ai.obeyLights=false;
   const lane=(ai as any).lanePt(L,from,to,false);
   const v={x:lane.x+ux*10+nx*-distance,y:0,z:lane.z+uz*10+nz*-distance,heading:Math.atan2(ux,uz),speed:0,steer:0,rpm:0,shock:0,spec:{maxSpeed:28,accel:3.2,len:4.4,wid:1.9},model:{group:{visible:true}}} as any;
   const x=lane.x+ux*13+nx*side,z=lane.z+uz*13+nz*side;
   const cx:AICtx={L,vehicles:[v],player:{x:1e6,z:1e6,inVehicle:null},lightState:()=> 'green',rand:()=>.5};
   if(kind==='pedestrian')cx.pedestrians=[{x,z}];else cx.vehicles.push({...v,x,z,spec:{...v.spec},model:{group:{visible:true}}});
   (ai as any).passingOffset=-distance;(ai as any).passingT=0;
   ai.step(v,.1,cx);
   if(side===8)assert((ai as any).passingOffset > -distance,'посторонний объект помешал вернуться');
   else assert.equal((ai as any).passingOffset,-distance,`препятствие в коридоре пропущено: ${kind}, ${side}, edge=${edge.id} ${from}->${to}, length=${len} lane=${JSON.stringify(lane)} v=${v.x},${v.z} person=${x},${z}`);
   count++;
  }
 }
 console.log(`✓ коридор перестроения: ${count} сценариев на дорогах разного направления`);
}
