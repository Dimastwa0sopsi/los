import { defaultLook, type Look } from './data';

// The published appearance packet has 17 fields. Its legacy lips slot is
// retained for compatibility but ignored when rendering; the other retired
// facial-detail settings are not sent. Older peers may send only nine fields.
export type LookWire = [string,string,string,string,string,string,string,string,string,...string[]];
export function packLook(L: Look): LookWire {
  return [L.gender,L.skin,L.hair,L.hairColor,L.top,L.topColor,L.bottom,L.bottomColor,L.shoes,
    L.eyes??'',String(L.height??''),String(L.build??''),L.beard??'',L.lips??'',L.acc??'',L.mask?'1':'',L.wings?'1':''];
}
const num = (v: unknown) => typeof v === 'string' && v !== '' && Number.isFinite(+v) && +v > .5 && +v < 1.5 ? +v : undefined;
export function unpackLook(a: readonly unknown[]): Look {
  const gender = a[0] === 'f' ? 'f' : 'm', fallback = defaultLook(gender);
  const text = (i: number, base: string) => typeof a[i] === 'string' && (a[i] as string).length <= 32 ? a[i] as string : base;
  return { gender, skin:text(1,fallback.skin), hair:text(2,fallback.hair), hairColor:text(3,fallback.hairColor),
    top:text(4,fallback.top), topColor:text(5,fallback.topColor), bottom:text(6,fallback.bottom),
    bottomColor:text(7,fallback.bottomColor), shoes:text(8,fallback.shoes),
    eyes:text(9,'')||undefined, height:num(a[10]), build:num(a[11]), beard:text(12,'')||undefined,
    lips:text(13,'')||undefined, acc:text(14,'')||undefined, mask:a[15]==='1', wings:a[16]==='1' };
}
