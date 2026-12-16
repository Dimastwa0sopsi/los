'use strict';
// Real server, disposable SQLite, no production data or external connections.
const assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path'), net=require('node:net');
const {spawn}=require('node:child_process'), WebSocket=require('ws'), Database=require('better-sqlite3');
(async()=>{
 const root=process.cwd(), dir=fs.mkdtempSync(path.join(os.tmpdir(),'los-orphan-')), server=path.join(dir,'server'), dbpath=path.join(dir,'game.db');
 fs.cpSync(path.join(root,'server'),server,{recursive:true}); fs.writeFileSync(path.join(server,'package.json'),'{"type":"commonjs"}');
 const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
 let proc, logs=''; const clients=[];
 const wait=async(fn)=>{const end=Date.now()+10000;while(Date.now()<end){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('timeout');};
 async function start(){logs='';proc=spawn(process.execPath,[path.join(server,'server.js')],{cwd:server,env:{PATH:process.env.PATH,HOME:dir,NODE_PATH:path.join(root,'node_modules'),HOST:'127.0.0.1',PORT:String(port),DB_FILE:dbpath,ADMIN_TOKEN:'local-only'}});proc.stdout.on('data',d=>logs+=d);proc.stderr.on('data',d=>logs+=d);await wait(()=>logs.includes('Los-Gorod server on')||proc.exitCode!==null);assert.equal(proc.exitCode,null,logs);}
 async function stop(){if(proc&&proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill('SIGTERM');await done;}}
 async function auth(name,mode){const ws=new WebSocket(`ws://127.0.0.1:${port}`), all=[];clients.push(ws);ws.on('message',raw=>all.push(JSON.parse(String(raw))));await wait(()=>all.some(x=>x.type==='hello'));ws.send(JSON.stringify({type:'login',name,mode,gender:'m',password:'local-test-password'}));await wait(()=>all.some(x=>x.type==='login_success'||x.type==='error'));return {ws,all,result:all.find(x=>x.type==='login_success'||x.type==='error')};}
 try{
  await start();const original=await auth('SavedPlayer','register');assert.equal(original.result.type,'login_success');
  original.ws.send(JSON.stringify({type:'account_save',revision:0,saveId:'saved-player-request-00001',state:{money:987654,inventory:{water:2}}}));
  await wait(()=>original.all.some(x=>x.type==='account_saved'));assert(original.all.find(x=>x.type==='account_saved').ok);original.ws.close();await stop();
  let db=new Database(dbpath);const before=db.prepare('SELECT * FROM accounts WHERE login_key=?').get('savedplayer');db.prepare('DELETE FROM players WHERE name=?').run('SavedPlayer');db.close();
  await start();const orphan=await auth('SavedPlayer','login');assert.equal(orphan.result.type,'error');assert.equal(orphan.result.code,'player_recovery');assert.match(orphan.result.text,/восстановлен/);orphan.ws.close();
  db=new Database(dbpath);assert.deepEqual(db.prepare('SELECT * FROM accounts WHERE login_key=?').get('savedplayer'),before,'saved account is unchanged');assert.equal(db.prepare('SELECT COUNT(*) AS n FROM players WHERE name=?').get('SavedPlayer').n,0,'no default player');db.close();
  const fresh=await auth('NewPlayer','register');assert.equal(fresh.result.type,'login_success');assert.equal(fresh.result.player.money,20000);fresh.ws.close();
  assert.equal(proc.exitCode,null,'server remains running');console.log('✓ missing player: login fails closed, snapshot untouched; new accounts still work');
 } finally {for(const c of clients)c.terminate();await stop();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
