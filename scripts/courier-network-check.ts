import './domstub';
import {strict as assert} from 'node:assert';
import {mkdtempSync,cpSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,delimiter} from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {Game} from '../src/game/game';
import {Character} from '../src/game/character';
import {newState, onlineSaveKey} from '../src/game/state';
import {generateLayout} from '../src/game/worldgen';
import {buildInterior,interiorForBuilding} from '../src/game/interiors';
import {RNG,SAVE_KEY} from '../src/game/config';
import {BANK_MAX} from '../src/game/bankJournal';
import {MemoryStorage} from './memory-storage';

const WS=require('ws'); (globalThis as any).WebSocket=WS;(globalThis as any).window=globalThis;
Object.assign(globalThis,{addEventListener(){},removeEventListener(){}});
const storage=new MemoryStorage();(globalThis as any).localStorage=storage;
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function until(label:string,fn:()=>boolean,ms=12000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await sleep(20);}throw Error('timeout: '+label);}
async function main(){
  const dir=mkdtempSync(join(tmpdir(),'los-courier-network-'));
  const published=process.argv.includes('--published-server');
  const legacy=process.argv.includes('--legacy-server');
  if (published || legacy) {
    // The Colab runtime does not update when Pages is deployed. Exercise both
    // the last published and the older server with a disposable checkout/DB.
    const revision=legacy ? '8d6ba291c1edd2c14387fe84da64f94d557e86c3' : 'ae0a22719c6b3195f54270dd4dc57dfc3a8729c0';
    const archive=execFileSync('git',['archive',revision,'server'],{maxBuffer:32*1024*1024});
    execFileSync('tar',['-xf','-','--strip-components=1','-C',dir],{input:archive});
  } else cpSync(join(process.cwd(),'server'),dir,{recursive:true});
  writeFileSync(join(dir,'package.json'),'{"type":"commonjs"}');
  const port=await new Promise<number>((resolve,reject)=>{
    const s=createServer();s.once('error',reject);
    s.listen(0,'127.0.0.1',()=>{const address=s.address();if(!address || typeof address==='string')return reject(Error('could not allocate a port'));s.close(()=>resolve(address.port));});
  }),token='local-courier-test';
  storage.setItem('losgorod_server',`ws://127.0.0.1:${port}`);
  const startServer=()=>spawn(process.execPath,[join(dir,'server.js')],{env:{PATH:process.env.PATH,HOME:dir,LANG:'C.UTF-8',
    NODE_PATH:[join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(delimiter),PORT:String(port),HOST:'127.0.0.1',DB_FILE:join(dir,'test.db'),ADMIN_TOKEN:token,GH_TOKEN:''}});
  let proc=startServer();
  const started=(p:typeof proc)=>new Promise<void>((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error('server startup '+log)),10000);p.stdout.on('data',d=>{log+=d;if(log.includes('Los-Gorod server on')){clearTimeout(timer);resolve();}});p.stderr.on('data',d=>log+=d);p.once('exit',code=>{clearTimeout(timer);reject(Error('server exit '+code+' '+log));});});
  const worlds:any[]=[]; const interiors:any[]=[];
  try {
    await started(proc);
    const layout=generateLayout();
    const solo=newState('m',layout.playerSpawn);solo.money=432123;solo.inventory.water=13;
    const soloBytes=JSON.stringify(solo);storage.setItem(SAVE_KEY,soloBytes);
    const errors:string[]=[],toasts:string[]=[];
    const world=()=>{
      const g=Object.create(Game.prototype) as any, state=newState('f',layout.playerSpawn);
      Object.assign(g,{
        disposed:false,initializing:false,online:false,onlineRequired:true,offlineWalk:false,intro:null,net:null,
        economyLabPaused:false,bankSync:false,onlineExitPending:false,bankBaseMoney:null,bankDeferred:[],
        state,L:layout,rng:new RNG(123),interior:null,interiorKind:null,vehicles:[],job:null,inVeh:null,rideRemote:null,
        px:layout.playerSpawn.x,pz:layout.playerSpawn.z,pa:layout.playerSpawn.a,py:0,
        player:new Character(state.look),input:{enabled:true,releaseAll(){}},courierHold:{id:'',t:0},courierScene:null,pendingCourierPayout:null,
        peds:{onlineMode:false},lastMoney:-1,cb:{onNetError:(e:string)=>errors.push(e)},
        sound:{coin(){},error(){},door(){}},voice:{stop(){}},remoteRadios:{apply(){}},
        toast:(s:string)=>toasts.push(s),sysMsg(){},reportInventory(){},removeQuestPeds(){},
        swapState(next:any){this.state=next;this.online=true;this.player.setLook(next.look);},
      });worlds.push(g);return g;
    };
    const connect=async(g:any,mode:'register'|'login')=>{g.enterOnline('CourierTest','f',false,false,{mode,password:'local-courier-password'});await until('login and save',()=>!!(g.online&&g.net?.sessionReady&&g.net.accountSaved));};
    const ack=async(g:any)=>until('account snapshot acknowledged',()=>!!g.net?.accountSaved);
    const close=(g:any)=>{g.net?.close();g.net=null;};
    const enterShop=(g:any,o:any)=>{const b=layout.buildings[o.from],it=buildInterior(interiorForBuilding(b.kind)!,{layout,seed:b.id});interiors.push(it);g.interior=it;g.interiorKind=interiorForBuilding(b.kind);g.state.location={b:b.id};const a=it.acts.find((a:any)=>a.action==='counter'&&it.npcs.some((n:any)=>n.role==='cashier'&&Math.hypot(n.x-a.x,n.z-a.z)<2.5))!;g.px=a.x;g.pz=a.z;g.py=0;};
    const enterHall=(g:any,o:any)=>{const b=layout.buildings[o.to],it=buildInterior('hall',{layout,seed:b.id});interiors.push(it);g.interior=it;g.interiorKind='hall';g.state.location={b:b.id};const a=it.acts.find((a:any)=>a.action===`apt:${o.unit}`)!;g.px=a.x;g.pz=a.z;g.py=a.y??0;g.panel=null;};
    const deliver=(g:any,o:any)=>{enterHall(g,o);g.courierScene={t:0,orderId:o.id,world:g.state,update(){},dispose(){}};g.updateCourierCutscene(7);};

    const a=world();await connect(a,'register');
    if (legacy) {
      assert.equal(a.net.courierSaveProtected,false, 'old server does not protect cash updates');
      const office=layout.buildings.find(b=>b.kind==='office'&&b.enter)!;
      a.interiorKind='office';a.interior={};a.state.location={b:office.id};a.panel={type:'courierhr'};
      const cash=a.state.money;
      assert.equal(a.hireCourier('yandostavka',[1,0,2]),false,'cannot start an unpaid job on an unsafe server');
      assert.equal(a.state.courier,undefined);assert.equal(a.state.money,cash);
      assert(toasts.some(t=>t.includes('нужна защита сохранений')));
      // Simulate an order already saved on a newer server before a downgrade.
      // Neither cancellation nor payout may consume it on this legacy build.
      const order={id:'retained_order',from:office.id,to:office.id,unit:0,pay:100,stage:'drop'};
      a.state.courier={company:'raketa',wearing:false,orders:[order],selected:order.id,completed:0};
      a.save();await ack(a);
      assert.equal(a.cancelCourierOrder(order.id),false);
      a.finishCourierPayout(order);
      assert.equal(a.state.money,cash);assert.equal(a.state.courier.orders.length,1);
      assert.equal(a.pendingCourierPayout,null);close(a);
      const b=world();await connect(b,'login');
      assert.equal(b.state.money,cash);assert.equal(b.state.courier.orders[0].id,order.id);
      assert.equal(storage.getItem(SAVE_KEY),soloBytes);close(b);
      console.log('✓ legacy 0.6.29 server: unsafe courier work is blocked and existing orders survive reconnect');
      return;
    }
    assert.equal(a.net.courierSaveProtected,true, 'released server supports safe courier snapshots');
    assert.equal(a.net.courierSupported,false,'unfinished player-delivery ledger is not advertised by default');
    const beforePlayerOrder=a.state.money;
    assert.equal(a.orderDeliveryPlayer('Магазин',['water']),false);
    assert.equal(a.state.money,beforePlayerOrder,'disabled player delivery never charges a customer');
    const inspectDb=new (require('better-sqlite3'))(join(dir,'test.db'),{readonly:true});
    assert.equal(inspectDb.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='player_deliveries'").get().n,0,
      'default server must not initialize the experimental player ledger');
    inspectDb.close();
    const office=layout.buildings.find(b=>b.kind==='office'&&b.enter)!;
    a.interiorKind='office';a.interior={};a.state.location={b:office.id};a.panel={type:'courierhr'};
    assert(a.hireCourier('yandostavka',[1,0,2]));await ack(a);
    a.panel=null;a.installApp('courier');await ack(a);
    assert(a.takeCourierOrder());await ack(a);
    let order={...a.state.courier.orders[0]};
    enterShop(a,order);a.pickupCourier(order.id);await ack(a);
    assert.equal(a.state.courier.orders[0].stage,'drop');
    assert.equal(storage.getItem(SAVE_KEY),soloBytes,'online never writes the solo slot');close(a);

    const b=world();await connect(b,'login');
    assert.equal(b.state.courier.company,'yandostavka');assert.equal(b.state.courier.orders[0].stage,'drop');
    order={...b.state.courier.orders[0]};const money=b.state.money;
    // The server commits the payout, but the connection dies before the client
    // sees account_saved. Reconnect must recognise the exact saved request ID.
    const afterCommit=b.net.ws, receive=afterCommit.onmessage;let lostAck=false;
    afterCommit.onmessage=(event:any)=>{
      const msg=JSON.parse(String(event.data));
      if(!lostAck && msg.type==='account_saved') {lostAck=true;afterCommit.terminate();return;}
      receive.call(afterCommit,event);
    };
    deliver(b,order);assert.equal(b.state.money,money+order.pay);
    await until('committed response is lost',()=>lostAck);
    await until('reconnect recovers committed payout',()=>!!(b.net.sessionReady&&b.net.accountSaved),20000);
    assert.equal(b.state.money,money+order.pay);assert.equal(b.state.courier.completed,1);
    assert(!b.state.courier.orders.some((x:any)=>x.id===order.id));
    close(b);
    const c=world();await connect(c,'login');
    assert.equal(c.state.money,money+order.pay);assert.equal(c.state.courier.orders.length,0);assert.equal(c.state.courier.completed,1);
    c.updateCourierCutscene(7);assert.equal(c.state.money,money+order.pay,'a confirmed payout cannot repeat on reload');
    assert.equal(storage.getItem(SAVE_KEY),soloBytes);

    // Queue a payout but hold its actual outgoing account_save. An admin cash
    // change reaches the server first, so the stale snapshot will be rejected.
    assert(c.takeCourierOrder());await ack(c);order={...c.state.courier.orders[0]};
    enterShop(c,order);c.pickupCourier(order.id);await ack(c);order={...c.state.courier.orders[0]};
    const socket=c.net.ws,send=socket.send.bind(socket);let held:any=null;
    socket.send=(raw:any,...args:any[])=>{const m=JSON.parse(String(raw));if(m.type==='account_save'&&held===null){held=raw;return;}return send(raw,...args);};
    // An unrelated snapshot still in flight is not proof of this payout.
    c.save();assert(held && !c.net.accountSaved);
    const beforeFlight=c.state.money;deliver(c,order);
    assert.equal(c.state.money,beforeFlight);assert(c.state.courier.orders.some((x:any)=>x.id===order.id));
    send(held);socket.send=send;await ack(c);
    held=null;
    socket.send=(raw:any,...args:any[])=>{const m=JSON.parse(String(raw));if(m.type==='account_save'&&held===null){held=raw;return;}return send(raw,...args);};
    deliver(c,order);assert(held && c.pendingCourierPayout);assert(!c.net.accountSaved);
    const response=await fetch(`http://127.0.0.1:${port}/admin/action`,{method:'POST',headers:{'content-type':'application/json','x-admin-token':token},body:JSON.stringify({action:'money_set_1m',name:'CourierTest'})});assert((await response.json() as any).ok);
    await until('admin restores unpaid order',()=>c.state.money===1_000_000 && !!c.state.courier.orders.find((x:any)=>x.id===order.id));
    send(held);await ack(c);socket.send=send;
    assert.equal(c.state.money,1_000_000);assert.equal(c.state.courier.completed,1);
    assert(c.state.courier.orders.some((x:any)=>x.id===order.id),'rejected payout returns the order');
    deliver(c,order);await ack(c);assert.equal(c.state.money,1_000_000+order.pay);
    // An admin override *after* acknowledgement changes cash, but must not
    // resurrect an order that the server already paid.
    assert(c.pendingCourierPayout,'game loop has not yet cleared the acknowledged transaction');
    const after=await fetch(`http://127.0.0.1:${port}/admin/action`,{method:'POST',headers:{'content-type':'application/json','x-admin-token':token},body:JSON.stringify({action:'money_set_1m',name:'CourierTest'})});assert((await after.json() as any).ok);
    await until('confirmed payout survives admin override',()=>c.state.money===1_000_000 && c.net.accountSaved);
    assert.equal(c.state.courier.orders.length,0);assert.equal(c.state.courier.completed,2);assert.equal(c.pendingCourierPayout,null);

    // Disconnect before a new payout has even reached the server. NetClient
    // must resend the same in-flight snapshot after reconnect, not pay twice.
    assert(c.takeCourierOrder());await ack(c);order={...c.state.courier.orders[0]};
    enterShop(c,order);c.pickupCourier(order.id);await ack(c);order={...c.state.courier.orders[0]};
    const beforeSend=c.net.ws,rawSend=beforeSend.send.bind(beforeSend);let dropped=false;
    beforeSend.send=(raw:any,...args:any[])=>{const m=JSON.parse(String(raw));if(m.type==='account_save'&&!dropped){dropped=true;return;}return rawSend(raw,...args);};
    deliver(c,order);assert(dropped && !c.net.accountSaved);beforeSend.terminate();
    await until('resend uncommitted payout after disconnect',()=>!!(c.net.sessionReady&&c.net.accountSaved&&c.net.ws!==beforeSend),20000);
    assert.equal(c.state.money,1_000_000+order.pay);assert.equal(c.state.courier.orders.length,0);assert.equal(c.state.courier.completed,3);close(c);
    const d=world();await connect(d,'login');assert.equal(d.state.money,1_000_000+order.pay);assert.equal(d.state.courier.orders.length,0);assert.equal(d.state.courier.completed,3);
    d.updateCourierCutscene(8);assert.equal(d.state.money,1_000_000+order.pay);
    assert.equal(storage.getItem(SAVE_KEY),soloBytes);assert.deepEqual(errors,[]);

    assert(d.takeCourierOrder());await ack(d);order={...d.state.courier.orders[0]};
    enterShop(d,order);d.pickupCourier(order.id);await ack(d);order={...d.state.courier.orders[0]};
    const beforeFault=d.state.money, completed=d.state.courier.completed;
    // Online payout also rejects a reward which cannot fit in server cash.
    d.state.money=BANK_MAX-order.pay+1;d.save();await ack(d);deliver(d,order);
    assert.equal(d.state.money,BANK_MAX-order.pay+1);assert(d.state.courier.orders.some((x:any)=>x.id===order.id));
    assert(d.net.accountSaved);d.state.money=beforeFault;d.save();await ack(d);
    // If the client cannot even serialise the snapshot, it must roll back,
    // rather than tell the player a payout was queued when nothing was sent.
    d.state.syntheticCycle=d.state;deliver(d,order);delete d.state.syntheticCycle;
    assert.equal(d.state.money,beforeFault);assert(d.state.courier.orders.some((x:any)=>x.id===order.id));
    assert(d.net.accountSaved && !d.pendingCourierPayout);assert(errors.pop()?.includes('подготовить сохранение'));

    // If queueing fails after an otherwise successful mirror write, neither
    // the world nor the online mirror may claim an unqueued payout. Test both
    // an explicit refusal and an exception, and preserve ordinary save()'s
    // historical local-write return value when a queue attempt returns false.
    const mirrorKey=onlineSaveKey(d.state.nick), realQueue=d.net.saveAccount;
    const beforeMirror=storage.getItem(mirrorKey);
    d.net.saveAccount=()=>false;
    deliver(d,order);
    assert.equal(d.state.money,beforeFault);assert(d.state.courier.orders.some((x:any)=>x.id===order.id));
    assert.equal(storage.getItem(mirrorKey),beforeMirror,'refused queue must not publish an unpaid result to the online mirror');
    assert(!d.pendingCourierPayout && d.net.accountSaved);
    d.state.gameTime+=1;
    assert.equal(d.save(),true,'ordinary online save still reports the local write result');
    const ordinaryMirror=storage.getItem(mirrorKey);assert.notEqual(ordinaryMirror,beforeMirror);
    d.net.saveAccount=()=>{throw Error('synthetic queue exception');};
    deliver(d,order);
    assert.equal(d.state.money,beforeFault);assert(d.state.courier.orders.some((x:any)=>x.id===order.id));
    assert.equal(storage.getItem(mirrorKey),ordinaryMirror,'queue exception must leave the mirror unchanged');
    assert(!d.pendingCourierPayout && d.net.accountSaved);
    d.net.saveAccount=realQueue;
    // Conversely, an unavailable mirror must not discard an online change
    // which the real account queue has accepted.
    const writeMirror=storage.setItem;
    storage.setItem=function(key:string,value:string){if(key===mirrorKey)throw Error('synthetic quota');return writeMirror.call(this,key,value);};
    assert(d.selectCourierOrder(order.id));await ack(d);
    assert.equal(storage.getItem(mirrorKey),ordinaryMirror,'online mirror is best effort');
    storage.setItem=writeMirror;

    // Abort a real SQLite account write. The server's existing fatal policy
    // exits on storage exceptions so a supervisor can restart it. Verify the
    // transaction rolled back, then restart against the same DB and allow the
    // client to resend its original unacknowledged request.
    const Database=require('better-sqlite3'), db=new Database(join(dir,'test.db'));
    const before=db.prepare('SELECT state_json,revision FROM accounts WHERE login_key=?').get('couriertest');
    const beforeCash=db.prepare('SELECT money FROM players WHERE name=?').get('CourierTest').money;
    db.exec("CREATE TRIGGER fail_courier_save BEFORE UPDATE OF state_json ON accounts BEGIN SELECT RAISE(ABORT,'synthetic storage failure'); END");db.close();
    const crashed=new Promise<number|null>(resolve=>proc.once('exit',resolve));
    deliver(d,order);assert(!d.net.accountSaved && d.pendingCourierPayout);
    assert.equal(await Promise.race([crashed,sleep(10000).then(()=>-1)]),1,'server exits after the forced SQLite write failure');
    const inspect=new Database(join(dir,'test.db'));
    assert.deepEqual(inspect.prepare('SELECT state_json,revision FROM accounts WHERE login_key=?').get('couriertest'),before,'account write rolled back');
    assert.equal(inspect.prepare('SELECT money FROM players WHERE name=?').get('CourierTest').money,beforeCash,'wallet write rolled back');
    inspect.exec('DROP TRIGGER fail_courier_save');inspect.close();
    proc=startServer();await started(proc);
    await until('restart and resend after SQLite failure',()=>!!(d.net.sessionReady&&d.net.accountSaved),25000);
    assert.equal(d.state.money,beforeFault+order.pay);assert.equal(d.state.courier.completed,completed+1);
    assert(!d.state.courier.orders.some((x:any)=>x.id===order.id));close(d);
    const e=world();await connect(e,'login');assert.equal(e.state.money,beforeFault+order.pay);
    assert.equal(e.state.courier.completed,completed+1);assert.equal(e.state.courier.orders.length,0);
    assert.equal(storage.getItem(SAVE_KEY),soloBytes);assert.deepEqual(errors,[]);
    console.log(`✓ ${published ? 'published 0.6.49' : 'current'} server: real local WebSocket + SQLite, interview, pickup, payout and reloads; solo save stays isolated`);
    console.log('✓ lost acknowledgements and disconnects before/after commit recover exactly one payout');
    console.log('✓ other in-flight saves and admin changes preserve correct payout state');
    console.log('✓ cash limit and client serialization failure retain the order; SQLite write failure rolls back and recovers after restart');
  } finally {
    for(const g of worlds){g.net?.close();g.player?.dispose();}
    for(const it of interiors)it.dispose();proc.kill('SIGTERM');await Promise.race([new Promise(r=>proc.once('exit',r)),sleep(2000)]);rmSync(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
