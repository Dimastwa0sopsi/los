'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process'),WebSocket=require('ws');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'los-notices-net-'));
fs.cpSync(path.join(process.cwd(),'server'),dir,{recursive:true});fs.writeFileSync(path.join(dir,'package.json'),'{"type":"commonjs"}');
const port=23000+Math.floor(Math.random()*20000),clients=[];
const proc=spawn(process.execPath,[path.join(dir,'server.js')],{env:{...process.env,NODE_PATH:[path.join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(path.delimiter),PORT:String(port),DB_FILE:path.join(dir,'db.sqlite'),ADMIN_TOKEN:'notice-network-test'}});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function client(){
 const ws=new WebSocket(`ws://127.0.0.1:${port}`),queue=[],waiters=[];clients.push(ws);
 ws.on('message',raw=>{const msg=JSON.parse(String(raw)),i=waiters.findIndex(w=>w.type===msg.type);if(i>=0)waiters.splice(i,1)[0].resolve(msg);else queue.push(msg);});
 const next=type=>new Promise((resolve,reject)=>{const i=queue.findIndex(m=>m.type===type);if(i>=0)return resolve(queue.splice(i,1)[0]);const w={type,resolve};waiters.push(w);setTimeout(()=>{const j=waiters.indexOf(w);if(j>=0){waiters.splice(j,1);reject(Error('timeout '+type));}},6000).unref();});
 return {ws,queue,next,send:m=>ws.send(JSON.stringify(m))};
}
async function login(name,mode){const c=client();await c.next('hello');c.send({type:'login',name,mode,password:'notice-test-password'});const joined=await c.next('login_success');assert.equal(joined.caps.notices,1);assert.equal(joined.caps.noticeIds,1);return c;}
async function main(){
 try{
  await new Promise((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);proc.stdout.on('data',d=>{logs+=d;if(logs.includes('Los-Gorod server on')){clearTimeout(timer);resolve();}});proc.stderr.on('data',d=>logs+=d);proc.once('exit',code=>{clearTimeout(timer);reject(Error('server exited '+code+': '+logs));});});
  const a=await login('NoticeAlice','register'),b=await login('NoticeBob','register'),c=await login('NoticeCara','register');
  a.send({type:'notice_list',board:'b:17'});b.send({type:'notice_list',board:'b:17'});c.send({type:'notice_list',board:'b:18'});
  for(const v of [a,b,c])assert.deepEqual((await v.next('notice_list')).notices,[]);
  a.send({type:'notice_post',board:'b:17',text:'Привет соседям',requestId:'notice-first'});const first=await a.next('notice_result');assert(first.ok);assert.equal(first.requestId,'notice-first');
  a.send({type:'notice_post',board:'b:17',text:'Слишком быстро',requestId:'notice-second'});const slow=await a.next('notice_result');assert.equal(slow.error,'slow');assert.equal(slow.requestId,'notice-second');
  const own=await a.next('notice_list'),other=await b.next('notice_list');assert.deepEqual(own.notices,other.notices);assert.equal(other.notices[0].who,'NoticeAlice');
  await delay(150);assert(!c.queue.some(m=>m.type==='notice_list'),'other building receives no broadcast');
  a.ws.close();const a2=await login('NoticeAlice','login');
  a2.send({type:'notice_post',board:'b:18',text:'Ещё объявление'});assert.equal((await a2.next('notice_result')).error,'cooldown');
  b.send({type:'notice_post',board:'b:18',text:'Привет жителям'});const legacy=await b.next('notice_result');assert(legacy.ok);assert.equal(legacy.requestId,undefined);assert.equal((await c.next('notice_list')).notices[0].text,'Привет жителям');
  console.log('✓ notice WebSockets: shared updates, isolation, correlated replies, legacy client and reconnect cooldown');
 }finally{clients.forEach(ws=>ws.close());proc.kill();await new Promise(resolve=>{if(proc.exitCode!==null)resolve();else proc.once('exit',resolve)});fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
