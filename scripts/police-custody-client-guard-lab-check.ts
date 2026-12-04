import {strict as assert} from 'node:assert';
import {OnlineCustodyGuardLab} from '../src/game/onlineCustodyGuardLab';
const g=new OnlineCustodyGuardLab();assert(!g.canAct());assert.equal(g.begin(),null);
g.connect();assert(!g.canAct());const first=g.begin()!,second=g.begin()!;
assert(!g.receive(first,{ok:true,state:{phase:'free'}}));assert(!g.canAct());
const jailed={phase:'jailed',custodyId:'custody-123456789012',stationId:4,arrivedAt:1000,releaseAt:61000} as const;
assert(g.receive(second,{ok:true,state:jailed}));assert(!g.canAct());assert.equal(g.snapshot().phase,'jailed');
assert(!g.receive(second,{ok:true,state:{phase:'free'}}));assert(!g.canAct());
// Even a far-future local clock cannot release without a new server response.
const third=g.begin()!;assert(!g.receive(third,{ok:false,error:'storage'}));assert.equal(g.snapshot().phase,'unknown');assert(!g.canAct());
const old=g.begin()!;g.disconnect();g.connect();assert(!g.receive(old,{ok:true,state:{phase:'free'}}));assert(!g.canAct());
const fresh=g.begin()!;assert(!g.receive(fresh,{ok:true,state:{...jailed,releaseAt:1}}));assert(!g.canAct());
const live=g.begin()!;assert(g.receive(live,{ok:true,state:{phase:'free'}}));assert(g.canAct());
const copy=g.snapshot();copy.phase='unknown';assert(g.canAct());g.disconnect();assert(!g.canAct());
console.log('✓ клиентская лаборатория: ожидание, потеря ответа, старые ответы, переподключение и запрет локального освобождения');
