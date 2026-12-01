import './domstub';
import {strict as assert} from 'node:assert';
import {IB} from '../src/game/interiors';
import {bench,chalkboard,hangSign} from '../src/game/interiorDetail';

for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2,Math.PI/4]) {
 const parts:any[][]=[],planes:any[][]=[];
 const fake={f:(...args:any[])=>parts.push(args),plane:(...args:any[])=>planes.push(args)} as unknown as IB;
 hangSign(fake,2,2.5,-1,'ТЕСТ',angle,2,4.2);
 assert.equal(planes.length,1);assert.equal(parts.length,3);
 const frame=parts[0],rods=parts.slice(1);
 for(const rod of rods){
  assert(Math.abs(rod[2]-(frame[2]+frame[5]))<1e-9,'подвес не касается рамки');
  assert(Math.abs(rod[2]+rod[5]-4.2)<1e-9,'подвес не доходит до потолка');
  assert.equal(rod[7],false,'подвес не должен быть препятствием');
  const dx=rod[1]-2,dz=rod[3]+1;
  assert(Math.abs(dx*Math.sin(angle)+dz*Math.cos(angle))<1e-9,'подвес должен быть над рамкой');
  assert(Math.abs(Math.hypot(dx,dz)-.8)<1e-9);
 }
}
for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2]){
 const parts:any[][]=[],planes:any[][]=[];
 const fake={f:(...args:any[])=>parts.push(args),plane:(...args:any[])=>planes.push(args)} as unknown as IB;
 chalkboard(fake,0,0,angle,'МЕНЮ');
 const border=parts[0],sign=planes[0];
 assert(Math.abs(sign[2]-(border[2]+border[5]/2))<1e-9,'надпись должна быть в центре доски');
 assert(sign[5]<border[5]);
 assert(parts.every(p=>p[7]===false));
}
for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2,Math.PI/4]){
 const parts:any[][]=[];
 const fake={f:(...args:any[])=>parts.push(args)} as unknown as IB;
 bench(fake,3,-2,1.6,angle);
 assert.equal(parts.length,2);const [seat,back]=parts;
 assert.deepEqual(seat.slice(4,7),[1.6,.44,.5]);assert.equal(seat[7],true);assert.equal(seat[8],angle);
 assert.deepEqual(back.slice(4,7),[1.6,.42,.12]);assert.equal(back[7],false);assert.equal(back[8],angle);
 const delta=(back[1]-3)*Math.sin(angle)+(back[3]+2)*Math.cos(angle);
 assert(Math.abs(delta+.19)<1e-9,'спинка должна быть сзади сиденья');
 const ib=new IB();bench(ib,3,-2,1.6,angle);assert.equal(ib.cols.length,1);
 const box=ib.cols[0],width=Math.abs(Math.cos(angle))*1.6+Math.abs(Math.sin(angle))*.5,depth=Math.abs(Math.sin(angle))*1.6+Math.abs(Math.cos(angle))*.5;
 assert(Math.abs(box.x1-box.x0-width)<1e-8);assert(Math.abs(box.z1-box.z0-depth)<1e-8);
}
console.log('✓ декор интерьеров: меню по центру, подвесы до потолка, поворот скамьи и коллайдер');
