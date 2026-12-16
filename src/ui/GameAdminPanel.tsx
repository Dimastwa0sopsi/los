import {useEffect, useState} from 'react';
import type {Game} from '../game/game';
import type {GameAdminInput} from '../game/gameAdminJournal';
import type {GameAdminItem, GameAdminPlayer, GameAdminResult} from '../game/net';
import {VEHICLES} from '../game/data';

const ERRORS:Record<string,string>={
  forbidden:'Нет подтверждённых прав или соединения. Войдите снова.',
  insecure:'Админка доступна только через защищённое соединение.',
  busy:'Дождитесь предыдущего ответа.',
  unavailable:'Сервер не ответил. Проверьте соединение.',
  invalid:'Проверьте выбранного игрока, координаты и значения.',
  storage:'Ошибка базы: результат неизвестен. Восстановите ответ по тому же запросу.',
  unknown:'Ответ потерян. Восстановите его той же операцией; не отправляйте её заново.',
  journal:'Не удалось прочитать или очистить локальный журнал. Проверьте хранилище браузера и восстановите ответ.',
  recovery_required:'Сначала восстановите ответ на незавершённое действие.',
  request_reused:'Идентификатор операции занят другой командой. Обновите список и проверьте результат.',
};
const msg=(r:GameAdminResult)=>r.ok ? (r.message || 'Готово')+(r.replay?' · восстановлено по номеру запроса':'') : (ERRORS[r.error ?? ''] ?? r.error ?? ERRORS.unavailable);

/** UI visibility is cosmetic. The server reauthorizes every action. */
export function GameAdminPanel({g}:{g:Game}) {
  const net=g.net;
  const [players,setPlayers]=useState<GameAdminPlayer[]>([]), [items,setItems]=useState<GameAdminItem[]>([]);
  const [selected,setSelected]=useState<number>(net?.id ?? 0), [busy,setBusy]=useState(false), [status,setStatus]=useState('');
  const [amount,setAmount]=useState('1000'), [minutes,setMinutes]=useState(''), [reason,setReason]=useState('');
  const [item,setItem]=useState('bread'), [qty,setQty]=useState('1'), [car,setCar]=useState(''), [announcement,setAnnouncement]=useState('');
  const [truncated,setTruncated]=useState(false);
  const install=(r:GameAdminResult)=>{
    if (!r.ok) {setStatus(msg(r)); return;}
    setPlayers(r.players ?? []); setItems(r.items ?? []); setTruncated(!!r.truncated);
    setSelected(prev=>prev || net?.id || r.players?.[0]?.id || 0);
  };
  useEffect(()=>{
    if (!g.online || !net?.gameAdmin || !net.sessionReady) return;
    let mounted=true; setBusy(true);
    void net.gameAdminState().then(r=>{if(mounted)install(r);}).finally(()=>{if(mounted)setBusy(false);});
    return ()=>{mounted=false;};
  // A new authenticated network client or a newly mounted panel gets fresh data.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[g,net]);
  if (!g.online || !net?.gameAdmin) return <div className="tb-card col"><b>Доступ закрыт</b><small>Игровая админка доступна только подтверждённому владельцу.</small></div>;
  const unresolved=net.gameAdminUnresolved();
  const pending=unresolved.ok ? unresolved.requests : [];
  const chosen=players.find(p=>p.id===selected);
  const ready=net.sessionReady && !busy && unresolved.ok && pending.length===0;
  const self=net.id ?? 0;
  const doRefresh=async()=>{
    if(busy)return; setBusy(true);
    try {install(await net.gameAdminState());} finally {setBusy(false);}
  };
  const finish=async(r:GameAdminResult)=>{
    setStatus(msg(r));
    if (r.ok && net.sessionReady) {
      const next=await net.gameAdminState();
      if (next.ok) {setPlayers(next.players ?? []);setItems(next.items ?? []);setTruncated(!!next.truncated);}
    }
  };
  const act=async(data:GameAdminInput, confirmText?:string)=>{
    if(!ready)return;
    if(confirmText && !window.confirm(confirmText))return;
    setBusy(true);
    try {await finish(await net.gameAdminAction(data));} finally {setBusy(false);}
  };
  const recover=async(id:string)=>{
    if(busy || !net.sessionReady)return;
    setBusy(true);
    try {await finish(await net.recoverGameAdmin(id));} finally {setBusy(false);}
  };
  const timed=()=>{
    const n=minutes.trim();
    if(!n)return {};
    const value=Number(n);
    if(!Number.isSafeInteger(value) || value<1 || value>525600) {setStatus('Срок: целое число от 1 до 525600 минут или пусто.');return null;}
    return {minutes:value};
  };
  const moderate=(action:'ban'|'warn'|'mute')=>{
    const t=timed(); if(!t)return;
    void act({action,playerId:selected,...t,reason:reason.trim()},`${action==='ban'?'Заблокировать':action==='mute'?'Запретить чат':'Предупредить'} игрока ${chosen?.name ?? ''}?`);
  };
  const money=(mode:'add'|'sub'|'set')=>{
    const n=Number(amount);
    if(!Number.isSafeInteger(n) || n<(mode==='set'?0:1) || n>100000000 || !amount.trim()) {setStatus('Сумма: целое число от 1 до 100 000 000; установить можно и 0.');return;}
    void act({action:'money_give',playerId:selected,mode,amount:n},`Изменить наличные игрока ${chosen?.name ?? ''} на $${n.toLocaleString('ru-RU')}?`);
  };
  const waypoint=()=>{
    const d=g.destination;
    if(!d || !Number.isFinite(d.x) || !Number.isFinite(d.z)) {setStatus('Сначала поставьте метку на карте.');return;}
    void act({action:'tp',playerId:self,x:d.x,z:d.z});
  };
  const giveItem=()=>{
    const n=Number(qty);
    if(!Number.isSafeInteger(n) || n<1 || n>200) {setStatus('Количество предметов: от 1 до 200.');return;}
    void act({action:'item_give',playerId:selected,item,qty:n});
  };
  const vehicles=g.getState().vehicles;
  return <div className="tb-app-screen" aria-label="Игровая админка">
    <p className="tb-note">Права проверяет сервер для каждой команды. Деньги — наличные, не банковский счёт. Команды персонажу и предметы доставляются только онлайн и не подтверждают сохранение у игрока.</p>
    <button className="ui-btn sm" disabled={busy || !net.sessionReady} onClick={()=>void doRefresh()}>🔄 Обновить игроков</button>
    {!unresolved.ok && <p role="alert">Локальный журнал недоступен. Действия отключены, чтобы не повторить операцию.</p>}
    {pending.map(r=><div className="tb-card col" key={r.requestId}>
      <b>Не получен ответ: {r.action}</b><small>Повтор будет с тем же номером — сервер не выполнит операцию дважды.</small>
      <button className="ui-btn main" disabled={busy || !net.sessionReady} onClick={()=>void recover(r.requestId)}>Восстановить ответ</button>
    </div>)}
    {status && <p role="status" className="tb-note">{status}</p>}
    <div className="tb-card col">
      <b>👥 Игрок</b>
      <select className="ui-input" aria-label="Игрок" value={selected} onChange={e=>setSelected(Number(e.target.value))}>
        {!players.length && <option value={0}>Нет данных</option>}
        {[...players].sort((a,b)=>Number(b.online)-Number(a.online) || a.name.localeCompare(b.name,'ru')).map(p=><option key={p.id} value={p.id}>{p.name}{p.id===self?' (вы)':''} · {p.online?'онлайн':'офлайн'}{p.banned?' · бан':''}</option>)}
      </select>
      {chosen && <small>Наличные: ${chosen.money.toLocaleString('ru-RU')} · чат {chosen.muted?'запрещён':'разрешён'} · ID {chosen.id}</small>}
      {truncated && <small>Показаны первые 500 аккаунтов. Для остальных используйте панель Colab.</small>}
    </div>
    <div className="tb-card col">
      <b>📍 Телепорт и наблюдение</b>
      <button className="ui-btn" disabled={!ready || !self} onClick={waypoint}>К своей метке на карте</button>
      <button className="ui-btn" disabled={!ready || !chosen?.online || selected===self} onClick={()=>void act({action:'tp_player',playerId:self,targetId:selected})}>К выбранному игроку</button>
      <button className="ui-btn" disabled={!ready || !chosen?.online || selected===self} onClick={()=>void g.startSpectate(selected)}>👁 Наблюдать</button>
      <small>Пешком, за игроком на улице. Камера не перемещает персонажа; отдельное уведомление не отправляется. Голос отключается. Исчезновение персонажа или голоса рядом может быть заметно — полная скрытность не гарантируется.</small>
      <div className="lg-pad-grid">
        <button className="ui-btn sm" disabled={!ready || !chosen?.online} onClick={()=>void act({action:'tp_spawn',playerId:selected})}>Выбранного на спавн</button>
        <button className="ui-btn sm" disabled={!ready || !chosen?.online} onClick={()=>void act({action:'tp_beach',playerId:selected})}>Выбранного на пляж</button>
      </div>
    </div>
    <div className="tb-card col">
      <b>🚗 Свой транспорт</b>
      <select className="ui-input" aria-label="Своя машина" value={car} onChange={e=>setCar(e.target.value)}>
        <option value="">Выберите машину</option>
        {vehicles.map(v=><option key={v.uid} value={v.uid}>{VEHICLES[v.type]?.name ?? v.type} · {v.uid}</option>)}
      </select>
      <button className="ui-btn" disabled={!ready || !car || !vehicles.some(v=>v.uid===car)} onClick={()=>void act({action:'admin_car',playerId:self,uid:car})}>Доставить ко мне бесплатно</button>
      <small>Нужно стоять снаружи рядом со свободным сухим местом. Машина не дублируется.</small>
    </div>
    <div className="tb-card col">
      <b>❤️ Состояние выбранного</b>
      <div className="lg-pad-grid">
        <button className="ui-btn sm" disabled={!ready || !chosen?.online} onClick={()=>void act({action:'player_heal',playerId:selected})}>Лечить</button>
        <button className="ui-btn sm" disabled={!ready || !chosen?.online} onClick={()=>void act({action:'player_feed',playerId:selected})}>Накормить</button>
        <button className="ui-btn sm" disabled={!ready || !chosen?.online} onClick={()=>void act({action:'player_freeze',playerId:selected})}>Заморозить</button>
        <button className="ui-btn sm" disabled={!ready || !chosen?.online} onClick={()=>void act({action:'player_unfreeze',playerId:selected})}>Разморозить</button>
      </div>
    </div>
    <div className="tb-card col">
      <b>💵 Наличные выбранного</b>
      <input className="ui-input" aria-label="Сумма наличных" inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value)} onKeyDown={e=>e.stopPropagation()} />
      <div className="lg-pad-grid">
        <button className="ui-btn sm" disabled={!ready || !chosen} onClick={()=>money('add')}>Добавить</button>
        <button className="ui-btn sm" disabled={!ready || !chosen} onClick={()=>money('sub')}>Списать</button>
        <button className="ui-btn sm" disabled={!ready || !chosen} onClick={()=>money('set')}>Установить</button>
      </div>
    </div>
    <div className="tb-card col">
      <b>🎁 Предметы</b>
      <select className="ui-input" aria-label="Предмет" value={item} onChange={e=>setItem(e.target.value)}>{items.map(it=><option key={it.id} value={it.id}>{it.icon} {it.name}</option>)}</select>
      <input className="ui-input" aria-label="Количество предметов" inputMode="numeric" value={qty} onChange={e=>setQty(e.target.value)} onKeyDown={e=>e.stopPropagation()} />
      <button className="ui-btn" disabled={!ready || !chosen?.online || !items.some(it=>it.id===item)} onClick={giveItem}>Выдать предмет</button>
    </div>
    <div className="tb-card col">
      <b>🛡️ Модерация</b>
      <small>Пустой срок — бессрочно. Срок задаётся в минутах.</small>
      <input className="ui-input" aria-label="Срок в минутах" inputMode="numeric" placeholder="Срок (минуты)" value={minutes} onChange={e=>setMinutes(e.target.value)} onKeyDown={e=>e.stopPropagation()} />
      <input className="ui-input" aria-label="Причина" placeholder="Причина" maxLength={120} value={reason} onChange={e=>setReason(e.target.value)} onKeyDown={e=>e.stopPropagation()} />
      <div className="lg-pad-grid">
        <button className="ui-btn sm" disabled={!ready || !chosen?.online || selected===self} onClick={()=>void act({action:'kick',playerId:selected},`Отключить ${chosen?.name}?`)}>Отключить</button>
        <button className="ui-btn sm" disabled={!ready || !chosen || selected===self} onClick={()=>moderate('ban')}>Бан</button>
        <button className="ui-btn sm" disabled={!ready || !chosen} onClick={()=>void act({action:'unban',playerId:selected})}>Разбан</button>
        <button className="ui-btn sm" disabled={!ready || !chosen} onClick={()=>moderate('mute')}>Мут</button>
        <button className="ui-btn sm" disabled={!ready || !chosen} onClick={()=>void act({action:'unmute',playerId:selected})}>Снять мут</button>
        <button className="ui-btn sm" disabled={!ready || !chosen} onClick={()=>moderate('warn')}>Предупредить</button>
        <button className="ui-btn sm" disabled={!ready || !chosen} onClick={()=>void act({action:'warns_clear',playerId:selected})}>Снять предупреждения</button>
      </div>
    </div>
    <div className="tb-card col">
      <b>📢 Объявление всем</b>
      <input className="ui-input" aria-label="Текст объявления" maxLength={200} value={announcement} onChange={e=>setAnnouncement(e.target.value)} onKeyDown={e=>e.stopPropagation()} />
      <button className="ui-btn" disabled={!ready || !announcement.trim()} onClick={()=>void act({action:'announce',text:announcement.trim()})}>Отправить</button>
    </div>
  </div>;
}
