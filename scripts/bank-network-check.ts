import {strict as assert} from 'node:assert';
import {mkdtempSync,cpSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,delimiter} from 'node:path';
import {spawn} from 'node:child_process';
import {NetClient, type BankRecovery} from '../src/game/net';
import type {BankRequest} from '../src/game/bankJournal';
const WS=require('ws');
(globalThis as any).WebSocket=WS;
(globalThis as any).window=globalThis;
class MemoryStorage {
  data=new Map<string,string>();
  get length(){return this.data.size;}
  key(i:number){return [...this.data.keys()][i] ?? null;}
  getItem(k:string){return this.data.get(k) ?? null;}
  setItem(k:string,v:string){this.data.set(k,String(v));}
  removeItem(k:string){this.data.delete(k);}
}
const storage=new MemoryStorage(); (globalThis as any).localStorage=storage;
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(name:string,test:()=>boolean,ms=9000){
  const end=Date.now()+ms; while(Date.now()<end){if(test())return;await delay(20);} throw Error('timeout: '+name);
}
async function main(){
 const dir=mkdtempSync(join(tmpdir(),'los-bank-net-'));cpSync(join(process.cwd(),'server'),dir,{recursive:true});writeFileSync(join(dir,'package.json'),'{"type":"commonjs"}');
 const port=23000+Math.floor(Math.random()*20000),url=`ws://127.0.0.1:${port}`;
 const nodePath=[join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(delimiter);
 const proc=spawn(process.execPath,[join(dir,'server.js')],{env:{...process.env,NODE_PATH:nodePath,PORT:String(port),DB_FILE:join(dir,'test.db'),ADMIN_TOKEN:'test-bank-token'}});
 const clients:NetClient[]=[];
 try {
  await new Promise<void>((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error('server startup: '+text)),10000);proc.stdout.on('data',d=>{text+=d;if(text.includes('Los-Gorod server on')){clearTimeout(timer);resolve();}});proc.stderr.on('data',d=>text+=d);proc.once('exit',code=>{clearTimeout(timer);reject(Error('server exited '+code+': '+text));});});
  type Player={net:NetClient;cash:number;last?:BankRecovery;errors:string[];logins:number};
  const player=async(name:string,mode:'login'|'register'):Promise<Player>=>{
   const n=new NetClient(name,'m',url,{mode,password:'test-bank-password'});clients.push(n);
   const p:Player={net:n,cash:0,errors:[],logins:0};
   n.onSaveError=text=>p.errors.push(text);n.onError=text=>p.errors.push(text);
   n.onLogin=(info,first)=>{p.logins++;if(first){p.cash=info.money!;if(!n.bankRecovering)n.saveAccount({money:p.cash,inventory:{water:2}});}};
   n.onBankRecovery=(_r,result)=>{p.cash=result.playerMoney;p.last=result;return true;};
   n.onBankIdle=()=>n.saveAccount({money:p.cash,inventory:{water:2}});
   n.connect();await until(name+' login and recovery',()=>n.sessionReady && n.accountSaved && !!n.bankView && p.errors.length===0);
   return p;
  };
  const bob=await player('BankBob','register');assert.equal(bob.cash,20000);assert.equal(bob.net.bankView!.balance,0);
  const alice=await player('BankAlice','register');assert(alice.net.canUseBank);
  const transact=async(p:Player,action:'deposit'|'withdraw'|'transfer',amount:number,recipient?:string)=>{
    await until('save before operation',()=>p.net.sessionReady&&p.net.accountSaved);
    const result=await p.net.startBank(action,amount,recipient);
    await until('save after operation',()=>p.net.accountSaved);
    return result;
  };
  assert((await transact(alice,'deposit',5000)).ok);assert.equal(alice.cash,15000);assert.equal(alice.net.bankView!.balance,5000);
  assert((await transact(alice,'withdraw',1200)).ok);assert.equal(alice.cash,16200);assert.equal(alice.net.bankView!.balance,3800);
  // Live recipient sees a server notification; the bank is separate from cash.
  assert((await transact(alice,'transfer',800,'BANKBOB')).ok);await until('recipient push',()=>bob.net.bankView?.balance===800);
  assert.equal(bob.cash,20000);assert.equal(alice.net.bankView!.balance,3000);
  bob.net.close();assert((await transact(alice,'transfer',700,'BankBob')).ok);
  const bobAgain=await player('bankbob','login');assert.equal(bobAgain.net.bankView!.balance,1500);assert.equal(bobAgain.cash,20000);
  assert.equal((await transact(alice,'transfer',1,'Nobody')).error,'recipient_not_found');
  assert.equal((await transact(alice,'transfer',1,'BankAlice')).error,'self_transfer');
  assert.equal((await transact(alice,'withdraw',100000)).error,'bank_insufficient');
  assert.equal(alice.net.bankView!.balance,2300);
  console.log('✓ real WebSockets: initial snapshot, deposit, withdraw, live/offline transfer, input errors and recipient refresh');

  // Drop the success packet and force a reconnect. The same request must be
  // recovered, not sent a second time. Cash and bank move exactly once.
  const n:any=alice.net,original=n.handle.bind(n);let lostId='';
  n.handle=(raw:string)=>{const m=JSON.parse(raw);if(m.type==='bank_result'&&!lostId){lostId=m.requestId;n.ws.terminate();return;}original(raw);};
  const priorLogins=alice.logins;
  const pending=transact(alice,'deposit',300);
  const result=await pending;
  assert(result.ok);assert(lostId);assert(alice.logins>priorLogins);assert.equal(alice.cash,15900);assert.equal(alice.net.bankView!.balance,2600);assert.equal(alice.last?.requestId,lostId);
  n.handle=original;
  console.log('✓ real WebSockets: lost success plus reconnect recovers exactly once');

  // A packet that did not leave the browser is tombstoned by recovery; a late
  // replay must not commit after cancellation.
  let withheld:BankRequest|undefined;
  const socket:any=n.ws,send=socket.send.bind(socket);
  socket.send=(raw:string,...args:any[])=>{const m=JSON.parse(String(raw));if(m.type==='bank_operation'){withheld=m.request;return;}return send(raw,...args);};
  await until('idle before cancellation',()=>n.accountSaved);
  const cancelled=n.startBank('transfer',100,'bankbob');await until('request withheld',()=>!!withheld);
  n.requestBankRecovery();assert.equal((await cancelled).outcome,'cancelled');await until('save after cancellation',()=>n.accountSaved);
  socket.send=send;
  const response=new Promise<any>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('late replay timeout')),5000);const h=(raw:any)=>{const m=JSON.parse(String(raw));if(m.type==='bank_result'&&m.requestId===withheld!.requestId){clearTimeout(timer);socket.off('message',h);resolve(m);}};socket.on('message',h);});
  socket.send(JSON.stringify({type:'bank_operation',request:withheld}));assert.equal((await response).error,'cancelled');
  assert.equal(alice.net.bankView!.balance,2600);assert.equal(bobAgain.net.bankView!.balance,1500);
  console.log('✓ real WebSockets: cancelled recovery prevents delayed operation');

  // Simulate reloading the browser after a committed operation but before any
  // bank response. localStorage retains only a recovery hint, not wallet data.
  let reloadId='';n.handle=(raw:string)=>{const m=JSON.parse(raw);if(m.type==='bank_result'){reloadId=m.requestId;n.close();return;}original(raw);};
  void n.startBank('deposit',200);await until('closed after lost response',()=>!!reloadId);
  const reloaded=await player('BankAlice','login');assert.equal(reloaded.cash,15700);assert.equal(reloaded.net.bankView!.balance,2800);assert.equal(reloaded.last?.requestId,reloadId);
  assert.equal([...storage.data.keys()].filter(k=>k.startsWith('los.bank.pending.v1:')).length,0);
  console.log('✓ real WebSockets: browser reload recovers a committed operation from the journal');
  for(const p of [alice,bob,bobAgain,reloaded])assert.deepEqual(p.errors,[]);
 } finally {
  clients.forEach(c=>c.close());proc.kill();await new Promise<void>(resolve=>{if(proc.exitCode!==null)resolve();else proc.once('exit',()=>resolve());});rmSync(dir,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
