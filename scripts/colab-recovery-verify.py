#!/usr/bin/env python3
"""Verify a recovered database using isolated temporary copies, never install it."""
import hashlib
from contextlib import closing
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time
import urllib.request

CANDIDATE = Path(os.environ['LOS_CANDIDATE']).resolve() if os.environ.get('LOS_CANDIDATE') else None
SERVER = Path(os.environ.get('LOS_SERVER_DIR', '/content/drive/MyDrive/los-gorod/app/server')).resolve()

ACCOUNT_TEST = r'''
const Database = require(process.env.DB_MODULE);
const {createAccountStore} = require(process.env.STORE_MODULE);
const crypto = require('crypto');
const db = new Database(process.env.TEST_DB);
try {
  const store = createAccountStore(db);
  const rows = db.prepare('SELECT login_key,state_json,revision FROM accounts NOT INDEXED').all();
  let checked = 0, empty = 0;
  for (const row of rows) {
    if (row.state_json === null) { empty++; continue; }
    const state = JSON.parse(row.state_json);
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw Error('invalid saved account');
    const result = store.save(row.login_key, state, row.revision, crypto.randomUUID());
    if (!result.ok || result.revision !== row.revision + 1) throw Error('account save failed');
    const after = db.prepare('SELECT state_json,revision FROM accounts WHERE login_key=?').get(row.login_key);
    if (after.revision !== row.revision+1 || JSON.stringify(JSON.parse(after.state_json)) !== JSON.stringify(state)) throw Error('snapshot mismatch');
    checked++;
  }
  if (db.pragma('integrity_check', {simple:true}) !== 'ok') throw Error('integrity check failed');
  console.log(JSON.stringify({checked, empty}));
} finally {db.close();}
'''

WS_TEST = r'''
const WebSocket = require(process.env.WS_MODULE);
const crypto = require('crypto');
const name = 'Rec' + crypto.randomBytes(5).toString('hex');
const password = 'temporary-' + crypto.randomBytes(16).toString('hex');
function session(mode) {
  return new Promise((resolve,reject) => {
    const ws = new WebSocket('ws://127.0.0.1:' + process.env.PORT);
    let phase='hello';
    const timer=setTimeout(()=>{ws.terminate();reject(Error('timeout'));},15000);
    const fail=()=>{clearTimeout(timer);ws.terminate();reject(Error('socket failed'));};
    ws.on('error',fail);
    ws.on('close',()=>{if(phase!=='done') fail();});
    ws.on('message',raw=>{
      let msg;try{msg=JSON.parse(String(raw));}catch{return;}
      if(msg.type==='error') return fail();
      if(phase==='hello' && msg.type==='hello') {
        if(msg.accounts!==1 || msg.maintenance===true) return fail();
        phase='login'; ws.send(JSON.stringify({type:'login',mode,name,password,gender:'m'}));
      } else if(phase==='login' && msg.type==='login_success') {
        if(mode==='login') {
          if(!msg.accountState || msg.accountState.money!==123456 || msg.accountRevision!==1) return fail();
          phase='done'; clearTimeout(timer); ws.close(); return resolve();
        }
        phase='save'; ws.send(JSON.stringify({type:'account_save',revision:msg.accountRevision,saveId:crypto.randomUUID(),state:{money:123456}}));
      } else if(phase==='save' && msg.type==='account_saved') {
        if(!msg.ok || msg.revision!==1) return fail();
        phase='done'; clearTimeout(timer); ws.close(); resolve();
      }
    });
  });
}
(async()=>{await session('register');await session('login');console.log('ok');})().catch(()=>{console.error('isolated connection or save failed');process.exitCode=1});
'''


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def main():
    if CANDIDATE is None or not CANDIDATE.name.startswith('recovery-candidate-') or not CANDIDATE.is_file():
        raise RuntimeError('Восстановленная копия не найдена.')
    if not (SERVER / 'server.js').is_file() or not (SERVER / 'account-store.cjs').is_file():
        raise RuntimeError('Не найдены файлы сервера в папке app/server; живой сервер не запущен.')
    node = shutil.which('node')
    if not node:
        raise RuntimeError('Node.js не найден; ничего не менялось.')
    for suffix in ('-wal', '-shm', '-journal'):
        sidecar = Path(str(CANDIDATE) + suffix)
        if sidecar.exists():
            raise RuntimeError('Рядом с кандидатом обнаружен журнал SQLite. Не используйте эту копию до проверки.')
    original = digest(CANDIDATE)
    with tempfile.TemporaryDirectory(prefix='los-verify-') as tmpstr:
        tmp = Path(tmpstr)
        account_db, server_db = tmp / 'accounts.db', tmp / 'server.db'
        for target in (account_db, server_db):
            shutil.copyfile(CANDIDATE, target)
            if digest(target) != original:
                raise RuntimeError('Не удалось точно скопировать кандидата.')
        with closing(sqlite3.connect(account_db.as_uri() + '?mode=ro', uri=True)) as db:
            if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
                raise RuntimeError('Проверка целостности кандидата не прошла.')
            if db.execute('PRAGMA foreign_key_check').fetchone():
                raise RuntimeError('Обнаружены нарушения ссылок в базе.')
            accounts = db.execute('SELECT COUNT(*) FROM accounts').fetchone()[0]
            players = db.execute('SELECT COUNT(*) FROM players').fetchone()[0]
            unlinked = db.execute('SELECT COUNT(*) FROM accounts a LEFT JOIN players p ON p.name=a.display_name WHERE p.id IS NULL').fetchone()[0]
            print('Копия: целостность ok; аккаунтов:', accounts, 'игроков:', players, 'аккаунтов без записи игрока:', unlinked, flush=True)
        env = {'PATH': os.environ.get('PATH', '/usr/bin:/bin'), 'HOME': str(tmp), 'LANG': 'C.UTF-8',
               'DB_MODULE': str(SERVER / 'node_modules/better-sqlite3'), 'STORE_MODULE': str(SERVER / 'account-store.cjs'),
               'WS_MODULE': str(SERVER / 'node_modules/ws'), 'TEST_DB': str(account_db),
               'NODE_PATH': str(SERVER / 'node_modules')}
        result = subprocess.run([node, '-e', ACCOUNT_TEST], cwd=str(SERVER), env=env, capture_output=True, text=True, timeout=120)
        if result.returncode:
            raise RuntimeError('Не прошла пробная запись истории на временной копии; исходные файлы не менялись.')
        info = json.loads(result.stdout.strip().splitlines()[-1])
        print('Пробная запись существующих аккаунтов только на временной копии:', info['checked'], 'без снимка:', info['empty'], flush=True)
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
        instance = secrets.token_hex(16)
        env.update({'PORT': str(port), 'HOST': '127.0.0.1', 'DB_FILE': str(server_db), 'LOS_RUNTIME_ID': instance,
                    'ADMIN_TOKEN': secrets.token_urlsafe(32), 'LOS_PUBLIC_URL_ONLY': '1', 'PUBLIC_URL': '', 'GH_TOKEN': ''})
        logpath = tmp / 'server.log'
        with logpath.open('wb') as log:
            server = subprocess.Popen([node, str(SERVER / 'server.js')], cwd=str(SERVER), env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
            try:
                deadline = time.monotonic() + 35
                while time.monotonic() < deadline:
                    if server.poll() is not None:
                        raise RuntimeError('Тестовый сервер завершился до запуска; игровая база не менялась.')
                    try:
                        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
                        with opener.open('http://127.0.0.1:' + str(port) + '/version', timeout=1) as response:
                            data = json.load(response)
                        if data.get('server') == 'los-gorod' and data.get('instance') == instance:
                            break
                    except (OSError, ValueError):
                        pass
                    time.sleep(.25)
                else:
                    raise RuntimeError('Тестовый сервер не ответил; игровая база не менялась.')
                result = subprocess.run([node, '-e', WS_TEST], cwd=str(SERVER), env=env, capture_output=True, text=True, timeout=45)
                if result.returncode or result.stdout.strip() != 'ok' or server.poll() is not None:
                    raise RuntimeError('Пробный вход или сохранение не прошли; игровая база не менялась.')
                print('Тестовый сервер: регистрация, сохранение и повторный вход прошли.', flush=True)
            finally:
                server.terminate()
                try: server.wait(timeout=10)
                except subprocess.TimeoutExpired: server.kill(); server.wait(timeout=5)
        with closing(sqlite3.connect(server_db.as_uri() + '?mode=ro', uri=True)) as db:
            if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
                raise RuntimeError('Копия после теста не прошла проверку SQLite.')
        if digest(CANDIDATE) != original:
            raise RuntimeError('ВНИМАНИЕ: исходный кандидат изменился; не используйте его.')
        print('Кандидат не изменён. Пробный аккаунт был только во временной копии.', flush=True)
        print('В основную игру ничего не установлено. Сервер пока не включать.', flush=True)


if __name__ == '__main__':
    try:
        main()
    except RuntimeError as error:
        print('Проверка остановлена:', error)
    except Exception:
        print('Проверка остановлена: ошибка локальной проверки. Игровая база не изменена.')
