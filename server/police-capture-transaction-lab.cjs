'use strict';
/* Experimental trusted coordinator adapter. Capture, patrol reservation and
 * clearing the independent wanted ledger happen in one SQLite transaction.
 * The coordinator must still verify capture from server-owned simulation. */
function createPoliceCaptureTransactionLab(db,transport,wanted){
 if(!db||!transport||!['read','capture','arrive','release'].every(k=>typeof transport[k]==='function')||!wanted||!['read','clearAfterCapture'].every(k=>typeof wanted[k]==='function'))throw TypeError('trusted dependencies required');
 class AbortCapture extends Error {constructor(result){super('capture_aborted');this.result=result;}}
 const tx=db.transaction((actor,station,patrol,plan)=>{
  const stars=wanted.read(actor);if(!stars.ok)return stars;
  if(stars.stars!==3)return {ok:false,error:'not_wanted'};
  const result=transport.capture(actor,station,patrol,plan);if(!result.ok)return result;
  const cleared=wanted.clearAfterCapture(actor,result.state.custodyId);
  // Returning an error would COMMIT the prior nested capture. Throw to force
  // a rollback of custody, reservation and wanted together.
  if(!cleared.ok)throw new AbortCapture(cleared);
  return result;
 });
 return {read:actor=>transport.read(actor),arrive:(actor,id,station)=>transport.arrive(actor,id,station),release:(actor,id)=>transport.release(actor,id),
  capture:(actor,station,patrol,plan)=>{try{return tx.immediate(actor,station,patrol,plan);}catch(e){if(e instanceof AbortCapture)return e.result;throw e;}}};
}
module.exports={createPoliceCaptureTransactionLab};
