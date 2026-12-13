#!/usr/bin/env python3
"""Exercise test launcher and admin isolation without Colab/tunnel network.

With --package, extract the generated ZIP and perform its real npm install and
build. Otherwise use an already-built client for a fast local smoke test.
With --browser, also register and save a player in Chromium, use an admin
widget, restart the server and log in from a fresh browser profile. With
--crash (requires --browser), also kill the server after an acknowledged save
and check recovery. With --widgets, use installed real ipywidgets instead of
fake widgets. The tunnel is mocked in all modes.
"""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sqlite3
import stat
import subprocess
import sys
import tempfile
import types
import urllib.error
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
FULL_PACKAGE = '--package' in sys.argv
BROWSER_CHECK = '--browser' in sys.argv
REAL_WIDGETS = '--widgets' in sys.argv
CRASH_CHECK = '--crash' in sys.argv
if CRASH_CHECK and not BROWSER_CHECK:
    raise SystemExit('--crash requires --browser')

def load_launcher(source):
    spec = importlib.util.spec_from_file_location('los_test_launcher_check', source / 'server/colab_test_start.py')
    launcher = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = launcher
    spec.loader.exec_module(launcher)
    return launcher


class ExecNamespace:
    """Expose the same mutable globals dictionary used by the notebook exec."""
    def __init__(self, values):
        object.__setattr__(self, 'values', values)

    def __getattr__(self, key):
        return self.values[key]

    def __setattr__(self, key, value):
        self.values[key] = value


def notebook_upload(temp, payload=None):
    """Run the exact first cell with local stand-ins for Colab and Drive."""
    notebook = json.loads((ROOT / 'artifacts/Los-Gorod-Test-Colab.ipynb').read_bytes())
    cell = next(cell for cell in notebook['cells'] if cell['cell_type'] == 'code')
    mounts = []
    google = types.ModuleType('google'); google.__path__ = []
    colab = types.ModuleType('google.colab'); colab.__path__ = []
    colab.drive = types.SimpleNamespace(mount=lambda *a, **kw: mounts.append((a, kw)))
    if payload is None:
        payload = (ROOT / 'artifacts/Los-Gorod-Test-Source.zip').read_bytes()
    colab.files = types.SimpleNamespace(upload=lambda: {'Los-Gorod-Test-Source.zip': payload})
    google.colab = colab
    old_modules = {key: sys.modules.get(key) for key in ('google', 'google.colab')}
    old_mkdtemp = tempfile.mkdtemp
    def local_mkdtemp(*args, **kwargs):
        if kwargs.get('dir') == '/content':
            kwargs['dir'] = str(temp)
        return old_mkdtemp(*args, **kwargs)
    try:
        sys.modules.update({'google': google, 'google.colab': colab})
        tempfile.mkdtemp = local_mkdtemp
        scope = {}
        exec(compile(''.join(cell['source']), '<notebook-upload>', 'exec'), scope)
    finally:
        tempfile.mkdtemp = old_mkdtemp
        for key, value in old_modules.items():
            if value is None: sys.modules.pop(key, None)
            else: sys.modules[key] = value
    assert mounts == [(('/content/drive',), {'force_remount': False})]
    assert temp in scope['_los_source'].parents
    print('✓ первая ячейка блокнота: загрузка и распаковка с локальными заменами Drive/Colab')
    return scope['_los_source'], ExecNamespace(scope['_los_launcher'])


def reject_tampered_package(temp):
    original = ROOT / 'artifacts/Los-Gorod-Test-Source.zip'
    for target, expected in (('TEST-MANIFEST.json', 'ZIP не соответствует блокноту'),
                             ('server/colab_test_start.py', 'Контрольная сумма файла в ZIP')):
        modified = io.BytesIO()
        with zipfile.ZipFile(original) as src, zipfile.ZipFile(modified, 'w') as dst:
            for entry in src.infolist():
                content = src.read(entry.filename)
                dst.writestr(entry, content + (b'\n# tampered\n' if entry.filename == target else b''))
        try:
            notebook_upload(temp, modified.getvalue())
            raise AssertionError('modified upload must be rejected before executing its launcher')
        except RuntimeError as error:
            assert expected in str(error), str(error)
    print('✓ блокнот отклоняет несовпадающий манифест и изменённый файл до запуска')


def verify_package(archive):
    """Check snapshot integrity and safety before extracting the local ZIP."""
    entries = archive.infolist()
    names = [entry.filename for entry in entries]
    assert len(names) == len(set(names)) and sum(e.file_size for e in entries) <= 100_000_000
    for entry in entries:
        name = PurePosixPath(entry.filename)
        assert not name.is_absolute() and '..' not in name.parts and '\\' not in entry.filename
        assert not stat.S_ISLNK(entry.external_attr >> 16)
        assert name.name.lower() not in ('live.json', 'cfg.json', '.env', 'game.db', 'game.db-wal', 'game.db-shm', 'game.db-journal')
    assert archive.testzip() is None
    manifest = json.loads(archive.read('TEST-MANIFEST.json'))
    assert set(manifest) == set(names) - {'TEST-MANIFEST.json', 'Los-Gorod-Test-Colab.ipynb'}
    secret_match = re.search(rb"const TOKEN = '([^']+)';", (ROOT / 'src/game/support.ts').read_bytes())
    assert secret_match, 'known live support token source changed: review archive sanitization'
    forbidden = re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}')
    for name in names:
        content = archive.read(name)
        assert secret_match.group(1) not in content and not forbidden.search(content), f'sensitive content in {name}'
        if name in manifest:
            assert hashlib.sha256(content).hexdigest() == manifest[name], f'hash mismatch: {name}'
            current = (ROOT / name).read_bytes()
            if name == 'src/game/support.ts':
                current, count = re.subn(rb"const TOKEN = '[^']*';", b"const TOKEN = '';", current, count=1)
                assert count == 1
            assert content == current, f'archive is stale: {name}'
    notebook_bytes = archive.read('Los-Gorod-Test-Colab.ipynb')
    assert notebook_bytes == (ROOT / 'artifacts/Los-Gorod-Test-Colab.ipynb').read_bytes()
    notebook = json.loads(notebook_bytes)
    assert notebook['nbformat'] == 4 and notebook['nbformat_minor'] >= 5
    ids = [cell['id'] for cell in notebook['cells']]
    assert len(ids) == len(set(ids))
    cells = [cell for cell in notebook['cells'] if cell['cell_type'] == 'code']
    assert len(cells) == 3, 'the matching notebook must have upload, server and admin cells'
    for cell in cells:
        assert not cell['outputs'] and cell['execution_count'] is None
        compile(''.join(cell['source']), '<test-notebook>', 'exec')
    assert (ROOT / 'artifacts/Los-Gorod-Test-Server.py').read_text() == ''.join(cells[0]['source']) + '\n' + ''.join(cells[1]['source'])
    assert (ROOT / 'artifacts/Los-Gorod-Test-Admin.py').read_text() == ''.join(cells[2]['source'])
    print(f'✓ архив: {len(manifest)} контрольных сумм, безопасные пути, блокнот, отдельные ячейки и отсутствие известных секретов/базы')

helper = {'__file__': str(ROOT / 'scripts/admin_panel_smoke.py')}
helper_source = (ROOT / 'scripts/admin_panel_smoke.py').read_text().split("print('  живой сервер:')")[0]
exec(compile(helper_source, str(ROOT / 'scripts/admin_panel_smoke.py'), 'exec'), helper)

with tempfile.TemporaryDirectory(prefix='los-colab-check-') as d:
    temp = Path(d)
    source, drive, runtime = temp / 'source', temp / 'drive', temp / 'runtime'
    source.mkdir(); drive.mkdir(); runtime.mkdir()
    if FULL_PACKAGE:
        with zipfile.ZipFile(ROOT / 'artifacts/Los-Gorod-Test-Source.zip') as archive:
            verify_package(archive)
        reject_tampered_package(temp)
        source, launcher = notebook_upload(temp)
    else:
        shutil.copytree(ROOT / 'server', source / 'server', ignore=shutil.ignore_patterns('__pycache__'))
        for name in ('package.json', 'package-lock.json'):
            shutil.copy(ROOT / name, source / name)
        (source / 'dist').mkdir()
        shutil.copy(ROOT / 'dist/index.html', source / 'dist/index.html')
        shutil.copytree(ROOT / 'public', source / 'dist', dirs_exist_ok=True)
        (source / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
        launcher = load_launcher(source)
    for version, supported in (('18.20.0', False), ('20.18.9', False), ('20.19.0', True),
                               ('21.7.0', False), ('22.11.0', False), ('22.12.0', True), ('23.0.0', True), ('bad', False)):
        assert launcher._node_supported(version) is supported, version
    production = drive / 'los-gorod/data'
    production.mkdir(parents=True)
    (production / 'game.db').write_bytes(b'production-sentinel-not-a-sqlite-db')
    test_dir = drive / 'los-gorod-test'
    test_dir.symlink_to(production.parent, target_is_directory=True)
    try:
        launcher._test_data_dir(drive)
        raise AssertionError('a test directory symlink must be rejected')
    except RuntimeError:
        pass
    test_dir.unlink()
    (test_dir / 'data').mkdir(parents=True)
    for name in ('game.db', 'game.db-wal', 'game.db-shm', 'game.db-journal'):
        link = test_dir / 'data' / name
        link.symlink_to(production / 'game.db')
        try:
            launcher._test_data_dir(drive)
            raise AssertionError(f'a database or journal symlink must be rejected: {name}')
        except RuntimeError:
            pass
        link.unlink()
    hardlink = test_dir / 'data/game.db'
    os.link(production / 'game.db', hardlink)
    try:
        launcher._test_data_dir(drive)
        raise AssertionError('a hardlinked database must be rejected')
    except RuntimeError:
        pass
    hardlink.unlink()
    foreign = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(1200)'])
    tools = runtime / 'tools'; tools.mkdir()
    fake = tools / 'cloudflared-2026.11.0'
    fake.write_text('#!/usr/bin/python3\nimport time\nprint("https://isolated-test.trycloudflare.com",flush=True)\ntime.sleep(1200)\n')
    fake.chmod(0o700)
    launcher.CLOUDFLARED_SHA256 = launcher._sha256(fake)
    if not FULL_PACKAGE:
        launcher._run = lambda *args, **kwargs: ''  # quick smoke; --package does the real build
    os.environ['GH_TOKEN'] = 'must-not-reach-test-process'
    os.environ['PUBLIC_URL'] = 'https://production.invalid'
    r = None
    try:
        if FULL_PACKAGE:
            cells = [c for c in json.loads((ROOT / 'artifacts/Los-Gorod-Test-Colab.ipynb').read_text())['cells'] if c['cell_type'] == 'code']
            # Run the exact notebook server cell while substituting temporary
            # Drive/runtime paths; all launcher code remains the packaged code.
            original_start = launcher.start_test
            launcher.start_test = lambda src: original_start(src, drive, runtime)
            notebook_scope = {'_los_launcher': launcher.values, '_los_source': source}
            exec(compile(''.join(cells[1]['source']), '<notebook-server>', 'exec'), notebook_scope)
            r = notebook_scope['_los_test_runtime']
            launcher.start_test = original_start
        else:
            r = launcher.start_test(source, drive, runtime)
        assert r.public_url == 'https://isolated-test.trycloudflare.com'
        assert r.server.poll() is None and r.tunnel.poll() is None
        assert (drive / 'los-gorod-test/data/game.db').is_file()
        assert (production / 'game.db').read_bytes() == b'production-sentinel-not-a-sqlite-db'
        if Path('/proc').is_dir():
            child_env = Path('/proc',str(r.server.pid),'environ').read_bytes().split(b'\0')
            assert not any(v.startswith((b'GH_TOKEN=', b'PUBLIC_URL=')) for v in child_env)
        config = json.loads(r.config.read_text())
        version = launcher._local_json(r.local_url + '/version')
        assert version['test'] is True
        auth = {'X-Admin-Token': config['ADMIN_TOKEN']}
        publish = launcher._local_json(r.local_url + '/admin/publish', auth)
        assert publish['ok'] is False and 'отключена' in publish['error']
        tunnel = launcher._local_json(r.local_url + '/admin/tunnel', auth)
        assert tunnel['url'] == r.public_url and tunnel['source'] == 'isolated-test'
        r.public_file.write_text('https://production.invalid')
        assert not launcher._local_json(r.local_url + '/admin/tunnel', auth)['url']
        r.public_file.write_text(r.public_url)
        for path in ('/', '/play'):
            with urllib.request.urlopen(r.local_url + path) as resp:
                html = resp.read().decode()
                assert resp.status == 200 and 'ТЕСТОВАЯ ВЕРСИЯ' in html
        # The single-file HTML references public photos, a desktop texture and
        # video. They must be served from this build, including video ranges.
        for directory in ('1', 'media'):
            originals = ROOT / 'public' / directory
            assets = list((source / 'dist' / directory).iterdir())
            assert assets and {a.name for a in assets} == {a.name for a in originals.iterdir()}
            for asset in assets:
                assert asset.is_file() and asset.read_bytes() == (originals / asset.name).read_bytes()
                with urllib.request.urlopen(r.local_url + '/' + directory + '/' + asset.name) as resp:
                    expected_type = {'jpg':'image/jpeg', 'png':'image/png', 'mp4':'video/mp4'}[asset.suffix[1:]]
                    assert resp.status == 200 and resp.headers['Content-Type'] == expected_type
                    assert resp.read() == asset.read_bytes()
        movie = (source / 'dist/media/home-tv.mp4').read_bytes()
        for value, expected in (('bytes=0-99', movie[:100]), ('bytes=-32', movie[-32:])):
            request = urllib.request.Request(r.local_url + '/media/home-tv.mp4', headers={'Range': value})
            with urllib.request.urlopen(request) as resp:
                assert resp.status == 206 and resp.headers['Accept-Ranges'] == 'bytes' and resp.read() == expected
        request = urllib.request.Request(r.local_url + '/media/monitor-desktop.png', method='HEAD')
        with urllib.request.urlopen(request) as resp:
            assert resp.status == 200 and int(resp.headers['Content-Length']) > 0 and not resp.read()
        for path, headers in (('/server/server.js', {}), ('/media/%2e%2e/server/server.js', {}),
                              ('/media/home-tv.mp4', {'Range':'bytes=999999999-'})):
            try:
                urllib.request.urlopen(urllib.request.Request(r.local_url + path, headers=headers))
                raise AssertionError('unexpected access: ' + path)
            except urllib.error.HTTPError as error:
                assert error.code in (404, 416)
        escape = source / 'dist/media/escape.png'
        escape.symlink_to(production / 'game.db')
        try:
            urllib.request.urlopen(r.local_url + '/media/escape.png')
            raise AssertionError('a public symlink must not expose a file outside the test build')
        except urllib.error.HTTPError as error:
            assert error.code == 404
        finally:
            escape.unlink()
        print('✓ тестовые изображения и видео: собственный origin, MIME, HEAD/Range и запрет выхода из сборки')
        # Execute the actual panel against the isolated server. --widgets uses
        # ipywidgets itself; the default smoke test uses a lightweight fake.
        shown, enabled = [], []
        if REAL_WIDGETS:
            import ipywidgets as widgets
            import IPython.display as display
            display.display = lambda obj, *a, **k: shown.append(obj)
            google = types.ModuleType('google'); google.__path__ = []
            colab = types.ModuleType('google.colab'); colab.__path__ = []
            output = types.ModuleType('google.colab.output')
            output.enable_custom_widget_manager = lambda: enabled.append(True)
            colab.output = output; google.colab = colab
            sys.modules.update({'google': google, 'google.colab': colab, 'google.colab.output': output})
        else:
            sys.modules['ipywidgets'] = helper['make_widgets']()
            ipy = types.ModuleType('IPython'); display = types.ModuleType('IPython.display')
            display.display = lambda *a, **k: None; ipy.display = display
            sys.modules['IPython'] = ipy; sys.modules['IPython.display'] = display
        if FULL_PACKAGE:
            exec(compile(''.join(cells[2]['source']), '<notebook-admin>', 'exec'), notebook_scope)
            admin = notebook_scope['_los_test_admin']
            print('✓ выполнены отдельные серверная и административная ячейки из блокнота')
        else:
            admin = launcher.show_test_admin(source, r)
        if REAL_WIDGETS:
            assert isinstance(admin['admin_panel'], widgets.Widget)
            assert shown == [admin['admin_panel']] and enabled == [True]
            print('✓ настоящие ipywidgets: панель создана, менеджер Colab включён, виджет передан display')
        assert admin['TEST_MODE'] and admin['BASE'] == r.local_url
        assert admin['addr'].disabled is True
        assert admin['api']('/admin/state')['ok'] is True
        assert [admin['tabs'].get_title(i) for i in range(4)] == ['ИГРОКИ', 'ПРЕДМЕТЫ', 'ЛОГИ', 'АДМИН'] if REAL_WIDGETS else len(admin['tabs'].children) == 4
        assert len(admin['SELECTORS']) == 4 and admin['LOG_PATH'] == str(r.server_log)
        admin['refresh_log']()
        assert 'Los-Gorod server on' in admin['log_view'].value, 'real stdout/stderr log must be visible'
        admin['show_tunnel']()
        assert r.public_url + '/play' in admin['result'].value
        assert admin['_request']('https://example.com/admin/state', admin=True)[0] == 0
        admin['addr'].value = 'https://example.com'
        admin['connect']()
        assert admin['BASE'] == r.local_url
        assert not os.environ.get('LOS_COLAB_TEST')
        if BROWSER_CHECK:
            # A real Chromium registers and saves through the built HTML/WS.
            # It blocks all external HTTP and WebSockets before connecting.
            nick = 'ColabCheck'
            browser_env = {k: v for k, v in os.environ.items()
                           if k in ('PATH', 'HOME', 'LANG', 'LD_LIBRARY_PATH', 'CHROME_BIN')}
            browser_env['LOS_BROWSER_NICK'] = nick
            subprocess.run([shutil.which('node'), str(ROOT / 'scripts/colab-browser-check.cjs'), r.local_url],
                           cwd=ROOT, env=browser_env, check=True, timeout=180)
            assert admin['reload_players']()
            before = next(p['money'] for p in admin['api']('/admin/state')['players'] if p['name'] == nick)
            admin['SELECTORS']['items']['select'].value = nick
            assert admin['PL'].selected == nick and all(s['select'].value == nick for s in admin['SELECTORS'].values())
            admin['money_amt'].value = '1000'
            stack = [admin['tabs'].children[0]]
            buttons = []
            while stack:
                item = stack.pop()
                if hasattr(item, 'click'):
                    buttons.append(item)
                else:
                    stack.extend(getattr(item, 'children', []) or [])
            next(b for b in buttons if b.description == '💵 Выдать деньги').click()
            after = next(p['money'] for p in admin['api']('/admin/state')['players'] if p['name'] == nick)
            assert after == before + 1000 and admin['PL'].selected == nick
            assert all(s['select'].value == nick for s in admin['SELECTORS'].values())
            admin['refresh_log']()
            assert '[login]' in admin['log_view'].value and '[admin]' in admin['log_view'].value
            print('✓ админка: четыре общих выбора, выдача 1 000 зарегистрированному игроку и настоящий лог сервера')
        old_token = config['ADMIN_TOKEN']
        r.stop(); assert r.server.poll() is not None and r.tunnel.poll() is not None
        assert not r.config.exists() and not r.public_file.exists() and not r.tunnel_home.exists()
        db_file = drive / 'los-gorod-test/data/game.db'
        assert db_file.is_file()
        if BROWSER_CHECK:
            with sqlite3.connect(db_file) as db:
                row = db.execute('SELECT state_json, revision FROM accounts WHERE login_key=?', (nick.lower(),)).fetchone()
                player = db.execute('SELECT money, cash_epoch FROM players WHERE name=?', (nick,)).fetchone()
                assert row and row[1] > 0 and json.loads(row[0]).get('customized') is True
                assert player and player[0] == after
                expected = {'state': json.loads(row[0]), 'revision': row[1], 'money': player[0], 'cashEpoch': player[1]}
                look = expected['state']['look']
                assert look['skin'] == '#c68642' and look['hair'] == 'ponytail' and look['hairColor'] == '#3b82f6'
            expected_path = temp / 'expected-account.json'
            expected_path.write_text(json.dumps(expected), encoding='utf-8')
            print('✓ SQLite: созданный персонаж и баланс сохранены в отдельной тестовой базе после остановки')
        assert foreign.poll() is None, 'an unrelated process must never be stopped'
        assert (production / 'game.db').read_bytes() == b'production-sentinel-not-a-sqlite-db'

        # Repeat the same launcher call with the same Drive directory, just as
        # rerunning the notebook cell does. In --package mode installation and
        # build are real again. The tunnel remains a local stand-in.
        r = launcher.start_test(source, drive, runtime)
        config = json.loads(r.config.read_text())
        assert config['ADMIN_TOKEN'] != old_token, 'each launch needs a fresh admin token'
        try:
            launcher._local_json(r.local_url + '/admin/state', {'X-Admin-Token': old_token})
            raise AssertionError('old admin token must not work after restart')
        except urllib.error.HTTPError as error:
            assert error.code == 403
        auth = {'X-Admin-Token': config['ADMIN_TOKEN']}
        state = launcher._local_json(r.local_url + '/admin/state', auth)
        assert state['ok'] and launcher._local_json(r.local_url + '/version')['test'] is True
        admin2 = launcher.show_test_admin(source, r)
        assert admin2['BASE'] == r.local_url and admin2['api']('/admin/state')['ok'] is True
        if BROWSER_CHECK:
            assert next(p['money'] for p in state['players'] if p['name'] == nick) == after
            browser_env.update({'LOS_BROWSER_MODE': 'login', 'LOS_EXPECTED_ACCOUNT': str(expected_path)})
            subprocess.run([shutil.which('node'), str(ROOT / 'scripts/colab-browser-check.cjs'), r.local_url],
                           cwd=ROOT, env=browser_env, check=True, timeout=180)
        if CRASH_CHECK:
            # Kill only our child process, after the browser observed a save
            # acknowledgement. This tests recovery of committed data, not a
            # save that was still in flight at the instant of a crash.
            assert r.server.poll() is None and r.tunnel.poll() is None
            r.server.kill(); r.server.wait(timeout=10)
            assert r.server.returncode != 0
        r.stop(); assert r.server.poll() is not None and r.tunnel.poll() is not None
        assert not r.config.exists() and not r.public_file.exists() and not r.tunnel_home.exists()
        if BROWSER_CHECK:
            with sqlite3.connect(db_file) as db:
                assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
                row = db.execute('SELECT state_json, revision FROM accounts WHERE login_key=?', (nick.lower(),)).fetchone()
                player = db.execute('SELECT money, cash_epoch FROM players WHERE name=?', (nick,)).fetchone()
                assert row and row[1] >= expected['revision']
                # Loading a save normalizes an absent mask to false when the
                # player does not own one; this does not alter appearance.
                look = dict(expected['state']['look'])
                if not expected['state']['inventory'].get('mask', 0): look['mask'] = False
                assert json.loads(row[0])['look'] == look, (json.loads(row[0])['look'], look)
                assert player and player[0] == after and player[1] == expected['cashEpoch']
                if CRASH_CHECK:
                    expected = {'state': json.loads(row[0]), 'revision': row[1], 'money': player[0], 'cashEpoch': player[1]}
            print('✓ после повторной остановки: внешность, баланс и тестовая база сохранены')
        if CRASH_CHECK:
            expected_path.write_text(json.dumps(expected), encoding='utf-8')
            previous_token = config['ADMIN_TOKEN']
            r = launcher.start_test(source, drive, runtime)
            config = json.loads(r.config.read_text())
            assert config['ADMIN_TOKEN'] not in (previous_token, old_token)
            state = launcher._local_json(r.local_url + '/admin/state', {'X-Admin-Token': config['ADMIN_TOKEN']})
            assert state['ok'] and next(p['money'] for p in state['players'] if p['name'] == nick) == after
            subprocess.run([shutil.which('node'), str(ROOT / 'scripts/colab-browser-check.cjs'), r.local_url],
                           cwd=ROOT, env=browser_env, check=True, timeout=180)
            r.stop(); assert r.server.poll() is not None and r.tunnel.poll() is not None
            assert not r.config.exists() and not r.public_file.exists() and not r.tunnel_home.exists()
            with sqlite3.connect(db_file) as db:
                assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
                row = db.execute('SELECT state_json, revision FROM accounts WHERE login_key=?', (nick.lower(),)).fetchone()
                player = db.execute('SELECT money, cash_epoch FROM players WHERE name=?', (nick,)).fetchone()
                assert row and row[1] >= expected['revision'] and json.loads(row[0])['look'] == expected['state']['look']
                assert player and player == (expected['money'], expected['cashEpoch'])
            print('✓ после принудительного завершения: целостная SQLite, новый запуск, вход и повторное сохранение подтверждённого прогресса')
        assert foreign.poll() is None, 'an unrelated process must never be stopped'
        assert (production / 'game.db').read_bytes() == b'production-sentinel-not-a-sqlite-db'
        print('✓ тестовый launcher: отдельная база, новый токен админки после перезапуска, запрет публикации и безопасная остановка')
    finally:
        if r: r.stop()
        foreign.terminate(); foreign.wait(timeout=5)
        os.environ.pop('GH_TOKEN', None)
        os.environ.pop('PUBLIC_URL', None)
