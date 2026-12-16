#!/usr/bin/env python3
# Recovery tests use temporary synthetic SQLite databases only.
import tempfile, pathlib, sqlite3, importlib.util, contextlib, io, hashlib, json
spec=importlib.util.spec_from_file_location('rec','scripts/colab-recover-candidate.py'); rec=importlib.util.module_from_spec(spec);spec.loader.exec_module(rec)
with tempfile.TemporaryDirectory() as t:
 root=pathlib.Path(t); f=root/'forensic-test'; f.mkdir(); d=root/'data';d.mkdir(); db=sqlite3.connect(f/'game.db')
 db.executescript('''CREATE TABLE players(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, money INTEGER);
 CREATE TABLE accounts(login_key TEXT PRIMARY KEY, state_json TEXT, revision INTEGER);
 CREATE TABLE account_revisions(login_key TEXT NOT NULL, revision INTEGER NOT NULL, state_json TEXT NOT NULL, PRIMARY KEY(login_key,revision));
 CREATE TABLE bank_balances(login_key TEXT PRIMARY KEY, balance INTEGER NOT NULL);
 CREATE INDEX idx_banks ON bank_balances(balance);
 INSERT INTO players VALUES(9,'A',100); INSERT INTO players VALUES(17,'B',200);
 INSERT INTO accounts VALUES('a','{"money":100}', 2);
 INSERT INTO account_revisions VALUES('a',1,'{"money":90}');
 INSERT INTO account_revisions VALUES('a',2,'{"money":100}');
 INSERT INTO account_revisions VALUES('a',3,CAST(X'FF' AS TEXT));
 INSERT INTO bank_balances VALUES('a',1000);
 UPDATE sqlite_sequence SET seq=99 WHERE name='players';''');db.commit();db.close()
 before=hashlib.sha256((f/'game.db').read_bytes()).hexdigest();rec.FORENSIC=f;rec.DATA=d; out=io.StringIO()
 with contextlib.redirect_stdout(out):rec.main()
 print(out.getvalue()); assert 'прочитано: 2 не прочитано: 1' in out.getvalue();assert 'целостности: ok' in out.getvalue()
 assert hashlib.sha256((f/'game.db').read_bytes()).hexdigest()==before
 target=list(root.glob('recovery-candidate-*.db'))[0]; c=sqlite3.connect(target);assert c.execute('PRAGMA integrity_check').fetchone()==('ok',);assert c.execute('select count(*) from account_revisions').fetchone()[0]==2;assert c.execute('select seq from sqlite_sequence where name="players"').fetchone()[0]==99;assert c.execute('select count(*) from accounts').fetchone()[0]==1;c.close()
 print('✓ fixture: verified source unchanged, partial corrupted history, indexes and sequence')

import tempfile,pathlib,sqlite3,importlib.util,io,contextlib,hashlib,os,shutil
spec=importlib.util.spec_from_file_location('r','scripts/colab-recover-candidate.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
with tempfile.TemporaryDirectory() as t:
 root=pathlib.Path(t); f=root/'forensic-test';f.mkdir(); d=root/'data';d.mkdir(); p=f/'game.db';c=sqlite3.connect(p)
 c.executescript('''PRAGMA page_size=1024; CREATE TABLE players(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, money INTEGER); CREATE TABLE accounts(login_key TEXT PRIMARY KEY,state_json TEXT,revision INTEGER); CREATE TABLE account_revisions(login_key TEXT NOT NULL,revision INTEGER NOT NULL,state_json TEXT NOT NULL,PRIMARY KEY(login_key,revision)); INSERT INTO players VALUES(8,'alpha',123); INSERT INTO accounts VALUES('alpha','{"money":123}',3); INSERT INTO account_revisions VALUES('alpha',2,'{"money":122}'); INSERT INTO account_revisions VALUES('alpha',3,'{"money":123}');''');c.commit()
 page=c.execute("select rootpage from sqlite_schema where name='sqlite_autoindex_players_1'").fetchone()[0];c.close()
 with p.open('r+b') as fh: fh.seek((page-1)*1024);fh.write(b'\xff')
 damaged=hashlib.sha256(p.read_bytes()).hexdigest(); r.FORENSIC=f;r.DATA=d;out=io.StringIO()
 with contextlib.redirect_stdout(out):r.main()
 print(out.getvalue());assert 'Проверка целостности: ok' in out.getvalue();assert 'прочитано: 2 не прочитано: 0' in out.getvalue();assert hashlib.sha256(p.read_bytes()).hexdigest()==damaged
 c=sqlite3.connect(list(root.glob('recovery-candidate-*.db'))[0]);assert c.execute('select name from players where name=?',('alpha',)).fetchone()==('alpha',); assert c.execute('pragma integrity_check').fetchall()==[('ok',)];c.close()
 print('✓ physical corruption of players index; candidate rebuilds it without changing original')
with tempfile.TemporaryDirectory() as t:
 root=pathlib.Path(t);f=root/'forensic-wal'; f.mkdir(); d=root/'data';d.mkdir();c=sqlite3.connect(f/'game.db'); c.execute('pragma journal_mode=wal'); c.execute('pragma wal_autocheckpoint=0');c.executescript('''CREATE TABLE players(id INTEGER PRIMARY KEY,name TEXT UNIQUE); CREATE TABLE accounts(login_key TEXT PRIMARY KEY,state_json TEXT,revision INTEGER); CREATE TABLE account_revisions(login_key TEXT NOT NULL,revision INTEGER NOT NULL,state_json TEXT NOT NULL,PRIMARY KEY(login_key,revision));''');c.execute("insert into players values(1,'a')");c.execute("insert into accounts values('a','{\"money\":42}',1)");c.execute("insert into account_revisions values('a',1,'{\"money\":42}')");c.commit();assert (f/'game.db-wal').stat().st_size>0
 r.FORENSIC=f;r.DATA=d;before={p.name:hashlib.sha256(p.read_bytes()).digest() for p in f.iterdir()};out=io.StringIO()
 with contextlib.redirect_stdout(out):r.main()
 print(out.getvalue()); assert 'целостности: ok' in out.getvalue();assert before=={p.name:hashlib.sha256(p.read_bytes()).digest() for p in f.iterdir()}; c2=sqlite3.connect(list(root.glob('recovery-candidate-*.db'))[0]);assert c2.execute('select count(*) from players').fetchone()[0]==1;c2.close();c.close();print('✓ WAL read from copied DB; original source/sidecars unchanged')

import tempfile, pathlib, sqlite3, importlib.util, contextlib, io, hashlib, json
spec=importlib.util.spec_from_file_location('rec','scripts/colab-recover-candidate.py'); r=importlib.util.module_from_spec(spec); spec.loader.exec_module(r)
with tempfile.TemporaryDirectory() as d:
 root=pathlib.Path(d); f=root/'forensic-fixture';f.mkdir();(root/'data').mkdir();path=f/'game.db';db=sqlite3.connect(path)
 db.executescript('''PRAGMA page_size=1024; CREATE TABLE players(id INTEGER PRIMARY KEY,name TEXT UNIQUE); CREATE TABLE accounts(login_key TEXT PRIMARY KEY,state_json TEXT,revision INTEGER); CREATE TABLE account_revisions(login_key TEXT NOT NULL,revision INTEGER NOT NULL,state_json TEXT NOT NULL,PRIMARY KEY(login_key,revision)); INSERT INTO players VALUES(1,'a'); INSERT INTO accounts VALUES('a','{"money":42}',200);''')
 db.executemany('INSERT INTO account_revisions VALUES(?,?,?)',[('a',i,json.dumps({'money':i,'extra':'x'*100})) for i in range(150)]);db.commit()
 pages=db.execute("select pageno from dbstat where name='account_revisions' and pagetype='leaf' order by pageno").fetchall();assert len(pages)>2;page=pages[len(pages)//2][0];db.close()
 with path.open('r+b') as out:out.seek((page-1)*1024);out.write(b'\xff')
 before=hashlib.sha256(path.read_bytes()).digest(); r.FORENSIC=f;r.DATA=root/'data';capture=io.StringIO()
 with contextlib.redirect_stdout(capture):r.main()
 print(capture.getvalue());candidate=list(root.glob('recovery-candidate-*.db'));assert len(candidate)==1
 db=sqlite3.connect(candidate[0]);n=db.execute('select count(*) from account_revisions').fetchone()[0];assert 0<n<150;assert db.execute('pragma integrity_check').fetchall()==[('ok',)];db.close();assert hashlib.sha256(path.read_bytes()).digest()==before; print('✓ physical history page corruption, partial history recovered and DB verified')
