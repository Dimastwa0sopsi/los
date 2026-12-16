import { COURIER_COMPANIES, COURIER_CAPACITY, COURIER_SCOOTER_RATE } from '../game/courier';
import { limitedWorn } from '../game/limitedLook';
import { runCommand } from '../game/commands';
import { useEffect, useRef, useState } from 'react';
import type { Game } from '../game/game';
import { VEHICLES, KIOSK_TYPES, KIOSK_HOURLY_INCOME, ITEMS, AMMO_NAMES, LIMITED, limitedAvailable, SCOOTER_RATE } from '../game/data';
import { carValue } from '../game/state';
import { loadPhotos, deletePhoto, QUEST_STEPS } from '../game/game';
import { MapCanvas } from './Hud';
import { InventoryGrid } from './InventoryGrid';
import { type Settings, defaultSettings } from '../game/config';
import { currentAccount, removeAccount, logout } from '../game/accounts';
import {wipeOfflineSaves} from '../game/offlineSaveCleanup';
import { MicrophonePermission } from './MicrophonePermission';
import { BankPanel } from './BankPanel';
import { NicknamePanel } from './NicknamePanel';
import { GameAdminPanel } from './GameAdminPanel';

const $ = (n: number) => '$' + Math.round(n).toLocaleString('ru');
type Scr = 'admin' | 'courier' | 'rules' | 'store' | 'tg' | 'gallery' | 'vzhuh' | 'food' | 'coffee' | 'pizza' | 'pharm' | 'limited' | 'quest' | 'home' | 'map' | 'taxi' | 'homes' | 'cars' | 'bazaar' | 'jobs' | 'biz' | 'bank' | 'inv' | 'players' | 'support' | 'promo' | 'settings' | 'profile' | 'estate' | 'all' | 'tasks' | 'ach' | 'danger';
const TITLES: Record<Scr, string> = { admin: '🛡️ Администрирование', courier: '📦 Курьер Доставка', rules: '📜 Правила игры', store: 'LosSt — магазин приложений', tg: 'Телеграм', gallery: 'Галерея', vzhuh: 'Вжух Самокаты', food: 'Вкусно Доставка', coffee: 'Кофейня «Зерно»', pizza: 'Пиццерия «Сыр»', pharm: 'Аптека 24', limited: 'LIMITED Drop', quest: 'Сюжет', home: '', map: 'Карта и GPS', taxi: 'Такси', homes: 'Недвижимость', cars: 'Мой транспорт', bazaar: 'Автобазар', jobs: 'Работа', biz: 'Бизнес', bank: 'Банк', inv: 'Инвентарь', players: 'Игроки онлайн', support: 'Поддержка', promo: 'Промокод', settings: 'Настройки', profile: 'Профиль', estate: 'Имущество', all: 'Все сервисы', tasks: 'Задания дня', ach: 'Достижения', danger: '⚠️ Опасная зона' };
interface P { g: Game; go: (s: Scr) => void; close: () => void }

export function Tablet({ g, close, initial, embedded = false }: { g: Game; close: () => void; initial?: string; embedded?: boolean }) {
  const [scr, setScr] = useState<Scr>((initial as Scr) in TITLES ? (initial as Scr) : 'home');
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 700); return () => clearInterval(t); }, []);
  const s = g.getState();
  const hh = Math.floor(s.gameTime / 60), mm = Math.floor(s.gameTime % 60);
  const go = (x: Scr) => {
    // A bank operation freezes the simulation and save queue. Do not let
    // another tablet screen spend cash or mutate inventory before it settles.
    if (g.bankBusy) { g.toast('Дождитесь подтверждения банка'); return; }
    g.sound.click(); setScr(x);
  };
  return (
    <div className={embedded ? 'tb-back tb-embedded' : 'tb-back'} onPointerDown={(e) => { e.stopPropagation(); if (!embedded && e.target === e.currentTarget) close(); }}>
      <div className="tb tb2">
        <div className="tb2-bar">
          <span className="tb2-clock">{String(hh).padStart(2, '0')}:{String(mm).padStart(2, '0')}</span>
          <span className="tb2-dots"><i className="sig" /><i className="net" />{g.online ? <>{s.nick ?? ''}</> : 'Соло'}</span>
          <span className="tb2-right"><b>{$(s.money)}</b><i className="bat"><em /></i></span>
        </div>
        <div className="tb-screen">
          {scr !== 'home' && <div className="tb2-head"><button className="tb2-back" onClick={() => go('home')} aria-label="Домой">‹</button><h3>{TITLES[scr]}</h3><button className="tb2-close" onClick={close} aria-label="Закрыть">✕</button></div>}
          {scr === 'home' && <Home g={g} go={go} close={close} />}
          {scr === 'map' && <MapCanvas g={g} mode="waypoint" height="min(52vh, 420px)" />}
          {scr === 'taxi' && <Taxi g={g} go={go} close={close} />}
          {scr === 'homes' && <Homes g={g} go={go} close={close} />}
          {scr === 'cars' && <Cars g={g} go={go} close={close} />}
          {scr === 'bazaar' && <Bazaar g={g} go={go} close={close} />}
          {scr === 'jobs' && <Jobs g={g} go={go} close={close} />}
          {scr === 'biz' && <Biz g={g} go={go} close={close} />}
          {scr === 'bank' && <BankPanel g={g} />}
          {scr === 'admin' && <GameAdminPanel g={g} />}
          {scr === 'inv' && <InventoryGrid g={g} />}
          {scr === 'quest' && <Quest g={g} go={go} close={close} />}
          {scr === 'store' && <Store g={g} go={go} close={close} />}
          {scr === 'tg' && <Telegram g={g} go={go} close={close} />}
          {scr === 'gallery' && <Gallery g={g} go={go} close={close} />}
          {scr === 'vzhuh' && <Vzhuh g={g} go={go} close={close} />}
          {scr === 'courier' && <CourierApp g={g} go={go} close={close} />}
          {scr === 'limited' && <Limited g={g} go={go} close={close} />}
          {(scr === 'food' || scr === 'coffee' || scr === 'pizza' || scr === 'pharm') && <Delivery g={g} app={scr} />}
          {scr === 'players' && <Players g={g} go={go} close={close} />}
          {scr === 'support' && <Support g={g} go={go} close={close} />}
          {scr === 'promo' && <Promo g={g} go={go} close={close} />}
          {scr === 'rules' && <div className="tb-pad"><h3>Правила Лос-Города</h3><p>1. Ссылки и @ в чате запрещены. Рекомендуемое наказание — мут на 30 минут.</p><p>2. Не рекламируйте сторонние сайты и контакты на щитах и в СМИ.</p><p>3. Не спамьте и не мешайте другим игрокам.</p><p>4. Не используйте ошибки игры для накрутки и кражи прогресса.</p><p>5. Не выдавайте себя за администратора и не просите чужие пароли.</p><p>Мат в обычном чате разрешён, но уважайте других игроков. Наказание выбирает администратор.</p></div>}
          {scr === 'settings' && <SettingsApp g={g} close={close} />}
          {scr === 'profile' && <Profile g={g} go={go} close={close} />}
          {scr === 'estate' && <Estate g={g} go={go} close={close} />}
          {scr === 'all' && <AllServices g={g} go={go} close={close} />}
          {scr === 'tasks' && <Daily g={g} />}
          {scr === 'ach' && <Ach g={g} />}
          {scr === 'danger' && <Danger g={g} go={go} close={close} />}
        </div>
        <button className="tb-home" onClick={() => (scr === 'home' ? close() : go('home'))} aria-label="Домой" />
      </div>
    </div>
  );
}

/** ежедневные задания дня */
function Daily({ g }: { g: Game }) {
  const list = g.dailyList();
  return (
    <div className="tb-pad">
      <p className="tb-note">Каждый день — четыре задания. Прогресс сбрасывается утром, награды забираются вручную.</p>
      {list.map((d) => (
        <div className={`tb-card ${d.claimed ? 'dim' : ''}`} key={d.id}>
          <div className="tb-card-row">
            <b>{d.icon} {d.name}</b>
            <span className="tb-money">${d.prize.toLocaleString('ru')}</span>
          </div>
          <div className="tb-bar"><i style={{ width: `${Math.min(100, (d.val / d.need) * 100)}%` }} /></div>
          <div className="tb-card-row">
            <small>{d.val} / {d.need}</small>
            {d.claimed ? <span className="tb-ok">получено</span> : <button className="ui-btn sm" disabled={!d.ready} onClick={() => g.claimDaily(d.id)}>{d.ready ? 'Забрать' : 'В процессе'}</button>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** достижения */
function Ach({ g }: { g: Game }) {
  const list = g.achList();
  const done = list.filter((a) => a.done).length;
  return (
    <div className="tb-pad">
      <div className="tb-hero-mini">🏆 Открыто {done} из {list.length}</div>
      {list.map((a) => (
        <div className={`tb-card ${a.done ? 'ok' : 'dim'}`} key={a.id}>
          <div className="tb-card-row"><b>{a.icon} {a.name}</b><span>{a.done ? '✅' : '🔒'}</span></div>
          <small>{a.desc}</small>
        </div>
      ))}
    </div>
  );
}

function App({ ico, label, color, on, badge }: { ico: string; label: string; color: string; on: () => void; badge?: string | number }) {
  return (
    <button className="tb-app" onClick={on}>
      <span className="ico" style={{ background: `linear-gradient(145deg, ${color}, ${color}bb)` }}>{ico}{badge !== undefined && badge !== 0 && badge !== '' ? <em>{badge}</em> : null}</span>
      <span className="lbl">{label}</span>
    </button>
  );
}

function Home({ g, go }: P) {
  const s = g.getState();
  const acc = s.kiosks.reduce((a, k) => a + k.acc, 0);
  const t = g.taxi;
  const unread = Object.values(s.unread ?? {}).reduce((x, y) => x + y, 0);
  const [q, setQ] = useState('');
  type Item = { ico: string; label: string; color: string; on: () => void; badge?: string | number };
  // быстрый док — четыре главных экрана всегда под рукой
  const dock: Item[] = [
    { ico: '🗺️', label: 'Карта', color: '#0ea5e9', on: () => go('map'), badge: g.destination ? '•' : undefined },
    { ico: '🚘', label: 'Гараж', color: '#3b82f6', on: () => go('cars'), badge: s.vehicles.length || undefined },
    { ico: '🏘️', label: 'Имущество', color: '#22c55e', on: () => go('estate'), badge: s.properties.length + s.vehicles.length + s.kiosks.length || undefined },
    { ico: '💼', label: 'Работы', color: '#8b5cf6', on: () => go('jobs'), badge: g.job ? '•' : undefined },
  ];
  const sections: { name: string; ico: string; items: Item[] }[] = [
    {
      name: 'Транспорт', ico: '🚗', items: [
        { ico: '🏷️', label: 'Автобазар', color: '#14b8a6', on: () => go('bazaar'), badge: s.listings?.length || undefined },
        { ico: '🚕', label: 'Такси', color: '#eab308', on: () => go('taxi'), badge: t ? '•' : undefined },
        { ico: '🛠️', label: 'Тюнинг', color: '#0ea5e9', on: () => (s.vehicles[0] ? g.openPanel({ type: 'tuning', uid: s.vehicles[0].uid }) : go('cars')) },
      ],
    },
    {
      name: 'Дом и деньги', ico: '🏠', items: [
        { ico: '🏠', label: 'Жильё', color: '#16a34a', on: () => go('homes'), badge: s.properties.length || undefined },
        { ico: '🏪', label: 'Бизнес', color: '#0d9488', on: () => go('biz'), badge: acc ? $(acc) : undefined },
        { ico: '🏦', label: 'Банк', color: '#b45309', on: () => go('bank') },
        { ico: '🛍️', label: 'Магазин', color: '#7c5cff', on: () => go('store') },
        { ico: '🎒', label: 'Инвентарь', color: '#78716c', on: () => go('inv') },
        { ico: '💎', label: 'LIMITED', color: '#a855f7', on: () => go('limited') },
      ],
    },
    {
      name: 'Город', ico: '🏙️', items: [
        { ico: '📜', label: 'Сюжет', color: '#a16207', on: () => go('quest'), badge: s.quest && !s.quest.done ? '!' : undefined },
        { ico: '💃', label: 'Анимации', color: '#c026d3', on: () => g.openPanel({ type: 'emotes' }) },
        { ico: '📷', label: 'Камера', color: '#0f172a', on: () => g.startCamera('rear') },
        { ico: '🖼️', label: 'Галерея', color: '#0369a1', on: () => go('gallery') },
        { ico: '🪪', label: 'Профиль', color: '#0f766e', on: () => go('profile') },
        { ico: '📋', label: 'Задания', color: '#22c55e', on: () => go('tasks'), badge: g.dailyList().filter((d) => d.ready).length || undefined },
        { ico: '🏆', label: 'Достижения', color: '#eab308', on: () => go('ach'), badge: g.achList().filter((a) => a.done).length || undefined },
        ...(g.online ? [{ ico: '👥', label: 'Игроки', color: '#06b6d4', on: () => go('players'), badge: g.net?.players.size } as Item] : []),
      ],
    },
    {
      name: 'Приложения', ico: '🧩', items: [
        ...APPS.filter((a) => g.hasApp(a.id)).map((a) => ({ ico: a.icon, label: a.short, color: a.color, on: () => go(a.id as Scr), badge: a.id === 'tg' ? unread || undefined : undefined })),
        { ico: '🎁', label: 'Промокод', color: '#ec4899', on: () => go('promo') },
        { ico: '📰', label: 'СМИ · реклама', color: '#0ea5e9', on: () => { close(); g.openPanel({ type: 'ads' }); } },
        { ico: '🛟', label: 'Поддержка', color: '#f43f5e', on: () => go('support') },
        { ico: '🌐', label: g.online ? 'Выйти' : 'Онлайн', color: g.online ? '#dc2626' : '#16a34a', on: () => (g.online ? g.leaveOnline() : g.openPanel({ type: 'onlineJoin' })) },
      ],
    },
    {
      name: 'Система', ico: '⚙️', items: [
        ...(g.online && g.net?.sessionReady && g.net.gameAdmin ? [{ ico: '🛡️', label: 'Админка', color: '#be123c', on: () => go('admin') } as Item] : []),
        { ico: '📜', label: 'Правила игры', color: '#0f766e', on: () => go('rules') },
        { ico: '⚙️', label: 'Настройки', color: '#64748b', on: () => go('settings') },
        { ico: '🧩', label: 'Все сервисы', color: '#8b5cf6', on: () => go('all') },
        { ico: '☠️', label: 'Опасно', color: '#7f1d1d', on: () => go('danger') },
      ],
    },
  ];
  const ql = q.trim().toLowerCase();
  const match = (a: Item) => !ql || a.label.toLowerCase().includes(ql);
  return (
    <>
      {/* профиль-карточка */}
      <div className="tb2-hero">
        <div className="tb2-hero-top">
          <div className="tb2-ava">{s.look.gender === 'f' ? '👩' : '👨'}</div>
          <div className="tb2-id">
            <b>{s.nick || 'Игрок'}</b>
            <small>{g.locationName()} · {g.online ? (g.net?.status === 'online' ? 'в сети' : 'подключение…') : 'соло'}</small>
          </div>
          <div className="tb2-bal"><b>{$(s.money)}</b><small>на счету</small></div>
        </div>
        <div className="tb2-vitals">
          <span className="hp"><i style={{ width: `${s.health}%` }} /><em>❤ {Math.round(s.health)}</em></span>
          <span className="fd"><i style={{ width: `${s.food}%` }} /><em>🍗 {Math.round(s.food)}</em></span>
          <span className="wt"><i style={{ width: `${s.water}%` }} /><em>💧 {Math.round(s.water)}</em></span>
          <span className="en"><i style={{ width: `${s.energy}%` }} /><em>⚡ {Math.round(s.energy)}</em></span>
          {s.wanted > 0 && <span className="tb2-wanted">★ {s.wanted}</span>}
        </div>
      </div>

      {/* поиск по приложениям */}
      <div className="tb2-search">
        <span>🔎</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по планшету: карта, банк, гараж…" />
        {q && <button onClick={() => setQ('')} aria-label="Очистить">✕</button>}
      </div>

      {!ql && <div className="tb2-dock">{dock.map((a) => <App key={a.label} {...a} />)}</div>}

      {sections.map((sec) => {
        const items = sec.items.filter(match);
        if (!items.length) return null;
        return (
          <div key={sec.name} className="tb2-section">
            <div className="tb2-sec-title"><span>{sec.ico}</span>{sec.name}<em>{items.length}</em></div>
            <div className="tb-grid">{items.map((a) => <App key={a.label} {...a} />)}</div>
          </div>
        );
      })}
      {ql && !sections.some((sec) => sec.items.some(match)) && <p className="tb-note">Ничего не нашлось — попробуйте «гараж», «банк» или «карта».</p>}
    </>
  );
}

/** Настройки внутри планшета: категории, всё по полочкам */
function SettingsApp({ g, close }: { g: Game; close: () => void }) {
  const [s, setS] = useState<Settings>({ ...g.settings });
  const [tab, setTab] = useState<'graph' | 'control' | 'sound' | 'game'>('graph');
  // пресет качества меняет несколько полей сразу — подтягиваем их в UI
  useEffect(() => { setS({ ...g.settings }); }, [g.settings]);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => { const n = { ...s, [k]: v }; setS(n); g.setSettings(n); };
  const Seg = <K extends keyof Settings>({ k, opts }: { k: K; opts: [Settings[K], string][] }) => (
    <div className="lg-seg">{opts.map(([v, l]) => <button key={String(v)} className={s[k] === v ? 'on' : ''} onClick={() => set(k, v)}>{l}</button>)}</div>
  );
  const Range = ({ k, min, max, step, fmt }: { k: keyof Settings; min: number; max: number; step: number; fmt: (v: number) => string }) => (
    <div className="lg-range"><input type="range" min={min} max={max} step={step} value={s[k] as number} onChange={(e) => set(k, parseFloat(e.target.value) as never)} /><span>{fmt(s[k] as number)}</span></div>
  );
  const tabs: { id: 'graph' | 'control' | 'sound' | 'game'; name: string; icon: string }[] = [
    { id: 'graph', name: 'Графика', icon: '🖼' }, { id: 'control', name: 'Управление', icon: '🎮' },
    { id: 'sound', name: 'Звук', icon: '🔊' }, { id: 'game', name: 'Игра', icon: '🌍' },
  ];
  return (
    <div className="tb-app-screen">
      <div className="tb-tabs">{tabs.map((t) => <button key={t.id} className={`tb-tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}><span>{t.icon}</span>{t.name}</button>)}</div>
      {tab === 'graph' && <div className="lg-settings">
        <label>Качество графики</label><Seg k="quality" opts={[['low', 'Низкое'], ['medium', 'Среднее'], ['high', 'Высокое'], ['ultra', 'Ультра ПК']]} />
        <label>Дальность прорисовки</label><Range k="drawDistance" min={160} max={700} step={20} fmt={(v) => v + ' м'} />
        <label>Масштаб рендера</label><Range k="renderScale" min={0.5} max={1} step={0.05} fmt={(v) => Math.round(v * 100) + '%'} />
        <label>Тени</label><Seg k="shadows" opts={[[true, 'Вкл'], [false, 'Выкл']]} />
        <label>Эффекты</label><Seg k="effects" opts={[[true, 'Вкл'], [false, 'Выкл']]} />
        <label>Авто-качество</label><Seg k="autoQuality" opts={[[true, 'Вкл'], [false, 'Выкл']]} />
      </div>}
      {tab === 'control' && <div className="lg-settings">
        <label>Режим управления</label><Seg k="control" opts={[['auto', '🤖 Авто (по устройству)'], ['pc', '🖥 ПК'], ['mobile', '📱 Телефон']]} />
        <label>Движение на телефоне</label><Seg k="moveStyle" opts={[['joy', '🕹 Джойстик'], ['pad', '✛ Кнопки-стрелки']]} />
        <label>Коробка передач</label><Seg k="transmission" opts={[['auto', 'Автомат'], ['manual', 'Механика']]} />
        <label>Чувствительность камеры</label><Range k="sensitivity" min={0.3} max={2.5} step={0.1} fmt={(v) => v.toFixed(1)} />
        <label>Масштаб мини-карты</label><Range k="minimapZoom" min={0.5} max={3} step={0.1} fmt={(v) => v.toFixed(1) + '×'} />
        <label>Вращение мини-карты</label><Seg k="minimapRotate" opts={[[true, 'По камере'], [false, 'Север вверху']]} />
        <p className="tb-note">V — вид от первого лица · Пробел+руль — дрифт · H — фары</p>
      </div>}
      {tab === 'sound' && <div className="lg-settings">
        <label>Громкость</label><Range k="volume" min={0} max={1} step={0.05} fmt={(v) => Math.round(v * 100) + '%'} />
        <label>Голос игроков рядом</label><Seg k="voiceEnabled" opts={[[true, 'Включён'], [false, 'Выключен']]} />
        <label>Громкость голосового чата</label><Range k="voiceVolume" min={0} max={1} step={0.05} fmt={(v) => Math.round(v * 100) + '%'} />
        <MicrophonePermission />
        <p className="tb-note">Пешком: O — начать и закончить разговор. В машине O — аварийка; используйте кнопку микрофона.</p>
        <label>Звук</label><Seg k="muted" opts={[[false, 'Включён'], [true, 'Выключен']]} />
      </div>}
      {tab === 'game' && <div className="lg-settings">
        <label>Плотность трафика</label><Range k="traffic" min={0} max={1} step={0.05} fmt={(v) => Math.round(v * 100) + '%'} />
        <label>Количество пешеходов</label><Range k="peds" min={0} max={1} step={0.05} fmt={(v) => Math.round(v * 100) + '%'} />
      </div>}
      <div className="flex gap-2 mt-3">
        <button className="ui-btn ghost" onClick={() => { const d = defaultSettings(); setS(d); g.setSettings(d); }}>Сбросить</button>
        <button className="ui-btn main" onClick={close}>Готово</button>
      </div>
    </div>
  );
}

/** Профиль игрока */
function Profile({ g, go }: P) {
  const s = g.getState();
  const mins = Math.round(s.playTime / 60);
  const owns = s.vehicles.length, homes = s.properties.length;
  return (
    <div className="tb-app-screen">
      <div className="tb-profile">
        <div className="tb-avatar">{s.look.gender === 'f' ? '👩' : '👨'}</div>
        <div>
          <b>{s.nick || 'Игрок'}</b>
          <small>{s.look.gender === 'f' ? 'женский' : 'мужской'} · {g.online ? 'онлайн' : 'соло'} · в игре {mins} мин</small>
        </div>
      </div>
      <div className="tb-widget">
        <div><small>Баланс</small><b>{$(s.money)}</b></div>
        <div><small>Транспорт</small><b>{owns}</b></div>
        <div><small>Жильё</small><b>{homes}</b></div>
        <div><small>Розыск</small><b className={s.wanted ? 'stars' : ''}>{s.wanted ? '★'.repeat(s.wanted) : '—'}</b></div>
      </div>
      <div className="tb-list">
        <NicknamePanel g={g} />
        <button className="tb-card" onClick={() => go('cars')}>🚘 <div><b>Гараж</b><small>транспорт, номера, тюнинг</small></div></button>
        <button className="tb-card" onClick={() => go('homes')}>🏠 <div><b>Недвижимость</b><small>{homes ? `куплено объектов: ${homes}` : 'пока ничего не куплено'}</small></div></button>
        <button className="tb-card" onClick={() => go('bank')}>🏦 <div><b>Банк</b><small>доход бизнесов и сбережения</small></div></button>
        <button className="tb-card" onClick={() => go('settings')}>⚙️ <div><b>Настройки</b><small>графика, управление, звук</small></div></button>
      </div>
    </div>
  );
}

function Quest({ g }: P) {
  const s = g.getState(); const q = s.quest;
  const steps = QUEST_STEPS;
  return (
    <div className="tb-list">
      <div className="tb-card big">📜 <div><b>«Новичок в Лос-Городе»</b><small>{q?.done ? 'Пройдено ✔ Награда получена' : 'Награда: $3000 и пистолет · ~5 минут'}</small></div></div>
      {steps.map((t, i) => <div key={i} className="tb-card">{q?.done || (q && q.step > i) ? '✅' : q?.step === i ? '▶️' : '⬜'} <div className="grow"><b>{t}</b></div></div>)}
      {q && !q.done && <button className="ui-btn ghost" onClick={() => g.skipQuest()}>Пропустить сюжет</button>}
    </div>
  );
}
function Taxi({ g, close }: P) {
  const t = g.taxi;
  const stage: Record<string, string> = { coming: 'едет к вам', waiting: 'ждёт вас', riding: 'в пути', arrived: 'прибыло', leaving: 'уезжает' };
  return (
    <div className="tb-list">
      <div className="tb-card big">🚕 <div><b>{t ? `Такси ${stage[t.stage] ?? ''}` : 'Нет активного заказа'}</b><small>{t ? `Пройдено ${(t.dist / 1000).toFixed(1)} км · тариф $5 + $12/км` : 'Машина приедет к вам, затем выберите точку на карте'}</small></div></div>
      {!t && <button className="ui-btn main" onClick={() => { g.callTaxi(); close(); }}>Вызвать такси</button>}
      {t && <button className="ui-btn danger" onClick={() => g.cancelTaxi()}>Отменить заказ</button>}
      {g.online && <p className="tb-note">В онлайне можно сесть в такси к другому игроку (F у его машины) — оплата водителю списывается при выходе. Такси можно купить в автосалоне.</p>}
    </div>
  );
}

function Homes({ g, close }: P) {
  const s = g.getState();
  const findFree = () => {
    const p = g.playerWorldPos();
    const free = g.L.buildings.filter((b) => (b.kind === 'vhouse' || b.kind === 'house') && b.forSale && !s.properties.includes(`${b.id}:0`) && !g.takenBy(`${b.id}:0`));
    free.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    if (free[0]) { g.destination = { x: free[0].door.x, z: free[0].door.z }; g.toast(`Свободный дом: $${free[0].price?.toLocaleString('ru')} — маршрут проложен`); close(); }
  };
  return (
    <div className="tb-list">
      {s.properties.map((id) => {
        const locked = g.isLocked(id); const home = s.spawnHome === id || (!s.spawnHome && s.properties[0] === id);
        return (
          <div className="tb-card col" key={id}>
            <div className="row">🏠 <div className="grow"><b>{g.propertyName(id)}</b><small>{locked ? '🔒 заперто — гости не войдут' : '🔓 открыто — игроки могут зайти в гости'}{home ? ' · ⭐ точка появления' : ''}</small></div></div>
            <div className="btns">
              <button className="ui-btn sm" onClick={() => g.toggleLock(id)}>{locked ? '🔓 Открыть' : '🔒 Запереть'}</button>
              {g.L.buildings[Number(id.split(':')[0])]?.kind === 'vhouse' && <button className="ui-btn sm" onClick={() => g.toggleBathLock(Number(id.split(':')[0]))}>{g.isLocked(`bath:${id.split(':')[0]}`) ? '🔓 Открыть баню' : '🔒 Запереть баню'}</button>}
              {!home && <button className="ui-btn sm" onClick={() => g.setSpawnHome(id)}>⭐ Появляться здесь</button>}
              <button className="ui-btn sm" onClick={() => { g.gotoProperty(id); close(); }}>📍 Маршрут</button>
            </div>
          </div>
        );
      })}
      {!s.properties.length && <p className="tb-empty">У вас пока нет жилья. На карте зелёные домики — свободные, красные — уже купленные.</p>}
      <button className="ui-btn main" onClick={findFree}>🔎 Найти ближайший свободный дом</button>
      <p className="tb-note">Квартиры продаются в подъездах многоэтажек. У своей двери нажмите E и выберите действие с замком.</p>
    </div>
  );
}

function Cars({ g, close }: P) {
  const s = g.getState();
  return (
    <div className="tb-list">
      {s.vehicles.map((o) => {
        const l = g.listingOfUid(o.uid);
        return (
          <div className="tb-card col" key={o.uid}>
            <div className="row"><span className="sw" style={{ background: o.tuning.paint ?? o.color }} /><div className="grow"><b>{VEHICLES[o.type].name}</b><small>{o.year} г. · {Math.round(o.condition * 100)}% · ⛽ {Math.round(o.fuel)}% · {Math.round(o.mileage / 1000)} км{l ? ` · 🏷 продаётся за ${$(l.price)}` : ''}</small></div></div>
            <div className="btns">
              {!l && <button className="ui-btn sm" onClick={() => { g.deliverCar(o.uid); close(); }}>Доставить ($150)</button>}
              {l && <button className="ui-btn sm" onClick={() => g.unlist(o.uid)}>Снять с продажи</button>}
              <button className="ui-btn sm" onClick={() => { const text = g.vehicleDocument(o.uid); if (text) g.openPanel({ type: 'info', title: '📄 ПТС', text }); }}>📄 ПТС</button>
              <button className="ui-btn sm" onClick={() => { const v = g.ownedVehicleNear(o.uid); if (v) { g.destination = { x: v.x, z: v.z }; g.toast('Маршрут к машине проложен'); close(); } }}>📍 Найти</button>
            </div>
          </div>
        );
      })}
      {!s.vehicles.length && <p className="tb-empty">Нет транспорта. Автосалоны и механики — на Главном шоссе, б/у машины — на автобазаре. Машину можно и угнать (F у чужой машины).</p>}
    </div>
  );
}

function Bazaar({ g, close }: P) {
  const s = g.getState();
  const others: { name: string; slot: number; type: string; price: number; year: number; cond: number; color: string }[] = [];
  if (g.net) for (const r of g.remotes.values()) for (const l of g.net.players.get(r.id)?.st?.ls ?? []) others.push({ name: r.name, ...l });
  const goSlot = (slot: number) => { const sl = g.L.bazaarSlots[slot]; if (sl) { g.destination = { x: sl.x, z: sl.z }; g.toast(`Маршрут к месту ${slot + 1} проложен`); close(); } };
  return (
    <div className="tb-list">
      <h4 className="tb-h">Мои объявления</h4>
      {(s.listings ?? []).map((l) => { const o = s.vehicles.find((x) => x.uid === l.uid); return o ? <div className="tb-card" key={l.uid}>🏷 <div className="grow"><b>{VEHICLES[o.type].name}</b><small>место {l.slot + 1} · {$(l.price)} · висит {Math.round((Date.now() - l.t) / 60000)} мин</small></div><button className="ui-btn sm" onClick={() => g.unlist(l.uid)}>Снять</button></div> : null; })}
      {!(s.listings ?? []).length && <p className="tb-empty">Нет объявлений. Заезжайте своей машиной на размеченное место продажи на автобазаре и нажмите E.</p>}
      {g.online && <><h4 className="tb-h">Продают игроки</h4>
        {others.map((o, i) => <div className="tb-card" key={i}><span className="sw" style={{ background: o.color }} /><div className="grow"><b>{VEHICLES[o.type]?.name ?? o.type}</b><small>{o.name} · {o.year} г. · {Math.round(o.cond * 100)}% · место {o.slot + 1}</small></div><b className="price">{$(o.price)}</b><button className="ui-btn sm" onClick={() => goSlot(o.slot)}>📍</button></div>)}
        {!others.length && <p className="tb-empty">Сейчас никто из игроков не продаёт машины.</p>}</>}
      <h4 className="tb-h">Продавцы-NPC</h4>
      <button className="tb-card" onClick={() => g.openPanel({ type: 'market' })}>🚙 <div className="grow"><b>Б/у машины от продавцов</b><small>год, пробег, состояние · обновление каждые 10 минут</small></div></button>
      <div className="btns"><button className="ui-btn sm" onClick={() => goSlot(0)}>📍 Автобазар (запад)</button><button className="ui-btn sm" onClick={() => goSlot(4)}>📍 Автобазар (восток)</button></div>
    </div>
  );
}

function Jobs({ g, go, close }: P) {
  return (
    <div className="tb-list">
      {g.job && <div className="tb-card">💼 <div className="grow"><b>Активная работа</b></div><button className="ui-btn sm danger" onClick={() => g.quitJob()}>Завершить</button></div>}
      <button className="tb-card" onClick={() => { if (g.getState().courier && g.hasApp('courier')) go('courier'); else { g.startCourier(); close(); } }}>📦 <div><b>Курьер</b><small>{g.getState().courier ? 'заказы в приложении «Курьер Доставка»' : 'собеседование в бизнес-центре · форма и сумка'}</small></div></button>
      <button className="tb-card" onClick={() => { const b = g.L.buildings.find((x) => x.kind === 'office'); if (b) { g.destination = { x: b.door.x, z: b.door.z }; g.toast('Маршрут к бизнес-центру «ЛосТех» проложен'); close(); } }}>💻 <div><b>Офис «ЛосТех»</b><small>работа за компьютером: $45 за задачу + зарплата · {g.getState().officeJob ? 'вы приняты' : 'устройство в отделе кадров'}</small></div></button>
      <button className="tb-card" onClick={() => { g.destination = { ...g.L.depot.office }; g.toast('Маршрут к логистическому терминалу проложен'); close(); }}>🚚 <div><b>Дальнобойщик</b><small>грузы по городу и деревням · $300–1500 за рейс</small></div></button>
      <button className="tb-card" onClick={() => { g.destination = { ...g.L.industrial.office }; g.toast('Маршрут к проходной завода проложен'); close(); }}>🏭 <div><b>Завод</b><small>грузчик: $120 за рейс + бонус</small></div></button>
      <button className="tb-card" onClick={() => { g.destination = { x: g.L.farm.combineSpawn.x, z: g.L.farm.combineSpawn.z }; g.toast('Маршрут к комбайну проложен'); close(); }}>🌾 <div><b>Комбайн</b><small>$5 за участок поля</small></div></button>
      <div className="tb-card">🛒 <div><b>Смена в магазине</b><small>R у кассы любого магазина</small></div></div>
      <div className="tb-card">🚕 <div><b>Таксист</b><small>купите такси в автосалоне — игроки-пассажиры платят за поездку</small></div></div>
    </div>
  );
}

function Biz({ g }: P) {
  const s = g.getState();
  return (
    <div className="tb-list">
      {s.kiosks.map((k) => { const kt = KIOSK_TYPES[g.L.kiosks[k.id].type]; return <div className="tb-card" key={k.id}>🏪 <div className="grow"><b>{kt.name}</b><small>{$(KIOSK_HOURLY_INCOME)} в час</small></div><b className="price">{$(k.acc)}</b></div>; })}
      {!s.kiosks.length && <p className="tb-empty">Бизнесов нет. Ларьки стоят в парках и на набережной.</p>}
      {s.kiosks.length > 0 && <button className="ui-btn main" onClick={() => g.collectKiosks()}>Забрать весь доход</button>}
    </div>
  );
}

function Inv({ g }: P) {
  const [, f] = useState(0); const r = () => f((x) => x + 1);
  const s = g.getState(); const fridge = g.homeFridge();
  const inv = Object.entries(s.inventory).filter(([id]) => ITEMS[id]);
  return (
    <div className="tb-list">
      {Object.entries(s.ammoBy ?? {}).filter(([, n]) => n > 0).map(([k, n]) => <div className="tb-card" key={k}>📦 <div className="grow"><b>Патроны {AMMO_NAMES[k] ?? k}</b><small>в запасе {n}</small></div></div>)}
      {inv.map(([id, n]) => { const it = ITEMS[id]; return (
        <div className="tb-card" key={id}><span className="emo">{it.icon}</span><div className="grow"><b>{it.name} ×{n}</b><small>{[it.food && `🍗+${it.food}`, it.drink && `💧${it.drink}`, it.energy && `⚡+${it.energy}`, it.health && `❤${it.health}`].filter(Boolean).join(' ')}</small></div>
          <button className="ui-btn sm" onClick={() => { g.useItem(id); r(); }}>{it.weapon ? 'Взять' : it.smoke ? 'Курить' : 'Исп.'}</button>
          {fridge && it.fridge && <button className="ui-btn sm" onClick={() => { g.toFridge(id); r(); }}>→❄</button>}
          <button className="ui-btn sm ghost" onClick={() => { g.dropItem(id); r(); }}>🗑</button>
        </div>); })}
      {!inv.length && <p className="tb-empty">Инвентарь пуст</p>}
      {fridge && <><h4 className="tb-h">❄ Холодильник</h4>
        {Object.entries(fridge).map(([id, n]) => { const it = ITEMS[id]; return <div className="tb-card" key={id}><span className="emo">{it.icon}</span><b className="grow">{it.name} ×{n}</b><button className="ui-btn sm" onClick={() => { g.useItem(id, true); r(); }}>Съесть</button><button className="ui-btn sm" onClick={() => { g.fromFridge(id); r(); }}>Взять</button></div>; })}
        {!Object.keys(fridge).length && <p className="tb-empty">Холодильник пуст</p>}</>}
    </div>
  );
}

function Players({ g, close }: P) {
  const net = g.net;
  if (!net) return <p className="tb-empty">Вы не в онлайне</p>;
  return (
    <div className="tb-list">
      {[...net.players.values()].map((p) => {
        const r = g.remotes.get(p.id);
        return (
          <div className="tb-card" key={p.id}><span className="dot" style={{ background: p.color }} /><div className="grow"><b>{p.nick ?? p.name}{p.id === net.id ? ' (вы)' : ''}</b><small>{p.st?.hp !== undefined ? `❤ ${p.st.hp}` : ''}{p.st?.v ? ` · 🚗 ${VEHICLES[p.st.v]?.name ?? ''}` : ''}{p.st?.tx ? ' · 🚕 таксует' : ''}{p.st?.i ? ' · в помещении' : ''}</small></div>
            {p.id !== net.id && <button className="ui-btn sm" onClick={() => { const w = r && !r.ikey ? r : { x: p.x, z: p.y }; g.destination = { x: w.x, z: w.z }; g.toast(`Маршрут к ${p.nick ?? p.name} проложен`); close(); }}>📍</button>}
          </div>
        );
      })}
      {!net.players.size && <p className="tb-empty">{net.status === 'online' ? 'Никого нет' : 'Подключение к серверу…'}</p>}
      <p className="tb-note">Чат — окно слева на экране: клавиша Enter. Радио в машине — T.</p>
    </div>
  );
}

const CATS = ['Баг / ошибка', 'Жалоба на игрока', 'Потерян прогресс', 'Оплата / промокод', 'Предложение', 'Другое'];
function Support({ g }: P) {
  const [cat, setCat] = useState(CATS[0]);
  const [text, setText] = useState('');
  const [contact, setContact] = useState('');
  const [st, setSt] = useState<{ busy: boolean; msg: string; ok?: boolean }>({ busy: false, msg: '' });
  const send = async () => {
    if (text.trim().length < 10) { setSt({ busy: false, msg: 'Опишите суть жалобы подробнее (минимум 10 символов)', ok: false }); return; }
    setSt({ busy: true, msg: 'Отправка…' });
    try { const r = await g.sendSupport(cat, text.trim(), contact.trim()); setSt({ busy: false, ok: true, msg: `✅ Обращение отправлено в Telegram (${r.sent} получ.${r.failed ? `, не доставлено ${r.failed}` : ''}). Спасибо!` }); setText(''); }
    catch (e) { setSt({ busy: false, ok: false, msg: '❌ ' + (e instanceof Error ? e.message : 'Ошибка сети') }); }
  };
  const stop = (e: React.KeyboardEvent) => e.stopPropagation();
  return (
    <div className="tb-list">
      <label className="tb-lbl">Тема</label>
      <div className="chips">{CATS.map((c) => <button key={c} className={`ui-chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>
      <label className="tb-lbl">Суть жалобы *</label>
      <textarea className="ui-input area" value={text} maxLength={1500} onKeyDown={stop} onChange={(e) => setText(e.target.value)} placeholder="Что случилось? Где и когда? Ник нарушителя, если это жалоба на игрока…" />
      <small className="tb-count">{text.length}/1500</small>
      <label className="tb-lbl">Как с вами связаться (необязательно)</label>
      <input className="ui-input" value={contact} maxLength={80} onKeyDown={stop} onChange={(e) => setContact(e.target.value)} placeholder="@telegram или e-mail" />
      <button className="ui-btn main" disabled={st.busy} onClick={send}>{st.busy ? 'Отправка…' : 'Отправить в поддержку'}</button>
      {st.msg && <p className={`tb-msg ${st.ok ? 'ok' : st.ok === false ? 'bad' : ''}`}>{st.msg}</p>}
    </div>
  );
}

function Promo({ g }: P) {
  const [code, setCode] = useState(''); const [msg, setMsg] = useState('');
  return (
    <div className="tb-list">
      <input className="ui-input code" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Код" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') setMsg(g.redeemPromo(code)); }} />
      <button className="ui-btn main" onClick={() => setMsg(g.redeemPromo(code))}>Активировать</button>
      {msg && <p className="tb-msg">{msg}</p>}
    </div>
  );
}

// ================= LosSt =================
const APPS = [
  { id: 'courier', short: 'Курьер', name: 'Курьер Доставка', icon: '📦', color: '#eab308', desc: 'Заказы для Яндоставки, Ракеты и Волны', size: '26 МБ' },
  { id: 'tg', short: 'Телеграм', name: 'Телеграм', icon: '✈️', color: '#229ED9', desc: 'Переписка с игроками и контактами', size: '48 МБ' },
  { id: 'vzhuh', short: 'Вжух', name: 'Вжух Самокаты', icon: '🛴', color: '#16a34a', desc: `Аренда электросамокатов · $${SCOOTER_RATE}/мин, станции на карте`, size: '22 МБ' },
  { id: 'food', short: 'Вкусно', name: 'Вкусно Доставка', icon: '🍔', color: '#f97316', desc: 'Бургеры и пицца с доставкой за 20 секунд', size: '31 МБ' },
  { id: 'coffee', short: 'Зерно', name: 'Кофейня «Зерно»', icon: '☕', color: '#78350f', desc: 'Кофе, чай и выпечка навынос', size: '12 МБ' },
  { id: 'pizza', short: 'Сыр', name: 'Пиццерия «Сыр»', icon: '🍕', color: '#dc2626', desc: 'Горячая пицца и напитки', size: '18 МБ' },
  { id: 'pharm', short: 'Аптека', name: 'Аптека 24', icon: '💊', color: '#10b981', desc: 'Аптечки, лекарства и витамины', size: '15 МБ' },
  { id: 'limited', short: 'LIMITED', name: 'LIMITED Drop', icon: '💎', color: '#a855f7', desc: 'Ушки, крылья ангела, футболка LG и другие вещи', size: '40 МБ' },
];
const MENUS: Record<string, { name: string; items: string[] }> = {
  food: { name: 'Вкусно Доставка', items: ['burger', 'shawarma', 'hotdog', 'sushi', 'pelmeni', 'pizza', 'donut', 'cola', 'lemonade', 'icecream', 'water'] },
  coffee: { name: 'Кофейня «Зерно»', items: ['coffee', 'tea', 'croissant', 'donut', 'cake', 'chocolate', 'juice', 'smoothie'] },
  pizza: { name: 'Пиццерия «Сыр»', items: ['pizza', 'hotdog', 'cola', 'kvass', 'juice', 'icecream'] },
  pharm: { name: 'Аптека 24', items: ['medkit', 'pills', 'vitamins', 'bandage', 'antiseptic', 'sunscreen', 'water'] },
};
function Store({ g, go }: P) {
  const [busy, setBusy] = useState<{ id: string; p: number } | null>(null);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setBusy((b) => { if (!b) return b; if (b.p >= 100) { g.installApp(b.id); g.toast(`✅ Установлено: ${APPS.find((a) => a.id === b.id)?.name}`); return null; } return { ...b, p: b.p + 10 }; }), 140);
    return () => clearInterval(t);
  }, [busy, g]);
  return (
    <div className="tb-list">
      <div className="store-hero"><b>LosSt</b><span>Лучшие приложения Лос-Города</span></div>
      {APPS.map((a) => { const inst = g.hasApp(a.id); const b = busy?.id === a.id ? busy : null; return (
        <div className="tb-card" key={a.id}>
          <span className="store-ico" style={{ background: a.color }}>{a.icon}</span>
          <div className="grow"><b>{a.name}</b><small>{a.desc} · {a.size}</small>{b && <div className="store-bar"><i style={{ width: b.p + '%' }} /></div>}</div>
          {inst ? <><button className="ui-btn sm" onClick={() => go(a.id as Scr)}>Открыть</button><button className="ui-btn sm ghost" onClick={() => g.removeApp(a.id)}>🗑</button></>
            : <button className="ui-btn sm main" disabled={!!busy} onClick={() => setBusy({ id: a.id, p: 0 })}>{b ? `${b.p}%` : 'Скачать'}</button>}
        </div>); })}
    </div>
  );
}
const NPC_CONTACTS: Record<string, { name: string; icon: string; num: string }> = {
  vasya: { name: 'Дядя Вася', icon: '🧔', num: '+0955341772' },
};
function Telegram({ g }: P) {
  const s = g.getState();
  const [, tick] = useState(0);
  const [peer, setPeer] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const online = g.net ? [...g.net.players.values()].filter((p) => p.id !== g.net!.id).map((p) => p.nick ?? p.name) : [];
  const custNames = s.contacts ?? {};
  const nameOf = (k: string) => NPC_CONTACTS[k]?.name ?? custNames[k] ?? k;
  const numOf = (k: string) => NPC_CONTACTS[k]?.num ?? '';
  // Hide retired built-in contacts even if an old save still contains chats.
  // The messages themselves are left intact in the player's save.
  const keys = [...new Set([...Object.keys(NPC_CONTACTS), ...online, ...Object.keys(custNames), ...Object.keys(s.dms ?? {})])].filter((k) => k !== 'mama' && k !== 'support');
  const qq = q.trim().toLowerCase().replace(/[\s\-()]/g, '');
  const found = qq ? keys.filter((k) => (nameOf(k).toLowerCase().includes(qq) || numOf(k).replace(/[\s\-()]/g, '').includes(qq) || k.toLowerCase().includes(qq))) : keys;
  const exactHit = qq && (found.length > 0 || /^\+?\d{4,}$/.test(qq));
  const msgs = peer ? s.dms?.[peer] ?? [] : [];
  useEffect(() => { if (peer && s.unread) delete s.unread[peer]; list.current?.scrollTo(0, 1e6); });
  const send = () => { if (peer && text.trim()) { g.sendDm(peer, text); setText(''); tick((x) => x + 1); } };
  const startByNumber = () => {
    const hit = found.find((k) => numOf(k).replace(/\D/g, '') === qq.replace(/\D/g, '')) ?? found[0] as string | undefined;
    if (hit) { setPeer(hit); return; }
    const key = qq.startsWith('+') ? qq : '+' + qq;   // новый контакт по номеру
    if (!custNames[key]) g.addContact(key, `Абонент ${key}`);
    setPeer(key); tick((x) => x + 1);
  };
  if (!peer) return (
    <div className="tb-list">
      {s.phoneNum
        ? <div className="tb-card big">📱 <div><small>Ваш номер</small><b>{g.formatPhone(s.phoneNum)}</b></div></div>
        : <button className="tb-card big" onClick={() => { g.buyPhone(); tick((x) => x + 1); }}>📶 <div className="grow"><b>Купить SIM-карту с номером</b><small>случайный номер +09… · $99 · нужен для СМС</small></div></button>}
      <input className="ui-input" value={q} placeholder="🔎 Поиск по имени или номеру (+09…)" onChange={(e) => setQ(e.target.value)} />
      <div className="tg-head">✈️ Чаты</div>
      {exactHit && qq && !found.some((k) => numOf(k).replace(/\D/g, '') === qq.replace(/\D/g, '')) &&
        <button className="tb-card main" onClick={startByNumber}>➕ <div className="grow"><b>Написать на {qq.startsWith('+') ? qq : '+' + qq}</b><small>новый чат по номеру</small></div></button>}
      {found.map((k) => { const c = NPC_CONTACTS[k]; const last = s.dms?.[k]?.at(-1); const un = s.unread?.[k] ?? 0; const on = online.includes(k); return (
        <button className="tb-card" key={k} onClick={() => setPeer(k)}><span className="tg-ava">{c?.icon ?? (on ? '🧑' : '👤')}</span><div className="grow"><b>{nameOf(k)}{on ? ' 🟢' : ''}</b><small>{numOf(k) ? g.formatPhone(numOf(k)) + ' · ' : ''}{last ? (last.me ? 'Вы: ' : '') + last.text : on ? 'в сети' : 'нет сообщений'}</small></div>{un > 0 && <em className="tg-un">{un}</em>}</button>); })}
      <p className="tb-note">СМС — $5 за сообщение, списывается со счёта. Игроки онлайн попадают в список сами; узнали чей-то номер — найдёте его поиском.</p>
    </div>
  );
  return (
    <div className="tg">
      <div className="tg-top"><button onClick={() => setPeer(null)}>‹</button><b>{nameOf(peer)}{numOf(peer) ? <small style={{ opacity: 0.7 }}> · {g.formatPhone(numOf(peer))}</small> : null}</b></div>
      <div className="tg-list" ref={list}>{msgs.map((m, i) => <div key={i} className={`tg-msg ${m.me ? 'me' : ''}`}>{m.text}<small>{new Date(m.t).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}</small></div>)}{!msgs.length && <p className="tb-empty">Напишите первое сообщение</p>}</div>
      <div className="tg-in"><input className="ui-input" value={text} maxLength={300} placeholder="Сообщение" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') send(); }} /><button className="ui-btn main" onClick={send}>➤</button></div>
    </div>
  );
}
function Gallery({ g }: P) {
  const [, f] = useState(0); const [view, setView] = useState<{ t: number; data: string; place: string } | null>(null);
  const photos = loadPhotos();
  if (view) return (
    <div className="tb-list">
      <img className="gal-big" src={view.data} alt="фото" />
      <small className="tb-note">{view.place} · {new Date(view.t).toLocaleString('ru')}</small>
      <div className="btns"><button className="ui-btn sm" onClick={() => setView(null)}>‹ Назад</button><a className="ui-btn sm main" href={view.data} download={`losgorod_${view.t}.jpg`}>⬇ Скачать</a><button className="ui-btn sm danger" onClick={() => { deletePhoto(view.t); setView(null); f((x) => x + 1); }}>Удалить</button></div>
    </div>
  );
  return (
    <div className="tb-list">
      <div className="btns"><button className="ui-btn sm main" onClick={() => g.startCamera('rear')}>📷 Камера</button><button className="ui-btn sm" onClick={() => g.startCamera('selfie')}>🤳 Селфи</button></div>
      <div className="gal">{photos.map((p) => <button key={p.t} onClick={() => setView(p)}><img src={p.data} alt="" /></button>)}</div>
      {!photos.length && <p className="tb-empty">Фото пока нет. Откройте камеру и нажмите ⭕ (или ЛКМ/пробел).</p>}
    </div>
  );
}
function Vzhuh({ g, close }: P) {
  const w = g.playerWorldPos();
  const docks = g.L.scooterDocks.map((d) => ({ d, dist: Math.hypot(d.x - w.x, d.z - w.z), free: g.vehicles.filter((v) => v.role === 'rental' && Math.hypot(v.x - d.x, v.z - d.z) < 4).length })).sort((a, b) => a.dist - b.dist);
  const mine = g.getState().vehicles.filter((o) => VEHICLES[o.type].body === 'scooter');
  return (
    <div className="tb-list">
      <div className="tb-card big">🛴 <div><b>Тариф: ${g.getState().courier?.wearing ? COURIER_SCOOTER_RATE : SCOOTER_RATE} в минуту</b><small>В форме курьера $3/мин; обычный тариф $9/мин. F — арендовать · X — трюк · F — завершить</small></div></div>
      <h4 className="tb-h">Ближайшие станции</h4>
      {docks.slice(0, 6).map(({ d, dist, free }, i) => <div className="tb-card" key={i}>📍 <div className="grow"><b>Станция · {Math.round(dist)} м</b><small>свободно: {free}</small></div><button className="ui-btn sm" onClick={() => { g.destination = { x: d.x, z: d.z }; g.toast('Маршрут к станции проложен'); close(); }}>Маршрут</button></div>)}
      <h4 className="tb-h">Свой самокат</h4>
      {mine.map((o) => <div className="tb-card" key={o.uid}>🛴 <div className="grow"><b>{VEHICLES[o.type].name}</b><small>до {Math.round(VEHICLES[o.type].maxSpeed * 3.6)} км/ч</small></div><button className="ui-btn sm" onClick={() => { g.deliverCar(o.uid); close(); }}>Доставить</button></div>)}
      <button className="ui-btn" onClick={() => { const b = g.L.buildings.filter((x) => x.kind === 'scootershop').sort((a, c) => Math.hypot(a.x - w.x, a.z - w.z) - Math.hypot(c.x - w.x, c.z - w.z))[0]; if (b) { g.destination = { x: b.door.x, z: b.door.z }; g.toast('Маршрут к «Вжух Store» проложен'); close(); } }}>🏬 Купить свой — «Вжух Store» (24 модели)</button>
    </div>
  );
}
function CourierApp({ g, go, close }: P) {
  const p=g.getState().courier;
  if (!g.hasApp('courier')) return <div className="tb-pad"><p>Сначала скачайте приложение в LosSt.</p><button className="ui-btn main" onClick={()=>go('store')}>В магазин приложений</button></div>;
  if (!p) return <div className="tb-pad"><h3>Работайте курьером</h3><p>Три компании: Яндоставка, Ракета Экспресс и Волна Доставка. Пройдите мини-собеседование в бизнес-центре, чтобы получить форму и сумку.</p><button className="ui-btn main" onClick={()=>{g.startCourier();close();}}>📍 К курьерской службе</button></div>;
  const company=COURIER_COMPANIES[p.company];
  return <div className="tb-list">
    <div className="tb-card big"><span className="courier-swatch" style={{background:company.color}} /><div className="grow"><b>{company.name}</b><small>{p.wearing ? 'На смене · форма и сумка надеты' : 'Не на смене · наденьте форму'} · доставлено {p.completed}</small></div></div>
    <p className="tb-note">В форме самокат стоит $3/мин. Заказы можно выполнять пешком или на своём транспорте.</p>
    <button className="ui-btn" onClick={()=>g.toggleCourierUniform()}>{p.wearing ? 'Снять форму и сумку' : 'Надеть форму и сумку'}</button>
    <button className="ui-btn main" disabled={!p.wearing || p.orders.length>=COURIER_CAPACITY} onClick={()=>g.takeCourierOrder()}>Получить заказ · {p.orders.length}/{COURIER_CAPACITY}</button>
    <h4 className="tb-h">Заказы и маршрут</h4>
    {!p.orders.length && <p className="tb-empty">Нет активных заказов. Нажмите «Получить заказ».</p>}
    {p.orders.map(o=>{const from=g.L.buildings[o.from],to=g.L.buildings[o.to]; return <div className="tb-card col" key={o.id}>
      <div><b>{o.stage==='pickup' ? '🛍 Забрать у продавца' : `🏠 Доставить в квартиру ${o.unit+1}`}</b> <span className="tb-money">${o.pay}</span><small>{from?.name ?? 'Магазин'} → {to?.name ?? 'Дом'} · подъезд, кв. {o.unit+1}</small></div>
      <div className="btns"><button className="ui-btn sm" onClick={()=>{g.selectCourierOrder(o.id);close();}}>{p.selected===o.id ? '📍 Показать маршрут' : '📍 Выбрать маршрут'}</button><button className="ui-btn sm danger" onClick={()=>g.cancelCourierOrder(o.id)}>Отменить</button></div>
    </div>;})}
    <p className="tb-note">Заберите заказ у продавца внутри магазина. У нужной двери в подъезде удерживайте E или кнопку действия.</p>
    {!p.orders.length && <button className="ui-btn sm danger" onClick={()=>g.quitCourier()}>Уволиться</button>}
  </div>;
}
function Delivery({ g, app }: { g: Game; app: string }) {
  const m = MENUS[app]; const [cart, setCart] = useState<string[]>([]);
  const total = cart.reduce((a, id) => a + ITEMS[id].price, 0) + (cart.length ? 5 : 0);
  return (
    <div className="tb-list">
      {m.items.map((id) => { const it = ITEMS[id]; const n = cart.filter((x) => x === id).length; return (
        <div className="tb-card" key={id}><span className="emo">{it.icon}</span><div className="grow"><b>{it.name}</b><small>{$(it.price)}</small></div>
          {n > 0 && <button className="ui-btn sm" onClick={() => { const i = cart.indexOf(id); setCart(cart.filter((_, k) => k !== i)); }}>−</button>}{n > 0 && <b>{n}</b>}<button className="ui-btn sm" onClick={() => setCart([...cart, id])}>+</button></div>); })}
      <button className="ui-btn main" disabled={!cart.length} onClick={() => { if (g.orderDelivery(m.name, cart)) setCart([]); }}>Заказать {cart.length ? `· ${$(total)} (доставка $5)` : ''}</button>
    </div>
  );
}
function Limited({ g }: P) {
  const s = g.getState(); const own = s.limited ?? [];
  const entries = LIMITED.map((d, i) => ({ d, i })).filter(({ d }) => d.id !== 'los_gorod_cap' || own.includes(d.id));
  return (
    <div className="tb-list limited-store">
      <div className="store-hero lim"><b>💎 LIMITED Drop</b><span>Особые вещи для твоего персонажа</span></div>
      <p className="tb-note">Новая коллекция — вверху. Другие дропы меняются каждые три часа.</p>
      {entries.map(({ d, i }) => { const has = own.includes(d.id); const av = limitedAvailable(i); const worn = limitedWorn(s.look, d); return (
        <div className={`tb-card limited-card ${!av && !has ? 'dim' : ''}`} key={d.id}>
          <span className="limited-icon">{d.icon}</span>
          <div className="grow"><b>{d.name}</b>{d.desc && <small>{d.desc}</small>}
            <small className="limited-status">{has ? (worn ? 'Надето' : 'В коллекции') : av ? 'Доступно сейчас' : 'В этом окне недоступно'}</small></div>
          {has ? <button className="ui-btn sm" onClick={() => g.applyLimited(d.id)}>{['acc', 'wings', 'shoes'].includes(d.kind) && worn ? 'Снять' : 'Надеть'}</button> : <button className="ui-btn sm main" disabled={!av} onClick={() => g.buyLimited(d.id)}>{$(d.price)}</button>}
        </div>); })}
      <p className="tb-note">Вещи сохраняются в коллекции. Волосы и одежду можно сменить в редакторе внешности.</p>
    </div>
  );
}


/** единый экран имущества: недвижимость, транспорт, бизнес, гаражи */
function Estate({ g, go }: P) {
  const s = g.getState();
  const [tab, setTab] = useState<'home' | 'car' | 'biz' | 'garage'>('home');
  const homeValue = (id: string) => { const [bi, u] = id.split(':').map(Number); const b = g.L.buildings[bi]; return b ? g.unitPrice(b, u) : 0; };
  const tabs: [typeof tab, string, number][] = [['home', '🏠 Жильё', s.properties.length], ['car', '🚘 Транспорт', s.vehicles.length], ['biz', '🏪 Бизнес', s.kiosks.length], ['garage', '🅿️ Гаражи', s.garages.length]];
  const total = s.properties.reduce((a, id) => a + homeValue(id), 0) + s.vehicles.reduce((a, o) => a + carValue(o.type, o.year, o.mileage, o.condition), 0) + s.kiosks.reduce((a, k) => a + KIOSK_TYPES[g.L.kiosks[k.id].type].price, 0);
  return (
    <div className="tb-app-screen">
      <div className="est-hero"><small>Стоимость имущества</small><b>{$(total)}</b><span>управление и продажа государству</span></div>
      <div className="tb-tabs est-tabs">{tabs.map(([k, n, c]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n} <em>{c}</em></button>)}</div>
      <div className="tb-list">
        {tab === 'home' && (s.properties.length ? s.properties.map((id, i) => {
          const [bi, u] = id.split(':').map(Number); const b = g.L.buildings[bi];
          return <div className="tb-card" key={id}>🏠<div className="grow"><b>{g.propertyName(id)}</b><small>{b?.village ?? 'Лос-Город'} · {$(homeValue(id))}{g.isLocked(id) ? ' · 🔒' : ' · 🔓'}</small></div>
            <button className="ui-btn sm" onClick={() => { g.toggleLock(id); g.saveGame(); g.toast('Замок переключён'); }}>{g.isLocked(id) ? 'Открыть' : 'Запереть'}</button>
            <button className="ui-btn sm danger" onClick={() => g.sellHome(String(i + 1))}>Продать</button></div>;
        }) : <p className="tb-empty">Жилья нет. Дома — в деревнях, квартиры — в центре города.</p>)}
        {tab === 'car' && (s.vehicles.length ? s.vehicles.map((o, i) => (
          <div className="tb-card" key={o.uid}>🚘<div className="grow"><b>{VEHICLES[o.type]?.name ?? o.type}</b><small>{$(carValue(o.type, o.year, o.mileage, o.condition))} · состояние {Math.round(o.condition * 100)}% · {Math.round(o.fuel)}%⛽</small></div>
            <button className="ui-btn sm" onClick={() => { g.deliverCar(o.uid); close(); }}>Доставить</button>
            <button className="ui-btn sm danger" onClick={() => g.sellCarCmd(String(i + 1))}>Продать</button></div>
        )) : <p className="tb-empty">Транспорта нет — автосалоны на шоссе и в городе.</p>)}
        {tab === 'biz' && (s.kiosks.length ? s.kiosks.map((k, i) => {
          const kt = KIOSK_TYPES[g.L.kiosks[k.id].type];
          return <div className="tb-card" key={k.id}>🏪<div className="grow"><b>{kt.name}</b><small>{$(KIOSK_HOURLY_INCOME)}/час · в кассе {$(k.acc)} · {k.closed ? 'закрыт' : 'открыт'}</small></div>
            <button className="ui-btn sm" onClick={() => runCommand(g, `/${k.closed ? 'bizopen' : 'bizclose'} ${i + 1}`)}>{k.closed ? 'Открыть' : 'Закрыть'}</button>
            <small>Передача игроку пока недоступна</small></div>;
        }) : <p className="tb-empty">Бизнеса нет. Ларьки — у парков и на набережной.</p>)}
        {tab === 'garage' && (s.garages.length ? s.garages.map((id) => {
          const gr = g.L.garages[id];
          return <div className="tb-card" key={id}>🅿️<div className="grow"><b>Гараж №{id + 1}</b><small>ворота открываются автоматически · {$(gr.price)}</small></div>
            <button className="ui-btn sm danger" onClick={() => g.sellGarage(id)}>Продать (60%)</button></div>;
        }) : <p className="tb-empty">Гаражей нет — они продаются в промзоне.</p>)}
      </div>
      <div className="btns"><button className="ui-btn sm ghost" onClick={() => go('homes')}>Купить жильё</button><button className="ui-btn sm ghost" onClick={() => go('cars')}>Автосалон</button><button className="ui-btn sm ghost" onClick={() => go('biz')}>Бизнес</button></div>
      <p className="tb-note">Те же действия доступны командами: /sellhouse, /sellcar, /sellbiz, /bizopen, /bizclose. Полный список — /help</p>
    </div>
  );
}

/** старое меню целиком — все вкладки/сервисы в одном месте */
function AllServices({ g, go }: P) {
  const items: { ico: string; label: string; color: string; on: () => void }[] = [
    { ico: '🏠', label: 'Жильё', color: '#22c55e', on: () => go('homes') },
    { ico: '🚘', label: 'Мой транспорт', color: '#3b82f6', on: () => go('cars') },
    { ico: '🏷️', label: 'Автобазар', color: '#14b8a6', on: () => go('bazaar') },
    { ico: '🏪', label: 'Бизнес', color: '#0d9488', on: () => go('biz') },
    { ico: '🏦', label: 'Банк', color: '#b45309', on: () => go('bank') },
    { ico: '💼', label: 'Работа', color: '#8b5cf6', on: () => go('jobs') },
    { ico: '🚕', label: 'Такси', color: '#eab308', on: () => go('taxi') },
    { ico: '📜', label: 'Сюжет', color: '#a16207', on: () => go('quest') },
    { ico: '🛍️', label: 'Магазин', color: '#7c5cff', on: () => go('store') },
    { ico: '💎', label: 'LIMITED', color: '#a855f7', on: () => go('limited') },
    { ico: '🖼️', label: 'Галерея', color: '#0369a1', on: () => go('gallery') },
    { ico: '🎒', label: 'Инвентарь', color: '#78716c', on: () => go('inv') },
    { ico: '💃', label: 'Анимации', color: '#c026d3', on: () => g.openPanel({ type: 'emotes' }) },
    { ico: '📷', label: 'Камера', color: '#0f172a', on: () => g.startCamera('rear') },
    { ico: '🎁', label: 'Промокод', color: '#ec4899', on: () => go('promo') },
        { ico: '📰', label: 'СМИ · реклама', color: '#0ea5e9', on: () => { close(); g.openPanel({ type: 'ads' }); } },
    { ico: '🛟', label: 'Поддержка', color: '#f43f5e', on: () => go('support') },
    { ico: '⚙️', label: 'Настройки', color: '#64748b', on: () => go('settings') },
    { ico: '🪪', label: 'Профиль', color: '#0f766e', on: () => go('profile') },
  ];
  if (g.online) items.push({ ico: '👥', label: 'Игроки', color: '#06b6d4', on: () => go('players') });
  items.push({ ico: '☠️', label: 'Опасно', color: '#7f1d1d', on: () => go('danger') });
  items.push({ ico: '💬', label: 'Чат', color: '#334155', on: () => { g.closePanel(); g.chatFocus?.(); } });
  return (
    <div className="tb-app-screen">
      <p className="tb-note">Классическое меню: все разделы собраны здесь. Команды чата — /help</p>
      <div className="tb-grid">{items.map((a) => <App key={a.label} {...a} />)}</div>
      <div className="est-hero small"><small>Имущество</small><b>{g.getState().properties.length + g.getState().vehicles.length + g.getState().kiosks.length} объекта</b><span>единый экран управления</span><button className="ui-btn sm main" onClick={() => go('estate')}>Открыть</button></div>
    </div>
  );
}

/** ⚠️ «Опасно» — приложение только для офлайн-игры: полный сброс прогресса или удаление аккаунта */
function Danger({ g }: P) {
  const [arm, setArm] = useState<'reset' | 'account' | null>(null);
  const [cleanupStatus, setCleanupStatus] = useState('');
  const clearOffline = () => {
    try {
      const r=wipeOfflineSaves(localStorage);
      setCleanupStatus(r.ok ? `Одиночные сохранения на этом устройстве удалены: ${r.removed}. Онлайн-аккаунт не затронут.` : `Не удалось удалить все сохранения (удалено: ${r.removed}). Проверьте настройки браузера.`);
    } catch { setCleanupStatus('Хранилище браузера недоступно.'); }
    setArm(null);
  };
  if (g.online) return (
    <div className="tb-pad">
      <div className="tb-card big dim">☠️ <div><b>Удаление одиночного прогресса</b><small>Удаляются только одиночные сохранения на этом устройстве. Онлайн-аккаунт и его прогресс не меняются. Восстановить удалённые данные нельзя.</small></div></div>
      {arm !== 'reset' ? <button className="ui-btn danger" onClick={() => setArm('reset')}>Удалить одиночные сохранения…</button>
        : <div className="btns"><button className="ui-btn danger" onClick={clearOffline}>Да, удалить навсегда</button><button className="ui-btn ghost" onClick={() => setArm(null)}>Отмена</button></div>}
      {cleanupStatus && <p className="tb-note" role="status">{cleanupStatus}</p>}
    </div>
  );
  const acc = currentAccount();
  return (
    <div className="tb-pad">
      <div className="tb-card big dim">☠️ <div><b>Опасная зона</b><small>Действия ниже необратимы. Онлайн-сохранения не затрагиваются никогда.</small></div></div>

      <div className="tb-card col">
        <div className="row">💾 <div className="grow"><b>Сбросить весь офлайн-прогресс</b><small>деньги, дома, машины, бизнес и инвентарь — игра начнётся заново</small></div></div>
        {arm !== 'reset'
          ? <button className="ui-btn danger" onClick={() => setArm('reset')}>Сбросить сохранения…</button>
          : <div className="btns"><button className="ui-btn danger" onClick={() => { const r=wipeOfflineSaves(localStorage); if(r.ok) window.location.reload(); else setCleanupStatus('Не удалось удалить все сохранения.'); }}>Да, начать с нуля</button><button className="ui-btn ghost" onClick={() => setArm(null)}>Отмена</button></div>}
      </div>

      <div className="tb-card col">
        <div className="row">🗑️ <div className="grow"><b>Удалить свой аккаунт</b><small>{acc ? `логин «${acc.login}» будет стёрт с этого устройства вместе со всем прогрессом` : 'локальный аккаунт не найден — прогресс и так гостевой'}</small></div></div>
        {arm !== 'account'
          ? <button className="ui-btn danger" disabled={!acc} onClick={() => setArm('account')}>Удалить аккаунт…</button>
          : <div className="btns"><button className="ui-btn danger" onClick={() => { const a = currentAccount(); if (a) removeAccount(a.login); logout(); const r=wipeOfflineSaves(localStorage); if(r.ok) window.location.reload(); else setCleanupStatus('Не удалось удалить все сохранения.'); }}>Да, удалить навсегда</button><button className="ui-btn ghost" onClick={() => setArm(null)}>Отмена</button></div>}
      </div>

      <p className="tb-note">После подтверждения страница перезагрузится и начнётся новая игра. Онлайн-прогресс (серверный) останется нетронутым.</p>
    </div>
  );
}
