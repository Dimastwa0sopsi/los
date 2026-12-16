'use strict';
// Cosmetic nicknames are attached to the stable players.id. Account login,
// saved progress, bank/courier ledgers and all other ownership keys remain
// unchanged. Historic names are reserved forever, so an old bank transfer
// cannot silently be redirected to a new owner after a rename.
const {normalizeLogin} = require('./account-store.cjs');
const valid = name => typeof name==='string' && /^[\p{L}\p{N} _.-]{2,16}$/u.test(name);
const RESERVED = new Set(['админ','администратор','система','admin','administrator','system']);

function createNicknames(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS nickname_claims (
    name_key TEXT PRIMARY KEY, player_id INTEGER NOT NULL, first_name TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS player_nicknames (
    player_id INTEGER PRIMARY KEY, nickname TEXT NOT NULL, name_key TEXT NOT NULL
  );`);
  const player=db.prepare('SELECT id,name FROM players WHERE id=?');
  const players=db.prepare('SELECT id,name FROM players');
  const account=db.prepare('SELECT login_key,display_name FROM accounts WHERE login_key=?');
  const claim=db.prepare('SELECT player_id FROM nickname_claims WHERE name_key=?');
  const current=db.prepare('SELECT nickname FROM player_nicknames WHERE player_id=?');
  const putClaim=db.prepare('INSERT OR IGNORE INTO nickname_claims(name_key,player_id,first_name,created_at) VALUES (?,?,?,?)');
  const putCurrent=db.prepare('INSERT INTO player_nicknames(player_id,nickname,name_key) VALUES (?,?,?) ON CONFLICT(player_id) DO UPDATE SET nickname=excluded.nickname,name_key=excluded.name_key');
  const isTaken=(value,owner=null)=>{
    const key=normalizeLogin(value), existing=claim.get(key), a=account.get(key);
    if (RESERVED.has(key)) return true;
    if (existing && existing.player_id!==owner) return true;
    if (a && (!owner || normalizeLogin(player.get(owner)?.name)!==key)) return true;
    for (const row of players.iterate()) if (normalizeLogin(row.name)===key && row.id!==owner) return true;
    return false;
  };
  const change=db.transaction((id,value)=>{
    const row=player.get(id), name=typeof value==='string' ? value.normalize('NFKC').trim() : '', key=normalizeLogin(name);
    if (!row || !valid(name) || !valid(key) || RESERVED.has(key)) return {ok:false,error:'invalid'};
    const a=account.get(normalizeLogin(row.name));
    if (!a || a.display_name!==row.name) return {ok:false,error:'invalid_account'};
    if (isTaken(key,id)) return {ok:false,error:'taken'};
    putClaim.run(key,id,name,Date.now());
    putCurrent.run(id,name,key);
    return {ok:true,nickname:name};
  });
  return {
    change:(id,value)=>change(id,value),
    isTaken,
    display:(id,fallback)=>current.get(id)?.nickname || fallback,
    // Resolution is for public destinations such as bank transfers, never for
    // login. Keeping the original login also keeps the durable client journal
    // under the same key when the displayed nickname changes.
    canonical(value) {
      const key=normalizeLogin(value), found=claim.get(key);
      if (!found) return value;
      return player.get(found.player_id)?.name || '';
    },
    displayCanonical(value) {
      const key=normalizeLogin(value);
      for (const row of players.iterate()) if (normalizeLogin(row.name)===key) return current.get(row.id)?.nickname || row.name;
      return value;
    },
  };
}
module.exports={createNicknames};
