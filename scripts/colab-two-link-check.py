#!/usr/bin/env python3
"""Exercise the documented two-link Colab cell with a real local server.

The two downloads, Colab/Drive and widgets are replaced locally; the launcher,
Node server, SQLite backup and panel API are real. With --package, clone a
published ref and run its real npm ci first. No public ngrok tunnel or actual
Google Colab/Drive availability is claimed by this test.
"""
import importlib.util
import io
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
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

# Execute the actual copy/paste snippet from the documentation, not a second
# hand-maintained copy of the cell.
docs = (ROOT / 'server/colab_cells.md').read_text(encoding='utf-8')
cell = re.search(r'```python\n(.*?)\n```', docs, re.S).group(1)
assert re.findall(r"https://[^']+", cell) == [SERVER_URL, ADMIN_URL]
admin_line = next(line for line in cell.splitlines() if ADMIN_URL in line)
legacy_cell = f"import urllib.request\nexec(urllib.request.urlopen({SERVER_URL!r}).read())"

helper = {'__file__': str(ROOT / 'scripts/admin_panel_smoke.py')}
stub_source = (ROOT / 'scripts/admin_panel_smoke.py').read_text().split("print('  живой сервер:')")[0]
exec(compile(stub_source, helper['__file__'], 'exec'), helper)
widgets = helper['make_widgets']()
shown, mounted, widget_manager = [], [], []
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
        for name in ('server/colab_production.py', 'server/colab_admin_start.py', 'server/colab_cells.md'):
            assert (source / name).read_bytes() == (ROOT / name).read_bytes(), f'{name} differs from the tested revision'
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
    code = (ROOT / 'server/colab_production.py').read_text(encoding='utf-8')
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
    admin_bytes = (ROOT / 'server/colab_admin_start.py').read_bytes()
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
            exec(compile(cell, 'documented-colab-cell', 'exec'), scope)
            runtime = scope['_los_prod_runtime']
            panel = scope['_los_prod_admin']
            assert calls == [SERVER_URL, ADMIN_URL]
            assert runtime.server and runtime.server.poll() is None
            assert not runtime.public_url and not runtime.public_verified
            assert panel['LOCAL_MODE'] and panel['BASE'] == runtime.local_url
            assert panel['api']('/admin/state')['ok'] and shown == [panel['admin_panel']]
            assert [panel['tabs'].titles[i] for i in range(4)] == ['ИГРОКИ', 'ПРЕДМЕТЫ', 'ЛОГИ', 'АДМИН']
            assert mounted and widget_manager
            assert '_LOS_SERVER_ONLY' not in scope, 'server-only flag must not leak to later cells'
            backups = list((lg / 'data/backups').glob('*.db'))
            assert len(backups) == 1
            with sqlite3.connect(backups[0]) as backup:
                assert backup.execute('SELECT value FROM saved_before_test').fetchone() == ('existing data',)
            with sqlite3.connect(db_path) as live:
                assert live.execute('SELECT value FROM saved_before_test').fetchone() == ('existing data',)
            print('✓ exact two-link cell: server starts first, then its matching local admin; existing database backed up')

            # The last link can be repeated without restarting Node. A temporary
            # panel error must leave the server running for a later retry.
            pid = runtime.server.pid
            real_show = scope['_los_prod_module'].show_admin
            def failed_panel(*_args):
                raise RuntimeError('simulated widget failure')
            scope['_los_prod_module'].show_admin = failed_panel
            try:
                exec(compile(admin_line, 'admin-retry', 'exec'), scope)
                raise AssertionError('panel failure was ignored')
            except RuntimeError as error:
                assert 'simulated widget failure' in str(error)
            assert runtime.server.poll() is None and runtime.server.pid == pid
            scope['_los_prod_module'].show_admin = real_show
            exec(compile(admin_line, 'admin-retry', 'exec'), scope)
            assert runtime.server.pid == pid and runtime.server.poll() is None
            assert scope['_los_prod_admin']['api']('/admin/state')['ok'] and len(shown) == 2
            assert panel['RETRY']['on'] is False
            print('✓ panel retry does not restart server and replaces the old retry loop')

            first = runtime; calls.clear()
            exec(compile(cell, 'documented-colab-cell', 'exec'), scope)
            runtime = scope['_los_prod_runtime']
            assert calls == [SERVER_URL, ADMIN_URL]
            assert first.server.poll() is not None and not first.run_dir.exists()
            assert runtime.server.poll() is None and runtime.server.pid != pid
            assert len(list((lg / 'data/backups').glob('*.db'))) == 2
            assert scope['_los_prod_admin']['api']('/admin/state')['ok']
            with sqlite3.connect(db_path) as live:
                assert live.execute('SELECT value FROM saved_before_test').fetchone() == ('existing data',)
            runtime.stop()
            try:
                exec(compile(admin_line, 'admin-after-stop', 'exec'), scope)
                raise AssertionError('panel accepted a stopped server')
            except RuntimeError as error:
                assert 'Сервер этой ячейки не работает' in str(error)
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
                exec(compile(cell, 'bad-database-cell', 'exec'), scope)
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
            print('✓ failed backup stops before the admin link; database bytes remain untouched')
    finally:
        current = scope.get('_los_prod_runtime')
        if current is not None:
            current.stop()

print('✓ Colab/Drive/widgets and ngrok were substituted; real public connectivity was not tested')
