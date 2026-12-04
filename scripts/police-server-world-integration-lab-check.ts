import {strict as assert} from 'node:assert';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateLayout} from '../src/game/worldgen';
import {createPoliceWorldLab} from '../server/police-world-lab';
import {createPoliceWorldArchiveLab} from '../server/police-world-archive-lab';
const Database=require('better-sqlite3');
const {createAccountStore}=require('../server/account-store.cjs');
const {createPoliceCustodyStoreLab}=require('../server/police-custody-store-lab.cjs');
const {createPoliceTransportOriginLab}=require('../server/police-transport-origin-lab.cjs');
const {createPoliceTransportMotionLab}=require('../server/police-transport-motion-lab.cjs');
const {createPoliceTransportReplanLab}=require('../server/police-transport-replan-lab.cjs');
const {createPoliceArchivedCaptureLab}=require('../server/police-archived-capture-lab.cjs');
(async()=>{
 const dir=mkdtempSync(join(tmpdir(),'police-world-lab-')),path=join(dir,'world.db');let db:any;
 try{
  db=new Database(path);assert((await createAccountStore(db).register('alice','testing-password')).ok);
  const layout=generateLayout(),station=layout.buildings.find(b=>b.kind==='police'&&b.enter&&!b.removed)!;assert(station);
  let world=createPoliceWorldLab(),origin:{x:number;z:number}|null=null,plan:ReturnType<typeof world.planTransport>=null;
  for(const n of layout.nodes.filter(n=>!n.dead&&layout.adj[n.id]?.length).filter((_,i)=>i%30===0)){
   const p=world.planTransport(n,station.id);if(p){origin={x:n.x,z:n.z};plan=p;break;}
  }
  assert(origin&&plan);const start=origin;let now=1000;
  const oldVersion=world.worldVersion;
  // Trusted test patrol; only the initial coordinates are sampled at capture.
  let patrolPosition={...start};
  const setup=(d:any)=>{
   const base=createPoliceCustodyStoreLab(d,()=>now);
   const ledger=createPoliceTransportOriginLab({db:d,custody:base,world,clock:()=>now,resolvePatrol:(actor:string,id:string)=>actor==='alice'?{id,active:true,hasDriver:true,pursuit:true,sirens:true,speed:0,updatedAt:now,...patrolPosition}:null});
   const capture=createPoliceArchivedCaptureLab({db:d,store:ledger,archive:createPoliceWorldArchiveLab(d),world});
   return {ledger,capture,motion:createPoliceTransportMotionLab(d,ledger,(_a:string,_id:string,x:any,y:any)=>world.clearVehicle(x,y),()=>now)};
  };
  let {ledger,capture,motion}=setup(db);
  assert.equal(capture.capture('alice',station.id,'patrol-1',{...plan,worldVersion:'lab1-invalid'}).error,'invalid_world');
  assert.equal(db.prepare('SELECT count(*) n FROM police_transport_origin_lab').get().n,0,'отказ не оставляет исходную позицию');
  db.exec("CREATE TRIGGER fail_origin_binding BEFORE UPDATE ON police_transport_origin_lab BEGIN SELECT RAISE(ABORT,'binding failed'); END");
  assert.throws(()=>capture.capture('alice',station.id,'patrol-1',plan),/binding failed/);
  assert.equal(ledger.read('alice').state.phase,'free');assert.equal(db.prepare('SELECT count(*) n FROM police_transport_origin_lab').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM police_world_archive_lab').get().n,0,'сбой задержания откатывает архив');db.exec('DROP TRIGGER fail_origin_binding');
  db.exec("CREATE TRIGGER fail_archive BEFORE INSERT ON police_world_archive_lab BEGIN SELECT RAISE(ABORT,'archive failed'); END");
  assert.equal(capture.capture('alice',station.id,'patrol-1',plan).error,'archive_unavailable');assert.equal(ledger.read('alice').state.phase,'free');db.exec('DROP TRIGGER fail_archive');
  const held=capture.capture('alice',station.id,'patrol-1',plan);assert(held.ok);assert.deepEqual(motion.step('alice').position,start);
  now+=250;const first=motion.step('alice');assert(first.ok);assert(world.clearVehicle(start,first.position));
  db.close();db=new Database(path);world=createPoliceWorldLab();patrolPosition={x:999,z:999};({ledger,motion}=setup(db));
  assert.equal(ledger.readTrip('alice').state.custodyId,held.state.custodyId,'после рестарта используется сохранённая исходная точка, а не текущая заглушка');
  db.prepare('UPDATE police_transport_origin_lab SET custody_id=? WHERE login_key=?').run('wrong-id','alice');assert.equal(ledger.readTrip('alice').error,'invalid_route');
  db.prepare('UPDATE police_transport_origin_lab SET custody_id=? WHERE login_key=?').run(held.state.custodyId,'alice');
  now+=250;const recovered=motion.step('alice');assert(recovered.ok);assert(world.clearVehicle(first.position,recovered.position));
  // Emulate only a version bump, keeping the same trusted geometry. This
  // verifies the adapter against the real map, not migration to changed roads.
  const stored=createPoliceWorldArchiveLab(db).load(oldVersion);assert(stored.ok);const oldWorld=stored.world,newVersion='test-new-map-v1';
  assert(oldWorld.verifyTransport(start,station.id,plan));
  const newWorld={worldVersion:newVersion,clearVehicle:world.clearVehicle,planTransport:(from:any,stationId:number)=>{const p=oldWorld.planTransport(from,stationId);return p?{...p,worldVersion:newVersion}:null;},verifyTransport:(from:any,stationId:number,p:any)=>p?.worldVersion===newVersion&&oldWorld.verifyTransport(from,stationId,{...p,worldVersion:oldWorld.worldVersion})};
  const dbArchive=createPoliceWorldArchiveLab(db);
  const migration=createPoliceTransportReplanLab({db,custody:createPoliceCustodyStoreLab(db,()=>now),currentWorld:newWorld,oldWorldFor:(v:string)=>{const r=dbArchive.load(v);return r.ok?r.world:null;},clock:()=>now});
  db.prepare('UPDATE police_world_archive_lab SET snapshot=? WHERE version=?').run('damaged',oldVersion);
  assert.equal(migration.replan('alice',held.state.custodyId).error,'old_world_unavailable');
  assert.equal(createPoliceCustodyStoreLab(db,()=>now).read('alice').state.custodyId,held.state.custodyId);
  db.prepare('UPDATE police_world_archive_lab SET snapshot=? WHERE version=?').run(oldWorld.exportSnapshot(),oldVersion);
  const result=migration.replan('alice',held.state.custodyId);assert(result.ok);assert.equal(result.replay,false);
  const rebuilt=JSON.parse(db.prepare('SELECT plan_json FROM police_transport_lab WHERE login_key=?').get('alice').plan_json);
  assert.equal(rebuilt.worldVersion,newVersion);assert.deepEqual(rebuilt.points[0],recovered.position);
  assert.equal(createPoliceCustodyStoreLab(db,()=>now).read('alice').state.custodyId,held.state.custodyId);
  console.log('✓ маршрут реальной серверной карты: проверка, резерв, движение, SQLite и безопасная перепроверка');
 }finally{if(db)db.close();rmSync(dir,{recursive:true,force:true});}
})().catch((e:unknown)=>{console.error(e);process.exitCode=1;});
