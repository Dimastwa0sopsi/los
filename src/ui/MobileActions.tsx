import { useEffect, useRef, useState } from 'react';
import type { Game, HudState } from '../game/game';
import { MobileIcon } from './MobileIcon';
import { cancelOtherDelayedPresses, endOwnedPress, forgetOwnedPresses, registerPress, releaseOtherPresses, registerDelayedPress, forgetDelayedPress } from './mobilePresses';

const DOUBLE_TAP_MS = 260;
const WHEEL_HOLD_MS = 220;
const vibrate = () => { try { navigator.vibrate?.(6); } catch { /* unsupported */ } };
const capture = (el: HTMLElement, id: number) => { try { el.setPointerCapture(id); } catch { /* window listener is the fallback */ } };

/** The first tap is delayed so a second tap can crouch without jumping. */
export function JumpButton({ g }: { g: Game }) {
  const owner = useRef(Symbol('jump')).current;
  const active = useRef<{ id: number; generation: number; second: boolean } | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [down, setDown] = useState(false);
  const clearPending = () => { if (pending.current !== null) clearTimeout(pending.current); pending.current = null; forgetDelayedPress(owner); };
  useEffect(() => {
    const unsub = g.input.subscribeRelease?.(clearPending);
    return () => { unsub?.(); clearPending(); forgetOwnedPresses(owner); active.current = null; };
  }, [g, owner]);
  const start = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault(); e.stopPropagation();
    if (!g.input.enabled || active.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const second = pending.current !== null;
    if (second) clearPending();
    const press = { id: e.pointerId, generation: g.input.releaseGeneration, second };
    active.current = press; setDown(true); vibrate(); capture(e.currentTarget, e.pointerId);
    registerPress(e.pointerId, owner, (reason) => {
      if (active.current !== press) return;
      active.current = null; setDown(false);
      if (reason !== 'up' || !g.input.enabled || press.generation !== g.input.releaseGeneration) return;
      if (press.second) { g.input.tapV('crouch'); return; }
      pending.current = setTimeout(() => {
        pending.current = null; forgetDelayedPress(owner);
        if (g.input.enabled && press.generation === g.input.releaseGeneration) g.input.tapV('jump');
      }, DOUBLE_TAP_MS);
      registerDelayedPress(owner, clearPending);
    });
  };
  return <button className={`mui-btn main blue mui-jump ${down ? 'on' : ''}`} aria-label="Прыжок" aria-pressed={down}
    onPointerDown={start} onPointerUp={(e) => endOwnedPress(e.pointerId, owner, 'up', e.nativeEvent)}
    onPointerCancel={(e) => endOwnedPress(e.pointerId, owner, 'cancel', e.nativeEvent)}
    onLostPointerCapture={(e) => endOwnedPress(e.pointerId, owner, 'cancel', e.nativeEvent)}
    onContextMenu={(e) => e.preventDefault()}><span className="mui-ico"><MobileIcon name="jump" /></span></button>;
}

type Weapon = { id: string; name: string };
type Wheel = { items: Weapon[]; selected: string | null };

/** The slot at twelve o'clock is index zero; the rest run clockwise. */
export function weaponWheelIndex(x: number, y: number, cx: number, cy: number, count: number): number | null {
  if (![x, y, cx, cy].every(Number.isFinite) || !Number.isInteger(count) || count < 1 || Math.hypot(x - cx, y - cy) < 30) return null;
  const angle = (Math.atan2(x - cx, cy - y) + Math.PI * 2) % (Math.PI * 2);
  return Math.round(angle / (Math.PI * 2 / count)) % count;
}
function sector(index: number, count: number) {
  const step = Math.PI * 2 / count, gap = Math.min(.025, step / 12);
  const start = index * step - step / 2 + gap, end = index * step + step / 2 - gap;
  const point = (r: number, a: number) => `${200 + Math.sin(a) * r},${200 - Math.cos(a) * r}`;
  const large = end - start > Math.PI ? 1 : 0;
  return `M ${point(184, start)} A 184 184 0 ${large} 1 ${point(184, end)} L ${point(67, end)} A 67 67 0 ${large} 0 ${point(67, start)} Z`;
}
function WeaponGlyph({ id }: { id: string }) {
  // Monochrome silhouettes stay readable over the game world and do not rely
  // on platform-specific emoji. Different weapons retain distinct profiles.
  const shape = id === 'fists'
    ? 'M25 29 L25 19 Q25 12 31 12 Q36 12 37 17 Q38 10 44 10 Q50 10 50 17 Q52 11 58 12 Q64 13 63 20 Q66 15 71 18 L73 34 L67 50 L60 56 L35 56 L25 47 L18 37 Q15 30 20 27 Z'
    : id === 'knife' || id === 'machete'
      ? 'M12 43 L52 20 L80 13 Q80 24 68 31 L46 44 L41 39 L30 49 L24 45 L18 50 Z'
      : id === 'pistol' || id === 'revolver'
        ? 'M12 20 L73 20 L78 25 L73 31 L49 31 L45 37 L40 37 L37 55 L25 55 L28 33 L12 31 Z'
        : id === 'smg'
          ? 'M9 25 L29 25 L35 19 L59 19 L64 24 L82 24 L82 29 L62 29 L60 34 L52 34 L49 56 L40 56 L42 34 L31 34 L26 45 L19 45 L21 33 L9 32 Z'
          : id === 'shotgun'
            ? 'M5 24 L63 24 L85 21 L87 24 L70 29 L55 30 L50 34 L43 34 L36 43 L29 42 L31 34 L13 33 L6 38 L3 35 Z'
            : id === 'sniper'
              ? 'M4 25 L41 25 L44 20 L51 20 L53 25 L84 25 L91 23 L92 27 L56 29 L54 35 L44 35 L43 45 L36 45 L37 33 L25 32 L17 40 L8 40 L15 31 L4 30 Z'
              : 'M5 24 L25 25 L31 20 L48 20 L53 24 L84 24 L89 22 L90 27 L55 30 L51 34 L45 34 L43 51 L35 51 L37 34 L26 33 L19 40 L9 40 L16 31 L5 30 Z';
  return <svg className="mui-weapon-glyph" viewBox="0 0 96 64" aria-hidden="true"><path d={shape} />{id === 'revolver' && <circle cx="52" cy="26" r="5" />}{id === 'sniper' && <path d="M32 19 L52 19 L52 15 L35 15 Z" />}</svg>;
}

/** Hold, drag towards a sector and release. Releasing after a cancellation,
 * pause or lost capture never equips anything. */
export function WeaponWheel({ g, hud }: { g: Game; hud: HudState }) {
  const owner = useRef(Symbol('weapon-wheel')).current;
  const latest = useRef({ g, hud }); latest.current = { g, hud };
  const active = useRef<{ id: number; generation: number; startX: number; startY: number; timer: ReturnType<typeof setTimeout> | null; open: boolean; items: Weapon[]; selected: string | null } | null>(null);
  const [down, setDown] = useState(false);
  const [wheel, setWheel] = useState<Wheel | null>(null);
  const choose = (x: number, y: number) => {
    const a = active.current; if (!a?.open) return;
    const index = weaponWheelIndex(x, y, window.innerWidth / 2, window.innerHeight / 2, a.items.length);
    const selected = index === null ? null : a.items[index].id;
    if (a.selected !== selected) { a.selected = selected; setWheel({ items: a.items, selected }); }
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const a = active.current;
      if (!a || a.id !== e.pointerId || !a.open) return;
      if (!latest.current.g.input.enabled || a.generation !== latest.current.g.input.releaseGeneration) {
        endOwnedPress(a.id, owner, 'reset'); return;
      }
      choose(e.clientX, e.clientY);
    };
    window.addEventListener('pointermove', move, true);
    return () => {
      window.removeEventListener('pointermove', move, true);
      if (active.current?.timer !== null && active.current?.timer !== undefined) clearTimeout(active.current.timer);
      active.current = null; forgetOwnedPresses(owner);
    };
  }, [owner]);
  const start = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault(); e.stopPropagation();
    if (!g.input.enabled || active.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    // The jump timer and wheel hold timer are close together. Cancel a pending
    // tap as soon as wheel selection starts, not only after the wheel opens.
    cancelOtherDelayedPresses(owner);
    const a = { id: e.pointerId, generation: g.input.releaseGeneration, startX: e.clientX, startY: e.clientY, timer: null as ReturnType<typeof setTimeout> | null, open: false, items: [] as Weapon[], selected: null as string | null };
    active.current = a; setDown(true); capture(e.currentTarget, e.pointerId); vibrate();
    registerPress(e.pointerId, owner, (reason, event) => {
      if (active.current !== a) return;
      if (a.timer !== null) clearTimeout(a.timer);
      if (reason === 'up' && a.open && g.input.enabled && a.generation === g.input.releaseGeneration) {
        if (event && Number.isFinite(event.clientX) && Number.isFinite(event.clientY) && Math.hypot(event.clientX - a.startX, event.clientY - a.startY) > 3) choose(event.clientX, event.clientY);
        const owned = typeof g.ownedWeapons === 'function' ? g.ownedWeapons() : a.items.map((w) => w.id);
        if (a.selected && owned.includes(a.selected)) g.setWeapon(a.selected);
      }
      active.current = null; setDown(false); setWheel(null);
    });
    a.timer = setTimeout(() => {
      if (active.current !== a || !g.input.enabled || a.generation !== g.input.releaseGeneration) return;
      const current = latest.current;
      const owned = typeof current.g.ownedWeapons === 'function' ? current.g.ownedWeapons() : (current.hud.hotbar ?? []).map((w) => w.id);
      const entries = (current.hud.hotbar ?? []).filter((w) => owned.includes(w.id));
      a.items = entries.length ? entries.map(({ id, name }) => ({ id, name })) : [{ id: 'fists', name: 'Кулаки' }];
      a.selected = a.items.some((w) => w.id === current.hud.weapon) ? current.hud.weapon : null;
      a.open = true; a.timer = null;
      // Do not keep firing, accelerating or turning beneath the modal wheel.
      releaseOtherPresses(owner);
      setWheel({ items: a.items, selected: a.selected }); vibrate();
    }, WHEEL_HOLD_MS);
  };
  return <>
    <button className={`mui-btn mini mui-weapon ${down ? 'on' : ''}`} aria-label="Выбор оружия: удерживать" aria-pressed={down}
      onPointerDown={start} onPointerMove={(e) => { if (active.current?.id === e.pointerId) choose(e.clientX, e.clientY); }}
      onPointerUp={(e) => endOwnedPress(e.pointerId, owner, 'up', e.nativeEvent)}
      onPointerCancel={(e) => endOwnedPress(e.pointerId, owner, 'cancel', e.nativeEvent)}
      onLostPointerCapture={(e) => endOwnedPress(e.pointerId, owner, 'cancel', e.nativeEvent)}
      onContextMenu={(e) => e.preventDefault()}><span className="mui-ico"><MobileIcon name="weapon" /></span></button>
    {wheel && <div className="mui-wheel-layer" role="dialog" aria-label="Колесо оружия" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <div className="mui-wheel">
        <svg viewBox="0 0 400 400" aria-hidden="true">
          {wheel.items.length === 1
            ? <circle cx="200" cy="200" r="125.5" strokeWidth="117" className={wheel.selected === wheel.items[0].id ? 'selected' : ''} />
            : wheel.items.map((w, i) => <path key={w.id} d={sector(i, wheel.items.length)} className={wheel.selected === w.id ? 'selected' : ''} />)}
        </svg>
        {wheel.items.map((w, i) => {
          const a = i * Math.PI * 2 / wheel.items.length;
          return <div key={w.id} className={`mui-wheel-item ${wheel.selected === w.id ? 'selected' : ''}`} style={{ left: `${50 + Math.sin(a) * 31}%`, top: `${50 - Math.cos(a) * 31}%` }}>
            <WeaponGlyph id={w.id} /><small>{w.name}</small>
          </div>;
        })}
        <div className="mui-wheel-center"><b>{wheel.items.find((w) => w.id === wheel.selected)?.name ?? 'Выберите'}</b><small>Отпустите палец</small></div>
      </div>
    </div>}
  </>;
}
