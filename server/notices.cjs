'use strict';
// Interior notice boards are independent of paid outdoor billboards. The
// cooldown is per authenticated account and persists across server restarts.
const NOTICE_TTL = 10 * 60 * 1000;
const NOTICE_COOLDOWN = 60 * 60 * 1000;
const MAX_BOARD_POSTS = 12;
const MAX_ACTIVE_POSTS = 5000;
const validBoard = id => typeof id === 'string' && /^b:(?:0|[1-9]\d{0,5})(?::s:(?:0|[1-9]\d?))?$/.test(id);

function createNoticeStore(db, { checkText, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS interior_notices (
    id INTEGER PRIMARY KEY AUTOINCREMENT, board TEXT NOT NULL, author_id INTEGER NOT NULL,
    who TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL, until INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS interior_notices_board ON interior_notices(board, until);
  CREATE TABLE IF NOT EXISTS interior_notice_cooldowns (author_id INTEGER PRIMARY KEY, last_at INTEGER NOT NULL);`);
  const listQ = db.prepare('SELECT id, text, who, until FROM interior_notices WHERE board=? AND until>? ORDER BY id DESC LIMIT ?');
  const countQ = db.prepare('SELECT COUNT(*) AS n FROM interior_notices WHERE board=? AND until>?');
  const activeQ = db.prepare('SELECT COUNT(*) AS n FROM interior_notices WHERE until>?');
  const lastQ = db.prepare('SELECT last_at FROM interior_notice_cooldowns WHERE author_id=?');
  const insertQ = db.prepare('INSERT INTO interior_notices(board,author_id,who,text,created,until) VALUES(?,?,?,?,?,?)');
  const cooldownQ = db.prepare('INSERT INTO interior_notice_cooldowns(author_id,last_at) VALUES(?,?) ON CONFLICT(author_id) DO UPDATE SET last_at=excluded.last_at');
  const pruneQ = db.prepare('DELETE FROM interior_notices WHERE until<=?');
  const list = board => validBoard(board) ? listQ.all(board, now(), MAX_BOARD_POSTS) : [];
  const commit = db.transaction((authorId, who, board, text, time) => {
    const last = lastQ.get(authorId);
    if (last && time < last.last_at + NOTICE_COOLDOWN) return { ok:false, error:'cooldown', nextAt:last.last_at + NOTICE_COOLDOWN };
    if (countQ.get(board,time).n >= MAX_BOARD_POSTS || activeQ.get(time).n >= MAX_ACTIVE_POSTS) return { ok:false, error:'full' };
    insertQ.run(board, authorId, who, text, time, time + NOTICE_TTL);
    cooldownQ.run(authorId, time);
    pruneQ.run(time);
    return { ok:true, until:time + NOTICE_TTL, nextAt:time + NOTICE_COOLDOWN };
  });
  function post(authorId, who, board, text) {
    if (!Number.isSafeInteger(authorId) || authorId <= 0 || typeof who !== 'string' || !who || who.length > 32 || !validBoard(board) || typeof text !== 'string' || text.length > 140)
      return { ok:false, error:'invalid' };
    const checked = checkText(text, 'news');
    if (!checked.ok) return { ok:false, error:checked.error || 'invalid' };
    return commit(authorId, who, board, checked.clean, now());
  }
  return { list, post, prune: () => pruneQ.run(now()) };
}
module.exports = { createNoticeStore, NOTICE_TTL, NOTICE_COOLDOWN, MAX_BOARD_POSTS, validBoard };
