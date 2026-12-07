import type { KioskOwn } from './state';

export const KIOSK_BALANCE_LIMIT = 2_147_483_647;

/** Advances a kiosk using whole periods. Invalid records are left untouched. */
export function advanceKioskIncome(k: KioskOwn, income: number, periodMs: number, maxPeriods: number, now: number): boolean {
  if (!Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(k.last) || k.last < 0 ||
      !Number.isSafeInteger(k.acc) || k.acc < 0 || !Number.isSafeInteger(income) || income <= 0 ||
      !Number.isSafeInteger(periodMs) || periodMs <= 0 || !Number.isSafeInteger(maxPeriods) || maxPeriods <= 0 ||
      !Number.isSafeInteger(income * maxPeriods)) return false;
  if (k.closed) { k.last = now; return true; }
  if (now <= k.last) return true; // A backwards clock cannot generate a second payout.
  const periods = Math.floor((now - k.last) / periodMs);
  if (!periods) return true;
  const cap = income * maxPeriods;
  // Existing legacy balances above the current cap are never discarded.
  const remaining = Math.max(0, cap - k.acc);
  const earned = Math.min(remaining, Math.min(periods, maxPeriods) * income);
  k.acc += earned;
  k.last += periods * periodMs;
  return true;
}

/** Calculate the complete payout before changing anything; never discard overflow. */
export function kioskPayout(kiosks: KioskOwn[], balance: number, id?: number):
  | { ok: true; amount: number; entries: KioskOwn[] }
  | { ok: false; reason: 'invalid' | 'limit' } {
  if (!Number.isSafeInteger(balance) || balance < 0 || balance > KIOSK_BALANCE_LIMIT) return { ok: false, reason: 'invalid' };
  const entries: KioskOwn[] = [];
  const seen = new Set<number>();
  let amount = 0;
  for (const k of kiosks) {
    if (!k || !Number.isSafeInteger(k.id) || k.id < 0 || seen.has(k.id)) return { ok: false, reason: 'invalid' };
    seen.add(k.id);
    if (id !== undefined && k.id !== id) continue;
    if (!Number.isSafeInteger(k.acc) || k.acc < 0) return { ok: false, reason: 'invalid' };
    if (k.acc > KIOSK_BALANCE_LIMIT - balance - amount) return { ok: false, reason: 'limit' };
    entries.push(k);
    amount += k.acc;
  }
  return { ok: true, amount, entries };
}
