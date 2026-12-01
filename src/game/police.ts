// Полиция Лос-Города: как в GTA V — полицейский видит игрока только в своём
// секторе обзора и только если между ними нет стены. Всё остальное (розыск,
// «заметили ли преступление», погоня по последней известной точке) строится на
// этом одном правиле.
import type { Collision } from './collision';
import type { Ped } from './npc';
import type { Vehicle } from './vehicles';

/** Пустой, управляемый игроком или скрытый автомобиль не является экипажем полиции. */
export function policePatrolCanObserve(v: Pick<Vehicle, 'role' | 'hasDriver' | 'ai' | 'model'>): boolean {
  return v.role === 'police' && v.hasDriver && !!v.ai && v.model.group.visible;
}
/** Для задержания патруль дополнительно должен участвовать в погоне. */
export function policePatrolCanDetain(v: Pick<Vehicle, 'role' | 'sirens' | 'hasDriver' | 'ai' | 'model'>): boolean {
  return v.sirens && policePatrolCanObserve(v);
}

/** Только активный, находящийся в сознании постовой может видеть и задерживать. */
export function policePedCanAct(p: Pick<Ped, 'role' | 'state' | 'active'>): boolean {
  return p.role === 'police' && p.active && p.state !== 'down' && p.state !== 'knocked' && p.state !== 'gone';
}

/** источник обзора: пеший полицейский или патрульная машина */
export interface Eye {
  x: number; z: number; y: number;
  /** куда смотрит, радианы (0 — на +Z, как у машин и персонажей) */
  yaw: number;
  /** дальность обзора, м */
  range: number;
  /** половина угла обзора, радианы */
  half: number;
  /** ближе этого радиуса полицейский замечает в любую сторону (боковое зрение) */
  close: number;
}

export const POLICE_EYE: Omit<Eye, 'x' | 'z' | 'y' | 'yaw'> = { range: 70, half: Math.PI / 3, close: 9 };
export const PED_EYE: Omit<Eye, 'x' | 'z' | 'y' | 'yaw'> = { range: 34, half: Math.PI / 3.2, close: 6 };

/** угол между направлением взгляда и целью, в радианах (0..π) */
function relAngle(eye: Eye, tx: number, tz: number) {
  const dx = tx - eye.x, dz = tz - eye.z;
  const want = Math.atan2(dx, dz);
  const d = want - eye.yaw;
  return Math.abs(Math.atan2(Math.sin(d),Math.cos(d)));
}

/**
 * Видит ли глаз точку: дальность, сектор, и линия взгляда не упирается в стену.
 * Укрытие за углом действительно ломает обзор — в этом весь смысл.
 */
export function eyeSees(col: Collision, eye: Eye, tx: number, tz: number, targetEyeY = 1.2): boolean {
  if (![eye.x,eye.y,eye.z,eye.yaw,eye.range,eye.half,eye.close,tx,tz,targetEyeY].every(Number.isFinite)) return false;
  const dx = tx - eye.x, dy=targetEyeY-eye.y, dz = tz - eye.z;
  const dist = Math.hypot(dx, dz), len=Math.hypot(dx,dy,dz);
  if (len > eye.range) return false;
  if (dist > eye.close && relAngle(eye, tx, tz) > eye.half) return false;
  if (len < 1e-6) return true;
  const hit = col.ray(eye.x,eye.y,eye.z,dx/len,dy/len,dz/len,len);
  // Do not let the tolerance make short walls completely transparent.
  return hit >= len - Math.min(.6,len*.1);
}

/** Близость для задержания не должна проходить сквозь стену. */
export function clearPoliceContact(col: Collision, from: {x:number; y:number; z:number}, to: {x:number; y:number; z:number}): boolean {
  if (![from.x,from.y,from.z,to.x,to.y,to.z].every(Number.isFinite)) return false;
  const dx = to.x-from.x, dy=to.y-from.y, dz=to.z-from.z;
  // Height is needed even if the collision model lacks the floor of a bridge.
  if (Math.abs(dy)>=2) return false;
  const distance=Math.hypot(dx,dy,dz);
  if(distance<1e-6)return true;
  const hit=col.ray(from.x,from.y,from.z,dx/distance,dy/distance,dz/distance,distance);
  return hit >= distance - Math.min(.05,distance*.1);
}

/** Маска затрудняет распознавание пешего разыскиваемого, но не скрывает его вблизи. */
export function recognitionEye(eye: Eye, maskedOnFoot: boolean): Eye {
  return maskedOnFoot ? { ...eye, range: eye.range * 0.35, close: Math.min(eye.close, 5) } : eye;
}
