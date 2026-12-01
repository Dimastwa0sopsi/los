import {DirectBusinessJournalLab} from './directBusinessJournalLab';
import {DirectBusinessSyncLab, type DirectBusinessView} from './directBusinessSyncLab';
import {withEconomyTabLock} from './economyTabLockLab';

type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Local={state:unknown;revision:number};
type Hooks={
  /** All hooks are trusted adapters, bound to the authenticated account/session. */
  readLocal:()=>Promise<Local>;
  view:(offerId:string)=>Promise<DirectBusinessView>;
  /** Must durably persist state AND revision before resolving true. */
  install:(state:unknown,revision:number)=>Promise<boolean>;
  /** Must send only after durable installation; lost reply must return false. */
  acknowledge:(offerId:string,revision:number)=>Promise<boolean>;
};
type Result={ok:true;outcome:'committed'|'cancelled';revision:number}|{ok:false;error:string};
/** LAB ONLY, not used in the game. Resolves an existing journal, never starts
 * a transaction. An absent journal is NOT proof that the server is unlocked.
 * All callers must freeze gameplay/saves before calling, keep it frozen after
 * every failure (even when the cooperative tab lock is released), authenticate
 * every hook, and reconcile all server-side locks before resuming. Browser
 * storage is untrusted; multi-device sessions and bypassing writers are not
 * handled. No callback can prove another callback truly persisted a snapshot. */
export async function recoverDirectBusinessLab(locks:Pick<LockManager,'request'>|null|undefined,storage:Store,
  server:string,nick:string,hooks:Hooks):Promise<Result> {
  const locked=await withEconomyTabLock(locks,server,nick,async ():Promise<Result>=>{
    const journal=new DirectBusinessJournalLab(storage,server,nick);
    const read=journal.read();
    if(!read.ok)return {ok:false,error:read.error};
    if(!read.raw)return {ok:false,error:'journal_missing'};
    if(read.manual)return {ok:false,error:'manual_recovery'};
    const sync=new DirectBusinessSyncLab();
    if(!sync.restore(read.raw))return {ok:false,error:'manual_recovery'};
    // The journal is strictly validated by restore/read; identity is obtained
    // from authenticated hooks, never from journal content.
    const p=JSON.parse(read.raw).pending as {offerId:string;base:{revision:number;json:string};staged:{revision:number;json:string}|null};
    const local=await hooks.readLocal();
    if(!local||!Number.isSafeInteger(local.revision)||local.revision<0 ||
       (local.revision!==p.base.revision && local.revision!==p.staged?.revision))return {ok:false,error:'local_revision_mismatch'};
    const expected=local.revision===p.base.revision?p.base.json:p.staged?.json;
    if(JSON.stringify(local.state)!==expected)return {ok:false,error:'local_changed'};
    const view=await hooks.view(p.offerId);
    if(view.status==='cancelled'){
      if(local.revision!==p.base.revision || !sync.abortConfirmed(view,local.state))return {ok:false,error:'cancel_not_confirmed'};
      const clear=journal.write(read.raw,null);if(!clear.ok)return {ok:false,error:clear.error};
      return {ok:true,outcome:'cancelled',revision:local.revision};
    }
    if(view.status!=='accepted')return {ok:false,error:'not_resolved'};
    if(view.lock===null){
      if(!p.staged || local.revision!==p.staged.revision)return {ok:false,error:'ack_not_confirmed'};
      if(!sync.confirmLostAck(view,local.state)){
        if(sync.needsManualRecovery){
          const saved=journal.write(read.raw,sync.serialize());if(!saved.ok)return {ok:false,error:saved.error};
          return {ok:false,error:'manual_recovery'};
        }
        return {ok:false,error:'ack_not_confirmed'};
      }
      const clear=journal.write(read.raw,null);if(!clear.ok)return {ok:false,error:clear.error};
      return {ok:true,outcome:'committed',revision:local.revision};
    }
    const result=sync.receive(view,local.state);
    if(!result.ok){
      if(sync.needsManualRecovery){
        const marker=sync.serialize();
        const saved=journal.write(read.raw,marker);if(!saved.ok)return {ok:false,error:saved.error};
      }
      return {ok:false,error:result.error};
    }
    const staged=sync.serialize();if(!staged)return {ok:false,error:'invalid_journal'};
    const persisted=journal.write(read.raw,staged);if(!persisted.ok)return {ok:false,error:persisted.error};
    if(!await hooks.install(result.state,result.revision))return {ok:false,error:'install_failed'};
    if(!await hooks.acknowledge(p.offerId,result.revision))return {ok:false,error:'ack_unknown'};
    if(!sync.installed(p.offerId,result.revision,result.state,true))return {ok:false,error:'install_not_confirmed'};
    const clear=journal.write(staged,null);if(!clear.ok)return {ok:false,error:clear.error};
    return {ok:true,outcome:'committed',revision:result.revision};
  });
  return locked.ok?locked.value:{ok:false,error:locked.error};
}
