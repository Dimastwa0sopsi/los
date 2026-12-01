import './domstub';
import {strict as assert} from 'node:assert';
import {Game} from '../src/game/game';
import {AIDriver} from '../src/game/vehicles';

for (const available of [true,false]) {
 const nodes=[{id:0,x:3,z:0},{id:1,x:10,z:0},{id:2,x:30,z:0}];
 // The nearest node is isolated. The next node starts with a broken link.
 const adj=[[],available?[{n:99,e:99},{n:2,e:0}]:[{n:99,e:99}],available?[{n:1,e:0}]:[]];
 const edges=[{a:1,b:2,w:8,kind:'city'}];
 const ai=new AIDriver();ai.route=[0,99];
 const make=(x:number,role:string,speed:number)=>({x,z:0,y:0,role,speed,condition:1,shock:0,spec:{len:4.4,wid:2,hei:2},
  isHeli:false,unbreakable:true,model:{group:{visible:true}},forward:()=>({x:1,z:0}),sync:()=>{}}) as any;
 const player=make(0,'owned',10),traffic=make(3,'traffic',0);traffic.ai=ai;
 const g=Object.create(Game.prototype) as any;
 Object.assign(g,{L:{nodes,adj,edges},vehicles:[player,traffic],inVeh:player,crash:()=>{},addWanted:()=>{},spawnDebris:()=>{}});
 g.vehicleCollisions(player,.1);
 assert.equal(ai.mode,available?'wander':'idle');
 assert.deepEqual(ai.route,available?[1,2]:[]);
 assert(ai.panicT>0,'водитель не реагирует на удар');
}
console.log('✓ после столкновения NPC выбирает исправную дорогу или останавливается');
