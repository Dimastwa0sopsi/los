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
Object.assign(globalThis, { cancelAnimationFrame() {}, addEventListener() {}, removeEventListener() {} });
Object.assign(document, { addEventListener() {}, removeEventListener() {} });
(document.body as any).classList = { toggle() {} };
// Exercise Game.dispose itself while the real NetClient and server are active.
function prepareDispose(g:any) {
 Object.assign(g, { readyForDisposeSave:true, disposed:false, raf:0, campVisuals:new Map(), remoteFlashlights:new Map(),
  flashlightLight:null, scene:{traverse(){}}, renderer:null, interior:null, resizeObs:null,
  input:{...g.input,dispose(){}}, sound:{...g.sound,dispose(){}}, radio:{dispose(){}},
  remoteRadios:{...g.remoteRadios,clear(){}} });
}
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
 let g:any,resumed:any,recovered:any,bob:NetClient|undefined;
 try {
  await new Promise<void>((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error('server startup '+text)),10000);proc.stdout.on('data',d=>{text+=d;if(text.includes('Los-Gorod server on')){clearTimeout(timer);resolve();}});proc.stderr.on('data',d=>text+=d);proc.once('exit',code=>{clearTimeout(timer);reject(Error('server exited '+code+': '+text));});});
  const errors:string[]=[],toasts:string[]=[];
  g=Object.create(Game.prototype);
  Object.assign(g,{
   online:false,onlineRequired:false,offlineWalk:false,intro:null,net:null,economyLabPaused:false,onlineExitPending:false,
   state:newState('m',{x:0,z:0,a:0}),
   bankSync:false,bankBaseMoney:null,bankDeferred:[],panel:{type:'bank'},input:{enabled:false,releaseAll(){}},
   peds:{onlineMode:false},L:{playerSpawn:{x:0,z:0,a:0}},interior:{},vehicles:[],lastMoney:-1,
   cb:{onNetError:(e:string)=>errors.push(e),onPanel(){}},sound:{coin(){},error(){},tick(){}},voice:{stop(){}},remoteRadios:{apply(){}},toast:(s:string)=>toasts.push(s),sysMsg:(s:string)=>toasts.push(s),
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

  // Commit an operation on the real server but lose its result. Then enter
  // online from a different solo world, interrupt its first recovery response,
  // and verify a subsequent login recovers exactly once without touching solo.
  let lostId='';
  n.handle=(raw:string)=>{const m=JSON.parse(raw);if(m.type==='bank_result'&&!lostId){lostId=m.requestId;n.close();return;}original(raw);};
  const interruptedOp=g.bankOperation('deposit',200);
  await until('bank result lost after commit',()=>!!lostId);
  assert.equal((await interruptedOp).error,'recovery_required');
  assert(g.bankSync && g.save()===false);
  assert([...storage.data.keys()].some(k=>k.startsWith('los.bank.pending.v1:')),'the recovery hint must survive a closed session');
  const local=newState('f',{x:10,z:20,a:0});local.money=765432;local.localBank=1234;local.inventory.water=8;local.quest={step:2};
  storage.setItem('losgorod_save',JSON.stringify(local));
  const coordinator=()=>{
   const world=Object.create(Game.prototype) as any;
   Object.assign(world,{
    online:false,onlineRequired:false,offlineWalk:false,intro:null,net:null,economyLabPaused:false,onlineExitPending:false,
    state:loadState(),bankSync:false,bankBaseMoney:null,bankDeferred:[],panel:null,input:{enabled:true,releaseAll(){}},
    peds:{onlineMode:false},L:{playerSpawn:{x:0,z:0,a:0}},interior:{},vehicles:[],lastMoney:-1,
    cb:{onNetError:(e:string)=>errors.push(e),onPanel(){}},sound:{coin(){},error(){},tick(){}},voice:{stop(){}},remoteRadios:{apply(){}},toast:(s:string)=>toasts.push(s),sysMsg(){},
    reportInventory(){},removeQuestPeds(){},openEditor(){},swapState(st:any){this.state=st;this.online=true;},playerWorldPos:()=>({x:0,z:0,a:0}),
   });
   return world;
  };
  resumed=coordinator();
  resumed.enterOnline('GameBank','m',false,false,{mode:'login',password:'test-bank-password'});
  const recovering:any=resumed.net, recoveryHandle=recovering.handle.bind(recovering);let recoveryLost=false;
  recovering.handle=(raw:string)=>{const m=JSON.parse(raw);if(m.type==='bank_recovery'&&!recoveryLost){recoveryLost=true;recovering.ws.terminate();return;}recoveryHandle(raw);};
  resumed.state.money+=321; // changes while the password is in flight
  await until('disconnect during login recovery',()=>recoveryLost);
  assert(resumed.online && resumed.bankSync && !recovering.sessionReady);
  const savedSolo=storage.getItem('losgorod_save')!;
  assert.equal(JSON.parse(savedSolo).money,765753);
  assert.equal(JSON.parse(savedSolo).inventory.water,8);
  assert.equal(JSON.parse(savedSolo).localBank,1234);
  assert.equal(JSON.parse(savedSolo).quest.step,2);
  await resumed.leaveOnline();
  assert(resumed.online && resumed.net===recovering,'bank recovery must block a normal exit');
  assert.equal(resumed.save(),false,'no stale save while the recovery is pending');
  const onlineBeforeDispose=storage.getItem('losgorod_save_online_gamebank');
  prepareDispose(resumed);
  resumed.dispose(); // explicit abandonment while recovery is still pending
  assert.equal(resumed.net,null);
  assert.equal(storage.getItem('losgorod_save'),savedSolo);
  assert.equal(storage.getItem('losgorod_save_online_gamebank'),onlineBeforeDispose,'dispose must not cache an unconfirmed recovery state');
  resumed.bankSync=false;resumed.state.money=7;
  assert.equal(resumed.save(),false,'a late callback cannot save after dispose');
  assert.equal(storage.getItem('losgorod_save'),savedSolo);
  assert([...storage.data.keys()].some(k=>k.startsWith('los.bank.pending.v1:')));
  recovered=coordinator();
  recovered.enterOnline('GameBank','m',false,false,{mode:'login',password:'test-bank-password'});
  await until('recovery after second login',()=>recovered.online && recovered.net?.sessionReady && recovered.net.accountSaved && !!recovered.net.bankView);
  assert.equal(recovered.state.money,999970);assert.equal(recovered.bankBalance(),2600);
  assert.equal([...storage.data.keys()].filter(k=>k.startsWith('los.bank.pending.v1:')).length,0);
  assert.equal(storage.getItem('losgorod_save'),savedSolo,'bank recovery and online saves must never replace the solo world');
  assert.deepEqual(errors,[]);

  // An ordinary online exit may be waiting for the final account-save reply
  // when the user abandons the world. Disposal must not send a second save or
  // overwrite either slot after closing the client; the server may or may not
  // have committed that in-flight request.
  const pendingNet:any=recovered.net, pendingHandle=pendingNet.handle.bind(pendingNet);
  let heldSave=false,exitCalled=false;
  recovered.cb.onOnlineExit=()=>{exitCalled=true;};
  pendingNet.handle=(raw:string)=>{const m=JSON.parse(raw);if(m.type==='account_saved'){heldSave=true;return;}pendingHandle(raw);};
  recovered.state.inventory.water=77;
  const exit=recovered.leaveOnline();
  await until('final save acknowledgement withheld',()=>heldSave);
  assert(recovered.onlineExitPending && !pendingNet.accountSaved);
  const cacheDuringExit=storage.getItem('losgorod_save_online_gamebank');
  prepareDispose(recovered);recovered.dispose();await exit;
  assert(!exitCalled && recovered.net===null);
  assert.equal(storage.getItem('losgorod_save'),savedSolo);
  assert.equal(storage.getItem('losgorod_save_online_gamebank'),cacheDuringExit);
  recovered.state.inventory.water=999;
  assert.equal(recovered.save(),false);
  assert.equal(storage.getItem('losgorod_save_online_gamebank'),cacheDuringExit,'late saves after disposal are ignored');
  console.log('✓ solo → online: interrupted bank recovery and disposal preserve solo, and the real operation is recovered exactly once');
  console.log('✓ disposal during an unacknowledged online exit cannot write either slot afterwards');

  // Solo bank changes and local storage failures roll back both cash and account.
  const soloNotices:string[]=[];
  const solo=Object.create(Game.prototype) as any;Object.assign(solo,{state:newState('m',{x:0,z:0,a:0}),online:false,onlineRequired:false,offlineWalk:false,economyLabPaused:false,bankSync:false,interior:{},vehicles:[],playerWorldPos:()=>({x:0,z:0,a:0}),toast:(s:string)=>soloNotices.push(s)});
  solo.state.money=1000;assert((await solo.bankOperation('deposit',300)).ok);assert.equal(solo.state.money,700);assert.equal(solo.bankBalance(),300);assert.equal(loadState()!.localBank,300);
  storage.fail=true;assert.equal((await solo.bankOperation('withdraw',100)).error,'storage');assert.equal(solo.state.money,700);assert.equal(solo.bankBalance(),300);assert.equal(loadState()!.localBank,300);assert(soloNotices.some(s=>s.includes('Не удалось сохранить одиночную игру')));storage.fail=false;
  assert((await solo.bankOperation('withdraw',100)).ok);assert.equal(solo.state.money,800);assert.equal(solo.bankBalance(),200);assert.equal((await solo.bankOperation('transfer',1,'test')).error,'online_required');
  console.log('✓ Game solo bank: persisted deposits and withdrawals; failed local write rolls back both balances');
 } finally {
  g?.net?.close();resumed?.net?.close();recovered?.net?.close();bob?.close();proc.kill();await new Promise<void>(resolve=>{if(proc.exitCode!==null)resolve();else proc.once('exit',()=>resolve());});rmSync(dir,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
