import './domstub';
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { Collision } from '../src/game/collision';
import { RNG } from '../src/game/config';
import { Game } from '../src/game/game';
import { NetClient, type RemoteState } from '../src/game/net';
import { PedSystem, pedestrianObstacle, randomLook, type PedestrianContext } from '../src/game/npc';
import { generateLayout } from '../src/game/worldgen';
import { MemoryStorage } from './memory-storage';

const WS=require('ws');
(globalThis as any).WebSocket=WS;
(globalThis as any).window=globalThis;
(globalThis as any).localStorage=new MemoryStorage();
const unusedPort=()=>new Promise<number>((resolve,reject)=>{
  const socket=createServer();socket.once('error',reject);
  socket.listen(0,'127.0.0.1',()=>{const a=socket.address();if(!a || typeof a==='string')return reject(Error('no port'));socket.close(()=>resolve(a.port));});
});
const login=(c:NetClient)=>new Promise<void>((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('login timeout')),10000);
  c.onLogin=()=>{clearTimeout(timer);resolve();};c.connect();
});
const waitPlayers=(c:NetClient,predicate:()=>boolean)=>new Promise<void>((resolve,reject)=>{
  const timer=setTimeout(()=>{c.onChange=null;reject(Error('player list timeout'));},10000);
  const check=()=>{if(predicate()){clearTimeout(timer);c.onChange=null;resolve();}};
  c.onChange=check;check();
});
const waitState=(c:NetClient,id:number,predicate:(state:RemoteState)=>boolean)=>new Promise<void>((resolve,reject)=>{
  const ws=c.ws as any;
  const cleanup=()=>{clearTimeout(timer);ws.off('message',onMessage);};
  const check=()=>{const state=c.players.get(id)?.st;if(state && predicate(state)){cleanup();resolve();}};
  const onMessage=()=>setImmediate(check);
  const timer=setTimeout(()=>{cleanup();reject(Error('state relay timeout'));},10000);
  ws.on('message',onMessage);check();
});
const receive=(c:NetClient,s:PedSystem)=>new Promise<{from:number;list:number[][]}>((resolve,reject)=>{
  const timer=setTimeout(()=>{c.onPeds=null;reject(Error('pedestrian relay timeout'));},10000);
  c.onPeds=(from,list)=>{clearTimeout(timer);c.onPeds=null;s.applySnapshot(from,list);resolve({from,list});};
});
const state=(x:number,z:number):RemoteState=>({x,y:0,z,a:0,s:0,v:'',c:'',seat:0,i:'',hp:100});

async function main() {
  const dir=mkdtempSync(join(tmpdir(),'los-beach-handover-relay-')),serverDir=join(dir,'server');
  cpSync(join(process.cwd(),'server'),serverDir,{recursive:true});
  writeFileSync(join(serverDir,'package.json'),'{"type":"commonjs"}');
  const port=await unusedPort();
  const env={...process.env,NODE_PATH:[join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(delimiter),
    PORT:String(port),DB_FILE:join(dir,'game.db'),ADMIN_TOKEN:'isolated-test',LOS_TEST_MODE:'1',
    GH_TOKEN:'',PUBLIC_URL:'',LOS_TEST_PUBLIC_URL_FILE:'',GAME_SITE:'http://127.0.0.1/play'};
  const proc=spawn(process.execPath,[join(serverDir,'server.js')],{cwd:dir,env});
  let a:NetClient|undefined,b:NetClient|undefined,c:NetClient|undefined;
  const systems:PedSystem[]=[];
  try {
    await new Promise<void>((resolve,reject)=>{
      let log='';const timer=setTimeout(()=>reject(Error('server startup timeout: '+log)),12000);
      const data=(d:Buffer)=>{log+=d.toString();if(log.includes('Los-Gorod server on')){clearTimeout(timer);resolve();}};
      proc.stdout.on('data',data);proc.stderr.on('data',data);
      proc.once('exit',code=>{clearTimeout(timer);reject(Error('test server exited '+code+': '+log));});
    });
    const url=`ws://127.0.0.1:${port}`;
    a=new NetClient('RaceHost','m',url,{mode:'register',password:'isolated-password-123'});
    b=new NetClient('RaceGuest','f',url,{mode:'register',password:'isolated-password-456'});
    c=new NetClient('RaceViewer','m',url,{mode:'register',password:'isolated-password-789'});
    await login(a);await login(b);await login(c);
    const clients=[a,b,c];
    await Promise.all(clients.map(client=>waitPlayers(client,()=>client.others().length===2)));
    const aid=a.id!,bid=b.id!,cid=c.id!;assert(aid<bid && bid<cid);
    const point={x:-162,z:480},L=generateLayout(),col=new Collision(L.colliders);
    const create=(seed:number,cities:number)=>{
      const s=new PedSystem(L);(s as any).beachRandom=new RNG(seed);s.init(cities,0,0);
      const p=s.peds.find(q=>q.kind==='beach' && q.spot===1)!;
      for(const q of [...s.peds])if(q!==p)s.removePed(q);
      Object.assign(p,{x:point.x,z:point.z,homeX:point.x,homeZ:point.z,state:'stand',speed:1.4});
      systems.push(s);return {s,p};
    };
    const host=create(101,0),guest=create(202,30),viewer=new PedSystem(L);systems.push(viewer);
    Object.assign(guest.p,{seed:43210});guest.p.char.setLook(randomLook(true,guest.p.seed));
    assert.notEqual(host.p.uid,guest.p.uid,'different city settings must give different local UIDs');
    const hostView:any={online:true,net:a,remotes:new Map([[bid,{id:bid,x:point.x+7,z:point.z,ikey:''}],[cid,{id:cid,x:point.x+9,z:point.z,ikey:''}]])};
    const guestView:any={online:true,net:b,remotes:new Map([[aid,{id:aid,x:point.x+350,z:point.z,ikey:''}]])};
    const context=(x:number,z:number,id:number,extra:Partial<PedestrianContext>={}):PedestrianContext=>({
      px:x,pz:z,py:0,playerVisible:false,ownerId:id,inside:false,viewDist:160,
      observers:[],vehicles:[],lightState:()=>'',hitPlayer:()=>false,
      obstacles:(x,z,y)=>pedestrianObstacle(col,x,z,y),...extra,
    });
    const available=(id:number)=>(Game.prototype as any).isOutdoorBeachOwner.call(hostView,id);
    const guestContext=()=>context(point.x+7,point.z,bid,{
      observers:[{x:point.x+9,z:point.z}],suppress:(x,z)=>(Game.prototype as any).suppressed.call(guestView,x,z),
    });
    const hostContext=(x:number,z:number)=>context(x,z,aid,{
      observers:[{x:point.x+7,z:point.z},{x:point.x+9,z:point.z}],isOutdoorOwner:available,
    });
    host.s.setBeachDay(false);host.s.update(.05,0,context(point.x+350,point.z,aid));assert.equal(host.p.state,'gone');
    guest.s.setBeachDay(false);guest.s.update(.05,0,guestContext());assert.equal(guest.p.state,'leave');
    const source=guest.s.snapshot(point.x+7,point.z,200)[0];assert(source);

    // Position and pedestrian packets use actual NetClient -> WebSocket ->
    // temporary server -> NetClient paths. Timings and positions are staged.
    let stateReceived=waitState(a,bid,st=>st.x===point.x+7);
    b.sendState(state(point.x+7,point.z));await stateReceived;assert(available(bid));
    let receivedA=receive(a,host.s),receivedC=receive(c,viewer);
    b.sendPeds([source]);await Promise.all([receivedA,receivedC]);
    const oldModel=host.s.peds.find(p=>p.kind==='puppet')!.char;
    const outside={x:source[1]+200.1,z:source[2]};
    host.s.update(.05,.1,hostContext(outside.x,outside.z));assert.equal(host.p.state,'gone');

    // The guest has walked 0.5 m since its last snapshot. It can suppress its
    // local visitor using the host's relayed position while the host still
    // sees the earlier snapshot just outside 200 m.
    stateReceived=waitState(b,aid,st=>st.x===outside.x && st.z===outside.z);
    a.sendState(state(outside.x,outside.z));await stateReceived;
    guestView.remotes.get(aid).x=outside.x;guestView.remotes.get(aid).z=outside.z;
    guest.p.x=source[1]+.5;guest.p.z=source[2];guest.s.update(.05,.2,guestContext());
    assert(!guest.p.active,'previous owner did not suppress its visitor');
    const empty=guest.s.snapshot(point.x+7,point.z,200);assert.equal(empty.length,0);
    receivedA=receive(a,host.s);receivedC=receive(c,viewer);
    b.sendPeds(empty);await Promise.all([receivedA,receivedC]);
    assert(!host.s.peds.some(p=>p.kind==='puppet') && !oldModel.root.visible);
    assert(!viewer.peds.some(p=>p.kind==='puppet'));
    // A local, deliberate pause exercises the bounded 750 ms race window;
    // it is not a WAN latency or packet-loss simulation.
    await new Promise(resolve=>setTimeout(resolve,200));
    const edge={x:source[1]+200,z:source[2]};
    host.s.update(.05,.3,hostContext(edge.x,edge.z));
    assert.equal(host.p.state,'leave','early empty packet erased the visitor');
    assert.equal(host.p.char,oldModel);assert.equal(host.p.seed,guest.p.seed);
    const distance=Math.abs(host.p.x-edge.x)+Math.abs(host.p.z-edge.z);
    assert(distance>200 && distance<220,`test did not cross the snapshot edge: ${distance}`);
    const continued=host.s.snapshot(edge.x,edge.z,200);
    assert(continued.some(r=>r[0]===host.p.uid),'adopted visitor dropped just beyond the boundary');
    const receivedB=receive(b,guest.s);receivedC=receive(c,viewer);
    a.sendPeds(continued);await Promise.all([receivedB,receivedC]);
    viewer.update(.05,.4,context(point.x+9,point.z,cid));
    const copy=viewer.peds.find(p=>p.kind==='puppet' && p.owner===aid && p.uid===host.p.uid);
    assert(copy?.char.root.visible && copy.seed===guest.p.seed,'third client did not see the transferred visitor');

    // On a later attempt, keep the old Remote object deliberately stale but
    // really disconnect the sender. The live NetClient player list must veto
    // the cached source before Game's remote cleanup happens.
    const afterDisconnect=create(303,0);
    afterDisconnect.s.setBeachDay(false);afterDisconnect.s.update(.05,0,context(point.x+350,point.z,aid));
    receivedA=receive(a,afterDisconnect.s);b.sendPeds([source]);await receivedA;
    afterDisconnect.s.update(.05,.1,hostContext(outside.x,outside.z));
    const pendingModel=afterDisconnect.s.peds.find(p=>p.kind==='puppet')!.char;
    receivedA=receive(a,afterDisconnect.s);b.sendPeds([]);await receivedA;
    const left=waitPlayers(a,()=>!a!.players.has(bid));b.close();await left;
    assert(hostView.remotes.has(bid) && !available(bid));
    afterDisconnect.s.update(.05,.2,hostContext(edge.x,edge.z));
    assert.equal(afterDisconnect.p.state,'gone','disconnected source was adopted');
    assert(!pendingModel.root.parent,'disconnected pending model was not disposed');
    console.log(`✓ три NetClient и локальный relay: пустой снимок раньше тика, 200 м + ${Math.round((distance-200)*1000)} мм, видимая передача и обрыв`);
  } finally {
    a?.close();b?.close();c?.close();for(const s of systems)s.dispose();
    if(proc.exitCode===null && proc.signalCode===null) {
      const stopped=new Promise<void>(resolve=>proc.once('exit',()=>resolve()));proc.kill();await stopped;
    }
    rmSync(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
