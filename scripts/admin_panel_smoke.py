#!/usr/bin/env python3
"""Прогон админ-панели без Colab: поддельные ipywidgets + поддельный сервер.

Зачем: панель — это ячейка Colab, её нельзя «просто запустить» в проверке. Здесь
подменяются ipywidgets, IPython и сеть, ячейка честно исполняется, а потом мы
смотрим, что получилось. Главное, что проверяется:

  • панель собирается без ошибок и без SystemExit;
  • четыре заданных раздела, в каждом свой синхронизированный выбор игрока;
  • выбор игрока НЕ сбрасывается после действия (тот самый баг из жалобы);
  • при мёртвом сервере панель всё равно открывается и объясняет причину.

Поддельный Select ведёт себя как настоящий ipywidgets: при смене options
выделение сбрасывается на первый элемент. Если панель не восстановит выбор,
проверка упадёт — именно так баг и ловится.

    python3 scripts/admin_panel_smoke.py     # npm run check:admin
"""
import io
import json
import os
import sys
import types

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PANEL = os.path.join(ROOT, 'server', 'colab_admin.py')

fail = 0


def t(name, ok, extra=''):
    global fail
    print(f"  {'✓' if ok else '✗'} {name}" + (f' — {extra}' if extra else ''))
    if not ok:
        fail += 1


# ── поддельные виджеты ──────────────────────────────────────────────────────
def make_widgets():
    mod = types.ModuleType('ipywidgets')

    def Layout(**kw):                                     # noqa: N802
        return dict(kw)

    class Base:
        _counter = 0

        def __init__(self, **kw):
            Base._counter += 1
            self._id = Base._counter
            self._obs = []
            self.children = list(kw.pop('children', []) or [])
            for k, v in kw.items():
                setattr(self, k, v)
            self.description = kw.get('description', '')

        def observe(self, cb, names='value'):
            self._obs.append(cb)

        def _notify(self, old, new):
            for cb in self._obs:
                cb({'name': 'value', 'old': old, 'new': new})

        def __repr__(self):
            return f'<{type(self).__name__} {getattr(self, "description", "")}>'

    class Val(Base):
        def __init__(self, value='', **kw):
            self._value = value
            super().__init__(**kw)

        @property
        def value(self):
            return self._value

        @value.setter
        def value(self, v):
            old = self._value
            self._value = v
            if old != v:
                self._notify(old, v)

    class Text(Val):
        pass

    class IntText(Val):
        pass

    class Checkbox(Val):
        pass

    class HTML(Val):
        pass

    class Button(Base):
        def __init__(self, description='', **kw):
            super().__init__(**kw)
            self.description = description
            self._click = None

        def on_click(self, cb):
            self._click = cb

        def click(self):
            if self._click:
                self._click(self)

    class _Options(Val):
        def __init__(self, options=None, value=None, **kw):
            opts = list(options or [])
            first = _val(opts[0]) if opts else ''
            super().__init__(value if value is not None else first, **kw)
            self._options = opts

        @property
        def options(self):
            return self._options

        @options.setter
        def options(self, opts):
            self._options = list(opts or [])
            vals = [_val(o) for o in self._options]
            # так ведёт себя настоящий ipywidgets: смена options сбрасывает выбор
            self.index = 0 if vals else None
            self.value = vals[0] if vals else ''

    class Dropdown(_Options):
        pass

    class Select(_Options):
        def __init__(self, options=None, **kw):
            super().__init__(options, **kw)
            self.index = 0 if self._options else None

    class Container(Base):
        def __init__(self, children=None, **kw):
            super().__init__(children=children or [], **kw)

    class Tab(Container):
        def __init__(self, children=None, **kw):
            super().__init__(children=children or [], **kw)
            self.titles = {}

        def set_title(self, i, title):
            self.titles[i] = title

        def all_widgets(self):
            seen, stack = [], list(self.children)
            while stack:
                w = stack.pop()
                seen.append(w)
                stack.extend(getattr(w, 'children', []) or [])
            return seen

    for cls in (Base, Val, Text, IntText, Checkbox, HTML, Button, Dropdown, Select, Container, Tab):
        setattr(mod, cls.__name__, cls)
    mod.Layout = Layout
    mod.VBox = Container
    mod.HBox = Container
    mod.Box = Container
    return mod


def _val(option):
    if isinstance(option, (tuple, list)) and len(option) == 2:
        return option[1]
    return option


# ── поддельный сервер ───────────────────────────────────────────────────────
class FakeResp:
    def __init__(self, status, payload):
        self.status = status
        self._body = json.dumps(payload).encode() if not isinstance(payload, (bytes, str)) else \
            (payload.encode() if isinstance(payload, str) else payload)

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def make_server(state_alive=True):
    calls = []
    players = [
        {'id': 1, 'name': 'Вася', 'money': 1000, 'warns': 0},
        {'id': 2, 'name': 'Петя', 'money': 50000, 'warns': 2, 'vehicle': 'volga'},
        {'id': 3, 'name': 'Аня', 'money': 3000, 'warns': 0},
    ]
    action_ids = ['money_give', 'tp', 'tp_player', 'tp_hospital', 'ban', 'mute', 'warn', 'kick', 'player_heal',
                  'player_kill', 'player_feed', 'player_starve', 'unban', 'unmute', 'warns_clear',
                  'player_freeze', 'player_unfreeze', 'player_respawn', 'player_info', 'car_repair', 'tp_spawn',
                  'announce', 'maintenance_on', 'maintenance_off', 'backup']
    actions = [{'id': aid, 'g': 'player', 't': aid, 'need': True} for aid in action_ids]

    def urlopen(req, data=None, timeout=None):
        url = req.full_url if hasattr(req, 'full_url') else str(req)
        calls.append(url + ('|' + data.decode() if data else ''))
        path = url.split('?')[0]
        if '/admin/' in path:
            assert 'token=' not in url, 'admin token must not appear in the URL'
            assert req.get_header('X-admin-token'), 'admin request must include the token header'
        elif path.endswith('/version'):
            assert not req.get_header('X-admin-token'), 'public request must not contain the admin token'
        if not state_alive:
            return FakeResp(404, '<html>ngrok</html>')
        if path.endswith('/admin/state'):
            return FakeResp(200, {'ok': True, 'players': players, 'online': ['Петя'],
                                  'chat': [{'text': 'привет'}],
                                  'server': {'uptime': 8123, 'version': '0.6.0',
                                             'maintenance': False, 'mute': False}})
        if path.endswith('/admin/actions'):
            return FakeResp(200, {'ok': True, 'groups': {'money': '💵 Деньги', 'mod': '🛡 Модерация',
                                                         'tp': '🚀 Телепорт', 'car': '🚗 Транспорт',
                                                         'player': '👤 Игрок', 'chat': '📢 Чат',
                                                         'server': '🖥 Сервер', 'event': '🎉 События'},
                                  'actions': actions})
        if path.endswith('/admin/items'):
            return FakeResp(200, {'ok': True, 'items': [{'id': 'bread', 'name': 'Хлеб', 'icon': '🍞', 'price': 40}],
                                  'actions': [{'id': 'item_give'}, {'id': 'item_take'}], 'kits': ['starter']})
        if path.endswith('/admin/money'):
            if data is not None:
                return FakeResp(200, {'ok': True, 'money': json.loads(data)})
            return FakeResp(200, {'ok': True, 'money': {'amount': 1000, 'cap': 1000000, 'step': 500}})
        if path.endswith('/admin/log'):
            return FakeResp(200, {'ok': True, 'log': [{'text': 'панель подключилась <script>опасно</script>'}]})
        if path.endswith('/admin/chat-log'):
            return FakeResp(200, {'ok': True, 'rows': [{'name': '<игрок>', 'text': '<script>чат</script>', 't': 0}], 'nextBefore': None})
        if path.endswith('/admin/tunnel'):
            return FakeResp(200, {'ok': True, 'url': 'https://x.ngrok-free.dev', 'source': 'PUBLIC_URL'})
        if path.endswith('/admin/publish'):
            return FakeResp(200, {'ok': True, 'site': 'https://example.github.io/los/'})
        if path.endswith('/admin/inventory'):
            return FakeResp(200, {'ok': True, 'rows': ['Хлеб ×3'], 'live': True})
        if path.endswith('/admin/action'):
            body = json.loads(data or b'{}')
            return FakeResp(200, {'ok': True, 'message': f"{body.get('action')} → {body.get('name', '')}".strip(),
                                  'rows': ['готово']})
        if path.endswith('/version'):
            return FakeResp(200, {'server': 'los-gorod', 'version': '0.6.0', 'build': 'test'})
        return FakeResp(404, {'ok': False, 'error': 'not found'})

    return urlopen, calls, players


def run_panel(state_alive=True):
    """Исполнить ячейку панели и вернуть её глобальные переменные."""
    widgets = make_widgets()
    ipy = types.ModuleType('IPython')
    disp = types.ModuleType('IPython.display')
    shown = []
    events = []
    disp.display = lambda *a, **k: (events.append('display'), shown.append(a))
    ipy.display = disp
    google = types.ModuleType('google')
    colab = types.ModuleType('google.colab')
    output = types.ModuleType('google.colab.output')
    output.enable_custom_widget_manager = lambda: events.append('enable')
    colab.output = output
    google.colab = colab
    sys.modules['google'] = google
    sys.modules['google.colab'] = colab
    sys.modules['google.colab.output'] = output

    urlopen, calls, players = make_server(state_alive)
    import urllib.request as ur

    real_urlopen = ur.urlopen
    ur.urlopen = urlopen
    sys.modules['ipywidgets'] = widgets
    sys.modules['IPython'] = ipy
    sys.modules['IPython.display'] = disp

    # адрес берём «из cfg»: подсовываем его через фиктивное значение по умолчанию
    src = open(PANEL, encoding='utf-8').read()
    src = src.replace("else '/content/drive/MyDrive/los-gorod/cfg.json'",
                      f"else {json.dumps(os.devnull)}", 1)
    src = src.replace("BASE = norm_base(_config.get('LOCAL_URL')) if TEST_MODE else ''",
                      "BASE = norm_base(_config.get('LOCAL_URL')) if TEST_MODE else 'https://test.ngrok-free.dev'", 1)

    g = {'__name__': 'panel', '__file__': PANEL}
    # подмену НЕ снимаем: тесты жмут кнопки уже после exec, им нужен тот же сервер
    g['_restore'] = lambda: setattr(ur, 'urlopen', real_urlopen)
    try:
        exec(compile(src, PANEL, 'exec'), g)              # noqa: S102
    except BaseException:
        ur.urlopen = real_urlopen
        raise
    g['_shown'] = shown
    g['_events'] = events
    g['_calls'] = calls
    g['_players'] = players
    return g


print('  живой сервер:')
try:
    g = run_panel(True)
    t('панель собралась без исключения', True)
except Exception as e:
    t('панель собралась без исключения', False, repr(e))
    raise SystemExit(1)

PL, tabs, sels = g['PL'], g['tabs'], g['SELECTORS']
t('панель показана после включения виджетов', g['_events'] == ['enable', 'display'] and g['_shown'][0][0] is g['admin_panel'])
t('четыре раздела в нужном порядке', len(tabs.children) == 4 and [tabs.titles[i] for i in range(4)] == ['ИГРОКИ', 'ПРЕДМЕТЫ', 'ЛОГИ', 'АДМИН'])
t('раздел открыт напрямую, без Tab', g['section_view'].children[0] is tabs.children[0])
t('логи не загружаются автоматически', not any('/admin/log' in call for call in g['_calls']) and not g['log_view'].value)
for label, index in g['NAV_ORDER']:
    next(b for b in g['nav'].children if b.description == label).click()
    t('переключение раздела ' + label, g['section_view'].children[0] is tabs.children[index])
g['show_section'](0)
t('у каждого раздела отдельный список игроков', list(sels) == ['players', 'items', 'log', 'admin'] and len({id(s['select']) for s in sels.values()}) == 4)
t('при запуске никто не выбран автоматически', not PL.selected and all(s['select'].value == '' for s in sels.values()))
t('состояние сервера прочитано', len(PL.players) == 3 and 'v0.6.0' in g['status'].value)


def find_buttons(node):
    out, stack = [], [node]
    while stack:
        cur = stack.pop()
        if hasattr(cur, 'click'):
            out.append(cur)
        else:
            stack.extend(reversed(getattr(cur, 'children', []) or []))
    return out


def button(tab, label):
    return next(b for b in find_buttons(tabs.children[tab]) if b.description == label)


def action_bodies(start=0):
    out = []
    for call in g['_calls'][start:]:
        if '/admin/action' in call and '|' in call:
            out.append(json.loads(call.split('|', 1)[1]))
    return out


g['item_search'].value = 'хлеб'
t('поиск предмета фильтрует каталог', any(value == 'bread' for _, value in g['item_sel'].options))
g['item_search'].value = 'несуществующий предмет'
t('поиск не подставляет другой предмет', g['item_sel'].value == '' and len(g['item_sel'].options) == 1)
g['item_search'].value = ''

sels['items']['select'].value = 'Петя'
t('выбор из «ПРЕДМЕТЫ» отражён во всех разделах', PL.selected == 'Петя' and all(s['select'].value == 'Петя' for s in sels.values()))
g['money_amt'].value = '100000000'
before = len(g['_calls'])
button(0, '💵 Выдать деньги').click()
t('100 миллионов уходят выбранному игроку с ID', any(b == {'action': 'money_give', 'name': 'Петя', 'playerId': 2, 'amount': 100000000, 'mode': 'add'} for b in action_bodies(before)))
t('выбор не сбился после выдачи и обновления', PL.selected == 'Петя' and all(s['select'].value == 'Петя' for s in sels.values()))
for raw in ('0', '100000001', '-1', '1.5', 'abc', ''):
    g['money_amt'].value = raw
    before = len(g['_calls'])
    button(0, '💵 Выдать деньги').click()
    t('неверная сумма не отправляется: ' + repr(raw), not action_bodies(before))
g['money_amt'].value = '1'
before = len(g['_calls'])
button(0, '💵 Выдать деньги').click()
t('нижняя граница денег допускается', action_bodies(before)[0]['amount'] == 1)
for mode, label in [('sub', '➖ Списать'), ('set', '🧮 Установить баланс')]:
    before = len(g['_calls'])
    button(0, label).click()
    t(label + ' требует подтверждения', not action_bodies(before))
    g['money_confirm'].value = True
    button(0, label).click()
    t(label + ' отправляет выбранному один раз', action_bodies(before)[0]['mode'] == mode and not g['money_confirm'].value)

# An active player remains visible even when the log tab's filter excludes him.
sels['log']['filter'].value = 'offline'
t('фильтр не скрывает выбранную цель действия', sels['log']['select'].value == 'Петя' and PL.selected == 'Петя' and any('вне фильтра' in label for label, _ in sels['log']['select'].options))
sels['log']['select'].value = 'Аня'
t('выбор из «ЛОГИ» синхронизирован', PL.selected == 'Аня' and all(s['select'].value == 'Аня' for s in sels.values()))
sels['players']['select'].value = 'Вася'
g['target'].value = 'Аня'
g['draw_targets']()
before = len(g['_calls'])
button(0, '🚀 Телепортировать').click()
t('телепорт содержит кого, к кому и оба ID', any(b == {'action':'tp_player', 'name':'Вася', 'playerId':1, 'target':'Аня', 'targetId':3} for b in action_bodies(before)))
t('цель телепорта сохраняется после обновления', g['target'].value == 'Аня')
g['tp_x'].value, g['tp_z'].value = '516', '492'
before = len(g['_calls'])
button(0, '🚀 К координатам').click()
t('телепорт по координатам с ID выбранного', any(b == {'action':'tp', 'name':'Вася', 'playerId':1, 'x':516.0, 'z':492.0} for b in action_bodies(before)))
for invalid in ('', 'nan', 'inf', '100001'):
    g['tp_x'].value = invalid
    before = len(g['_calls'])
    button(0, '🚀 К координатам').click()
    t('неверная координата не отправляется: ' + repr(invalid), not action_bodies(before))
before = len(g['_calls'])
button(0, '🏥 Больница').click()
t('телепорт к месту с ID выбранного', any(b == {'action':'tp_hospital', 'name':'Вася', 'playerId':1} for b in action_bodies(before)))
g['CATALOG']['ids'].discard('tp_hospital')
before = len(g['_calls'])
button(0, '🏥 Больница').click()
t('неподдерживаемое место не отправляется', not action_bodies(before))
g['CATALOG']['ids'].add('tp_hospital')
g['target'].value = 'Вася'
before = len(g['_calls'])
button(0, '🚀 Телепортировать').click()
t('телепорт к самому себе не отправляется', not action_bodies(before))

sels['admin']['select'].value = 'Петя'
g['item_sel'].value = 'bread'
for n in (1, 200):
    g['qty'].value = n
    before = len(g['_calls'])
    button(1, '🎁 Выдать предмет').click()
    t(f'выдача {n} предметов выбранному', any(b == {'action':'item_give', 'name':'Петя', 'playerId':2, 'item':'bread', 'qty':n} for b in action_bodies(before)))
for n in (0, 201, -1, 1.5):
    g['qty'].value = n
    before = len(g['_calls'])
    button(1, '🎁 Выдать предмет').click()
    t(f'неверное количество {n} не отправляется', not action_bodies(before))
t('в интерфейсе нет кнопок наборов', not any('набор' in b.description.lower() for tab in tabs.children for b in find_buttons(tab)))
g['qty'].value = 1
before = len(g['_calls'])
button(1, '🗑 Забрать предмет').click()
t('изъятие требует подтверждения', not action_bodies(before))
g['item_confirm'].value = True
button(1, '🗑 Забрать предмет').click()
t('изъятие направлено выбранному игроку', any(b == {'action':'item_take', 'name':'Петя', 'playerId':2, 'item':'bread', 'qty':1} for b in action_bodies(before)) and not g['item_confirm'].value)

g['minutes'].value = 30
before = len(g['_calls'])
button(3, '🚫 Бан').click()
t('бан без подтверждения не отправляется', not action_bodies(before))
g['danger'].value = True
button(3, '🚫 Бан').click()
t('подтверждённый бан на 30 минут направлен выбранному', any(b.get('action') == 'ban' and b.get('name') == 'Петя' and b.get('playerId') == 2 and b.get('minutes') == 30 for b in action_bodies(before)) and not g['danger'].value)
for aid, label in [('mute', '🤐 Мут'), ('warn', '⚠️ Варн'), ('player_heal', '❤️ Лечить'), ('player_feed', '🍗 Сделать сытым')]:
    before = len(g['_calls'])
    button(3, label).click()
    t(label + ' действует на выбранного', any(b.get('action') == aid and b.get('name') == 'Петя' for b in action_bodies(before)))
for aid, label in [('kick', '👢 Кик'), ('player_kill', '💀 Убить'), ('player_starve', '🥵 Сделать голодным')]:
    before = len(g['_calls'])
    g['danger'].value = True
    button(3, label).click()
    t(label + ' действует на выбранного с подтверждением', any(b.get('action') == aid and b.get('name') == 'Петя' for b in action_bodies(before)) and not g['danger'].value)
g['minutes'].value = -1
before = len(g['_calls'])
button(3, '🤐 Мут').click()
t('неверный срок не отправляется', not action_bodies(before))

# Global controls never depend on the selected player. Every attempt consumes
# a separate confirmation and requires an advertised server capability.
sels['admin']['select'].value = ''
g['announcement'].value = 'Сервер скоро на техработах'
before = len(g['_calls'])
button(3, '📢 Отправить всем').click()
t('объявление без отдельного подтверждения не отправляется', not action_bodies(before))
for raw in ('', '  ', 'x' * 201, 'строка\nстрока', '😀' * 101):
    g['announcement'].value = raw
    g['server_confirm'].value = True
    before = len(g['_calls'])
    button(3, '📢 Отправить всем').click()
    t('неверное объявление не отправляется и галочка снимается', not action_bodies(before) and not g['server_confirm'].value)
g['announcement'].value = 'Проверка связи'
g['server_confirm'].value = True
g['announcement'].value = 'Изменённый текст'
t('изменение текста снимает подтверждение', not g['server_confirm'].value)
g['server_confirm'].value = True
before = len(g['_calls'])
button(3, '📢 Отправить всем').click()
t('объявление без выбранного игрока уходит один раз', action_bodies(before) == [{'action': 'announce', 'text': 'Изменённый текст'}] and not g['server_confirm'].value and g['announcement'].value == '')
for aid, label in [('maintenance_on', '🚧 Закрыть вход'), ('maintenance_off', '🔓 Открыть вход'), ('backup', '🗄️ Копия базы')]:
    g['server_confirm'].value = True
    before = len(g['_calls'])
    button(3, label).click()
    t(label + ' отправляет только подтверждённую команду всему серверу', action_bodies(before) == [{'action': aid}] and not g['server_confirm'].value)
    button(3, label).click()
    t(label + ' не повторяется без новой галочки', action_bodies(before) == [{'action': aid}])
g['CATALOG']['ids'].remove('backup')
g['server_confirm'].value = True
before = len(g['_calls'])
button(3, '🗄️ Копия базы').click()
t('глобальная команда не отправляется без поддержки в каталоге', not action_bodies(before) and not g['server_confirm'].value)
g['CATALOG']['ids'].add('backup')

# Simulate a command that reached the server but whose response was lost.
request = g['_request']
def lost_post(url, body=None, timeout=15, admin=False):
    code, data = request(url, body, timeout, admin)
    return (0, '') if body is not None and url.endswith('/admin/action') else (code, data)
g['_request'] = lost_post
g['server_confirm'].value = True
before = len(g['_calls'])
button(3, '🚧 Закрыть вход').click()
t('потерянный ответ не вызывает повтор и не объявляется неуспехом', action_bodies(before) == [{'action': 'maintenance_on'}] and 'могла выполниться' in g['msg'].value)
g['_request'] = request
sels['admin']['select'].value = 'Петя'

# Simulate the same nickname being deleted and recreated with a different row id.
g['_players'][1]['id'] = 99
g['reload_players']()
t('замена ника блокирует старый выбор во всех четырёх разделах', PL.stale and all(s['select'].value == '' for s in sels.values()) and 'заменён' in sels['admin']['card'].value)
before = len(g['_calls'])
button(3, '❤️ Лечить').click()
t('устаревший выбор не отправляет команду', not action_bodies(before))
sels['admin']['select'].value = 'Петя'
before = len(g['_calls'])
button(3, '❤️ Лечить').click()
t('после явного выбора используется новый ID', any(b.get('playerId') == 99 for b in action_bodies(before)))

# File log is really stdout/stderr from the local server, read with a bound;
# player-controlled text is escaped both in the log and chat history.
import tempfile
with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8') as f:
    f.write('OLD_SENTINEL\n' + ('x' * 140000) + '\n[login] Петя <script>\n')
    f.flush()
    g['LOG_PATH'] = f.name
    g['refresh_log']()
    t('виден настоящий конец файла сервера и чтение ограничено', '[login] Петя' in g['log_view'].value and 'OLD_SENTINEL' not in g['log_view'].value)
    t('HTML в серверных журналах экранируется', '&lt;script&gt;' in g['log_view'].value and '<script>' not in g['admin_log_view'].value)
g['load_chat_page']()
t('история общего чата сохранена и экранируется', '&lt;script&gt;чат' in g['chat_history'].value and '&lt;игрок&gt;' in g['chat_history'].value)
t('история действий панели заполняется', bool(g['HIST'].items))

before = len(g['_calls'])
g['disconnect']()
button(3, '❤️ Лечить').click()
t('после отключения команды не отправляются', not action_bodies(before))

print('  мёртвый сервер:')
try:
    g2 = run_panel(False)
    t('панель открылась без SystemExit', True)
    t('объяснение ошибки связи видно', '404' in g2['conn_view'].value or 'туннел' in g2['conn_view'].value.lower())
    t('все четыре раздела доступны', len(g2['tabs'].children) == 4)
except Exception as e:
    t('панель открылась без ошибки', False, repr(e))
    g2 = None
if g2:
    g2['_restore']()
g['_restore']()
print('\n✗ провалов: %d' % fail if fail else '\n✓ четыре раздела, команды и сохранение выбора проверены')
sys.exit(1 if fail else 0)
