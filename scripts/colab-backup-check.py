#!/usr/bin/env python3
"""Production backup: committed WAL, diagnostics, staging and fail-closed IO."""
import datetime
import hashlib
import importlib.util
from pathlib import Path
import sqlite3
import tempfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('los_production_backup_check', ROOT / 'server/colab_production.py')
prod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prod)


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def assert_clean(backups, staging):
    assert not list(backups.glob('*.partial')), 'failed output must not be published'
    assert not list(staging.glob('sqlite-backup-*')), 'temporary database must be removed'


with tempfile.TemporaryDirectory(prefix='los-backup-check-') as folder:
    root = Path(folder)
    backups, staging = root / 'drive-backups', root / 'local-staging'
    backups.mkdir(); staging.mkdir()
    source = root / 'game.db'
    live = sqlite3.connect(source)
    live.execute('PRAGMA journal_mode=WAL')
    live.execute('PRAGMA wal_autocheckpoint=0')
    live.execute('CREATE TABLE players(id INTEGER PRIMARY KEY, name TEXT, money INTEGER)')
    live.execute('INSERT INTO players(name,money) VALUES (?,?)', ('SavedPlayer', 12345))
    live.commit()
    assert Path(str(source) + '-wal').stat().st_size > 0

    first = prod.backup_database(source, backups, staging_dir=staging)
    second = prod.backup_database(source, backups, staging_dir=staging)
    assert first != second and first.is_file() and second.is_file()
    for backup in (first, second):
        connection = sqlite3.connect(backup)
        assert connection.execute('PRAGMA integrity_check').fetchall() == [('ok',)]
        assert connection.execute('PRAGMA journal_mode').fetchone() == ('delete',)
        assert connection.execute('SELECT name,money FROM players').fetchall() == [('SavedPlayer', 12345)]
        connection.close()
    assert live.execute('SELECT name,money FROM players').fetchall() == [('SavedPlayer', 12345)]
    assert_clean(backups, staging)
    print('✓ проверенная автономная копия включает данные из WAL; две копии не перезаписывают друг друга')

    # SQLite can back up a DB successfully yet integrity_check report a logical
    # error. This reproduces the reported class of failure without player data.
    malformed = root / 'logical-error.db'
    connection = sqlite3.connect(malformed)
    connection.execute('CREATE TABLE example(private TEXT, amount INTEGER CHECK(amount >= 0))')
    connection.execute('PRAGMA ignore_check_constraints=ON')
    connection.execute('INSERT INTO example VALUES (?,?)', ('private-value-not-to-print', -1))
    connection.commit(); connection.close()
    before = digest(malformed)
    existing = {p.name for p in backups.iterdir()}
    try:
        prod.backup_database(malformed, backups, staging_dir=staging)
        raise AssertionError('logical integrity failure was accepted')
    except RuntimeError as error:
        text = str(error)
        assert 'CHECK constraint failed in example' in text
        assert 'Локальная копия:' in text and 'Исходная база, только чтение:' in text
        assert 'private-value-not-to-print' not in text
    assert digest(malformed) == before and {p.name for p in backups.iterdir()} == existing
    assert_clean(backups, staging)
    print('✓ ошибки SQLite показаны без данных строки; повреждённый источник не изменён и запуск блокируется')

    def corrupt_transfer(incoming, output, length):
        data = incoming.read()
        assert len(data) > 100
        output.write(data[:100] + bytes([data[100] ^ 1]) + data[101:])

    for failure in (corrupt_transfer, OSError('simulated Drive write failure')):
        before = {p.name for p in backups.iterdir()}
        with patch.object(prod.shutil, 'copyfileobj', side_effect=failure):
            try:
                prod.backup_database(source, backups, staging_dir=staging)
                raise AssertionError('Drive write failure was accepted')
            except (RuntimeError, OSError) as error:
                if callable(failure):
                    assert 'не совпадает' in str(error)
        assert {p.name for p in backups.iterdir()} == before
        assert live.execute('SELECT name,money FROM players').fetchall() == [('SavedPlayer', 12345)]
        assert_clean(backups, staging)
    print('✓ ошибка записи и повреждение копии на Диске не затрагивают источник и удаляют частичный файл')

    real_digest = prod._file_sha256
    def mismatched_after_rename(path):
        path = Path(path)
        if path.parent == backups and path.suffix == '.db':
            return b'not-the-correct-digest'
        return real_digest(path)
    before = {p.name for p in backups.iterdir()}
    with patch.object(prod, '_file_sha256', side_effect=mismatched_after_rename):
        try:
            prod.backup_database(source, backups, staging_dir=staging)
            raise AssertionError('post-rename mismatch was accepted')
        except RuntimeError as error:
            assert 'после сохранения' in str(error)
    assert {p.name for p in backups.iterdir()} == before
    assert_clean(backups, staging)
    print('✓ не прошедшая итоговую проверку копия не остаётся среди успешных бэкапов')

    class FixedDatetime:
        @staticmethod
        def now(_timezone):
            return datetime.datetime(2026, 11, 19, tzinfo=datetime.timezone.utc)
    occupied = backups / 'game-before-start-20261119T000000000000Z-abcdef123456.db'
    occupied.write_bytes(b'previous-backup-must-not-be-overwritten')
    with patch.object(prod, 'datetime', FixedDatetime), patch.object(prod.secrets, 'token_hex', return_value='abcdef123456'):
        try:
            prod.backup_database(source, backups, staging_dir=staging)
            raise AssertionError('existing backup was overwritten')
        except FileExistsError:
            pass
    assert occupied.read_bytes() == b'previous-backup-must-not-be-overwritten'
    occupied.unlink()
    partial = occupied.with_suffix('.db.partial')
    partial.write_bytes(b'other-process-partial-must-not-be-deleted')
    with patch.object(prod, 'datetime', FixedDatetime), patch.object(prod.secrets, 'token_hex', return_value='abcdef123456'):
        try:
            prod.backup_database(source, backups, staging_dir=staging)
            raise AssertionError('existing partial was deleted')
        except FileExistsError:
            pass
    assert partial.read_bytes() == b'other-process-partial-must-not-be-deleted'
    partial.unlink()
    assert_clean(backups, staging)
    assert live.execute('SELECT name,money FROM players').fetchall() == [('SavedPlayer', 12345)]
    live.close()
    print('✓ ранее существующие копия и временный файл не изменяются при совпадении имени')
