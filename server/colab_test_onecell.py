# ЛОС-ГОРОД: ОДНА ЯЧЕЙКА COLAB — СЕРВЕР + АДМИНКА
from google.colab import drive
from pathlib import Path, PurePosixPath
import hashlib, io, stat, tempfile, urllib.request, zipfile

# Тестовый комплект закреплён за конкретным коммитом в отдельной ветке.
_COMMIT = '7a3c66bc823cb7ea36aec520c0e78fb96f1ea576'
_URLS = [
    f'https://raw.githubusercontent.com/Dimastwa0sopsi/los/{_COMMIT}/artifacts/Los-Gorod-Test-Source.zip',
    f'https://api.github.com/repos/Dimastwa0sopsi/los/contents/artifacts/Los-Gorod-Test-Source.zip?ref={_COMMIT}',
]
_SHA256 = '019767a4591578bc0c3dec7a87a707cba9519ec885edd228fcb7e4dfb9f981d4'
_LIMIT = 10_000_000

drive.mount('/content/drive', force_remount=False)
_drive = Path('/content/drive/MyDrive').resolve()
_test_dir = _drive / 'los-gorod-test'
if _test_dir.is_symlink():
    raise RuntimeError('Тестовая папка не должна быть ссылкой')
_test_dir.mkdir(parents=True, exist_ok=True)
if _test_dir.resolve() != _test_dir:
    raise RuntimeError('Тестовая папка должна находиться отдельно')
_cache = _test_dir / ('source-' + _SHA256[:16] + '.zip')
if _cache.is_symlink():
    raise RuntimeError('Файл тестового комплекта не должен быть ссылкой')

_data = None
if _cache.is_file() and _cache.stat().st_size <= _LIMIT:
    _saved = _cache.read_bytes()
    if hashlib.sha256(_saved).hexdigest() == _SHA256:
        _data = _saved
        print('📦 Использую сохранённую копию тестового комплекта')

if _data is None:
    print('⬇️ Загружаю тестовый комплект автоматически…')
    for _url in _URLS:
        try:
            _request = urllib.request.Request(_url, headers={
                'User-Agent': 'Los-Gorod-Colab/1.0',
                'Accept': 'application/vnd.github.raw+json',
            })
            with urllib.request.urlopen(_request, timeout=90) as _response:
                _download = _response.read(_LIMIT + 1)
            if len(_download) <= _LIMIT and hashlib.sha256(_download).hexdigest() == _SHA256:
                _data = _download
                break
        except Exception:
            pass
    if _data is None:
        raise RuntimeError('Не удалось загрузить проверенный тестовый комплект с GitHub. Проверьте интернет Colab.')
    if not _cache.exists():
        try:
            with _cache.open('xb') as _file:
                _file.write(_data)
        except OSError:
            print('⚠️ Не удалось сохранить копию комплекта на Диск; текущий запуск продолжится')

# Проверяем пути даже у архива с правильной контрольной суммой.
_los_source = Path(tempfile.mkdtemp(prefix='los-test-source-', dir='/content')).resolve()
with zipfile.ZipFile(io.BytesIO(_data)) as _archive:
    _entries = _archive.infolist()
    _names = [entry.filename for entry in _entries]
    if len(_names) != len(set(_names)) or sum(x.file_size for x in _entries) > 100_000_000:
        raise RuntimeError('Архив слишком велик или содержит повторные файлы')
    for _entry in _entries:
        _name = PurePosixPath(_entry.filename)
        _dest = (_los_source / _entry.filename).resolve()
        if (_name.is_absolute() or '..' in _name.parts or chr(92) in _entry.filename
                or stat.S_ISLNK(_entry.external_attr >> 16)
                or (_dest != _los_source and _los_source not in _dest.parents)):
            raise RuntimeError('Недопустимый путь в архиве')
    _archive.extractall(_los_source)

_script = _los_source / 'server/colab_test_start.py'
if not _script.is_file():
    raise RuntimeError('В комплекте нет тестового сервера')
_los_launcher = {'__name__': '__los_test_launcher__'}
exec(compile(_script.read_text(encoding='utf-8'), str(_script), 'exec'), _los_launcher)

# Останавливаем только предыдущий тест, созданный этой ячейкой.
_old_admin = globals().get('_los_test_admin')
if isinstance(_old_admin, dict) and isinstance(_old_admin.get('RETRY'), dict):
    _old_admin['RETRY']['on'] = False
if globals().get('_los_test_runtime') is not None:
    _los_test_runtime.stop()

# START_TEST_SERVER
_los_test_runtime = _los_launcher['start_test'](_los_source)
_los_test_admin = _los_launcher['show_test_admin'](_los_source, _los_test_runtime)
print('✅ Сервер и админка запущены.')
