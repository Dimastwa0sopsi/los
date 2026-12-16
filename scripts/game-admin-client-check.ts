import {strict as assert} from 'node:assert';
import {mkdtempSync,cpSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,delimiter} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {NetClient} from '../src/game/net';
import {GameAdminJournal,validGameAdminCommand} from '../src/game/gameAdminJournal';
const WS=require('ws'),Database=require('better-sqlite3');(globalThis as any).WebSocket=WS;(globalThis as any).window=globalThis;
class Store {
  data=new Map<string,string>();fail=false;
  get length(){return this.data.size;} key(i:number){return [...this.data.keys()][i] ?? null;}
  getItem(k:string){return this.data.get(k) ?? null;}
  setItem(k:string,v:string){if(this.fail)throw Error('quota');this.data.set(k,String(v));}
  removeItem(k:string){if(this.fail)throw Error('quota');this.data.delete(k);}
}
const storage=new Store();(globalThis as any).localStorage=storage;
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const freePort=()=>new Promise<number>((resolve,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const a=s.address();if(!a || typeof a==='string')return reject(Error('no port'));s.close(()=>resolve(a.port));});});
async function until(label:string,fn:()=>boolean,ms=10000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await delay(15);}throw Error('timeout '+label);}
async function main(){
 const dir=mkdtempSync(join(tmpdir(),'los-admin-client-'));cpSync(join(process.cwd(),'server'),dir,{recursive:true});writeFileSync(join(dir,'package.json'),'{"type":"commonjs"}');
 const port=await freePort(),url=`ws://127.0.0.1:${port}`;
 const proc=spawn(process.execPath,[join(dir,'server.js')],{env:{PATH:process.env.PATH,HOME:dir,NODE_PATH:[join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(delimiter),PORT:String(port),HOST:'127.0.0.1',DB_FILE:join(dir,'test.db'),ADMIN_TOKEN:'local-only-admin-test',LOS_GAME_ADMIN_PLAYER_ID:'1'}});
 const clients:NetClient[]=[];let log='';proc.stdout.on('data',d=>log+=String(d));proc.stderr.on('data',d=>log+=String(d));
 const player=async(name:string,mode:'login'|'register')=>{
  const n=new NetClient(name,'m',url,{mode,password:'client-test-password'});clients.push(n);n.connect();
  await until(name+' login',()=>n.sessionReady);return n;
 };
 try {
  await until('server',()=>{if(proc.exitCode!==null)throw Error(log);return log.includes('Los-Gorod server on');});
  let kitty=await player('Kitty_Kittys','register'),other=await player('TargetPlayer','register');
  assert(kitty.gameAdmin && !other.gameAdmin);const b=other.id!;
  assert((await kitty.gameAdminState()).players?.some(p=>p.id===b));
  assert.equal((await other.gameAdminAction({action:'money_give',playerId:b,mode:'add',amount:1})).error,'forbidden');
  storage.fail=true;
  assert.equal((await kitty.gameAdminAction({action:'money_give',playerId:b,mode:'add',amount:1})).error,'journal');
  storage.fail=false;assert.equal((await kitty.gameAdminState()).players?.find(p=>p.id===b)?.money,20000,'write failure did not send an action');
  assert(!validGameAdminCommand({requestId:'valid-test-request-0001',action:'delete',playerId:b}));
  assert(!validGameAdminCommand({requestId:'valid-test-request-0001',action:'money_give',playerId:b,amount:1,mode:'add',extra:1}));
  const journal=new GameAdminJournal(storage as unknown as Storage,url,'Kitty_Kittys');
  const bad:any={requestId:'valid-test-request-0001',action:'money_give',playerId:b,amount:-1,mode:'add'};
  assert(!journal.write(bad));
  // Distinct keys prevent an interleaving between two tabs from overwriting an
  // unresolved operation. This deliberately exercises the non-atomic gap
  // between list() and setItem(); it does not claim global cross-device locks.
  const raced=new Store(),j1=new GameAdminJournal(raced as unknown as Storage,url,'Kitty_Kittys'),j2=new GameAdminJournal(raced as unknown as Storage,url,'Kitty_Kittys');
  const first:any={requestId:'racing-first-request-0001',action:'money_give',playerId:b,amount:1,mode:'add'};
  const second:any={requestId:'racing-second-request-001',action:'money_give',playerId:b,amount:2,mode:'add'};
  const set=raced.setItem.bind(raced);let interleaved=false;
  raced.setItem=(k,v)=>{if(!interleaved){interleaved=true;assert(j2.write(second));}set(k,v);};
  assert(j1.write(first));const both=j1.list();assert(both.ok && both.requests.length===2);
  assert(!j1.write({...first,requestId:'racing-third-request-0001'}));
  assert(j1.clear(first));assert(j2.clear(first),'a second tab may already have cleared the authoritative receipt');assert(j2.clear(second));
  // Ignore an authoritative response and disconnect. The exact request is
  // retained; replay after reconnect obtains the receipt without reapplying it.
  let lost='';const n:any=kitty,handle=n.handle.bind(n);
  n.handle=(raw:string)=>{const m=JSON.parse(raw);if(m.type==='game_admin_result'&&m.kind==='action'&&!lost){lost=m.requestId;n.ws.terminate();return;}handle(raw);};
  const initial=await kitty.gameAdminAction({action:'money_give',playerId:b,amount:101,mode:'add'});
  assert.equal(initial.error,'unknown');assert(lost);
  const hint=kitty.gameAdminUnresolved();assert(hint.ok && hint.requests.length===1 && hint.requests[0].requestId===lost);
  await until('admin reconnect',()=>kitty.sessionReady && kitty.gameAdmin);
  assert.equal((await kitty.gameAdminAction({action:'money_give',playerId:b,amount:3,mode:'add'})).error,'recovery_required');
  const result=await kitty.recoverGameAdmin(lost);assert(result.ok && result.replay);
  assert.equal((await kitty.gameAdminState()).players?.find(p=>p.id===b)?.money,20101);
  const done=kitty.gameAdminUnresolved();assert(done.ok && done.requests.length===0);
  n.handle=handle;
  console.log('✓ admin client: durable hint, storage failure, disconnect recovery and one money mutation');

  // Simulate a page closing before a successful response can be processed.
  let reloadId='';n.handle=(raw:string)=>{const m=JSON.parse(raw);if(m.type==='game_admin_result'&&m.kind==='action'&&!reloadId){reloadId=m.requestId;n.close();return;}handle(raw);};
  const abandoned=kitty.gameAdminAction({action:'money_give',playerId:b,amount:37,mode:'add'});
  assert.equal((await abandoned).error,'unknown');assert(reloadId);
  kitty=await player('Kitty_Kittys','login');
  const afterReload=kitty.gameAdminUnresolved();assert(afterReload.ok && afterReload.requests.some(v=>v.requestId===reloadId));
  assert((await kitty.recoverGameAdmin(reloadId)).replay);
  assert.equal((await kitty.gameAdminState()).players?.find(p=>p.id===b)?.money,20138);
  console.log('✓ admin client: recovery after browser reload keeps the same identity and request ID');

  // An unrecorded SQLite error is not authoritative proof of the outcome.
  // Keep the hint and, once the fault is removed, recover the same operation.
  let db=new Database(join(dir,'test.db'));
  db.exec("CREATE TRIGGER fail_client_receipt BEFORE INSERT ON game_admin_receipts BEGIN SELECT RAISE(ABORT,'injected failure'); END");db.close();
  const uncertain=await kitty.gameAdminAction({action:'money_give',playerId:b,amount:7,mode:'add'});
  assert.equal(uncertain.error,'storage');
  const still=kitty.gameAdminUnresolved();assert(still.ok && still.requests.length===1,'an unrecorded error must retain the recovery ID');
  assert.equal((await kitty.gameAdminState()).players?.find(p=>p.id===b)?.money,20138);
  db=new Database(join(dir,'test.db'));db.exec('DROP TRIGGER fail_client_receipt');db.close();
  assert((await kitty.recoverGameAdmin(still.requests[0].requestId)).ok);
  assert.equal((await kitty.gameAdminState()).players?.find(p=>p.id===b)?.money,20145);
  const refused=await kitty.gameAdminAction({action:'money_give',playerId:999999,amount:1,mode:'add'});
  assert(!refused.ok);const final=kitty.gameAdminUnresolved();assert(final.ok && final.requests.length===0,'a recorded refusal can be cleared');
  console.log('✓ admin client: a database error retains the request; recorded refusal and tab race are handled safely');

  // Player-to-player gifts still reach the server-confirmed public nickname;
  // the original login remains a valid fallback for clients using the old name.
  // This bare NetClient has no Game callback to reconcile the admin balance
  // notifications above, so reconnect it to load the new cash epoch first.
  other.close();other=await player('TargetPlayer','login');
  const renamed=await other.nicknameAction('change',{nickname:'TargetSky',password:'client-test-password'});assert(renamed.ok,JSON.stringify(renamed));
  const gifts:any[]=[];other.onGift=(id,data)=>gifts.push({id,...data});
  kitty.sendGift('money',12,0,'TargetSky');await until('gift to display name',()=>gifts.length===1);
  kitty.sendGift('item','bread',2,'TargetPlayer');await until('gift to original login',()=>gifts.length===2);
  kitty.sendGift('money',999,0,'OtherPerson');await delay(100);
  assert.deepEqual(gifts.map(x=>[x.k,x.v,x.n]),[['money',12,0],['item','bread',2]]);
  console.log('✓ nickname client: gifts reach the current display name and original login, not an unrelated player');

  // A watch is only active after the server acknowledges it; stopping sends a
  // release, while a connection loss rejects a pending start.
  const position=(p:NetClient,x:number,z:number)=>p.sendState({x,y:0,z,a:0,s:0,v:'',c:'',seat:0,i:''});
  position(kitty,100,200);position(other,110,200);await delay(150);
  assert(await kitty.beginGameAdminWatch(b));assert(kitty.renewGameAdminWatch(b));
  kitty.endGameAdminWatch();assert(!kitty.renewGameAdminWatch(b));
  position(kitty,100,200);position(other,110,200);await delay(100);
  const n2:any=kitty,handle2=n2.handle.bind(n2);let dropped=false;
  n2.handle=(raw:string)=>{const m=JSON.parse(raw);if(m.type==='game_admin_watch_result'&&!dropped){dropped=true;n2.ws.terminate();return;}handle2(raw);};
  assert.equal(await kitty.beginGameAdminWatch(b),false);assert(dropped);
  assert(!kitty.renewGameAdminWatch(b));n2.handle=handle2;
  console.log('✓ observation client: server acknowledgement required; stop and interrupted start fail closed');
 } finally {
  clients.forEach(c=>c.close());proc.kill();await new Promise<void>(resolve=>{if(proc.exitCode!==null)resolve();else proc.once('exit',()=>resolve());});rmSync(dir,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
