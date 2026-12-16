import {strict as assert} from 'node:assert';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createPoliceWorldLab} from '../server/police-world-lab';
import {createPoliceWorldLab as createV1} from '../server/police-world-v1-lab';
import {createPoliceWorldLab as createV2} from '../server/police-world-v2-lab';
import {createPoliceWorldLab as createV3} from '../server/police-world-v3-lab';
import {createPoliceWorldLab as createV4} from '../server/police-world-v4-lab';
import {createPoliceWorldArchiveLab} from '../server/police-world-archive-lab';
const Database=require('better-sqlite3');
const dir=mkdtempSync(join(tmpdir(),'world-archive-')),file=join(dir,'db');let db:any;
try{
 db=new Database(file);db.pragma('journal_mode = WAL');const archive=createPoliceWorldArchiveLab(db),world=createPoliceWorldLab(),version=world.worldVersion,raw=world.exportSnapshot();
 assert.equal(archive.load('../etc/passwd').error,'invalid');assert.equal(archive.load('lab3-'+'0'.repeat(40)).error,'not_found');
 assert.equal(archive.save(version,raw+' ').error,'invalid_snapshot');
 db.exec("CREATE TRIGGER archive_fail BEFORE INSERT ON police_world_archive_lab BEGIN SELECT RAISE(ABORT,'write failed'); END");
 assert.throws(()=>archive.save(version,raw),/write failed/);assert.equal(archive.load(version).error,'not_found');db.exec('DROP TRIGGER archive_fail');
 assert.deepEqual(archive.save(version,raw),{ok:true,replay:false});assert.deepEqual(archive.save(version,raw),{ok:true,replay:true});
 const oldWorld=createV1(),oldVersion=oldWorld.worldVersion,oldRaw=oldWorld.exportSnapshot();
 const middleWorld=createV2(),middleVersion=middleWorld.worldVersion,middleRaw=middleWorld.exportSnapshot();
 const priorWorld=createV3(),priorVersion=priorWorld.worldVersion,priorRaw=priorWorld.exportSnapshot();
 const v4=createV4(),v4Version=v4.worldVersion,v4Raw=v4.exportSnapshot();
 assert.deepEqual(archive.save(v4Version,v4Raw),{ok:true,replay:false});
 assert.deepEqual(archive.save(oldVersion,oldRaw),{ok:true,replay:false});
 assert.deepEqual(archive.save(middleVersion,middleRaw),{ok:true,replay:false});
 assert.deepEqual(archive.save(priorVersion,priorRaw),{ok:true,replay:false});
 const db2=new Database(file);try{assert(createPoliceWorldArchiveLab(db2).load(version).ok);}finally{db2.close();}
 db.close();db=new Database(file);const restored=createPoliceWorldArchiveLab(db);const result=restored.load(version);assert(result.ok);assert.equal(result.world.exportSnapshot(),raw);
 const oldResult=restored.load(oldVersion);assert(oldResult.ok);assert.equal(oldResult.world.exportSnapshot(),oldRaw,'старый алгоритм доступен после перезапуска');
 const middleResult=restored.load(middleVersion);assert(middleResult.ok);assert.equal(middleResult.world.exportSnapshot(),middleRaw,'v2 также доступен после перезапуска');
 const priorResult=restored.load(priorVersion);assert(priorResult.ok);assert.equal(priorResult.world.exportSnapshot(),priorRaw,'v3 с прежними остановками доступен после перезапуска');
 const v4Result=restored.load(v4Version);assert(v4Result.ok);assert.equal(v4Result.world.exportSnapshot(),v4Raw,'v4 до переделки пляжа доступен после перезапуска');
 db.prepare('UPDATE police_world_archive_lab SET snapshot=? WHERE version=?').run(raw+' ',version);
 assert.equal(restored.load(version).error,'invalid_snapshot');assert.equal(restored.save(version,raw).error,'archive_conflict','повреждение не перезаписывается молча');
 assert.equal(db.prepare('SELECT snapshot FROM police_world_archive_lab WHERE version=?').get(version).snapshot,raw+' ');
 console.log('✓ архив карты: повтор, ошибки записи, перезапуск, повреждение и запрет перезаписи');
}finally{if(db)db.close();rmSync(dir,{recursive:true,force:true});}
