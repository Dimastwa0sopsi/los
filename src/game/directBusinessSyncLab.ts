/** Isolated client-side experiment; NOT used by the live game.
 * The caller must freeze *all* local state mutations and flush pending saves
 * before begin(). This class only validates transitions and does not itself
 * freeze the game, authenticate packets, or write its recovery journal. The
 * caller must persist the journal before sending packets and after every
 * transition, scope it to the authenticated account, and freeze on errors. */
export type DirectBusinessView = {
  id: string; status: 'open' | 'accepted' | 'cancelled' | 'expired';
  revision: number; state: unknown;
  lock: {phase: 'ready' | 'committed'; revision: number} | null;
};
type Snapshot = {json:string; revision:number};
type Pending = {offerId:string; base:Snapshot; minimumRevision:number; staged:Snapshot | null};
const isRevision = (n:unknown): n is number => Number.isSafeInteger(n) && (n as number)>=0;
function encode(state:unknown): string | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  try { const json=JSON.stringify(state); return json && JSON.parse(json) ? json : null; } catch { return null; }
}
export class DirectBusinessSyncLab {
  private pending: Pending | null = null;
  private recoveryError = false;
  get blocked() { return this.pending !== null || this.recoveryError; }
  get needsManualRecovery() { return this.recoveryError; }
  /** Sensitive snapshots: store only in account-scoped private storage, never logs. */
  serialize(): string | null {
    // Persist the fail-closed marker instead of overwriting it with a normal
    // pending journal; it intentionally requires manual recovery on reload.
    const text=this.recoveryError
      ? JSON.stringify(this.pending ? {version:1,recoveryRequired:true,pending:this.pending} : {version:1,recoveryRequired:true})
      : this.pending ? JSON.stringify({version:1,pending:this.pending}) : null;
    // Never return a journal that our own restore would reject. The caller
    // must keep the game frozen if serialization or storage fails.
    if(text && text.length>2_000_000)throw new Error('journal_too_large');
    return text;
  }
  /** Call before any gameplay after reload. Invalid data must fail closed. The
   * journal is not proof of server state; always reconcile with a fresh view. */
  restore(serialized:string): boolean {
    if (this.blocked) return false;
    try {
      if (typeof serialized!=='string' || serialized.length>2_000_000) throw Error('invalid');
      const data:unknown=JSON.parse(serialized);
      if (!data || typeof data!=='object' || Array.isArray(data)) throw Error('invalid');
      const root=data as Record<string,unknown>;
      const keys=Object.keys(root).sort().join(',');
      if(keys==='recoveryRequired,version' && root.version===1 && root.recoveryRequired===true) throw Error('manual_recovery');
      const manual=keys==='pending,recoveryRequired,version' && root.recoveryRequired===true;
      if((keys!=='pending,version' && !manual) || root.version!==1 || !root.pending || typeof root.pending!=='object' || Array.isArray(root.pending)) throw Error('invalid');
      const p=root.pending as Record<string,unknown>;
      if(Object.keys(p).sort().join(',')!=='base,minimumRevision,offerId,staged' || typeof p.offerId!=='string' || !/^[a-f0-9]{32}$/.test(p.offerId) || !isRevision(p.minimumRevision)) throw Error('invalid');
      const snapshot=(value:unknown):Snapshot=>{
        if(!value || typeof value!=='object' || Array.isArray(value)) throw Error('invalid');
        const s=value as Record<string,unknown>;
        if(Object.keys(s).sort().join(',')!=='json,revision' || typeof s.json!=='string' || !isRevision(s.revision)) throw Error('invalid');
        const parsed:unknown=JSON.parse(s.json);
        if(encode(parsed)!==s.json) throw Error('invalid');
        return {json:s.json,revision:s.revision as number};
      };
      const base=snapshot(p.base),staged=p.staged===null?null:snapshot(p.staged);
      if((p.minimumRevision as number)<base.revision || (staged && staged.revision<=base.revision)) throw Error('invalid');
      this.pending={offerId:p.offerId,base,minimumRevision:p.minimumRevision as number,staged};
      if(manual){this.recoveryError=true;return false;}
      return true;
    } catch { this.recoveryError=true;return false; }
  }
  begin(offerId:string, revision:number, state:unknown, savesFlushed:boolean): boolean {
    if (this.blocked || !savesFlushed || !/^[a-f0-9]{32}$/.test(offerId) || !isRevision(revision)) return false;
    const json=encode(state); if (!json) return false;
    this.pending={offerId,base:{json,revision},minimumRevision:revision,staged:null};return true;
  }
  /** Authenticated revision notification means an older view can no longer be installed. */
  notifyRevision(revision:number): boolean {
    if (!this.pending || !isRevision(revision)) return false;
    this.pending.minimumRevision=Math.max(revision,this.pending.minimumRevision);return true;
  }
  /** Read a private participant-only server view. The caller installs the
   * returned snapshot synchronously, but must remain frozen until acknowledged. */
  receive(view:DirectBusinessView, local:unknown): {ok:true;state:unknown;revision:number}|{ok:false;error:string} {
    const p=this.pending;
    if(this.recoveryError) return {ok:false,error:'recovery_required'};
    if(!p || !view || view.id!==p.offerId) return {ok:false,error:'unexpected_view'};
    if(view.status!=='accepted' || !view.lock || view.lock.phase!=='committed') return {ok:false,error:'not_committed'};
    if(!isRevision(view.revision) || !isRevision(view.lock.revision) || view.lock.revision<=p.base.revision ||
       view.revision<view.lock.revision || view.revision<p.minimumRevision ||
       (p.staged && view.revision<p.staged.revision)) return {ok:false,error:'stale_view'};
    const localJson=encode(local),json=encode(view.state);
    if(!json) return {ok:false,error:'invalid_state'};
    if(p.staged && view.revision===p.staged.revision && json!==p.staged.json) {
      this.recoveryError=true;return {ok:false,error:'inconsistent_view'};
    }
    // A newer server view may replace a previously installed staged view, but
    // only if no gameplay mutation occurred in the meantime.
    if(localJson!==p.base.json && (!p.staged || localJson!==p.staged.json)) return {ok:false,error:'local_changed'};
    p.staged={json,revision:view.revision};
    return {ok:true,state:JSON.parse(json),revision:view.revision};
  }
  /** An authenticated acknowledgement (or a fresh view after a lost ack)
   * is required; never release on an uninstalled or superseded snapshot. */
  installed(offerId:string,revision:number,local:unknown,acknowledged:boolean): boolean {
    const p=this.pending;
    if(this.recoveryError || !p || !p.staged || offerId!==p.offerId || !acknowledged || revision!==p.staged.revision ||
       revision<p.minimumRevision || encode(local)!==p.staged.json) return false;
    this.pending=null;return true;
  }
  /** A missing lock after a lost ack proves release only when the client had
   * already installed exactly this current snapshot, not on a fresh session. */
  confirmLostAck(view:DirectBusinessView,local:unknown): boolean {
    const p=this.pending;
    if(this.recoveryError || !p || !p.staged || !view || view.id!==p.offerId || view.status!=='accepted' || view.lock!==null ||
       !isRevision(view.revision) || view.revision!==p.staged.revision || view.revision<p.minimumRevision) return false;
    const json=encode(view.state);
    if(!json)return false;
    if(json!==p.staged.json){this.recoveryError=true;return false;}
    if(encode(local)!==p.staged.json)return false;
    this.pending=null;return true;
  }
  /** Before commit, release only on a durably cancelled offer with no lock
   * and unchanged data. An open offer can accept a delayed prepare; a merely
   * computed expiry, timeout or unverified disconnect is not enough. */
  abortConfirmed(view:DirectBusinessView,local:unknown): boolean {
    const p=this.pending;
    if(!p || p.staged || !view || view.id!==p.offerId || view.status!=='cancelled' || view.lock!==null ||
       !isRevision(view.revision) || view.revision!==p.base.revision || view.revision<p.minimumRevision ||
       encode(view.state)!==p.base.json || encode(local)!==p.base.json) return false;
    this.pending=null;return true;
  }
}
