"""Temporary database + memory only; never use player data in this test."""
import copy
import hashlib
import json
import sqlite3
import sys
import tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1] / 'server'))
from business_migration_plan import plan_backup, _plan_in_read_transaction
from business_migration_rehearsal import rehearse, rehearse_snapshot_roundtrip, rehearse_backup_consistent, _rehearse_in_read_transaction

NOW=1700000000000

def fail(plan,code):
    try: rehearse(plan)
    except ValueError as e: assert str(e)==code,(str(e),code)
    else: raise AssertionError(f'expected {code}')

with tempfile.TemporaryDirectory(prefix='business-shadow-rehearsal-') as tmp:
    path=Path(tmp)/'backup.sqlite'
    db=sqlite3.connect(path)
    db.execute('CREATE TABLE accounts(login_key TEXT PRIMARY KEY,state_json TEXT,revision INTEGER)')
    first={'id':0,'last':NOW-100000,'acc':850,'closed':True,'extra':{'private':'untouched','values':[1,2,None]}}
    second={'id':1,'last':NOW-200000,'acc':100,'closed':False,'extra':[{'a':1}]}
    state=lambda cash,k:json.dumps({'money':cash,'kiosks':k,'inventory':{'water':2}},ensure_ascii=False)
    db.executemany('INSERT INTO accounts VALUES (?,?,?)',[
      ('alice',state(10000,[second,first]),2),('bob',state(123,[]),4),('newbie',None,0)])
    db.commit();db.close()
    before=hashlib.sha256(path.read_bytes()).hexdigest()
    plan=plan_backup(path,now_ms=NOW);original=copy.deepcopy(plan)
    db=sqlite3.connect(f'{path.as_uri()}?mode=ro',uri=True)
    snapshots={name:{'revision':revision,'state_json':raw} for name,raw,revision in db.execute('SELECT login_key,state_json,revision FROM accounts')}
    db.close();original_snapshots=copy.deepcopy(snapshots)
    result=rehearse(plan)
    assert result=={'accounts':3,'owned_kiosks':2,'migration_enabled':False,'storage':'memory_only'}
    assert plan==original and hashlib.sha256(path.read_bytes()).hexdigest()==before
    assert 'alice' not in json.dumps(result) and 'untouched' not in json.dumps(result)
    full=rehearse_snapshot_roundtrip(plan,snapshots)
    assert full=={**result,'full_snapshots_checked':2} and snapshots==original_snapshots and plan==original
    consistent=rehearse_backup_consistent(path,now_ms=NOW)
    assert consistent=={**full,'plan_fingerprint':plan['fingerprint']}
    assert hashlib.sha256(path.read_bytes()).hexdigest()==before
    assert 'alice' not in json.dumps(full) and 'untouched' not in json.dumps(full)
    def fail_full(p,s,code):
        try: rehearse_snapshot_roundtrip(p,s)
        except ValueError as e: assert str(e)==code,(str(e),code)
        else: raise AssertionError(f'expected {code}')
    edited=copy.deepcopy(snapshots);edited['alice']['revision']+=1;fail_full(plan,edited,'snapshot_revision_mismatch')
    edited=copy.deepcopy(snapshots);edited['alice']['state_json']=state(999999,[second,first]);fail_full(plan,edited,'snapshot_hash_mismatch')
    edited=copy.deepcopy(snapshots);del edited['bob'];fail_full(plan,edited,'snapshot_accounts_mismatch')
    edited=copy.deepcopy(snapshots);edited['newbie']['state_json']=state(0,[]);fail_full(plan,edited,'snapshot_hash_mismatch')
    changed_plan=copy.deepcopy(plan);changed_plan['accounts'][0]['kiosks'][0]['acc']+=1
    fail_full(changed_plan,snapshots,'snapshot_kiosks_mismatch')
    changed_plan=copy.deepcopy(plan);changed_plan['accounts'][0]['kiosks'][0]['extra']=[{'a':True}]
    fail_full(changed_plan,snapshots,'snapshot_kiosks_mismatch')
    altered=copy.deepcopy(plan);altered['accounts'][1]['kiosks']=[copy.deepcopy(first)]
    fail(altered,'invalid_kiosk')
    altered=copy.deepcopy(plan);altered['owned_kiosks']=1;fail(altered,'count_mismatch')
    altered=copy.deepcopy(plan);altered['accounts'][0]['kiosks'][0]['acc']=-1;fail(altered,'invalid_kiosk')
    altered=copy.deepcopy(plan);altered['accounts'][0]['kiosks'][0]['closed']=1;fail(altered,'invalid_kiosk')
    altered=copy.deepcopy(plan);altered['accounts'][0]['login']='Alice';fail(altered,'invalid_account')
    altered=copy.deepcopy(plan);altered['accounts'][0]['snapshot_sha256']=None;fail(altered,'missing_snapshot')
    altered=copy.deepcopy(plan);altered['accounts'][0]['snapshot_sha256']='x'*64;fail(altered,'invalid_snapshot_hash')
    altered=copy.deepcopy(plan);altered['accounts'].append(copy.deepcopy(altered['accounts'][0]));fail(altered,'invalid_account')
    assert hashlib.sha256(path.read_bytes()).hexdigest()==before
# Two independent WAL connections: a writer commits after the read snapshot.
# The planner AND rehearsal must both see that same old snapshot and history.
with tempfile.TemporaryDirectory(prefix='business-consistent-read-') as tmp:
    path=Path(tmp)/'backup.sqlite'
    writer=sqlite3.connect(path);writer.execute('PRAGMA journal_mode=WAL')
    writer.execute('CREATE TABLE accounts(login_key TEXT PRIMARY KEY,state_json TEXT,revision INTEGER)')
    writer.execute('CREATE TABLE business_requests(actor TEXT,payload TEXT)')
    writer.execute('INSERT INTO accounts VALUES (?,?,?)',('alice',json.dumps({'money':100,'kiosks':[]}),1))
    writer.execute("INSERT INTO business_requests VALUES ('alice','before')");writer.commit()
    reader=sqlite3.connect(path.as_uri()+'?mode=ro',uri=True);reader.execute('PRAGMA query_only=ON');reader.execute('BEGIN')
    old=_plan_in_read_transaction(reader,now_ms=NOW)
    writer.execute('UPDATE accounts SET state_json=?,revision=2 WHERE login_key=?',(json.dumps({'money':20,'kiosks':[]}), 'alice'))
    writer.execute("UPDATE business_requests SET payload='after'");writer.commit()
    during=_rehearse_in_read_transaction(reader,now_ms=NOW)
    assert during['plan_fingerprint']==old['fingerprint'] and during['full_snapshots_checked']==1
    reader.close()
    after=rehearse_backup_consistent(path,now_ms=NOW)
    assert after['plan_fingerprint']!=during['plan_fingerprint']
    raw=writer.execute('SELECT state_json,revision FROM accounts').fetchone()
    assert json.loads(raw[0])['money']==20 and raw[1]==2
    writer.close()
    test=sqlite3.connect(':memory:')
    try:
        try: _plan_in_read_transaction(test,now_ms=NOW)
        except ValueError as e: assert str(e)=='read_transaction_required'
        else: raise AssertionError('unprotected connection accepted')
    finally: test.close()
print('✓ имитация переноса: обратимый снимок, неизменность источника и согласованное чтение при конкурентной записи')
