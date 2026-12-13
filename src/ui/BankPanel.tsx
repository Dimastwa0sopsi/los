import { useEffect, useState } from 'react';
import type { Game } from '../game/game';
import { BANK_MAX, type BankAction } from '../game/bankJournal';
import './bank.css';

const money = (n: number) => '$' + Math.round(n).toLocaleString('ru-RU');
const ERRORS: Record<string,string> = {
  invalid:'Укажите целую сумму от $1 до $2 147 483 647 и корректный ник.',
  cash_insufficient:'Недостаточно наличных.', bank_insufficient:'Недостаточно денег на счёте.',
  bank_limit:'Превышен лимит счёта.', cash_limit:'Превышен лимит наличных.', recipient_limit:'У получателя превышен лимит счёта.',
  self_transfer:'Нельзя перевести деньги самому себе.', recipient_not_found:'Аккаунт получателя не найден.',
  wallet_changed:'Баланс изменился. Дождитесь сохранения и повторите.', conflict:'Сохранение изменилось. Переподключитесь и повторите.',
  invalid_wallet:'Баланс повреждён. Обратитесь к администратору.', storage:'Не удалось записать данные в браузере. Операция не начата.',
  recovery_required:'Есть незавершённая операция. Переподключитесь для восстановления.',
  save_timeout:'Сервер не подтвердил сохранение. Проверьте соединение.', local_changed:'Баланс изменился во время сохранения. Повторите.',
  not_ready:'Нужны соединение и обновлённый сервер с поддержкой банка.', online_required:'Переводы доступны только в онлайне.',
  unavailable:'Банк временно недоступен.', secure_random_unavailable:'Браузер не поддерживает безопасный идентификатор операции.',
  cancelled:'Операция не выполнена. Можно попробовать снова.',
};
const LABELS: Record<BankAction,string> = {deposit:'Пополнить счёт',withdraw:'Снять наличные',transfer:'Перевести'};
const HISTORY: Record<string,string> = {deposit:'Пополнение счёта',withdraw:'Снятие наличных',transfer:'Перевод',received:'Входящий перевод'};

/** Shared by the branch and tablet: bank balance is separate from cash. */
export function BankPanel({g}: {g:Game}) {
  const [action,setAction]=useState<BankAction>('deposit');
  const [amount,setAmount]=useState('');
  const [recipient,setRecipient]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState<{ok:boolean;text:string}|null>(null);
  const [,tick]=useState(0);
  useEffect(()=>{
    if (g.online) g.net?.requestBank();
    const timer=window.setInterval(()=>tick(n=>n+1),700);
    return ()=>window.clearInterval(timer);
  },[g]);
  const s=g.getState(), balance=g.bankBalance();
  const available=action==='deposit' ? s.money : balance;
  const disabled=busy || g.bankBusy || (g.online && (!g.net?.sessionReady || !g.net.canUseBank || balance===null));
  const history=g.online ? g.net?.bankView?.history ?? [] : [];
  const accrued=s.kiosks.reduce((a,k)=>a+k.acc,0);
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault(); if (disabled) return;
    const value=/^\d+$/.test(amount.trim()) ? Number(amount.trim()) : NaN;
    const name=recipient.normalize('NFKC').trim();
    if (!Number.isSafeInteger(value) || value<1 || value>BANK_MAX || (action==='transfer' && !/^[\p{L}\p{N} _.-]{2,16}$/u.test(name))) {
      setMessage({ok:false,text:ERRORS.invalid}); return;
    }
    setBusy(true); setMessage(null);
    try {
      const result=await g.bankOperation(action,value,action==='transfer'?name:undefined);
      if (result.ok) { setAmount(''); setMessage({ok:true,text:action==='deposit'?'Счёт пополнен':action==='withdraw'?'Наличные получены':'Перевод отправлен'}); }
      else setMessage({ok:false,text:ERRORS[result.error ?? ''] ?? ERRORS.unavailable});
    } catch { setMessage({ok:false,text:ERRORS.unavailable}); }
    finally { setBusy(false); tick(n=>n+1); }
  };
  return <div className="bank-shell">
    <div className="bank-hero">
      <div><small>ЛОС-БАНК · ЛИЧНЫЙ СЧЁТ</small><strong>{balance===null?'—':money(balance)}</strong><span>Доступно на счёте</span></div>
      <div className="bank-card-mark" aria-hidden="true"><span>◈</span><small>LOS<br/>BANK</small></div>
    </div>
    <div className="bank-cash"><span>💵 Наличные</span><b>{money(s.money)}</b></div>
    {g.online && !g.net?.bankSupported && <p className="bank-notice">Для банковских операций нужен обновлённый сервер.</p>}
    {g.online && g.net?.bankSupported && !g.net.canUseBank && <p className="bank-notice">Разрешите браузеру хранение данных для безопасного восстановления операций.</p>}
    {g.online && g.net?.bankSupported && balance===null && <p className="bank-notice">Загружаем счёт… <button type="button" onClick={()=>g.net?.requestBank()}>Обновить</button></p>}
    <div className="bank-tabs" role="tablist" aria-label="Банковские операции">
      {([['deposit','↓ Пополнить'],['withdraw','↑ Снять'],['transfer','↗ Перевести']] as [BankAction,string][]).map(([id,label])=>
        <button key={id} type="button" role="tab" aria-selected={action===id} className={action===id?'active':''} disabled={disabled} onClick={()=>{setAction(id);setMessage(null);}}>{label}</button>)}
    </div>
    <form className="bank-form" onSubmit={submit}>
      {action==='transfer' && <label>Ник получателя<input value={recipient} onChange={e=>setRecipient(e.target.value)} maxLength={16} autoComplete="off" placeholder="Например, LosPlayer" aria-label="Ник получателя" disabled={disabled}/></label>}
      <label>Сумма<input value={amount} onChange={e=>setAmount(e.target.value.replace(/\s/g,''))} inputMode="numeric" pattern="[0-9]*" maxLength={10} placeholder="0" aria-label="Сумма" disabled={disabled}/></label>
      <div className="bank-available"><span>Доступно: {available===null?'—':money(available)}</span>
        {available!==null && <button type="button" disabled={disabled || available<=0} onClick={()=>setAmount(String(Math.max(0,Math.floor(available))))}>Всё</button>}</div>
      <button className="bank-submit" type="submit" disabled={disabled}>{busy || g.bankBusy ? 'Ожидаем подтверждения…' : LABELS[action]}</button>
      {message && <p className={`bank-result ${message.ok?'ok':'error'}`} role="status">{message.text}</p>}
      <small className="bank-caption">{action==='transfer' ? 'Перевод со счёта на счёт зарегистрированного игрока, даже если он не в сети.' : action==='deposit' ? 'Наличные будут перенесены на ваш банковский счёт.' : 'Деньги со счёта будут выданы наличными.'}</small>
    </form>
    {accrued>0 && <div className="bank-business"><span>Доход бизнесов · <b>{money(accrued)}</b></span><button type="button" disabled={disabled} onClick={()=>{g.collectKiosks();tick(n=>n+1);}}>Получить</button></div>}
    {history.length>0 && <div className="bank-history"><h4>Последние операции</h4>{history.map((h,i)=><div key={`${h.time}-${i}`}><span>{HISTORY[h.action]}{h.counterparty ? ` · ${h.counterparty}` : ''}<small>{new Date(h.time).toLocaleString('ru-RU')}</small></span><b className={h.action==='withdraw'||h.action==='transfer'?'minus':'plus'}>{h.action==='withdraw'||h.action==='transfer'?'−':'+'}{money(h.amount)}</b></div>)}</div>}
  </div>;
}
