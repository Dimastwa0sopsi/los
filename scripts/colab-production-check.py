#!/usr/bin/env python3
"""Production Colab launcher regression using a temporary Drive and fake ngrok.

Runs the actual Node/WebSocket/SQLite server, panel and SQLite online backup.
The Python notebook environment and public tunnel are stand-ins, so this does
NOT prove connectivity from Google Colab or availability of the ngrok domain.
Use --widgets to exercise real ipywidgets if it is installed. With --package,
clone the published revision and perform the real npm ci before the smoke test;
LOS_BOOTSTRAP_CHECK_REF can select a branch for pre-release checks.
"""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import types
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
REAL_WIDGETS = '--widgets' in sys.argv
FULL_PACKAGE = '--package' in sys.argv
spec = importlib.util.spec_from_file_location('los_production_check', ROOT / 'server/colab_production.py')
prod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prod)
node = shutil.which('node')
assert node, 'Node is required'


def check_tunnel_logic(temp):
    class Conf:
        class PyngrokConfig:
            def __init__(self, **kwargs):
                self.__dict__.update(kwargs)
    class Process:
        def __init__(self):
            self.killed = []
        def kill_process(self, path):
            self.killed.append(path)
        def is_process_running(self, path):
            return path not in self.killed
    class Ngrok:
        def __init__(self, behavior):
            self.behavior = behavior
            self.calls, self.disconnected = [], []
        def connect(self, port, proto, pyngrok_config, **kwargs):
            self.calls.append((port, proto, kwargs, pyngrok_config))
            assert pyngrok_config.auth_token == '' and pyngrok_config.api_key == ''
            text = Path(pyngrok_config.config_path).read_text()
            assert 'test-ngrok-secret' in text
            result = self.behavior(len(self.calls), kwargs)
            if isinstance(result, BaseException):
                raise result
            return types.SimpleNamespace(public_url=result)
        def disconnect(self, url, pyngrok_config):
            self.disconnected.append(url)
    process = Process()
    mock = Ngrok(lambda n, kw: RuntimeError('fixed domain unavailable') if 'domain' in kw else 'https://temporary.ngrok-free.app')
    real_pyngrok, real_sleep = prod._pyngrok, prod.time.sleep
    prod._pyngrok, prod.time.sleep = lambda: (Conf, mock, process), lambda _s: None
    try:
        tunnel, error = prod.start_tunnel('test-ngrok-secret', prod.DEFAULT_DOMAIN, 31001, temp)
        assert tunnel and not error and tunnel.url == 'https://temporary.ngrok-free.app'
        assert len(mock.calls) == 3 and all(x[2].get('domain') == prod.DEFAULT_DOMAIN for x in mock.calls[:2])
        assert not mock.calls[2][2] and tunnel.alive()
        cfg = mock.calls[-1][3]
        assert str(temp) in cfg.ngrok_path and Path(cfg.config_path).stat().st_mode & 0o077 == 0
        assert tunnel.url != 'https://' + prod.DEFAULT_DOMAIN
        tunnel.stop()
        assert process.killed == [cfg.ngrok_path]
        mock = Ngrok(lambda n, kw: RuntimeError('ERR_NGROK_4018 bad token test-ngrok-secret'))
        prod._pyngrok = lambda: (Conf, mock, process)
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            denied, why = prod.start_tunnel('test-ngrok-secret', prod.DEFAULT_DOMAIN, 31002, temp)
        assert denied is None and prod._auth_error(why)
        assert 'test-ngrok-secret' not in output.getvalue() + why and len(mock.calls) == 1
        mock = Ngrok(lambda n, kw: KeyboardInterrupt())
        prod._pyngrok = lambda: (Conf, mock, process)
        try:
            prod.start_tunnel('test-ngrok-secret', prod.DEFAULT_DOMAIN, 31003, temp)
            raise AssertionError('interrupt ignored')
        except KeyboardInterrupt:
            pass
        interrupted = mock.calls[0][3]
        assert interrupted.ngrok_path in process.killed and not Path(interrupted.config_path).exists()
        assert not prod._valid_public_url('http://bad.example')
        assert not prod._valid_public_url('https://user:pass@bad.example')
        assert not prod._valid_public_url('https://bad.example/path')
    finally:
        prod._pyngrok, prod.time.sleep = real_pyngrok, real_sleep
    print('✓ ngrok stand-in: постоянный домен → запасной, безопасная очистка и скрытие токена')


def check_game_admin_configuration(temp):
    drive = temp / 'admin-config-test'
    lg = drive / 'los-gorod'; lg.mkdir(parents=True)
    cfg_path = lg / 'cfg.json'
    base = {'NGROK_AUTHTOKEN': 'test-ngrok-secret', 'STATIC_DOMAIN': prod.DEFAULT_DOMAIN,
            'ADMIN_TOKEN': 'test-admin-secret-long-enough', 'unknown-setting': {'keep': 42}}
    for invalid in ('-1', '1.5', '1e4', '1234567890123456'):
        original = json.dumps(dict(base, LOS_GAME_ADMIN_PLAYER_ID=invalid))
        cfg_path.write_text(original)
        try:
            prod._configuration(drive)
            raise AssertionError('invalid game admin ID accepted')
        except RuntimeError as error:
            assert 'LOS_GAME_ADMIN_PLAYER_ID' in str(error)
        assert cfg_path.read_text() == original, 'invalid setting must not rewrite existing secrets'
    cfg_path.write_text(json.dumps(dict(base, LOS_GAME_ADMIN_PLAYER_ID=' 123 ')))
    _, _, cfg, *_ = prod._configuration(drive)
    assert cfg['LOS_GAME_ADMIN_PLAYER_ID'] == '123' and cfg['unknown-setting'] == {'keep': 42}
    assert json.loads(cfg_path.read_text()) == cfg
    args = (node, temp, temp / 'db', 3000, 'test-only', '', 'instance')
    with patch.dict(os.environ, {'LOS_GAME_ADMIN_PLAYER_ID': '999'}):
        assert 'LOS_GAME_ADMIN_PLAYER_ID' not in prod._node_env(*args), 'ambient environment must not grant privileges'
        assert prod._node_env(*args, cfg['LOS_GAME_ADMIN_PLAYER_ID'])['LOS_GAME_ADMIN_PLAYER_ID'] == '123'
    # Execute the read-only lookup exactly as documented on a disposable DB.
    db_path = temp / 'identity-test.db'
    with sqlite3.connect(db_path) as con:
        con.executescript('CREATE TABLE players(id INTEGER PRIMARY KEY,name TEXT); CREATE TABLE accounts(login_key TEXT,display_name TEXT);')
        con.execute('INSERT INTO players VALUES (?,?)', (17, 'Kitty_Kittys'))
        con.execute('INSERT INTO accounts VALUES (?,?)', ('kitty_kittys', 'Kitty_Kittys'))
    snippets = re.findall(r'```python\n(.*?)\n```', (ROOT / 'server/colab_cells.md').read_text(encoding='utf-8'), re.S)
    assert len(snippets) >= 3
    lookup = snippets[2].replace('/content/drive/MyDrive/los-gorod/data/game.db', str(db_path))
    before = db_path.read_bytes(); output = io.StringIO()
    with contextlib.redirect_stdout(output):
        exec(compile(lookup, '<documented ID lookup>', 'exec'), {})
    assert '17' in output.getvalue() and 'Kitty_Kittys' in output.getvalue()
    assert db_path.read_bytes() == before, 'ID lookup must not modify the database'
    missing = temp / 'missing-identity.db'
    try:
        exec(compile(lookup.replace(str(db_path), str(missing)), '<missing ID lookup>', 'exec'), {})
        raise AssertionError('missing DB accepted')
    except RuntimeError:
        assert not missing.exists(), 'lookup must not create an empty database'
    print('✓ игровая админка: конфигурация ID без секретов, окружение и документированный поиск только для чтения')


def setup_widgets():
    shown, enabled = [], []
    if REAL_WIDGETS:
        import ipywidgets as widgets
        import IPython.display as display
        display.display = lambda obj, *a, **kw: shown.append(obj)
    else:
        helper = {'__file__': str(ROOT / 'scripts/admin_panel_smoke.py')}
        src = (ROOT / 'scripts/admin_panel_smoke.py').read_text().split("print('  живой сервер:')")[0]
        exec(compile(src, helper['__file__'], 'exec'), helper)
        widgets = helper['make_widgets']()
        sys.modules['ipywidgets'] = widgets
        ipy = types.ModuleType('IPython'); ipy.__path__ = []
        display = types.ModuleType('IPython.display')
        display.display = lambda obj, *a, **kw: shown.append(obj)
        sys.modules['IPython'], sys.modules['IPython.display'] = ipy, display
    google = types.ModuleType('google'); google.__path__ = []
    colab = types.ModuleType('google.colab'); colab.__path__ = []
    output = types.ModuleType('google.colab.output')
    output.enable_custom_widget_manager = lambda: enabled.append(True)
    google.colab, colab.output = colab, output
    sys.modules.update({'google': google, 'google.colab': colab, 'google.colab.output': output})
    return shown, enabled


def seed_old_database(db_path):
    password_hash = subprocess.check_output([
        node, '-e', "require('./server/account-auth.cjs').hashPassword('test-password-123').then(x=>console.log(x))"
    ], cwd=ROOT, text=True).strip()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(db_path)
    db.execute('PRAGMA journal_mode=WAL')
    db.execute('PRAGMA wal_autocheckpoint=0')
    db.executescript('''
      CREATE TABLE players (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL,
        gender TEXT NOT NULL DEFAULT 'm', money INTEGER NOT NULL DEFAULT 20000,
        car_id TEXT NOT NULL DEFAULT 'lada', car_number TEXT NOT NULL DEFAULT '',
        house_id TEXT NOT NULL DEFAULT '', pos_x REAL NOT NULL DEFAULT 516,
        pos_z REAL NOT NULL DEFAULT 491.5, pos_rot REAL NOT NULL DEFAULT 0,
        is_admin INTEGER NOT NULL DEFAULT 0, token TEXT NOT NULL DEFAULT '',
        banned INTEGER NOT NULL DEFAULT 0, ban_reason TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE accounts (
        login_key TEXT PRIMARY KEY, display_name TEXT NOT NULL, password_hash TEXT NOT NULL,
        backup_hash TEXT, state_json TEXT, revision INTEGER NOT NULL DEFAULT 0,
        save_id TEXT, reset_digest TEXT, reset_expires INTEGER
      );
    ''')
    db.execute('INSERT INTO players(name,money) VALUES (?,?)', ('SavedPlayer', 43210))
    db.execute('INSERT INTO players(name,money,is_admin) VALUES (?,?,?)', ('LegacyPlayer', 999999, 1))
    state = json.dumps({'money': 43210, 'inventory': {'bread': 3}})
    db.execute('INSERT INTO accounts(login_key,display_name,password_hash,state_json,revision) VALUES (?,?,?,?,?)',
               ('savedplayer', 'SavedPlayer', password_hash, state, 7))
    db.commit()
    assert Path(str(db_path) + '-wal').exists(), 'fixture must retain committed WAL data'
    return db


class FakeTunnel:
    def __init__(self, port):
        self.port, self.stopped = port, False
        self.url = 'https://' + prod.DEFAULT_DOMAIN
    def alive(self):
        return not self.stopped
    def stop(self):
        self.stopped = True


class ForeignNgrok(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({'tunnels': [{'public_url': 'https://unrelated.ngrok-free.app'}]}).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(body)
    def log_message(self, *_):
        pass


with tempfile.TemporaryDirectory(prefix='los-production-check-') as folder:
    temp = Path(folder)
    check_tunnel_logic(temp)
    check_game_admin_configuration(temp)
    shown, enabled = setup_widgets()
    drive = temp / 'drive'
    drive.mkdir()
    if FULL_PACKAGE:
        checkout = temp / 'checkout'; checkout.mkdir()
        source, revision = prod.prepare_source(checkout, ref=os.environ.get('LOS_BOOTSTRAP_CHECK_REF', 'main'))
        node = prod.prepare_dependencies(source, checkout)
        print('✓ настоящий git clone и npm ci, коммит', revision[:12])
    else:
        source = temp / 'source'; source.mkdir()
        shutil.copytree(ROOT / 'server', source / 'server', ignore=shutil.ignore_patterns('__pycache__'))
        (source / 'server/package.json').write_text('{"type":"commonjs"}\n')
        (source / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
    lg = drive / 'los-gorod'
    lg.mkdir()
    config = {'NGROK_AUTHTOKEN': 'test-ngrok-secret', 'STATIC_DOMAIN': prod.DEFAULT_DOMAIN,
              'ADMIN_TOKEN': 'test-admin-secret-long-enough', 'LOS_GAME_ADMIN_PLAYER_ID': '123',
              'unknown-setting': {'keep': 42}}
    (lg / 'cfg.json').write_text(json.dumps(config))
    db_path = lg / 'data/game.db'
    old_conn = seed_old_database(db_path)
    foreign = subprocess.Popen([sys.executable, '-c', 'import time;time.sleep(300)'])
    run1, run2 = temp / 'run1', temp / 'run2'
    run1.mkdir(); run2.mkdir()
    tunnels, holder = [], {}
    real_tunnel, real_json = prod.start_tunnel, prod._json
    def start_fake(token, domain, port, run_dir):
        assert token == 'test-ngrok-secret' and domain == prod.DEFAULT_DOMAIN
        tunnel = FakeTunnel(port); holder['port'] = port; tunnels.append(tunnel)
        return tunnel, ''
    def json_fake(url, headers=None, timeout=4, local=False):
        if url.startswith('https://' + prod.DEFAULT_DOMAIN + '/'):
            assert headers and headers.get('ngrok-skip-browser-warning') == '1'
            return real_json(f'http://127.0.0.1:{holder["port"]}/version', timeout=timeout, local=True)
        return real_json(url, headers, timeout, local)
    prod.start_tunnel, prod._json = start_fake, json_fake
    runtime = other = fake_http = None
    previous_test_flag = os.environ.get('LOS_COLAB_TEST')
    try:
        runtime = prod.start_production(source, drive, run1, node)
        assert runtime.game_admin_id == '123'
        assert runtime.public_verified and runtime.server.poll() is None and tunnels[0].alive()
        assert runtime.local_url.startswith('http://127.0.0.1:')
        backups = list((lg / 'data/backups').glob('*.db'))
        assert len(backups) == 1
        with sqlite3.connect(backups[0]) as backup:
            assert backup.execute('PRAGMA integrity_check').fetchone() == ('ok',)
            assert backup.execute('SELECT name,money,is_admin FROM players ORDER BY id').fetchall() == [
                ('SavedPlayer', 43210, 0), ('LegacyPlayer', 999999, 1)]
            assert backup.execute('SELECT revision FROM accounts').fetchone() == (7,)
            assert not backup.execute("SELECT name FROM sqlite_master WHERE name='schema_flags'").fetchone()
        with sqlite3.connect(db_path) as live:
            assert live.execute('SELECT name,money,is_admin FROM players ORDER BY id').fetchall() == [
                ('SavedPlayer', 43210, 0), ('LegacyPlayer', 999999, 1)]
            assert live.execute("SELECT 1 FROM schema_flags WHERE name='accounts_v1'").fetchone()
        assert json.loads((lg / 'cfg.json').read_text()) == config
        print('✓ реальный SQLite backup включает WAL и проверен до миграций; оба старых игрока сохранены')
        subprocess.run([node, str(ROOT / 'scripts/colab-production-network-check.cjs'), str(runtime.port)],
                       cwd=ROOT, check=True, timeout=30)
        # Verify instance identity, not just a generic /version endpoint.
        prod._json = lambda url, headers=None, timeout=4, local=False: (
            {'server': 'los-gorod', 'instance': 'f' * 32} if url.startswith('https://')
            else real_json(url, headers, timeout, local))
        assert not runtime.check_public(attempts=1) and not runtime.public_verified
        prod._json = json_fake
        assert runtime.check_public(attempts=1)
        os.environ['LOS_COLAB_TEST'] = '1'  # previous test mode must not leak into the production panel
        panel = prod.show_admin(source, runtime)
        assert os.environ['LOS_COLAB_TEST'] == '1' and not panel['TEST_MODE'] and panel['LOCAL_MODE']
        assert panel['BASE'] == runtime.local_url and panel['api']('/admin/state')['ok']
        assert shown[-1] is panel['admin_panel'] and enabled
        tabs = panel['tabs']
        titles = [tabs.get_title(i) for i in range(4)] if REAL_WIDGETS else [tabs.titles[i] for i in range(4)]
        assert titles == ['ИГРОКИ', 'ПРЕДМЕТЫ', 'ЛОГИ', 'АДМИН']
        assert panel['_request']('https://unrelated.example/admin/state', admin=True)[0] == 0
        deadline = time.monotonic() + 5
        while 'SavedPlayer' in panel['api']('/admin/state').get('online', []) and time.monotonic() < deadline:
            time.sleep(.05)
        panel['reload_players'](deep=True)
        panel['SELECTORS']['items']['select'].value = 'SavedPlayer'
        assert all(x['select'].value == 'SavedPlayer' for x in panel['SELECTORS'].values())
        panel['money_amt'].value = '100000000'
        panel['money_custom']()
        state = panel['api']('/admin/state')
        assert next(x for x in state['players'] if x['name'] == 'SavedPlayer')['money'] == 100043210
        assert panel['LOG_PATH'] == str(lg / 'server.log')
        print('✓ локальная панель: четыре раздела, синхронный выбор, офлайн-деньги и настоящий лог')
        runtime.stop()
        assert runtime.server.poll() is not None and tunnels[0].stopped and foreign.poll() is None
        assert not runtime.panel_config.exists()
        # A different ngrok agent on the usual API port must never be reported
        # as this launcher's public URL after our own tunnel has failed.
        try:
            fake_http = ThreadingHTTPServer(('127.0.0.1', 4040), ForeignNgrok)
            threading.Thread(target=fake_http.serve_forever, daemon=True).start()
        except OSError:
            fake_http = None  # the test remains valid if another process already owns the port
        prod.start_tunnel = lambda *_args: (None, 'network unavailable')
        other = prod.start_production(source, drive, run2, node)
        assert not other.public_url and not other.public_verified and other.server.poll() is None
        state = real_json(other.local_url + '/admin/tunnel', {'X-Admin-Token': other.token}, local=True)
        assert state['url'] == '' and state['source'] == 'none'
        assert len(list((lg / 'data/backups').glob('*.db'))) == 2
        with sqlite3.connect(db_path) as live:
            assert live.execute("SELECT money FROM players WHERE name='SavedPlayer'").fetchone() == (100043210,)
            assert live.execute("SELECT COUNT(*) FROM players WHERE name='LegacyPlayer'").fetchone() == (1,)
        panel2 = prod.show_admin(source, other)
        assert panel2['api']('/admin/state')['ok'] and foreign.poll() is None
        print('✓ отказ туннеля: панель остаётся локальной, чужой ngrok не подхватывается, данные переживают рестарт')
        other.stop()
        assert foreign.poll() is None
        # A bad database prevents Node/tunnel startup instead of replacing it.
        broken_root = temp / 'broken-drive'; broken_lg = broken_root / 'los-gorod'; (broken_lg / 'data').mkdir(parents=True)
        (broken_lg / 'cfg.json').write_text(json.dumps(config))
        bad = broken_lg / 'data/game.db'; bad.write_bytes(b'not a sqlite database')
        bad_run = temp / 'bad-run'; bad_run.mkdir()
        try:
            prod.start_production(source, broken_root, bad_run, node)
            raise AssertionError('corrupt database accepted')
        except RuntimeError as error:
            assert 'резервную копию' in str(error)
        assert bad.read_bytes() == b'not a sqlite database'
        assert not list((broken_lg / 'data/backups').glob('*.db'))
        assert not list((broken_lg / 'data/backups').glob('*.partial'))
        fresh_root = temp / 'fresh-drive'; fresh_lg = fresh_root / 'los-gorod'; fresh_lg.mkdir(parents=True)
        (fresh_lg / 'cfg.json').write_text(json.dumps(config))
        fresh_run = temp / 'fresh-run'; fresh_run.mkdir()
        with patch('builtins.input', return_value='нет'):
            try:
                prod.start_production(source, fresh_root, fresh_run, node)
                raise AssertionError('empty production database created without consent')
            except RuntimeError as error:
                assert 'отменено' in str(error)
        assert not (fresh_lg / 'data/game.db').exists()
        with patch('builtins.input', return_value='ДА'):
            first = prod.start_production(source, fresh_root, fresh_run, node)
        assert (fresh_lg / 'data/game.db').is_file() and first.server.poll() is None
        first.stop()
        # Recognise a previous production cell but do not kill its process.
        old = {'proc': foreign}
        try:
            prod._reject_running_legacy({'_los_server': old})
            raise AssertionError('running legacy cell not detected')
        except RuntimeError:
            assert foreign.poll() is None
        print('✓ повреждённая база блокирует запуск; чужие и старые процессы не завершаются')
    finally:
        prod.start_tunnel, prod._json = real_tunnel, real_json
        if previous_test_flag is None:
            os.environ.pop('LOS_COLAB_TEST', None)
        else:
            os.environ['LOS_COLAB_TEST'] = previous_test_flag
        if other:
            other.stop()
        if runtime:
            runtime.stop()
        if fake_http:
            fake_http.shutdown(); fake_http.server_close()
        old_conn.close()
        foreign.terminate(); foreign.wait(timeout=5)

print('✓ Colab production smoke завершён (Drive/Colab/ngrok — локальные замены, не проверка реальной сети)')
