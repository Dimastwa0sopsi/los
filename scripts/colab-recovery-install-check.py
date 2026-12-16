#!/usr/bin/env python3
"""Recovery installation tests on disposable SQLite databases only."""
from contextlib import redirect_stdout
import hashlib, importlib.util, io, os, pathlib, shutil, sqlite3, tempfile
from unittest.mock import patch


def module(name, path):
    spec=importlib.util.spec_from_file_location(name,path); mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod);return mod
rec=module('recovery_tool','scripts/colab-recover-candidate.py')
install=module('install_tool','scripts/colab-recovery-install.py')
with tempfile.TemporaryDirectory(prefix='los-install-check-') as temp:
    root=pathlib.Path(temp); data=root/'data';data.mkdir(); forensic=root/'forensic-sample'; forensic.mkdir(); source=root/'source.db'
    conn=sqlite3.connect(source);conn.execute('PRAGMA journal_mode=WAL');conn.execute('PRAGMA wal_autocheckpoint=0')
    conn.executescript('''CREATE TABLE players(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,money INTEGER);
    CREATE TABLE accounts(login_key TEXT PRIMARY KEY,display_name TEXT,state_json TEXT,revision INTEGER);
    CREATE TABLE account_revisions(login_key TEXT NOT NULL,revision INTEGER NOT NULL,state_json TEXT NOT NULL,PRIMARY KEY(login_key,revision));
    INSERT INTO players VALUES(1,'Kitty',42); INSERT INTO accounts VALUES('kitty','Kitty','{"money":42}',1);
    INSERT INTO accounts VALUES('missing','Missing','{"money":99}',1);
    INSERT INTO account_revisions VALUES('kitty',1,'{"money":42}');''');conn.commit()
    for n in ('game.db','game.db-wal','game.db-shm'):
        src=pathlib.Path(str(source)+n[len('game.db'):]);
        if src.exists():shutil.copyfile(src,data/n);shutil.copyfile(src,forensic/n)
    conn.close()
    rec.FORENSIC=forensic;rec.DATA=data
    with redirect_stdout(io.StringIO()):rec.main()
    candidate=next(root.glob('recovery-candidate-*.db')); install.DATA=data;install.CANDIDATE=candidate
    publisher=b'verified server';install.SERVER_SHA256=hashlib.sha256(publisher).hexdigest()
    def request(*a,**k):return io.BytesIO(publisher)
    # Verify that changed current data does not install over newer progress.
    with sqlite3.connect(data/'game.db') as db:db.execute('UPDATE players SET money=money+1');db.commit()
    current={n:hashlib.sha256((data/n).read_bytes()).digest() for n in install.FILES if (data/n).exists()}
    with patch.object(install.urllib.request,'urlopen',request),redirect_stdout(io.StringIO()):
        try:install.main();raise AssertionError('changed database accepted')
        except RuntimeError as error:assert 'изменились' in str(error)
    assert current=={n:hashlib.sha256((data/n).read_bytes()).digest() for n in install.FILES if (data/n).exists()}
    # Restore fixture data from frozen copies; no actual user data is present.
    for n in install.FILES:
        p=data/n
        if p.exists():p.unlink()
        if (forensic/n).exists():shutil.copyfile(forensic/n,p)
    expected={n:hashlib.sha256((data/n).read_bytes()).hexdigest() for n in install.FILES if (data/n).exists()}
    real_replace=os.replace
    def failed_replace(src,dst):
        if pathlib.Path(src).name.startswith('.recovered-'):
            raise OSError('synthetic install failure')
        return real_replace(src,dst)
    with patch.object(install.urllib.request,'urlopen',request),patch.object(install.os,'replace',failed_replace),redirect_stdout(io.StringIO()):
        try:install.main();raise AssertionError('failed replacement accepted')
        except OSError:pass
    assert expected=={n:hashlib.sha256((data/n).read_bytes()).hexdigest() for n in install.FILES if (data/n).exists()}, 'failed installation must restore sidecars'
    output=io.StringIO()
    with patch.object(install.urllib.request,'urlopen',request),redirect_stdout(output):install.main()
    print(output.getvalue());assert 'Восстановленная база установлена' in output.getvalue()
    assert hashlib.sha256((data/'game.db').read_bytes()).digest()==hashlib.sha256(candidate.read_bytes()).digest()
    assert not (data/'game.db-wal').exists() and not (data/'game.db-shm').exists()
    backups=list(root.glob('before-recovery-install-*'));assert len(backups)==3
    successful=next(b for b in backups if (b/'game.db-wal.original').exists())
    assert all(hashlib.sha256((successful/n).read_bytes()).hexdigest()==v for n,v in expected.items())
    with sqlite3.connect(data/'game.db') as db:
        assert db.execute('PRAGMA integrity_check').fetchall()==[('ok',)]
        assert db.execute('SELECT COUNT(*) FROM accounts').fetchone()[0]==2
    print('✓ changed source refused; old database and WAL preserved; matching candidate installed')
