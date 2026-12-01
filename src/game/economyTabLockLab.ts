import {economyJournalKey} from './economyJournal';

/** LAB ONLY: a cooperative, non-waiting Web Lock for tabs in the same browser
 * origin. Not authentication, a server lock, or cross-device protection.
 * Caller must acquire it before touching journal/game state, hold it through
 * authenticated recovery + durable installation/cleanup, and fail closed on
 * errors. Browser termination releases the lock but does not settle a request;
 * next owner must inspect/reconcile the journal before allowing gameplay. */
export async function withEconomyTabLock<T>(
  locks: Pick<LockManager,'request'> | null | undefined,
  server:string, nick:string, work:()=>Promise<T>,
): Promise<{ok:true;value:T}|{ok:false;error:'invalid_identity'|'unsupported'|'busy'|'lock_error'|'work_error'}> {
  const key=economyJournalKey(server,nick);
  if(!key)return {ok:false,error:'invalid_identity'};
  if(!locks || typeof locks.request!=='function')return {ok:false,error:'unsupported'};
  let acquired=false, workFailed=false, value:T|undefined;
  try {
    await locks.request(key,{mode:'exclusive',ifAvailable:true},async lock=>{
      if(!lock)return;
      acquired=true;
      try { value=await work(); } catch { workFailed=true; }
    });
  } catch { return {ok:false,error:'lock_error'}; }
  if(!acquired)return {ok:false,error:'busy'};
  if(workFailed)return {ok:false,error:'work_error'};
  return {ok:true,value:value as T};
}
