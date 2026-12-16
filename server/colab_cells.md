# Colab: сервер и админка — две отдельные ячейки

Обе ячейки выполняйте **в одном блокноте и одной подключённой среде Colab**. Если сервер уже работает в этой среде, первую ячейку повторять не нужно — сразу запустите вторую.

Если сервер уже работает, удобнее открыть [готовый код только админки](colab_admin_no_restart.py), скопировать его целиком в новую ячейку **того же блокнота** и выполнить её. Также доступен блокнот [colab_two_cells.ipynb](colab_two_cells.ipynb): если сервер уже запущен, копируйте из него **только вторую ячейку в тот же блокнот**, где он работает. Новое окно блокнота не подключается автоматически к его процессу.

### Ячейка 1 — запуск сервера

```python
import urllib.request
_LOS_SERVER_ONLY = True
exec(urllib.request.urlopen('https://raw.githubusercontent.com/Dimastwa0sopsi/los/main/server/colab_production.py').read())
```

### Ячейка 2 — показать админку, не перезапуская сервер

```python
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
```

Первая ячейка использует **опубликованную** ветку `main`, а не неопубликованные изменения текущей рабочей ветки. Вторая не скачивает код сервера и не перезапускает сервер; её можно повторить. Для старого запуска при необходимости она отдельно скачивает файлы панели, как описано ниже. Панель работающего production-сервера берётся из его комплекта и показывается повторно. Если в ней ещё нет раздела «Весь сервер», вторая ячейка добавляет его к уже открытым виджетам без замены файлов и без перезапуска Node. Старый запуск одной ссылкой остаётся совместимым.

Если сервер в этой среде запущен через `colab_start_fixed.py`, вторая ячейка также откроет четырёхраздельную панель **без остановки сервера**. Она сверяет живой процесс с владельцем слушающего порта в `/proc`, проверяет `/version`, сборку `server.js` и токен; административные запросы идут только на `127.0.0.1`. Если локальные файлы панели отсутствуют или не совпадают с закреплёнными версиями, загружаются только необходимые из двух файлов панели из фиксированной опубликованной ревизии и проверяется SHA-256; токен при загрузке не передаётся. Файлы работающего сервера не заменяются. При смене процесса старая панель перестаёт отправлять запросы; повторите вторую ячейку.

**Ограничение старых серверов:** доступные команды зависят от сервера, а не от вида панели. Полные действия в этом режиме разрешены только для сборки `ae0a227`: она поддерживает защиту ID игрока и актуальную обработку баланса. Дополнительно сверяются локальные модули этой сборки, рабочая папка процесса и время изменения файлов. Если проверка не удалась или файлы менялись после старта, панель работает **только для просмотра**; повторите ячейку, чтобы обновить вид кнопок. Проверка повторяется перед изменяющими действиями. Чтобы управлять игроками на старой сборке, потребуется позже отдельно обновить сервер в согласованное время. Проверки не подтверждают содержимое памяти Node или сторонних npm-зависимостей, а проверка сокета не заменяет уникальный идентификатор процесса и не устраняет все гонки перезапуска. Настоящий Google Colab ещё не проверен.

Если виджеты всё ещё не видны: откройте вывод именно второй ячейки и повторите её; проверьте, что среда Colab не перезапущена и блокнот разрешает выполнение виджетов. Если показана ошибка, сохраните её текст без секретов и сообщите администратору. Подмена Colab в тестах не гарантирует работу виджетов в настоящем Colab.

Клиент игры открывается на [основном сайте](https://dimastwa0sopsi.github.io/los/). Не публикуйте блокнот и не предоставляйте доступ к настройкам на Диске: там находятся секреты сервера.

- Основная база — `MyDrive/los-gorod/data/game.db`, старые настройки — `MyDrive/los-gorod/cfg.json`. Существующие настройки сохраняются. Если прежнего ngrok authtoken нет или он отклонён, ячейка запросит его **скрытым вводом внутри Colab**; не отправляйте токены в чат.
- Перед запуском с существующей базой SQLite делает локальный снимок с учётом зафиксированного WAL. Проверенный снимок копируется в `MyDrive/los-gorod/data/backups/`, где сравнивается по SHA-256 и повторно проверяется SQLite. При ошибке сервер не открывает исходную базу для записи; сообщение может содержать техническую причину проверки исходника и копии. Не удаляйте `game.db`, `game.db-wal` или старые бэкапы и не присылайте саму базу. Если базы нет, создание пустой требует явного подтверждения; данные отдельного теста в неё автоматически не переносятся.
- Перед запуском убедитесь, что другой Colab больше не использует эту базу. Проверенная копия — снимок на момент резервирования; межсессионная блокировка Google Drive этим запускателем не гарантируется. Повтор этой ячейки останавливает только созданные ею процессы; чужие процессы по имени или порту не завершаются.
- Сначала пробуется прежний постоянный домен ngrok. Если он недоступен, ячейка пытается получить запасной адрес. Всегда отправляйте игрокам напечатанную ссылку с `?srv=…`: она обновит ранее сохранённый адрес и при возвращении к постоянному домену. Адрес не публикуется автоматически в GitHub. Если туннель вовсе не открылся, панель и сервер могут работать локально, но игроки не подключатся; причина выводится в Colab без токена.
- Публичная проверка сверяет случайный идентификатор процесса, чтобы не принять за новый сервер другой экземпляр с той же сборкой. Если проверка не удалась, это отображается отдельно от успешного локального запуска. Colab может отключить среду, а доступность ngrok зависит от аккаунта и сети.

## Четыре раздела панели

В каждом разделе есть поиск, фильтр, список и карточка игрока. Выбор **общий**: если выбрать другого игрока в одном разделе, он изменится во всех. При обновлении и фильтрации выбранный ник не переключается на первого; если аккаунт удалён или заменён, его нужно выбрать заново. Для действий вместе с ником проверяется идентификатор записи.

- **ИГРОКИ** — выдать целую сумму от $1 до $100 000 000 за операцию; баланс не может превышать $2 147 483 647. Деньги записываются в базу и офлайн-игроку. Телепорт: выберите перемещаемого игрока в списке и другого в поле «К кому». Перемещаемый игрок должен быть онлайн; для офлайн-цели используется последняя известная позиция.
- **ПРЕДМЕТЫ** — выберите предмет и целое количество 1–200. В списке отдельные предметы игры, готовых наборов выдачи нет. Игрок должен быть онлайн. Патроны добавляются в боезапас; просмотр инвентаря показывает последний присланный снимок, он может быть неактуален и не включает боезапас.
- **ЛОГИ** — последние 150 строк stdout/stderr сервера этой среды, журнал администраторских действий и история нажатий панели; отдельно доступен сохранённый общий чат по дням UTC. Выбор игрока не фильтрует общий журнал сервера. Нажмите «Обновить логи» для нового снимка.
- **АДМИН** — бан, мут, варн, кик, лечение, убийство, сытость, голод и дополнительные действия. Срок 0 означает без срока; иначе от 1 до 525600 минут. Для бана, кика, убийства, истощения и возрождения нужна отдельная галочка, которая сбрасывается после нажатия. Предметы, телепорт, лечение, голод и кик требуют игрока онлайн. Заморозка офлайн-игрока применяется при его входе, но действует только до перезапуска сервера.
- **Весь сервер** внутри раздела «АДМИН» — объявление, закрытие и открытие входа на время техработ и ручная копия базы. Выбирать игрока не требуется; перед **каждым** действием нужна отдельная галочка. Техработы не отключают уже подключённых игроков и сбрасываются при перезапуске. Копия создаётся на том же диске, может ненадолго задержать сервер и не является независимым или автоматически проверенным бэкапом. При режиме «только просмотр» кнопки недоступны. При потере ответа команда могла выполниться: проверьте состояние и журнал перед повтором.

Команды онлайн-игре передаются по WebSocket без отдельной квитанции о применении: успешный ответ означает, что сервер отправил команду подключённому клиенту, а не что изменение уже сохранено. Если ответ потерян, проверьте игрока и журнал перед повторной выдачей, чтобы не отправить её дважды.

Если панель уже создана, но её не видно, можно повторно показать её через `display(_los_prod_admin['admin_panel'])`. При недоступности виджетов повторите ячейку; она включает менеджер виджетов Colab. Остановить только сервер и туннель этой ячейки: `_los_prod_runtime.stop()`.

## Игровая админка и публичный ник

Это отдельная функция планшета, не панель Colab. Она **по умолчанию отключена**. Сервер выдаёт право только аккаунту с исходным логином `Kitty_Kittys` и заранее подтверждённым ID его существующей записи. Публичный ник, поле `is_admin` и регистрация другого аккаунта прав не дают.

Чтобы узнать ID, после подключения Диска можно отдельно выполнить **только чтение** в своём приватном Colab. Ячейка не создаёт базу и не меняет сервер или данные:

```python
from pathlib import Path
import sqlite3

db = Path('/content/drive/MyDrive/los-gorod/data/game.db')
if not db.is_file():
    raise RuntimeError('Основная база не найдена; ничего не создано и не изменено')
with sqlite3.connect(db.as_uri() + '?mode=ro', uri=True, timeout=5) as con:
    rows = con.execute('''SELECT p.id, p.name FROM players AS p
                          JOIN accounts AS a ON a.display_name = p.name
                          WHERE a.login_key = ?''', ('kitty_kittys',)).fetchall()
if len(rows) != 1:
    raise RuntimeError('Не найдена ровно одна связанная запись игрока и аккаунта; настройки не менялись')
print('ID записи и исходный логин:', rows[0])
```

Само совпадение имени **не доказывает владение**: сначала сверьте найденный ID с историей именно вашего существующего аккаунта. Если есть сомнения, не включайте право. Только после проверки добавьте в существующий приватный `MyDrive/los-gorod/cfg.json` ключ `LOS_GAME_ADMIN_PLAYER_ID` со значением найденного положительного целого ID, сохранив все остальные поля. Не отправляйте этот файл, базу, пароли или токены в чат. Чтобы отключить право, удалите этот ключ. Для изменения настройки нужен **согласованный перезапуск** обновлённого сервера; открытие одной лишь панели Colab его не обновляет. Нужен также обновлённый игровой клиент. Старый сервер не поддерживает смену ника или эту админку.

Смена публичного ника не меняет логин для входа, прогресс и имущество; прежние публичные имена резервируются. После начала использования этой функции не откатывайте сервер на старую сборку: она не знает о резервировании имён. Перед любым обновлением или восстановлением используйте проверенную резервную копию базы. Обычные передачи денег и предметов по игровому чату остаются доставкой без подтверждения и могут потеряться при обрыве; банковские переводы используют отдельный механизм. Во время запуска и действия наблюдения такие передачи заблокированы до списания — сначала завершите наблюдение. Оно не гарантирует полной скрытности: исчезновение персонажа или голоса может быть заметно.

## Отдельный тестовый комплект

Для изолированных экспериментов `python3 scripts/make-colab-test.py` создаёт в `artifacts/` тестовый блокнот, соответствующий ZIP и копируемые ячейки. Такой тест использует `MyDrive/los-gorod-test/data/game.db`, отдельные аккаунты и собственный клиент и **не обновляет основной сайт или базу**. Публичный архив предыдущего тестового комплекта является снимком прежнего состояния, а не основным запускателем; его Cloudflare Quick Tunnel не открылся в реальной среде Colab. Доступность этого туннеля и продолжительность сессии не гарантируются.

## Проверки разработчика

```bash
npm run check:admin
npm run check:admin-browser
npm run check:colab-production
# При установленном ipywidgets — та же проверка с настоящими Python-виджетами:
python3 scripts/colab-production-check.py --widgets
python3 scripts/colab-two-link-check.py --widgets
# Для всех проверок двух ячеек нужна закреплённая ревизия ae0a227 в истории Git.
# Флаг --history дополнительно требует 8d6ba29 и запускает оба Node/SQLite:
python3 scripts/colab-two-link-check.py --widgets --history
# С настоящим git clone опубликованной версии и npm ci (туннель остаётся подменой):
python3 scripts/colab-production-check.py --package
python3 scripts/colab-two-link-check.py --package
```

Production smoke проверяет реальный Node/WebSocket/SQLite-сервер, резервирование с WAL, миграцию старой базы, отказ без копии, перезапуск, изоляцию чужих процессов и панель. Дополнительно выполняются обе точные ячейки из этого документа: отдельный запуск, повтор панели без перезапуска сервера, прежняя односсылочная ячейка и отказ при проблемной базе. Флаг `--history` запускает реальные серверы двух указанных ревизий на временных базах с подменённым пространством имён старого запускателя: проверяет просмотр старой сборки и денежное действие с защитой ID на новой. Он не запускает сам старый запускатель. Google Drive, Google Colab, загрузка панели и ngrok в тестах подменены, поэтому они **не доказывают** их доступность в реальной среде.

## Старые способы запуска

`colab_start_fixed.py`, `colab_one.py`, `colab_cell.py` и `colab_setup.py` — устаревшие варианты. Некоторые из них завершают процессы широкими командами или меняют старую папку приложения. Для основного сервера используйте две отдельные ячейки в начале этого документа; не смешивайте основную и тестовую базы.

## Один запуск сервера вместе с панелью

Для **следующего запуска**, когда сервер в этой среде ещё не работает, можно выполнить одну ячейку. Она запускает сервер и после него открывает админку. Не выполняйте её повторно, если сервер уже работает: повторный запуск заменит текущий процесс и отключит игроков. Все резервные копии и проверки production-запуска сохраняются.

```python
import urllib.request
exec(urllib.request.urlopen('https://raw.githubusercontent.com/Dimastwa0sopsi/los/main/server/colab_production.py').read())
```

Чтобы открыть обновлённый интерфейс в существующей production-сессии без перезапуска, можно использовать `colab_admin_live.py`: он загружает проверенные по SHA-256 фиксированные файлы интерфейса и проверяет процесс сервера. Журнал не читается автоматически: откройте раздел «ЛОГИ» и нажмите обновление. Игровые команды видны в панели, но отправка клиенту не подтверждает их применение или сохранение.
