'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3'),{buildSync}=require('esbuild');
const {createAccountStore}=require('../server/account-store.cjs');
const {createEconomyTransactions}=require('../server/economy-transaction.cjs');
const {createDocumentIssueLab,DOCUMENT_PRICES}=require('../server/document-issue-lab.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'document-lab-'));let db;
 try{
  buildSync({entryPoints:[path.join(__dirname,'../src/game/documents.ts')],bundle:true,platform:'node',format:'cjs',outfile:path.join(dir,'prices.cjs'),logLevel:'silent'});
  assert.deepEqual(DOCUMENT_PRICES,require(path.join(dir,'prices.cjs')).DOCUMENT_PRICES,'серверные и клиентские цены должны совпадать');
  const file=path.join(dir,'db');db=new Database(file);let accounts=createAccountStore(db);
  assert((await accounts.register('alice','password-for-testing')).ok);assert(accounts.save('alice',{money:6500,documents:{}},0).ok);
  let authorized=false, issue=createDocumentIssueLab(db,accounts,()=>authorized),tx=createEconomyTransactions(db);
  const call=(rev,id,payload)=>tx.execute('alice',rev,id,'document',payload,issue);
  assert.throws(()=>issue({actor:'alice',revision:1,payload:{kind:'passport'}}),/transaction_required/);
  assert.throws(()=>call(1,'document-request-0000001',{kind:'passport'}),/not_authorized/);
  authorized=true;
  assert.throws(()=>call(1,'document-request-0000001',{kind:'driver'}),/passport_required/);
  assert.throws(()=>call(1,'document-request-0000001',{kind:'passport',price:0}),/invalid_document/);
  assert.throws(()=>call(1,'document-request-0000001',{kind:'__proto__'}),/invalid_document/);
  let r=call(1,'document-request-0000001',{kind:'passport'});assert(r.ok);assert.equal(r.state.money,6000);assert.equal(r.state.documents.passport,true);
  assert.equal(call(1,'document-request-0000001',{kind:'passport'}).replay,true);
  assert.equal(call(1,'document-request-0000001',{kind:'driver'}).error,'request_reused');
  assert.throws(()=>call(2,'document-request-0000002',{kind:'passport'}),/already_owned/);
  db.exec("CREATE TRIGGER fail_doc_receipt BEFORE INSERT ON economy_operation_receipts BEGIN SELECT RAISE(ABORT,'receipt failed'); END");
  assert.throws(()=>call(2,'document-request-0000002',{kind:'driver'}),/receipt failed/);
  assert.equal((await accounts.login('alice','password-for-testing')).state.money,6000);
  db.exec('DROP TRIGGER fail_doc_receipt');
  r=call(2,'document-request-0000002',{kind:'driver'});assert(r.ok);assert.equal(r.state.money,5000);
  db.close();db=new Database(file);accounts=createAccountStore(db);issue=createDocumentIssueLab(db,accounts,()=>true);tx=createEconomyTransactions(db);
  let recover=tx.recover('alice',2,'document-request-0000002','document',{kind:'driver'});assert.equal(recover.outcome,'committed');assert.equal(recover.state.documents.driver,true);
  const canceled=tx.recover('alice',3,'document-request-0000003','document',{kind:'weapon'});assert.equal(canceled.outcome,'cancelled');
  assert.equal(call(3,'document-request-0000003',{kind:'weapon'}).error,'request_cancelled');
  r=call(3,'document-request-0000004',{kind:'weapon'});assert(r.ok);assert.equal(r.state.money,0);assert.equal(r.state.documents.weapon,true);
  assert.equal(call(3,'document-request-0000005',{kind:'weapon'}).error,'conflict');
  console.log('✓ лаборатория документов: серверные цены, проверка, выдача, повторы, сбой, рестарт и отмена');
 }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
