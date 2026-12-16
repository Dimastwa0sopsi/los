"""Open the updated Colab UI for the already-running production runtime.

Only the two pinned UI files are downloaded, never a server or database. The
admin secret is used only on loopback after the runtime's instance check.
"""
import hashlib as _hashlib
import os as _os
import tempfile as _tempfile
import urllib.request as _urlrequest
from pathlib import Path as _Path

_LOS_UI_REV = '8780f0e5420717e4259487d8183c5f40252b2410'
_LOS_UI_HASHES = {
    'colab_admin.py': '762ccfde8d271df64759898f1b0c9ceaf6d76b4d889b66b4a2858e2ba789bacb',
    'admin_lib.py': 'ca5a919d09d0ee426cc5931de834f60dc5d01aebe1dbd1986acb7ceb30ae1f9c',
}


def _los_open_updated_admin(scope):
    runtime = scope.get('_los_prod_runtime')
    if runtime is None or scope.get('_los_prod_module') is None:
        raise RuntimeError('Не найден работающий production-сервер этой среды. Сервер не изменён.')

    class NoRedirect(_urlrequest.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    opener = _urlrequest.build_opener(_urlrequest.ProxyHandler({}), NoRedirect())
    files = {}
    for name, expected in _LOS_UI_HASHES.items():
        url = f'https://raw.githubusercontent.com/Dimastwa0sopsi/los/{_LOS_UI_REV}/server/{name}'
        try:
            with opener.open(_urlrequest.Request(url), timeout=20) as response:
                data = response.read(1_000_001)
        except (OSError, ValueError):
            raise RuntimeError('Не удалось загрузить обновлённую панель. Сервер не изменён.') from None
        if len(data) > 1_000_000 or _hashlib.sha256(data).hexdigest() != expected:
            raise RuntimeError('Контрольная сумма панели не совпала. Сервер не изменён.')
        files[name] = data

    with runtime.lock:
        proc = runtime.server
        def bound():
            return (scope.get('_los_prod_runtime') is runtime and not runtime.stop_event.is_set()
                    and runtime.server is proc and proc is not None and proc.poll() is None
                    and runtime.wait_server(timeout=4))
        if not bound():
            raise RuntimeError('Не удалось проверить работающий сервер. Он не изменён.')
        with _tempfile.TemporaryDirectory(prefix='los-panel-only-') as folder:
            directory = _Path(folder)
            for name, data in files.items():
                (directory / name).write_bytes(data)
            # Check the exact process and instance before each request, including
            # callbacks on an old panel after the server is stopped/restarted.
            code = files['colab_admin.py'].decode('utf-8')
            marker = 'def _request(url, body=None, timeout=15, admin=False):\n'
            if code.count(marker) != 1:
                raise RuntimeError('Неподдерживаемая версия панели. Сервер не изменён.')
            code = code.replace(marker,
                'def _request(url, body=None, timeout=15, admin=False):\n'
                '    with _los_runtime.lock:\n'
                '        if not _los_bound():\n'
                "            return 0, ''\n"
                '        return _los_request_checked(url, body, timeout, admin)\n\n\n'
                'def _los_request_checked(url, body=None, timeout=15, admin=False):\n', 1)
            keys = {'LOS_COLAB_LOCAL': '1', 'LOS_PANEL_CONFIG': str(runtime.panel_config),
                    'LOS_PANEL_SERVER_DIR': str(directory), 'LOS_PANEL_SERVER_LOG': str(runtime.log)}
            old_env = {key: _os.environ.get(key) for key in (*keys, 'LOS_COLAB_TEST')}
            panel = {'__name__': '__los_live_admin__', '_los_runtime': runtime, '_los_bound': bound}
            try:
                _os.environ.pop('LOS_COLAB_TEST', None)
                _os.environ.update(keys)
                exec(compile(code, str(directory / 'colab_admin.py'), 'exec'), panel)
            finally:
                for key, value in old_env.items():
                    if value is None:
                        _os.environ.pop(key, None)
                    else:
                        _os.environ[key] = value
        if not bound() or not panel.get('LOCAL_MODE') or panel.get('BASE') != runtime.local_url or not panel.get('CONN', {}).get('ok'):
            if isinstance(panel.get('RETRY'), dict):
                panel['RETRY']['on'] = False
            raise RuntimeError('Панель не подключилась к серверу. Сервер не изменён.')
        previous = scope.get('_los_prod_admin')
        if isinstance(previous, dict) and isinstance(previous.get('RETRY'), dict):
            previous['RETRY']['on'] = False
        scope['_los_prod_admin'] = panel
    print('✅ Обновлённая панель открыта. Сервер и база не перезапускались.')


_los_open_updated_admin(globals())
