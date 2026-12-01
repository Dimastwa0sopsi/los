import {economyJournalKey} from './economyJournal';
import {DirectBusinessSyncLab} from './directBusinessSyncLab';

type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type ReadResult={ok:true;raw:string|null;manual:boolean}|{ok:false;error:'invalid_identity'|'invalid_journal'|'storage_error'};
type WriteResult={ok:true}|{ok:false;error:'invalid_identity'|'invalid_journal'|'storage_error'|'changed'|'manual_recovery'|'invalid_transition'};
/** LAB ONLY. No live storage is wired. All read/write calls for an account must
 * happen while holding the same cooperative tab lock; the expected-value check
 * is NOT an atomic compare-and-swap. Storage is untrusted and may fail after a
 * write. On any failure keep gameplay frozen and reconcile with the server.
 * Snapshots contain private account data; never log or expose this journal. */
export class DirectBusinessJournalLab {
  private readonly key:string|null;
  constructor(private readonly storage:Store,server:string,nick:string){
    const key=economyJournalKey(server,nick);this.key=key ? 'los.direct-business.v1:'+key : null;
  }
  private inspect(raw:string): {valid:boolean;manual:boolean} {
    const state=new DirectBusinessSyncLab();
    const restored=state.restore(raw);
    // Re-serialization verifies shape/canonical form, including the manual
    // marker. Invalid input must not be replaced by a generic marker silently.
    try{return {valid:(restored || state.needsManualRecovery) && state.serialize()===raw,manual:state.needsManualRecovery};}
    catch{return {valid:false,manual:false};}
  }
  read():ReadResult {
    if(!this.key)return {ok:false,error:'invalid_identity'};
    try{
      const raw=this.storage.getItem(this.key);
      if(raw===null)return {ok:true,raw:null,manual:false};
      const result=this.inspect(raw);
      return result.valid?{ok:true,raw,manual:result.manual}:{ok:false,error:'invalid_journal'};
    }catch{return {ok:false,error:'storage_error'};}
  }
  /** Caller supplies exactly the previously read bytes and holds the tab lock.
   * Null next removes the entry: caller must FIRST verify authenticated server
   * result, installation and durable persistence. This class cannot prove it. */
  write(expected:string|null,next:string|null):WriteResult {
    if(!this.key)return {ok:false,error:'invalid_identity'};
    if(next!==null && (typeof next!=='string'||!this.inspect(next).valid))return {ok:false,error:'invalid_journal'};
    try{
      const old=this.read();
      if(!old.ok)return old;
      if(old.raw!==expected)return {ok:false,error:'changed'};
      // This prototype has no safe manual recovery procedure. Never allow an
      // ordinary write or clear to discard evidence of an inconsistency.
      if(old.manual)return next===old.raw ? {ok:true} : {ok:false,error:'manual_recovery'};
      if(old.raw && next){
        // Both values have already been validated by inspect(). Never regress
        // an in-flight offer, base snapshot, revision or staged state.
        const a=JSON.parse(old.raw).pending, b=JSON.parse(next).pending;
        if(!a || !b || a.offerId!==b.offerId || JSON.stringify(a.base)!==JSON.stringify(b.base) ||
           b.minimumRevision<a.minimumRevision || (a.staged && (!b.staged || b.staged.revision<a.staged.revision ||
           (b.staged.revision===a.staged.revision && b.staged.json!==a.staged.json)))) return {ok:false,error:'invalid_transition'};
      }
      if(next===null)this.storage.removeItem(this.key);else this.storage.setItem(this.key,next);
      if(this.storage.getItem(this.key)!==next)return {ok:false,error:'storage_error'};
      return {ok:true};
    }catch{return {ok:false,error:'storage_error'};}
  }
}
