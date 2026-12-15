import { useState } from 'react';
import type { Game } from '../game/game';
import { COURIER_COMPANIES, COURIER_CAPACITY } from '../game/courier';
import { ITEMS, WEAPONS, AMMO_NAMES, TOPS, BOTTOMS, CLOTH_COLORS, DRESSES } from '../game/data';

const COLS = 9;
const PLATE_PREFIX = 'plate:';
export function Slot({ id, n, sel, onClick, onDouble, small }: { id?: string; n?: number; sel?: boolean; onClick?: () => void; onDouble?: () => void; small?: boolean }) {
  const it = id ? ITEMS[id] : null;
  const plate = id?.startsWith(PLATE_PREFIX) ? id.slice(PLATE_PREFIX.length) : null;
  const name = plate ? `Номер ${plate}` : it?.name;
  return (
    <button className={`mc-slot ${sel ? 'sel' : ''} ${small ? 'sm' : ''}`} onClick={onClick} onDoubleClick={onDouble} title={name} aria-label={name}>
      {(it || plate) && <span className="ic">{plate ? '🏴‍☠️' : it?.icon}</span>}
      {it && (n ?? 1) > 1 && <em>{n}</em>}
    </button>
  );
}
/** сетка в стиле Minecraft: 4 ряда по 9, нижний ряд — «хотбар» */
export function Grid({ items, rows = 4, sel, onPick, onDouble }: { items: [string, number][]; rows?: number; sel?: string | null; onPick?: (id: string) => void; onDouble?: (id: string) => void }) {
  const total = Math.max(rows * COLS, Math.ceil(items.length / COLS) * COLS);
  return (
    <div className="mc-grid" style={{ gridTemplateColumns: `repeat(${COLS}, var(--mc-s))` }}>
      {Array.from({ length: total }, (_, i) => { const e = items[i]; return <Slot key={i} id={e?.[0]} n={e?.[1]} sel={!!e && sel === e[0]} onClick={() => e && onPick?.(e[0])} onDouble={() => e && onDouble?.(e[0])} />; })}
    </div>
  );
}
export function invEntries(inv: Record<string, number>) {
  return Object.entries(inv).filter(([id, n]) => ITEMS[id] && n > 0).sort((a, b) => order(a[0]) - order(b[0]));
}
const order = (id: string) => { const it = ITEMS[id]; return it.weapon ? 0 : it.seed ? 3 : it.food || it.drink ? 1 : it.drug ? 4 : 2; };

export function InventoryGrid({ g }: { g: Game }) {
  const [sel, setSel] = useState<string | null>(null);
  const [selF, setSelF] = useState<string | null>(null);
  const [bagOpen, setBagOpen] = useState(false);
  const [, f] = useState(0); const r = () => f((x) => x + 1);
  const s = g.getState(); const fridge = g.homeFridge();
  const items: [string, number][] = [...invEntries(s.inventory), ...(s.plateInventory ?? []).map((p): [string, number] => [PLATE_PREFIX + p.number, 1])];
  const selectedPlate = sel?.startsWith(PLATE_PREFIX) ? (s.plateInventory ?? []).find(p => PLATE_PREFIX + p.number === sel) : undefined;
  const it = sel ? ITEMS[sel] : null; const itF = selF ? ITEMS[selF] : null;
  const stats = (id: string) => { const x = ITEMS[id]; return [x.food && `🍗 +${x.food}`, x.drink && `💧 ${x.drink > 0 ? '+' : ''}${x.drink}`, x.energy && `⚡ +${x.energy}`, x.health && `❤ ${x.health > 0 ? '+' : ''}${x.health}`, x.weapon && `урон ${WEAPONS[x.weapon].dmg} · магазин ${WEAPONS[x.weapon].mag}`, x.seed && 'посадить на грядку', x.sell && `продажа $${x.sell}`].filter(Boolean).join(' · '); };
  const use = (id: string, fromF = false) => {
    if (!fromF && id.startsWith(PLATE_PREFIX)) {
      const number = id.slice(PLATE_PREFIX.length); g.useLocalPlate(number); r();
      if (!g.getState().plateInventory?.some(p => p.number === number)) setSel(null);
      return;
    }
    g.useItem(id, fromF); r(); if (!(fromF ? g.homeFridge()?.[id] : g.getState().inventory[id])) fromF ? setSelF(null) : setSel(null);
  };
  return (
    <div className="mc-inv">
      <div className="mc-title">Инвентарь <small>двойной клик — использовать</small></div>
      <Grid items={items} sel={sel} onPick={(id) => { setSel(id === sel ? null : id); setSelF(null); }} onDouble={(id) => use(id)} />
      {s.courier && <section className="courier-inventory" aria-label="Курьерская сумка">
        <div className="courier-bag-row"><button className={`mc-slot ${bagOpen ? 'sel' : ''}`} onClick={()=>setBagOpen(!bagOpen)} aria-expanded={bagOpen} aria-label="Открыть курьерскую сумку">
          <span className="ic">🎒</span><em>{s.courier.orders.length}/{COURIER_CAPACITY}</em>
        </button><div><b>Сумка · {COURIER_COMPANIES[s.courier.company].name}</b><small>{s.courier.wearing ? 'Надета' : 'Снята'} · пять мест для заказов</small></div></div>
        {bagOpen && <div className="courier-slots" aria-label="Пять слотов курьерской сумки">{Array.from({length:COURIER_CAPACITY},(_,i)=>{
          const order=s.courier!.orders[i];
          const name=order ? `${order.stage==='pickup' ? 'Забрать у продавца' : 'Посылка'} · кв. ${order.unit+1} · $${order.pay}` : 'Пустой слот';
          return <button key={i} className={`mc-slot ${order && s.courier!.selected===order.id ? 'sel' : ''}`} title={name} aria-label={`${i+1}. ${name}`} onClick={()=>{if(order){g.selectCourierOrder(order.id);r();}}}>{order && <><span className="ic">{order.stage==='pickup' ? '🛍️' : '📦'}</span><em>{i+1}</em></>}</button>;
        })}</div>}
        {bagOpen && <small>Выберите заказ в сумке, чтобы проложить маршрут.</small>}
      </section>}
      <div className="mc-ammo">{Object.entries(s.ammoBy ?? {}).filter(([, n]) => n > 0).map(([k, n]) => <span key={k}>📦 {AMMO_NAMES[k]}: {n}</span>)}</div>
      {it && sel && (
        <div className="mc-info">
          <span className="big">{it.icon}</span>
          <div className="grow"><b>{it.name} ×{s.inventory[sel]}</b><small>{stats(sel)}</small></div>
          <button className="ui-btn sm main" onClick={() => use(sel)}>{sel === 'camp_kit' ? 'Поставить лагерь' : sel === 'flashlight' ? (g.flashlightOn ? 'Выключить фонарик' : 'Включить фонарик') : sel === 'mask' ? (s.look.mask ? 'Снять маску' : 'Надеть маску') : it.weapon ? 'Взять в руки' : it.seed ? 'Как сажать?' : it.smoke ? 'Закурить' : it.drug ? 'Употребить' : 'Использовать'}</button>
          {fridge && it.fridge && <button className="ui-btn sm" onClick={() => { g.toFridge(sel); r(); if (!g.getState().inventory[sel]) setSel(null); }}>→ ❄</button>}
          <button className="ui-btn sm ghost" onClick={() => { g.dropItem(sel); r(); if (!g.getState().inventory[sel]) setSel(null); }}>Выбросить</button>
        </div>
      )}
      {selectedPlate && sel && <div className="mc-info">
        <span className="big">🏴‍☠️</span><div className="grow"><b>Номер {selectedPlate.number}</b>
          <small>Передняя: {selectedPlate.front ? 'есть' : 'нет'} · задняя: {selectedPlate.back ? 'есть' : 'нет'} · {g.online ? 'онлайн пока недоступно' : 'подойдите к своей стоящей машине'}</small></div>
        <button className="ui-btn sm main" disabled={g.online} onClick={() => use(sel)}>Использовать</button>
      </div>}
      <div className="mc-title">👕 Одежда <small>переодевание где угодно</small></div>
      <Wardrobe g={g} />
      {fridge && <>
        <div className="mc-title">❄ Холодильник</div>
        <Grid items={invEntries(fridge)} rows={2} sel={selF} onPick={(id) => { setSelF(id === selF ? null : id); setSel(null); }} onDouble={(id) => use(id, true)} />
        {itF && selF && (
          <div className="mc-info">
            <span className="big">{itF.icon}</span><div className="grow"><b>{itF.name} ×{fridge[selF]}</b><small>{stats(selF)}</small></div>
            <button className="ui-btn sm main" onClick={() => use(selF, true)}>Съесть</button>
            <button className="ui-btn sm" onClick={() => { g.fromFridge(selF); r(); if (!g.homeFridge()?.[selF]) setSelF(null); }}>Взять</button>
          </div>
        )}
      </>}
      {!fridge && <p className="tb-note mt-2">Холодильник доступен у вас дома.</p>}
    </div>
  );
}


/** гардероб: надеть купленную вещь и поменять цвет, не заходя в магазин */
function Wardrobe({ g }: { g: Game }) {
  const [kind, setKind] = useState<'top' | 'bottom'>('top');
  const [, f] = useState(0); const r = () => f((x) => x + 1);
  const s = g.getState();
  const owned = g.wardrobe();
  const list = (kind === 'top' ? TOPS : BOTTOMS).filter((t) => owned.includes(t.id) && (s.look.gender === 'f' || !DRESSES.has(t.id)));
  const on = kind === 'top' ? s.look.top : s.look.bottom;
  const color = kind === 'top' ? s.look.topColor : s.look.bottomColor;
  return (
    <div className="ward">
      <div className="ward-tabs">
        <button className={kind === 'top' ? 'on' : ''} onClick={() => setKind('top')}>👕 Верх</button>
        <button className={kind === 'bottom' ? 'on' : ''} onClick={() => setKind('bottom')}>👖 Низ</button>
        <button className="ghost" onClick={() => g.openPanel({ type: 'ozgim' })}>🛍️ OZGIM</button>
      </div>
      <div className="ward-list">
        {list.map((it) => (
          <button key={it.id} className={`ward-item ${on === it.id ? 'on' : ''}`} onClick={() => { g.wear(it.id); r(); }}>{it.name}</button>
        ))}
        {!list.length && <span className="opacity-60 text-sm">Купите одежду в OZGIM — она появится здесь</span>}
      </div>
      <div className="ward-colors">
        {CLOTH_COLORS.map((c) => (
          <button key={c} className={color === c ? 'on' : ''} style={{ background: c }} onClick={() => { g.wearColor(kind, c); r(); }} aria-label={c} />
        ))}
      </div>
    </div>
  );
}
