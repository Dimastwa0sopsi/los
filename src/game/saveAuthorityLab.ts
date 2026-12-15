import type {GameState} from './state';

/** LAB ONLY: inventory of fields requiring server-authority decisions. This is
 * not a save validator, a trust allowlist, or a runtime/gameplay integration.
 * Even social, simulation and metadata fields can affect rewards or access.
 * The exhaustive type forces review when the declared GameState grows. */
export type SaveFieldArea = 'economy' | 'simulation' | 'social' | 'metadata';
export const SAVE_FIELD_AREAS = {
  version:'metadata', money:'economy', health:'simulation', food:'simulation', water:'simulation', energy:'simulation',
  look:'economy', inventory:'economy', ammo:'economy', properties:'economy', fridges:'economy', garages:'economy',
  homeSpeakers:'economy', vehicles:'economy', kiosks:'economy', promoUsed:'economy',
  wanted:'simulation', pos:'simulation', location:'simulation', gameTime:'simulation', playTime:'simulation',
  soloCustody:'simulation', cameraFines:'economy', hamsterRewardClaimed:'economy', hamsterHiddenUntil:'economy',
  plateInventory:'economy', lastCar:'economy', created:'metadata', nick:'metadata', mag:'economy', ammoBy:'economy', magBy:'economy',
  plants:'economy', apps:'social', dms:'social', unread:'social', limited:'economy', officeJob:'economy', officeDone:'economy',
  farmJob:'economy', mineJob:'economy', mineCoal:'economy', mineDepth:'economy', phoneNum:'social', contacts:'social',
  quest:'economy', trucker:'economy', createdAt:'metadata', locks:'economy', spawnHome:'economy', customized:'economy', svc:'economy',
  listings:'economy', camp:'economy', documents:'economy', promos:'economy', lastBonus:'economy', insuredUntil:'economy',
  localBank:'economy', serverMoney:'economy', ach:'economy', today:'economy', raceBest:'economy', wardrobe:'economy',
  wetClothes:'simulation', beachOutfit:'economy', courier:'economy', sosnovkaShifted:'metadata',
} as const satisfies Record<keyof GameState, SaveFieldArea>;

/** Returns field names only, never private values. Unknown top-level fields are
 * marked separately, not silently trusted. Invalid/non-JSON input is rejected.
 * JSON normalization omits undefined values and treats object key order as a
 * change. Unknown keys themselves may be sensitive; use disposable test data
 * only and do not log names from real accounts. */
export function inspectSaveChanges(before:unknown, after:unknown): {fields:string[]; unknown:string[]} | null {
  const object=(v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
  try {
    if(!object(before)||!object(after))return null;
    const a:unknown=JSON.parse(JSON.stringify(before)), b:unknown=JSON.parse(JSON.stringify(after));
    if(!object(a)||!object(b))return null;
    const keys=[...new Set([...Object.keys(a),...Object.keys(b)])].sort();
    const fields=keys.filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]));
    return {fields,unknown:fields.filter(k=>!Object.prototype.hasOwnProperty.call(SAVE_FIELD_AREAS,k))};
  } catch { return null; }
}
