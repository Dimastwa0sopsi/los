'use strict';
// Experimental server-side persistence only. NEVER expose these operations to
// clients: the caller must authenticate and independently verify wanted level,
// capture, vehicle and arrival. The live server currently cannot do that.
const {randomUUID} = require('node:crypto');
const {normalizeLogin} = require('./account-store.cjs');
const SENTENCE_MS = 60_000;
const validTime = n => Number.isSafeInteger(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER-SENTENCE_MS;
const validId = n => typeof n === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(n);
const validStation = n => Number.isSafeInteger(n) && n >= 0;
function validState(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
  if (s.phase === 'transport') return Object.keys(s).sort().join(',') === 'custodyId,phase,startedAt,stationId' && validId(s.custodyId) && validStation(s.stationId) && validTime(s.startedAt);
  if (s.phase === 'jailed') return Object.keys(s).sort().join(',') === 'arrivedAt,custodyId,phase,releaseAt,stationId' && validId(s.custodyId) && validStation(s.stationId) && validTime(s.arrivedAt) && s.releaseAt === s.arrivedAt + SENTENCE_MS;
  return false;
}
function createPoliceCustodyStoreLab(db, clock = Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS police_custody_lab (
    login_key TEXT PRIMARY KEY, state_json TEXT NOT NULL
  )`);
  const account = db.prepare('SELECT 1 FROM accounts WHERE login_key=?');
  const get = db.prepare('SELECT state_json FROM police_custody_lab WHERE login_key=?');
  const set = db.prepare('INSERT INTO police_custody_lab(login_key,state_json) VALUES (?,?) ON CONFLICT(login_key) DO UPDATE SET state_json=excluded.state_json');
  const remove = db.prepare('DELETE FROM police_custody_lab WHERE login_key=?');
  const read = name => {
    const key = normalizeLogin(name);
    if (!key || !account.get(key)) return {ok:false,error:'no_account'};
    const row = get.get(key);
    if (!row) return {ok:true,state:{phase:'free'}};
    try { const state = JSON.parse(row.state_json); return validState(state) ? {ok:true,state} : {ok:false,error:'invalid_record'}; }
    catch { return {ok:false,error:'invalid_record'}; }
  };
  const transition = db.transaction((name, op, custodyId, stationId) => {
    const current = read(name); if (!current.ok) return current;
    const now = clock(); if (!validTime(now)) return {ok:false,error:'invalid_clock'};
    const key = normalizeLogin(name), state = current.state;
    if (op === 'capture') {
      if (state.phase !== 'free') return {ok:false,error:'already_detained'};
      if (!validStation(stationId)) return {ok:false,error:'invalid_station'};
      const next = {phase:'transport',custodyId:randomUUID(),stationId,startedAt:now};
      set.run(key,JSON.stringify(next)); return {ok:true,state:next};
    }
    if (!validId(custodyId) || state.phase === 'free' || state.custodyId !== custodyId) return {ok:false,error:'unexpected_custody'};
    if (op === 'arrive') {
      if (state.phase !== 'transport') return {ok:false,error:'already_arrived'};
      if (stationId !== state.stationId) return {ok:false,error:'wrong_station'};
      if (now < state.startedAt) return {ok:false,error:'clock_reversed'};
      const next = {phase:'jailed',custodyId,stationId,arrivedAt:now,releaseAt:now+SENTENCE_MS};
      set.run(key,JSON.stringify(next)); return {ok:true,state:next};
    }
    if (op === 'release') {
      if (state.phase !== 'jailed') return {ok:false,error:'not_in_jail'};
      if (now < state.arrivedAt) return {ok:false,error:'clock_reversed'};
      if (now < state.releaseAt) return {ok:false,error:'sentence_active',releaseAt:state.releaseAt};
      remove.run(key); return {ok:true,state:{phase:'free'}};
    }
    return {ok:false,error:'invalid_operation'};
  });
  // These methods are only for a trusted server dispatcher, not a wire protocol.
  return { read, capture:(name,stationId)=>transition.immediate(name,'capture',null,stationId),
    arrive:(name,id,stationId)=>transition.immediate(name,'arrive',id,stationId),
    release:(name,id)=>transition.immediate(name,'release',id,null) };
}
module.exports = {createPoliceCustodyStoreLab,SENTENCE_MS};
