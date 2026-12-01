"""Read-only, fail-closed migration rehearsal on a SQLite BACKUP.

Returns a private in-memory plan, not a migration. Never writes to the database,
settles old auctions, credits income or interprets conflicts. No live integration.
"""
import base64
import hashlib
import json
import math
import sqlite3
import unicodedata
from pathlib import Path

from audit_business_readiness import _integer, _load


def _digest(data):
    return hashlib.sha256(data.encode('utf-8')).hexdigest()


def _audit_table_fingerprint(db, table, tables):
    """Hash schema and every row without exposing historic transaction contents."""
    if table not in tables:
        return None
    # Names are fixed by the caller, not taken from input.
    columns = db.execute(f'PRAGMA table_info("{table}")').fetchall()
    schema = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
    if not columns or not schema or not isinstance(schema[0], str):
        raise ValueError('invalid_history_schema')
    def value(v):
        if v is None: return ['null']
        if isinstance(v, int): return ['int', str(v)]
        if isinstance(v, float):
            if not math.isfinite(v): raise ValueError('invalid_history_value')
            return ['float', v.hex()]
        if isinstance(v, str): return ['text', v]
        if isinstance(v, bytes): return ['blob', base64.b64encode(v).decode('ascii')]
        raise ValueError('invalid_history_value')
    rows = []
    for row in db.execute(f'SELECT * FROM "{table}"'):
        encoded=json.dumps([value(v) for v in row],ensure_ascii=False,separators=(',',':'))
        rows.append(_digest(encoded))
    # Sort the hashes (including duplicates) rather than depending on row order.
    payload={'schema':schema[0], 'columns':columns, 'rows':sorted(rows)}
    return _digest(json.dumps(payload,ensure_ascii=False,separators=(',',':')))


def _plan_in_read_transaction(db, catalogue_file=None, *, now_ms):
    # Internal helper: caller owns the read-only transaction and connection.
    if not db.in_transaction or db.execute('PRAGMA query_only').fetchone()[0] != 1:
        raise ValueError('read_transaction_required')
    if not _integer(now_ms, 0, 9007199254740991):
        raise ValueError('invalid_time')
    cat_path = Path(catalogue_file) if catalogue_file else Path(__file__).with_name('business-catalogue.json')
    raw_catalogue = cat_path.read_text(encoding='utf-8')
    catalogue = _load(raw_catalogue)
    if not isinstance(catalogue, dict) or type(catalogue.get('schema')) is not int or catalogue['schema'] != 1 or not isinstance(catalogue.get('businesses'), list):
        raise ValueError('invalid_catalogue')
    ids = set()
    for b in catalogue['businesses']:
        if not isinstance(b, dict) or not isinstance(b.get('id'), str) or b['id'] in ids:
            raise ValueError('invalid_catalogue')
        ids.add(b['id'])
    kiosk_ids = set()
    for bid in ids:
        if bid.startswith('kiosk:'):
            num = bid[6:]
            if not num.isascii() or not num.isdigit() or str(int(num)) != num or int(num) > 1000000:
                raise ValueError('invalid_catalogue')
            kiosk_ids.add(int(num))
    if not kiosk_ids:
        raise ValueError('invalid_catalogue')
    if db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
        raise ValueError('invalid_database')
    tables = {x[0] for x in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if 'accounts' not in tables or not {'login_key','state_json','revision'}.issubset({x[1] for x in db.execute('PRAGMA table_info(accounts)')}):
        raise ValueError('invalid_accounts_schema')
    # Old auction funds/escrow need explicit reconciliation before any migration.
    if 'auction_lots' in tables:
        if 'status' not in {x[1] for x in db.execute('PRAGMA table_info(auction_lots)')}:
            raise ValueError('invalid_auction_schema')
        if db.execute("SELECT 1 FROM auction_lots WHERE status IS NULL OR status NOT IN ('active','sold','unsold') LIMIT 1").fetchone():
            raise ValueError('invalid_auction_status')
        if db.execute("SELECT 1 FROM auction_lots WHERE status='active' LIMIT 1").fetchone():
            raise ValueError('active_auction')
    # Never silently overwrite or merge a pre-existing registry.
    if 'business_registry' in tables and db.execute('SELECT 1 FROM business_registry LIMIT 1').fetchone():
        raise ValueError('registry_not_empty')
    if 'business_deliveries' in tables and db.execute('SELECT 1 FROM business_deliveries LIMIT 1').fetchone():
        raise ValueError('deliveries_present')
    # A ready/committed lock or an open offer requires reconciliation, even
    # when its deadline has passed. This planner must never clear either.
    if 'direct_sync_locks' in tables and db.execute('SELECT 1 FROM direct_sync_locks LIMIT 1').fetchone():
        raise ValueError('direct_sync_locked')
    if 'direct_business_offers' in tables:
        if 'status' not in {x[1] for x in db.execute('PRAGMA table_info(direct_business_offers)')}:
            raise ValueError('invalid_direct_offer_schema')
        if db.execute("SELECT 1 FROM direct_business_offers WHERE status IS NULL OR status NOT IN ('open','accepted','cancelled','expired') LIMIT 1").fetchone():
            raise ValueError('invalid_direct_offer_status')
        if db.execute("SELECT 1 FROM direct_business_offers WHERE status='open' LIMIT 1").fetchone():
            raise ValueError('direct_offer_open')
    owners, accounts = {}, []
    for login, raw, rev in db.execute('SELECT login_key,state_json,revision FROM accounts ORDER BY login_key'):
        if not isinstance(login,str) or not login or len(login)>16 or unicodedata.normalize('NFKC',login).strip().lower()!=login or not _integer(rev,0,9007199254740991):
            raise ValueError('invalid_account')
        if raw is None:
            accounts.append({'login':login,'revision':rev,'snapshot_sha256':None,'kiosks':[]})
            continue
        try:
            state=_load(raw)
        except (TypeError,ValueError,RecursionError):
            raise ValueError('invalid_snapshot') from None
        if not isinstance(state,dict) or not isinstance(state.get('kiosks'),list) or not _integer(state.get('money')):
            raise ValueError('invalid_snapshot')
        entries=[]
        for k in state['kiosks']:
            if not isinstance(k,dict) or not _integer(k.get('id'),0,1000000) or k['id'] not in kiosk_ids:
                raise ValueError('invalid_kiosk')
            kid=k['id']
            if kid in owners:
                raise ValueError('duplicate_kiosk')
            if not _integer(k.get('last'),0,9007199254740991) or k['last']>now_ms or not _integer(k.get('acc')) or type(k.get('closed',False)) is not bool:
                raise ValueError('invalid_income')
            owners[kid]=login
            # Keep every original field verbatim; do not calculate or pay income.
            entries.append(k)
        accounts.append({'login':login,'revision':rev,'snapshot_sha256':_digest(raw),'kiosks':entries})
    # Historic operations affect reconciliation even when no active auction
    # is left. Their hashes are included without printing private records.
    history_tables=('auction_lots','auction_requests','auction_save_requests',
                    'business_registry','business_deliveries','business_requests','business_request_cancellations',
                    'direct_business_offers','direct_business_requests','direct_business_cancellations','direct_sync_locks',
                    'account_revisions','economy_operation_receipts','economy_operation_cancellations')
    history={name:_audit_table_fingerprint(db,name,tables) for name in history_tables}
    payload={'version':2,'catalogue_sha256':_digest(raw_catalogue),'accounts':accounts,'history':history}
    encoded=json.dumps(payload,ensure_ascii=False,sort_keys=True,separators=(',',':'))
    return {'fingerprint':_digest(encoded),'catalogue_sha256':payload['catalogue_sha256'], 'accounts':accounts,'owned_kiosks':len(owners)}


def plan_backup(backup, catalogue_file=None, *, now_ms):
    if not _integer(now_ms, 0, 9007199254740991):
        raise ValueError('invalid_time')
    path = Path(backup).expanduser().resolve()
    if not path.is_file():
        raise ValueError('backup_missing')
    db = sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)
    try:
        db.execute('PRAGMA query_only=ON')
        db.execute('BEGIN')
        return _plan_in_read_transaction(db,catalogue_file,now_ms=now_ms)
    finally:
        db.close()


if __name__ == '__main__':
    import argparse
    import time
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('backup',help='Путь к резервной копии SQLite, не к работающей базе')
    args=parser.parse_args()
    try:
        result=plan_backup(args.backup,now_ms=int(time.time()*1000))
        print(json.dumps({'fingerprint':result['fingerprint'],'catalogue_sha256':result['catalogue_sha256'],
                          'accounts':len(result['accounts']),'owned_kiosks':result['owned_kiosks'],
                          'migration_enabled':False},ensure_ascii=False,indent=2))
        print('Только проверка резервной копии: данные и доход не переносились.')
    except (OSError,sqlite3.Error,ValueError) as exc:
        raise SystemExit(f'Проверка отменена: {exc}')
