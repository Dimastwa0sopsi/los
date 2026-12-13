import './domstub';
import {strict as assert} from 'node:assert';
import {mkdtempSync,cpSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,delimiter} from 'node:path';
import {spawn} from 'node:child_process';
import {Game} from '../src/game/game';
import {NetClient} from '../src/game/net';
import {newState,loadState} from '../src/game/state';
const WS=require('ws');(globalThis as any).WebSocket=WS;(globalThis as any).window=globalThis;
class Storage {
 data=new Map<string,string>();fail=false;get length(){return this.data.size;}key(i:number){return [...this.data.keys()][i]??null;}
 getItem(k:string){return this.data.get(k)??null;}setItem(k:string,v:string){if(this.fail)throw Error('quota');this.data.set(k,String(v));}removeItem(k:string){this.data.delete(k);}
}
const storage=new Storage();(globalThis as any).localStorage=storage;
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function until(name:string,f:()=>boolean,ms=9000){const end=Date.now()+ms;while(Date.now()<end){if(f())return;await delay(15);}throw Error('timeout '+name);}
async function main(){
 const dir=mkdtempSync(join(tmpdir(),'los-bank-game-'));cpSync(join(process.cwd(),'server'),dir,{recursive:true});writeFileSync(join(dir,'package.json'),'{"type":"commonjs"}');
 const port=23000+Math.floor(Math.random()*20000),url=`ws://127.0.0.1:${port}`;storage.setItem('losgorod_server',url);
 const proc=spawn(process.execPath,[join(dir,'server.js')],{env:{...process.env,NODE_PATH:[join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(delimiter),PORT:String(port),DB_FILE:join(dir,'test.db'),ADMIN_TOKEN:'bank-game-test'}});
 let g:any,bob:NetClient|undefined;
 try {
  await new Promise<void>((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error('server startup '+text)),10000);proc.stdout.on('data',d=>{text+=d;if(text.includes('Los-Gorod server on')){clearTimeout(timer);resolve();}});proc.stderr.on('data',d=>text+=d);proc.once('exit',code=>{clearTimeout(timer);reject(Error('server exited '+code+': '+text));});});
  const errors:string[]=[],toasts:string[]=[];
  g=Object.create(Game.prototype);
  Object.assign(g,{
   online:false,onlineRequired:false,offlineWalk:false,intro:null,net:null,economyLabPaused:false,onlineExitPending:false,
   bankSync:false,bankBaseMoney:null,bankDeferred:[],panel:{type:'bank'},input:{enabled:false,releaseAll(){}},
   peds:{onlineMode:false},L:{playerSpawn:{x:0,z:0,a:0}},interior:{},vehicles:[],lastMoney:-1,
   cb:{onNetError:(e:string)=>errors.push(e),onPanel(){}},sound:{coin(){},error(){},tick(){}},toast:(s:string)=>toasts.push(s),sysMsg:(s:string)=>toasts.push(s),
   reportInventory(){},removeQuestPeds(){},openEditor(){},swapState(st:any){this.state=st;this.online=true;},playerWorldPos:()=>({x:0,z:0,a:0}),
  });
  g.enterOnline('GameBank','m',false,false,{mode:'register',password:'test-bank-password'});
  await until('game login',()=>g.online && g.net?.sessionReady && g.net.accountSaved && !!g.net.bankView);
  assert.equal(g.state.money,20000);assert.equal(g.bankBalance(),0);
  assert((await g.bankOperation('deposit',3000)).ok);await until('initial save',()=>g.net.accountSaved);
  assert.equal(g.state.money,17000);assert.equal(g.bankBalance(),3000);
  assert.equal((await g.bankOperation('deposit',200000)).error,'cash_insufficient');assert.equal(g.state.money,17000);

  bob=new NetClient('GiftSender','f',url,{mode:'register',password:'test-bank-password'});bob.connect();
  await until('gift sender',()=>!!bob?.sessionReady);
  const n:any=g.net,original=n.handle.bind(n);let held='';
  n.handle=(raw:string)=>{const m=JSON.parse(raw);if(m.type==='bank_result'&&!held){held=raw;return;}original(raw);};
  const op=g.bankOperation('withdraw',500);await until('bank response held',()=>!!held);
  assert(g.bankBusy);assert.equal(g.state.money,17000);assert.equal(g.save(),false,'stale snapshot may not be saved during an operation');
  g.chatSubmit('/smi проверка объявления');assert.equal(g.state.money,17000,'a chat command cannot spend cash while the bank is frozen');
  g.giveMoney('GiftSender',100);g.giveItem('GiftSender','water',1);
  assert.equal(g.state.money,17000,'direct gift methods cannot mutate a frozen wallet');
  const admin=await fetch(`http://127.0.0.1:${port}/admin/action`,{method:'POST',headers:{'Content-Type':'application/json','x-admin-token':'bank-game-test'},body:JSON.stringify({action:'money_set_1m',name:'GameBank'})});assert((await admin.json() as any).ok);
  await until('admin deferred',()=>g.bankDeferred.length>=1);
  bob.sendGift('money',70,1,'GameBank');await until('gift deferred',()=>g.bankDeferred.length>=2);
  assert.equal(g.state.money,17000,'asynchronous changes stay queued until recovery');
  original(held);assert((await op).ok);await until('game reconciled',()=>!g.bankBusy&&g.net.accountSaved);
  assert.equal(g.state.money,1000070,'admin and later incoming gift both survive bank recovery');assert.equal(g.bankBalance(),2500);
  const stateJson=storage.getItem('losgorod_save_online_gamebank');
  assert(stateJson && JSON.parse(stateJson).money===1000070,'reconciled state is saved locally');
  assert.deepEqual(errors,[]);n.handle=original;
  console.log('✓ Game coordinator + real server: freezes saves and preserves admin changes and incoming gift while bank response is delayed');

  // A rejected, optimistic ad charge must be refunded after the bank finishes,
  // even if a broadcast already replaced the optimistic ad with somebody else's.
  const displayed=new Map<string,any>();let cleared=0,heldAd='',heldBank='';
  g.ads={def:(id:string)=>({id,price:700,kind:'city'}),isBusy:(id:string)=>displayed.has(id),ad:(id:string)=>displayed.get(id)??null,
    place:(id:string,text:string,tag:string,who:string)=>{displayed.set(id,{text,tag,who,until:Date.now()+100000});return true;},
    clear:(id:string)=>{cleared++;displayed.delete(id);},applyRemote:(remote:any)=>{displayed.clear();for(const [id,ad] of Object.entries(remote))displayed.set(id,ad);}};
  n.handle=(raw:string)=>{const m=JSON.parse(raw);if(m.type==='ad_result'&&!heldAd){heldAd=raw;return;}if(m.type==='bank_result'&&!heldBank){heldBank=raw;return;}original(raw);};
  assert(g.buyAd('missing-board','Соседский праздник','biz').ok);assert.equal(g.state.money,999370);
  await until('ad rejection held',()=>!!heldAd);
  const adOp=g.bankOperation('withdraw',100);await until('second bank response held',()=>!!heldBank);
  assert.equal(g.buyAd('other-board','Соседский праздник','biz').ok,false);g.dropAd('missing-board');assert.equal(cleared,0);
  original(JSON.stringify({type:'ads',ads:{'missing-board':{text:'Чужой текст',who:'Другой',tag:'biz',until:Date.now()+100000}}}));
  original(heldAd);assert.equal(g.state.money,999370);assert.equal(g.bankDeferred.length,1);
  original(heldBank);assert((await adOp).ok);await until('ad refund saved',()=>!g.bankBusy&&g.net.accountSaved);
  assert.equal(g.state.money,1000170);assert.equal(g.bankBalance(),2400);assert.equal(cleared,0,'a different remote ad is not removed');
  original(heldAd);assert.equal(g.state.money,1000170,'a duplicate rejection cannot refund twice');assert.deepEqual(errors,[]);n.handle=original;
  console.log('✓ Game bank/ad race: a delayed rejection refunds exactly once without clearing another player’s ad');

  // Solo bank changes and local storage failures roll back both cash and account.
  const solo=Object.create(Game.prototype) as any;Object.assign(solo,{state:newState('m',{x:0,z:0,a:0}),online:false,onlineRequired:false,offlineWalk:false,economyLabPaused:false,bankSync:false,interior:{},vehicles:[],playerWorldPos:()=>({x:0,z:0,a:0})});
  solo.state.money=1000;assert((await solo.bankOperation('deposit',300)).ok);assert.equal(solo.state.money,700);assert.equal(solo.bankBalance(),300);assert.equal(loadState()!.localBank,300);
  storage.fail=true;assert.equal((await solo.bankOperation('withdraw',100)).error,'storage');assert.equal(solo.state.money,700);assert.equal(solo.bankBalance(),300);assert.equal(loadState()!.localBank,300);storage.fail=false;
  assert((await solo.bankOperation('withdraw',100)).ok);assert.equal(solo.state.money,800);assert.equal(solo.bankBalance(),200);assert.equal((await solo.bankOperation('transfer',1,'test')).error,'online_required');
  console.log('✓ Game solo bank: persisted deposits and withdrawals; failed local write rolls back both balances');
 } finally {
  g?.net?.close();bob?.close();proc.kill();await new Promise<void>(resolve=>{if(proc.exitCode!==null)resolve();else proc.once('exit',()=>resolve());});rmSync(dir,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
