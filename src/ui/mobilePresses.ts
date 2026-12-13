// Pointer ownership is shared by the joystick, buttons and gesture controls.
// Delete an entry before invoking its callback: callbacks can themselves reset
// input or register a new finger. A cancellation is never a successful tap.
export type ReleaseReason = 'up' | 'cancel' | 'reset';
type Press = { owner: symbol; end: (reason: ReleaseReason, event?: PointerEvent) => void };
const presses = new Map<number, Press>();
const delayed = new Map<symbol, () => void>();
let bound = false;

/** A released finger can still have a delayed gesture (e.g. single jump). */
export function registerDelayedPress(owner: symbol, cancel: () => void) { delayed.set(owner, cancel); }
export function forgetDelayedPress(owner: symbol) { delayed.delete(owner); }
/** Cancel pending taps immediately, without releasing held movement controls. */
export function cancelOtherDelayedPresses(owner: symbol) { cancelDelayed(owner); }
function cancelDelayed(owner?: symbol) {
  for (const [key, cancel] of [...delayed]) {
    if (key === owner) continue;
    delayed.delete(key);
    try { cancel(); } catch { /* cancel other gestures too */ }
  }
}

function finish(id: number, reason: ReleaseReason, event?: PointerEvent) {
  const press = presses.get(id);
  if (!press) return;
  presses.delete(id);
  try { press.end(reason, event); } catch { /* release other fingers too */ }
}
export function releaseAllPresses() {
  for (const id of [...presses.keys()]) finish(id, 'reset');
  cancelDelayed();
}
export function releaseOtherPresses(owner: symbol) {
  for (const [id, press] of [...presses]) if (press.owner !== owner) finish(id, 'reset');
  cancelDelayed(owner);
}
export function registerPress(id: number, owner: symbol, end: Press['end']) {
  bindGlobalRelease();
  // Pointer IDs can be reused after a browser loses a previous release.
  finish(id, 'cancel');
  presses.set(id, { owner, end });
}
export function endOwnedPress(id: number, owner: symbol, reason: ReleaseReason, event?: PointerEvent) {
  if (presses.get(id)?.owner === owner) finish(id, reason, event);
}
export function forgetOwnedPresses(owner: symbol) {
  for (const [id, press] of presses) if (press.owner === owner) presses.delete(id);
}
export function bindGlobalRelease() {
  if (bound || typeof window === 'undefined') return;
  bound = true;
  window.addEventListener('pointerup', (e) => finish(e.pointerId, 'up', e), true);
  window.addEventListener('pointercancel', (e) => finish(e.pointerId, 'cancel', e), true);
  window.addEventListener('blur', releaseAllPresses);
  window.addEventListener('pagehide', releaseAllPresses);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAllPresses(); });
}
