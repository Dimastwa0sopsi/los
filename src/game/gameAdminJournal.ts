import { economyJournalKey } from './economyJournal';

export type GameAdminAction = 'money_give' | 'kick' | 'ban' | 'unban' | 'warn' | 'warns_clear' | 'mute' | 'unmute' |
  'tp' | 'tp_spawn' | 'tp_beach' | 'tp_player' | 'admin_car' | 'player_heal' | 'player_feed' | 'player_freeze' | 'player_unfreeze' | 'item_give' | 'announce';
export interface GameAdminCommand {
  requestId:string; action:GameAdminAction; playerId?:number; targetId?:number;
  x?:number; z?:number; uid?:string; amount?:number; mode?:'add'|'sub'|'set';
  minutes?:number; reason?:string; item?:string; qty?:number; text?:string;
}
export type GameAdminInput = Omit<GameAdminCommand,'requestId'>;
type Store=Pick<Storage,'length'|'key'|'getItem'|'setItem'|'removeItem'>;
const actions=new Set<GameAdminAction>(['money_give','kick','ban','unban','warn','warns_clear','mute','unmute',
  'tp','tp_spawn','tp_beach','tp_player','admin_car','player_heal','player_feed','player_freeze','player_unfreeze','item_give','announce']);

/** Validate the persisted recovery hint too: storage is not trusted. */
export function validGameAdminCommand(value:unknown):value is GameAdminCommand {
  if (!value || typeof value!=='object' || Array.isArray(value)) return false;
  const v=value as Record<string,unknown>, action=v.action as GameAdminAction;
  if (typeof v.requestId!=='string' || !/^[a-zA-Z0-9-]{16,80}$/.test(v.requestId) || !actions.has(action)) return false;
  const allowed=new Set(['requestId','action']);
  if (action!=='announce') {
    allowed.add('playerId');
    if (!Number.isSafeInteger(v.playerId) || (v.playerId as number)<1) return false;
  }
  if (action==='money_give') {
    allowed.add('amount'); allowed.add('mode');
    if (!['add','sub','set'].includes(String(v.mode)) || !Number.isSafeInteger(v.amount) || (v.amount as number)<(v.mode==='set'?0:1) || (v.amount as number)>100000000) return false;
  }
  if (action==='tp') {
    allowed.add('x'); allowed.add('z');
    if (typeof v.x!=='number' || !Number.isFinite(v.x) || v.x < -1120 || v.x > 1820 || typeof v.z!=='number' || !Number.isFinite(v.z) || v.z < -620 || v.z > 1920) return false;
  }
  if (action==='tp_player') {
    allowed.add('targetId'); if (!Number.isSafeInteger(v.targetId) || (v.targetId as number)<1 || v.targetId===v.playerId) return false;
  }
  if (action==='admin_car') {
    allowed.add('uid'); if (typeof v.uid!=='string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(v.uid)) return false;
  }
  if (['ban','warn','mute'].includes(action)) {
    allowed.add('minutes'); allowed.add('reason');
    if (v.minutes!==undefined && (!Number.isSafeInteger(v.minutes) || (v.minutes as number)<1 || (v.minutes as number)>525600)) return false;
    if (v.reason!==undefined && (typeof v.reason!=='string' || v.reason.length>120)) return false;
  }
  if (action==='item_give') {
    allowed.add('item'); allowed.add('qty');
    if (typeof v.item!=='string' || !/^[a-z0-9_]{1,64}$/.test(v.item) || !Number.isSafeInteger(v.qty) || (v.qty as number)<1 || (v.qty as number)>200) return false;
  }
  if (action==='announce') {
    allowed.add('text'); if (typeof v.text!=='string' || !v.text.trim() || v.text.length>200) return false;
  }
  return Object.keys(v).every(k=>allowed.has(k));
}

/** Recovery hints, never credentials. The server receipt is authoritative. */
export class GameAdminJournal {
  private prefix:string|null;
  constructor(private storage:Store,server:string,login:string) {
    const key=economyJournalKey(server,login);
    this.prefix=key ? 'los.gameadmin.pending.v1:'+key.slice('los.economy.pending.v1:'.length)+':' : null;
  }
  list():{ok:true;requests:GameAdminCommand[]}|{ok:false;error:string} {
    if (!this.prefix) return {ok:false,error:'invalid_identity'};
    try {
      const out:GameAdminCommand[]=[];
      for (let i=0;i<this.storage.length;i++) {
        const key=this.storage.key(i); if (key===null) return {ok:false,error:'storage_error'};
        if (!key.startsWith(this.prefix)) continue;
        const raw=this.storage.getItem(key); if (!raw || raw.length>4096) return {ok:false,error:'invalid_journal'};
        const entry=JSON.parse(raw);
        if (!entry || Object.keys(entry).sort().join(',')!=='request,version' || entry.version!==1 || !validGameAdminCommand(entry.request) || key!==this.prefix+entry.request.requestId) return {ok:false,error:'invalid_journal'};
        out.push(entry.request); if (out.length>16) return {ok:false,error:'too_many_requests'};
      }
      return {ok:true,requests:out.sort((a,b)=>a.requestId.localeCompare(b.requestId))};
    } catch {return {ok:false,error:'storage_error'};}
  }
  write(request:GameAdminCommand):boolean {
    if (!this.prefix || !validGameAdminCommand(request)) return false;
    try {
      const old=this.list(); if (!old.ok || old.requests.length) return false;
      const key=this.prefix+request.requestId, text=JSON.stringify({version:1,request});
      if (this.storage.getItem(key)!==null) return false;
      this.storage.setItem(key,text); return this.storage.getItem(key)===text;
    } catch {return false;}
  }
  clear(request:GameAdminCommand):boolean {
    if (!this.prefix || !validGameAdminCommand(request)) return false;
    try {
      const key=this.prefix+request.requestId, raw=this.storage.getItem(key);
      // Another tab may have received the same authoritative receipt first.
      // Missing is safe only here, after the caller has verified that receipt.
      if (raw===null) return true;
      if (!raw) return false;
      const entry=JSON.parse(raw);
      if (entry.version!==1 || JSON.stringify(entry.request)!==JSON.stringify(request)) return false;
      this.storage.removeItem(key); return this.storage.getItem(key)===null;
    } catch {return false;}
  }
}
