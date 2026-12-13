import type { Look } from './data';

/** Real elapsed time, measured from the last contact with deep water. */
export const WET_CLOTHES_MS = 5 * 60 * 1000;
export const WET_ENERGY_MULTIPLIER = 1.2;
export interface WetClothes {
  topUntil: number; bottomUntil: number;
  /** Other recently removed garments, keyed by their wardrobe item id. */
  tops?: Record<string, number>; bottoms?: Record<string, number>;
}
export interface BeachOutfit {
  top: string; topColor: string; bottom: string; bottomColor: string; shoes: string;
  wet: Pick<WetClothes, 'topUntil' | 'bottomUntil'>;
}
export interface ClothingState { look: Look; wetClothes?: WetClothes; beachOutfit?: BeachOutfit }
const time = (n: unknown): number => typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(id) && id !== 'swim';

/** Bit 1 is a wet ordinary top, bit 2 a wet ordinary bottom. Swimwear stays dry. */
export function wetClothingFlags(s: ClothingState, now = Date.now()): number {
  return (s.look.top !== 'swim' && time(s.wetClothes?.topUntil) > now ? 1 : 0) |
    (s.look.bottom !== 'swim' && time(s.wetClothes?.bottomUntil) > now ? 2 : 0);
}

/** Only the garments currently worn touch the water; a stored outfit is separate. */
export function soakWornClothes(s: ClothingState, now = Date.now()): void {
  if (!Number.isFinite(now)) return;
  const wet = s.wetClothes ?? { topUntil: 0, bottomUntil: 0 };
  if (s.look.top !== 'swim') wet.topUntil = Math.max(time(wet.topUntil), now + WET_CLOTHES_MS);
  if (s.look.bottom !== 'swim') wet.bottomUntil = Math.max(time(wet.bottomUntil), now + WET_CLOTHES_MS);
  s.wetClothes = wet;
}

function remembered(source: Record<string, number> | undefined, now: number): Record<string, number> {
  const out: Record<string, number> = Object.create(null);
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    for (const [id, until] of Object.entries(source).slice(0, 128)) {
      if (validId(id) && time(until) > now) out[id] = time(until);
    }
  }
  return out;
}
/** Change garments without making the removed wet item magically dry. */
export function changeWornLook(s: ClothingState, next: Look, now = Date.now()): void {
  const wet = s.wetClothes ?? { topUntil: 0, bottomUntil: 0 };
  const tops = remembered(wet.tops, now), bottoms = remembered(wet.bottoms, now);
  if (validId(s.look.top) && time(wet.topUntil) > now) tops[s.look.top] = time(wet.topUntil);
  if (validId(s.look.bottom) && time(wet.bottomUntil) > now) bottoms[s.look.bottom] = time(wet.bottomUntil);
  s.look = { ...next };
  s.wetClothes = {
    topUntil: validId(next.top) ? time(tops[next.top]) : 0,
    bottomUntil: validId(next.bottom) ? time(bottoms[next.bottom]) : 0,
    tops, bottoms,
  };
}

/** Toggle at a booth. Preserve all non-clothing appearance changes and timers. */
export function changeBeachOutfit(s: ClothingState, now = Date.now()): 'swim' | 'restore' {
  const old = s.beachOutfit;
  if (old && ['top', 'topColor', 'bottom', 'bottomColor', 'shoes'].every(k => typeof old[k as keyof BeachOutfit] === 'string')) {
    changeWornLook(s, { ...s.look, top: old.top, topColor: old.topColor, bottom: old.bottom, bottomColor: old.bottomColor, shoes: old.shoes }, now);
    // Support saves made before wardrobe-wide wet timers were introduced.
    s.wetClothes!.topUntil = Math.max(s.wetClothes!.topUntil, time(old.wet?.topUntil));
    s.wetClothes!.bottomUntil = Math.max(s.wetClothes!.bottomUntil, time(old.wet?.bottomUntil));
    delete s.beachOutfit;
    return 'restore';
  }
  const l = s.look;
  s.beachOutfit = { top: l.top, topColor: l.topColor, bottom: l.bottom, bottomColor: l.bottomColor, shoes: l.shoes,
    wet: { topUntil: time(s.wetClothes?.topUntil), bottomUntil: time(s.wetClothes?.bottomUntil) } };
  const color = l.gender === 'f' ? '#db2777' : '#1d4ed8';
  changeWornLook(s, { ...l, top: 'swim', topColor: color, bottom: 'swim', bottomColor: color, shoes: '@barefoot' }, now);
  return 'swim';
}
