'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createBankStore,MAX}=require('../server/bank-store.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'los-bank-')),file=path.join(dir,'bank.db');
 let db=new Database(file); db.exec('CREATE TABLE players(name TEXT PRIMARY KEY,money INTEGER NOT NULL,cash_epoch INTEGER NOT NULL DEFAULT 0)');
 let accounts=createAccountStore(db),bank=createBankStore(db,accounts);
 for(const [name,wallet] of [['Alice',1000],['Bob',50],['Carol',10]]){
   assert((await accounts.register(name,'correct-password')).ok);db.prepare('INSERT INTO players(name,money) VALUES(?,?)').run(name,wallet);
   assert(accounts.save(name,{money:wallet,inventory:{water:1}},0,'initial-save-'+name+'0000000000').ok);
 }
 const req=(id,revision,action,amount,recipient,cashEpoch=0)=>({requestId:`request-bank-${id}-000000000`,revision,cashEpoch,action,amount,...(recipient?{recipient}: {})});
 let a=req('deposit',1,'deposit',400);
 assert(bank.execute('ALICE',a).ok);assert.equal(bank.view('alice').balance,400);assert.equal(accounts.read('Alice').state.money,600);assert.equal(accounts.read('Alice').revision,2);
 assert(bank.execute('Alice',a).replay);assert.equal(bank.view('Alice').balance,400,'replay cannot deposit twice');
 assert.equal(bank.execute('Alice',{...a,amount:401}).error,'request_reused');
 assert.equal(accounts.save('Alice',{money:1000,inventory:{}},1,'stale-save-000000000000').error,'conflict','old wallet snapshot cannot undo a deposit');
 let w=req('withdraw',2,'withdraw',90);assert(bank.execute('Alice',w).ok);assert.equal(accounts.read('Alice').state.money,690);assert.equal(bank.view('alice').balance,310);
 let t=req('transfer',3,'transfer',250,'bOb');assert(bank.execute('Alice',t).ok);assert.equal(bank.view('Alice').balance,60);assert.equal(bank.view('Bob').balance,250);assert.equal(accounts.read('Alice').revision,3,'transfer changes ledger, not wallet snapshot');
 assert(bank.execute('Alice',t).replay);assert.equal(bank.view('Bob').balance,250);
 // An ordinary recipient save is independent of the bank account and cannot overwrite it.
 assert(accounts.save('Bob',{money:51,inventory:{bread:2},bank:0},1,'bob-save-00000000000000').ok);assert.equal(bank.view('Bob').balance,250);
 assert.equal(bank.execute('Alice',req('funds',3,'transfer',61,'Bob')).error,'bank_insufficient');
 assert.equal(bank.execute('Alice',req('self',3,'transfer',1,'ALICE')).error,'self_transfer');
 assert.equal(bank.execute('Alice',req('missing',3,'transfer',1,'Nobody')).error,'recipient_not_found');
 assert.equal(bank.execute('Alice',req('stale',2,'deposit',1)).error,'conflict');
 for(const amt of [0,-1,1.5,MAX+1,NaN,Infinity,'1']) assert.equal(bank.execute('Alice',req('invalid',3,'deposit',amt)).error,'invalid');
 // Lost response: exact recover reveals commit; repeated recover never replays it.
 let rec=bank.recover('Alice',t);assert.equal(rec.outcome,'committed');assert.equal(rec.wallet,690);assert.equal(rec.revision,3);assert.equal(rec.balance,60);assert.equal(bank.recover('Alice',t).balance,60);
 // Recover an unseen command first: a tombstone defeats a delayed command.
 let lost=req('lost',3,'transfer',10,'Bob');assert.equal(bank.recover('Alice',lost).outcome,'cancelled');assert.equal(bank.execute('Alice',lost).error,'cancelled');assert.equal(bank.view('Bob').balance,250);
 assert.equal(bank.recover('Alice',{...lost,amount:11}).error,'request_reused');
 // A failure in a recipient write rolls back actor, recipient, receipt and history.
 db.exec("CREATE TRIGGER fail_bank BEFORE INSERT ON bank_activity WHEN NEW.owner='bob' BEGIN SELECT RAISE(ABORT,'forced failure'); END");
 let rollback=req('rollback',3,'transfer',20,'Bob');assert.throws(()=>bank.execute('Alice',rollback),/forced failure/);assert.equal(bank.view('Alice').balance,60);assert.equal(bank.view('Bob').balance,250);
 db.exec('DROP TRIGGER fail_bank');assert(bank.execute('Alice',rollback).ok);assert.equal(bank.view('Bob').balance,270);
 // Limit checks happen before either ledger can be changed.
 db.prepare('INSERT INTO bank_balances(login_key,balance) VALUES (?,?) ON CONFLICT(login_key) DO UPDATE SET balance=excluded.balance').run('bob',MAX);
 assert.equal(bank.execute('Alice',req('overflow',3,'transfer',1,'Bob')).error,'recipient_limit');assert.equal(bank.view('Alice').balance,40);
 assert.equal(bank.view('Alice').history.filter(x=>x.action==='transfer').length,2);
 // Even an admin setting cash to the SAME value invalidates the old epoch.
 db.prepare('UPDATE players SET cash_epoch=cash_epoch+1 WHERE name=?').run('Carol');
 const oldEpoch=req('admin-race',1,'deposit',5);assert.equal(bank.execute('Carol',oldEpoch).error,'wallet_changed');
 assert.equal(bank.recover('Carol',oldEpoch).outcome,'cancelled');assert.equal(bank.view('Carol').balance,0);
 const newEpoch=req('admin-current',1,'deposit',5,undefined,1);assert(bank.execute('Carol',newEpoch).ok);assert.equal(bank.view('Carol').balance,5);
 db.close();db=new Database(file);accounts=createAccountStore(db);bank=createBankStore(db,accounts);
 assert.equal(bank.view('Alice').balance,40);assert.equal(bank.view('Bob').balance,MAX);assert.equal(bank.recover('Alice',lost).outcome,'cancelled');assert(bank.execute('Alice',t).replay);
 db.close();fs.rmSync(dir,{recursive:true,force:true});console.log('✓ bank ledger: deposit/withdrawal, offline transfer, replay, stale saves, tombstones, rollback, limits and restart');
})().catch(e=>{console.error(e);process.exitCode=1;});
