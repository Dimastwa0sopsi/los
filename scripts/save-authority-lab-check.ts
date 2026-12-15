import {inspectSaveChanges, SAVE_FIELD_AREAS} from '../src/game/saveAuthorityLab';
import {newState} from '../src/game/state';
function assert(value:unknown, message:string):asserts value {if(!value)throw Error(message);}
const initial=newState('m',{x:10,z:20,a:0});
const next={...initial,money:initial.money+1,pos:{...initial.pos,x:11},inventory:{...initial.inventory,water:4},futureField:{secret:'private'}};
const result=inspectSaveChanges(initial,next);
assert(result && result.fields.join(',')==='futureField,inventory,money,pos','changed fields');
assert(result.unknown.join(',')==='futureField','unknown is never trusted');
assert(!JSON.stringify(result).includes('private'),'values must not be returned');
assert(SAVE_FIELD_AREAS.look==='economy' && SAVE_FIELD_AREAS.pos==='simulation','appearance and position are not declared safe');
const delivery={...initial,svc:{deliveries:[{kind:'store',due:123,items:['water']}]}};
const deliveryChange=inspectSaveChanges(initial,delivery);
assert(deliveryChange?.fields.join(',')==='svc' && deliveryChange.unknown.length===0 && SAVE_FIELD_AREAS.svc==='economy',
  'nested deliveries are captured under the existing economy-classified svc field');
assert(inspectSaveChanges(initial,initial)?.fields.length===0,'unchanged');
assert(inspectSaveChanges(null,initial)===null,'invalid root');
const cyclic:Record<string,unknown>={};cyclic.self=cyclic;
assert(inspectSaveChanges(initial,cyclic)===null,'cyclic value rejected');
console.log('✓ инвентаризация полей сохранения: изменения, неизвестные поля, приватность и полнота типов');
