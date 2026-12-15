/** Stock in the local solo save only. Online business assets still require a
 * server registry and are deliberately not read or written by this module. */
export const KIOSK_STOCK_CAPACITY = 1000;
export const KIOSK_SUPPLY_UNIT_COST = 10;
export const KIOSK_STOCK_MONEY_LIMIT = 2_147_483_647;

export interface SoloKioskLogistics {
  version: 1;
  stock: number;
  /** Monotonic within this kiosk, so an old trip can't deliver a later order. */
  serial: number;
  pending?: { serial: number; qty: number };
}
export interface SoloKioskTrip { kiosk: number; serial: number; qty: number }

/** Missing data means an older kiosk with an empty warehouse, not lost cash.
 * Unknown or malformed data is rejected instead of being silently replaced. */
export function readSoloKioskLogistics(value: unknown): SoloKioskLogistics | null {
  if (value === undefined) return {version:1, stock:0, serial:0};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => !['version','stock','serial','pending'].includes(key)) || v.version !== 1
      || !Number.isSafeInteger(v.stock) || (v.stock as number) < 0 || (v.stock as number) > KIOSK_STOCK_CAPACITY
      || !Number.isSafeInteger(v.serial) || (v.serial as number) < 0) return null;
  let pending: SoloKioskLogistics['pending'];
  if (v.pending !== undefined) {
    if (!v.pending || typeof v.pending !== 'object' || Array.isArray(v.pending)) return null;
    const p = v.pending as Record<string, unknown>;
    if (Object.keys(p).sort().join(',') !== 'qty,serial' || !Number.isSafeInteger(p.serial) || (p.serial as number) < 1
        || (p.serial as number) !== v.serial || !Number.isSafeInteger(p.qty) || (p.qty as number) < 1
        || (p.qty as number) > KIOSK_STOCK_CAPACITY || (v.stock as number) + (p.qty as number) > KIOSK_STOCK_CAPACITY) return null;
    pending = {serial:p.serial as number, qty:p.qty as number};
  }
  return {version:1,stock:v.stock as number,serial:v.serial as number,...(pending ? {pending} : {})};
}
