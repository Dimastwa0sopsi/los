import type { KioskOwn } from './state';
import { KIOSK_HOURLY_INCOME, KIOSK_LEGACY_MAX_PERIODS, KIOSK_LEGACY_PERIOD, KIOSK_PERIOD } from './data';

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

/** Settle legacy per-minute income once, then accrue the fixed hourly amount.
 * The old cash balance is preserved, including amounts above today's limit.
 * At the limit uncredited periods stay in `last` and can be collected later;
 * a stopped or backwards clock cannot create a duplicate payment. */
export function advanceHourlyKioskIncome(k: KioskOwn, legacyIncome: number, now: number): boolean {
  if (k.incomeVersion !== undefined && k.incomeVersion !== 2) return false;
  if (k.incomeVersion === undefined) {
    const oldLast = k.last;
    if (!advanceKioskIncome(k, legacyIncome, KIOSK_LEGACY_PERIOD * 1000, KIOSK_LEGACY_MAX_PERIODS, now)) return false;
    // Any remaining fraction belongs to the old minute-based schedule. Start
    // the new schedule now; never count the same interval at both rates. A
    // backwards clock must not move even a closed legacy kiosk's time back.
    k.last = Math.max(oldLast, k.last, now);
    k.incomeVersion = 2;
    return true;
  }
  if (!Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(k.last) || k.last < 0 ||
      !Number.isSafeInteger(k.acc) || k.acc < 0) return false;
  if (k.closed) { k.last = Math.max(k.last, now); return true; }
  if (now <= k.last) return true;
  const periodMs = KIOSK_PERIOD * 1000;
  const periods = Math.floor((now - k.last) / periodMs);
  const credit = Math.min(periods, Math.max(0, Math.floor((KIOSK_BALANCE_LIMIT - k.acc) / KIOSK_HOURLY_INCOME)));
  k.acc += credit * KIOSK_HOURLY_INCOME;
  k.last += credit * periodMs;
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
