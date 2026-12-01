"""In-memory experiment only; NOT a migration or a live database writer.

Given a private plan produced by business_migration_plan.plan_backup, copy the
legacy kiosk records into a disposable SQLite database and reconstruct the
plan to verify ownership, order, revisions and every JSON field survive. Does
not read/write a real database, update account snapshots or create the live
business registry. The plan and working rows contain private account data.
"""
import hashlib
import json
import sqlite3
import unicodedata

from audit_business_readiness import _integer, _load


def rehearse(plan):
    if not isinstance(plan, dict) or not isinstance(plan.get('accounts'), list):
        raise ValueError('invalid_plan')
    accounts = plan['accounts']
    if not _integer(plan.get('owned_kiosks'), 0, 1000000):
        raise ValueError('invalid_plan')
    db = sqlite3.connect(':memory:')
    try:
        db.execute('PRAGMA foreign_keys=ON')
        db.executescript('''
            CREATE TABLE shadow_accounts (
                login TEXT PRIMARY KEY, revision INTEGER NOT NULL, snapshot_sha256 TEXT
            );
            CREATE TABLE shadow_kiosks (
                kiosk_id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES shadow_accounts(login),
                position INTEGER NOT NULL, legacy_json TEXT NOT NULL, UNIQUE(owner,position)
            );
        ''')
        seen_accounts, seen_kiosks = set(), set()
        with db:
            for account in accounts:
                if not isinstance(account, dict) or set(account) != {'login','revision','snapshot_sha256','kiosks'}:
                    raise ValueError('invalid_account')
                login, rev, digest, kiosks = account['login'], account['revision'], account['snapshot_sha256'], account['kiosks']
                if not isinstance(login, str) or not login or len(login)>16 or unicodedata.normalize('NFKC',login).strip().lower()!=login or login in seen_accounts or not _integer(rev,0,9007199254740991) or not isinstance(kiosks,list):
                    raise ValueError('invalid_account')
                if digest is not None and (not isinstance(digest,str) or len(digest)!=64 or any(c not in '0123456789abcdef' for c in digest)):
                    raise ValueError('invalid_snapshot_hash')
                if digest is None and kiosks:
                    raise ValueError('missing_snapshot')
                seen_accounts.add(login)
                db.execute('INSERT INTO shadow_accounts VALUES (?,?,?)',(login,rev,digest))
                for position, record in enumerate(kiosks):
                    if not isinstance(record, dict) or not _integer(record.get('id'),0,1000000) or record['id'] in seen_kiosks or not _integer(record.get('last'),0,9007199254740991) or not _integer(record.get('acc')) or type(record.get('closed',False)) is not bool:
                        raise ValueError('invalid_kiosk')
                    seen_kiosks.add(record['id'])
                    # JSON round-trip must retain unknown nested fields, income,
                    # timestamps and closed state, with no calculation/payout.
                    encoded=json.dumps(record,ensure_ascii=False,allow_nan=False,separators=(',',':'))
                    if _load(encoded)!=record:
                        raise ValueError('invalid_kiosk')
                    db.execute('INSERT INTO shadow_kiosks VALUES (?,?,?,?)',(record['id'],login,position,encoded))
        if len(seen_kiosks)!=plan['owned_kiosks']:
            raise ValueError('count_mismatch')
        for account in accounts:
            actual=db.execute('SELECT revision,snapshot_sha256 FROM shadow_accounts WHERE login=?',(account['login'],)).fetchone()
            if actual!=(account['revision'],account['snapshot_sha256']):
                raise ValueError('account_mismatch')
            rows=db.execute('SELECT position,legacy_json FROM shadow_kiosks WHERE owner=? ORDER BY position',(account['login'],)).fetchall()
            if [position for position,_ in rows]!=list(range(len(account['kiosks']))) or [_load(raw) for _,raw in rows]!=account['kiosks']:
                raise ValueError('kiosk_mismatch')
        # Aggregate only: no account names, hashes, coordinates or records.
        return {'accounts':len(accounts),'owned_kiosks':len(seen_kiosks),'migration_enabled':False,'storage':'memory_only'}
    except sqlite3.IntegrityError:
        raise ValueError('invalid_plan') from None
    finally:
        db.close()


def rehearse_snapshot_roundtrip(plan, snapshots):
    """Separate kiosk records in disposable memory and reconstruct snapshots.

    snapshots is a private mapping login -> {revision, state_json}; caller is
    responsible for a consistent, read-only source and a fresh trusted plan.
    The plan's snapshot hashes/revisions are checked, but the plan fingerprint,
    external history and the real business registry are NOT authenticated here.
    This is neither an instruction nor permission to alter actual accounts.
    """
    summary = rehearse(plan)
    if not isinstance(snapshots, dict) or set(snapshots) != {a['login'] for a in plan['accounts']}:
        raise ValueError('snapshot_accounts_mismatch')
    encode=lambda value:json.dumps(value,ensure_ascii=False,sort_keys=True,allow_nan=False,separators=(',',':'))
    db = sqlite3.connect(':memory:')
    try:
        db.execute('PRAGMA foreign_keys=ON')
        db.executescript('''CREATE TABLE shadow_snapshots(login TEXT PRIMARY KEY, revision INTEGER NOT NULL, state_without_kiosks TEXT);
        CREATE TABLE shadow_kiosks(kiosk_id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES shadow_snapshots(login),
                                   position INTEGER NOT NULL, value TEXT NOT NULL, UNIQUE(owner,position));''')
        with db:
            for account in plan['accounts']:
                login = account['login']
                source = snapshots[login]
                if not isinstance(source,dict) or set(source)!={'revision','state_json'} or not _integer(source['revision'],0,9007199254740991) or source['revision']!=account['revision']:
                    raise ValueError('snapshot_revision_mismatch')
                raw = source['state_json']
                if raw is None:
                    if account['snapshot_sha256'] is not None: raise ValueError('snapshot_hash_mismatch')
                    db.execute('INSERT INTO shadow_snapshots VALUES (?,?,NULL)',(login,source['revision']))
                    continue
                if not isinstance(raw,str) or hashlib.sha256(raw.encode('utf-8')).hexdigest()!=account['snapshot_sha256']:
                    raise ValueError('snapshot_hash_mismatch')
                try:
                    state=_load(raw)
                except (TypeError, ValueError, RecursionError):
                    raise ValueError('invalid_snapshot') from None
                if not isinstance(state,dict) or not isinstance(state.get('kiosks'),list):
                    raise ValueError('invalid_snapshot')
                # JSON comparison retains type differences such as true vs 1.
                if encode(state['kiosks'])!=encode(account['kiosks']):
                    raise ValueError('snapshot_kiosks_mismatch')
                without=dict(state);del without['kiosks']
                db.execute('INSERT INTO shadow_snapshots VALUES (?,?,?)',(login,source['revision'],encode(without)))
                for position,kiosk in enumerate(state['kiosks']):
                    db.execute('INSERT INTO shadow_kiosks VALUES (?,?,?,?)',(kiosk['id'],login,position,encode(kiosk)))
        # Reconstruct and compare the entire semantic JSON snapshot, not just
        # its monetary fields. No interest or income calculation is performed.
        for account in plan['accounts']:
            login=account['login'];source=snapshots[login]
            revision, raw_shadow=db.execute('SELECT revision,state_without_kiosks FROM shadow_snapshots WHERE login=?',(login,)).fetchone()
            if revision!=source['revision']: raise ValueError('snapshot_revision_mismatch')
            if raw_shadow is None:
                if source['state_json'] is not None: raise ValueError('roundtrip_mismatch')
                continue
            restored=_load(raw_shadow)
            rows=db.execute('SELECT position,value FROM shadow_kiosks WHERE owner=? ORDER BY position',(login,)).fetchall()
            if [pos for pos,_ in rows]!=list(range(len(rows))): raise ValueError('roundtrip_mismatch')
            restored['kiosks']=[_load(value) for _,value in rows]
            if encode(restored)!=encode(_load(source['state_json'])): raise ValueError('roundtrip_mismatch')
        return {**summary,'full_snapshots_checked':sum(1 for a in plan['accounts'] if snapshots[a['login']]['state_json'] is not None)}
    except sqlite3.IntegrityError:
        raise ValueError('invalid_plan') from None
    finally:
        db.close()


def _rehearse_in_read_transaction(db, catalogue_file=None, *, now_ms):
    """Internal helper; same SQLite read transaction for plan and snapshots."""
    from business_migration_plan import _plan_in_read_transaction
    plan=_plan_in_read_transaction(db,catalogue_file,now_ms=now_ms)
    snapshots={login:{'revision':revision,'state_json':raw}
               for login,raw,revision in db.execute('SELECT login_key,state_json,revision FROM accounts')}
    result=rehearse_snapshot_roundtrip(plan,snapshots)
    return {**result,'plan_fingerprint':plan['fingerprint']}


def rehearse_backup_consistent(backup, catalogue_file=None, *, now_ms):
    """Read a SQLite BACKUP in one read transaction; return aggregate only.

    The source is not modified. A point-in-time read does NOT make this a
    migration, ensure the source remains unchanged afterwards, or make it safe
    to use a running DB rather than a proper backup. No file is created.
    """
    from pathlib import Path
    path=Path(backup).expanduser().resolve()
    if not path.is_file(): raise ValueError('backup_missing')
    db=sqlite3.connect(path.as_uri()+'?mode=ro',uri=True)
    try:
        db.execute('PRAGMA query_only=ON')
        db.execute('BEGIN')
        return _rehearse_in_read_transaction(db,catalogue_file,now_ms=now_ms)
    finally:
        db.close()
