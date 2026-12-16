'use strict';
// Real isolated WebSocket server and SQLite: rename only the public name,
// preserve stable ownership and forbid other accounts taking historic names.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {spawn}=require('node:child_process'),WebSocket=require('ws'),Database=require('better-sqlite3');
const port=()=>new Promise((ok,fail)=>{const s=net.createServer();s.once('error',fail);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p));});});
function client(p){
  const ws=new WebSocket(`ws://127.0.0.1:${p}`),messages=[];
  ws.on('message',raw=>{try{messages.push(JSON.parse(String(raw)));}catch{}});
  const wait=(fn,from=0)=>new Promise((ok,fail)=>{
    const check=()=>{const m=messages.slice(from).find(fn);if(m){clearTimeout(timer);ws.off('message',check);ok(m);}};
    const timer=setTimeout(()=>{ws.off('message',check);fail(Error('message timeout'));},8000);
    ws.on('message',check);check();
  });
  return {ws,messages,wait,send:m=>ws.send(JSON.stringify(m))};
}
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'los-nickname-')),server=path.join(dir,'server');
  fs.cpSync(path.join(process.cwd(),'server'),server,{recursive:true});fs.writeFileSync(path.join(server,'package.json'),'{"type":"commonjs"}');
  const p=await port(),dbPath=path.join(dir,'game.db'),clients=[];let proc,logs='',seq=0;
  const start=async()=>{
    proc=spawn(process.execPath,[path.join(server,'server.js')],{cwd:dir,env:{PATH:process.env.PATH,HOME:dir,NODE_PATH:path.join(process.cwd(),'node_modules'),
      PORT:String(p),HOST:'127.0.0.1',DB_FILE:dbPath,ADMIN_TOKEN:'local-test-admin-only',LOS_TEST_MODE:'1'}});
    proc.stdout.on('data',d=>logs+=String(d));proc.stderr.on('data',d=>logs+=String(d));
    const deadline=Date.now()+10000;while(!logs.includes('Los-Gorod server on')){if(Date.now()>deadline||proc.exitCode!==null)throw Error(logs);await new Promise(r=>setTimeout(r,20));}
  };
  const stop=async()=>{if(proc && proc.exitCode===null){const end=new Promise(r=>proc.once('exit',r));proc.kill();await end;}};
  const auth=async(name,mode='register',password='local-password-123')=>{
    const c=client(p);clients.push(c);await c.wait(m=>m.type==='hello');c.send({type:'login',name,mode,password});
    c.result=await c.wait(m=>m.type==='login_success'||m.type==='error');return c;
  };
  const rename=async(c,name,password='local-password-123')=>{
    const requestId='nickname-test-'+(++seq),from=c.messages.length;
    c.send({type:'nickname_change',requestId,nickname:name,password});
    return c.wait(m=>m.type==='nickname_result'&&m.requestId===requestId,from);
  };
  try {
    await start();
    const alice=await auth('AliceOriginal'),bob=await auth('BobOriginal');
    assert.equal(alice.result.type,'login_success');assert.equal(alice.result.caps.nickname,1);assert.equal(bob.result.type,'login_success');
    assert.equal((await rename(alice,'AliceSky','wrong-password')).error,'credentials');
    assert.equal((await rename(alice,'BobOriginal')).error,'taken');
    assert.equal((await rename(alice,'AliceSky')).nickname,'AliceSky');
    let startAt=bob.messages.length;
    alice.send({type:'chat',text:'hello from alice'});
    const chat=await bob.wait(m=>m.type==='chat'&&m.text==='hello from alice',startAt);
    assert.equal(chat.name,'AliceSky');
    startAt=bob.messages.length;
    alice.send({type:'chat',text:'§LG'+JSON.stringify({x:1,y:0,z:2,i:'',v:'',n:'Kitty_Kittys'})});
    const remote=await bob.wait(m=>m.type==='chat'&&m.id===alice.result.player.id&&m.text.startsWith('§LG{'),startAt);
    assert.equal(JSON.parse(remote.text.slice(3)).n,'AliceSky','relay ignores the nickname supplied by the client');
    // Billboards retain the canonical owner internally but show the new name.
    alice.send({type:'ad',id:'city1',text:'Тёплые котята',tag:'fun'});
    assert((await alice.wait(m=>m.type==='ad_result'&&m.id==='city1')).ok);
    assert.equal((await rename(alice,'AliceMoon')).nickname,'AliceMoon');
    // The legacy gift protocol addresses a name and has no acknowledgement.
    // Both current and reserved previous names must resolve to Alice's actual
    // login only on Alice's socket, never broadcast it to third parties.
    const observer=await auth('CarolObserver');assert.equal(observer.result.type,'login_success');
    const observerAt=observer.messages.length;
    for(const target of ['AliceSky','AliceMoon','aliceoriginal']) {
      const at=alice.messages.length;
      bob.send({type:'chat',text:'§LGT'+JSON.stringify({k:'money',v:12,n:0,nick:target})});
      const delivered=await alice.wait(m=>m.type==='chat'&&m.text.startsWith('§LGT'),at);
      assert.equal(JSON.parse(delivered.text.slice(4)).nick,'AliceOriginal');
    }
    await new Promise(r=>setTimeout(r,100));
    assert(!observer.messages.slice(observerAt).some(m=>m.type==='chat'&&m.text.startsWith('§LGT')),'gift or canonical login leaked to another client');
    startAt=alice.messages.length;alice.send({type:'ads'});
    assert.equal((await alice.wait(m=>m.type==='ads'&&m.ads?.city1, startAt)).ads.city1.who,'AliceMoon');
    startAt=alice.messages.length;alice.send({type:'ad_drop',id:'city1'});
    assert((await alice.wait(m=>m.type==='ad_result'&&m.id==='city1'&&m.drop,startAt)).ok);
    assert.equal((await rename(bob,'AliceSky')).error,'taken','historic alias cannot be reassigned');
    const thief=await auth('AliceSky');assert.equal(thief.result.type,'error');thief.ws.close();
    const aliasLogin=await auth('AliceMoon','login');assert.equal(aliasLogin.result.type,'error','display nickname is not the login');aliasLogin.ws.close();
    // A transfer to the historic nickname resolves to Alice, never a new owner.
    for(const c of [alice,bob]){
      c.send({type:'account_save',state:{money:20000,inventory:{bread:3},vehicles:[],properties:[],kiosks:[]},revision:0,saveId:'initial-save-'+c.result.player.id+'-000000'});
      assert((await c.wait(m=>m.type==='account_saved'&&m.ok)).ok);
    }
    let db=new Database(dbPath);db.prepare('INSERT INTO bank_balances(login_key,balance) VALUES (?,?)').run('boboriginal',100);db.close();
    startAt=bob.messages.length;
    const request={requestId:'nickname-bank-transfer-0001',revision:1,cashEpoch:0,action:'transfer',amount:25,recipient:'AliceSky'};
    bob.send({type:'bank_operation',request});
    assert((await bob.wait(m=>m.type==='bank_result'&&m.requestId===request.requestId,startAt)).ok);
    db=new Database(dbPath);assert.equal(db.prepare('SELECT balance FROM bank_balances WHERE login_key=?').get('aliceoriginal').balance,25);
    assert.equal(db.prepare('SELECT balance FROM bank_balances WHERE login_key=?').get('boboriginal').balance,75);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM account_revisions WHERE login_key=?').get('aliceoriginal').n,1);db.close();
    alice.ws.close();bob.ws.close();await stop();logs='';await start();
    const back=await auth('AliceOriginal','login');assert.equal(back.result.type,'login_success');
    assert.equal(back.result.player.id,alice.result.player.id);assert.equal(back.result.player.name,'AliceMoon');
    assert.deepEqual(back.result.accountState.inventory,{bread:3});
    back.send({type:'bank_get'});assert.equal((await back.wait(m=>m.type==='bank_balance'&&m.ok)).balance,25);
    const after=await auth('AliceSky');assert.equal(after.result.type,'error');
    console.log('✓ nickname: authenticated rename, stable login and progress, reservation, spoof protection, ads, bank transfer and restart');
  } finally {for(const c of clients)try{c.ws.terminate();}catch{} await stop();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
