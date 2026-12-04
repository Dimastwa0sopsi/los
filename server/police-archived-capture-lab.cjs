'use strict';
/* Isolated adapter, NOT a network endpoint or live integration. All inputs
 * must be trusted server services sharing the same SQLite connection. The
 * wrapped capture must synchronously verify actual contact, patrol and wanted
 * through its trusted caller. This layer guarantees only archive atomicity. */
function createPoliceArchivedCaptureLab({db,store,archive,world}){
 if(!db||typeof db.transaction!=='function'||!store||!['read','capture','arrive','release'].every(k=>typeof store[k]==='function')||!archive||typeof archive.save!=='function'||!world||typeof world.worldVersion!=='string'||typeof world.exportSnapshot!=='function')throw TypeError('trusted dependencies required');
 class Abort extends Error{constructor(result){super('capture_aborted');this.result=result;}}
 const tx=db.transaction((actor,station,patrol,plan)=>{
  if(!plan||plan.worldVersion!==world.worldVersion)return {ok:false,error:'invalid_world'};
  let saved;try{saved=archive.save(world.worldVersion,world.exportSnapshot());}catch{throw new Abort({ok:false,error:'archive_unavailable'});}
  if(!saved||saved.ok!==true)throw new Abort({ok:false,error:'archive_unavailable'});
  const result=store.capture(actor,station,patrol,plan);
  // A logical failure must roll back an archive inserted in this attempt.
  if(!result||result.ok!==true)throw new Abort(result&&result.ok===false?result:{ok:false,error:'capture_unavailable'});
  return result;
 });
 return {read:actor=>store.read(actor),arrive:(actor,id,station)=>store.arrive(actor,id,station),release:(actor,id)=>store.release(actor,id),capture:(actor,station,patrol,plan)=>{try{return tx.immediate(actor,station,patrol,plan);}catch(e){if(e instanceof Abort)return e.result;throw e;}}};
}
module.exports={createPoliceArchivedCaptureLab};
