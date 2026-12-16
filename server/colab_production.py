"""Одна ячейка Colab: основной сервер и локальная админка.

The main() bootstrap clones one atomic main revision into /content, installs
its dependencies, then executes this same module from that checkout. It never
resets the user's Drive checkout or kills processes by name/port. The Drive
SQLite database is backed up and checked before the new server opens it.
"""
from __future__ import annotations

import getpass
import hashlib
import importlib
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

REPO = 'https://github.com/Dimastwa0sopsi/los.git'
SITE = 'https://dimastwa0sopsi.github.io/los/'
DEFAULT_DOMAIN = 'sandbank-economic-zeppelin.ngrok-free.dev'
NODE_VERSION = 'v22.18.0'
PYNGROK_VERSION = '7.2.3'


def _say(icon, *parts):
    print(icon, *parts, flush=True)


def _redact(text, *secrets_to_hide):
    text = str(text or '')
    for secret in secrets_to_hide:
        if secret:
            text = text.replace(str(secret), '[скрыто]')
    text = re.sub(r'(?i)(authtoken[=: ]+)[^\s,;]+', r'\1[скрыто]', text)
    text = re.sub(r'(https?://)[^/@\s]+:[^/@\s]+@', r'\1[скрыто]@', text)
    return text[-2500:]


def _run(args, cwd, env, timeout=1200):
    try:
        result = subprocess.run(args, cwd=str(cwd), env=env, stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, timeout=timeout, check=False)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise RuntimeError('Не удалось выполнить команду: ' + _redact(error, env.get('GH_TOKEN'))) from None
    if result.returncode:
        raise RuntimeError('Команда завершилась с ошибкой:\n' + _redact(result.stdout, env.get('GH_TOKEN')))
    return result.stdout


def _supported_node(version):
    try:
        major, minor = map(int, version.split('.')[:2])
        return (major == 20 and minor >= 19) or (major == 22 and minor >= 12) or major > 22
    except (AttributeError, TypeError, ValueError):
        return False


def _node(tools):
    tools = Path(tools)
    tools.mkdir(parents=True, exist_ok=True)
    system = shutil.which('node')
    if system:
        try:
            version = subprocess.check_output([system, '-p', 'process.versions.node'], text=True, timeout=10).strip()
            npm = shutil.which('npm')
            if npm and _supported_node(version):
                return system, npm
        except (OSError, subprocess.SubprocessError):
            pass
    home = tools / ('node-' + NODE_VERSION + '-linux-x64')
    node, npm = home / 'bin/node', home / 'bin/npm'
    if not node.is_file():
        name = f'node-{NODE_VERSION}-linux-x64.tar.xz'
        base = f'https://nodejs.org/dist/{NODE_VERSION}/'
        archive, checksums = tools / name, tools / 'SHASUMS256.txt'
        _say('⬇️', 'Устанавливаю отдельный Node.js…')
        for url, target in ((base + name, archive), (base + 'SHASUMS256.txt', checksums)):
            req = urllib.request.Request(url, headers={'User-Agent': 'los-gorod-colab/1.0'})
            with urllib.request.urlopen(req, timeout=120) as response, target.open('wb') as out:
                shutil.copyfileobj(response, out)
        expected = ''
        for line in checksums.read_text(encoding='utf-8').splitlines():
            row = line.split()
            if len(row) == 2 and row[1] == name:
                expected = row[0]
                break
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        if not expected or digest != expected:
            raise RuntimeError('Не совпала контрольная сумма Node.js')
        with tarfile.open(archive) as bundle:
            root = tools.resolve()
            for member in bundle.getmembers():
                target = (root / member.name).resolve()
                if root != target and root not in target.parents:
                    raise RuntimeError('Недопустимый путь в архиве Node.js')
                if member.issym() or member.islnk():
                    link = (target.parent / member.linkname).resolve()
                    if root != link and root not in link.parents:
                        raise RuntimeError('Недопустимая ссылка в архиве Node.js')
            bundle.extractall(root)
        archive.unlink(missing_ok=True)
    if not node.is_file() or not npm.is_file():
        raise RuntimeError('Не удалось установить Node.js')
    return str(node), str(npm)


def _install_env(node, home):
    # Retain network proxy and certificate settings needed by Colab/npm, but do
    # not pass game tokens or unrelated Node options to install scripts.
    keep = ('HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy',
            'SSL_CERT_FILE', 'SSL_CERT_DIR', 'REQUESTS_CA_BUNDLE')
    env = {key: os.environ[key] for key in keep if os.environ.get(key)}
    env.update({'PATH': str(Path(node).parent) + os.pathsep + os.environ.get('PATH', '/usr/local/bin:/usr/bin:/bin'),
                'HOME': str(home), 'LANG': 'C.UTF-8', 'GIT_TERMINAL_PROMPT': '0'})
    home = Path(home)
    home.mkdir(parents=True, exist_ok=True)
    # When native binaries are unavailable, use the matching downloaded Node headers.
    header_home = Path(node).resolve().parent.parent
    header = header_home / 'include/node/node_version.h'
    try:
        version = subprocess.check_output([node, '-p', 'process.versions.node'], text=True, timeout=10).strip()
        macros = dict(re.findall(r'^#define NODE_(MAJOR|MINOR|PATCH)_VERSION\s+(\d+)', header.read_text(), re.M))
        if version == '.'.join(macros[k] for k in ('MAJOR', 'MINOR', 'PATCH')):
            env['npm_config_nodedir'] = str(header_home)
    except (OSError, KeyError, subprocess.SubprocessError):
        pass
    return env


def prepare_source(run_dir, *, repo=REPO, ref='main'):
    """Obtain one revision and its matching server/admin/dependencies."""
    run_dir = Path(run_dir)
    source = run_dir / 'source'
    env = dict(os.environ, GIT_TERMINAL_PROMPT='0')
    _say('⬇️', 'Загружаю опубликованную версию игры с GitHub…')
    _run(['git', 'clone', '--quiet', '--depth', '1', '--single-branch', '--branch', ref, repo, str(source)], run_dir, env)
    for name in ('package.json', 'package-lock.json', 'server/server.js', 'server/profile-nicknames.cjs',
                 'server/colab_admin.py', 'server/admin_lib.py', 'server/colab_admin_start.py', 'server/colab_production.py'):
        if not (source / name).is_file():
            raise RuntimeError('В загруженной версии не хватает файла: ' + name)
    revision = _run(['git', 'rev-parse', 'HEAD'], source, env, timeout=30).strip()
    if not re.fullmatch(r'[a-f0-9]{40}', revision):
        raise RuntimeError('Не удалось определить версию GitHub')
    return source, revision


def prepare_dependencies(source, run_dir):
    node, npm = _node(Path(run_dir) / 'tools')
    env = _install_env(node, Path(run_dir) / 'home')
    _say('📦', 'Устанавливаю зависимости сервера; первый запуск может занять несколько минут…')
    _run([npm, 'ci', '--no-audit', '--no-fund'], source, env)
    # The repository is an ES module; the Node server is CommonJS. Only the
    # temporary checkout is changed, never the Drive copy or GitHub.
    (Path(source) / 'server/package.json').write_text('{"type":"commonjs"}\n', encoding='utf-8')
    _run([node, '-e', "require('ws');const D=require('better-sqlite3');new D(':memory:').close()"],
         Path(source) / 'server', env, timeout=30)
    return node


def _read_config(path):
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError) as error:
        raise RuntimeError('Не удалось прочитать настройки на Диске; файл не изменён: ' + str(path)) from error
    if not isinstance(data, dict):
        raise RuntimeError('Неверный формат настроек на Диске; файл не изменён: ' + str(path))
    return data


def _write_config(path, data):
    """Preserve unrelated existing settings; never expose token values in output."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix='.cfg-', suffix='.tmp', dir=str(path.parent))
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as out:
            json.dump(data, out, ensure_ascii=False, indent=2)
            out.write('\n')
            out.flush()
            os.fsync(out.fileno())
        try:
            os.chmod(name, 0o600)
        except OSError:
            pass
        os.replace(name, path)
    except BaseException:
        Path(name).unlink(missing_ok=True)
        raise


def _configuration(drive_root):
    lg = Path(drive_root) / 'los-gorod'
    lg.mkdir(parents=True, exist_ok=True)
    path = lg / 'cfg.json'
    cfg = _read_config(path)
    token = str(cfg.get('NGROK_AUTHTOKEN') or os.environ.get('NGROK_AUTHTOKEN') or '').strip()
    if not token:
        _say('🔑', 'Для доступа игроков нужен ngrok. Токен вводится скрыто и остаётся на вашем Диске.')
        token = getpass.getpass('Ngrok authtoken (Enter — пока без интернета): ').strip()
    if '\n' in token or '\r' in token or len(token) > 1000:
        raise RuntimeError('Некорректный формат ngrok authtoken')
    admin = str(cfg.get('ADMIN_TOKEN') or '').strip()
    if len(admin) < 12 or admin == 'losgorod-admin':
        admin = secrets.token_urlsafe(32)
        _say('🔐', 'Создан новый секретный ключ админки (его не нужно вводить вручную).')
    domain = str(cfg.get('STATIC_DOMAIN') or DEFAULT_DOMAIN).strip().lower()
    if not re.fullmatch(r'[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?', domain) or '..' in domain:
        raise RuntimeError('Некорректный STATIC_DOMAIN в настройках на Диске; файл не изменён')
    game_admin_id = str(cfg.get('LOS_GAME_ADMIN_PLAYER_ID') or '').strip()
    if game_admin_id and not re.fullmatch(r'[1-9]\d{0,14}', game_admin_id):
        raise RuntimeError('Неверный LOS_GAME_ADMIN_PLAYER_ID в настройках; файл не изменён.')
    updated = dict(cfg, ADMIN_TOKEN=admin, STATIC_DOMAIN=domain)
    if 'LOS_GAME_ADMIN_PLAYER_ID' in cfg:
        # Use exactly the validated form when constructing the Node process;
        # otherwise e.g. surrounding spaces pass validation but disable it.
        if game_admin_id:
            updated['LOS_GAME_ADMIN_PLAYER_ID'] = game_admin_id
        else:
            updated.pop('LOS_GAME_ADMIN_PLAYER_ID', None)
    if token:
        updated['NGROK_AUTHTOKEN'] = token
    if updated != cfg:
        _write_config(path, updated)
    return lg, path, updated, token, admin, domain


def _integrity_result(connection):
    """Return bounded SQLite diagnostics, without querying player contents."""
    try:
        rows = connection.execute('PRAGMA integrity_check(10)').fetchall()
    except sqlite3.Error as error:
        return False, ('Ошибка SQLite: ' + str(error).replace('\n', ' '))[:1500]
    if rows == [('ok',)]:
        return True, 'ok'
    details = [' '.join(str(row[0]).split())[:300] for row in rows[:10] if row]
    return False, ('; '.join(details) or 'SQLite не вернул результат')[:1500]


def _file_sha256(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.digest()


def _check_standalone_backup(path, label):
    # The staged database has been closed and converted to DELETE journal mode;
    # it has no WAL. Immutable mode prevents creating sidecars during verification.
    connection = sqlite3.connect(Path(path).resolve().as_uri() + '?mode=ro&immutable=1', uri=True, timeout=5)
    try:
        ok, detail = _integrity_result(connection)
    finally:
        connection.close()
    if not ok:
        raise RuntimeError(label + ': ' + detail)


def backup_database(source, backup_dir, timeout=90, staging_dir=None):
    """Back up committed WAL locally, then verify the standalone copy on Drive.

    Only a fully checked copy is published. The source is opened read-only and
    is never repaired, replaced, or used as a fallback when a check fails.
    """
    source, backup_dir = Path(source), Path(backup_dir)
    if not source.is_file():
        raise FileNotFoundError('Существующая игровая база не найдена')
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    target = backup_dir / f'game-before-start-{stamp}-{secrets.token_hex(6)}.db'
    partial = target.with_suffix('.db.partial')
    deadline = time.monotonic() + timeout
    partial_owned = renamed = False
    try:
        with tempfile.TemporaryDirectory(prefix='sqlite-backup-', dir=str(staging_dir) if staging_dir else None) as folder:
            staged = Path(folder) / 'game.db'
            src = dst = None
            try:
                src = sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True, timeout=5)
                dst = sqlite3.connect(str(staged), timeout=5)
                def progress(_status, _remaining, _total):
                    if time.monotonic() > deadline:
                        raise TimeoutError('Превышено время создания копии: возможно, база занята')
                try:
                    src.backup(dst, pages=256, progress=progress, sleep=0.2)
                except sqlite3.Error as error:
                    _, source_detail = _integrity_result(src)
                    raise RuntimeError('SQLite не смог создать локальную копию: ' + str(error)
                                       + '\nИсходная база, только чтение: ' + source_detail) from error
                ok, detail = _integrity_result(dst)
                if not ok:
                    _, source_detail = _integrity_result(src)
                    raise RuntimeError('Локальная копия: ' + detail
                                       + '\nИсходная база, только чтение: ' + source_detail)
                # Closing a standalone DELETE-mode backup folds the committed
                # WAL data into one file before copying it to Drive.
                mode = dst.execute('PRAGMA journal_mode=DELETE').fetchone()
                if not mode or str(mode[0]).lower() != 'delete':
                    raise RuntimeError('Не удалось подготовить автономную копию SQLite')
            finally:
                if dst is not None:
                    dst.close()
                if src is not None:
                    src.close()
            _check_standalone_backup(staged, 'Ошибка локальной копии после закрытия')
            expected = _file_sha256(staged)
            fd = os.open(partial, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            partial_owned = True
            with os.fdopen(fd, 'wb') as output, staged.open('rb') as incoming:
                shutil.copyfileobj(incoming, output, length=1024 * 1024)
                output.flush()
                os.fsync(output.fileno())
            if _file_sha256(partial) != expected:
                raise RuntimeError('Копия на Google Диске не совпадает с проверенной локальной копией')
            _check_standalone_backup(partial, 'Ошибка проверки копии на Google Диске')
            if target.exists():
                raise FileExistsError('Имя резервной копии уже занято; прежняя копия не изменена')
            os.replace(partial, target)
            partial_owned, renamed = False, True
            if _file_sha256(target) != expected:
                raise RuntimeError('Копия на Google Диске изменилась после сохранения')
            _check_standalone_backup(target, 'Ошибка итоговой проверки копии на Google Диске')
            return target
    except BaseException:
        for owned in ([partial] if partial_owned else []) + ([target] if renamed else []):
            try:
                owned.unlink(missing_ok=True)
            except OSError:
                _say('⚠️', 'Не удалось удалить непроверенную копию:', owned, 'Не используйте её для восстановления.')
        raise


def _free_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


def _json(url, headers=None, timeout=4, local=False):
    req = urllib.request.Request(url, headers=headers or {})
    if local:
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, req, fp, code, msg, headers, newurl):
                return None
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    else:
        opener = urllib.request.build_opener()
    with opener.open(req, timeout=timeout) as response:
        return json.loads(response.read(1_000_001).decode('utf-8'))


def _valid_public_url(url):
    try:
        parts = urllib.parse.urlsplit(str(url or ''))
        if (parts.scheme != 'https' or not parts.hostname or parts.username is not None or parts.password is not None
                or parts.port not in (None, 443) or parts.path not in ('', '/') or parts.query or parts.fragment):
            return ''
        return 'https://' + parts.netloc.lower()
    except ValueError:
        return ''


def _pyngrok():
    try:
        from pyngrok import conf, ngrok, process
    except ImportError:
        _say('📦', 'Устанавливаю pyngrok…')
        cmd = [sys.executable, '-m', 'pip', 'install', '--quiet', f'pyngrok=={PYNGROK_VERSION}']
        result = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=300)
        if result.returncode:
            raise RuntimeError('Не удалось установить pyngrok:\n' + _redact(result.stdout))
        importlib.invalidate_caches()
        from pyngrok import conf, ngrok, process
    return conf, ngrok, process


class Tunnel:
    def __init__(self, config, process, url):
        self.config, self.process, self.url = config, process, url

    def alive(self):
        return self.process.is_process_running(self.config.ngrok_path)

    def stop(self):
        # This is a unique executable path for this launch, not pyngrok's
        # shared default; no unrelated ngrok process is terminated.
        self.process.kill_process(self.config.ngrok_path)


def _auth_error(text):
    text = str(text).lower()
    return any(mark in text for mark in ('err_ngrok_4018', 'err_ngrok_105', 'invalid authtoken', 'invalid ngrok authtoken'))


def start_tunnel(token, domain, port, run_dir):
    if not token:
        return None, 'Токен ngrok не введён'
    tunnel_dir = Path(tempfile.mkdtemp(prefix='ngrok-', dir=str(run_dir)))
    conf, ngrok, process = _pyngrok()
    config_file = tunnel_dir / 'ngrok.yml'
    # Keep the credential out of process arguments and console output. JSON
    # string syntax is valid YAML, including for unusual token characters.
    config_file.write_text('version: "2"\nauthtoken: ' + json.dumps(token) + '\n', encoding='utf-8')
    config_file.chmod(0o600)
    config = conf.PyngrokConfig(ngrok_path=str(tunnel_dir / 'ngrok'), config_path=str(config_file),
                                auth_token='', api_key='', startup_timeout=30, request_timeout=8)
    last = ''
    try:
        for index, fixed in enumerate((True, True, False)):
            label = 'постоянный домен' if fixed else 'запасной адрес'
            result = None
            try:
                opts = {'domain': domain} if fixed else {}
                result = ngrok.connect(str(port), 'http', pyngrok_config=config, **opts)
                url = _valid_public_url(result.public_url)
                if not url:
                    raise RuntimeError('ngrok вернул недопустимый адрес')
                if fixed and urllib.parse.urlsplit(url).hostname != domain:
                    raise RuntimeError('ngrok вернул не тот постоянный домен')
                return Tunnel(config, process, url), ''
            except Exception as error:                     # noqa: BLE001
                # A returned but invalid address may already have allocated a
                # tunnel; release only that tunnel before the next attempt.
                if result is not None and getattr(result, 'public_url', None):
                    try:
                        ngrok.disconnect(result.public_url, pyngrok_config=config)
                    except Exception:
                        pass
                last = _redact(error, token)
                _say('⚠️', label + ':', last)
                if _auth_error(last):
                    break
                if index < 1:
                    time.sleep(2)
    except BaseException:
        process.kill_process(config.ngrok_path)
        config_file.unlink(missing_ok=True)
        raise
    process.kill_process(config.ngrok_path)
    config_file.unlink(missing_ok=True)
    return None, last or 'ngrok не открыл туннель'


def _node_env(node, run_dir, db, port, token, public, instance, game_admin_id=''):
    # A clean environment prevents accidental test mode, GitHub publication,
    # external NODE_OPTIONS and credentials from another Colab cell.
    env = {'PATH': str(Path(node).parent) + os.pathsep + '/usr/local/bin:/usr/bin:/bin',
           'HOME': str(run_dir), 'LANG': 'C.UTF-8', 'PORT': str(port), 'HOST': '127.0.0.1',
           'ADMIN_TOKEN': token, 'DB_FILE': str(db), 'PUBLIC_URL': public or '',
           'LOS_PUBLIC_URL_ONLY': '1', 'LOS_RUNTIME_ID': instance, 'GAME_SITE': SITE}
    if game_admin_id:
        env['LOS_GAME_ADMIN_PLAYER_ID'] = str(game_admin_id)
    return env


class ProductionRuntime:
    def __init__(self, source, run_dir, lg, node, port, token, tunnel, instance, owns_run_dir=False, game_admin_id=''):
        self.source, self.run_dir, self.lg = Path(source), Path(run_dir), Path(lg)
        self.node, self.port, self.token, self.tunnel, self.instance = node, port, token, tunnel, instance
        self.game_admin_id = game_admin_id
        self.public_url = tunnel.url if tunnel else ''
        self.local_url = f'http://127.0.0.1:{port}'
        self.log = self.lg / 'server.log'
        self.panel_config = self.run_dir / 'admin-local.json'
        self.owns_run_dir = owns_run_dir
        self.server = None
        self.stop_event = threading.Event()
        self.lock = threading.RLock()
        self.restarts = 0
        self.public_verified = False
        self.public_error = ''
        self._tunnel_warned = False

    def start_server(self):
        env = _node_env(self.node, self.run_dir, self.lg / 'data/game.db', self.port,
                        self.token, self.public_url, self.instance, self.game_admin_id)
        with self.log.open('ab', buffering=0) as log:
            log.write(f'\n===== {datetime.now().isoformat(timespec="seconds")} start =====\n'.encode())
            self.server = subprocess.Popen([self.node, str(self.source / 'server/server.js')], cwd=str(self.source),
                                           env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)

    def wait_server(self, timeout=35):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.server is None or self.server.poll() is not None:
                break
            try:
                version = _json(self.local_url + '/version', local=True)
                if isinstance(version, dict) and version.get('server') == 'los-gorod' and version.get('instance') == self.instance:
                    # Never send the admin secret to a process that won the
                    # free-port race or to a redirected URL.
                    state = _json(self.local_url + '/admin/state', {'X-Admin-Token': self.token}, local=True)
                    if isinstance(state, dict) and state.get('ok'):
                        return True
            except (OSError, ValueError, urllib.error.URLError):
                pass
            time.sleep(.25)
        return False

    def tail(self):
        try:
            with self.log.open('rb') as source:
                source.seek(0, os.SEEK_END)
                source.seek(max(0, source.tell() - 4000))
                return source.read().decode('utf-8', 'replace')
        except OSError:
            return '(лог недоступен)'

    def check_public(self, attempts=8):
        self.public_verified = False
        self.public_error = ''
        if not self.public_url:
            self.public_error = 'Публичный адрес не получен'
            return False
        for index in range(attempts):
            try:
                version = _json(self.public_url + '/version', {'ngrok-skip-browser-warning': '1'}, timeout=7)
                if isinstance(version, dict) and version.get('server') == 'los-gorod' and version.get('instance') == self.instance:
                    self.public_verified = True
                    return True
                self.public_error = 'По этому адресу ответил не сервер данной сессии'
            except (OSError, ValueError, urllib.error.URLError) as error:
                self.public_error = _redact(error)
            if index + 1 < attempts:
                time.sleep(2)
        return False

    def watchdog(self):
        while not self.stop_event.wait(15):
            with self.lock:
                if self.stop_event.is_set():
                    return
                if self.server is not None and self.server.poll() is not None:
                    if self.restarts >= 3:
                        if self.restarts == 3:
                            _say('⚠️', 'Сервер упал несколько раз. Откройте логи и перезапустите ячейку.')
                            self.restarts += 1
                    else:
                        self.restarts += 1
                        _say('🔁', f'Перезапускаю сервер ({self.restarts}/3)…')
                        self.start_server()
                        if not self.wait_server():
                            _say('⚠️', 'Перезапуск не удался. Лог:', self.log)
                if self.tunnel and not self._tunnel_warned and not self.tunnel.alive():
                    self._tunnel_warned = True
                    self.public_verified = False
                    _say('⚠️', 'Туннель ngrok остановился. Игрокам сервер недоступен; перезапустите ячейку.')

    def stop(self):
        self.stop_event.set()
        with self.lock:
            if self.server and self.server.poll() is None:
                self.server.terminate()
                try:
                    self.server.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    self.server.kill()
                    self.server.wait(timeout=5)
            if self.tunnel:
                self.tunnel.stop()
            self.panel_config.unlink(missing_ok=True)
            if self.owns_run_dir:
                shutil.rmtree(self.run_dir, ignore_errors=True)


def start_production(source, drive_root, run_dir, node, owns_run_dir=False):
    source, run_dir = Path(source), Path(run_dir)
    lg, cfg_path, cfg, ngrok_token, admin_token, domain = _configuration(drive_root)
    data = lg / 'data'
    data.mkdir(parents=True, exist_ok=True)
    db = data / 'game.db'
    if db.exists():
        if not db.is_file():
            raise RuntimeError('Путь игровой базы не является файлом: ' + str(db))
        try:
            backup = backup_database(db, data / 'backups', staging_dir=run_dir)
        except Exception as error:
            raise RuntimeError('Не удалось проверить резервную копию. Сервер не запущен; исходная база не менялась: ' + str(error)) from error
        _say('💾', 'Проверенная резервная копия базы:', backup)
    else:
        _say('⚠️', 'Основная база не найдена:', db)
        _say('ℹ️', 'Новая база будет пустой; данные отдельного теста автоматически не переносятся.')
        answer = input('Создать пустую игровую базу? Напишите ДА для подтверждения: ').strip().lower()
        if answer not in ('да', 'yes'):
            raise RuntimeError('Создание пустой базы отменено; сервер не запускался.')
    _say('ℹ️', 'Убедитесь, что другой Colab не использует эту же базу.')
    port = _free_port()
    tunnel = None
    try:
        if ngrok_token:
            _say('🌐', 'Подключаю ngrok; сначала пробую прежний постоянный домен…')
            try:
                tunnel, error = start_tunnel(ngrok_token, domain, port, run_dir)
                if not tunnel and _auth_error(error):
                    replacement = getpass.getpass('Ngrok не принял токен. Новый токен скрыто (Enter — пропустить): ').strip()
                    if replacement and '\n' not in replacement and '\r' not in replacement and len(replacement) <= 1000:
                        cfg['NGROK_AUTHTOKEN'] = replacement
                        _write_config(cfg_path, cfg)
                        tunnel, error = start_tunnel(replacement, domain, port, run_dir)
                if not tunnel:
                    _say('⚠️', 'Туннель не открыт. Сервер и админка запустятся локально; игроки не смогут подключиться.')
                    _say('👉', 'Проверьте токен, домен и другие сессии ngrok; затем повторите ячейку.')
            except Exception as error:                     # noqa: BLE001
                _say('⚠️', 'Не удалось подготовить ngrok:', _redact(error, ngrok_token, locals().get('replacement', ''), admin_token))
                _say('👉', 'Сервер и админка будут доступны только внутри Colab.')
        else:
            _say('⚠️', 'Без ngrok сервер и админка будут доступны только внутри Colab.')
        runtime = ProductionRuntime(source, run_dir, lg, node, port, admin_token, tunnel, secrets.token_hex(16), owns_run_dir,
                                    game_admin_id=cfg.get('LOS_GAME_ADMIN_PLAYER_ID', ''))
        runtime.panel_config.write_text(json.dumps({'ADMIN_TOKEN': admin_token, 'LOCAL_URL': runtime.local_url}), encoding='utf-8')
        runtime.panel_config.chmod(0o600)
        runtime.start_server()
        if not runtime.wait_server():
            tail = _redact(runtime.tail(), ngrok_token, admin_token)
            raise RuntimeError('Сервер не запустился. Последние строки:\n' + tail)
        _say('✅', 'Игровой сервер и база работают локально.')
        if tunnel:
            _say('🔎', 'Проверяю, что публичный адрес ведёт именно в эту сессию…')
            if runtime.check_public():
                _say('✅', 'Публичный туннель проверен.')
            else:
                _say('⚠️', 'Не удалось подтвердить публичный туннель из Colab; проверьте ссылку с другого устройства.')
                if runtime.public_error:
                    _say('👉', 'Причина проверки:', _redact(runtime.public_error, ngrok_token, admin_token))
        threading.Thread(target=runtime.watchdog, name='los-server-watchdog', daemon=True).start()
        return runtime
    except BaseException:
        if 'runtime' in locals():
            runtime.stop()
        elif tunnel:
            tunnel.stop()
        raise


def show_admin(source, runtime):
    keys = {'LOS_COLAB_LOCAL': '1', 'LOS_PANEL_CONFIG': str(runtime.panel_config),
            'LOS_PANEL_SERVER_DIR': str(Path(source).resolve() / 'server'),
            'LOS_PANEL_SERVER_LOG': str(runtime.log)}
    old = {key: os.environ.get(key) for key in (*keys, 'LOS_COLAB_TEST')}
    try:
        os.environ.pop('LOS_COLAB_TEST', None)
        os.environ.update(keys)
        namespace = {'__name__': '__los_production_admin__'}
        path = Path(source) / 'server/colab_admin.py'
        exec(compile(path.read_text(encoding='utf-8'), str(path), 'exec'), namespace)
        return namespace
    finally:
        for key, value in old.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


def show_running_admin(scope):
    """Show the panel from the exact checkout that started this server.

    It is safe to call again without restarting the server. Never fall back to
    an old Drive checkout or to a public address with the admin secret.
    """
    runtime = scope.get('_los_prod_runtime')
    module = scope.get('_los_prod_module')
    if runtime is None or module is None or not callable(getattr(module, 'show_admin', None)):
        raise RuntimeError('Сначала запустите сервер в этой среде Colab, затем откройте админку.')
    with runtime.lock:
        if (runtime.stop_event.is_set() or runtime.server is None or runtime.server.poll() is not None
                or not runtime.wait_server(timeout=4)):
            raise RuntimeError('Сервер этой ячейки не работает. Сначала запустите сервер снова.')
        old_admin = scope.get('_los_prod_admin')
        if isinstance(old_admin, dict) and isinstance(old_admin.get('RETRY'), dict):
            old_admin['RETRY']['on'] = False
        panel = module.show_admin(runtime.source, runtime)
        scope['_los_prod_admin'] = panel
    _say('🖥️', 'Админка открыта. Не публикуйте блокнот и доступ к Диску.')
    return panel


def _reject_running_legacy(scope):
    """Don't stop a server created by an older/different notebook."""
    old = scope.get('_los_server')
    proc = old.get('proc') if isinstance(old, dict) else None
    if proc is not None and callable(getattr(proc, 'poll', None)) and proc.poll() is None:
        raise RuntimeError('В этой среде ещё работает старая серверная ячейка. Остановите её или перезапустите среду Colab, затем выполните эту ячейку.')


def main(scope):
    # The two-link cell consumes this one-shot flag. The older one-link cell
    # still starts both server and panel for existing notebooks.
    server_only = scope.pop('_LOS_SERVER_ONLY', False) is True
    from google.colab import drive
    _reject_running_legacy(scope)
    _say('📁', 'Подключаю Google Drive…')
    drive.mount('/content/drive', force_remount=False)
    root = Path('/content/los-gorod-production')
    root.mkdir(parents=True, exist_ok=True)
    run_dir = Path(tempfile.mkdtemp(prefix='run-', dir=str(root)))
    runtime = None
    try:
        source, revision = prepare_source(run_dir)
        # Run the server/panel implementation from the exact same checkout.
        script = source / 'server/colab_production.py'
        spec = importlib.util.spec_from_file_location('los_production_current_' + secrets.token_hex(4), script)
        if spec is None or spec.loader is None:
            raise RuntimeError('Не удалось загрузить запускатель из версии GitHub')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        if not callable(getattr(module, 'show_running_admin', None)):
            raise RuntimeError('Сервер и админка на GitHub обновились в разное время. Повторите ячейку.')
        node = module.prepare_dependencies(source, run_dir)
        previous = scope.get('_los_prod_runtime')
        old_admin = scope.get('_los_prod_admin')
        if isinstance(old_admin, dict) and isinstance(old_admin.get('RETRY'), dict):
            old_admin['RETRY']['on'] = False
        if previous is not None and callable(getattr(previous, 'stop', None)):
            previous.stop()
        scope['_los_prod_runtime'] = None
        scope['_los_prod_module'] = None
        scope['_los_prod_admin'] = None
        runtime = module.start_production(source, '/content/drive/MyDrive', run_dir, node, owns_run_dir=True)
        scope['_los_prod_runtime'] = runtime
        scope['_los_prod_module'] = module
        version = json.loads((source / 'package.json').read_text(encoding='utf-8')).get('version', '?')
        _say('📦', 'Версия игры:', 'v' + str(version), '· коммит', revision[:12])
        if runtime.public_url:
            ws = 'wss://' + runtime.public_url[len('https://'):]
            game_link = SITE + '?srv=' + urllib.parse.quote(ws, safe='')
            _say('🎮', 'Ссылка для игроков:', game_link)
            if urllib.parse.urlsplit(runtime.public_url).hostname != DEFAULT_DOMAIN:
                _say('⚠️', 'Адрес запасной: отправляйте игрокам именно эту ссылку; после перезапуска он может измениться.')
            elif runtime.public_verified:
                _say('🌐', 'Постоянный домен работает. Ссылка выше обновляет адрес сервера в браузере.')
        else:
            _say('⚠️', 'Публичной ссылки нет: для игроков сервер пока недоступен.')
        _say('🗃️', 'Основная база:', Path('/content/drive/MyDrive/los-gorod/data/game.db'))
        if server_only:
            _say('⏭️', 'Сервер запущен. Открываю админку следующим шагом…')
        else:
            # Backwards compatibility with the previously published one-link cell.
            module.show_running_admin(scope)
    except BaseException:
        # Once running, leave the handle visible for a safe rerun even if the
        # widget manager itself fails. Otherwise remove only our temporary files.
        if runtime is None:
            shutil.rmtree(run_dir, ignore_errors=True)
        raise


if __name__ == '__main__':
    main(globals())
