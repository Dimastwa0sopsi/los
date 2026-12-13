"""Isolated Colab test launcher. Called by the accompanying notebook, not colab_one.py.

The source is an uploaded snapshot; no Git clone, reset, push, production config,
production DB, production domain, or global process kill is used here.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import queue
import secrets
import shutil
import socket
import subprocess
import tarfile
import tempfile
import threading
import time
import urllib.error
import urllib.request

CLOUDFLARED_URL = 'https://github.com/cloudflare/cloudflared/releases/download/2026.11.0/cloudflared-linux-amd64'
CLOUDFLARED_SHA256 = '51f7c68b57ed7269164075d7e789efce5b59355982f06392deeb037d982a51fd'
NODE_VERSION = 'v22.18.0'


def _run(args, cwd, env, timeout=1200):
    print('⚙️', ' '.join(map(str, args[:3])), flush=True)
    result = subprocess.run(args, cwd=str(cwd), env=env, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError('Команда завершилась с ошибкой:\n' + result.stdout[-5000:])
    return result.stdout


def _download(url, path):
    request = urllib.request.Request(url, headers={'User-Agent': 'los-isolated-test/1.0'})
    with urllib.request.urlopen(request, timeout=120) as response, open(path, 'wb') as out:
        shutil.copyfileobj(response, out)


def _sha256(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def _node_supported(version):
    try:
        major, minor = map(int, version.split('.')[:2])
        # Vite 7 requires Node 20.19+ or 22.12+ (not 22.0–22.11).
        return (major == 20 and minor >= 19) or (major == 22 and minor >= 12) or major > 22
    except (AttributeError, TypeError, ValueError):
        return False


def _node(tools):
    system = shutil.which('node')
    if system:
        try:
            v = subprocess.check_output([system, '-p', 'process.versions.node'], text=True, timeout=10).strip()
            if _node_supported(v):
                npm = shutil.which('npm')
                if npm:
                    return system, npm
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
    home = tools / ('node-' + NODE_VERSION + '-linux-x64')
    node, npm = home / 'bin/node', home / 'bin/npm'
    if not node.exists():
        # Separate binary under the test runtime; never modifies system Node or Drive production.
        name = f'node-{NODE_VERSION}-linux-x64.tar.xz'
        base = f'https://nodejs.org/dist/{NODE_VERSION}/'
        archive, sums = tools / name, tools / 'SHASUMS256.txt'
        print('⬇️ Устанавливаю отдельный Node.js для теста…', flush=True)
        _download(base + name, archive)
        _download(base + 'SHASUMS256.txt', sums)
        rows = [line.split() for line in sums.read_text().splitlines()]
        expected = next((a for a, b in rows if b == name), '')
        if not expected or _sha256(archive) != expected:
            raise RuntimeError('Не совпала контрольная сумма Node.js')
        with tarfile.open(archive) as f:
            root = tools.resolve()
            for member in f.getmembers():
                target = (root / member.name).resolve()
                if root != target and root not in target.parents:
                    raise RuntimeError('Недопустимый путь в архиве Node.js')
                if member.issym() or member.islnk():
                    # Node distribution has relative links (npm/npx); reject unsafe targets.
                    link = (target.parent / member.linkname).resolve()
                    if root != link and root not in link.parents:
                        raise RuntimeError('Недопустимая ссылка в архиве Node.js')
            f.extractall(root)
    return str(node), str(npm)


def _client_env(node):
    # Do not inherit GH_TOKEN, ngrok/Cloudflare variables, NODE_OPTIONS, or production settings.
    env = {'PATH': str(Path(node).parent) + os.pathsep + '/usr/local/bin:/usr/bin:/bin',
           'HOME': str(Path(node).parent), 'LANG': 'C.UTF-8', 'VITE_TEST_MODE': '1'}
    # Official Node distributions include matching headers. If a native module
    # has no downloadable binary, node-gyp can compile without a second network
    # request to nodejs.org. Never point it at headers for a different version.
    home = Path(node).resolve().parent.parent
    header = home / 'include/node/node_version.h'
    try:
        import re
        version = subprocess.check_output([node, '-p', 'process.versions.node'], text=True, timeout=10).strip()
        macros = dict(re.findall(r'^#define NODE_(MAJOR|MINOR|PATCH)_VERSION\s+(\d+)', header.read_text(), re.M))
        if version == '.'.join(macros[k] for k in ('MAJOR', 'MINOR', 'PATCH')):
            env['npm_config_nodedir'] = str(home)
    except (OSError, KeyError, subprocess.SubprocessError):
        pass
    return env


def _local_json(url, headers=None, timeout=2):
    req = urllib.request.Request(url, headers=headers or {})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req, timeout=timeout) as response:
        return json.loads(response.read().decode('utf-8'))


def _free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def _test_data_dir(drive_root):
    drive_root = Path(drive_root).resolve()
    test = drive_root / 'los-gorod-test'
    data = test / 'data'
    # Do not follow pre-existing symlinks or hardlinks into another Drive
    # location, including SQLite's database and journal companions.
    paths = [test, data, *(data / name for name in ('game.db', 'game.db-wal', 'game.db-shm', 'game.db-journal'))]
    if any(p.is_symlink() for p in paths) or test.resolve() != test or data.resolve() != data:
        raise RuntimeError('Тестовый каталог содержит ссылку и не изолирован')
    for file in paths[2:]:
        if file.exists() and (not file.is_file() or file.stat().st_nlink > 1):
            raise RuntimeError('Тестовая база или её журнал не изолированы')
    data.mkdir(parents=True, exist_ok=True)
    return data


class TestRuntime:
    def __init__(self, server, tunnel, local_url, config, public_url, server_log, tunnel_log, public_file, tunnel_home=None):
        self.server, self.tunnel = server, tunnel
        self.local_url, self.config, self.public_url = local_url, config, public_url
        self.server_log, self.tunnel_log, self.public_file = server_log, tunnel_log, public_file
        self.tunnel_home = Path(tunnel_home) if tunnel_home else None

    def stop(self):
        # Only child process handles started by THIS notebook, never port scans or pkill.
        for proc in (self.tunnel, self.server):
            if proc and proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=5)
        # Runtime files belong solely to this instance; the Drive DB stays put.
        self.config.unlink(missing_ok=True)
        self.public_file.unlink(missing_ok=True)
        if self.tunnel_home is not None:
            shutil.rmtree(self.tunnel_home, ignore_errors=True)


def start_test(source_dir, drive_root='/content/drive/MyDrive', runtime_root='/content/los-gorod-test'):
    source = Path(source_dir).resolve()
    for required in ('package.json', 'package-lock.json', 'server/server.js', 'server/colab_admin.py'):
        if not (source / required).is_file():
            raise RuntimeError('Неполный тестовый архив: нет ' + required)
    runtime = Path(runtime_root).resolve()
    runtime.mkdir(parents=True, exist_ok=True)
    tools = runtime / 'tools'
    tools.mkdir(exist_ok=True)
    data_dir = _test_data_dir(drive_root)
    node, npm = _node(tools)
    env = _client_env(node)
    env['HOME'] = str(runtime / 'home')
    Path(env['HOME']).mkdir(exist_ok=True)
    print('📦 Ставлю зависимости и собираю отдельный клиент. Это может занять несколько минут.', flush=True)
    _run([npm, 'ci', '--no-audit', '--no-fund'], source, env)
    _run([npm, 'run', 'build'], source, env)
    html = source / 'dist/index.html'
    if not html.is_file():
        raise RuntimeError('Тестовый клиент не собрался')
    # The repository is an ES module, but its server is CommonJS.
    (source / 'server/package.json').write_text('{"type":"commonjs"}\n', encoding='utf-8')
    bin_path = tools / 'cloudflared-2026.11.0'
    if not bin_path.is_file() or _sha256(bin_path) != CLOUDFLARED_SHA256:
        tmp = bin_path.with_suffix('.download')
        print('⬇️ Загружаю отдельный Cloudflare Quick Tunnel…', flush=True)
        _download(CLOUDFLARED_URL, tmp)
        if _sha256(tmp) != CLOUDFLARED_SHA256:
            tmp.unlink(missing_ok=True)
            raise RuntimeError('Не совпала контрольная сумма cloudflared')
        tmp.replace(bin_path)
    bin_path.chmod(0o700)
    port = _free_port()
    local = f'http://127.0.0.1:{port}'
    token = secrets.token_urlsafe(32)
    config = runtime / ('admin-' + secrets.token_hex(8) + '.json')
    config.write_text(json.dumps({'ADMIN_TOKEN': token, 'LOCAL_URL': local}), encoding='utf-8')
    config.chmod(0o600)
    log = runtime / ('server-' + str(port) + '.log')
    tunnel_log = runtime / ('tunnel-' + str(port) + '.log')
    public_file = runtime / ('public-' + secrets.token_hex(8) + '.txt')
    env.update({'PORT': str(port), 'ADMIN_TOKEN': token, 'DB_FILE': str(data_dir / 'game.db'),
                'LOS_TEST_MODE': '1', 'LOS_TEST_CLIENT_HTML': str(html),
                'LOS_TEST_PUBLIC_URL_FILE': str(public_file), 'GAME_SITE': local + '/play'})
    # No GitHub token and no PUBLIC_URL are inherited; /admin/publish is also disabled in test mode.
    server = tunnel = tunnel_home = None
    try:
        with open(log, 'ab', buffering=0) as out:
            server = subprocess.Popen([node, str(source / 'server/server.js')], cwd=str(source), env=env, stdout=out, stderr=subprocess.STDOUT)
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            if server.poll() is not None:
                raise RuntimeError('Тестовый сервер завершился:\n' + log.read_text(errors='replace')[-3000:])
            try:
                state = _local_json(local + '/admin/state', {'X-Admin-Token': token})
                if state.get('ok') and _local_json(local + '/version').get('test') is True and server.poll() is None:
                    break
            except (OSError, ValueError, urllib.error.URLError):
                pass
            time.sleep(.2)
        else:
            raise RuntimeError('Тестовый сервер не запустился. Лог: ' + str(log))
        # A quick tunnel gets a random trycloudflare.com hostname, not the production ngrok domain.
        # Its HOME is empty and no Cloudflare credentials/config are inherited.
        tunnel_home = tempfile.mkdtemp(prefix='tunnel-home-', dir=str(runtime))
        tunnel_env = {'PATH': '/usr/local/bin:/usr/bin:/bin', 'HOME': tunnel_home, 'LANG': 'C.UTF-8'}
        tunnel = subprocess.Popen([str(bin_path), 'tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', local],
                                  env=tunnel_env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
        lines = queue.Queue()
        def read_tunnel():
            with open(tunnel_log, 'w', encoding='utf-8') as out:
                for line in tunnel.stdout:
                    out.write(line); out.flush(); lines.put(line)
        threading.Thread(target=read_tunnel, daemon=True).start()
        public = ''
        deadline = time.monotonic() + 90
        import re
        while time.monotonic() < deadline and not public:
            if tunnel.poll() is not None and lines.empty():
                break
            try:
                line = lines.get(timeout=.5)
            except queue.Empty:
                continue
            match = re.search(r'https://[a-z0-9-]+\.trycloudflare\.com', line)
            if match:
                public = match.group(0)
        if not public:
            raise RuntimeError('Не удалось открыть тестовый туннель. Лог: ' + str(tunnel_log))
        public_file.write_text(public, encoding='utf-8')
        public_file.chmod(0o600)
        print('\n✅ ТЕСТОВАЯ ССЫЛКА НА ИГРУ:', public + '/play', flush=True)
        print('🗃️ Отдельная тестовая база:', data_dir / 'game.db', flush=True)
        print('⚠️ Адрес временный. Тестовые аккаунты не связаны с основным сайтом.', flush=True)
        return TestRuntime(server, tunnel, local, config, public, log, tunnel_log, public_file, tunnel_home)
    except BaseException:
        TestRuntime(server, tunnel, local, config, '', log, tunnel_log, public_file, tunnel_home).stop()
        raise


def show_test_admin(source_dir, runtime):
    """Use the existing widget UI but pin it to this test server and its token."""
    keys = {'LOS_COLAB_TEST': '1', 'LOS_TEST_CONFIG': str(runtime.config),
            'LOS_TEST_SERVER_DIR': str(Path(source_dir).resolve() / 'server'),
            'LOS_TEST_SERVER_LOG': str(runtime.server_log)}
    old = {k: os.environ.get(k) for k in keys}
    try:
        os.environ.update(keys)
        namespace = {'__name__': '__los_test_admin__'}
        path = Path(source_dir) / 'server/colab_admin.py'
        exec(compile(path.read_text(encoding='utf-8'), str(path), 'exec'), namespace)
        return namespace
    finally:
        for key, value in old.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
