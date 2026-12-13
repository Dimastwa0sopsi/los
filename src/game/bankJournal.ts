import { economyJournalKey } from './economyJournal';

export type BankAction = 'deposit' | 'withdraw' | 'transfer';
export interface BankRequest { requestId: string; revision: number; cashEpoch: number; action: BankAction; amount: number; recipient?: string }
export const BANK_MAX = 2147483647;
export type BankStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;
export function validBankRequest(value: unknown): value is BankRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  const keys = Object.keys(r).sort().join(',');
  if (keys !== 'action,amount,cashEpoch,requestId,revision' && keys !== 'action,amount,cashEpoch,recipient,requestId,revision') return false;
  if (typeof r.requestId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(r.requestId) || !Number.isSafeInteger(r.revision) || (r.revision as number) < 0 || (r.revision as number) >= Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(r.cashEpoch) || (r.cashEpoch as number) < 0 || (r.cashEpoch as number) >= Number.MAX_SAFE_INTEGER ||
      !['deposit', 'withdraw', 'transfer'].includes(String(r.action)) || !Number.isSafeInteger(r.amount) || (r.amount as number) < 1 || (r.amount as number) > BANK_MAX) return false;
  if (r.action === 'transfer') return typeof r.recipient === 'string' && /^[\p{L}\p{N} _.-]{2,16}$/u.test(r.recipient) && r.recipient === r.recipient.normalize('NFKC').trim().toLowerCase();
  return r.recipient === undefined;
}

/** A separate key per request avoids two tabs overwriting each other's recovery
 * hint. The server, not localStorage, decides whether an operation committed. */
export class BankJournal {
  private prefix: string | null;
  constructor(private storage: BankStorage, server: string, nick: string) {
    const key = economyJournalKey(server, nick);
    this.prefix = key ? 'los.bank.pending.v1:' + key.slice('los.economy.pending.v1:'.length) + ':' : null;
  }
  list(): {ok:true;requests:BankRequest[]} | {ok:false;error:string} {
    if (!this.prefix) return {ok:false,error:'invalid_identity'};
    try {
      const requests: BankRequest[] = [];
      const length = this.storage.length;
      if (!Number.isSafeInteger(length) || length < 0 || typeof this.storage.key !== 'function' || typeof this.storage.removeItem !== 'function') return {ok:false,error:'storage_error'};
      for (let i = 0; i < length; i++) {
        const key = this.storage.key(i); if (typeof key !== 'string') return {ok:false,error:'storage_error'};
        if (!key.startsWith(this.prefix)) continue;
        const text = this.storage.getItem(key); if (!text || text.length > 2048) return {ok:false,error:'invalid_journal'};
        const entry = JSON.parse(text) as {version?:unknown;request?:unknown};
        if (!entry || Object.keys(entry).sort().join(',') !== 'request,version' || entry.version !== 1 || !validBankRequest(entry.request) || key !== this.prefix + entry.request.requestId) return {ok:false,error:'invalid_journal'};
        requests.push(entry.request); if (requests.length > 16) return {ok:false,error:'too_many_requests'};
      }
      requests.sort((a,b)=>a.requestId.localeCompare(b.requestId));
      return {ok:true,requests};
    } catch { return {ok:false,error:'storage_error'}; }
  }
  write(request: BankRequest): boolean {
    if (!this.prefix || !validBankRequest(request)) return false;
    try {
      const existing=this.list(); if (!existing.ok || existing.requests.length >= 16) return false;
      const key=this.prefix+request.requestId; if (this.storage.getItem(key) !== null) return false;
      const value=JSON.stringify({version:1,request}); this.storage.setItem(key,value);
      return this.storage.getItem(key) === value;
    } catch { return false; }
  }
  clear(request: BankRequest): boolean {
    if (!this.prefix || !validBankRequest(request)) return false;
    try {
      const key=this.prefix+request.requestId, raw=this.storage.getItem(key);
      if (!raw) return false;
      const entry=JSON.parse(raw) as {version?:unknown;request?:unknown};
      if (entry.version!==1 || JSON.stringify(entry.request)!==JSON.stringify(request)) return false;
      this.storage.removeItem(key); return this.storage.getItem(key)===null;
    } catch { return false; }
  }
}
