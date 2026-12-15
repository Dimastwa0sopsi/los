from google.colab import output
from IPython.display import display

output.enable_custom_widget_manager()

# Для colab_start_fixed.py: не меняем сервер и туннель. Если установленная
# панель устарела, берём только проверенный комплект виджетов, без токена.
def _los_show_legacy_panel(scope):
    import hashlib, json, os, stat, tempfile, time, urllib.request
    from pathlib import Path
    old = scope.get('_los_server')
    proc = old.get('proc') if isinstance(old, dict) else None
    state = old.get('state') if isinstance(old, dict) else None
    if (not isinstance(state, dict) or state.get('stop') or proc is None
            or not callable(getattr(proc, 'poll', None)) or proc.poll() is not None):
        raise RuntimeError('Сервер не работает. Сначала запустите сервер.')
    port, token, app = old.get('PORT'), old.get('admin_token'), old.get('APP')
    if type(port) is not int or not 1 <= port <= 65535 or not isinstance(token, str) or not token or not isinstance(app, str):
        raise RuntimeError('Не удалось определить настройки старого сервера; он не изменён.')
    source = Path(app) / 'server'
    base = f'http://127.0.0.1:{port}'

    # /version не является уникальным идентификатором процесса: дополнительно
    # сверяем, что именно этот Node владеет слушающим сокетом (Linux /proc).
    def bound():
        if old.get('proc') is not proc or old.get('state') is not state or state.get('stop') or proc.poll() is not None:
            return False
        try:
            fds = set()
            for fd in Path(f'/proc/{proc.pid}/fd').iterdir():
                try:
                    target = os.readlink(fd)
                    if target.startswith('socket:[') and target.endswith(']'):
                        fds.add(target[8:-1])
                except OSError:
                    continue
            for table in ('/proc/net/tcp', '/proc/net/tcp6'):
                try:
                    for line in Path(table).read_text().splitlines()[1:]:
                        fields = line.split()
                        if (len(fields) > 9 and fields[3] == '0A' and fields[9] in fds
                                and int(fields[1].rsplit(':', 1)[1], 16) == port):
                            return True
                except OSError:
                    continue
        except (OSError, ValueError, AttributeError):
            pass
        return False

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    def get_json(path, headers=None):
        req = urllib.request.Request(base + path, headers=headers or {})
        with opener.open(req, timeout=4) as response:
            return json.loads(response.read(1_000_001))
    try:
        server_code = (source / 'server.js').read_bytes()
        build = hashlib.sha1(server_code).hexdigest()[:12]
        version = get_json('/version')
        if (version.get('server') != 'los-gorod' or version.get('build') != build or not bound()):
            raise ValueError('server process or build mismatch')
        if not get_json('/admin/state', {'X-Admin-Token': token}).get('ok') or not bound():
            raise ValueError('admin unavailable')
    except Exception:
        raise RuntimeError('Не удалось проверить процесс, порт, сборку или токен старого сервера. Он не изменён.') from None

    # Проверяем не только server.js, но и его локальные модули. Файлы должны
    # быть обычными и не меняться после старта процесса; сравниваем также его
    # рабочую папку. Это не проверяет память Node и сторонние npm-зависимости.
    full_hashes = {
        'server.js': 'bdfee003c76b7ae75cb2f5f4fe969bf84a5ad2c4c87a6a1b794ac61300870243',
        'moderation.cjs': 'cfe337753bdb585a54ae8180195aea06a79a8a00157e09274e15a31348c3933e',
        'ads.cjs': '02dbf1fe17979ea1bf9437e95b059131473f825917054edc64d6ca379165ae06',
        'notices.cjs': '05102095b0ea6fb1e5ab2b79e46693f46feafb2afb6321684fd90d774bd0b5f9',
        'account-store.cjs': '492ae2fc6f5c9136cd1e376fc4214345ab3c7a03dca92076e6e9c1ba41614c4b',
        'bank-store.cjs': '90c1bbc2b4c60f0ee2b98d89bbafc30716d18b903c434897d6130dc8ad8b358f',
        'business-owners.cjs': '51973c7449f7d163bb46ce25e4c8a135502415278a6228ee0cfa6e17cc7feb47',
        'radio-sync.cjs': 'e5809674d47c224b3c63c4d7adc5291aa1ae389026e2ae2f948fa5d09d49ac9d',
        'hamster-spawn.cjs': '971751ec2f8fd71718b2b9da87d6174f50ab22bb487fc8c15ad30f6b144d1e10',
        'hamster-world.cjs': 'a3f4b8ae0993caeb0b21986d6d676080dc504ff208fc52554c6578f6fc05b3e9',
        'offline-vehicles.cjs': 'c246a80f698d4745673181301a4400402d07727bc8e26b8f7ab300b1afade0a5',
        'vehicle-side-text.cjs': '8d25f1e63d4386649b2ce7b0ea8fa578adbc0a15c28b2cd8e2a6e7e28691f646',
        'account-auth.cjs': '84b47885754673d66cf104c618f5b47498bc36325449ae0d59b6b6acb838b8c0',
        'account-revisions.cjs': 'c0add76d2fd6086684c0f40d0b9cf89ef2d8889ea79556f907b22b55f65bb245',
        'parked-vehicles-lab.cjs': '9e6ae7031f792d80eb903fc0c255868885bdd32ff4708c79b5568b54c5a81bfb',
        'vehicle-visual-catalogue.cjs': '059a870f5f68c9e00141191e871bfddd87d02ad725eeb3c6498c3c66528f71ac',
        'vehicle-visual-catalogue.json': '7f7af0ec54e0c02be5779a918e36272379be54ab6786fe035d1fb30857ba5a0a',
    }
    def full_code_matches():
        try:
            if not bound() or not os.path.samefile(source, f'/proc/{proc.pid}/cwd'):
                return False
            # Поле starttime в /proc задано в тиках после загрузки. Небольшой
            # запас учитывает округление тиков и может включить только просмотр.
            line = Path(f'/proc/{proc.pid}/stat').read_text()
            fields = line[line.rfind(')') + 2:].split()
            start = time.time() - time.clock_gettime(time.CLOCK_BOOTTIME) + int(fields[19]) / os.sysconf('SC_CLK_TCK')
            for name, expected in full_hashes.items():
                path = source / name
                info = path.lstat()
                if (not stat.S_ISREG(info.st_mode) or info.st_ctime_ns / 1e9 >= start - 0.02
                        or hashlib.sha256(path.read_bytes()).hexdigest() != expected):
                    return False
            return bound()
        except (OSError, ValueError, IndexError, AttributeError):
            return False

    readonly = not full_code_matches()
    panel = scope.get('_los_legacy_admin')
    binding = scope.get('_los_legacy_panel_binding')
    if (isinstance(binding, tuple) and len(binding) == 4 and binding[0] is old and binding[1] is proc
            and binding[2] == port and binding[3] == token
            and isinstance(panel, dict) and panel.get('admin_panel') is not None
            and panel.get('_los_readonly') == readonly):
        display(panel['admin_panel'])
        return
    if isinstance(panel, dict) and isinstance(panel.get('RETRY'), dict):
        panel['RETRY']['on'] = False

    pin = 'ae0a22719c6b3195f54270dd4dc57dfc3a8729c0'
    hashes = {
        'colab_admin.py': 'ff8a49f93d80691f44e74d7f999dd8127ce4354a6ac2250d76ef4147acb420ec',
        'admin_lib.py': 'ca5a919d09d0ee426cc5931de834f60dc5d01aebe1dbd1986acb7ceb30ae1f9c',
    }
    read_paths = frozenset(('/version', '/admin/state', '/admin/actions', '/admin/items',
                            '/admin/log', '/admin/inventory', '/admin/chat-log', '/admin/tunnel'))
    keys = ('LOS_COLAB_TEST', 'LOS_COLAB_LOCAL', 'LOS_PANEL_CONFIG', 'LOS_PANEL_SERVER_DIR', 'LOS_PANEL_SERVER_LOG')
    previous = {key: os.environ.get(key) for key in keys}
    panel = None
    try:
        with tempfile.TemporaryDirectory(prefix='los-legacy-admin-') as folder:
            bundle = Path(folder)
            for name, expected in hashes.items():
                try:
                    data = (source / name).read_bytes()
                except OSError:
                    data = b''
                if hashlib.sha256(data).hexdigest() != expected:
                    # Fixed public URL only: no token, cookies, proxy or redirects.
                    url = f'https://raw.githubusercontent.com/Dimastwa0sopsi/los/{pin}/server/{name}'
                    try:
                        with opener.open(urllib.request.Request(url), timeout=20) as response:
                            data = response.read(1_000_001)
                    except OSError:
                        raise RuntimeError('Не удалось загрузить файлы панели с GitHub; сервер не изменён. Повторите эту ячейку.') from None
                if len(data) > 1_000_000 or hashlib.sha256(data).hexdigest() != expected:
                    raise RuntimeError('Не совпала контрольная сумма файлов панели; сервер не изменён.')
                (bundle / name).write_bytes(data)
            if not bound():
                raise RuntimeError('Сервер перезапускается. Повторите только ячейку админки.')
            code = (bundle / 'colab_admin.py').read_text(encoding='utf-8')
            request_marker = 'def _request(url, body=None, timeout=15, admin=False):\n'
            api_marker = 'def api(path, body=None, timeout=15):\n'
            display_marker = 'admin_panel = W.VBox([header, tabs])\n'
            if any(code.count(marker) != 1 for marker in (request_marker, api_marker, display_marker)):
                raise RuntimeError('Неподдерживаемый комплект панели; сервер не изменён.')
            code = code.replace(request_marker, request_marker +
                "    if not _los_bound():\n        return 0, ''\n"
                "    if (body is not None or urllib.parse.urlsplit(url).path not in _los_read_paths) and (_los_readonly or not _los_can_write()):\n        return 403, ''\n", 1)
            code = code.replace(api_marker, api_marker +
                "    if not _los_bound():\n        return {'ok': False, 'error': 'Сервер перезапущен. Повторите ячейку панели.'}\n"
                "    if (body is not None or urllib.parse.urlsplit(path).path not in _los_read_paths) and (_los_readonly or not _los_can_write()):\n"
                "        return {'ok': False, 'error': 'Эта сборка сервера доступна только для просмотра.'}\n", 1)
            code = code.replace(display_marker, display_marker + """
if _los_readonly:
    _allowed = {'🔌 Подключиться', '🔄 Обновить', '⏹ Отключиться', '🔄 Обновить игроков',
                '🎒 Последний снимок инвентаря', '🔄 Обновить логи', 'Показать чат', '← Новее',
                'Старее →', '🔎 Показать адрес'}
    _stack = [admin_panel]
    while _stack:
        _widget = _stack.pop()
        _stack.extend(getattr(_widget, 'children', ()))
        if isinstance(_widget, W.Button) and _widget.description not in _allowed:
            _widget.disabled = True
    _warning = W.HTML(value='<b>Только просмотр: эта сборка сервера не подтверждена для безопасных команд. '
                            'Сервер не перезапущен. Для изменений потребуется его обновление позднее.</b>')
    admin_panel = W.VBox([_warning, admin_panel])
""", 1)
            with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=folder) as config:
                json.dump({'ADMIN_TOKEN': token, 'LOCAL_URL': base}, config)
                config.flush()
                os.environ.pop('LOS_COLAB_TEST', None)
                os.environ.update(LOS_COLAB_LOCAL='1', LOS_PANEL_CONFIG=config.name,
                                  LOS_PANEL_SERVER_DIR=str(bundle), LOS_PANEL_SERVER_LOG=str(old.get('LOG_F') or ''))
                panel = {'__name__': '__los_legacy_local_admin__', '_los_bound': bound,
                         '_los_readonly': readonly, '_los_can_write': full_code_matches, '_los_read_paths': read_paths}
                exec(compile(code, str(bundle / 'colab_admin.py'), 'exec'), panel)
    except Exception:
        if isinstance(panel, dict) and isinstance(panel.get('RETRY'), dict):
            panel['RETRY']['on'] = False
        raise
    finally:
        for key, value in previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
    if not bound() or not panel.get('LOCAL_MODE') or panel.get('BASE') != base or not panel.get('CONN', {}).get('ok'):
        if isinstance(panel.get('RETRY'), dict):
            panel['RETRY']['on'] = False
        raise RuntimeError('Панель не подключилась к работающему серверу. Повторите только эту ячейку.')
    scope['_los_legacy_admin'] = panel
    scope['_los_legacy_panel_binding'] = (old, proc, port, token)

_runtime = globals().get('_los_prod_runtime')
_launcher = globals().get('_los_prod_module')
_legacy = globals().get('_los_server')
_legacy_proc = _legacy.get('proc') if isinstance(_legacy, dict) else None
_legacy_state = _legacy.get('state') if isinstance(_legacy, dict) else None
_legacy_live = (isinstance(_legacy_state, dict) and not _legacy_state.get('stop')
                and _legacy_proc is not None and callable(getattr(_legacy_proc, 'poll', None))
                and _legacy_proc.poll() is None)
_prod_live = (_runtime is not None and not _runtime.stop_event.is_set()
              and _runtime.server is not None and _runtime.server.poll() is None)
if _prod_live and _legacy_live:
    raise RuntimeError('В этой среде найдены два работающих сервера. Уточните, какой нужен; они не изменены.')
elif _prod_live:
    if _launcher is None:
        raise RuntimeError('Не найден запускатель этой копии сервера.')
    with _runtime.lock:
        if (_runtime.stop_event.is_set() or _runtime.server is None or _runtime.server.poll() is not None
                or not _runtime.wait_server(timeout=4)):
            raise RuntimeError('Сервер не работает. Сначала запустите сервер.')
        _panel = globals().get('_los_prod_admin')
        if isinstance(_panel, dict) and _panel.get('admin_panel') is not None:
            display(_panel['admin_panel'])
        else:
            _launcher.show_running_admin(globals())
elif _legacy_live:
    _los_show_legacy_panel(globals())
elif _runtime is not None or isinstance(_legacy, dict):
    raise RuntimeError('Сервер не работает. Сначала запустите сервер.')
else:
    raise RuntimeError('Сначала запустите сервер в этой среде Colab.')

# Дополняем прежнюю панель кнопками всего сервера без замены её файлов и без
# перезапуска Node. Для нового комплекта эти кнопки уже встроены в панель.
def _los_attach_server_tools(scope, panel, runtime=None):
    import contextlib, urllib.parse
    if not isinstance(panel, dict) or not panel.get('LOCAL_MODE') or panel.get('SERVER_ACTIONS'):
        return
    base = panel.get('BASE', '')
    parsed = urllib.parse.urlsplit(base)
    if (parsed.scheme != 'http' or parsed.hostname != '127.0.0.1' or not parsed.port
            or parsed.username or parsed.password or parsed.path not in ('', '/') or parsed.query or parsed.fragment):
        raise RuntimeError('Новая секция работает только с локальной панелью этого сервера.')
    old = scope.get('_los_server') if runtime is None else None
    proc = runtime.server if runtime is not None else old.get('proc') if isinstance(old, dict) else None
    previous = panel.get('_los_server_tools')
    if isinstance(previous, dict) and previous.get('proc') is proc and previous.get('active'):
        return
    W = panel['W']
    target_tab = panel['tabs'].children[3]
    children = list(target_tab.children)
    if isinstance(previous, dict):
        previous['active'] = False
        for button in previous.get('buttons', {}).values():
            button.disabled = True
        children = [child for child in children if child is not previous.get('container')]
    read_only = bool(panel.get('_los_readonly'))
    entry = W.Text(value='', description='Объявление', placeholder='Сообщение игрокам', layout=W.Layout(width='440px'))
    confirm = W.Checkbox(value=False, description='Подтверждаю следующее действие для всего сервера', disabled=read_only)
    entry.observe(lambda _change: setattr(confirm, 'value', False), 'value')
    tools = {'proc': proc, 'active': True, 'confirm': confirm, 'announcement': entry, 'buttons': {}}
    labels = {'announce': '📢 Отправить всем', 'maintenance_on': '🚧 Закрыть вход',
              'maintenance_off': '🔓 Открыть вход', 'backup': '🗄️ Копия базы'}

    def still_bound():
        if not tools['active'] or proc is None or proc.poll() is not None:
            return False
        if runtime is not None:
            return (scope.get('_los_prod_runtime') is runtime and runtime.server is proc
                    and not runtime.stop_event.is_set() and base == runtime.local_url
                    and runtime.wait_server(timeout=4))
        return (scope.get('_los_server') is old and not panel.get('_los_readonly')
                and callable(panel.get('_los_bound')) and panel['_los_bound']()
                and callable(panel.get('_los_can_write')) and panel['_los_can_write']())

    def act(action):
        confirmed = confirm.value is True
        confirm.value = False
        if action not in labels or not confirmed:
            return panel['say_msg'](False, 'Подтвердите следующее действие для всего сервера')
        if not panel.get('CONN', {}).get('ok'):
            return panel['say_msg'](False, 'Нет связи с сервером — нажмите «Подключиться»')
        catalogue = panel.get('CATALOG') or {}
        if not catalogue.get('loaded') or action not in catalogue.get('ids', set()):
            return panel['say_msg'](False, 'Это действие не подтверждено каталогом сервера')
        body = {'action': action}
        if action == 'announce':
            text = str(entry.value or '').strip()
            try:
                units = len(text.encode('utf-16-le')) // 2
            except UnicodeEncodeError:
                units = 201
            if not text or units > 200 or any(ord(char) < 32 for char in text):
                return panel['say_msg'](False, 'Введите объявление: 1–200 символов без переносов строк')
            body['text'] = text
        lock = runtime.lock if runtime is not None else contextlib.nullcontext()
        with lock:
            if not still_bound():
                return panel['say_msg'](False, 'Процесс или сборка не подтверждены. Повторите вторую ячейку; старый сервер может быть только для просмотра.')
            code, result = panel['_request'](base + '/admin/action', body, 15, admin=True)
            if code == 200 and isinstance(result, dict):
                answer = result
            elif code in (401, 403):
                answer = {'ok': False, 'error': 'Нет доступа к действию'}
            else:
                answer = {'ok': False, 'error': 'Ответ на команду не получен: она могла выполниться. Проверьте состояние и журнал перед повтором.'}
            message = answer.get('message') or answer.get('error') or 'Нет ответа'
            if answer.get('ok') and action == 'backup':
                message += ' · копия находится на том же сервере; сохраните отдельную копию вне него'
            if answer.get('ok') and action == 'announce':
                entry.value = ''
            panel['say_msg'](bool(answer.get('ok')), message)
            panel['show_rows'](answer.get('rows') or [])
            panel['HIST'].add(labels[action], bool(answer.get('ok')), message, '')
            panel['hist_view'].value = panel['HIST'].html()
            # Читаем состояние, но никогда автоматически не повторяем POST.
            panel['reload_players']()
        return answer

    for action, label in labels.items():
        button = W.Button(description=label, disabled=read_only, layout=W.Layout(margin='2px', width='auto'))
        button.on_click(lambda _button, name=action: act(name))
        tools['buttons'][action] = button
    warning = ('Только просмотр: эта сборка не подтверждена для команд. ' if read_only else '')
    description = W.HTML(value=warning + 'Действия относятся ко всему серверу, а не выбранному игроку. '
                         'Техработы закрывают новые входы, но не отключают игроков и сбрасываются при перезапуске. '
                         'Копия базы создаётся на том же диске и не заменяет независимый бэкап.')
    controls = W.VBox([panel['head']('Весь сервер'), description, entry, confirm,
                       panel['flow'](list(tools['buttons'].values()))])
    tools['container'] = controls
    children.append(controls)
    target_tab.children = tuple(children)
    panel['_los_server_tools'] = tools

if _prod_live:
    _los_attach_server_tools(globals(), globals().get('_los_prod_admin'), _runtime)
elif _legacy_live:
    _los_attach_server_tools(globals(), globals().get('_los_legacy_admin'))
