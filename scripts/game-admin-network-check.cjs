'use strict';
// Disposable real WebSocket server + SQLite. Nothing connects to production.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), os=require('node:os'), net=require('node:net');
const {spawn}=require('node:child_process'), WebSocket=require('ws'), Database=require('better-sqlite3');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const port=()=>new Promise((ok,fail)=>{const s=net.createServer();s.once('error',fail);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p));});});
async function until(label,fn,ms=9000){const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await delay(20);}throw Error('timeout: '+label);}
function client(p){
  const ws=new WebSocket(`ws://127.0.0.1:${p}`),messages=[];
  ws.on('message',raw=>{try{messages.push(JSON.parse(String(raw)));}catch{}});
  const wait=(fn,from=0,ms=8000)=>until('message',()=>messages.slice(from).find(fn),ms);
  return {ws,messages,wait,send:m=>ws.send(JSON.stringify(m))};
}
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'los-game-admin-')), server=path.join(dir,'server');
  fs.cpSync(path.join(process.cwd(),'server'),server,{recursive:true});fs.writeFileSync(path.join(server,'package.json'),'{"type":"commonjs"}');
  const p=await port(),dbPath=path.join(dir,'game.db'),clients=[];let proc,logs='',seq=0;
  const start=async adminId=>{
    logs='';const env={PATH:process.env.PATH,HOME:dir,NODE_PATH:path.join(process.cwd(),'node_modules'),PORT:String(p),HOST:'127.0.0.1',DB_FILE:dbPath,ADMIN_TOKEN:'local-test-admin-only',LOS_TEST_MODE:'1'};
    if(adminId!==undefined)env.LOS_GAME_ADMIN_PLAYER_ID=String(adminId);
    proc=spawn(process.execPath,[path.join(server,'server.js')],{cwd:dir,env});
    proc.stdout.on('data',d=>logs+=String(d));proc.stderr.on('data',d=>logs+=String(d));
    await until('server start',()=>{if(proc.exitCode!==null)throw Error(logs);return logs.includes('Los-Gorod server on');});
  };
  const stop=async()=>{for(const c of clients)if(c.ws.readyState!==WebSocket.CLOSED)c.ws.terminate();if(proc && proc.exitCode===null){const end=new Promise(r=>proc.once('exit',r));proc.kill();await end;}};
  const auth=async(name,mode='login')=>{
    const c=client(p);clients.push(c);await c.wait(m=>m.type==='hello');c.send({type:'login',name,mode,password:'local-password-123'});
    c.result=await c.wait(m=>m.type==='login_success'||m.type==='error');assert.equal(c.result.type,'login_success',JSON.stringify(c.result));return c;
  };
  const call=async(c,type,params={},requestId)=>{
    const id=requestId || 'game-admin-test-'+String(++seq).padStart(12,'0'),from=c.messages.length;
    c.send({type,requestId:id,...params});
    return c.wait(m=>(m.type==='game_admin_result'||m.type==='game_admin_watch_result')&&m.requestId===id,from);
  };
  const action=(c,action,fields={},id)=>call(c,'game_admin_action',{action,...fields},id);
  const state=(c)=>call(c,'game_admin_state');
  const watch=(c,targetId)=>call(c,'game_admin_watch',{targetId});
  const row=()=>{const d=new Database(dbPath,{readonly:true});try{return d.prepare('SELECT id,name,money,cash_epoch FROM players WHERE name=?').get('OtherPlayer');}finally{d.close();}};
  const sendPosition=(c,x,z,inside='')=>{
    c.send({type:'move',x,z,rot:0});
    c.send({type:'chat',text:'§LG'+JSON.stringify({x,y:0,z,a:0,s:0,v:'',c:'',seat:0,i:inside})});
  };
  try {
    await start();
    let kitty=await auth('Kitty_Kittys','register'), other=await auth('OtherPlayer','register');
    assert.equal(kitty.result.caps.gameAdmin,0);assert.equal(other.result.caps.gameAdmin,0);
    assert.equal((await state(kitty)).error,'forbidden');
    assert.equal((await action(other,'money_give',{playerId:other.result.player.id,amount:99,mode:'add',name:'Kitty_Kittys'})).error,'forbidden');
    await stop();await start(other.result.player.id);
    kitty=await auth('Kitty_Kittys');other=await auth('OtherPlayer');
    assert.equal(kitty.result.caps.gameAdmin,0,'wrong configured ID must not grant the named account');
    assert.equal(other.result.caps.gameAdmin,0,'matching ID but wrong original name is not sufficient');
    assert.equal((await state(other)).error,'forbidden');
    await stop();await start(kitty.result.player.id);
    kitty=await auth('Kitty_Kittys');other=await auth('OtherPlayer');
    const a=kitty.result.player.id,b=other.result.player.id;
    assert.equal(kitty.result.caps.gameAdmin,1);assert.equal(other.result.caps.gameAdmin,0);
    assert.equal((await state(other)).error,'forbidden');
    assert.equal((await watch(other,a)).error,'forbidden');
    assert.equal((await watch(other,null)).error,'forbidden');
    let listing=await state(kitty);assert(listing.ok && listing.players.some(x=>x.id===a) && listing.players.some(x=>x.id===b));assert(listing.items.some(x=>x.id==='bread'));
    // Changing the public nickname does not change privilege or stable account identity.
    kitty.send({type:'nickname_change',requestId:'nickname-admin-test-00001',nickname:'KittySunny',password:'local-password-123'});
    assert((await kitty.wait(m=>m.type==='nickname_result'&&m.requestId==='nickname-admin-test-00001')).ok);
    assert.equal((await state(kitty)).players.find(x=>x.id===a).name,'KittySunny');
    assert.equal((await action(kitty,'delete',{playerId:b})).error,'invalid','bulk/destructive Colab endpoints are not exposed');
    assert.equal((await action(kitty,'money_give',{playerId:b,amount:-1,mode:'add'})).error,'invalid');
    assert.equal((await action(kitty,'tp',{playerId:b,x:0,z:0})).error,'invalid','waypoint is self only');
    assert.equal((await action(kitty,'ban',{playerId:a})).ok,false,'self-ban blocked');
    const operation='money-operation-test-0000001',before=row(),from=other.messages.length;
    const ok=await action(kitty,'money_give',{playerId:b,amount:125,mode:'add'},operation);
    assert(ok.ok && ok.recorded,JSON.stringify(ok));
    const notification=await other.wait(m=>m.type==='adm'&&m.act==='money'&&m.money===before.money+125,from);
    assert.equal(notification.cashEpoch,before.cash_epoch+1);
    const replay=await action(kitty,'money_give',{playerId:b,amount:125,mode:'add'},operation);
    assert(replay.ok && replay.replay && replay.recorded);assert.equal(row().money,before.money+125);assert.equal(row().cash_epoch,before.cash_epoch+1);
    const reused=await action(kitty,'money_give',{playerId:b,amount:126,mode:'add'},operation);
    assert.equal(reused.error,'request_reused');assert.equal(reused.recorded,undefined,'a different request has no matching receipt');
    await delay(100);assert.equal(other.messages.slice(from).filter(m=>m.type==='adm'&&m.act==='money').length,1,'replay did not send a second mutation');
    // A forced receipt-write failure must roll back money AND emit no live packet.
    let db=new Database(dbPath);db.exec("CREATE TRIGGER fail_admin_receipt BEFORE INSERT ON game_admin_receipts BEGIN SELECT RAISE(ABORT,'injected failure'); END");db.close();
    const beforeFailed=row(),at=other.messages.length;
    const failed=await action(kitty,'money_give',{playerId:b,amount:15,mode:'add'});
    assert.equal(failed.error,'storage');assert.equal(failed.recorded,undefined);
    await delay(100);assert.deepEqual(row(),beforeFailed);assert(!other.messages.slice(at).some(m=>m.type==='adm'&&m.act==='money'));
    db=new Database(dbPath);db.exec('DROP TRIGGER fail_admin_receipt');db.close();
    // Reply lost and a new authenticated session: replay returns the persisted
    // receipt after reconnect; the increment is not applied twice.
    const lost='money-lost-reply-00000001';
    assert((await action(kitty,'money_give',{playerId:b,amount:77,mode:'add'},lost)).ok);
    const afterLost=row();kitty.ws.terminate();kitty=await auth('Kitty_Kittys');assert.equal(kitty.result.caps.gameAdmin,1);
    assert((await action(kitty,'money_give',{playerId:b,amount:77,mode:'add'},lost)).replay);
    assert.deepEqual(row(),afterLost);
    // Offline balance comes from the server row on the next authenticated login.
    other.ws.terminate();await until('other offline',async()=>!(await state(kitty)).players.find(x=>x.id===b).online);
    assert((await action(kitty,'money_give',{playerId:b,amount:0,mode:'set'})).ok);assert.equal(row().money,0);
    other=await auth('OtherPlayer');assert.equal(other.result.player.money,0);
    const healAt=other.messages.length;assert((await action(kitty,'player_heal',{playerId:b})).ok);
    await other.wait(m=>m.type==='adm'&&m.act==='heal',healAt);
    assert((await action(kitty,'item_give',{playerId:b,item:'bread',qty:2})).ok);
    assert.equal((await action(kitty,'item_give',{playerId:b,item:'nonsense',qty:2})).error,'invalid');
    assert((await action(kitty,'mute',{playerId:b,minutes:1,reason:'тест'})).ok);
    assert.equal((await state(kitty)).players.find(x=>x.id===b).muted,true);
    assert((await action(kitty,'unmute',{playerId:b})).ok);
    // Replacing a deleted account by a new row with the same login must not
    // redirect an old receipt or an old player-ID command to that new owner.
    let disposable=await auth('TempPlayer','register');const oldId=disposable.result.player.id,deletedOp='deleted-target-test-00001';
    assert((await action(kitty,'money_give',{playerId:oldId,amount:30,mode:'add'},deletedOp)).ok);
    disposable.ws.terminate();await until('temporary player offline',async()=>!(await state(kitty)).players.find(x=>x.id===oldId).online);
    db=new Database(dbPath);db.prepare('DELETE FROM players WHERE id=?').run(oldId);db.prepare('DELETE FROM accounts WHERE login_key=?').run('tempplayer');db.close();
    disposable=await auth('TempPlayer','register');const replacement=disposable.result.player.id;assert.notEqual(oldId,replacement);
    assert((await action(kitty,'money_give',{playerId:oldId,amount:30,mode:'add'},deletedOp)).replay);
    const missing=await action(kitty,'money_give',{playerId:oldId,amount:30,mode:'add'});assert(!missing.ok && missing.recorded);
    assert.equal((await state(kitty)).players.find(x=>x.id===replacement).money,20000);
    // Receipts also survive a full process restart on the same database.
    const preRestart=row();await stop();await start(a);kitty=await auth('Kitty_Kittys');other=await auth('OtherPlayer');
    const restarted=await action(kitty,'money_give',{playerId:b,amount:77,mode:'add'},lost);
    assert(restarted.replay && restarted.recorded);assert.deepEqual(row(),preRestart);
    console.log('✓ game admin: ID + original login, permissions, atomic rollback, deleted target, reconnect and restart replay');

    // Hide the observer from ONLY the watched player's stream, without sending
    // a watch status or moving the actual actor for anyone else.
    const third=await auth('ThirdPlayer','register'),c=third.result.player.id;
    sendPosition(kitty,100,200);sendPosition(other,101,200);sendPosition(third,103,200);
    kitty.send({type:'radio_update',radio:{kind:'vehicle',url:'https://soundcloud.com/testartist/testtrack',x:100,z:200,position:0,outside:1,inside:1,playing:true}});
    await delay(200);
    let radioAt=other.messages.length;other.send({type:'radio_list'});
    assert((await other.wait(m=>m.type==='radio_list',radioAt)).radios.some(r=>r.owner===a));
    const preVoice=kitty.messages.length;other.send({type:'voice_signal',to:a,signal:{kind:'hello',data:{test:'before'}}});
    await kitty.wait(m=>m.type==='voice_signal'&&m.from===b&&m.signal.data?.test==='before',preVoice);
    const bStart=other.messages.length,cStart=third.messages.length;
    assert((await watch(kitty,b)).ok);
    const fake=await other.wait(m=>m.type==='chat'&&m.id===a&&m.text.startsWith('§LG{'),bStart);
    const fakePos=JSON.parse(fake.text.slice(3));assert(Math.hypot(fakePos.x-101,fakePos.z-200)>700,'watched player receives only a distant decoy');
    const list=await other.wait(m=>m.type==='players_list'&&m.players.some(x=>x.id===a&&Math.hypot(x.x-101,x.z-200)>700),bStart);
    assert(list.players.some(x=>x.id===a),'observer remains in list, avoiding a fake logout notification');
    sendPosition(kitty,100,200);
    const seenThird=await third.wait(m=>m.type==='chat'&&m.id===a&&m.text.startsWith('§LG{'),cStart);
    assert.equal(JSON.parse(seenThird.text.slice(3)).x,100,'other players still see the stationary actor');
    await delay(100);
    assert(!other.messages.slice(bStart).some(m=>m.type==='game_admin_watch_result'||m.type==='chat'&&m.id===a&&m.text.startsWith('§LG{')&&JSON.parse(m.text.slice(3)).x===100));
    // The target receives neither other actor protocol/events nor its radio and
    // signaling during the lease; another nearby player continues normally.
    const ba=other.messages.length,aa=kitty.messages.length,ca=third.messages.length;
    kitty.send({type:'chat',text:'§LGE'+JSON.stringify({e:'shot',o:[100,0,200],p:[101,0,200],i:''})});
    kitty.send({type:'chat',text:'ordinary observer message'});
    kitty.send({type:'voice_signal',to:b,signal:{kind:'hello',data:{test:'blocked-to-target'}}});
    other.send({type:'voice_signal',to:a,signal:{kind:'hello',data:{test:'blocked-from-target'}}});
    kitty.send({type:'voice_signal',to:c,signal:{kind:'hello',data:{test:'third-still-works'}}});
    await third.wait(m=>m.type==='voice_signal'&&m.from===a&&m.signal.data?.test==='third-still-works',ca);
    await third.wait(m=>m.type==='chat'&&m.id===a&&m.text==='ordinary observer message',ca);
    await delay(550);radioAt=other.messages.length;other.send({type:'radio_list'});
    assert(!(await other.wait(m=>m.type==='radio_list',radioAt)).radios.some(r=>r.owner===a));
    assert(!other.messages.slice(ba).some(m=>m.type==='voice_signal'&&m.from===a || m.type==='chat'&&m.id===a&&!m.text.startsWith('§LG{')));
    assert(!kitty.messages.slice(aa).some(m=>m.type==='voice_signal'&&m.from===b));
    // A delayed watch release or a custom client may still emit an already
    // spent legacy gift. Do not suppress it; the targeted packet contains no
    // observation status or position and is never forwarded to a third party.
    const giftOther=other.messages.length,giftThird=third.messages.length;
    for(const payload of [{k:'money',v:12,n:0,nick:'OtherPlayer'},{k:'item',v:'bread',n:2,nick:'otherplayer'}])
      kitty.send({type:'chat',text:'§LGT'+JSON.stringify(payload)});
    await until('both legacy gifts during watch',()=>other.messages.slice(giftOther).filter(m=>m.type==='chat'&&m.text.startsWith('§LGT')).length===2);
    const watchedGifts=other.messages.slice(giftOther).filter(m=>m.type==='chat'&&m.text.startsWith('§LGT'));
    assert.deepEqual(watchedGifts.map(m=>{const p=JSON.parse(m.text.slice(4));return [m.id,p.k,p.v,p.n,p.nick];}),
      [[a,'money',12,0,'OtherPlayer'],[a,'item','bread',2,'OtherPlayer']]);
    await delay(100);
    assert(!third.messages.slice(giftThird).some(m=>m.type==='chat'&&m.text.startsWith('§LGT')));
    assert(!other.messages.slice(giftOther).some(m=>m.type==='game_admin_watch_result'||m.type==='game_admin_watch_expired'));
    radioAt=third.messages.length;third.send({type:'radio_list'});
    assert((await third.wait(m=>m.type==='radio_list',radioAt)).radios.some(r=>r.owner===a));
    // Switching the target restores the former viewer and masks only the new one.
    sendPosition(kitty,100,200);sendPosition(other,101,200);sendPosition(third,103,200);await delay(100);
    const oldViewer=other.messages.length,newViewer=third.messages.length;assert((await watch(kitty,c)).ok);sendPosition(kitty,100,200);
    await other.wait(m=>m.type==='chat'&&m.id===a&&m.text.startsWith('§LG{')&&JSON.parse(m.text.slice(3)).x===100,oldViewer);
    const newFake=await third.wait(m=>m.type==='chat'&&m.id===a&&m.text.startsWith('§LG{'),newViewer);
    assert(Math.hypot(JSON.parse(newFake.text.slice(3)).x-103,JSON.parse(newFake.text.slice(3)).z-200)>700);
    assert((await watch(kitty,null)).ok);
    const restored=other.messages.length;sendPosition(kitty,100,200);
    const back=await other.wait(m=>m.type==='chat'&&m.id===a&&m.text.startsWith('§LG{')&&JSON.parse(m.text.slice(3)).x===100,restored);
    assert(back);
    // Interior target is refused and an existing watch is cleared on renewal.
    sendPosition(other,101,200);sendPosition(kitty,100,200);await delay(100);assert((await watch(kitty,b)).ok);
    sendPosition(other,101,200,'123::');await delay(100);assert.equal((await watch(kitty,b)).error,'not_available');
    const restored2=other.messages.length;sendPosition(kitty,100,200);
    await other.wait(m=>m.type==='chat'&&m.id===a&&m.text.startsWith('§LG{')&&JSON.parse(m.text.slice(3)).x===100,restored2);
    // A replacement session has no fresh position; renewal revokes the old
    // lease rather than trusting the previous socket's position.
    sendPosition(other,101,200);sendPosition(kitty,100,200);await delay(100);assert((await watch(kitty,b)).ok);
    const oldOther=other;other=await auth('OtherPlayer');
    assert.equal((await watch(kitty,b)).error,'not_available');
    await until('old target socket closes',()=>oldOther.ws.readyState===WebSocket.CLOSED);
    const newSession=other.messages.length;sendPosition(kitty,100,200);
    await other.wait(m=>m.type==='chat'&&m.id===a&&m.text.startsWith('§LG{')&&JSON.parse(m.text.slice(3)).x===100,newSession);
    // No renewal: a real ten-second timer expires the lease, restoring state.
    sendPosition(other,101,200);sendPosition(kitty,100,200);await delay(100);
    const beforeExpiry=kitty.messages.length,targetExpiry=other.messages.length;assert((await watch(kitty,b)).ok);
    await kitty.wait(m=>m.type==='game_admin_watch_expired',beforeExpiry,13000);
    assert(!other.messages.slice(targetExpiry).some(m=>m.type==='game_admin_watch_expired'||m.type==='game_admin_watch_result'));
    const afterExpiry=other.messages.length;sendPosition(kitty,100,200);
    await other.wait(m=>m.type==='chat'&&m.id===a&&m.text.startsWith('§LG{')&&JSON.parse(m.text.slice(3)).x===100,afterExpiry);
    console.log('✓ observation relay: masking, voice/radio, target switch, session replacement, indoor revocation and real lease expiry');
  } finally {await stop();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
