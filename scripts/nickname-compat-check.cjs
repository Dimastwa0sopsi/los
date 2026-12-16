'use strict';
// Real released 0.6.50 NetClient and server from Git, mixed with the current
// code over disposable WebSockets/SQLite. Requires the pinned commit in the
// checkout (CI uses fetch-depth: 0). It does not contact a deployed server.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {execFileSync,spawn}=require('node:child_process');
const {buildSync}=require('esbuild');
const WebSocket=require('ws');
const root=process.cwd(), released='3329de8b0c0fa692a8472b2c2c5d7ebbc61c260e';
globalThis.window=globalThis;globalThis.WebSocket=WebSocket;
class Store {
  constructor(){this.data=new Map();}
  get length(){return this.data.size;}
  key(i){return [...this.data.keys()][i]??null;}
  getItem(k){return this.data.get(k)??null;}
  setItem(k,v){this.data.set(k,String(v));}
  removeItem(k){this.data.delete(k);}
}
globalThis.localStorage=new Store();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await sleep(20);}throw Error('timeout: '+label);}
const freePort=()=>new Promise((ok,fail)=>{const s=net.createServer();s.once('error',fail);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p));});});
const bundle=(entry,out)=>buildSync({entryPoints:[entry],bundle:true,platform:'node',format:'cjs',outfile:out,logLevel:'silent',
  nodePaths:[path.join(root,'node_modules')],loader:{'.png':'empty','.jpg':'empty','.md':'text'},define:{'import.meta.env':'{}'}});

(async()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'los-nickname-compat-')),clients=[];
  let proc=null,logs='';
  const closeClients=()=>{for(const c of clients.splice(0))c.close();};
  const stop=async()=>{closeClients();if(proc && proc.exitCode===null){const exited=new Promise(r=>proc.once('exit',r));proc.kill();await exited;}proc=null;};
  try {
    const old=path.join(tmp,'released');fs.mkdirSync(old);
    const archive=execFileSync('git',['archive',released,'server','src/game'],{cwd:root,maxBuffer:32*1024*1024});
    execFileSync('tar',['-xf','-','-C',old],{input:archive});
    const oldClient=path.join(tmp,'old-client.cjs'),newClient=path.join(tmp,'new-client.cjs');
    bundle(path.join(old,'src/game/net.ts'),oldClient);bundle(path.join(root,'src/game/net.ts'),newClient);
    const Old=require(oldClient).NetClient,New=require(newClient).NetClient;
    const currentServer=path.join(tmp,'current-server');fs.cpSync(path.join(root,'server'),currentServer,{recursive:true});
    const oldServer=path.join(old,'server');
    for(const folder of [currentServer,oldServer])fs.writeFileSync(path.join(folder,'package.json'),'{"type":"commonjs"}');
    const port=await freePort(),url=`ws://127.0.0.1:${port}`;
    const start=async(folder,db)=>{
      logs='';proc=spawn(process.execPath,[path.join(folder,'server.js')],{cwd:tmp,env:{PATH:process.env.PATH,HOME:tmp,
        NODE_PATH:path.join(root,'node_modules'),PORT:String(port),HOST:'127.0.0.1',DB_FILE:path.join(tmp,db),ADMIN_TOKEN:'local-compat-test'}});
      proc.stdout.on('data',d=>logs+=String(d));proc.stderr.on('data',d=>logs+=String(d));
      await until('server startup',()=>{if(proc.exitCode!==null)throw Error(logs);return logs.includes('Los-Gorod server on');});
    };
    const connect=async(Client,name,mode)=>{
      const c=new Client(name,'m',url,{mode,password:'local-compat-password'});clients.push(c);let error='';c.onError=e=>error=e;c.connect();
      await until('login '+name,()=>{if(error)throw Error(name+': '+error);return c.sessionReady;});return c;
    };
    await start(currentServer,'current.db');
    const rename=await connect(New,'TargetUser','register');
    assert((await rename.nicknameAction('change',{nickname:'TargetSky',password:'local-compat-password'})).ok);
    assert((await rename.nicknameAction('change',{nickname:'TargetMoon',password:'local-compat-password'})).ok);
    rename.close();
    // Deliberately use a different login spelling: the actual released client
    // compares the raw login string, not the display name or normalised key.
    const legacyTarget=await connect(Old,'tArGeTuSeR','login'),sender=await connect(New,'SenderUser','register');
    const oldGifts=[];legacyTarget.onGift=(_from,g)=>oldGifts.push(g);
    for(const [i,target] of ['TargetSky','TargetMoon','TARGETUSER'].entries()){
      sender.sendGift('money',i+1,0,target);await until('old recipient '+target,()=>oldGifts.length===i+1);
    }
    assert.deepEqual(oldGifts.map(g=>g.v),[1,2,3]);assert(oldGifts.every(g=>g.nick==='tArGeTuSeR'));
    const newTarget=await connect(New,'NewReceiver','register');
    assert((await newTarget.nicknameAction('change',{nickname:'NewPublic',password:'local-compat-password'})).ok);
    const legacySender=await connect(Old,'OldSender','register'),newGifts=[];
    newTarget.onGift=(_from,g)=>newGifts.push(g);
    await until('released sender sees new nickname',()=>!!legacySender.findByNick('NewPublic'));
    legacySender.sendGift('item','bread',2,legacySender.findByNick('NewPublic').nick);
    await until('new recipient',()=>newGifts.length===1);assert.equal(newGifts[0].v,'bread');assert.equal(newGifts[0].n,2);
    console.log('✓ current server: released↔current clients route gifts via current, historic and original names');
    await stop();

    // A new page can run while Colab still has the released server. New-only
    // features remain disabled and ordinary login/gifts still work.
    await start(oldServer,'released.db');
    const page=await connect(New,'NewOnOld','register'),peer=await connect(Old,'LegacyPeer','register');
    assert.equal(page.nicknameSupported,false);assert.equal(page.gameAdmin,false);
    assert.equal((await page.nicknameAction('get')).error,'unavailable');
    const a=[],b=[];page.onGift=(_from,g)=>a.push(g);peer.onGift=(_from,g)=>b.push(g);
    peer.sendGift('money',11,0,'NewOnOld');await until('released to current client',()=>a.length===1);
    page.sendGift('item','bread',3,'LegacyPeer');await until('current to released client',()=>b.length===1);
    assert.equal(a[0].v,11);assert.equal(b[0].v,'bread');assert.equal(b[0].n,3);
    console.log('✓ released server: current client disables new features and exchanges ordinary gifts');
  } finally {await stop();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
