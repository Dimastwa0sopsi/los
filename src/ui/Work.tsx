import { useMemo, useState } from 'react';
import type { Game } from '../game/game';
import { COURIER_COMPANIES, type CourierCompany } from '../game/courier';
import { Modal } from './MenuScreens';
import { SPEAKERS, speakerById } from '../game/speakers';
import { RadioPanel } from './Radio';
import { Tablet } from './Tablet';

type Task = { kind: 'sum'; title: string; nums: number[]; answer: string } | { kind: 'code'; title: string; code: string; answer: string } | { kind: 'mail'; title: string; subject: string; options: string[]; answer: string };
const SUBJ: [string, string][] = [['Счёт №4471 за аренду офиса', 'Счета'], ['Вы выиграли миллион! Перейдите по ссылке', 'Спам'], ['Отчёт за квартал: продажи выросли', 'Отчёты'], ['Клиент просит перезвонить по договору', 'Клиенты'],
  ['Оплата поставки серверов', 'Счета'], ['Дешёвые часы — скидка 99%', 'Спам'], ['Недельная сводка KPI', 'Отчёты'], ['Жалоба клиента на задержку', 'Клиенты'], ['Акт сверки с подрядчиком', 'Счета'], ['Срочно! Ваш аккаунт заблокирован', 'Спам']];
function makeTask(): Task {
  const r = Math.random();
  if (r < 0.34) { const nums = Array.from({ length: 4 }, () => 50 + Math.floor(Math.random() * 950)); return { kind: 'sum', title: 'Сверка счёта: посчитайте итоговую сумму', nums, answer: String(nums.reduce((a, b) => a + b, 0)) }; }
  if (r < 0.67) { const ch = 'ABCDEFGHJKLMNPRSTUVWXYZ23456789'; const code = Array.from({ length: 6 }, () => ch[Math.floor(Math.random() * ch.length)]).join(''); return { kind: 'code', title: 'Ввод данных: перепечатайте код заявки', code, answer: code }; }
  const [subject, answer] = SUBJ[Math.floor(Math.random() * SUBJ.length)];
  return { kind: 'mail', title: 'Сортировка почты: выберите папку', subject, options: ['Счета', 'Клиенты', 'Отчёты', 'Спам'], answer };
}

export function PcPanel({ g, mode, close }: { g: Game; mode: 'office' | 'home'; close: () => void }) {
  const [task, setTask] = useState<Task>(makeTask);
  const [val, setVal] = useState('');
  const [log, setLog] = useState<{ ok: boolean; pay: number }[]>([]);
  const [app, setApp] = useState<'work' | 'desk' | 'speakers' | 'music' | 'tablet'>(mode === 'office' ? 'work' : 'desk');
  const [tabletPage,setTabletPage]=useState('home');
  const [start,setStart]=useState(false);
  const [,refresh]=useState(0);
  const open=(next:'work'|'desk'|'speakers'|'music'|'tablet')=>{setApp(next);setStart(false);};
  const music=()=>{if(g.selectComputerRadioSource())open('music');};
  const tablet=(page:string)=>{setTabletPage(page);open('tablet');};
  const earned = log.reduce((a, l) => a + l.pay, 0);
  const submit = (ans: string) => {
    const ok = ans.trim().toUpperCase() === task.answer.toUpperCase();
    const pay = g.pcReward(mode, ok);
    setLog([{ ok, pay }, ...log].slice(0, 8)); setVal(''); if (ok) setTask(makeTask());
  };
  const done = g.getState().officeDone ?? 0;
  return (
    <Modal title={mode === 'office' ? '💻 Рабочий ПК · «ЛосТех»' : '🖥️ Домашний компьютер'} onClose={close} wide>
      <div className={`pc ${mode === 'home' ? 'lsos' : ''}`}>
        {mode === 'office' && <div className="pc-bar"><span>🪟 LSos</span><button className="on" onClick={() => setApp('work')}>Задачи CRM</button><span className="pc-clock">{new Date().toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}</span></div>}
        {app === 'desk' && (
          <div className="pc-desk">
            <button onClick={() => setApp('work')}><span>💼</span>Фриланс-биржа<small>$18 за задачу</small></button>
            <button onClick={music}><span>🎵</span>Музыка<small>SoundCloud</small></button>
            <button onClick={() => open('speakers')}><span>⚙️</span>Настройки<small>колонки</small></button>
            <button onClick={() => tablet('home')}><span>🧩</span>Приложения<small>все приложения планшета</small></button>
            <button onClick={() => tablet('store')}><span>🛍️</span>LosSt<small>приложения</small></button>
            <button onClick={() => tablet('gallery')}><span>🖼️</span>Галерея<small>ваши фото</small></button>
            <button onClick={() => tablet('support')}><span>🛟</span>Поддержка<small>жалобы</small></button>
          </div>
        )}
        {app === 'music' && mode === 'home' && <div className="lsos-app"><RadioPanel g={g} close={() => open('desk')} embedded /></div>}
        {app === 'tablet' && mode === 'home' && <div className="lsos-app"><Tablet key={tabletPage} g={g} initial={tabletPage} close={() => open('desk')} embedded /></div>}
        {app === 'speakers' && mode === 'home' && <div className="lsos-speakers">
          <div className="lsos-window-title"><b>⚙️ Настройки · колонки</b><button onClick={() => open('desk')} aria-label="Закрыть окно">✕</button></div>
          <p>Установлена: <b>{speakerById(g.homeSpeaker())?.name ?? 'нет'}</b> · Выберите колонку для своего дома или квартиры.</p>
          <div className="lsos-speaker-list">{SPEAKERS.map(s=>{
            const count=g.getState().inventory[s.id]??0, installed=g.homeSpeaker()===s.id;
            return <div className="lsos-speaker" key={s.id}><span>🔊</span><div><b>{s.name}</b><small>{s.placement==='desktop'?'Настольная · без усилителя':'Напольная · усилитель в комплекте'} · фактическая громкость до {Math.round(s.power*100)}% · ${s.price.toLocaleString('ru-RU')} · в инвентаре {count}</small></div>
              <button className="ui-btn sm" onClick={()=>{g.buy(s.id);g.save();refresh(x=>x+1);}}>Купить</button>
              <button className="ui-btn sm main" disabled={!count||installed} onClick={()=>{g.installHomeSpeaker(s.id);refresh(x=>x+1);}}>{installed?'Установлена':'Установить'}</button></div>;
          })}</div>
          <button className="ui-btn sm" disabled={!g.homeSpeaker()} onClick={()=>{g.removeHomeSpeaker();refresh(x=>x+1);}}>Снять колонку</button>
          <p className="rd-foot">Модели отличаются громкостью. SoundCloud не позволяет игре менять тембр встроенного плеера.</p>
        </div>}
        {app === 'work' && (
          <div className="pc-work">
            <div className="pc-task">
              <h4>{task.title}</h4>
              {task.kind === 'sum' && <div className="pc-invoice">{task.nums.map((n, i) => <div key={i}><span>Позиция {i + 1}</span><b>${n}</b></div>)}<div className="tot"><span>ИТОГО</span><b>?</b></div></div>}
              {task.kind === 'code' && <div className="pc-code">{task.code.split('').map((c, i) => <span key={i} style={{ transform: `rotate(${(i % 3 - 1) * 6}deg)` }}>{c}</span>)}</div>}
              {task.kind === 'mail' && <div className="pc-mail"><small>Тема письма:</small><b>«{task.subject}»</b></div>}
              {task.kind === 'mail'
                ? <div className="btns">{task.options.map((o) => <button key={o} className="ui-btn" onClick={() => submit(o)}>📁 {o}</button>)}</div>
                : <div className="btns"><input className="ui-input" autoFocus value={val} inputMode={task.kind === 'sum' ? 'numeric' : 'text'} placeholder={task.kind === 'sum' ? 'Сумма' : 'Код'} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') submit(val); }} /><button className="ui-btn main" onClick={() => submit(val)}>Готово</button></div>}
            </div>
            <div className="pc-side">
              <div><small>За сессию</small><b className="price">${earned}</b></div>
              {mode === 'office' && <div><small>Задач в смене</small><b>{done % 8}/8</b><i className="pc-prog"><em style={{ width: `${((done % 8) / 8) * 100}%` }} /></i><small>8 задач = зарплата +$250</small></div>}
              <div className="pc-log">{log.map((l, i) => <span key={i} className={l.ok ? 'ok' : 'bad'}>{l.ok ? `✔ +$${l.pay}` : '✘ ошибка'}</span>)}</div>
            </div>
          </div>
        )}
        {mode === 'home' && <>
          {start && <div className="lsos-start"><b>LSos · Пуск</b><button onClick={() => open('desk')}>🖥️ Рабочий стол</button><button onClick={() => open('work')}>💼 Фриланс</button><button onClick={music}>🎵 Музыка</button><button onClick={() => open('speakers')}>⚙️ Настройки колонок</button><button onClick={() => tablet('home')}>🧩 Приложения планшета</button><button onClick={close}>⏻ Выйти из компьютера</button></div>}
          <div className="lsos-taskbar"><button className={start?'on':''} onClick={()=>setStart(!start)} aria-label="Пуск">🪟</button><button onClick={()=>open('desk')} title="Рабочий стол">🖥️</button><button onClick={()=>open('work')} title="Фриланс">💼</button><button onClick={music} title="Музыка">🎵</button><button onClick={()=>open('speakers')} title="Настройки колонок">⚙️</button><button onClick={()=>tablet('home')} title="Приложения">🧩</button><span>LSos</span><time>{new Date().toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})}</time></div>
        </>}
      </div>
    </Modal>
  );
}

export function OfficeHr({ g, close }: { g: Game; close: () => void }) {
  const [, f] = useState(0); const hired = g.getState().officeJob;
  return (
    <Modal title="💻 Отдел кадров «ЛосТех»" onClose={close}>
      <p>Офисная работа за компьютером: сверка счетов, ввод данных и сортировка почты. <b>$45</b> за каждую верно выполненную задачу и <b>+$250</b> зарплаты за каждые 8 задач.</p>
      <div className="ui-card mt-3">{hired ? <>Вы работаете в «ЛосТех». Садитесь за любой свободный ПК (E). <button className="ui-btn sm danger ml-2" onClick={() => { g.quitOffice(); f((x) => x + 1); }}>Уволиться</button></> : <button className="ui-btn main" onClick={() => { g.hireOffice(); f((x) => x + 1); }}>Устроиться на работу</button>}</div>
    </Modal>
  );
}

/** A short interview is required before employment can be saved. */
export function CourierHr({ g, close }: { g: Game; close: () => void }) {
  const [company, setCompany] = useState<CourierCompany>('yandostavka');
  const [answers, setAnswers] = useState<(number | null)[]>([null, null, null]);
  const questions = [
    { q: 'Где курьер получает заказ?', options: ['У двери клиента', 'У продавца внутри магазина', 'У любого прохожего'] },
    { q: 'Как передать заказ клиенту?', options: ['В подъезде у нужной двери удерживать действие', 'Оставить у входа в дом', 'Продать другому игроку'] },
    { q: 'Как безопасно добраться до адреса?', options: ['Ехать по встречной полосе', 'Не смотреть на дорогу', 'Соблюдать правила, пешком или на транспорте'] },
  ];
  return <Modal title="📦 Курьерская служба · собеседование" onClose={close} wide>
    <p>Выберите компанию и ответьте на три вопроса. После собеседования выдадим форму и сумку на пять заказов. Аренда самоката в форме — $3/мин.</p>
    <div className="courier-companies">{(Object.keys(COURIER_COMPANIES) as CourierCompany[]).map(id => {
      const c=COURIER_COMPANIES[id];
      return <button key={id} className={`ui-btn sm ${company===id ? 'main' : ''}`} onClick={()=>setCompany(id)} aria-pressed={company===id}>
        <span className="courier-swatch" style={{background:c.color}} /> {c.name}
      </button>;
    })}</div>
    {questions.map((q,i)=><fieldset className="courier-question" key={q.q}>
      <legend>{i+1}. {q.q}</legend>
      {q.options.map((o,k)=><label key={o}><input type="radio" name={`courier-question-${i}`} checked={answers[i]===k} onChange={()=>setAnswers(a=>a.map((v,n)=>n===i ? k : v))} /> {o}</label>)}
    </fieldset>)}
    <button className="ui-btn main mt-3" disabled={answers.some(x=>x===null)} onClick={()=>{ if (g.hireCourier(company,answers as number[])) close(); }}>Закончить собеседование</button>
    <p className="tb-note mt-2">Заказы выдаются в приложении «Курьер Доставка» из магазина LosSt.</p>
  </Modal>;
}

export function Livestock({ g, close }: { g: Game; close: () => void }) {
  const on = g.job?.type === 'farm';
  return (
    <Modal title="🐄 Ферма «Зорька»" onClose={close}>
      <p>Цикл работы: отнесите 3 мешка корма из стогов в кормушки коров ($40 каждый), затем соберите яйца в курятнике и сдайте в ящик у конторы ($70 + бонус $150 за цикл).</p>
      <button className="ui-btn main mt-3" onClick={() => { if (on) { g.quitJob(); close(); } else g.startFarmJob(); }}>{on ? 'Закончить смену' : 'Начать работу'}</button>
    </Modal>
  );
}

export function CameraOverlay({ g, mode }: { g: Game; mode: 'selfie' | 'rear' }) {
  const [last, setLast] = useState<string | null>(null);
  const hint = useMemo(() => (g.mobile ? 'Свайп — повернуть' : 'Мышь — повернуть · ЛКМ/Пробел — снимок · V — сменить камеру · Esc — выход'), [g.mobile]);
  return (
    <div className="camui" onPointerDown={(e) => e.stopPropagation()}>
      <div className="cam-frame"><i /><i /><i /><i /></div>
      <div className="cam-top"><span>{mode === 'selfie' ? '🤳 Фронтальная' : '📷 Основная'}</span><small>{hint}</small></div>
      <div className="cam-bar">
        <button className="cam-thumb" onClick={() => { g.stopCamera(); g.openPanel({ type: 'phone', tab: 'gallery' }); }}>{last ? <img src={last} alt="" /> : '🖼️'}</button>
        <button className="cam-shutter" onClick={() => { const d = g.takePhoto(); if (d) setLast(d); }} aria-label="Снимок" />
        <button className="cam-btn" onClick={() => g.switchCamera()}>⟲</button>
        <button className="cam-btn" onClick={() => g.stopCamera()}>✕</button>
      </div>
    </div>
  );
}
