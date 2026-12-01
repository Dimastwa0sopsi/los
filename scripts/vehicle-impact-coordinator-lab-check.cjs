'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {createImpactCandidateLab}=require('../server/vehicle-impact-candidate-lab.cjs');
const {createImpactLedgerLab}=require('../server/vehicle-impact-ledger-lab.cjs');
const {createImpactCoordinatorLab}=require('../server/vehicle-impact-coordinator-lab.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'impact-coordinator-')),file=path.join(dir,'test.db');let db;
try {
 db=new Database(file);let ledger=createImpactLedgerLab(db);db.prepare('INSERT INTO impact_lab_health(id,hp) VALUES (?,?)').run('bob',100);
 let now=2100,clear=true,authenticated=true,activeSession='sessionA',failAnswer=false,failWrite=false;
 const car={id:'car1',driver:'alice',session:'sessionA',world:'street',frame:5,from:1000,to:2000,start:{x:0,z:-10},end:{x:0,z:10},heading:0,endHeading:0,len:4,wid:2,y0:0,y1:2,maxSpeed:25};
 const player={id:'bob',kind:'player',world:'street',frame:5,from:1000,to:2000,start:{x:0,z:0},end:{x:0,z:0},heading:0,endHeading:0,len:.8,wid:.8,y0:0,y1:2,maxSpeed:8};
 const evaluate=()=>createImpactCandidateLab({resolveVehicle:()=>car,resolveTarget:()=>player,clearPath:()=>clear,now:()=>now,maxAgeMs:250});
 const build=e=>createImpactCoordinatorLab({authorize:(d,s)=>authenticated&&d==='alice'&&s===activeSession,authorizeHealth:(id,s)=>id==='bob'&&s==='bob-session',evaluate:e,
  ledger:{commit(input){if(failWrite)throw Error('write failed');const result=ledger.commit(input);if(failAnswer)throw Error('answer lost');return result;},recover:input=>ledger.recover(input),readCurrent:id=>ledger.readCurrent(id)},damageFor:()=>25});
 const hp=()=>db.prepare('SELECT hp FROM impact_lab_health WHERE id=?').get('bob').hp;
 const req={eventId:'hit1',driver:'alice',session:'sessionA',targetId:'bob',frame:5};
 const eval1=evaluate(),process=build(eval1);
 authenticated=false;assert.equal(process(req).reason,'unauthorized');assert.equal(hp(),100);authenticated=true;
 clear=false;assert.equal(process(req).reason,'blocked_or_unverified');assert.equal(hp(),100);clear=true;
 failWrite=true;assert.throws(()=>process(req),/write failed/);assert.equal(hp(),100);
 failWrite=false;failAnswer=true;assert.throws(()=>process(req),/answer lost/);assert.equal(hp(),75);
 failAnswer=false;const replay=process(req);assert.equal(replay.replayed,true);assert.equal(hp(),75);
 assert.equal(process({...req,eventId:'hit2'}).reason,'pair_frame_already_processed');assert.equal(hp(),75);
 // Reopen SQLite and rebuild the evaluator while the trusted snapshot remains.
 db.close();db=new Database(file);ledger=createImpactLedgerLab(db);
 const afterRestart=build(evaluate());assert.equal(afterRestart(req).replayed,true);assert.equal(hp(),75);
 // With an expired snapshot, recovery reads the durable receipt without
 // running the motion resolver or changing health.
 now=3000;const expired=build(evaluate());assert.equal(expired(req).reason,'untrusted_or_stale_snapshot');
 assert.deepEqual(expired.recover(req),{status:'committed',before:100,after:75,revision:1,replayed:true});assert.equal(hp(),75);
 authenticated=false;assert.equal(expired.recover(req).reason,'unauthorized');authenticated=true;
 const otherSession={...req,session:'sessionB'};assert.equal(expired.recover(otherSession).reason,'unauthorized');
 activeSession='sessionB';assert.equal(expired.recover(req).reason,'unauthorized');
 assert.deepEqual(expired.recover(otherSession),{status:'committed',before:100,after:75,revision:1,replayed:true});
 assert.equal(expired.recover({...otherSession,eventId:'missing'}).reason,'not_found');
 // Even a valid authenticated second account cannot learn whether the ID exists.
 const second=createImpactCoordinatorLab({authorize:(d,s)=>d==='eve'&&s==='eve-session',authorizeHealth:()=>false,evaluate:evaluate(),ledger,damageFor:()=>25});
 assert.deepEqual(second.recover({...req,driver:'eve',session:'eve-session'}),second.recover({...req,eventId:'missing',driver:'eve',session:'eve-session'}));
 assert.equal(hp(),75);
 assert.deepEqual(expired.readCurrent({targetId:'bob',session:'bob-session'}),{status:'current',hp:75,revision:1});
 assert.equal(expired.readCurrent({targetId:'bob',session:'sessionB'}).reason,'unauthorized');
 const bad=createImpactCoordinatorLab({authorize:()=>true,authorizeHealth:()=>false,evaluate:()=>({status:'candidate',driver:'wrong',session:'sessionA',targetId:'bob',frame:5}),ledger,damageFor:()=>99});
 assert.equal(bad(req).reason,'candidate_mismatch');assert.equal(hp(),75);
 const invalid=createImpactCoordinatorLab({authorize:()=>true,authorizeHealth:()=>false,evaluate:()=>({status:'candidate',driver:'alice',session:'sessionA',targetId:'bob',frame:5}),ledger,damageFor:()=>Infinity});
 assert.equal(invalid(req).reason,'invalid_damage');assert.equal(hp(),75);
 console.log('✓ связанная лаборатория наезда: сессия, стена, отказ записи, потеря ответа и повтор после рестарта');
}finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
