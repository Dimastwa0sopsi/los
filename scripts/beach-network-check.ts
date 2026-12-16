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
import { NetClient } from '../src/game/net';
import { PED_SNAPSHOT_LIMIT, PedSystem, POSE_CODES, pedestrianObstacle, type PedestrianContext } from '../src/game/npc';
import { generateLayout } from '../src/game/worldgen';
import { MemoryStorage } from './memory-storage';

const WS = require('ws');
(globalThis as any).WebSocket = WS;
(globalThis as any).window = globalThis;
(globalThis as any).localStorage = new MemoryStorage();

const unusedPort = () => new Promise<number>((resolve,reject) => {
  const socket=createServer(); socket.once('error',reject);
  socket.listen(0,'127.0.0.1',()=>{ const address=socket.address(); if (!address || typeof address==='string') return reject(Error('no local port')); const port=address.port; socket.close(()=>resolve(port)); });
});
const waitLogin = (client:NetClient) => new Promise<void>((resolve,reject) => {
  const timer=setTimeout(()=>reject(Error('login timeout')),10000);
  client.onLogin=()=>{clearTimeout(timer);resolve();}; client.connect();
});
const waitPlayers = (client:NetClient, predicate:()=>boolean) => new Promise<void>((resolve,reject) => {
  const timer=setTimeout(()=>{client.onChange=null;reject(Error('player list timeout'));},10000);
  const check=()=>{if(predicate()){clearTimeout(timer);client.onChange=null;resolve();}};
  client.onChange=check; check();
});
const receivePeds = (client:NetClient, system:PedSystem) => new Promise<{from:number; list:number[][]}>((resolve,reject) => {
  const timer=setTimeout(()=>{client.onPeds=null;reject(Error('pedestrian snapshot timeout'));},10000);
  client.onPeds=(from,list)=>{clearTimeout(timer);client.onPeds=null;system.applySnapshot(from,list);resolve({from,list});};
});
// JSON turns -0 into 0 on the wire. Keep every other number exact, and fail
// on NaN/Infinity rather than allowing JSON to silently turn them into null.
const wireSnapshot = (rows:number[][]) => rows.map(row=>row.map(n=>{
  assert(Number.isFinite(n),'snapshot numbers must be finite');
  return Object.is(n,-0) ? 0 : n;
}));

async function main() {
  const dir=mkdtempSync(join(tmpdir(),'los-beach-network-'));
  const serverDir=join(dir,'server'); cpSync(join(process.cwd(),'server'),serverDir,{recursive:true});
  writeFileSync(join(serverDir,'package.json'),'{"type":"commonjs"}');
  const port=await unusedPort();
  // The server cannot publish a live URL and its database never leaves the
  // temporary directory. No production credentials or site are used.
  const env={...process.env,NODE_PATH:[join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(delimiter),
    PORT:String(port),DB_FILE:join(dir,'game.db'),ADMIN_TOKEN:'isolated-test',LOS_TEST_MODE:'1',
    GH_TOKEN:'',PUBLIC_URL:'',LOS_TEST_PUBLIC_URL_FILE:'',GAME_SITE:'http://127.0.0.1/play'};
  const proc=spawn(process.execPath,[join(serverDir,'server.js')],{cwd:dir,env});
  let owner:NetClient|undefined, guest:NetClient|undefined, hostPeds:PedSystem|undefined, guestPeds:PedSystem|undefined;
  try {
    await new Promise<void>((resolve,reject)=>{
      let text=''; const timer=setTimeout(()=>reject(Error('server startup timeout: '+text)),12000);
      const data=(d:Buffer)=>{text+=d.toString();if(text.includes('Los-Gorod server on')){clearTimeout(timer);resolve();}};
      proc.stdout.on('data',data);proc.stderr.on('data',data);
      proc.once('exit',code=>{clearTimeout(timer);reject(Error('test server exited '+code+': '+text));});
    });
    const url=`ws://127.0.0.1:${port}`;
    owner=new NetClient('BeachHost','m',url,{mode:'register',password:'isolated-password-123'});
    guest=new NetClient('BeachGuest','f',url,{mode:'register',password:'isolated-password-456'});
    await waitLogin(owner); await waitLogin(guest);
    await waitPlayers(guest,()=>guest!.players.has(owner!.id!));
    assert(owner.sessionReady && guest.sessionReady && owner.legacyServer && guest.legacyServer);
    assert(owner.id! < guest.id!, 'test requires the first player to have the lower ID');

    const L=generateLayout(), col=new Collision(L.colliders);
    const create = (seed:number) => {
      const system=new PedSystem(L); (system as any).beachRandom=new RNG(seed); system.init(0,0,0);
      for (const p of [...system.peds]) if (p.kind!=='beach') system.removePed(p);
      return system;
    };
    hostPeds=create(101); guestPeds=create(202);
    const ownerId=owner.id!, fakeGuest={online:true,net:{id:guest.id},remotes:new Map([[ownerId,{id:ownerId,x:-210,z:480,ikey:''}]])};
    const ctx:PedestrianContext={px:-210,pz:480,py:0,playerVisible:false,lightState:()=>'',hitPlayer:()=>false,
      inside:false,viewDist:220,obstacles:(x,z,y)=>pedestrianObstacle(col,x,z,y),vehicles:[],observers:[{x:-209,z:480}]};
    const guestCtx:PedestrianContext={...ctx,suppress:(x,z)=>(Game.prototype as any).suppressed.call(fakeGuest,x,z)};
    for(let i=0;i<30;i++){hostPeds.update(.1,i*.1,ctx);guestPeds.update(.1,i*.1,guestCtx);}
    assert.equal(guestPeds.snapshot(ctx.px,ctx.pz,170).filter(row=>row[7]===2).length,0,'guest must suppress its local beach NPCs near the lower-ID owner');
    const initial=hostPeds.snapshot(ctx.px,ctx.pz,170).filter(row=>row[7]===2);
    assert(initial.length>5 && initial.some(row=>row[4]===POSE_CODES.indexOf('swim')));
    let received=receivePeds(guest,guestPeds); owner.sendPeds(initial); let message=await received;
    assert.equal(message.from,ownerId);assert.deepEqual(message.list,wireSnapshot(initial));
    guestPeds.update(.1,4,guestCtx);
    const swimmers=guestPeds.peds.filter(p=>p.kind==='puppet' && p.netPose===POSE_CODES.indexOf('swim') && p.char.root.visible);
    assert(swimmers.length>0);assert(swimmers.every(p=>p.state==='swim' && p.char.root.position.y===L.waterY && p.char.look.shoes==='@barefoot'));

    // Exercise the full bounded packet through the actual relay, not just the
    // serializer. Extra city entries are synthetic and use distinct UIDs.
    const extra=Array.from({length:PED_SNAPSHOT_LIMIT-initial.length},(_,i)=>
      [10000+i,-210+(i%8),480+Math.floor(i/8),0,POSE_CODES.indexOf('walk'),0,12000+i,0]);
    assert(extra.length>0);
    extra[0][3]=-0; // exercise JSON's canonical zero even when the random peds have none
    const crowded=[...initial,...extra];
    received=receivePeds(guest,guestPeds);owner.sendPeds(crowded);message=await received;
    assert(Object.is(message.list[initial.length][3],0),'wire protocol canonicalizes negative zero');
    assert.deepEqual(message.list,wireSnapshot(crowded),'the relay truncated or changed a full pedestrian snapshot');
    assert.equal(guestPeds.peds.filter(p=>p.kind==='puppet').length,PED_SNAPSHOT_LIMIT);
    received=receivePeds(guest,guestPeds);owner.sendPeds(initial);await received;
    assert.equal(guestPeds.peds.filter(p=>p.kind==='puppet').length,initial.length);

    hostPeds.setBeachDay(false);guestPeds.setBeachDay(false);
    for(let i=0;i<3000;i++) hostPeds.update(.1,10+i*.1,ctx);
    assert(hostPeds.peds.every(p=>p.state==='gone'));
    received=receivePeds(guest,guestPeds);owner.sendPeds(hostPeds.snapshot(ctx.px,ctx.pz,170));message=await received;
    assert.equal(message.list.length,0);assert(guestPeds.peds.every(p=>p.kind!=='puppet'),'empty night snapshot must remove old copies');

    hostPeds.setBeachDay(true);guestPeds.setBeachDay(true);
    for(let i=0;i<4000;i++) hostPeds.update(.1,310+i*.1,ctx);
    const day=hostPeds.snapshot(ctx.px,ctx.pz,170);
    assert(day.length>5);
    received=receivePeds(guest,guestPeds);owner.sendPeds(day);message=await received;
    assert.deepEqual(message.list,wireSnapshot(day));
    guestPeds.update(.1,720,guestCtx);
    assert(guestPeds.peds.some(p=>p.kind==='puppet' && p.char.root.visible));
    assert.equal(guestPeds.snapshot(ctx.px,ctx.pz,170).length,0,'guest must not relay local duplicates');

    const left=waitPlayers(guest,()=>!guest!.players.has(ownerId));owner.close();await left;
    guestPeds.removeOwner(ownerId);fakeGuest.remotes.clear();guestPeds.update(.1,721,guestCtx);
    assert(guestPeds.peds.every(p=>p.kind!=='puppet'));
    assert(guestPeds.snapshot(ctx.px,ctx.pz,170).length>0,'local NPCs must resume after owner leaves');
    console.log(`✓ локальный сервер и два NetClient: ${initial.length} пляжных NPC, плавание, уход, возвращение и смена владельца`);
  } finally {
    owner?.close();guest?.close();hostPeds?.dispose();guestPeds?.dispose();
    if(proc.exitCode===null && proc.signalCode===null) {
      const stopped=new Promise<void>(resolve=>proc.once('exit',()=>resolve()));proc.kill();await stopped;
    }
    rmSync(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
