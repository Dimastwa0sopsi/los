import type { Look } from './data';
import type { Building } from './worldgen';

/** The local generator also works in solo. Player orders use the optional
 * authenticated server ledger and must never be inferred from chat messages. */
export const COURIER_COMPANIES = {
  yandostavka: { name: 'Яндоставка', color: '#facc15', dark: '#a16207' },
  raketa: { name: 'Ракета Экспресс', color: '#dc2626', dark: '#7f1d1d' },
  volnah: { name: 'Волна Доставка', color: '#075985', dark: '#0c4a6e' },
} as const;
export type CourierCompany = keyof typeof COURIER_COMPANIES;
export const COURIER_CAPACITY = 5;
export const COURIER_SCOOTER_RATE = 3;
export const COURIER_HOLD_SECONDS = 1.5;
export type CourierOrder = { id: string; from: number; to: number; unit: number; pay: number; stage: 'pickup' | 'drop'; online?: { buyer: string } };
export type PlayerDeliveryStatus = 'open' | 'claimed' | 'picked' | 'delivered' | 'fallback';
export type PlayerDeliveryView = {id:string;buyer:string;from:number;place:string;pay:number;status:PlayerDeliveryStatus;created:number};
export type PlayerDeliveryLists = {revision:number;available:PlayerDeliveryView[];assigned:PlayerDeliveryView[];purchases:PlayerDeliveryView[]};
const playerDeliveryId = (v: unknown): v is string => typeof v==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const playerName = (v: unknown): v is string => typeof v==='string' && /^[\p{L}\p{N} _.-]{2,16}$/u.test(v);
/** Treat a malformed or partial server list as unavailable, never as empty. */
export function parsePlayerDeliveryLists(raw: unknown): PlayerDeliveryLists | null {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) return null;
  const r=raw as Record<string,unknown>;
  if (!Number.isSafeInteger(r.revision) || (r.revision as number)<0) return null;
  const parse=(value:unknown,max:number,statuses:PlayerDeliveryStatus[]):PlayerDeliveryView[]|null=>{
    if (!Array.isArray(value) || value.length>max) return null;
    const ids=new Set<string>(), out:PlayerDeliveryView[]=[];
    for (const o of value) {
      if (!o || typeof o!=='object' || !playerDeliveryId(o.id) || ids.has(o.id) || !playerName(o.buyer)
        || !Number.isSafeInteger(o.from) || o.from<0 || o.from>100000 || typeof o.place!=='string' || o.place.length>80
        || !Number.isSafeInteger(o.pay) || o.pay<1 || o.pay>10000 || !statuses.includes(o.status)
        || !Number.isSafeInteger(o.created) || o.created<0) return null;
      ids.add(o.id); out.push({id:o.id,buyer:o.buyer,from:o.from,place:o.place,pay:o.pay,status:o.status,created:o.created});
    }
    return out;
  };
  const available=parse(r.available,40,['open']), assigned=parse(r.assigned,5,['claimed','picked','delivered']), purchases=parse(r.purchases,5,['open','claimed','picked','delivered','fallback']);
  return available && assigned && purchases ? {revision:r.revision as number,available,assigned,purchases} : null;
}
export type SavedClothes = Pick<Look, 'top' | 'topColor' | 'bottom' | 'bottomColor' | 'shoes'>;
export type CourierProfile = {
  company: CourierCompany;
  wearing: boolean;
  previous?: SavedClothes;
  orders: CourierOrder[];
  selected?: string;
  completed: number;
};
export function isCourierCompany(value: unknown): value is CourierCompany {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(COURIER_COMPANIES, value);
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Reject malformed saved jobs rather than silently erasing a player's orders. */
export function validCourierProfile(value: unknown): value is CourierProfile {
  if (!object(value) || !isCourierCompany(value.company) || typeof value.wearing !== 'boolean'
    || !Number.isSafeInteger(value.completed) || (value.completed as number) < 0
    || !Array.isArray(value.orders) || value.orders.length > COURIER_CAPACITY) return false;
  if (value.previous !== undefined && (!object(value.previous) || !['top', 'topColor', 'bottom', 'bottomColor', 'shoes']
    .every(k => typeof (value.previous as Record<string, unknown>)[k] === 'string'))) return false;
  if (value.wearing && !value.previous) return false;
  const ids = new Set<string>();
  for (const order of value.orders) {
    if (!object(order) || typeof order.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(order.id) || ids.has(order.id)
      || !Number.isSafeInteger(order.from) || (order.from as number) < 0
      || !Number.isSafeInteger(order.to) || (order.to as number) < 0
      || !Number.isSafeInteger(order.unit) || (order.unit as number) < 0 || (order.unit as number) > 3
      || !Number.isSafeInteger(order.pay) || (order.pay as number) < 1 || (order.pay as number) > 10000
      || (order.stage !== 'pickup' && order.stage !== 'drop')
      || (order.online !== undefined && (!object(order.online) || !playerName(order.online.buyer) || !playerDeliveryId(order.id)
        || order.to!==order.from || order.unit!==0))) return false;
    ids.add(order.id);
  }
  return value.selected === undefined || (typeof value.selected === 'string' && ids.has(value.selected));
}
export function selectedCourierOrder(profile?: CourierProfile): CourierOrder | undefined {
  return profile?.orders.find(o => o.id === profile.selected) ?? profile?.orders[0];
}
/** Pick a real enterable shop and an apartment with a reachable hall. */
export function makeCourierOrder(buildings: Building[], x: number, z: number, random: () => number, id: string): CourierOrder | null {
  const shops = buildings.filter(b => b.enter && !b.removed && ['shop24', 'supermarket', 'cafe', 'pharmacy'].includes(b.kind));
  const homes = buildings.filter(b => b.enter && !b.removed && b.kind === 'apartment');
  if (!shops.length || !homes.length) return null;
  const near = [...shops].sort((a, b) => Math.hypot(a.door.x - x, a.door.z - z) - Math.hypot(b.door.x - x, b.door.z - z)).slice(0, 8);
  const pick = <T,>(items: T[]): T => items[Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)))];
  const from = pick(near);
  const candidates = homes.filter(b => { const d = Math.hypot(b.door.x - from.door.x, b.door.z - from.door.z); return d >= 120 && d <= 800; });
  const to = pick(candidates.length ? candidates : homes);
  const distance = Math.hypot(to.door.x - from.door.x, to.door.z - from.door.z);
  return { id, from: from.id, to: to.id, unit: Math.min(3, Math.max(0, Math.floor(random() * 4))), pay: Math.max(65, Math.round(55 + distance * 0.18)), stage: 'pickup' };
}
