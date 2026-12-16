#!/usr/bin/env python3
"""Exercise the documented separate Colab cells with a real local server.

The launcher download, Colab/Drive and widgets are replaced locally; the launcher,
Node server, SQLite backup and panel API are real. Use --widgets for real
ipywidgets; with --package, clone a published ref and run its real npm ci first.
The pinned panel commit must exist in local Git history even without --history.
No public ngrok tunnel or actual Google Colab/Drive availability is claimed.
"""
import hashlib
import importlib.util
import io
import json
import os
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
import types
import urllib.request
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SERVER_URL = 'https://raw.githubusercontent.com/Dimastwa0sopsi/los/main/server/colab_production.py'
ADMIN_URL = 'https://raw.githubusercontent.com/Dimastwa0sopsi/los/main/server/colab_admin_start.py'
node = shutil.which('node')
assert node, 'Node is required'
FULL_PACKAGE = '--package' in sys.argv
REAL_WIDGETS = '--widgets' in sys.argv
HISTORICAL = '--history' in sys.argv

# Execute the actual copy/paste snippet from the documentation, not a second
# hand-maintained copy of the cell.
docs = (ROOT / 'server/colab_cells.md').read_text(encoding='utf-8')
server_cell, admin_cell = re.findall(r'```python\n(.*?)\n```', docs, re.S)[:2]
# The downloadable notebook must have exactly the same two executable cells
# as the instructions and must never ship saved output or embedded secrets.
notebook = json.loads((ROOT / 'server/colab_two_cells.ipynb').read_text(encoding='utf-8'))
notebook_cells = [cell for cell in notebook['cells'] if cell['cell_type'] == 'code']
assert notebook['nbformat'] == 4 and len(notebook_cells) == 2
assert [''.join(cell['source']).rstrip('\n') for cell in notebook_cells] == [server_cell, admin_cell]
assert (ROOT / 'server/colab_admin_no_restart.py').read_text(encoding='utf-8').rstrip('\n') == admin_cell
assert all(cell['execution_count'] is None and cell['outputs'] == [] for cell in notebook_cells)
assert re.findall(r"https://[^']+", server_cell) == [SERVER_URL]
assert 'urlopen' not in admin_cell, 'admin retry must not download or restart the server'
PANEL_PIN = 'ae0a22719c6b3195f54270dd4dc57dfc3a8729c0'
PANEL_PREFIX = f'https://raw.githubusercontent.com/Dimastwa0sopsi/los/{PANEL_PIN}/server/'
# A simulated download must be the pinned revision, not today's working-tree
# panel. This keeps the legacy no-restart test valid as the new UI evolves.
PINNED_PANEL = {name: subprocess.check_output(['git', 'show', f'{PANEL_PIN}:server/{name}'], cwd=ROOT)
                for name in ('colab_admin.py', 'admin_lib.py')}
legacy_cell = f"import urllib.request\nexec(urllib.request.urlopen({SERVER_URL!r}).read())"

shown, mounted, widget_manager = [], [], []
if REAL_WIDGETS:
    import ipywidgets as widgets
    import IPython as ipy
    import IPython.display as display
else:
    helper = {'__file__': str(ROOT / 'scripts/admin_panel_smoke.py')}
    stub_source = (ROOT / 'scripts/admin_panel_smoke.py').read_text().split("print('  живой сервер:')")[0]
    exec(compile(stub_source, helper['__file__'], 'exec'), helper)
    widgets = helper['make_widgets']()
    ipy = types.ModuleType('IPython'); ipy.__path__ = []
    display = types.ModuleType('IPython.display')
display.display = lambda obj, *a, **kw: shown.append(obj)
google = types.ModuleType('google'); google.__path__ = []
colab = types.ModuleType('google.colab'); colab.__path__ = []
drive = types.ModuleType('google.colab.drive')
drive.mount = lambda path, **kw: mounted.append(path)
output = types.ModuleType('google.colab.output')
output.enable_custom_widget_manager = lambda: widget_manager.append(True)
google.colab, colab.drive, colab.output = colab, drive, output
modules = {'ipywidgets': widgets, 'IPython': ipy, 'IPython.display': display,
           'google': google, 'google.colab': colab, 'google.colab.drive': drive,
           'google.colab.output': output}

with tempfile.TemporaryDirectory(prefix='los-colab-two-links-') as folder, patch.dict(sys.modules, modules):
    temp = Path(folder)
    if FULL_PACKAGE:
        # Verify the real GitHub clone and dependency install before executing
        # the same cell against that checkout; only Colab and ngrok are faked.
        bootstrap = temp / 'package-run'; bootstrap.mkdir()
        spec = importlib.util.spec_from_file_location('los_two_link_bootstrap_check', ROOT / 'server/colab_production.py')
        prod = importlib.util.module_from_spec(spec); spec.loader.exec_module(prod)
        source, revision = prod.prepare_source(bootstrap, ref=os.environ.get('LOS_BOOTSTRAP_CHECK_REF', 'main'))
        node = prod.prepare_dependencies(source, bootstrap)
        for name in ('server/colab_production.py', 'server/colab_admin_start.py'):
            committed = subprocess.check_output(['git', 'show', f'{revision}:{name}'], cwd=source)
            assert (source / name).read_bytes() == committed, f'{name} differs from the cloned revision'
        print('✓ actual git clone and npm ci:', revision[:12])
    else:
        revision = 'a' * 40
        source = temp / 'source'; source.mkdir()
        shutil.copytree(ROOT / 'server', source / 'server', ignore=shutil.ignore_patterns('__pycache__'))
        (source / 'server/package.json').write_text('{"type":"commonjs"}\n', encoding='utf-8')
        (source / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
        shutil.copy2(ROOT / 'package.json', source / 'package.json')
    mydrive = temp / 'drive/MyDrive'
    lg = mydrive / 'los-gorod'; (lg / 'data').mkdir(parents=True)
    (lg / 'cfg.json').write_text(json.dumps({'NGROK_AUTHTOKEN': 'local-test-token',
        'ADMIN_TOKEN': 'local-test-admin-secret', 'STATIC_DOMAIN': 'sandbank-economic-zeppelin.ngrok-free.dev'}), encoding='utf-8')
    db_path = lg / 'data/game.db'
    with sqlite3.connect(db_path) as db:
        db.execute('CREATE TABLE saved_before_test (value TEXT)')
        db.execute('INSERT INTO saved_before_test VALUES (?)', ('existing data',))

    # Keep the launcher and its cloned implementation intact except for the
    # source/dependency providers, paths, and public tunnel. Network install and
    # Drive/ngrok cannot be verified in this sandbox.
    # --package exercises the exact published launcher downloaded by cell 1;
    # the default mode instead tests the uncommitted working-tree launcher.
    launcher_root = source if FULL_PACKAGE else ROOT
    code = (launcher_root / 'server/colab_production.py').read_text(encoding='utf-8')
    code = code.replace('/content/los-gorod-production', str(temp / 'runs'))
    code = code.replace('/content/drive/MyDrive', str(mydrive))
    before_source = 'source, revision = prepare_source(run_dir)'
    assert before_source in code
    code = code.replace(before_source, f'source, revision = (Path({str(source)!r}), {revision!r})', 1)
    before_dependencies = '        node = module.prepare_dependencies(source, run_dir)'
    assert before_dependencies in code
    code = code.replace(before_dependencies,
        f'        module.prepare_dependencies = lambda *_args: {node!r}\n'
        "        module.start_tunnel = lambda *_args: (None, 'network disabled in test')\n"
        + before_dependencies, 1)
    server_bytes = code.encode('utf-8')
    admin_bytes = (launcher_root / 'server/colab_admin_start.py').read_bytes()
    calls = []
    scope = {'__name__': '__main__'}
    def urlopen(url, *args, **kwargs):
        calls.append(url)
        if url == SERVER_URL:
            return io.BytesIO(server_bytes)
        if url == ADMIN_URL:
            runtime = scope.get('_los_prod_runtime')
            if runtime is not None and not runtime.stop_event.is_set():
                assert runtime.server and runtime.server.poll() is None, 'panel requested before server started'
            return io.BytesIO(admin_bytes)
        raise AssertionError('unexpected download: ' + str(url))

    try:
        with patch.object(urllib.request, 'urlopen', urlopen):
            exec(compile(server_cell, 'server-cell', 'exec'), scope)
            runtime = scope['_los_prod_runtime']
            assert calls == [SERVER_URL] and scope['_los_prod_admin'] is None and not shown
            exec(compile(admin_cell, 'admin-cell', 'exec'), scope)
            panel = scope['_los_prod_admin']
            assert calls == [SERVER_URL]
            assert runtime.server and runtime.server.poll() is None
            assert not runtime.public_url and not runtime.public_verified
            assert panel['LOCAL_MODE'] and panel['BASE'] == runtime.local_url
            assert panel['api']('/admin/state')['ok'] and shown == [panel['admin_panel']]
            titles = ([panel['tabs'].get_title(i) for i in range(4)] if REAL_WIDGETS
                      else [panel['tabs'].titles[i] for i in range(4)])
            assert titles == ['ИГРОКИ', 'ПРЕДМЕТЫ', 'ЛОГИ', 'АДМИН']
            assert mounted and widget_manager
            assert '_LOS_SERVER_ONLY' not in scope, 'server-only flag must not leak to later cells'
            backups = list((lg / 'data/backups').glob('*.db'))
            assert len(backups) == 1
            with sqlite3.connect(backups[0]) as backup:
                assert backup.execute('SELECT value FROM saved_before_test').fetchone() == ('existing data',)
            with sqlite3.connect(db_path) as live:
                assert live.execute('SELECT value FROM saved_before_test').fetchone() == ('existing data',)
            print('✓ separate documented cells: server starts first, matching local admin displays; existing database backed up')

            # Re-show the already-created widget after enabling the manager,
            # without rebuilding the panel or touching the server.
            pid = runtime.server.pid
            real_show = scope['_los_prod_module'].show_admin
            def failed_panel(*_args):
                raise RuntimeError('simulated widget failure')
            scope['_los_prod_module'].show_admin = failed_panel
            before_manager = len(widget_manager)
            exec(compile(admin_cell, 'admin-redisplay', 'exec'), scope)
            assert shown[-1] is panel['admin_panel'] and len(shown) == 2
            assert len(widget_manager) == before_manager + 1
            assert runtime.server.poll() is None and runtime.server.pid == pid
            # If no panel was created, an error must not stop Node, and a
            # later retry creates a working panel from this same checkout.
            scope['_los_prod_admin'] = None
            try:
                exec(compile(admin_cell, 'admin-retry', 'exec'), scope)
                raise AssertionError('panel failure was ignored')
            except RuntimeError as error:
                assert 'simulated widget failure' in str(error)
            assert runtime.server.poll() is None and runtime.server.pid == pid
            scope['_los_prod_module'].show_admin = real_show
            exec(compile(admin_cell, 'admin-retry', 'exec'), scope)
            assert runtime.server.pid == pid and runtime.server.poll() is None
            assert scope['_los_prod_admin']['api']('/admin/state')['ok'] and len(shown) == 3
            print('✓ redisplay and retry never restart the server')

            # Upgrade only the UI of this already-running server. The download
            # is a pinned, hashed copy; neither token nor database leaves it.
            live_source = (ROOT / 'server/colab_admin_live.py').read_text(encoding='utf-8')
            old_panel = scope['_los_prod_admin']
            original_build = urllib.request.build_opener
            downloads = []
            class UIResponse(io.BytesIO):
                pass
            class UIProxy:
                def __init__(self, real): self.real = real
                def open(self, request, *args, **kwargs):
                    url = request.full_url if hasattr(request, 'full_url') else str(request)
                    prefix = 'https://raw.githubusercontent.com/Dimastwa0sopsi/los/8780f0e5420717e4259487d8183c5f40252b2410/server/'
                    if url.startswith(prefix):
                        name = url[len(prefix):]
                        assert name in ('colab_admin.py', 'admin_lib.py')
                        assert not request.get_header('X-admin-token')
                        downloads.append(name)
                        return UIResponse(subprocess.check_output(['git', 'show', '8780f0e5420717e4259487d8183c5f40252b2410:server/' + name], cwd=ROOT))
                    return self.real.open(request, *args, **kwargs)
            with patch.object(urllib.request, 'build_opener', side_effect=lambda *a, **kw: UIProxy(original_build(*a, **kw))):
                exec(compile(live_source, 'live-panel-cell', 'exec'), scope)
                live_panel = scope['_los_prod_admin']
                assert downloads == ['colab_admin.py', 'admin_lib.py']
                assert runtime.server.pid == pid and runtime.server.poll() is None
                assert live_panel['api']('/admin/state')['ok']
                for _title, index in live_panel['NAV_ORDER']:
                    live_panel['show_section'](index)
                    assert live_panel['section_view'].children[0] is live_panel['tabs'].children[index]
                assert not live_panel['log_view'].value
                scope['_los_prod_runtime'] = None
                assert live_panel['_request'](runtime.local_url + '/admin/state', admin=True)[0] == 0
                scope['_los_prod_runtime'] = runtime
            scope['_los_prod_admin'] = old_panel
            print('✓ updated UI opens without restarting Node; stale panel requests fail closed')

            # A server already running the published panel can receive the new
            # server-wide UI from cell 2, without changing its checkout or PID.
            # Use the real pinned panel, not the evolving working-tree panel.
            updated_panel = scope['_los_prod_admin']
            old_bundle = temp / 'published-panel/server'; old_bundle.mkdir(parents=True)
            for name, data in PINNED_PANEL.items():
                (old_bundle / name).write_bytes(data)
            published_panel = scope['_los_prod_module'].show_admin(old_bundle.parent, runtime)
            assert 'SERVER_ACTIONS' not in published_panel
            scope['_los_prod_admin'] = published_panel
            request = published_panel['_request']
            post_bodies, lose_response = [], {'next': False}
            def track_request(url, body=None, timeout=15, admin=False):
                if body is not None:
                    post_bodies.append(dict(body))
                result = request(url, body, timeout, admin)
                if body is not None and lose_response['next']:
                    lose_response['next'] = False
                    return 0, ''
                return result
            published_panel['_request'] = track_request
            exec(compile(admin_cell, 'published-panel-upgrade', 'exec'), scope)
            extra = published_panel['_los_server_tools']
            assert extra['proc'] is runtime.server and not published_panel['PL'].selected
            assert set(extra['buttons']) == {'announce', 'maintenance_on', 'maintenance_off', 'backup'}
            assert runtime.server.pid == pid and runtime.server.poll() is None
            count = len(published_panel['tabs'].children[3].children)
            exec(compile(admin_cell, 'published-panel-redisplay', 'exec'), scope)
            assert published_panel['_los_server_tools'] is extra
            assert len(published_panel['tabs'].children[3].children) == count
            extra['buttons']['maintenance_on'].click()
            assert not post_bodies, 'confirmation is required'
            extra['confirm'].value = True
            extra['buttons']['maintenance_on'].click()
            assert post_bodies == [{'action': 'maintenance_on'}] and not extra['confirm'].value
            assert published_panel['api']('/admin/state')['server']['maintenance']
            extra['confirm'].value = True
            extra['buttons']['maintenance_off'].click()
            assert not published_panel['api']('/admin/state')['server']['maintenance']
            extra['announcement'].value = 'Hello from admin'
            extra['confirm'].value = True
            extra['buttons']['announce'].click()
            assert post_bodies[-1] == {'action': 'announce', 'text': 'Hello from admin'}
            extra['confirm'].value = True
            extra['buttons']['backup'].click()
            saved = list((lg / 'data').glob('game.db.bak-*'))
            assert len(saved) == 1
            with sqlite3.connect(saved[0]) as snapshot:
                assert snapshot.execute('PRAGMA integrity_check').fetchone() == ('ok',)
                assert snapshot.execute('SELECT value FROM saved_before_test').fetchone() == ('existing data',)
            # Lost response: the command reached the server once, no retry.
            before_post = len(post_bodies)
            lose_response['next'] = True
            extra['confirm'].value = True
            extra['buttons']['maintenance_on'].click()
            assert post_bodies[before_post:] == [{'action': 'maintenance_on'}]
            assert 'могла выполниться' in published_panel['msg'].value
            assert published_panel['api']('/admin/state')['server']['maintenance']
            extra['confirm'].value = True
            extra['buttons']['maintenance_off'].click()
            assert not published_panel['api']('/admin/state')['server']['maintenance']
            # A different process reference cannot receive an old panel's POST.
            class OtherProcess:
                def poll(self): return None
            before_post = len(post_bodies)
            with runtime.lock:
                runtime.server = OtherProcess()
                try:
                    extra['confirm'].value = True
                    extra['buttons']['maintenance_on'].click()
                finally:
                    runtime.server = extra['proc']
            assert len(post_bodies) == before_post and runtime.server.pid == pid
            scope['_los_prod_admin'] = updated_panel
            print('✓ published production UI upgraded in place: confirmation, announce, maintenance, WAL backup, lost reply and process guard')

            # A server started by colab_start_fixed.py keeps its process and
            # configuration under _los_server, not _los_prod_runtime. Exercise
            # that exact namespace shape against the real local Node process;
            # do NOT run the legacy launcher (which can kill unrelated jobs).
            legacy_server = {'proc': runtime.server, 'state': {'stop': False},
                             'APP': str(source), 'PORT': runtime.port,
                             'admin_token': runtime.token, 'LOG_F': str(runtime.log)}
            stale_panel = object()
            legacy_scope = {'__name__': '__main__', '_los_server': legacy_server,
                            '_los_admin': {'admin_panel': stale_panel}}
            urls, downloads = [], []
            corrupt_download = {'on': False, 'unavailable': False}
            opener_open = urllib.request.OpenerDirector.open
            def local_only(opener, request, *args, **kwargs):
                url = request.full_url if isinstance(request, urllib.request.Request) else str(request)
                if url.startswith(PANEL_PREFIX):
                    name = url[len(PANEL_PREFIX):]
                    assert name in ('colab_admin.py', 'admin_lib.py')
                    assert isinstance(request, urllib.request.Request)
                    assert not request.get_header('X-admin-token') and not request.get_header('Authorization')
                    assert not args and not kwargs.get('data'), 'secret data must not accompany the panel download'
                    downloads.append(url)
                    if corrupt_download['unavailable']:
                        raise OSError('simulated network failure')
                    return io.BytesIO(b'corrupted' if corrupt_download['on'] else PINNED_PANEL[name])
                assert url.startswith(runtime.local_url + '/'), 'legacy panel tried to reach a public server'
                urls.append(url)
                return opener_open(opener, request, *args, **kwargs)
            environment = {'LOS_COLAB_TEST': 'old-test-setting', 'LOS_COLAB_LOCAL': 'old-local-setting',
                           'LOS_PANEL_CONFIG': 'old-config', 'LOS_PANEL_SERVER_DIR': 'old-directory',
                           'LOS_PANEL_SERVER_LOG': 'old-log'}
            with patch.dict(os.environ, environment), patch.object(urllib.request.OpenerDirector, 'open', local_only):
                before = len(shown)
                exec(compile(admin_cell, 'legacy-admin-first', 'exec'), legacy_scope)
                legacy_panel = legacy_scope['_los_legacy_admin']
                assert len(shown) == before + 1 and shown[-1] is legacy_panel['admin_panel']
                assert shown[-1] is not stale_panel, 'old unbound public panel must not be reused'
                assert legacy_panel['LOCAL_MODE'] and legacy_panel['BASE'] == runtime.local_url
                assert legacy_panel['api']('/admin/state')['ok']
                # This synthetic _los_server wraps the production process,
                # whose cwd is the project root rather than the server/
                # directory used by the historical launcher. Conservatively
                # expose it as read-only even when server.js is the pinned one.
                assert legacy_panel['_los_readonly']
                if legacy_panel['_los_readonly']:
                    tools = legacy_panel['_los_server_tools']
                    assert all(button.disabled for button in tools['buttons'].values()) and tools['confirm'].disabled
                    before_post = len(urls)
                    tools['confirm'].value = True  # even a forged callback cannot send
                    tools['buttons']['maintenance_on'].click()
                    assert len(urls) == before_post
                    response = legacy_panel['api']('/admin/action', {'action': 'money_give', 'name': 'Nobody', 'amount': 100})
                    assert not response['ok'] and 'только для просмотра' in response['error']
                    assert legacy_panel['_request'](runtime.local_url + '/admin/publish')[0] == 403
                    assert len(urls) == before_post, 'read-only actions must not reach the server'
                    stack, buttons = [legacy_panel['admin_panel']], []
                    while stack:
                        widget = stack.pop()
                        stack.extend(getattr(widget, 'children', ()))
                        if isinstance(widget, widgets.Button):
                            buttons.append(widget)
                    assert any(x.description == '💵 Выдать деньги' and x.disabled for x in buttons)
                    assert any(x.description == '🔄 Обновить игроков' and not getattr(x, 'disabled', False) for x in buttons)
                assert not Path(legacy_panel['CFG_F']).exists(), 'temporary secret config must be removed'
                assert all(os.environ.get(key) == value for key, value in environment.items())
                assert runtime.server.pid == pid and runtime.server.poll() is None
                assert legacy_server['state'] == {'stop': False}
                before = len(shown)
                exec(compile(admin_cell, 'legacy-admin-again', 'exec'), legacy_scope)
                assert len(shown) == before + 1 and shown[-1] is legacy_panel['admin_panel']
                assert legacy_scope['_los_legacy_admin'] is legacy_panel
                assert runtime.server.pid == pid and runtime.server.poll() is None

                # Refuse a wrong token and a changed checkout. An unmatched
                # build must never receive even the local admin token.
                wrong = {'__name__': '__main__', '_los_server': dict(legacy_server, admin_token='wrong-test-token')}
                try:
                    exec(compile(admin_cell, 'legacy-admin-bad-token', 'exec'), wrong)
                    raise AssertionError('wrong legacy token accepted')
                except RuntimeError as error:
                    assert 'проверить процесс, порт, сборку или токен' in str(error)
                changed = temp / 'changed/server'; changed.mkdir(parents=True)
                (changed / 'server.js').write_text('// not the running build', encoding='utf-8')
                mismatch = {'__name__': '__main__', '_los_server': dict(legacy_server, APP=str(changed.parent))}
                before_urls = len(urls)
                try:
                    exec(compile(admin_cell, 'legacy-admin-wrong-build', 'exec'), mismatch)
                    raise AssertionError('changed legacy checkout accepted')
                except RuntimeError as error:
                    assert 'проверить процесс, порт, сборку или токен' in str(error)
                assert urls[before_urls:] == [runtime.local_url + '/version']
                # Even a matching build must be owned by the declared Node PID;
                # an unrelated live process must not receive the admin token.
                foreign = subprocess.Popen([node, '-e', 'setTimeout(()=>{},60000)'])
                try:
                    foreign_scope = {'__name__': '__main__', '_los_server': dict(legacy_server, proc=foreign)}
                    before_urls = len(urls)
                    try:
                        exec(compile(admin_cell, 'legacy-admin-foreign', 'exec'), foreign_scope)
                        raise AssertionError('foreign process accepted')
                    except RuntimeError as error:
                        assert 'проверить процесс, порт, сборку или токен' in str(error)
                    assert urls[before_urls:] == [runtime.local_url + '/version']
                    legacy_server['proc'] = foreign
                    before_urls = len(urls)
                    assert not legacy_panel['api']('/admin/state')['ok']
                    assert len(urls) == before_urls, 'panel must stop using a replaced process'
                    legacy_server['proc'] = runtime.server
                    assert legacy_panel['api']('/admin/state')['ok']
                finally:
                    legacy_server['proc'] = runtime.server
                    foreign.terminate(); foreign.wait(timeout=5)
                # A matching server with an old panel fetches ONLY a pinned,
                # checksummed panel bundle, never a server or a public token.
                shutil.copy2(source / 'server/server.js', changed / 'server.js')
                old_code = 'raise AssertionError("old panel executed")'
                (changed / 'colab_admin.py').write_text(old_code, encoding='utf-8')
                before_downloads = len(downloads)
                exec(compile(admin_cell, 'legacy-admin-too-old', 'exec'), mismatch)
                fallback = mismatch['_los_legacy_admin']
                assert fallback['api']('/admin/state')['ok']
                assert set(downloads[before_downloads:]) == {PANEL_PREFIX+'colab_admin.py', PANEL_PREFIX+'admin_lib.py'}
                assert (changed / 'colab_admin.py').read_text(encoding='utf-8') == old_code
                assert not (changed / 'admin_lib.py').exists()
                assert not Path(fallback['CFG_F']).exists() and runtime.server.pid == pid
                before_downloads = len(downloads)
                exec(compile(admin_cell, 'legacy-admin-fallback-redisplay', 'exec'), mismatch)
                assert len(downloads) == before_downloads and shown[-1] is fallback['admin_panel']
                # A corrupt download cannot be executed or touch the server.
                corrupt_download['on'] = True
                bad_bundle = {'__name__': '__main__', '_los_server': dict(legacy_server, APP=str(changed.parent))}
                try:
                    exec(compile(admin_cell, 'legacy-admin-bad-download', 'exec'), bad_bundle)
                    raise AssertionError('corrupt panel bundle accepted')
                except RuntimeError as error:
                    assert 'контрольная сумма' in str(error)
                finally:
                    corrupt_download['on'] = False
                corrupt_download['unavailable'] = True
                try:
                    exec(compile(admin_cell, 'legacy-admin-download-offline', 'exec'), bad_bundle)
                    raise AssertionError('unavailable panel bundle accepted')
                except RuntimeError as error:
                    assert 'Не удалось загрузить файлы панели с GitHub' in str(error)
                finally:
                    corrupt_download['unavailable'] = False
                assert runtime.server.pid == pid and all(os.environ.get(key) == value for key, value in environment.items())
                # Even a failure during widget display restores every environment
                # variable and removes the private temporary configuration.
                made_configs = []
                create_temp = tempfile.NamedTemporaryFile
                def track_config(*args, **kwargs):
                    config = create_temp(*args, **kwargs)
                    made_configs.append(config.name)
                    assert os.stat(config.name).st_mode & 0o077 == 0
                    return config
                def fail_display(*_args, **_kwargs):
                    raise RuntimeError('simulated legacy widget failure')
                fail_scope = {'__name__': '__main__', '_los_server': dict(legacy_server, APP=str(changed.parent))}
                with patch.object(tempfile, 'NamedTemporaryFile', track_config), patch.object(display, 'display', fail_display):
                    try:
                        exec(compile(admin_cell, 'legacy-admin-failure', 'exec'), fail_scope)
                        raise AssertionError('legacy panel failure ignored')
                    except RuntimeError as error:
                        assert 'simulated legacy widget failure' in str(error)
                assert len(made_configs) == 1 and not Path(made_configs[0]).exists()
                assert all(os.environ.get(key) == value for key, value in environment.items())
                # Never guess which of two live notebook runtimes owns the UI.
                ambiguous = {'__name__': '__main__', '_los_server': legacy_server,
                             '_los_prod_runtime': runtime, '_los_prod_module': scope['_los_prod_module']}
                before_urls = len(urls)
                try:
                    exec(compile(admin_cell, 'legacy-admin-ambiguous', 'exec'), ambiguous)
                    raise AssertionError('two runtimes were silently mixed')
                except RuntimeError as error:
                    assert 'два работающих сервера' in str(error)
                assert len(urls) == before_urls
                stopped = {'__name__': '__main__', '_los_server': dict(legacy_server, state={'stop': True})}
                try:
                    exec(compile(admin_cell, 'legacy-admin-stopped', 'exec'), stopped)
                    raise AssertionError('stopped legacy runtime accepted')
                except RuntimeError as error:
                    assert 'Сервер не работает' in str(error)
                assert runtime.server.pid == pid and runtime.server.poll() is None
                assert all(os.environ.get(key) == value for key, value in environment.items())
            assert urls and all(url.startswith(runtime.local_url + '/') for url in urls)
            print('✓ legacy _los_server: local panel and redisplay without restarting; bad token/build fail closed')

            first = runtime; calls.clear()
            exec(compile(server_cell, 'server-cell', 'exec'), scope)
            runtime = scope['_los_prod_runtime']
            assert calls == [SERVER_URL]
            exec(compile(admin_cell, 'admin-cell', 'exec'), scope)
            assert first.server.poll() is not None and not first.run_dir.exists()
            assert runtime.server.poll() is None and runtime.server.pid != pid
            assert len(list((lg / 'data/backups').glob('*.db'))) == 2
            assert scope['_los_prod_admin']['api']('/admin/state')['ok']
            with sqlite3.connect(db_path) as live:
                assert live.execute('SELECT value FROM saved_before_test').fetchone() == ('existing data',)
            runtime.stop()
            try:
                exec(compile(admin_cell, 'admin-after-stop', 'exec'), scope)
                raise AssertionError('panel accepted a stopped server')
            except RuntimeError as error:
                assert 'Сервер не работает' in str(error)
            print('✓ full rerun stops only the previous owned server; panel refuses a stopped runtime')

            # Previously published one-link notebooks still display the panel.
            calls.clear(); before = len(shown)
            exec(compile(legacy_cell, 'legacy-colab-cell', 'exec'), scope)
            assert calls == [SERVER_URL] and len(shown) == before + 1
            assert scope['_los_prod_admin']['api']('/admin/state')['ok']
            scope['_los_prod_runtime'].stop()
            print('✓ previously published one-link cell remains compatible')

            # A failed server step must not execute the second URL or change an
            # unreadable database. Do not offer to recreate it automatically.
            bad_bytes = b'not a sqlite database'
            db_path.write_bytes(bad_bytes)
            calls.clear(); before = len(shown)
            try:
                exec(compile(server_cell, 'bad-database-cell', 'exec'), scope)
                raise AssertionError('bad database was accepted')
            except RuntimeError as error:
                assert 'резервную копию' in str(error)
            assert calls == [SERVER_URL] and len(shown) == before
            assert db_path.read_bytes() == bad_bytes
            assert scope['_los_prod_runtime'] is None
            try:
                exec(compile(admin_bytes, 'admin-without-server', 'exec'), {'__name__': '__main__'})
                raise AssertionError('admin ran without a server')
            except RuntimeError as error:
                assert 'Сначала запустите сервер' in str(error)
            print('✓ failed backup leaves database bytes untouched')

            if HISTORICAL:
                # Run actual historical and published Node server code on two
                # disposable SQLite databases. Never execute the old launcher,
                # which uses broad process-killing commands.
                for revision, expect_readonly in (('8d6ba29', True), (PANEL_PIN, False)):
                    root = temp / ('historical-' + revision[:12]); root.mkdir()
                    archive = subprocess.check_output(['git', 'archive', '--format=tar', revision, 'server'], cwd=ROOT)
                    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:') as tar:
                        for member in tar.getmembers():
                            assert member.name == 'server' or member.name.startswith('server/')
                            assert not member.issym() and not member.islnk() and '..' not in Path(member.name).parts
                        tar.extractall(root)
                    (root / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
                    with socket.socket() as sock:
                        sock.bind(('127.0.0.1', 0)); historical_port = sock.getsockname()[1]
                    historical_db = root / 'disposable.db'
                    log_path = root / 'server.log'
                    log = log_path.open('wb')
                    env = dict(os.environ, PORT=str(historical_port), DB_FILE=str(historical_db),
                               ADMIN_TOKEN='synthetic-historical-token', PUBLIC_URL='')
                    for key in ('LOS_COURIER_LAB', 'GH_TOKEN', 'LOS_RUNTIME_ID'):
                        env.pop(key, None)
                    # File-change/start-time checks have a conservative tick
                    # margin; finish extracting the checkout before startup.
                    time.sleep(.08)
                    process = subprocess.Popen([node, 'server.js'], cwd=root / 'server', env=env,
                                               stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
                    historical_url = f'http://127.0.0.1:{historical_port}'
                    hist_urls, hist_downloads = [], []
                    try:
                        deadline = time.monotonic() + 20
                        while True:
                            if process.poll() is not None:
                                raise AssertionError(f'{revision} server exited: {log_path.read_text(errors="replace")}')
                            try:
                                with socket.create_connection(('127.0.0.1', historical_port), timeout=.3):
                                    break
                            except OSError:
                                if time.monotonic() > deadline:
                                    raise AssertionError(f'{revision} server did not start')
                                time.sleep(.05)
                        with sqlite3.connect(historical_db) as db:
                            db.execute("INSERT INTO players (name,money) VALUES ('TestOne',1000)")
                            db.execute("INSERT INTO players (name,money) VALUES ('TestTwo',5000)")
                        old_server = {'proc': process, 'state': {'stop': False}, 'APP': str(root),
                                      'PORT': historical_port, 'admin_token': env['ADMIN_TOKEN'], 'LOG_F': str(log_path)}
                        historical_scope = {'__name__': '__main__', '_los_server': old_server}
                        def historical_only(opener, request, *args, **kwargs):
                            url = request.full_url if isinstance(request, urllib.request.Request) else str(request)
                            if url.startswith(PANEL_PREFIX):
                                name = url[len(PANEL_PREFIX):]
                                assert name in ('colab_admin.py', 'admin_lib.py')
                                assert not request.get_header('X-admin-token') and not request.get_header('Authorization')
                                assert not args and not kwargs.get('data')
                                hist_downloads.append(name)
                                return io.BytesIO(PINNED_PANEL[name])
                            assert url.startswith(historical_url + '/'), 'admin token may go only to the local process'
                            hist_urls.append((url, kwargs.get('data')))
                            return opener_open(opener, request, *args, **kwargs)
                        with patch.object(urllib.request.OpenerDirector, 'open', historical_only):
                            exec(compile(admin_cell, f'historical-{revision}', 'exec'), historical_scope)
                            hist_panel = historical_scope['_los_legacy_admin']
                            assert hist_panel['_los_readonly'] is expect_readonly
                            assert hist_panel['api']('/admin/state')['ok']
                            titles = ([hist_panel['tabs'].get_title(i) for i in range(4)] if REAL_WIDGETS
                                      else [hist_panel['tabs'].titles[i] for i in range(4)])
                            assert titles == ['ИГРОКИ', 'ПРЕДМЕТЫ', 'ЛОГИ', 'АДМИН']
                            if expect_readonly:
                                assert set(hist_downloads) == {'colab_admin.py', 'admin_lib.py'}
                            else:
                                assert not hist_downloads
                                # Independently walk static local requires in the
                                # exact historical server. Its write guard must
                                # cover every transitive app module and the JSON
                                # catalogue, not merely the entry-point hash.
                                guard = hist_panel['_los_can_write']
                                cells = dict(zip(guard.__code__.co_freevars, (c.cell_contents for c in guard.__closure__)))
                                manifest = cells['full_hashes']
                                pending, walked = ['server.js'], set()
                                while pending:
                                    name = pending.pop()
                                    if name in walked:
                                        continue
                                    walked.add(name)
                                    data = (root / 'server' / name).read_bytes()
                                    assert hashlib.sha256(data).hexdigest() == manifest.get(name), name
                                    for child in re.findall(rb"require\(\s*['\"]\./([^'\"]+)['\"]\s*\)", data):
                                        pending.append(child.decode('ascii'))
                                walked.add('vehicle-visual-catalogue.json')
                                assert set(manifest) == walked
                                assert hashlib.sha256((root / 'server/vehicle-visual-catalogue.json').read_bytes()).hexdigest() == manifest['vehicle-visual-catalogue.json']
                            tools = hist_panel['_los_server_tools']
                            before_post = sum(data is not None for _, data in hist_urls)
                            tools['confirm'].value = True
                            tools['buttons']['maintenance_on'].click()
                            if expect_readonly:
                                assert all(button.disabled for button in tools['buttons'].values())
                                assert sum(data is not None for _, data in hist_urls) == before_post
                            else:
                                assert sum(data is not None for _, data in hist_urls) == before_post + 1
                                assert hist_panel['api']('/admin/state')['server']['maintenance']
                                tools['confirm'].value = True
                                tools['buttons']['maintenance_off'].click()
                                assert not hist_panel['api']('/admin/state')['server']['maintenance']
                            hist_panel['SELECTORS']['items']['select'].value = 'TestTwo'
                            assert all(selector['select'].value == 'TestTwo' for selector in hist_panel['SELECTORS'].values())
                            hist_panel['money_amt'].value = '1000'
                            before_post = sum(data is not None for _, data in hist_urls)
                            result = hist_panel['money_custom']()
                            with sqlite3.connect(historical_db) as db:
                                value = db.execute("SELECT money FROM players WHERE name='TestTwo'").fetchone()[0]
                            if expect_readonly:
                                assert not result['ok'] and value == 5000
                                assert sum(data is not None for _, data in hist_urls) == before_post
                            else:
                                assert result['ok'] and value == 6000
                                row_id = hist_panel['PL'].current()['id']
                                rejected = hist_panel['api']('/admin/action', {'action':'money_give','name':'TestTwo',
                                    'playerId':row_id+9999,'amount':1000,'mode':'add'})
                                assert not rejected['ok']
                                with sqlite3.connect(historical_db) as db:
                                    assert db.execute("SELECT money FROM players WHERE name='TestTwo'").fetchone()[0] == 6000
                            displayed, requests = hist_panel['admin_panel'], len(hist_downloads)
                            exec(compile(admin_cell, f'historical-redisplay-{revision}', 'exec'), historical_scope)
                            assert historical_scope['_los_legacy_admin']['admin_panel'] is displayed
                            assert len(hist_downloads) == requests and process.poll() is None
                            if not expect_readonly:
                                # A changed dependency must block even an already
                                # open panel. Restoring the same bytes after Node
                                # started is not proof of what it loaded in memory.
                                dependency = root / 'server/account-store.cjs'
                                original = dependency.read_bytes()
                                dependency.write_bytes(original + b'\n// changed during test\n')
                                before_requests = len(hist_urls)
                                tools['confirm'].value = True
                                tools['buttons']['maintenance_on'].click()
                                assert len(hist_urls) == before_requests, 'upgraded controls must recheck the running code'
                                rejected = hist_panel['api']('/admin/action', {'action':'money_give','name':'TestTwo',
                                    'playerId':row_id,'amount':1000,'mode':'add'})
                                assert not rejected['ok'] and len(hist_urls) == before_requests
                                assert hist_panel['api']('/admin/state')['ok'], 'read-only access should still work'
                                dependency.write_bytes(original)
                                assert not hist_panel['_los_can_write'](), 'restored bytes must not prove loaded code'
                                exec(compile(admin_cell, 'historical-changed-dependency', 'exec'), historical_scope)
                                restricted = historical_scope['_los_legacy_admin']
                                assert restricted is not hist_panel and restricted['_los_readonly']
                                before_requests = len(hist_urls)
                                rejected = restricted['api']('/admin/action', {'action':'money_give','name':'TestTwo',
                                    'playerId':row_id,'amount':1000,'mode':'add'})
                                assert not rejected['ok'] and len(hist_urls) == before_requests
                                with sqlite3.connect(historical_db) as db:
                                    assert db.execute("SELECT money FROM players WHERE name='TestTwo'").fetchone()[0] == 6000
                                assert process.poll() is None
                            process.terminate(); process.wait(timeout=10)
                            before_requests = len(hist_urls)
                            assert not hist_panel['api']('/admin/state')['ok']
                            assert len(hist_urls) == before_requests
                        print(f'✓ actual {revision[:12]} Node/SQLite: four tabs, process binding, '
                              + ('read-only historical server' if expect_readonly else 'guarded money action and stale-ID refusal'))
                    finally:
                        if process.poll() is None:
                            process.terminate(); process.wait(timeout=10)
                        log.close()
            else:
                print('⚠ historical Git revisions not exercised (pass --history when they are available)')
    finally:
        current = scope.get('_los_prod_runtime')
        if current is not None:
            current.stop()

print('✓ Python widgets: ' + ('real ipywidgets' if REAL_WIDGETS else 'local stubs'))
print('⚠ Colab/Drive and ngrok were substituted; real Colab and public connectivity were not tested')
