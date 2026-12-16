import {useState} from 'react';
import type {Game} from '../game/game';

const ERRORS:Record<string,string>={
  invalid:'Ник должен содержать 2–16 букв, цифр, пробелов или символов . _ -.',
  taken:'Этот ник занят или зарезервирован за другим игроком.',
  credentials:'Неверный пароль.',
  slow:'Слишком много попыток. Подождите и попробуйте снова.',
  insecure:'Для смены ника нужно защищённое соединение с сервером.',
  unknown:'Ответ потерян: ник мог измениться. Нажмите «Обновить ник», прежде чем повторять.',
  unavailable:'Обновите сервер и проверьте соединение.',
  busy:'Дождитесь предыдущего ответа.',
};

export function NicknamePanel({g}:{g:Game}) {
  const net=g.net;
  const [name,setName]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  if (!g.online) return null;
  if (!net?.nicknameSupported) return <div className="tb-card col"><b>✏️ Смена ника</b><small>Для смены ника необходим обновлённый игровой сервер.</small></div>;
  const run=async(action:'get'|'change')=>{
    if(busy)return;
    setBusy(true);setMessage('');
    const result=await net.nicknameAction(action,action==='change'?{nickname:name,password}:{});
    setBusy(false);setPassword('');
    if(result.ok) {setName('');setMessage(`Ник: ${result.nickname}`);}
    else setMessage(ERRORS[result.error ?? ''] ?? ERRORS.unavailable);
  };
  return <div className="tb-card col" aria-label="Смена ника">
    <b>✏️ Смена ника</b>
    <small>Изменится имя в игре. Логин для входа и восстановления остаётся прежним: <b>{net.nick}</b>. Прогресс, банк и имущество сохраняются. Прежние ники остаются зарезервированы за вами.</small>
    <input className="ui-input" aria-label="Новый ник" value={name} maxLength={32} placeholder="Новый ник" onKeyDown={e=>e.stopPropagation()} onChange={e=>setName(e.target.value)} />
    <input className="ui-input" aria-label="Текущий пароль для смены ника" value={password} type="password" autoComplete="current-password" placeholder="Текущий пароль" maxLength={256} onKeyDown={e=>e.stopPropagation()} onChange={e=>setPassword(e.target.value)} />
    <button className="ui-btn main" disabled={busy || !name.trim() || password.length<10} onClick={()=>void run('change')}>Сменить ник</button>
    <button className="ui-btn sm" disabled={busy} onClick={()=>void run('get')}>Обновить ник</button>
    {message && <small role="status">{message}</small>}
  </div>;
}
