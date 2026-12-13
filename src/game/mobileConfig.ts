// Mobile-only presentation. Keep the legacy settings keys readable while the
// permanent combat controls replace their old optional panel entries.
import { PAD_BUTTONS as LEGACY_BUTTONS, PAD_DEFAULT as LEGACY_DEFAULT, PAD_LABEL } from './config';

const FIXED_FOOT = new Set(['jump', 'block', 'weapon', 'cover', 'reload']);
export const PAD_BUTTONS = LEGACY_BUTTONS.filter(b => b.group !== 'foot' || !FIXED_FOOT.has(b.id));
export const PAD_DEFAULT = { foot: ['crouch'], drive: LEGACY_DEFAULT.drive };
export { PAD_LABEL };
