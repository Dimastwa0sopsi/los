import datetime, html, json, math, os, sys, threading, time, urllib.error, urllib.parse, urllib.request

TEST_MODE = os.environ.get('LOS_COLAB_TEST') == '1'
LOCAL_MODE = os.environ.get('LOS_COLAB_LOCAL') == '1'
if TEST_MODE and LOCAL_MODE:
    raise RuntimeError('Нельзя одновременно открыть тестовую и основную панель')
PRIVATE_MODE = TEST_MODE or LOCAL_MODE
CFG_F = os.environ['LOS_TEST_CONFIG'] if TEST_MODE else '/content/drive/MyDrive/los-gorod/cfg.json'
APP_SERVER = os.environ['LOS_TEST_SERVER_DIR'] if TEST_MODE else '/content/drive/MyDrive/los-gorod/app/server'
if LOCAL_MODE:
    CFG_F, APP_SERVER = os.environ['LOS_PANEL_CONFIG'], os.environ['LOS_PANEL_SERVER_DIR']

try:
    with open(CFG_F, encoding='utf-8') as _cfg_file:
        _config = json.load(_cfg_file)
        ADMIN_TOKEN = str(_config.get('ADMIN_TOKEN') or ('' if PRIVATE_MODE else 'losgorod-admin'))
except (OSError, ValueError, TypeError):
    if PRIVATE_MODE:
        raise RuntimeError('Не найден конфиг сервера этой ячейки')
    _config = {}
    ADMIN_TOKEN = 'losgorod-admin'
if PRIVATE_MODE:
    _local = urllib.parse.urlsplit(str(_config.get('LOCAL_URL', '')))
    try:
        _valid_local = (_local.scheme == 'http' and _local.hostname == '127.0.0.1'
                        and _local.username is None and _local.password is None and _local.port
                        and _local.path in ('', '/') and not _local.query and not _local.fragment)
    except ValueError:
        _valid_local = False
    if not ADMIN_TOKEN or not _valid_local:
        raise RuntimeError('Неполный локальный конфиг сервера этой ячейки')
RAW_LIB = 'https://raw.githubusercontent.com/Dimastwa0sopsi/los/main/server/admin_lib.py'


def say(icon, *m):
    print(f'{icon} \033[1m{" ".join(map(str, m))}\033[0m')


# ── логика панели: с Drive, из текущей папки или прямо с GitHub ──────────────
def _candidates():
    """Где искать admin_lib.py: Drive → рядом с ячейкой → текущая папка → /server."""
    out = [APP_SERVER]
    try:
        out.append(os.path.dirname(os.path.abspath(__file__)))
    except NameError:                                     # в Colab у ячейки нет __file__
        pass
    cwd = os.getcwd()
    out += [cwd, os.path.join(cwd, 'server'), '/content', '/content/server']
    return [p for p in out if p]


def _load_lib():
    # Load the matching file afresh, never a cached module from an earlier
    # panel. The isolated notebook is pinned to its own uploaded snapshot.
    import importlib.util
    def load(path):
        spec = importlib.util.spec_from_file_location('los_admin_lib_current', path)
        if not spec or not spec.loader or not os.path.isfile(path):
            raise RuntimeError('Не найден admin_lib.py из комплекта')
        module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = module
        spec.loader.exec_module(module)
        if [x[0] for x in module.TABS] != ['players', 'items', 'log', 'admin']:
            raise RuntimeError('admin_lib.py не соответствует этой панели: используйте файлы из одного комплекта')
        return module
    if PRIVATE_MODE:
        return load(os.path.join(APP_SERVER, 'admin_lib.py'))
    for directory in _candidates():
        path = os.path.join(directory, 'admin_lib.py')
        if os.path.isfile(path):
            return load(path)
    try:
        import tempfile
        directory = tempfile.mkdtemp(prefix='los-admin-')
        path = os.path.join(directory, 'admin_lib.py')
        urllib.request.urlretrieve(RAW_LIB, path)
        return load(path)
    except Exception as e:
        raise RuntimeError('Не удалось загрузить подходящий admin_lib.py. Запустите сервер из того же комплекта.') from e


lib = _load_lib()
PlayerList, History = lib.PlayerList, lib.History
TABS, diagnose, fmt_money, fmt_uptime = lib.TABS, lib.diagnose, lib.fmt_money, lib.fmt_uptime
group_actions, short = lib.group_actions, lib.short

def norm_base(url):
    u = str(url or '').strip().rstrip('/')
    u = u.replace('wss://', 'https://').replace('ws://', 'http://')
    if not u:
        return ''
    if not u.startswith('http'):
        u = 'https://' + u
    return u


BASE = norm_base(_config.get('LOCAL_URL')) if TEST_MODE else ''
if LOCAL_MODE:
    BASE = norm_base(_config.get('LOCAL_URL'))
elif not TEST_MODE:
    try:
        BASE = norm_base(json.load(open(CFG_F)).get('LAST_URL'))
    except Exception:                                     # noqa: BLE001
        pass
PRIVATE_BASE = BASE if PRIVATE_MODE else ''


def _request(url, body=None, timeout=15, admin=False):
    """→ (код, данные). Токен админки передаём заголовком, а не в URL."""
    if PRIVATE_MODE:
        dest = urllib.parse.urlsplit(url)
        own = urllib.parse.urlsplit(PRIVATE_BASE)
        if (dest.scheme, dest.netloc) != (own.scheme, own.netloc):
            return 0, 'Панель этой ячейки работает только с собственным сервером'
    headers = {'Content-Type': 'application/json', 'ngrok-skip-browser-warning': '1'}
    if admin:
        headers['X-Admin-Token'] = ADMIN_TOKEN
    req = urllib.request.Request(
        url, method='POST' if body is not None else 'GET', headers=headers)
    data = json.dumps(body).encode() if body is not None else None
    try:
        if PRIVATE_MODE:
            class _NoRedirect(urllib.request.HTTPRedirectHandler):
                def redirect_request(self, req, fp, code, msg, headers, newurl):
                    return None
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())
            response = opener.open(req, data=data, timeout=timeout)
        else:
            response = urllib.request.urlopen(req, data=data, timeout=timeout)
        with response as r:
            raw = r.read().decode('utf-8', 'replace')
            try:
                return r.status, json.loads(raw)
            except Exception:                             # noqa: BLE001
                return r.status, raw
    except urllib.error.HTTPError as e:
        return e.code, ''
    except Exception:                                     # noqa: BLE001
        return 0, ''


def api(path, body=None, timeout=15):
    if not BASE:
        return {'ok': False, 'error': 'Адрес сервера не задан'}
    url = f'{BASE}{path}'
    code, data = _request(url, body, timeout, admin=True)
    # A POST can have reached the server even when its response was lost.
    # Never imply that it failed or retry it automatically in that situation.
    if body is not None and (code == 0 or code >= 500 or not isinstance(data, dict)) and code not in (401, 403):
        return {'ok': False, 'error': 'Ответ на команду не получен: она могла выполниться. Проверьте состояние и журнал перед повтором.'}
    if isinstance(data, dict):
        return data
    if code in (401, 403):
        return {'ok': False, 'error': 'Нет доступа к админке: проверьте токен и режим панели'}
    return {'ok': False, 'error': f'HTTP {code}' if code else 'Сервер недоступен'}


def public_version(timeout=8):
    """Проверка снаружи: отвечает ли /version через туннель."""
    if not BASE:
        return 0, ''
    return _request(f'{BASE}/version', None, timeout)


# ── виджеты ─────────────────────────────────────────────────────────────────
import subprocess                                          # noqa: E402

try:
    import ipywidgets as W
except ImportError:
    say('📦', 'Ставлю ipywidgets…')
    subprocess.run(f'{sys.executable} -m pip install -q ipywidgets', shell=True)
    import ipywidgets as W

from IPython.display import display                        # noqa: E402

# Colab may have its custom widget manager disabled; without it the Python
# display call succeeds but the interactive panel can be invisible.
try:
    from google.colab import output as _colab_output
except ImportError:
    _colab_output = None
if _colab_output is not None:
    try:
        _colab_output.enable_custom_widget_manager()
    except Exception as _widget_error:                      # noqa: BLE001
        say('⚠️', 'Не удалось включить виджеты Colab:', _widget_error)

L = W.Layout


def pill(text, bg='#1e293b', fg='#e2e8f0'):
    return (f'<span style="display:inline-block;padding:3px 9px;border-radius:999px;'
            f'background:{bg};color:{fg};font-size:12px;margin:0 4px 4px 0">'
            f'{html.escape(str(text))}</span>')


def card_box(inner, bg='#0b1220'):
    return (f'<div style="padding:10px 12px;border-radius:12px;background:{bg};'
            f'border:1px solid #1e293b;margin:4px 0;color:#e2e8f0">{inner}</div>')


def head(text):
    return W.HTML(value=f'<b style="font-size:13px;color:#cbd5e1">{html.escape(str(text))}</b>')


def flow(children):
    return W.Box(children=list(children),
                 layout=L(display='flex', flex_flow='row wrap', align_content='flex-start'))


def plain(label, cb, style=''):
    button = W.Button(description=label, button_style=style, layout=L(margin='2px', width='auto'))
    button.on_click(lambda _button: cb())
    return button


# One logical selection, four independent visible selectors. Updating an
# ipywidgets Select resets its value: ignore these events and restore by name.
PL = PlayerList()
HIST = History()
DRAWING = {'on': False}
SELECTORS = {}
CONN = {'ok': False, 'code': 0, 'pub': 0, 'pub_body': '', 'info': {}, 'why': {}}
RETRY = {'on': False, 'thread': None}
CATALOG = {'ids': set(), 'loaded': False}
ITEMS = {'items': [], 'actions': set(), 'loaded': False}
TARGET = {'name': '', 'id': None}
LOG_PATH = (os.environ.get('LOS_TEST_SERVER_LOG', '') if TEST_MODE
            else os.environ.get('LOS_PANEL_SERVER_LOG', '') if LOCAL_MODE
            else '/content/drive/MyDrive/los-gorod/server.log')

status = W.HTML(value=pill('Подключение…'))
conn_view = W.HTML(value='')
msg = W.HTML(value=pill('Выберите игрока в любом разделе. Выбор общий для всех разделов.'))
result = W.HTML(value='')
addr = W.Text(value=BASE, description='Адрес', placeholder='https://адрес-сервера',
              disabled=PRIVATE_MODE, layout=L(width='400px'))
target = W.Dropdown(options=[('— выбрать —', '')], value='', description='К кому', layout=L(width='310px'))
money_amt = W.Text(value='1000', description='Сумма $', layout=L(width='240px'))
item_search = W.Text(value='', placeholder='Поиск предмета по названию…', layout=L(width='300px'))
tp_x = W.Text(value='', description='X', placeholder='например 516', layout=L(width='190px'))
tp_z = W.Text(value='', description='Z', placeholder='например 492', layout=L(width='190px'))
item_sel = W.Dropdown(options=[('— выбрать предмет —', '')], value='', description='Предмет', layout=L(width='380px'))
qty = W.IntText(value=1, description='Кол-во', layout=L(width='170px'))
reason = W.Text(value='Нарушение правил', description='Причина', layout=L(width='360px'))
minutes = W.IntText(value=30, description='Минут', layout=L(width='190px'))
danger = W.Checkbox(value=False, description='Подтверждаю опасное действие')
money_confirm = W.Checkbox(value=False, description='Подтверждаю списание или установку баланса')
item_confirm = W.Checkbox(value=False, description='Подтверждаю изъятие предмета')
server_confirm = W.Checkbox(value=False, description='Подтверждаю следующее действие для всего сервера')
announcement = W.Text(value='', description='Объявление', placeholder='Сообщение игрокам', layout=L(width='440px'))
inv_view = W.HTML(value='')
log_view = W.HTML(value='')
admin_log_view = W.HTML(value='')
hist_view = W.HTML(value='')


def say_msg(ok, text):
    msg.value = pill(('✅ ' if ok else '⚠️ ') + str(text), '#065f46' if ok else '#7f1d1d', '#fff')


def show_rows(rows):
    result.value = card_box(''.join(f'<div>{html.escape(str(r))}</div>' for r in rows)) if rows else ''


def draw_conn():
    why = CONN.get('why') or {}
    level = why.get('level', 'down')
    bg = {'ok': '#052e16', 'warn': '#3f2d0a', 'down': '#3f1d1d'}.get(level, '#3f1d1d')
    icon = {'ok': '🟢', 'warn': '🟡', 'down': '🔴'}.get(level, '🔴')
    hints = ''.join(f'<div>👉 {html.escape(str(h))}</div>' for h in why.get('hints', []))
    conn_view.value = card_box(f'<b>{icon} {html.escape(str(why.get("title", "нет связи")))}</b>'
                              f'<div>{html.escape(short(BASE, 100))} · HTTP {CONN["code"] or "—"}</div>{hints}', bg)


def draw_status():
    info = CONN.get('info') or {}
    bits = [pill(f'🟢 онлайн: {len(PL.online)}', '#065f46', '#fff'),
            pill(f'👥 игроков в списке: {len(PL.players)}'),
            pill(f'🖥 аптайм: {fmt_uptime(info.get("uptime", "?"))}'),
            pill(f'📦 v{info.get("version", "?")}')]
    if info.get('maintenance'):
        bits.append(pill('🛠 ТЕХРАБОТЫ', '#7f1d1d', '#fff'))
    if info.get('mute'):
        bits.append(pill('🤐 ГЛОБАЛЬНЫЙ МУТ', '#7f1d1d', '#fff'))
    status.value = ''.join(bits)


def player_card():
    if not PL.selected:
        return pill('Игрок не выбран')
    c = PL.card()
    if not c['found']:
        return card_box(f'<b>{html.escape(PL.selected)}</b><br>'
                        'Игрок удалён или заменён. Обновите список и выберите заново.', '#3f1d1d')
    online = pill('🟢 онлайн' if c['online'] else '⚪ офлайн', '#065f46' if c['online'] else '#334155', '#fff')
    return card_box(f'<b>{html.escape(c["name"])}</b><br>{online}'
                    f'{pill(fmt_money(c["money"]))}{pill("⚠️ варнов: " + str(c["warns"]))}')


def draw_selectors():
    DRAWING['on'] = True
    try:
        for s in SELECTORS.values():
            rows = PL.rows(s['search'].value, s['filter'].value, s['sort'].value)
            names = [name for _, name in rows]
            # A filter must never hide an active target while actions still
            # apply to it. Pin it visibly above the filtered results instead.
            if PL.selected and not PL.stale and PL.selected not in names:
                rows.insert(0, (f'📌 {PL.selected} · выбран (вне фильтра)', PL.selected))
                names.insert(0, PL.selected)
            s['select'].options = [('— выбрать игрока —', '')] + rows
            s['select'].value = PL.selected if PL.selected in names and not PL.stale else ''
            s['card'].value = player_card()
    finally:
        DRAWING['on'] = False


def select_player(change):
    if DRAWING['on']:
        return
    PL.select(change.get('new') or '')
    # Confirmation never carries over to a different player.
    danger.value = False
    money_confirm.value = False
    item_confirm.value = False
    draw_selectors()


def selector_block(key):
    s = {
        'search': W.Text(placeholder='поиск по нику…', layout=L(width='200px')),
        'filter': W.Dropdown(options=[('все', 'all'), ('в сети', 'online'), ('офлайн', 'offline')],
                             value='all', description='Кто', layout=L(width='180px')),
        'sort': W.Dropdown(options=[('по нику', 'name'), ('по деньгам', 'money')],
                           value='name', description='Порядок', layout=L(width='200px')),
        'select': W.Select(options=[('— выбрать игрока —', '')], value='', rows=8, layout=L(width='340px')),
        'card': W.HTML(value=pill('Игрок не выбран')),
    }
    SELECTORS[key] = s
    s['select'].observe(select_player, 'value')
    for widget in (s['search'], s['filter'], s['sort']):
        widget.observe(lambda _change: draw_selectors(), 'value')
    return W.VBox([head('Выбор игрока · общий для всех разделов'),
                   flow([s['search'], s['filter'], s['sort'], plain('🔄 Обновить игроков', reload_players, 'info')]),
                   flow([s['select'], s['card']])])


def target_changed(change):
    if DRAWING['on']:
        return
    name = change.get('new') or ''
    row = next((p for p in PL.players if p.get('name') == name), None)
    TARGET.update(name=name if row else '', id=row.get('id') if row else None)


def draw_targets():
    name, identity = TARGET['name'], TARGET['id']
    row = next((p for p in PL.players if p.get('name') == name), None)
    if not row or (identity is not None and row.get('id') != identity):
        TARGET.update(name='', id=None)
    opts = [('— выбрать другого игрока —', '')]
    for p in sorted(PL.players, key=lambda x: str(x['name']).lower()):
        name = p['name']
        opts.append((('🟢 ' if name in PL.online else '⚪ ') + name, name))
    DRAWING['on'] = True
    try:
        target.options = opts
        target.value = TARGET['name']
    finally:
        DRAWING['on'] = False


target.observe(target_changed, 'value')


def refresh_conn(deep=False):
    if not BASE:
        CONN.update(ok=False, code=0, info={}, why={'level': 'down', 'title': 'Адрес сервера не задан',
                                                    'hints': ['Запустите сервер и нажмите «Подключиться».']})
        return None
    code, data = _request(f'{BASE}/admin/state', None, 10, admin=True)
    state = data if isinstance(data, dict) and data.get('ok') else None
    pub, pub_body = public_version() if (deep or not state) else (CONN['pub'], CONN['pub_body'])
    body = pub_body if isinstance(pub_body, str) else json.dumps(pub_body or '', ensure_ascii=False)
    effective = code if state else (code if code and code != 200 else 0)
    CONN.update(ok=bool(state), code=code, pub=pub, pub_body=pub_body,
                why=diagnose(effective, pub, body, BASE), info=(state or {}).get('server') or {})
    return state


def reload_players(deep=False):
    state = refresh_conn(deep)
    if state:
        PL.update(state.get('players') or [], state.get('online') or [])
        draw_selectors()
        draw_targets()
    draw_conn()
    draw_status()
    return bool(state)


def load_catalogs():
    a = api('/admin/actions')
    CATALOG['loaded'] = bool(a.get('ok'))
    CATALOG['ids'] = {str(x.get('id')) for x in (a.get('actions') or []) if isinstance(x, dict) and x.get('id')}
    i = api('/admin/items')
    if not i.get('ok'):
        say_msg(False, i.get('error') or 'Не удалось загрузить предметы')
        return
    ITEMS['loaded'] = True
    ITEMS['actions'] = {str(x.get('id')) for x in (i.get('actions') or []) if isinstance(x, dict) and x.get('id')}
    ITEMS['items'] = [x for x in (i.get('items') or []) if isinstance(x, dict) and x.get('id')]
    draw_items()


def draw_items():
    current = item_sel.value
    query = str(item_search.value or '').strip().casefold()
    seen, options = set(), [('— выбрать предмет —', '')]
    for item in ITEMS['items']:
        identity = str(item['id'])
        if identity in seen:
            continue
        if query and query not in str(item.get('name', identity)).casefold() and query not in identity.casefold():
            continue
        seen.add(identity)
        options.append((f"{item.get('icon', '')} {item.get('name', identity)}", identity))
    item_sel.options = options
    item_sel.value = current if current in seen else ''


item_search.observe(lambda _change: draw_items(), 'value')


def after_connect():
    load_catalogs()


def connect():
    global BASE
    BASE = PRIVATE_BASE if PRIVATE_MODE else norm_base(addr.value)
    if not BASE:
        return say_msg(False, 'Введите адрес сервера')
    if reload_players(deep=True):
        after_connect()
        say_msg(True, 'Панель подключена')
        RETRY['on'] = False
    else:
        say_msg(False, CONN['why'].get('title') or 'Сервер недоступен')


def auto_retry_start():
    if RETRY['on'] or not BASE:
        return
    RETRY['on'] = True
    def loop():
        while RETRY['on']:
            time.sleep(8)
            if not RETRY['on']:
                break
            try:
                if reload_players():
                    after_connect()
                    RETRY['on'] = False
                    say_msg(True, 'Сервер снова на связи')
                    break
            except Exception:
                pass
    RETRY['thread'] = threading.Thread(target=loop, daemon=True)
    RETRY['thread'].start()


def disconnect():
    RETRY['on'] = False
    danger.value = False
    money_confirm.value = False
    item_confirm.value = False
    server_confirm.value = False
    CONN.update(ok=False, code=0, info={}, why={'level': 'down', 'title': 'Связь отключена вручную',
                                                'hints': ['Нажмите «Подключиться».']})
    draw_conn()
    draw_status()


def selected_row():
    if not PL.selected:
        say_msg(False, 'Сначала выберите игрока в списке')
        return None
    row = PL.current()
    if PL.stale or not row:
        say_msg(False, 'Игрок удалён или заменён. Обновите список и выберите заново')
        return None
    return row


def run_action(action, title, **extra):
    row = selected_row()
    if not row:
        return {'ok': False}
    if not CONN['ok']:
        say_msg(False, 'Нет связи с сервером — нажмите «Подключиться»')
        return {'ok': False}
    if CATALOG['loaded'] and action not in CATALOG['ids'] and action not in ITEMS['actions'] and action != 'item_give':
        say_msg(False, 'Этот сервер не поддерживает действие: ' + action)
        return {'ok': False}
    body = {'action': action, 'name': row['name'], **extra}
    if isinstance(row.get('id'), int):
        body['playerId'] = row['id']
    r = api('/admin/action', body)
    text = r.get('message') or r.get('error') or 'Нет ответа'
    say_msg(bool(r.get('ok')), text)
    show_rows(r.get('rows') or [])
    HIST.add(title, bool(r.get('ok')), text, row['name'])
    hist_view.value = HIST.html()
    # Never retry a changing action automatically: a lost response can mean it
    # already happened. Refresh only the read-only state and preserve selection.
    reload_players()
    return r


def money_custom(mode='add'):
    if mode not in ('add', 'sub', 'set'):
        return
    if mode != 'add':
        confirmed = money_confirm.value is True
        money_confirm.value = False
        if not confirmed:
            return say_msg(False, 'Подтвердите списание или установку баланса')
    raw = str(money_amt.value).strip()
    try:
        if not raw.isdecimal():
            raise ValueError('integer')
        amount = int(raw)
    except (TypeError, ValueError):
        return say_msg(False, 'Введите целую сумму от 1 до 100 000 000')
    if not 1 <= amount <= 100_000_000:
        return say_msg(False, 'Сумма должна быть от 1 до 100 000 000 за одну выдачу')
    return run_action('money_give', f'{mode} {fmt_money(amount)}', amount=amount, mode=mode)


def teleport_selected():
    row = selected_row()
    if not row:
        return
    dest = TARGET['name']
    dest_row = next((p for p in PL.players if p.get('name') == dest), None)
    if not dest_row or dest.casefold() == str(row['name']).casefold():
        return say_msg(False, 'Выберите другого игрока в поле «К кому»')
    extra = {'target': dest}
    if isinstance(TARGET['id'], int):
        extra['targetId'] = TARGET['id']
    return run_action('tp_player', 'телепорт к игроку', **extra)



def teleport_coordinates():
    try:
        x, z = float(tp_x.value.strip()), float(tp_z.value.strip())
        if not (math.isfinite(x) and math.isfinite(z) and abs(x) <= 100000 and abs(z) <= 100000):
            raise ValueError('range')
    except (ValueError, TypeError, OverflowError):
        return say_msg(False, 'Введите числовые координаты X и Z от −100 000 до 100 000')
    if not CATALOG['loaded'] or 'tp' not in CATALOG['ids']:
        return say_msg(False, 'Телепорт по координатам не подтверждён каталогом сервера')
    return run_action('tp', 'телепорт по координатам', x=x, z=z)


TP_DESTINATIONS = [
    ('tp_spawn', '🏠 Спавн'), ('tp_center', '🎯 Центр'), ('tp_hospital', '🏥 Больница'),
    ('tp_police', '👮 Полиция'), ('tp_cityhall', '🏛️ Мэрия'), ('tp_bank', '🏦 Банк'),
    ('tp_mall', '🏬 ТЦ'), ('tp_beach', '🏖️ Пляж'), ('tp_farm', '🌾 Ферма'),
    ('tp_village_s', '🌲 Сосновка'), ('tp_village_k', '🌲 Кленовка'), ('tp_village_o', '🌲 Ольховка'),
    ('tp_field', '🌾 Поле'),
]


def teleport_point(action, title):
    if not CATALOG['loaded'] or action not in CATALOG['ids']:
        return say_msg(False, 'Эта точка не поддерживается каталогом сервера')
    return run_action(action, 'телепорт: ' + title)

def give_item(mode='give'):
    if mode not in ('give', 'take'):
        return
    if mode == 'take':
        confirmed = item_confirm.value is True
        item_confirm.value = False
        if not confirmed:
            return say_msg(False, 'Подтвердите изъятие предмета')
        if not ITEMS['loaded'] or 'item_take' not in ITEMS['actions']:
            return say_msg(False, 'Изъятие предмета не подтверждено каталогом сервера')
    if not item_sel.value:
        return say_msg(False, 'Выберите предмет из списка')
    n = qty.value
    if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= 200:
        return say_msg(False, 'Количество должно быть целым: от 1 до 200')
    action = 'item_give' if mode == 'give' else 'item_take'
    return run_action(action, 'выдать предмет' if mode == 'give' else 'забрать предмет', item=item_sel.value, qty=n)


def show_inventory():
    row = selected_row()
    if not row:
        return
    r = api('/admin/inventory?name=' + urllib.parse.quote(str(row['name'])))
    if not r.get('ok'):
        return say_msg(False, r.get('error') or 'Инвентарь недоступен')
    rows = r.get('rows') or []
    inv_view.value = card_box(f'<b>🎒 {html.escape(str(row["name"]))}</b><br>'
                              + '<br>'.join(html.escape(str(x)) for x in rows[:40]))


RISKY = {'ban', 'kick', 'player_kill', 'player_starve', 'player_respawn'}


def admin_action(action, title):
    if not selected_row():
        return
    extra = {}
    if action in ('ban', 'mute', 'warn'):
        n = minutes.value
        if not isinstance(n, int) or isinstance(n, bool) or not 0 <= n <= 525600:
            return say_msg(False, 'Срок: 0 (без срока) или от 1 до 525600 минут')
        if n:
            extra['minutes'] = n
        extra['reason'] = reason.value.strip() or 'Нарушение правил'
    if action in RISKY:
        if not danger.value:
            return say_msg(False, 'Отметьте подтверждение опасного действия')
        danger.value = False
    return run_action(action, title, **extra)


# These operations affect everyone, not the selected player. Explicitly
# whitelist them and require a fresh confirmation even for a failed attempt.
SERVER_ACTIONS = frozenset(('announce', 'maintenance_on', 'maintenance_off', 'backup'))


def server_action(action, title):
    confirmed = server_confirm.value is True
    server_confirm.value = False
    if action not in SERVER_ACTIONS:
        return say_msg(False, 'Неизвестное действие сервера')
    if not confirmed:
        return say_msg(False, 'Подтвердите следующее действие для всего сервера')
    if not CONN['ok']:
        return say_msg(False, 'Нет связи с сервером — нажмите «Подключиться»')
    # Do not guess whether an older server supports a global operation.
    if not CATALOG['loaded'] or action not in CATALOG['ids']:
        return say_msg(False, 'Это действие не подтверждено каталогом сервера; обновите подключение')
    body = {'action': action}
    if action == 'announce':
        text = str(announcement.value or '').strip()
        try:
            units = len(text.encode('utf-16-le')) // 2  # server uses JS string length
        except UnicodeEncodeError:
            units = 201
        if not text or units > 200 or any(ord(char) < 32 for char in text):
            return say_msg(False, 'Введите объявление: 1–200 символов без переносов строк')
        body['text'] = text
    r = api('/admin/action', body)
    text = r.get('message') or r.get('error') or 'Нет ответа'
    if r.get('ok') and action == 'backup':
        text += ' · копия находится на том же сервере; сохраните отдельную копию вне него'
    if r.get('ok') and action == 'announce':
        announcement.value = ''
    say_msg(bool(r.get('ok')), text)
    show_rows(r.get('rows') or [])
    HIST.add(title, bool(r.get('ok')), text, '')
    hist_view.value = HIST.html()
    # A missing response is ambiguous. Refresh state only; never resend a POST.
    reload_players()
    return r


announcement.observe(lambda _change: setattr(server_confirm, 'value', False), 'value')
money_amt.observe(lambda _change: setattr(money_confirm, 'value', False), 'value')
for _field in (item_sel, qty):
    _field.observe(lambda _change: setattr(item_confirm, 'value', False), 'value')


def show_tunnel():
    t = api('/admin/tunnel')
    link = str(t.get('url') or '').rstrip('/')
    game = link + '/play' if TEST_MODE and link else link
    if LOCAL_MODE and link.startswith('https://'):
        ws = 'wss://' + link[len('https://'):]
        game = 'https://dimastwa0sopsi.github.io/los/?srv=' + urllib.parse.quote(ws, safe='')
    say_msg(bool(t.get('ok') and link), 'Адрес туннеля готов' if link else 'Туннель пока не готов')
    show_rows([f'Адрес сервера: {link or "—"}', f'Ссылка на игру: {game or "—"}',
               'Публикация на основной сайт отключена' if TEST_MODE else 'Адрес здесь не публикуется автоматически'])


def refresh_log():
    # This is the actual stdout/stderr file of the server in the same Colab,
    # not just /admin/log (which contains admin actions only). Bound reads.
    try:
        if not LOG_PATH:
            raise OSError('путь к журналу этого запуска не задан')
        with open(LOG_PATH, 'rb') as source:
            source.seek(0, os.SEEK_END)
            source.seek(max(0, source.tell() - 131072), os.SEEK_SET)
            text = source.read().decode('utf-8', 'replace')
        lines = '\n'.join(text.splitlines()[-150:]) or '(файл пока пуст)'
        log_view.value = card_box('<pre style="white-space:pre-wrap;font-size:11px">'
                                  + html.escape(lines) + '</pre>')
    except OSError as error:
        log_view.value = card_box('Файл stdout/stderr этого запуска недоступен: '
                                  + html.escape(str(error)))
    lg = api('/admin/log')
    if lg.get('ok'):
        lines = [str(x.get('text', '')) if isinstance(x, dict) else str(x) for x in (lg.get('log') or [])[-100:]]
        admin_log_view.value = card_box('<pre style="white-space:pre-wrap;font-size:11px">'
                                        + html.escape('\n'.join(lines) or '(пока пусто)') + '</pre>')
    else:
        admin_log_view.value = card_box('Журнал действий сервера недоступен: '
                                        + html.escape(str(lg.get('error') or 'нет связи')))
    hist_view.value = HIST.html()


chat_day = W.Text(value=datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d'),
                  description='День UTC', layout=L(width='250px'))
chat_history = W.HTML(value='')
CHAT_PAGE = {'before': None, 'next': None, 'stack': [], 'day': ''}


def load_chat_page(direction='first'):
    try:
        day = datetime.datetime.strptime(chat_day.value.strip(), '%Y-%m-%d').replace(tzinfo=datetime.timezone.utc)
        since = int(day.timestamp() * 1000)
        if since < 0:
            raise ValueError('date')
    except (ValueError, OverflowError):
        return say_msg(False, 'Введите дату ГГГГ-ММ-ДД, начиная с 1970-01-01')
    if direction == 'first' or CHAT_PAGE['day'] != chat_day.value:
        before, stack = None, []
    elif direction == 'next':
        if CHAT_PAGE['next'] is None:
            return
        before, stack = CHAT_PAGE['next'], CHAT_PAGE['stack'] + [CHAT_PAGE['before']]
    else:
        if not CHAT_PAGE['stack']:
            return
        before, stack = CHAT_PAGE['stack'][-1], CHAT_PAGE['stack'][:-1]
    params = {'since': since, 'until': since + 86400000 - 1, 'limit': 100}
    if before is not None:
        params['before'] = before
    r = api('/admin/chat-log?' + urllib.parse.urlencode(params))
    if not r.get('ok'):
        return say_msg(False, r.get('error') or 'Не удалось загрузить чат')
    CHAT_PAGE.update(before=before, next=r.get('nextBefore'), stack=stack, day=chat_day.value)
    lines = []
    for row in r.get('rows') or []:
        try:
            stamp = datetime.datetime.fromtimestamp(row.get('t', 0) / 1000, datetime.timezone.utc).strftime('%H:%M:%S')
        except (ValueError, OverflowError, OSError):
            stamp = '?'
        lines.append(f"<div>{stamp} · <b>{html.escape(str(row.get('name') or ''))}</b>: {html.escape(str(row.get('text') or ''))}</div>")
    chat_history.value = card_box(''.join(lines) if lines else 'За этот день сохранённых сообщений нет.')


def tab_players():
    return W.VBox([
        selector_block('players'),
        head('Выдать деньги выбранному игроку'),
        flow([money_amt, plain('💵 Выдать деньги', money_custom, 'success'),
              plain('➖ Списать', lambda: money_custom('sub'), 'danger'),
              plain('🧮 Установить баланс', lambda: money_custom('set'), 'danger')]),
        money_confirm,
        W.HTML(value='Целая сумма от 1 до 100 000 000 за выдачу. Деньги можно выдать и офлайн; общий предел баланса — $2 147 483 647.'),
        head('Телепортировать выбранного к другому игроку'),
        flow([target, plain('🚀 Телепортировать', teleport_selected, 'info')]),
        W.HTML(value='Перемещаемый игрок должен быть онлайн. Для офлайн-цели используются её последние известные координаты.'),
        head('Телепорт в место'),
        flow([plain(title, lambda action=action, title=title: teleport_point(action, title), 'info')
              for action, title in TP_DESTINATIONS]),
        head('Телепорт по координатам'),
        flow([tp_x, tp_z, plain('🚀 К координатам', teleport_coordinates, 'info')]),
        W.HTML(value='Проверьте координаты на карте. Команда отправляется онлайн-игроку; подтверждения применения нет.'),
    ])


def tab_items():
    return W.VBox([
        selector_block('items'),
        head('Выдать предмет выбранному игроку'),
        flow([item_search, item_sel, qty, plain('🎁 Выдать предмет', give_item, 'success'),
              plain('🗑 Забрать предмет', lambda: give_item('take'), 'danger')]),
        item_confirm,
        W.HTML(value='За один раз — от 1 до 200. Игрок должен быть онлайн; команда отправляется игре без отдельного подтверждения доставки. Патроны попадают в запас оружия.'),
        plain('🎒 Последний снимок инвентаря', show_inventory, 'info'), inv_view,
    ])


def tab_log():
    return W.VBox([
        selector_block('log'),
        W.HTML(value='Журнал всего сервера; загружается только по кнопке. Старые ошибки сохраняются в файле.'),
        plain('🔄 Обновить логи', refresh_log, 'info'),
        head('Вывод сервера stdout/stderr · последние 150 строк'), log_view,
        head('Журнал администраторских действий сервера'), admin_log_view,
        head('Нажатия в этой панели'), hist_view,
        head('Сохранённый общий чат по дням UTC'),
        flow([chat_day, plain('Показать чат', load_chat_page, 'info'),
              plain('← Новее', lambda: load_chat_page('prev')),
              plain('Старее →', lambda: load_chat_page('next'))]),
        W.HTML(value='Здесь только сохранённый общий чат; личные и удалённые сообщения недоступны.'),
        chat_history,
    ])


def tab_admin():
    entries = [
        ('ban', '🚫 Бан', 'danger'), ('mute', '🤐 Мут', ''), ('warn', '⚠️ Варн', ''),
        ('kick', '👢 Кик', 'danger'), ('player_heal', '❤️ Лечить', 'success'),
        ('player_kill', '💀 Убить', 'danger'), ('player_feed', '🍗 Сделать сытым', 'success'),
        ('player_starve', '🥵 Сделать голодным', 'danger'),
        ('unban', '✅ Разбанить', ''), ('unmute', '💬 Снять мут', ''),
        ('warns_clear', '🧽 Снять варны', ''), ('player_freeze', '🧊 Заморозить', ''),
        ('player_unfreeze', '🔥 Разморозить', ''), ('player_respawn', '♻️ Возродить', ''),
        ('player_info', '📇 Карточка', ''), ('car_repair', '🔧 Починить авто', ''),
        ('tp_spawn', '🏠 На спавн', ''),
    ]
    buttons = [plain(label, lambda aid=aid, label=label: admin_action(aid, label), style)
               for aid, label, style in entries]
    return W.VBox([
        selector_block('admin'),
        head('Модерация и действия с выбранным игроком'),
        flow([reason, minutes]),
        W.HTML(value='Срок относится к бану, муту и варну: 0 — без срока, иначе минуты. Кик, здоровье, голод и предметы работают только онлайн.'),
        danger,
        W.HTML(value='Подтверждение нужно для бана, кика, убийства, истощения и возрождения; после действия оно снимается.'),
        flow(buttons),
        head('Весь сервер · не зависит от выбранного игрока'),
        W.HTML(value='Техработы закрывают новые входы, но не отключают игроков; после перезапуска флаг сбрасывается. '
                     'Объявление увидят подключённые игроки. Для каждого действия нужна новая галочка.'),
        announcement, server_confirm,
        flow([plain('📢 Отправить всем', lambda: server_action('announce', 'объявление всем'), 'info'),
              plain('🚧 Закрыть вход', lambda: server_action('maintenance_on', 'закрыть вход'), 'danger'),
              plain('🔓 Открыть вход', lambda: server_action('maintenance_off', 'открыть вход'), 'success'),
              plain('🗄️ Копия базы', lambda: server_action('backup', 'копия базы'), 'info')]),
        W.HTML(value='Копия создаётся на том же диске, что и база, и может ненадолго задержать сервер. '
                     'Это не независимая и не автоматически проверенная резервная копия.'),
        head('Ссылка на сервер'), plain('🔎 Показать адрес', show_tunnel, 'info'),
    ])


def build_tabs():
    built = {'players': tab_players, 'items': tab_items, 'log': tab_log, 'admin': tab_admin}
    tab = W.Tab(children=[built[key]() for key, *_ in TABS])
    for index, (_key, title, _sub, _groups) in enumerate(TABS):
        tab.set_title(index, title)
    return tab


# Build before the first refresh so each Select exists when the data arrives.
tabs = build_tabs()
plist = SELECTORS['players']['select']  # convenient access in local checks
initial_ok = reload_players(deep=True) if BASE else False
if initial_ok:
    after_connect()
else:
    if not BASE:
        refresh_conn()
        draw_conn()
    say('⚠️', 'Сервер пока недоступен. Запустите сервер и нажмите «Подключиться».')
    auto_retry_start()

header = W.VBox([
    flow([W.HTML(value='<b style="font-size:16px">🛠 Лос-Город · '
                       + ('ТЕСТОВАЯ админка' if TEST_MODE else 'админка') + '</b>'),
          addr, plain('🔌 Подключиться', connect, 'success'),
          plain('🔄 Обновить', lambda: reload_players(deep=True), 'info'),
          plain('⏹ Отключиться', disconnect)]),
    conn_view, status, msg, result,
])
# Ordinary buttons and a VBox instead of a nested Tab: Colab has sometimes
# rendered the heading but not the Tab. The existing widgets retain selection.
section_view = W.VBox([tabs.children[0]])
section_title = head('ИГРОКИ')
NAV_ORDER = [('ИГРОКИ', 0), ('ПРЕДМЕТЫ', 1), ('АДМИН', 3), ('ЛОГИ', 2)]


def show_section(index):
    if not isinstance(index, int) or not 0 <= index < len(tabs.children):
        return
    section_title.value = '<b>' + html.escape(TABS[index][1]) + '</b>'
    section_view.children = (tabs.children[index],)


nav = flow([plain(title, lambda index=index: show_section(index), 'info')
            for title, index in NAV_ORDER])
admin_panel = W.VBox([header, nav, section_title, section_view])
display(admin_panel)
say('🖥', 'Панель открыта. Переключайте разделы кнопками; журнал загружается по запросу.')
