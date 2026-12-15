// Состояние игры, экономика, сохранение с версионированием и миграцией
import type { Documents } from './documents';
import { validCourierProfile } from './courier';
import { readSoloKioskLogistics, type SoloKioskLogistics } from './kioskStockSolo';
import type { CustodyState } from './policeCustodyLab';
import { SOSNOVKA_DZ, inOldSosnovka } from './sosnovka';
import { SAVE_KEY, SAVE_KEY_ONLINE, SAVE_VERSION, START_MONEY, RNG } from './config';
import { type Look, type Tuning, defaultLook, defaultTuning, ITEMS, VEHICLES, SELLER_NAMES } from './data';

export interface OwnedVehicle {
  uid: string; type: string; color: string; tuning: Tuning; condition: number; mileage: number; year: number; fuel: number;
  /** y is optional for older saves; retained so elevated parking can be restored. */
  pos: { x: number; z: number; a: number; y?: number } | null; missing: string[]; paid: number; locked?: boolean;
  /** загрязнение кузова 0 (чисто) … 1 (по уши в грязи) — смывается на автомойке */
  dirt?: number;
  /** куплен и установлен комплект гидравлической подвески */
  hydro?: boolean;
  /** Хранилище одиночной игры; онлайн-перенос пока не подключён. */
  trunk?: Record<string,number>;
  /** Текст на боках автобуса или грузовика. */
  sideText?: string;
  /** Самокат, оставленный в конкретном помещении. pos остаётся уличным
   * запасным положением для старых клиентов и эвакуатора. */
  scooterIndoor?: { location: Location; x: number; z: number; a: number; y: number };
}
/** услуги города: залоги в ломбарде, садок, платная парковка, штрафстоянка */
export interface PawnTicket { id: string; item: string; n: number; pay: number; buy: number; t: number }
export interface PendingDelivery {
  kind: 'food' | 'store'; due: number; items: string[]; place?: string;
  /** Optional player delivery, owned by the authenticated account and ledger.
   * Old paid, timed orders omit this and retain their original behaviour. */
  online?: { id: string; from: number };
}
export function validPlayerDeliveryId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
}
export interface SvcState {
  pawn?: PawnTicket[]; fish?: number; parkUntil?: number; parkFee?: number; impound?: { uid: string; t: number } | null;
  slotSpins?: number; slotWin?: number;
  /** Paid orders belong to this snapshot, even across a mode switch or reload. */
  deliveries?: PendingDelivery[];
}
export function validPendingDeliveries(value: unknown): value is PendingDelivery[] {
  return Array.isArray(value) && value.every(d => d && typeof d === 'object' && !Array.isArray(d)
    && (d.kind === 'food' || d.kind === 'store') && Number.isSafeInteger(d.due) && d.due >= 0
    && Array.isArray(d.items) && d.items.length > 0 && d.items.every((item: unknown) => typeof item === 'string' && Object.prototype.hasOwnProperty.call(ITEMS, item))
    && (d.place === undefined || typeof d.place === 'string')
    && (d.online === undefined || (!!d.online && typeof d.online === 'object' && !Array.isArray(d.online)
      && validPlayerDeliveryId(d.online.id) && Number.isSafeInteger(d.online.from) && d.online.from >= 0 && d.online.from <= 100000
      && d.kind === 'store' && d.due === Number.MAX_SAFE_INTEGER && typeof d.place === 'string' && d.place.length <= 80 && d.items.length <= 20)));
}
export interface Location { b: number; unit?: number; sub?: number }
export function validScooterIndoor(value: unknown): value is NonNullable<OwnedVehicle['scooterIndoor']> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>, l = p.location;
  if (!l || typeof l !== 'object' || Array.isArray(l)) return false;
  const loc = l as Record<string, unknown>;
  return ['x', 'z', 'a', 'y'].every(k => typeof p[k] === 'number' && Number.isFinite(p[k]) && Math.abs(p[k] as number) < 20000)
    && Number.isSafeInteger(loc.b) && (loc.b as number) >= 0
    && ['unit', 'sub'].every(k => loc[k] === undefined || (Number.isSafeInteger(loc[k]) && (loc[k] as number) >= 0));
}
export interface KioskOwn {
  id: number; last: number; acc: number; closed?: boolean; incomeVersion?: 2;
  /** Склад и оплаченная поставка только одиночного сохранения. */
  soloLogistics?: SoloKioskLogistics;
}
export interface StoredPlate { number: string; front: boolean; back: boolean }
export interface CameraFine { id: string; amount: number; reason: 'speed' | 'no_plate'; speed: number; limit: number; time: number }
export interface GameState {
  version: number; money: number; health: number; food: number; water: number; energy: number;
  look: Look; inventory: Record<string, number>; ammo: number;
  properties: string[]; fridges: Record<string, Record<string, number>>; garages: number[];
  /** Installed computer speaker per owned dwelling. */
  homeSpeakers?: Record<string,string>;
  vehicles: OwnedVehicle[]; kiosks: KioskOwn[]; promoUsed: boolean;
  wanted: number; pos: { x: number; z: number; a: number }; location: Location | null; gameTime: number; playTime: number;
  /** Локальное задержание в одиночной игре; не является защитой онлайн-режима. */
  soloCustody?: CustodyState;
  cameraFines?: CameraFine[];
  /** Одиночная награда и время возвращения хомяка; не серверная защита. */
  hamsterRewardClaimed?: boolean; hamsterHiddenUntil?: number;
  /** Номерные таблички одиночного сохранения; не серверный реестр. */
  plateInventory?: StoredPlate[];
  lastCar: string | null; created: boolean; nick?: string; mag?: number; ammoBy?: Record<string, number>; magBy?: Record<string, number>;
  plants?: Record<string, { crop: string; t: number }>; apps?: string[]; dms?: Record<string, { me: boolean; text: string; t: number }[]>; unread?: Record<string, number>; limited?: string[]; officeJob?: boolean; officeDone?: number; farmJob?: boolean; mineJob?: boolean; mineCoal?: number; mineDepth?: boolean; phoneNum?: string; contacts?: Record<string, string>; quest?: { step: number; done?: boolean; kills?: number }; trucker?: boolean; createdAt?: number;
  locks?: Record<string, boolean>; spawnHome?: string; customized?: boolean; svc?: SvcState;
  listings?: { slot: number; uid: string; price: number; t: number }[];
  /** Deployed camp belongs to this account and can be packed back into inventory. */
  camp?: import('./camping').CampPosition | null;
  /** Паспорт и лицензии, полученные в мэрии. */
  documents?: Documents;
  /** активированные промокоды (раньше был один флаг promoUsed) */
  promos?: string[];
  /** ежедневный бонус: когда последний раз забирали */
  lastBonus?: number;
  /** страховка (техосмотр): скидка на ремонт в автосервисе */
  insuredUntil?: number;
  /** Счёт только одиночной игры. В онлайне баланс хранится в серверном реестре. */
  localBank?: number;
  /** последний баланс, который прислал сервер (нужен для слияния денег без потерь) */
  serverMoney?: number;
  /** открытые достижения */
  ach?: string[];
  /** прогресс ежедневных заданий (за день d) */
  today?: { d: string; drive: number; earn: number; race: number; crime: number; claimed: string[] };
  /** лучшее время уличной гонки, сек */
  raceBest?: number;
  /** купленная одежда: переодеваться можно где угодно через инвентарь */
  wardrobe?: string[];
  /** Обычная одежда сохнет пять реальных минут; комплект в кабинке хранится отдельно. */
  wetClothes?: import('./beachClothes').WetClothes;
  beachOutfit?: import('./beachClothes').BeachOutfit;
  /** Courier employment and orders belong to this save slot. */
  courier?: import('./courier').CourierProfile;
  /** Позиции перенесены при смещении Сосновки (один раз). */
  sosnovkaShifted?: boolean;
}
export function newState(gender: 'm' | 'f', spawn: { x: number; z: number; a: number }): GameState {
  return {
    version: SAVE_VERSION, money: START_MONEY, health: 100, food: 80, water: 80, energy: 90, look: defaultLook(gender),
    inventory: { water: 2, sandwich: 1 }, ammo: 0, properties: [], fridges: {}, garages: [], vehicles: [], kiosks: [],
    sosnovkaShifted: true, promoUsed: false, wanted: 0, pos: { ...spawn }, location: null, gameTime: 9 * 60, playTime: 0, lastCar: null, created: true,
  };
}
/** ключ онлайн-сохранения конкретного ника: у каждого ника в онлайне свой прогресс */
export function onlineSaveKey(nick?: string | null): string {
  const n = (nick ?? '').trim().toLowerCase().replace(/[^\p{L}\p{N}_\-.]/gu, '').slice(0, 16);
  return n ? `${SAVE_KEY_ONLINE}_${n}` : SAVE_KEY_ONLINE;
}
/** ники, у которых есть свой онлайн-прогресс */
export function onlineNicks(): string[] {
  const out: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(SAVE_KEY_ONLINE + '_')) out.push(k.slice(SAVE_KEY_ONLINE.length + 1));
    }
  } catch { /* приватный режим */ }
  return out;
}
export function hasSave(online = false, nick?: string | null): boolean {
  try {
    if (!online) return !!localStorage.getItem(SAVE_KEY);
    if (localStorage.getItem(onlineSaveKey(nick))) return true;
    // старый общий онлайн-слот считаем сохранением только для своего ника
    const raw = localStorage.getItem(SAVE_KEY_ONLINE);
    if (!raw) return false;
    const owner = String((JSON.parse(raw) as Partial<GameState>).nick ?? '').trim().toLowerCase();
    return !owner || owner === (nick ?? '').trim().toLowerCase();
  } catch { return false; }
}
/** Distinguish an empty slot from a damaged or inaccessible one: starting a
 * new world over the latter would destroy progress when it is next saved. */
export function readSoloSave():
  | { status: 'ok'; state: GameState }
  | { status: 'empty' | 'invalid' | 'unavailable' } {
  let raw: string | null;
  try { raw = localStorage.getItem(SAVE_KEY); }
  catch { return { status: 'unavailable' }; }
  if (raw === null) return { status: 'empty' };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!usableSoloSnapshot(parsed)) return { status: 'invalid' };
    const state = migrate(parsed as Partial<GameState>);
    return state ? { status: 'ok', state } : { status: 'invalid' };
  } catch { return { status: 'invalid' }; }
}

/** Preflight the fields migration would otherwise replace or discard. Older
 * snapshots may omit fields that migrate() supplies, but an incompatible newer
 * version, broken values or an unknown vehicle must remain untouched. */
function usableSoloSnapshot(value: unknown): value is Partial<GameState> {
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const quantities = (v: unknown) => object(v) && Object.values(v).every(n => number(n) && n >= 0);
  const strings = (v: unknown) => Array.isArray(v) && v.every(item => typeof item === 'string');
  const position = (v: unknown) => object(v) && ['x', 'z', 'a'].every(k => number(v[k])) && (v.y === undefined || number(v.y));
  if (!object(value)) return false;
  const s = value;
  if (!number(s.money) || s.money < 0) return false;
  if (s.version !== undefined && (!Number.isSafeInteger(s.version) || (s.version as number) < 0 || (s.version as number) > SAVE_VERSION)) return false;
  for (const key of ['health', 'food', 'water', 'energy'] as const) if (s[key] !== undefined && !number(s[key])) return false;
  if (s.look !== undefined && (!object(s.look) || (s.look.gender !== undefined && s.look.gender !== 'm' && s.look.gender !== 'f'))) return false;
  for (const key of ['inventory', 'ammoBy', 'magBy'] as const) if (s[key] !== undefined && !quantities(s[key])) return false;
  if (s.fridges !== undefined && (!object(s.fridges) || !Object.values(s.fridges).every(quantities))) return false;
  if (s.pos !== undefined && !position(s.pos)) return false;
  if (s.location !== undefined && s.location !== null && (!object(s.location) || !Number.isSafeInteger(s.location.b) || (s.location.b as number) < 0)) return false;
  for (const key of ['properties', 'promos', 'apps', 'limited', 'wardrobe'] as const) if (s[key] !== undefined && !strings(s[key])) return false;
  if (s.garages !== undefined && (!Array.isArray(s.garages) || s.garages.some(id => !Number.isSafeInteger(id) || id < 0))) return false;
  if (s.kiosks !== undefined && (!Array.isArray(s.kiosks) || s.kiosks.some(k => !object(k) || !Number.isSafeInteger(k.id) || (k.id as number) < 0 || !number(k.last) || !number(k.acc) || !readSoloKioskLogistics(k.soloLogistics)))) return false;
  if (s.localBank !== undefined && (!Number.isSafeInteger(s.localBank) || (s.localBank as number) < 0 || (s.localBank as number) > 2147483647)) return false;
  if (s.quest !== undefined && (!object(s.quest) || !Number.isSafeInteger(s.quest.step) || (s.quest.step as number) < 0)) return false;
  if (s.svc !== undefined && (!object(s.svc) || (s.svc.deliveries !== undefined && !validPendingDeliveries(s.svc.deliveries)))) return false;
  if (s.courier !== undefined && !validCourierProfile(s.courier)) return false;
  if (s.vehicles !== undefined && (!Array.isArray(s.vehicles) || s.vehicles.some(v =>
    !object(v) || typeof v.type !== 'string' || !Object.prototype.hasOwnProperty.call(VEHICLES, v.type)
    || (v.uid !== undefined && typeof v.uid !== 'string') || (v.pos !== undefined && v.pos !== null && !position(v.pos))
    || (v.tuning !== undefined && !object(v.tuning)) || (v.missing !== undefined && !strings(v.missing))
    || (v.trunk !== undefined && !quantities(v.trunk))
    || (v.scooterIndoor !== undefined && (VEHICLES[v.type].body !== 'scooter' || !validScooterIndoor(v.scooterIndoor)))
    || ['condition', 'mileage', 'year', 'fuel', 'paid'].some(key => v[key] !== undefined && !number(v[key]))))) return false;
  return true;
}

export function loadState(online = false, nick?: string | null): GameState | null {
  try {
    if (!online) {
      const result = readSoloSave();
      return result.status === 'ok' ? result.state : null;
    }
    const key = onlineSaveKey(nick);
    let raw = localStorage.getItem(key);
    if (!raw) {
      // одноразовый перенос старого общего онлайн-слота: забирает только его владелец
      const legacy = localStorage.getItem(SAVE_KEY_ONLINE);
      if (legacy) {
        const parsed = JSON.parse(legacy) as Partial<GameState>;
        const owner = String(parsed.nick ?? '').trim().toLowerCase();
        const me = (nick ?? '').trim().toLowerCase();
        if (!owner || owner === me) {
          if (!owner && nick) parsed.nick = nick;
          raw = JSON.stringify(parsed);
          localStorage.setItem(key, raw);
          if (!owner && nick) localStorage.setItem(SAVE_KEY_ONLINE, raw);
        }
      }
    }
    if (!raw) return null;
    return migrate(JSON.parse(raw) as Partial<GameState> & { version?: number });
  } catch { return null; }
}
/** безопасная миграция: недостающие поля заполняются, старые позиции сбрасываются */
export function migrate(s: Partial<GameState>): GameState | null {
  if (!s || typeof s !== 'object') return null;
  const base = newState(s.look?.gender === 'f' ? 'f' : 'm', s.pos ?? { x: 516, z: 491.5, a: Math.PI });
  const out: GameState = { ...base, ...s } as GameState;
  if ((s.version ?? 0) < SAVE_VERSION) {
    // старые сохранения: интерьер мог отсутствовать — выводим игрока на улицу у точки появления
    out.location = null;
    out.pos = base.pos;
    out.vehicles = (out.vehicles ?? []).filter((v) => VEHICLES[v.type]).map((v) => ({ ...v, tuning: { ...defaultTuning(), ...(v.tuning ?? {}) }, missing: v.missing ?? [], pos: null }));
  }
  // миграция боеприпасов на новую систему оружия
  if (!out.ammoBy) { out.ammoBy = { p: (out.ammo ?? 0) }; out.magBy = { pistol: out.mag ?? 0 }; out.ammo = 0; out.mag = 0; }
  // промокоды: переносим старый флаг promoUsed в список
  if (!Array.isArray(out.promos)) out.promos = s.promoUsed ? ['8585'] : [];
  // Удаляем устаревший формат штрафов; новые штрафы камер хранятся отдельно.
  delete (out as unknown as Record<string, unknown>).fines;
  if (!s.sosnovkaShifted) {
    if (out.pos && inOldSosnovka(out.pos.x, out.pos.z)) out.pos = { ...out.pos, z: out.pos.z + SOSNOVKA_DZ };
    out.vehicles = (out.vehicles ?? []).map(v => v.pos && inOldSosnovka(v.pos.x, v.pos.z)
      ? { ...v, pos: { ...v.pos, z: v.pos.z + SOSNOVKA_DZ } } : v);
  }
  out.sosnovkaShifted = true;
  out.version = SAVE_VERSION;
  out.inventory = out.inventory ?? {};
  out.fridges = out.fridges ?? {};
  out.look = { ...defaultLook(out.look?.gender ?? 'm'), ...(out.look ?? {}) };
  if (!(out.inventory.mask > 0)) out.look.mask = false;
  for (const k of ['money', 'health', 'food', 'water', 'energy'] as const) if (typeof out[k] !== 'number' || !isFinite(out[k])) out[k] = base[k];
  out.vehicles = (out.vehicles ?? []).filter((v) => VEHICLES[v.type]);
  for (const v of out.vehicles) if (v.scooterIndoor !== undefined && (VEHICLES[v.type].body !== 'scooter' || !validScooterIndoor(v.scooterIndoor))) delete v.scooterIndoor;
  return out;
}
export function saveState(s: GameState, online = false, nick?: string | null): boolean {
  try { localStorage.setItem(online ? onlineSaveKey(nick ?? s.nick) : SAVE_KEY, JSON.stringify(s)); return true; }
  catch { return false; /* квота, запрет хранилища или ошибка сериализации */ }
}
export function resetSave(online = false, nick?: string | null) {
  try { localStorage.removeItem(online ? onlineSaveKey(nick) : SAVE_KEY); } catch { /* */ }
}

// ---------- экономика авто ----------
const CUR_YEAR = 2026;
export function carValue(type: string, year: number, mileage: number, condition: number): number {
  const spec = VEHICLES[type]; if (!spec) return 0;
  const base = spec.price || 5000;
  const age = Math.max(0, CUR_YEAR - year);
  const ageF = spec.old ? Math.max(0.55, 1 - age * 0.004) : Math.max(0.3, 1 - age * 0.06);
  const milF = Math.max(0.5, 1 - mileage / 600000);
  const condF = 0.35 + 0.65 * Math.max(0, Math.min(1, condition));
  return Math.round(base * ageF * milF * condF);
}
export function repairCost(v: { type: string; year: number; mileage: number; condition: number; missing?: string[] }) {
  const full = carValue(v.type, v.year, v.mileage, 1);
  return Math.round(full * (1 - v.condition) * 0.4 + (v.missing?.length ?? 0) * 120);
}
export interface MarketOffer { id: string; type: string; color: string; year: number; mileage: number; condition: number; price: number; seller: string }
/** предложения авторынка — меняются каждые 10 минут реального времени */
export function marketOffers(period: number): MarketOffer[] {
  const r = new RNG(9000 + period);
  const types = Object.values(VEHICLES).filter((v) => v.forSale === 'dealer' || v.forSale === 'market').filter((v) => v.body !== 'heli' && v.price < 120000);
  const out: MarketOffer[] = [];
  for (let i = 0; i < 8; i++) {
    const sp = r.pick(types);
    const year = sp.old ? r.int(1982, 1999) : r.int(2008, 2024);
    const mileage = Math.round(r.range(20000, 320000) / 1000) * 1000;
    const condition = Math.round(r.range(0.3, 0.95) * 100) / 100;
    const val = carValue(sp.id, year, mileage, condition);
    const margin = r.range(0.82, 1.12); // иногда выгодно, иногда переплата
    out.push({ id: `${period}-${i}`, type: sp.id, color: r.pick(sp.colors), year, mileage, condition, price: Math.max(500, Math.round((val * margin) / 50) * 50), seller: r.pick(SELLER_NAMES) });
  }
  return out;
}
/** спрос на модель: колеблется во времени 0.85..1.15 */
export function demand(type: string, period: number) {
  const r = new RNG(type.length * 131 + period * 7);
  return 0.85 + r.next() * 0.3;
}
export function sellPrice(v: OwnedVehicle, period: number) {
  return Math.round(carValue(v.type, v.year, v.mileage, v.condition) * demand(v.type, period) * 0.9);
}
export const uid = () => Math.random().toString(36).slice(2, 10);
