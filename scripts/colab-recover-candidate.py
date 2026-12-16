#!/usr/bin/env python3
"""Build a candidate from a forensic copy; never writes the game DB.

Copy every readable non-history table and its rowids, reconstruct indexes, and
try to recover individual account-history rows through the history index. A
partial history is explicitly reported, never invented. No database is
installed automatically. Do not run a game server against the candidate.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import tempfile
import uuid

FORENSIC = Path(os.environ['LOS_FORENSIC_DIR']).expanduser().resolve() if os.environ.get('LOS_FORENSIC_DIR') else None
DATA = FORENSIC.parent / 'data' if FORENSIC else None
HISTORY = 'account_revisions'
INDEX = 'sqlite_autoindex_account_revisions_1'


def quote(name):
    return '"' + name.replace('"', '""') + '"'


def checksum(path):
    h = hashlib.sha256()
    with path.open('rb') as src:
        for block in iter(lambda: src.read(1048576), b''):
            h.update(block)
    return h.hexdigest()


def copy_bytes(src, dst):
    with src.open('rb') as r, dst.open('xb') as w:
        shutil.copyfileobj(r, w, 1048576)
        w.flush()
        os.fsync(w.fileno())


def json_object(raw):
    def reject_constant(_):
        raise ValueError('invalid JSON constant')
    return isinstance(json.loads(raw, parse_constant=reject_constant), dict)


def entry_hash(row):
    """Unambiguous row encoding, without printing or storing row values."""
    def encode(value):
        if value is None:
            return ['null']
        if isinstance(value, bytes):
            return ['blob', value.hex()]
        if isinstance(value, str):
            return ['text', value]
        if isinstance(value, int):
            return ['integer', str(value)]
        if isinstance(value, float):
            return ['real', value.hex()]
        raise ValueError('Неизвестный тип SQLite')
    return json.dumps([encode(v) for v in row], ensure_ascii=True, separators=(',', ':')).encode('ascii')


def update_hash(h, row):
    data = entry_hash(row)
    h.update(len(data).to_bytes(8, 'big'))
    h.update(data)


def main():
    # This detects only the old fixed port in the current runtime. The user must
    # independently stop every other Colab session using Drive before proceeding.
    with socket.socket() as sock:
        sock.settimeout(1)
        if sock.connect_ex(('127.0.0.1', 7860)) == 0:
            raise RuntimeError('Сервер ещё работает. Сначала остановите все серверы.')
    if FORENSIC is None or DATA is None or not FORENSIC.name.startswith('forensic-') or not (FORENSIC / 'game.db').is_file() or not DATA.is_dir():
        raise RuntimeError('Не найдена исходная копия или папка данных; ничего не заменено.')
    names = [n for n in ('game.db', 'game.db-wal', 'game.db-shm', 'game.db-journal') if (FORENSIC / n).is_file()]
    initial = {n: checksum(FORENSIC / n) for n in names}
    with tempfile.TemporaryDirectory(prefix='los-recover-') as tmp:
        tmp = Path(tmp)
        for name in names:
            shutil.copyfile(FORENSIC / name, tmp / name)
        if any(checksum(tmp / n) != initial[n] for n in names):
            raise RuntimeError('Копия изменилась во время чтения.')
        source = sqlite3.connect((tmp / 'game.db').as_uri() + '?mode=ro', uri=True, timeout=10)
        candidate_path = tmp / 'candidate.db'
        dst = sqlite3.connect(candidate_path)
        complete = False
        try:
            # No triggers/views or virtual tables are executed from an untrusted
            # DB. Unknown schema features stop the process rather than disappear.
            schema = source.execute("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY rowid").fetchall()
            if any(kind not in ('table', 'index') for kind, _, _, _ in schema):
                raise RuntimeError('Неизвестный тип схемы; требуется отдельная проверка.')
            tables = [(name, sql) for kind, name, _, sql in schema if kind == 'table' and name != 'sqlite_sequence']
            if not {'players', 'accounts', HISTORY}.issubset({n for n, _ in tables}):
                raise RuntimeError('В копии нет обязательных таблиц.')
            for name, sql in tables:
                normalized = sql.lstrip().upper()
                if not normalized.startswith('CREATE TABLE ') or 'WITHOUT ROWID' in normalized:
                    raise RuntimeError('Таблица нестандартного типа; требуется отдельная проверка.')
                cols = source.execute('PRAGMA table_info(' + quote(name) + ')').fetchall()
                if not cols or any(str(col[1]).lower() in ('rowid', '_rowid_', 'oid') for col in cols):
                    raise RuntimeError('Нестандартные столбцы таблицы; требуется отдельная проверка.')
                dst.execute(sql)
            # All readable tables are required to match byte-for-byte by typed
            # values and rowid. A decode, scan or constraint error aborts the
            # entire candidate; no partial account/player copy is accepted.
            copied = {}
            for name, _ in tables:
                if name == HISTORY:
                    continue
                q = quote(name)
                expected = hashlib.sha256()
                count = 0
                for row in source.execute('SELECT _rowid_, * FROM ' + q + ' NOT INDEXED ORDER BY _rowid_'):
                    update_hash(expected, row)
                    dst.execute('INSERT INTO ' + q + '(_rowid_, ' + ', '.join(quote(c[1]) for c in source.execute('PRAGMA table_info(' + q + ')').fetchall()) + ') VALUES (' + ','.join('?' for _ in row) + ')', row)
                    count += 1
                actual = hashlib.sha256()
                new_count = 0
                for row in dst.execute('SELECT _rowid_, * FROM ' + q + ' NOT INDEXED ORDER BY _rowid_'):
                    update_hash(actual, row); new_count += 1
                if count != new_count or expected.digest() != actual.digest():
                    raise RuntimeError('Сверка таблицы не прошла: ' + name)
                copied[name] = count
            # sqlite_sequence is an internal table created by AUTOINCREMENT.
            # Copy it explicitly to retain issued numeric IDs and future IDs.
            if source.execute("SELECT 1 FROM sqlite_schema WHERE name='sqlite_sequence' AND type='table'").fetchone():
                sequences = source.execute('SELECT name,seq FROM sqlite_sequence').fetchall()
                dst.execute('DELETE FROM sqlite_sequence')
                dst.executemany('INSERT INTO sqlite_sequence(name,seq) VALUES (?,?)', sequences)
                if dst.execute('SELECT name,seq FROM sqlite_sequence ORDER BY name').fetchall() != sorted(sequences):
                    raise RuntimeError('Не сохранился счётчик идентификаторов.')
            # Current account snapshots are essential and must all parse as JSON.
            for (raw,) in dst.execute('SELECT state_json FROM accounts NOT INDEXED'):
                if raw is not None:
                    if not json_object(raw):
                        raise RuntimeError('Текущее сохранение аккаунта имеет неверный формат.')
            # Collect rowids from the index; read each body independently, so a
            # damaged page does not prevent other rows being salvaged. Missing
            # or unreadable rows are NOT replaced with guesses/current snapshots.
            rowids = []
            history_index_ok = True
            try:
                cursor = source.execute('SELECT rowid FROM ' + quote(HISTORY) + ' INDEXED BY ' + quote(INDEX))
                for row in cursor:
                    rowids.append(row[0])
            except sqlite3.Error:
                history_index_ok = False
            if len(set(rowids)) != len(rowids):
                raise RuntimeError('В индексе истории повторяются идентификаторы; требуется отдельная проверка.')
            recovered = missing = 0
            for rowid in rowids:
                try:
                    row = source.execute('SELECT rowid, login_key, revision, state_json FROM ' + quote(HISTORY) + ' NOT INDEXED WHERE rowid=?', (rowid,)).fetchone()
                    if not row or not isinstance(row[1], str) or not isinstance(row[2], int) or row[2] < 0 or not isinstance(row[3], str):
                        missing += 1; continue
                    if not json_object(row[3]):
                        missing += 1; continue
                    dst.execute('INSERT INTO ' + quote(HISTORY) + '(rowid,login_key,revision,state_json) VALUES (?,?,?,?)', row)
                    recovered += 1
                except (sqlite3.Error, UnicodeError, ValueError):
                    missing += 1
            for kind, name, table, sql in schema:
                if kind == 'index':
                    if not sql.lstrip().upper().startswith(('CREATE INDEX ', 'CREATE UNIQUE INDEX ')):
                        raise RuntimeError('Нестандартный индекс; требуется отдельная проверка.')
                    dst.execute(sql)
            dst.commit()
            check = dst.execute('PRAGMA integrity_check').fetchall()
            if check != [('ok',)]:
                raise RuntimeError('Целостность кандидата не подтверждена.')
            if dst.execute('PRAGMA foreign_key_check').fetchone() is not None:
                raise RuntimeError('У кандидата нарушены внешние ключи.')
            # Verify schema SQL and row counts after indexes have been rebuilt.
            rebuilt = dst.execute("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name != 'sqlite_sequence' ORDER BY type,name").fetchall()
            expected_schema = sorted([x for x in schema if x[1] != 'sqlite_sequence'], key=lambda x: (x[0], x[1]))
            if rebuilt != expected_schema:
                raise RuntimeError('Схема кандидата не совпадает с исходной.')
            dst.close()
            dst = None
            final = sqlite3.connect(candidate_path.as_uri() + '?mode=ro', uri=True)
            try:
                if final.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
                    raise RuntimeError('Повторная проверка после закрытия не прошла.')
            finally:
                final.close()
            # Never overwrite a previous candidate or the live DB. Once staged,
            # verify the bytes copied onto Drive before advertising the path.
            target = FORENSIC.parent / ('recovery-candidate-' + uuid.uuid4().hex[:12] + '.db')
            # An incomplete transfer is never advertised as a candidate.
            copy_bytes(candidate_path, target)
            if checksum(target) != checksum(candidate_path):
                raise RuntimeError('Копия кандидата на Диске не совпадает; не используйте её.')
            complete = True
            print('Кандидат:', target)
            print('Проверка целостности: ok; схема и все остальные таблицы сверены.')
            for name, count in copied.items():
                print(name, 'строк:', count)
            print('История: найдено в индексе:', len(rowids), 'прочитано:', recovered, 'не прочитано:', missing)
            print('Удалось дойти до конца индекса истории:', 'да' if history_index_ok else 'нет')
            print('Повреждённый индекс может не содержать все старые записи, даже если дошли до конца.')
            print('Старые версии истории могут быть утрачены; исходные файлы сохранены.')
            print('Кандидат НЕ установлен. Не запускайте сервер и не заменяйте game.db до отдельной проверки.')
        finally:
            if dst is not None:
                dst.close()
            source.close()
            if not complete:
                print('Кандидат не подтверждён. Исходная база и forensic-копия не изменены.')
    if any(checksum(FORENSIC / n) != initial[n] for n in names):
        print('ВНИМАНИЕ: forensic-копия неожиданно изменилась. Не используйте кандидат.')


if __name__ == '__main__':
    try:
        main()
    except RuntimeError as error:
        print('Восстановление остановлено:', error)
    except Exception:
        # SQLite and decoding exceptions can contain snippets of private state.
        # Never print a traceback or raw error from player data.
        print('Восстановление остановлено: кандидат не подтверждён. Ничего не заменено.')
