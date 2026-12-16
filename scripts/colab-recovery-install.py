#!/usr/bin/env python3
"""Install one verified recovery candidate only when all servers are stopped.

Makes and verifies a new byte-for-byte backup of the original database and its
SQLite sidecars; compares every non-history row with that original before
replacing anything. Never starts a server, modifies accounts, or removes the
forensic/candidate files. A partial failure must be reviewed before startup.
"""
from contextlib import closing
import hashlib
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import tempfile
import urllib.request
import uuid

DATA = Path(os.environ.get('LOS_DATA_DIR', '/content/drive/MyDrive/los-gorod/data')).resolve()
CANDIDATE = Path(os.environ['LOS_CANDIDATE']).resolve() if os.environ.get('LOS_CANDIDATE') else None
# Pinned source: the old Colab cell fetches main. Do not install while main is
# missing the orphan-account safety guard, even if a branch has it.
SERVER_URL = 'https://raw.githubusercontent.com/Dimastwa0sopsi/los/main/server/server.js'
SERVER_SHA256 = 'dc2a25eb9043fb5619b3f6411526139a437de78d441d0b6bbbb2c253c0ef5f40'
FILES = ('game.db', 'game.db-wal', 'game.db-shm', 'game.db-journal')


def checksum(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1024*1024), b''):
            h.update(block)
    return h.hexdigest()


def copy_new(src, dst):
    with src.open('rb') as source, dst.open('xb') as out:
        shutil.copyfileobj(source, out, 1024*1024)
        out.flush()
        os.fsync(out.fileno())


def matches_immutable_db(source, candidate):
    # Only use a temporary byte copy of the old database: SQLite is allowed to
    # open/repair its sidecars there, never against the original Drive files.
    a=sqlite3.connect(source.as_uri()+'?mode=ro',uri=True,timeout=8)
    b=sqlite3.connect(candidate.as_uri()+'?mode=ro',uri=True,timeout=8)
    try:
        if b.execute('PRAGMA integrity_check').fetchall()!=[('ok',)]:
            raise RuntimeError('Восстановленная копия не прошла integrity_check.')
        if b.execute('PRAGMA foreign_key_check').fetchone():
            raise RuntimeError('В восстановленной копии нарушены связи.')
        tables=lambda c:c.execute("SELECT name,sql FROM sqlite_schema WHERE type='table' AND name NOT IN ('sqlite_sequence','account_revisions') ORDER BY name").fetchall()
        one,two=tables(a),tables(b)
        if one!=two: raise RuntimeError('Схема базы изменилась; установка отменена.')
        for name,_ in one:
            q='"'+name.replace('"','""')+'"'
            left=a.execute('SELECT _rowid_,* FROM '+q+' NOT INDEXED ORDER BY _rowid_')
            right=b.execute('SELECT _rowid_,* FROM '+q+' NOT INDEXED ORDER BY _rowid_')
            sentinel=object()
            from itertools import zip_longest
            for old,new in zip_longest(left,right,fillvalue=sentinel):
                if old!=new: raise RuntimeError('Данные после создания копии изменились; установка отменена.')
        try:
            old=a.execute('SELECT name,seq FROM sqlite_sequence ORDER BY name').fetchall()
            new=b.execute('SELECT name,seq FROM sqlite_sequence ORDER BY name').fetchall()
            if old!=new: raise RuntimeError('Счётчики идентификаторов изменились; установка отменена.')
        except sqlite3.OperationalError:
            raise RuntimeError('Не удалось сверить счётчики идентификаторов.') from None
        count=b.execute('SELECT count(*) FROM accounts').fetchone()[0]
        players=b.execute('SELECT count(*) FROM players').fetchone()[0]
        return count, players
    finally:
        a.close();b.close()


def main():
    with socket.socket() as sock:
        sock.settimeout(1)
        if sock.connect_ex(('127.0.0.1',7860))==0:
            raise RuntimeError('На порту 7860 работает сервер. Остановите все Colab-сессии.')
    if CANDIDATE is None or not CANDIDATE.is_file() or not CANDIDATE.name.startswith('recovery-candidate-') or not (DATA/'game.db').is_file():
        raise RuntimeError('Не найдена игровая база или кандидат.')
    if CANDIDATE.parent != DATA.parent:
        raise RuntimeError('Кандидат должен находиться рядом с папкой data.')
    if any(Path(str(CANDIDATE)+ext).exists() for ext in ('-wal','-shm','-journal')):
        raise RuntimeError('Обнаружен журнал кандидата; нужна отдельная проверка.')
    req=urllib.request.Request(SERVER_URL,headers={'User-Agent':'los-db-safety-check/1.0','Cache-Control':'no-cache'})
    with urllib.request.urlopen(req,timeout=30) as response: published=response.read(2*1024*1024)
    if hashlib.sha256(published).hexdigest()!=SERVER_SHA256:
        raise RuntimeError('На main пока нет проверенной версии защиты аккаунтов. Установка отменена.')
    names=[n for n in FILES if (DATA/n).is_file()]
    checks={n:checksum(DATA/n) for n in names};candidate_hash=checksum(CANDIDATE)
    backup=DATA.parent / ('before-recovery-install-'+uuid.uuid4().hex[:12]);backup.mkdir(mode=0o700)
    print('Резервная копия исходных файлов:',backup,flush=True)
    for n in names:
        copy_new(DATA/n,backup/n)
        if checksum(backup/n)!=checks[n]:raise RuntimeError('Ошибка резервной копии; установка отменена.')
    if names != [n for n in FILES if (DATA/n).is_file()] or any(checksum(DATA/n)!=checks[n] for n in names):
        raise RuntimeError('Исходная база менялась во время копирования. Остановите все серверы.')
    with tempfile.TemporaryDirectory(prefix='los-compare-') as temp:
        tmp=Path(temp)
        for n in names:copy_new(backup/n,tmp/n)
        candidate_local=tmp/'candidate.db';copy_new(CANDIDATE,candidate_local)
        if checksum(candidate_local)!=candidate_hash:raise RuntimeError('Кандидат изменился; установка отменена.')
        accounts,players=matches_immutable_db(tmp/'game.db',candidate_local)
    print('Все текущие таблицы кроме повреждённой истории совпадают:',accounts,'аккаунтов,',players,'игроков.',flush=True)
    # Refuse any change while doing the preceding checks. Other Colab sessions
    # cannot be locked reliably on mounted Drive and must be stopped manually.
    if names != [n for n in FILES if (DATA/n).is_file()] or any(checksum(DATA/n)!=checks[n] for n in names) or checksum(CANDIDATE)!=candidate_hash:
        raise RuntimeError('Файлы изменились во время проверки. Установка отменена.')
    staged=DATA/('.recovered-'+uuid.uuid4().hex+'.db')
    copy_new(CANDIDATE,staged)
    if checksum(staged)!=candidate_hash:raise RuntimeError('Запись восстановленной копии на Диск не совпала.')
    moved=[];installed=False
    try:
        for n in names:
            if n=='game.db':continue
            # Keep the old WAL with the backed-up old database, never with the new one.
            os.replace(DATA/n,backup/(n+'.original'))
            moved.append(n)
        os.replace(staged,DATA/'game.db');installed=True
        if checksum(DATA/'game.db')!=candidate_hash:
            raise RuntimeError('После установки сумма не совпала. Сервер не запускать.')
    except BaseException:
        if not installed and (DATA/'game.db').is_file() and checksum(DATA/'game.db')==checks['game.db']:
            for n in reversed(moved):
                if not (DATA/n).exists():os.replace(backup/(n+'.original'),DATA/n)
        print('Операция не завершена. Сервер не запускайте; сообщите вывод.',flush=True)
        raise
    print('Восстановленная база установлена; старые файлы и журналы сохранены в резервной папке.',flush=True)
    print('Сервер не запущен. Следующий шаг — запуск обновлённой ячейки и проверка Kitty_Kittys.',flush=True)
    print('Аккаунты без строк игрока будут временно защищены от входа, не создавайте им новые строки вручную.',flush=True)


if __name__=='__main__':
    try:main()
    except RuntimeError as error: print('Установка остановлена:',error)
    except Exception: print('Установка остановлена из-за ошибки. Сервер не запускайте; сообщите вывод.')
