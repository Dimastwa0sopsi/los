import './mobile-controls.css';
import { useEffect, useRef, useState } from 'react';
import type { Game, HudState } from '../game/game';
import { PAD_BUTTONS, PAD_DEFAULT, PAD_LABEL } from '../game/mobileConfig';
import { JumpButton, WeaponWheel } from './MobileActions';
import { MobileIcon, type MobileIconName } from './MobileIcon';
import { bindGlobalRelease, endOwnedPress, forgetOwnedPresses, registerPress, releaseAllPresses } from './mobilePresses';

/** вибро-отклик на касание (если телефон поддерживает) */
const buzz = (ms = 8) => { try { navigator.vibrate?.(ms); } catch { /* нет поддержки — молча */ } };

/** A held action belongs to every finger pressing this button. */
function Btn({ g, name, ico, sub, hold = true, cls = '', onTap, active, label }: {
  g: Game; name?: string; ico: MobileIconName; sub?: string; hold?: boolean; cls?: string; onTap?: () => void; active?: boolean; label?: string;
}) {
  const [on, setOn] = useState(false);
  const heldPointers = useRef(new Set<number>());
  const owner = useRef(Symbol('button')).current;
  const generation = useRef(g.input.releaseGeneration);
  const reconcile = () => {
    if (generation.current === g.input.releaseGeneration) return;
    forgetOwnedPresses(owner); heldPointers.current.clear();
    generation.current = g.input.releaseGeneration; setOn(false);
  };
  useEffect(() => () => {
    forgetOwnedPresses(owner);
    if (name && hold && heldPointers.current.size) {
      if (g.input.cancelV) g.input.cancelV(name); else g.input.setV(name, false);
    }
    heldPointers.current.clear();
  }, [g, name, hold, owner]);
  const down = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault(); e.stopPropagation();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (onTap) { buzz(6); onTap(); return; }
    if (!g.input.enabled) return;
    reconcile(); buzz(6);
    if (!name) return;
    if (!hold) { g.input.tapV(name); return; }
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* window release remains a fallback */ }
    const id = e.pointerId;
    registerPress(id, owner, (reason) => {
      heldPointers.current.delete(id);
      if (generation.current !== g.input.releaseGeneration) {
        forgetOwnedPresses(owner); heldPointers.current.clear(); generation.current = g.input.releaseGeneration;
      }
      if (!heldPointers.current.size) {
        if (reason !== 'up' && g.input.cancelV) g.input.cancelV(name); else g.input.setV(name, false);
        setOn(false);
      }
    });
    heldPointers.current.add(id); g.input.setV(name, true); setOn(true);
  };
  return (
    <button className={`mui-btn ${cls} ${on || active ? 'on' : ''}`} onPointerDown={down}
      onPointerUp={(e) => endOwnedPress(e.pointerId, owner, 'up', e.nativeEvent)}
      onPointerCancel={(e) => endOwnedPress(e.pointerId, owner, 'cancel', e.nativeEvent)}
      onLostPointerCapture={(e) => endOwnedPress(e.pointerId, owner, 'cancel', e.nativeEvent)}
      onContextMenu={(e) => e.preventDefault()} aria-label={label ?? sub ?? name} aria-pressed={!!(on || active)}>
      <span className="mui-ico"><MobileIcon name={ico} /></span>
      {sub && <small>{sub}</small>}
    </button>
  );
}

/** кнопка правой панели по id из настроек: одна точка правды для раскладки */
function padBtn(g: Game, id: string, hud: HudState, v: HudState['vehicle'] | null) {
  switch (id) {
    // A held crouch button also lets a player dive underwater.
    case 'crouch': return <Btn key={id} g={g} name="crouch" ico="crouch" cls="mini" active={hud.crouch} label="Присед" />;
    case 'drift': return <Btn key={id} g={g} ico="drift" sub="дрифт" hold={false} onTap={() => g.toggleDrift()} cls="mini blue" active={hud.driftAssist} />;
    case 'hydro': return v?.canHydro ? <Btn key={id} g={g} ico="hydro" sub="гидро" hold={false} onTap={() => g.hydroJump()} cls="mini pink" /> : null;
    case 'handbrake': return <Btn key={id} g={g} name="handbrake" ico="handbrake" sub="ручник" cls="mini" />;
    case 'lights': return <Btn key={id} g={g} name="lights" ico="lights" hold={false} cls="mini" />;
    case 'horn': return <Btn key={id} g={g} name="horn" ico="horn" hold={false} cls="mini" />;
    case 'hazard': return <Btn key={id} g={g} name="hazard" ico="hazard" hold={false} cls="mini" />;
    case 'gearUp': return <Btn key={id} g={g} name="gearUp" ico="gearUp" hold={false} cls="mini" />;
    case 'gearDown': return <Btn key={id} g={g} name="gearDown" ico="gearDown" hold={false} cls="mini" />;
    case 'wheelie': return v?.moto ? <Btn key={id} g={g} name="wheelie" ico="wheelie" sub="вили" cls="mini" /> : null;
    case 'autopilot': return v?.canAuto ? <Btn key={id} g={g} name="autopilot" ico="autopilot" hold={false} cls="mini" /> : null;
    case 'exit': return <Btn key={id} g={g} name="enter" ico="exit" sub="выйти" hold={false} cls="mini grey" />;
    default: return null;
  }
}

/** Multiple fingers can hold the same direction independently. */
function Dpad({ g }: { g: Game }) {
  const dirs = useRef(new Set<string>());
  const pointers = useRef(new Map<number, string>());
  const owner = useRef(Symbol('dpad')).current;
  const generation = useRef(g.input.releaseGeneration);
  const [, force] = useState(0);
  const reconcile = () => {
    if (generation.current === g.input.releaseGeneration) return;
    forgetOwnedPresses(owner); pointers.current.clear(); dirs.current.clear();
    generation.current = g.input.releaseGeneration; force((n) => n + 1);
  };
  const apply = () => {
    if (!g.input.enabled) { g.input.joy.x = 0; g.input.joy.y = 0; force((n) => n + 1); return; }
    let x = 0, y = 0;
    if (dirs.current.has('l')) x -= 1; if (dirs.current.has('r')) x += 1;
    if (dirs.current.has('u')) y += 1; if (dirs.current.has('d')) y -= 1;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    g.input.joy.x = x; g.input.joy.y = y; force((n) => n + 1);
  };
  const down = (d: string) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault(); e.stopPropagation();
    if (!g.input.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    reconcile(); buzz(5);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* window fallback */ }
    const id = e.pointerId;
    registerPress(id, owner, () => {
      pointers.current.delete(id);
      if (generation.current !== g.input.releaseGeneration) {
        forgetOwnedPresses(owner); pointers.current.clear(); dirs.current.clear(); generation.current = g.input.releaseGeneration;
      } else if (![...pointers.current.values()].includes(d)) dirs.current.delete(d);
      apply();
    });
    pointers.current.set(id, d); dirs.current.add(d); apply();
  };
  const key = (d: string, ico: MobileIconName, label: string) => (
    <button key={d} className={`mui-btn mini dpadk ${dirs.current.has(d) ? 'on' : ''}`} aria-label={label}
      onPointerDown={down(d)} onPointerUp={(e) => endOwnedPress(e.pointerId, owner, 'up', e.nativeEvent)}
      onPointerCancel={(e) => endOwnedPress(e.pointerId, owner, 'cancel', e.nativeEvent)}
      onLostPointerCapture={(e) => endOwnedPress(e.pointerId, owner, 'cancel', e.nativeEvent)}>
      <span className="mui-ico"><MobileIcon name={ico} /></span>
    </button>
  );
  useEffect(() => () => { forgetOwnedPresses(owner); pointers.current.clear(); dirs.current.clear(); g.input.joy.x = 0; g.input.joy.y = 0; }, [g, owner]);
  return (
    <div className="mui-dpad">
      <span />{key('u','up','Вперёд')}<span />
      {key('l','left','Влево')}<span className="mui-dpad-mid" />{key('r','right','Вправо')}
      <span />{key('d','down','Назад')}<span />
    </div>
  );
}

type Tile = { ico: MobileIconName; label: string; on: () => void };
type Group = { title: string; tiles: Tile[] };

/** подсказка «поверните телефон» — один раз, запоминаем в localStorage */
const ROT_KEY = 'los.rotate.hint';

export function MobileControls({ g, hud }: { g: Game; hud: HudState }) {
  const stickRef = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const stickId = useRef<number | null>(null);
  const stickGeneration = useRef(g.input.releaseGeneration);
  const stickOwner = useRef(Symbol('stick')).current;
  const lookOwner = useRef(Symbol('look')).current;
  const [run, setRun] = useState(false);
  const [menu, setMenu] = useState(false);
  const [tray, setTray] = useState<null | 'foot' | 'drive'>(null);
  const [rot, setRot] = useState(() => {
    try {
      if (localStorage.getItem(ROT_KEY)) return false;
      return window.innerHeight > window.innerWidth;   // портрет — предложим повернуть
    } catch { return false; }
  });
  const look = useRef(new Map<number, { x: number; y: number; generation: number }>());
  const v = hud.vehicle;

  const resetStick = () => { stickId.current = null; g.input.joy.x = 0; g.input.joy.y = 0; setKnob({ x: 0, y: 0 }); };
  useEffect(() => {
    bindGlobalRelease();
    const reset = () => { releaseAllPresses(); look.current.clear(); resetStick(); setRun(false); setTray(null); setMenu(false); };
    const unsub = g.input.subscribeRelease?.(reset);
    // The Input class also resets on these events. These listeners keep the UI
    // tidy when a lightweight input adapter is used in a preview or test.
    const onVisibility = () => { if (document.hidden) reset(); };
    window.addEventListener('blur', reset);
    window.addEventListener('pagehide', reset);
    document.addEventListener('visibilitychange', onVisibility);
    return () => { unsub?.(); window.removeEventListener('blur', reset); window.removeEventListener('pagehide', reset); document.removeEventListener('visibilitychange', onVisibility); releaseAllPresses(); };
  }, [g]); // eslint-disable-line react-hooks/exhaustive-deps
  // Rotating/resizing can invalidate a captured joystick's geometry.
  useEffect(() => {
    const onRot = () => {
      // A rotation can discard a pedal/button pointer just as it can discard a
      // joystick pointer. Do not leave gas, block or run held after reflow.
      releaseAllPresses(); g.input.releaseAll();
      if (window.innerWidth > window.innerHeight) { setRot(false); try { localStorage.setItem(ROT_KEY, '1'); } catch { /* */ } }
    };
    window.addEventListener('resize', onRot);
    window.addEventListener('orientationchange', onRot);
    return () => { window.removeEventListener('resize', onRot); window.removeEventListener('orientationchange', onRot); };
  }, [g]);

  const hideRot = () => { setRot(false); try { localStorage.setItem(ROT_KEY, '1'); } catch { /* */ } };

  // A hidden joystick, pedal or key must not survive a mode/style change.
  const controlMode = !v ? 'foot' : v.passenger ? 'passenger' : 'driver';
  useEffect(() => { releaseAllPresses(); resetStick(); g.input.releaseAll(); setRun(false); setTray(null); setMenu(false); }, [controlMode, g.settings.moveStyle]); // eslint-disable-line react-hooks/exhaustive-deps

  const stickMove = (e: React.PointerEvent) => {
    if (stickId.current !== e.pointerId) return;
    const el = stickRef.current;
    if (!el || !g.input.enabled || stickGeneration.current !== g.input.releaseGeneration) { endOwnedPress(e.pointerId, stickOwner, 'reset'); resetStick(); return; }
    const r = el.getBoundingClientRect();
    if (![r.left, r.top, r.width, r.height, e.clientX, e.clientY].every(Number.isFinite) || r.width <= 0 || r.height <= 0) { endOwnedPress(e.pointerId, stickOwner, 'reset'); resetStick(); return; }
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    const dz = (x: number) => (Math.abs(x) < 0.16 ? 0 : x);
    g.input.joy.x = dz(dx); g.input.joy.y = dz(-dy);
    const travel = Math.max(0, (r.width - Math.min(54, r.width * .4)) / 2);
    setKnob({ x: dx * travel, y: dy * travel });
  };
  const stickEnd = (e: React.PointerEvent, reason: 'up' | 'cancel') => { endOwnedPress(e.pointerId, stickOwner, reason, e.nativeEvent); };
  const stickDown = (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (!g.input.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (stickId.current !== null && stickGeneration.current !== g.input.releaseGeneration) { endOwnedPress(stickId.current, stickOwner, 'reset'); resetStick(); }
    if (stickId.current !== null) return;
    const id = e.pointerId;
    registerPress(id, stickOwner, () => { if (stickId.current === id) resetStick(); });
    stickId.current = id; stickGeneration.current = g.input.releaseGeneration;
    try { e.currentTarget.setPointerCapture(id); } catch { /* window fallback */ }
    buzz(8); stickMove(e);
  };

  // ---------- меню-шторка: сгруппированные плитки ----------
  const setS = <K extends keyof Game['settings']>(k: K, val: Game['settings'][K]) => g.setSettings({ ...g.settings, [k]: val });
  const groups: Group[] = [{
    title: 'Игра', tiles: [
      { ico: 'inventory', label: 'Инвентарь', on: () => g.openPanel({ type: 'inventory' }) },
      { ico: 'map', label: 'Карта · GPS', on: () => g.openPanel({ type: 'map', mode: 'waypoint' }) },
      { ico: 'passport', label: 'Паспорт', on: () => g.openPanel({ type: 'passport' }) },
      { ico: 'quest', label: 'Сюжет', on: () => g.openPanel({ type: 'quest' }) },
      { ico: 'promo', label: 'Промокод', on: () => g.openPanel({ type: 'promo' }) },
      { ico: 'phone', label: 'Телефон', on: () => g.openPanel({ type: 'phone' }) },
      { ico: 'music', label: 'Музыка рядом', on: () => g.openNearbyRadio() },
      { ico: 'help', label: 'Как играть?', on: () => g.openPanel({ type: 'help' }) },
      { ico: 'settings', label: 'Настройки', on: () => g.openPanel({ type: 'settings' }) },
    ],
  }, {
    title: 'Общение и камера', tiles: [
      { ico: 'chat', label: 'Чат', on: () => g.chatFocus?.() },
      { ico: 'emotes', label: 'Эмоции', on: () => g.openPanel({ type: 'emotes' }) },
      { ico: 'dance', label: 'Танцы', on: () => g.openPanel({ type: 'emotes', dance: true }) },
      { ico: 'camera', label: hud.firstPerson ? 'От 3-го лица' : 'От 1-го лица', on: () => g.toggleFirstPerson() },
    ],
  }, {
    title: 'Управление', tiles: [
      {
        ico: g.settings.moveStyle === 'pad' ? 'moveJoy' : 'movePad',
        label: g.settings.moveStyle === 'pad' ? 'Крестовина → джойстик' : 'Джойстик → крестовина',
        on: () => setS('moveStyle', g.settings.moveStyle === 'pad' ? 'joy' : 'pad'),
      },
      {
        ico: 'fullscreen', label: 'Во весь экран',
        on: () => {
          try {
            if (document.fullscreenElement) void document.exitFullscreen?.();
            else void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
          } catch { /* браузер не разрешает — молча */ }
        },
      },
      {
        ico: 'desktop', label: 'Это не телефон',
        on: () => { setS('control', 'pc'); g.toast('Управление: ПК (мышь и клавиатура). Вернуть — Настройки → Управление'); },
      },
    ],
  }];
  if (v && !v.passenger) groups.push({
    title: `Машина · ${v.name}`, tiles: [
      ...(v?.beltAvailable ? [{ ico: 'belt' as const, label: v.belt ? 'Снять ремень' : 'Пристегнуть ремень', on: () => g.toggleSeatbelt() }] : []),
      { ico: 'radio', label: 'Радио', on: () => g.openVehicleRadio() },
      { ico: 'drift', label: hud.driftAssist ? 'Дрифт: вкл' : 'Дрифт-помощник', on: () => g.toggleDrift() },
      { ico: 'cruise', label: v.cruise > 0 ? `Круиз ${Math.round(v.cruise * 3.6)} км/ч` : 'Круиз-контроль', on: () => { g.cruise = g.cruise > 0 ? 0 : Math.max(4.5, Math.abs(v.kmh / 3.6)); g.toast(g.cruise > 0 ? `Круиз-контроль: ${Math.round(g.cruise * 3.6)} км/ч` : 'Круиз-контроль выключен'); } },
      ...(v.canHydro ? [
        { ico: 'hydroUp' as const, label: 'Подвеска вверх', on: () => g.hydroUp() },
        { ico: 'hydroDown' as const, label: 'Подвеска вниз', on: () => g.hydroDown() },
        { ico: 'hydro' as const, label: 'Гидро-прыжок', on: () => g.hydroJump() },
      ] : []),
    ],
  });

  // ---- раскладка правой панели из настроек ----
  const padCfg: { foot: string[]; drive: string[] } = {
    foot: Array.isArray(g.settings.padFoot) ? g.settings.padFoot : PAD_DEFAULT.foot,
    drive: Array.isArray(g.settings.padDrive) ? g.settings.padDrive : PAD_DEFAULT.drive,
  };
  const known = (grp: 'foot' | 'drive', id: string) => PAD_BUTTONS.some((b) => b.group === grp && b.id === id);
  const padIds = {
    foot: [...new Set(padCfg.foot)].filter((id) => known('foot', id)),
    drive: [...new Set(padCfg.drive)].filter((id) => known('drive', id)),
    moreFoot: PAD_BUTTONS.filter((b) => b.group === 'foot' && !padCfg.foot.includes(b.id)).map((b) => b.id),
    moreDrive: PAD_BUTTONS.filter((b) => b.group === 'drive' && b.id !== 'handbrake' && b.id !== 'exit' && !padCfg.drive.includes(b.id)).map((b) => b.id),
  };
  /** подсказка действия для большой кнопки E: обрезаем служебный префикс */
  const actLabel = hud.prompt ? hud.prompt.replace(/^(E|F|R|L)\s*—\s*/, '').replace(/[·•].*$/, '').trim().slice(0, 26) : 'действие';

  return (
    <div className={`mui mode-${controlMode}`}>
      {/* обзор: свайп по правой части, щипок двумя пальцами — зум */}
      <div className="mui-look"
        onPointerDown={(e) => {
          if (!g.input.enabled || menu || tray || (e.pointerType === 'mouse' && e.button !== 0)) return;
          for (const [id, p] of look.current) if (p.generation !== g.input.releaseGeneration) endOwnedPress(id, lookOwner, 'reset');
          if (look.current.size >= 2 && !look.current.has(e.pointerId)) return;
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* window fallback */ }
          const id = e.pointerId;
          registerPress(id, lookOwner, () => look.current.delete(id));
          look.current.set(id, { x: e.clientX, y: e.clientY, generation: g.input.releaseGeneration });
        }}
        onPointerMove={(e) => {
          const m = look.current; const p = m.get(e.pointerId); if (!p) return;
          if (!g.input.enabled || menu || tray || p.generation !== g.input.releaseGeneration || !Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) { endOwnedPress(e.pointerId, lookOwner, 'reset'); return; }
          for (const [id, other] of m) if (other.generation !== g.input.releaseGeneration) endOwnedPress(id, lookOwner, 'reset');
          if (m.size === 2) {
            const o = [...m.entries()].find(([id]) => id !== e.pointerId)![1];
            const before = Math.hypot(p.x - o.x, p.y - o.y), after = Math.hypot(e.clientX - o.x, e.clientY - o.y);
            g.input.zoomDelta += (before - after) * 0.03;
          } else { g.input.lookDX += e.clientX - p.x; g.input.lookDY += e.clientY - p.y; }
          m.set(e.pointerId, { x: e.clientX, y: e.clientY, generation: p.generation });
        }}
        onPointerUp={(e) => endOwnedPress(e.pointerId, lookOwner, 'up', e.nativeEvent)}
        onPointerCancel={(e) => endOwnedPress(e.pointerId, lookOwner, 'cancel', e.nativeEvent)}
        onLostPointerCapture={(e) => endOwnedPress(e.pointerId, lookOwner, 'cancel', e.nativeEvent)} />

      {hud.online && <div className="mui-mic-top"><Btn g={g} ico={g.voice.micOn ? 'mic' : 'micOff'} sub={g.voice.starting ? 'ЖДИ' : g.voice.micOn ? 'ВКЛ' : 'ВЫКЛ'} hold={false} onTap={() => g.toggleVoice()} cls="voice-mic" active={g.voice.micOn || g.voice.starting} label={g.voice.micOn || g.voice.starting ? 'Выключить микрофон' : 'Включить микрофон'} /></div>}

      {/* верх справа: системные кнопки (слева — мини-карта HUD) */}
      <div className="mui-top">
        {!g.offlineWalk && <Btn g={g} ico="phone" hold={false} onTap={() => { buzz(); g.openPanel({ type: 'phone' }); }} sub="телефон" cls="glass" label="Телефон" />}
        {!g.offlineWalk && <Btn g={g} ico="chat" hold={false} onTap={() => { buzz(); g.chatFocus?.(); }} sub="чат" cls="glass" label="Чат" />}
        <Btn g={g} ico={menu ? 'close' : 'menu'} hold={false} onTap={() => { releaseAllPresses(); resetStick(); g.input.releaseAll(); setRun(false); setTray(null); setMenu(!menu); buzz(10); }} sub="меню" cls={`glass ${menu ? 'on' : ''}`} label="Меню" />
      </div>

      {/* портрет: подсказка повернуть телефон (один раз) */}
      {rot && (
        <div className="mui-rot">
          <span><MobileIcon name="phone" /></span>
          <div><b>Поверните телефон горизонтально</b><small>Кнопок станет больше и они не будут мешать друг другу</small></div>
          <button className="mui-rot-x" aria-label="Закрыть подсказку" onPointerDown={(e) => { e.preventDefault(); hideRot(); }}><MobileIcon name="close" /></button>
        </div>
      )}

      {/* Остальные действия доступны сразу; постоянную раскладку меняют настройки. */}
      {tray && (
        <>
          <div className="mui-sheet-back" onPointerDown={() => setTray(null)} />
          <div className={`mui-tray ${tray}`}>
            <div className="mui-tray-head">{tray === 'foot' ? 'Действия' : 'Действия транспорта'}</div>
            <div className="mui-tray-grid">
              {(tray === 'foot' ? padIds.moreFoot : padIds.moreDrive)
                .filter((id) => !(v?.heli && ['lights', 'horn', 'hazard', 'gearUp', 'gearDown', 'drift'].includes(id)))
                .filter((id) => id !== 'hydro' || !!v?.canHydro)
                .filter((id) => id !== 'wheelie' || !!v?.moto)
                .map((id) => (
                  <div key={id} className="mui-tray-cell">
                    {padBtn(g, id, hud, v)}
                    <small>{PAD_LABEL[id] ?? id}</small>
                  </div>
                ))}
            </div>
          </div>
        </>
      )}

      {/* шторка: группы плиток */}
      {menu && (
        <>
          <div className="mui-sheet-back" onPointerDown={() => setMenu(false)} />
          <div className="mui-sheet">
            <div className="mui-sheet-head"><b>Быстрое меню</b><button className="mui-x" aria-label="Закрыть меню" onPointerDown={() => setMenu(false)}><MobileIcon name="close" /></button></div>
            {(g.offlineWalk ? [{ title: 'Прогулка', tiles: [
              { ico: 'map', label: 'Карта · GPS', on: () => g.openPanel({ type: 'map', mode: 'waypoint' }) },
              { ico: 'settings', label: 'Настройки', on: () => g.openPanel({ type: 'settings' }) },
              { ico: 'help', label: 'Как играть?', on: () => g.openPanel({ type: 'help' }) },
            ] }] satisfies Group[] : groups).map((gr) => (
              <div key={gr.title} className="mui-group">
                <h5>{gr.title}</h5>
                <div className="mui-grid">
                  {gr.tiles.map((q) => (
                    <button key={q.label} className="mui-tile" onPointerDown={(e) => { e.preventDefault(); buzz(6); setMenu(false); q.on(); }}>
                      <MobileIcon name={q.ico} /><small>{q.label}</small>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Пешком — выбранное управление; за рулём — отдельные кнопки поворота. */}
      {controlMode === 'driver' ? (
        <div className="mui-move mui-steering">
          <Btn g={g} name="steerL" ico="steerL" cls="mid" label="Руль влево" />
          <Btn g={g} name="steerR" ico="steerR" cls="mid" label="Руль вправо" />
        </div>
      ) : controlMode === 'passenger' ? null : g.settings.moveStyle === 'pad' ? (
        <div className="mui-move padwrap">
          <Dpad g={g} />
        </div>
      ) : (
        <div className="mui-move">
          <div className={`mui-stick ${knob.x || knob.y ? 'active' : ''}`} ref={stickRef}
            onPointerDown={stickDown}
            onPointerMove={stickMove} onPointerUp={(e) => stickEnd(e, 'up')} onPointerCancel={(e) => stickEnd(e, 'cancel')} onLostPointerCapture={(e) => stickEnd(e, 'cancel')}>
            <span className="ring" />
            <span className="knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
          </div>
        </div>
      )}
      {!v && (
        <div className="mui-run">
          <Btn g={g} ico={run && g.input.vbtn.has('run') ? 'run' : 'walk'} sub={run && g.input.vbtn.has('run') ? 'бег' : 'шаг'} hold={false} onTap={() => { if (!g.input.enabled) return; const n = !g.input.vbtn.has('run'); setRun(n); buzz(8); g.input.setV('run', n); }} cls={`pill ${run && g.input.vbtn.has('run') ? 'on' : ''}`} active={run && g.input.vbtn.has('run')} label="Бег" />
        </div>
      )}

      {/* центр низ: большое контекстное действие E (+ R/L по ситуации) */}
      {!g.offlineWalk && !!hud.prompt && <div className="mui-ctx">
        {!v && (hud.promptKeys.includes('F') || hud.carryingScooter) && <Btn g={g} name="enter" ico="exit" sub="F" hold={false} cls="mini" label={hud.carryingScooter ? 'Поставить самокат' : 'Сесть в транспорт'} />}
        {hud.promptKeys.includes('R') && <Btn g={g} name="work" ico="work" sub="R" hold={false} cls="mini" label="Дополнительное действие R" />}
        <div className="mui-main-wrap">
          <Btn key={hud.promptHold ? "courier-hold" : "tap"} g={g} name="interact" ico="interact" sub={hud.promptHold ? "держать" : "действие"} hold={!!hud.promptHold} cls="ctx-big" label={hud.promptHold ? "Удерживать для вручения заказа" : "Действие"} />
          {g.settings.hints !== 'off' && <span className="mui-ctx-label">{actLabel}</span>}
        </div>
        {hud.promptKeys.includes('L') && <Btn g={g} name="rob" ico="rob" sub="L" hold={false} cls="mini red" />}
      </div>}

      {/* право низ: боевые/дорожные действия */}
      {v ? (
        <div className="mui-right drive">
          {v.passenger ? (
            <>
              {!g.offlineWalk && <WeaponWheel g={g} hud={hud} />}
              {!g.offlineWalk && <Btn g={g} name="reload" ico="reload" hold={false} cls="mini" label="Перезарядка" />}
              {hud.gun && <Btn g={g} name="fire" ico="fire" cls="main red" label="Атака" />}
              {hud.gun && <Btn g={g} name="aim" ico="aim" hold={false} cls="mid" active={hud.gun.aiming} label="Прицел" />}
              {!g.offlineWalk && <Btn g={g} name="enter" ico="exit" sub="выйти" hold={false} cls="mid grey" label="Выйти из транспорта" />}
            </>
          ) : (
            <>
              <div className={`mui-arc ${g.settings.padStyle === 'grid' ? 'grid2' : 'col'}`}>
                {!g.offlineWalk && <WeaponWheel g={g} hud={hud} />}
                {!g.offlineWalk && <Btn g={g} name="reload" ico="reload" hold={false} cls="mini" label="Перезарядка" />}
                {hud.gun && <Btn g={g} name="fire" ico="fire" cls="main red" label="Атака" />}
                {hud.gun && <Btn g={g} name="aim" ico="aim" hold={false} cls="mini" active={hud.gun.aiming} label="Прицел" />}
                {!g.offlineWalk && <Btn g={g} name="enter" ico="exit" sub="выйти" hold={false} cls="mini grey" label="Выйти из транспорта" />}
                {padIds.drive.filter((id) => id !== 'handbrake' && id !== 'exit').map((id) => (v.heli && ['handbrake', 'lights', 'horn', 'hazard', 'gearUp', 'gearDown'].includes(id) ? null : padBtn(g, id, hud, v)))}
                {padIds.moreDrive.length > 0 && (
                  <Btn g={g} ico="more" hold={false} cls={`mini ${tray === 'drive' ? 'on' : ''}`} onTap={() => { releaseAllPresses(); resetStick(); g.input.releaseAll(); setTray(tray === 'drive' ? null : 'drive'); }} label="Ещё кнопки" />
                )}
              </div>
              <div className="mui-pedals">
                {v.heli ? <>
                  <Btn g={g} name="up" ico="up" sub="вверх" cls="pedal green" />
                  <Btn g={g} name="down" ico="down" sub="вниз" cls="pedal red" />
                </> : <>
                  <Btn g={g} name="handbrake" ico="handbrake" sub="ручник" label="Ручник" cls="handbrake" />
                  <Btn g={g} name="brake" ico="brake" label="Тормоз" cls="pedal red" />
                  <Btn g={g} name="gas" ico="gas" label="Газ" cls="pedal green" />
                </>}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="mui-right foot">
          <div className="mui-primary">
            <JumpButton g={g} />
            <Btn key={hud.gun ? 'fire' : 'attack'} g={g} name={hud.gun ? 'fire' : 'attack'} ico={hud.gun ? 'fire' : 'punch'} cls="main red" label="Атака" />
          </div>
          {g.settings.hints !== 'off' && <div className="mui-crouch-hint">присесть: 2× прыжок</div>}
          <div className="mui-foot-tools">
            <Btn g={g} name="block" ico="block" sub="БЛОК" cls="mini grey mui-block" label="Блок: удерживать" />
            <Btn g={g} name="reload" ico="reload" hold={false} cls="mini" label="Перезарядка" />
            <WeaponWheel g={g} hud={hud} />
            {hud.gun && <Btn g={g} name="aim" ico="aim" hold={false} cls="mini" active={hud.gun.aiming} label="Прицел" />}
            {padIds.foot.map((id) => padBtn(g, id, hud, null))}
            {padIds.moreFoot.length > 0 && (
              <Btn g={g} ico="more" hold={false} cls={`mini ${tray === 'foot' ? 'on' : ''}`} onTap={() => { releaseAllPresses(); resetStick(); g.input.releaseAll(); setRun(false); setTray(tray === 'foot' ? null : 'foot'); }} label="Ещё кнопки" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
