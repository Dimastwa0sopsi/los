"""Rehearse plan against disposable databases; no live data or writes by planner."""
import hashlib
import json
import os
import sqlite3
import sys
import tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1] / 'server'))
from business_migration_plan import plan_backup

NOW=1700000000000

def digest(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def expect(path, code):
    try: plan_backup(path,now_ms=NOW)
    except ValueError as e: assert str(e)==code,(str(e),code)
    else: raise AssertionError(f'expected {code}')
def state(kiosks): return json.dumps({'money':10000,'kiosks':kiosks,'health':42},ensure_ascii=False)

with tempfile.TemporaryDirectory(prefix='business-plan-') as tmp:
    path=os.path.join(tmp,'copy.sqlite')
    db=sqlite3.connect(path)
    db.execute('CREATE TABLE accounts(login_key TEXT PRIMARY KEY,state_json TEXT,revision INTEGER)')
    old={'id':0,'last':NOW-100000,'acc':850,'closed':True,'extra':{'keep':123}}
    db.execute('INSERT INTO accounts VALUES (?,?,?)',('alice',state([old]),2))
    db.execute('INSERT INTO accounts VALUES (?,?,?)',('bob',state([]),5))
    db.execute('INSERT INTO accounts VALUES (?,?,?)',('newbie',None,0))
    db.commit()
    before=digest(path)
    result=plan_backup(path,now_ms=NOW)
    assert digest(path)==before, 'planner must not write the backup'
    assert result['owned_kiosks']==1
    assert result['accounts'][0]['kiosks']==[old], 'income and unknown fields preserved without payout'
    assert result['accounts'][0]['revision']==2
    assert plan_backup(path,now_ms=NOW)['fingerprint']==result['fingerprint']
    # A modified snapshot or revision invalidates the plan fingerprint.
    db.execute('UPDATE accounts SET revision=3 WHERE login_key="alice"');db.commit()
    assert plan_backup(path,now_ms=NOW)['fingerprint']!=result['fingerprint']
    db.execute('UPDATE accounts SET state_json=? WHERE login_key="bob"',(state([old]),));db.commit();expect(path,'duplicate_kiosk')
    db.execute('UPDATE accounts SET state_json=? WHERE login_key="bob"',(state([]),))
    db.execute('UPDATE accounts SET state_json=? WHERE login_key="alice"',(state([old,old]),));db.commit();expect(path,'duplicate_kiosk')
    db.execute('UPDATE accounts SET state_json=? WHERE login_key="alice"',(state([{**old,'id':999999}]),));db.commit();expect(path,'invalid_kiosk')
    db.execute('UPDATE accounts SET state_json=? WHERE login_key="alice"',(state([{**old,'last':NOW+1}]),));db.commit();expect(path,'invalid_income')
    db.execute('UPDATE accounts SET state_json=? WHERE login_key="alice"',('{"money":1,"money":2,"kiosks":[]}',));db.commit();expect(path,'invalid_snapshot')
    db.execute('UPDATE accounts SET state_json=? WHERE login_key="alice"',(state([old]),))
    db.execute('CREATE TABLE auction_lots(status TEXT, receipt BLOB)');db.execute("INSERT INTO auction_lots VALUES ('active',X'0001')");db.commit();expect(path,'active_auction')
    db.execute("UPDATE auction_lots SET status='unexpected'");db.commit();expect(path,'invalid_auction_status')
    db.execute('UPDATE auction_lots SET status=NULL');db.commit();expect(path,'invalid_auction_status')
    db.execute("UPDATE auction_lots SET status='sold'");db.commit()
    prior=plan_backup(path,now_ms=NOW)['fingerprint']
    db.execute("UPDATE auction_lots SET receipt=X'0002'");db.commit()
    assert plan_backup(path,now_ms=NOW)['fingerprint']!=prior, 'historic auction data must affect fingerprint'
    db.execute('CREATE TABLE auction_requests(actor TEXT, payload TEXT)');db.execute('INSERT INTO auction_requests VALUES (?,?)',('alice','private'))
    db.commit();prior=plan_backup(path,now_ms=NOW)['fingerprint']
    db.execute('UPDATE auction_requests SET payload=?',('changed',));db.commit()
    assert plan_backup(path,now_ms=NOW)['fingerprint']!=prior, 'historic request data must affect fingerprint'
    db.execute('DELETE FROM auction_lots');db.execute('CREATE TABLE business_registry(business_id TEXT,owner TEXT,stock INTEGER)');db.execute("INSERT INTO business_registry VALUES ('kiosk:0','alice',100)");db.commit();expect(path,'registry_not_empty')
    db.execute('DELETE FROM business_registry');db.execute('CREATE TABLE business_deliveries(status TEXT)');db.execute("INSERT INTO business_deliveries VALUES ('open')");db.commit();expect(path,'deliveries_present')
    db.execute('DELETE FROM business_deliveries')
    db.execute('CREATE TABLE direct_sync_locks(actor TEXT, phase TEXT)');db.execute("INSERT INTO direct_sync_locks VALUES ('alice','committed')");db.commit();expect(path,'direct_sync_locked')
    db.execute('DELETE FROM direct_sync_locks')
    db.execute('CREATE TABLE direct_business_offers(status TEXT, private TEXT)');db.execute("INSERT INTO direct_business_offers VALUES ('open','secret')");db.commit();expect(path,'direct_offer_open')
    db.execute("UPDATE direct_business_offers SET status='broken'");db.commit();expect(path,'invalid_direct_offer_status')
    db.execute("UPDATE direct_business_offers SET status='accepted'");db.commit()
    prior=plan_backup(path,now_ms=NOW)['fingerprint']
    db.execute("UPDATE direct_business_offers SET private='changed'");db.commit()
    assert plan_backup(path,now_ms=NOW)['fingerprint']!=prior, 'direct trade history must be included'
    db.execute('CREATE TABLE account_revisions(login_key TEXT, state_json TEXT)')
    db.execute("INSERT INTO account_revisions VALUES ('alice','private')");db.commit()
    prior=plan_backup(path,now_ms=NOW)['fingerprint']
    db.execute("UPDATE account_revisions SET state_json='changed'");db.commit()
    assert plan_backup(path,now_ms=NOW)['fingerprint']!=prior, 'account history must be included'
    db.execute('CREATE TABLE business_request_cancellations(actor TEXT, payload TEXT)')
    db.execute("INSERT INTO business_request_cancellations VALUES ('alice','first')");db.commit()
    prior=plan_backup(path,now_ms=NOW)['fingerprint']
    db.execute("UPDATE business_request_cancellations SET payload='second'");db.commit()
    assert plan_backup(path,now_ms=NOW)['fingerprint']!=prior, 'purchase cancellation history must be included'
    stable=digest(path);plan_backup(path,now_ms=NOW);assert digest(path)==stable, 'rehearsal must remain read-only'
    db.close()
    assert not os.path.exists(os.path.join(tmp,'missing.sqlite'))
    expect(os.path.join(tmp,'missing.sqlite'),'backup_missing')
print('✓ план переноса: только чтение, сохранение кассы, отпечаток и отказы при неоднозначности')
