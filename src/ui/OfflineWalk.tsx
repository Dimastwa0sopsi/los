import { useState } from 'react';
import type { JoinLaunch } from './OnlineJoin';
import type { ServerAvailability } from '../game/serverAvailability';
import './offline-walk.css';

export function OfflineWalkBar({ status, checking, configured, onCheck, onMenu, onReset, onLogin }: {
  status: ServerAvailability; checking: boolean; configured: boolean;
  onCheck: () => void; onMenu: () => void; onReset: () => void; onLogin: () => void;
}) {
  const [open, setOpen] = useState(false);
  const message = checking ? 'проверка…' : status === 'maintenance' ? 'техработы' : status === 'available' ? 'сервер найден' : 'нет связи';
  return <div className="walk-bar">
    <div className="walk-line"><span className="walk-summary">🚗 <b className="walk-title-full">Офлайн-прогулка</b><b className="walk-title-short">Офлайн</b><i className="walk-separator"> · </i>{message}</span>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>Действия {open ? '▴' : '▾'}</button></div>
    {open && <div className="walk-actions">
      <small>Связь проверяется каждые 10 секунд. Прогулка не сохраняется.</small>
      <button onClick={() => { setOpen(false); onCheck(); }} disabled={checking}>🔄 Переподключиться</button>
      <button onClick={() => { setOpen(false); onLogin(); }}>🔑 {configured ? 'Изменить автовход' : 'Настроить автовход'}</button>
      <button onClick={() => { setOpen(false); onReset(); }}>🚗 Вернуть машину на дорогу</button>
      <button onClick={() => { setOpen(false); onMenu(); }}>← В меню</button>
    </div>}
  </div>;
}

/** Пароль остаётся только в памяти до выхода из прогулки/вкладки. */
export function OfflineWalkLogin({ initialNick, gender, ready, onSave, onCancel, onClear, configured }: {
  initialNick: string; gender: 'm' | 'f'; ready: boolean; configured: boolean;
  onSave: (launch: JoinLaunch) => void; onCancel: () => void; onClear: () => void;
}) {
  const [nick, setNick] = useState(initialNick);
  const [password, setPassword] = useState('');
  const valid = /^[\p{L}\p{N} _\-.]{2,16}$/u.test(nick.trim()) && password.length >= 10;
  return <div className="lg-modal-back" onPointerDown={e => e.stopPropagation()}>
    <div className="lg-modal" role="dialog" aria-modal="true" aria-labelledby="walk-login-title" style={{ width: 'min(460px, 100%)' }}>
      <div className="lg-modal-head"><h2 id="walk-login-title">🔑 Автовход</h2></div>
      <div className="lg-modal-body">
        <p>{ready ? 'Сервер появился. Введите данные для входа.' : 'Введите данные существующего аккаунта — игра попробует войти, когда сервер появится.'}</p>
        <p className="text-xs opacity-70 mt-2">Пароль хранится только в памяти этой вкладки и не сохраняется в игре. Регистрация доступна при обычном входе.</p>
        <label className="font-bold block mt-3 mb-1" htmlFor="walk-nick">Никнейм</label>
        <input id="walk-nick" className="lg-input" autoComplete="username" maxLength={16} value={nick} onChange={e => setNick(e.target.value)} onKeyDown={e => e.stopPropagation()} />
        <label className="font-bold block mt-3 mb-1" htmlFor="walk-password">Пароль</label>
        <input id="walk-password" className="lg-input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && valid) onSave({ mode: 'online', nick: nick.trim(), gender, credentials: { mode: 'login', password } }); }} />
        <button className="lg-btn lg-btn-main w-full mt-3" disabled={!valid} onClick={() => onSave({ mode: 'online', nick: nick.trim(), gender, credentials: { mode: 'login', password } })}>{ready ? 'Войти' : 'Сохранить для автовхода'}</button>
        {configured && <button className="lg-btn w-full mt-2" onClick={onClear}>Удалить данные автовхода</button>}
        <button className="lg-btn w-full mt-2" onClick={onCancel}>{ready ? (configured ? 'Продолжить с прежними данными' : 'Продолжить без автовхода') : 'Отмена'}</button>
      </div>
    </div>
  </div>;
}
