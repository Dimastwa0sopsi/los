#!/usr/bin/env python3
# Uses a local disposable server and database; never touches real saves.
import tempfile,pathlib,shutil,subprocess,os,time,urllib.request,sqlite3,hashlib,contextlib,io,importlib.util,socket
root=pathlib.Path.cwd(); spec=importlib.util.spec_from_file_location('ver','scripts/colab-recovery-verify.py');v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v)
with tempfile.TemporaryDirectory() as folder:
 t=pathlib.Path(folder);server=t/'server';shutil.copytree(root/'server',server,ignore=shutil.ignore_patterns('__pycache__'));(server/'package.json').write_text('{"type":"commonjs"}');(server/'node_modules').symlink_to(root/'node_modules');db=t/'recovery-candidate-test.db'; env={'PATH':os.environ['PATH'],'HOME':str(t),'PORT':'5299','HOST':'127.0.0.1','DB_FILE':str(db),'ADMIN_TOKEN':'test-only'}
 with socket.socket() as sock:
  sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env['PORT']=str(port)
 p=subprocess.Popen(['node',str(server/'server.js')],env=env,cwd=server,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  for _ in range(100):
   try: urllib.request.urlopen('http://127.0.0.1:'+str(port)+'/version',timeout=.2); break
   except OSError: time.sleep(.1)
  else: raise RuntimeError('server failed')
 finally:p.terminate();p.wait(5)
 with sqlite3.connect(db) as c:
  c.execute("INSERT INTO accounts(login_key,display_name,password_hash,state_json,revision) VALUES(?,?,?,?,?)",('old','Old','mock-hash','{\"money\":100}',2));c.execute("INSERT INTO players(name,money,updated_at) VALUES(?,?,?)",('Old',100,0));c.commit()
 c.close(); sqlite3.connect(db).execute('PRAGMA wal_checkpoint(TRUNCATE)').connection.close(); before=hashlib.sha256(db.read_bytes()).hexdigest();v.CANDIDATE=db;v.SERVER=server;out=io.StringIO()
 with contextlib.redirect_stdout(out):v.main()
 print(out.getvalue());assert 'Пробная запись существующих аккаунтов только на временной копии: 1' in out.getvalue();assert 'повторный вход прошли' in out.getvalue();assert hashlib.sha256(db.read_bytes()).hexdigest()==before
 print('✓ candidate unchanged, old snapshot save, server authentication and save over real websocket')
