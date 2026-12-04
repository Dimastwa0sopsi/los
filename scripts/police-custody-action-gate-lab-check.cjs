'use strict';
const assert=require('node:assert/strict');const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab,SENTENCE_MS}=require('../server/police-custody-store-lab.cjs');
const {createCustodyActionGateLab}=require('../server/police-custody-action-gate-lab.cjs');
(async()=>{
 const db=new Database(':memory:');try{
  const accounts=createAccountStore(db);assert((await accounts.register('alice','password-for-testing')).ok);assert((await accounts.register('bob','password-for-testing')).ok);
  db.exec('CREATE TABLE gate_effect_lab(actor TEXT,amount INTEGER)');const insert=db.prepare('INSERT INTO gate_effect_lab VALUES(?,?)');
  let now=1000;const store=createPoliceCustodyStoreLab(db,()=>now);const sessions=new Map([['a',{actor:'alice',active:true}],['b',{actor:'bob',active:true}]]);
  const gate=createCustodyActionGateLab(db,store,s=>sessions.get(s),{
   move:{allowedDetained:false,run:(actor)=>{insert.run(actor,1);return {ok:true};}},
   chat:{allowedDetained:true,run:()=>({ok:true})},
   fail:{allowedDetained:false,run:(actor)=>{insert.run(actor,10);throw Error('rollback');}},
   rejected:{allowedDetained:false,run:(actor)=>{insert.run(actor,11);return {ok:false,error:'rejected'};}},
   malformed:{allowedDetained:false,run:(actor)=>{insert.run(actor,12);return {}; }},
   async:{allowedDetained:false,run:()=>Promise.resolve({ok:true})}
  });
  assert.equal(gate('none','move',{}).error,'unauthorized');assert.equal(gate('a','fake',{}).error,'invalid_operation');
  assert(gate('a','move',{actor:'bob'}).ok);assert.deepEqual(db.prepare('SELECT * FROM gate_effect_lab').all(),[{actor:'alice',amount:1}]);
  assert.throws(()=>gate('a','fail',{}),/rollback/);assert.equal(db.prepare('SELECT count(*) n FROM gate_effect_lab').get().n,1);
  assert.equal(gate('a','rejected',{}).error,'rejected');assert.equal(gate('a','malformed',{}).error,'invalid_result');assert.equal(db.prepare('SELECT count(*) n FROM gate_effect_lab').get().n,1,'логический отказ и некорректный результат тоже откатываются');
  assert.throws(()=>gate('a','async',{}),/async handler/);
  const transport=store.capture('alice',7).state;assert.equal(gate('a','move',{}).error,'detained');assert(gate('a','chat',{}).ok);assert(gate('b','move',{}).ok);
  store.arrive('alice',transport.custodyId,7);now+=SENTENCE_MS;
  assert.equal(gate('a','move',{}).error,'detained','срок не снимается клиентским временем');
  assert(store.release('alice',transport.custodyId).ok);assert(gate('a','move',{}).ok);
  sessions.get('a').active=false;assert.equal(gate('a','move',{}).error,'unauthorized');sessions.get('a').active=true;
  store.capture('alice',7);db.prepare('UPDATE police_custody_lab SET state_json=? WHERE login_key=?').run('{bad','alice');
  assert.equal(gate('a','move',{}).error,'custody_unavailable');assert.equal(gate('a','chat',{}).error,'custody_unavailable');
  console.log('✓ лабораторный шлюз действий: блокировка, подмена личности, ошибки и транзакционный откат');
 }finally{db.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
