import { useEffect, useRef } from 'react';
import type { Game } from '../game/game';
import { endOwnedPress, forgetOwnedPresses, registerPress } from './mobilePresses';

/** Camera mode has one independent drag; a second finger cannot replace it. */
export function MobileCameraLook({ g }: { g: Game }) {
  const owner = useRef(Symbol('camera-look')).current;
  const pointer = useRef<{ id: number; x: number; y: number; generation: number } | null>(null);
  useEffect(() => {
    const reset = () => { if (pointer.current) endOwnedPress(pointer.current.id, owner, 'reset'); pointer.current = null; };
    const unsub = g.input.subscribeRelease?.(reset);
    return () => { unsub?.(); forgetOwnedPresses(owner); pointer.current = null; };
  }, [g, owner]);
  return <div className="lg-touch"><div className="lg-look" style={{ left: 0 }}
    onPointerDown={(e) => {
      if (!g.input.enabled || pointer.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      const id = e.pointerId;
      registerPress(id, owner, () => { if (pointer.current?.id === id) pointer.current = null; });
      pointer.current = { id, x: e.clientX, y: e.clientY, generation: g.input.releaseGeneration };
      try { e.currentTarget.setPointerCapture(id); } catch { /* window release remains a fallback */ }
    }}
    onPointerMove={(e) => {
      const p = pointer.current;
      if (!p || p.id !== e.pointerId) return;
      if (!g.input.enabled || p.generation !== g.input.releaseGeneration || !Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) { endOwnedPress(p.id, owner, 'reset'); return; }
      g.input.lookDX += e.clientX - p.x; g.input.lookDY += e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
    }}
    onPointerUp={(e) => endOwnedPress(e.pointerId, owner, 'up', e.nativeEvent)}
    onPointerCancel={(e) => endOwnedPress(e.pointerId, owner, 'cancel', e.nativeEvent)}
    onLostPointerCapture={(e) => endOwnedPress(e.pointerId, owner, 'cancel', e.nativeEvent)}
  /></div>;
}
