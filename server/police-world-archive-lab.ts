import {loadPoliceWorldSnapshotLab} from './police-world-lab';

/** Isolated SQLite archive, not a live endpoint or authenticated backup.
 * Database and snapshots must be server-owned. A hash detects corruption,
 * not a writer able to change both the archive and trusted references. */
export function createPoliceWorldArchiveLab(db:any){
 if(!db||typeof db.prepare!=='function'||typeof db.transaction!=='function')throw new TypeError('SQLite required');
 db.exec('CREATE TABLE IF NOT EXISTS police_world_archive_lab (version TEXT PRIMARY KEY, snapshot TEXT NOT NULL)');
 const get=db.prepare('SELECT snapshot FROM police_world_archive_lab WHERE version=?');
 const insert=db.prepare('INSERT INTO police_world_archive_lab(version,snapshot) VALUES(?,?)');
 const validVersion=(v:unknown):v is string=>typeof v==='string'&&/^lab3-[a-f0-9]{40}$/.test(v);
 const put=db.transaction((version:string,raw:string)=>{
  if(!validVersion(version)||typeof raw!=='string'||raw.length>8_000_000)return {ok:false,error:'invalid'} as const;
  // Validate before even treating an existing row as a replay.
  try{loadPoliceWorldSnapshotLab(raw,version);}catch{return {ok:false,error:'invalid_snapshot'} as const;}
  const row=get.get(version);
  if(row){
   if(typeof row.snapshot!=='string'||row.snapshot!==raw)return {ok:false,error:'archive_conflict'} as const;
   return {ok:true,replay:true} as const;
  }
  insert.run(version,raw);return {ok:true,replay:false} as const;
 });
 function load(version:string){
  if(!validVersion(version))return {ok:false,error:'invalid'} as const;
  const row=get.get(version);if(!row)return {ok:false,error:'not_found'} as const;
  try{return {ok:true,world:loadPoliceWorldSnapshotLab(row.snapshot,version)} as const;}
  catch{return {ok:false,error:'invalid_snapshot'} as const;}
 }
 return {save:(version:string,raw:string)=>put.immediate(version,raw),load};
}
