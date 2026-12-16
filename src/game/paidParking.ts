import type {WorldLayout} from './worldgen';

/** The beach meter governs the marked beach car park, not a circle that can
 * extend into the road, sand or nearby buildings. Coordinates come from the
 * deterministic world layout and do not depend on the player's position. */
export function inPaidBeachParking(layout:Pick<WorldLayout,'lots'>, x:number, z:number):boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const lot=layout.lots.find(p=>p.name==='Парковка у пляжа');
  return !!lot && x>=lot.x0 && x<=lot.x1 && z>=lot.z0 && z<=lot.z1;
}
