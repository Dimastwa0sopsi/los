#!/usr/bin/env python3
"""Create a portable, uncommitted Colab test notebook and source snapshot."""
import hashlib
import json
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'artifacts'
OUT.mkdir(exist_ok=True)
NOTEBOOK = OUT / 'Los-Gorod-Test-Colab.ipynb'
ARCHIVE = OUT / 'Los-Gorod-Test-Source.zip'


def markdown(text):
    return {'cell_type': 'markdown', 'metadata': {}, 'source': text.splitlines(keepends=True)}


def code(text):
    return {'cell_type': 'code', 'execution_count': None, 'metadata': {}, 'outputs': [], 'source': text.splitlines(keepends=True)}


# Hash the sanitized source first. The notebook pins this manifest, so it can
# reject a stale or modified ZIP before executing anything from the upload.
paths = []
for directory in ('src', 'public', 'docs/licenses'):
    paths += [p for p in (ROOT / directory).rglob('*') if p.is_file()]
for name in ('index.html', 'CHANGELOG.md', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts'):
    paths.append(ROOT / name)
for p in (ROOT / 'server').iterdir():
    if p.is_file() and (p.suffix in ('.cjs', '.js', '.json') and p.name != 'live.json'
                        or p.name in ('admin_lib.py', 'colab_admin.py', 'colab_test_start.py')):
        paths.append(p)
source_files, manifest = {}, {}
for p in sorted(paths):
    rel = p.relative_to(ROOT).as_posix()
    if p.is_symlink() or rel in source_files:
        raise RuntimeError('Недопустимая ссылка или повторный файл: ' + rel)
    data = p.read_bytes()
    if rel == 'src/game/support.ts':
        # Test support is disabled; do not distribute the existing live bot credential.
        data, count = re.subn(rb"const TOKEN = '[^']*';", b"const TOKEN = '';", data, count=1)
        if count != 1:
            raise RuntimeError('Не удалось изъять токен поддержки из тестового архива')
    source_files[rel] = data
    manifest[rel] = hashlib.sha256(data).hexdigest()
manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
manifest_sha256 = hashlib.sha256(manifest_bytes).hexdigest()


upload = '''from google.colab import drive, files
from pathlib import Path, PurePosixPath
import hashlib, io, json, stat, tempfile, zipfile

# Диск используется ТОЛЬКО для los-gorod-test/data/game.db.
drive.mount('/content/drive', force_remount=False)
print('Выберите файл Los-Gorod-Test-Source.zip из этого комплекта')
_uploaded = files.upload()
_zips = [data for name, data in _uploaded.items() if name.lower().endswith('.zip')]
if len(_zips) != 1:
    raise RuntimeError('Выберите ровно один тестовый ZIP-архив')
with zipfile.ZipFile(io.BytesIO(_zips[0])) as _archive:
    _entries = _archive.infolist()
    _names = [entry.filename for entry in _entries]
    if len(_names) != len(set(_names)) or sum(x.file_size for x in _entries) > 100_000_000:
        raise RuntimeError('Архив слишком велик или содержит повторные файлы')
    for _entry in _entries:
        _name = PurePosixPath(_entry.filename)
        if _name.is_absolute() or '..' in _name.parts or chr(92) in _entry.filename or stat.S_ISLNK(_entry.external_attr >> 16):
            raise RuntimeError('Недопустимый путь или ссылка в архиве')
    try:
        _manifest_bytes = _archive.read('TEST-MANIFEST.json')
    except KeyError:
        raise RuntimeError('В архиве нет тестового манифеста') from None
    if hashlib.sha256(_manifest_bytes).hexdigest() != '__LOS_MANIFEST_SHA256__':
        raise RuntimeError('ZIP не соответствует блокноту. Загрузите оба файла из одного комплекта.')
    _manifest = json.loads(_manifest_bytes)
    if set(_names) != set(_manifest) | {'TEST-MANIFEST.json', 'Los-Gorod-Test-Colab.ipynb'}:
        raise RuntimeError('Состав ZIP не соответствует манифесту')
    for _name, _expected in _manifest.items():
        if hashlib.sha256(_archive.read(_name)).hexdigest() != _expected:
            raise RuntimeError('Контрольная сумма файла в ZIP не совпадает: ' + _name)
    _los_source = Path(tempfile.mkdtemp(prefix='los-test-source-', dir='/content')).resolve()
    for _entry in _entries:
        _dest = (_los_source / _entry.filename).resolve()
        if _dest != _los_source and _los_source not in _dest.parents:
            raise RuntimeError('Файл архива выходит за тестовую папку')
    _archive.extractall(_los_source)
_script = _los_source / 'server/colab_test_start.py'
if not _script.is_file():
    raise RuntimeError('Это не архив тестовой версии Лос-Города')
_los_launcher = {'__name__': '__los_test_launcher__'}
exec(compile(_script.read_text(encoding='utf-8'), str(_script), 'exec'), _los_launcher)
print('✅ Тестовый архив проверен и загружен. Запустите следующую ячейку.')
'''.replace('__LOS_MANIFEST_SHA256__', manifest_sha256)
start = '''# СЕРВЕР: останавливаем только собственные процессы предыдущего тестового запуска.
if globals().get('_los_test_runtime') is not None:
    _los_test_runtime.stop()
_los_test_runtime = _los_launcher['start_test'](_los_source)
print('✅ Сервер готов. Запустите следующую ячейку, чтобы открыть админку.')
'''
admin = '''# АДМИНКА: выполняйте после серверной ячейки в ТОЙ ЖЕ среде Colab.
if globals().get('_los_test_runtime') is None or _los_test_runtime.server.poll() is not None:
    raise RuntimeError('Сначала запустите тестовый сервер в этой среде Colab')
_old_admin = globals().get('_los_test_admin')
if isinstance(_old_admin, dict) and isinstance(_old_admin.get('RETRY'), dict):
    _old_admin['RETRY']['on'] = False
_los_test_admin = _los_launcher['show_test_admin'](_los_source, _los_test_runtime)
'''
# Optional copy/paste cells: use these instead of the notebook, never mix sets.
(OUT / 'Los-Gorod-Test-Server.py').write_text(upload + '\n' + start, encoding='utf-8')
(OUT / 'Los-Gorod-Test-Admin.py').write_text(admin, encoding='utf-8')
notebook = {
    'nbformat': 4, 'nbformat_minor': 5,
    'metadata': {'colab': {'name': 'Лос-Город — изолированный тест'},
                 'kernelspec': {'display_name': 'Python 3', 'name': 'python3'},
                 'language_info': {'name': 'python'}},
    'cells': [
        markdown('# Лос-Город — отдельная тестовая версия\n\n'
                 'Это не обновляет существующий сайт. Онлайн-клиент, сервер, админка и сохранения изолированы. '
                 'База теста: `Google Drive/MyDrive/los-gorod-test/data/game.db`; тестовые аккаунты отдельные.\n\n'
                 '1. Выполните первую ячейку, разрешите доступ к Google Диску и загрузите **Los-Gorod-Test-Source.zip из этого комплекта**. Целостность проверяется до запуска.\n'
                 '2. Выполните ячейку **СЕРВЕР** и дождитесь сборки и временной ссылки `/play`.\n'
                 '3. В этой же среде выполните ячейку **АДМИНКА**: четыре раздела «ИГРОКИ», «ПРЕДМЕТЫ», «ЛОГИ», «АДМИН».\n'
                 '4. Игрокам отправляйте только ссылку на игру; этот блокнот и доступ к Диску не публикуйте. Создавайте отдельные тестовые аккаунты с новыми паролями.\n\n'
                 'Туннель Cloudflare выдаёт новый случайный адрес. Время жизни сервера зависит от сессии Colab. '
                 'После перезапуска загрузите архив снова; тестовая база на Диске сохранится. '
                 'Ни старые скрипты Colab, ни боевой домен, ни GitHub Pages не используются.\n'),
        code(upload),
        markdown('## СЕРВЕР\n\nПервый запуск может занять несколько минут. Повторный запуск этой ячейки остановит только её предыдущие тестовые процессы.'),
        code(start),
        markdown('## АДМИНКА\n\nОткройте после запуска сервера в этой же среде. При повторном запуске сервер не перезапускается. '
                 'В каждом разделе можно выбрать игрока; выбор общий и сохраняется при обновлении. '
                 'Деньги: до 100 миллионов за операцию; предметы: от 1 до 200, только онлайн. '
                 'В «ЛОГИ» показан вывод сервера и журнал действий. Не публикуйте этот блокнот и админ-токен.'),
        code(admin),
        markdown('Чтобы остановить только этот тест, выполните в новой ячейке: `\u005flos_test_runtime.stop()`. '
                 'Если туннель недоступен или Colab отключился, повторите запуск. Настоящий телефон и доступность Cloudflare зависят от вашей сети.'),
    ],
}
# Notebook format 4.5 requires stable cell IDs (and Colab accepts them).
for index, cell in enumerate(notebook['cells'], 1):
    cell['id'] = f'los-test-{index:02d}'
NOTEBOOK.write_text(json.dumps(notebook, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')

with zipfile.ZipFile(ARCHIVE, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=8) as z:
    for rel, data in source_files.items():
        z.writestr(rel, data)
    z.writestr('TEST-MANIFEST.json', manifest_bytes)
    z.writestr('Los-Gorod-Test-Colab.ipynb', NOTEBOOK.read_bytes())
print('Notebook:', NOTEBOOK)
print('Source:', ARCHIVE, f'({ARCHIVE.stat().st_size:,} bytes; {len(manifest)} files)')
