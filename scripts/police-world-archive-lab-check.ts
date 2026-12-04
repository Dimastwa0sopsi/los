import {strict as assert} from 'node:assert';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createPoliceWorldLab} from '../server/police-world-lab';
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
 const db2=new Database(file);try{assert(createPoliceWorldArchiveLab(db2).load(version).ok);}finally{db2.close();}
 db.close();db=new Database(file);const restored=createPoliceWorldArchiveLab(db);const result=restored.load(version);assert(result.ok);assert.equal(result.world.exportSnapshot(),raw);
 db.prepare('UPDATE police_world_archive_lab SET snapshot=? WHERE version=?').run(raw+' ',version);
 assert.equal(restored.load(version).error,'invalid_snapshot');assert.equal(restored.save(version,raw).error,'archive_conflict','повреждение не перезаписывается молча');
 assert.equal(db.prepare('SELECT snapshot FROM police_world_archive_lab WHERE version=?').get(version).snapshot,raw+' ');
 console.log('✓ архив карты: повтор, ошибки записи, перезапуск, повреждение и запрет перезаписи');
}finally{if(db)db.close();rmSync(dir,{recursive:true,force:true});}
