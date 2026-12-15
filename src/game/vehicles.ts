// Транспорт: сущность, физика игрока (передачи, станты, вертолёт), ИИ-водитель по дорожному графу
import * as THREE from 'three';
import { VehicleModel } from './vehicleModel';
import { validVehicleSideText } from './vehicleSideText';
import type { VSpec } from './data';
import { randomPlate } from './data';
import type { WorldLayout } from './worldgen';
import { astar, validRoadLink } from './worldgen';
import type { Collision } from './collision';
import { angleDiff, clamp } from './config';
import { Character } from './character';
import { randomLook } from './npc';
import type { OwnedVehicle } from './state';

export type VRole = 'traffic' | 'police' | 'taxi' | 'static' | 'owned' | 'service' | 'aicombine' | 'job' | 'deco' | 'remote' | 'parked' | 'rental' | 'npcpuppet';
let VID = 1;
const GEAR_TOP = [0, 0.22, 0.38, 0.55, 0.72, 0.87, 1.0];
const GEAR_ACC = [0, 1.45, 1.2, 1.0, 0.82, 0.68, 0.56];

export interface DriveInput { throttle: number; brake: number; steer: number; handbrake: boolean; wheelie: boolean; up: number }
export class Vehicle {
  id = VID++;
  model: VehicleModel; spec: VSpec; role: VRole;
  x = 0; y = 0; z = 0; heading = 0; speed = 0; vy = 0; steer = 0;
  /** Текущее погружение, не удаляет автомобиль из сохранения. */
  immersion = 0;
  gear = 1; autoMode: 'N' | 'D' = 'D'; rpm = 800; throttle = 0;
  condition = 1; fuel = 100; mileage = 0;
  /** игрок сам выключил фары — авто-свет их не включает */
  lightsUserOff = false;
  owned: OwnedVehicle | null = null;
  ai: AIDriver | null = null;
  dummy: THREE.Object3D | null = null;
  /** Полноценный персонаж NPC, сидящий на том же месте, что и игрок. */
  dummyCharacter: Character | null = null;
  slip = 0; driftT = 0; driftScore = 0; wheelie = 0; wheelieV = 0; stuntT = 0; stuntDist = 0; lean = 0; pitch = 0; heliPower = 0; rotorSpeed = 0;
  shock = 0; // время «оглушения» после удара
  /** гидравлика: 0 — опущена, 1 — поднята (три положения: 0 / 0.5 / 1) */
  hydro = 0; hydroTarget = 0; hydroV = 0;
  /** подброс кузова на пружинах (прыжок гидравликой) */
  hydroHop = 0; hydroHopV = 0;
  hasDriver = false;
  /** здоровье водителя (NPC), попадания через разбитое стекло вычитают его */
  driverHp = 100;
  sirens = false;
  constructor(type: string, role: VRole, color?: string, owned?: OwnedVehicle) {
    this.model = new VehicleModel(type, color ?? owned?.color, owned?.tuning);
    this.spec = this.model.spec; this.role = role;
    if (owned) { this.owned = owned; this.condition = owned.condition; this.fuel = owned.fuel; this.mileage = owned.mileage; delete owned.dirt; if (owned.missing.length) this.model.setMissing(owned.missing); if (validVehicleSideText(owned.sideText)) this.model.setSideText(owned.sideText); }
    // номерной знак: у всех машин, у которых он физически есть
    if (this.model.tuning.plate === undefined && this.spec.body !== 'moto' && this.spec.body !== 'scooter' && this.spec.body !== 'heli' && this.spec.body !== 'combine' && this.spec.body !== 'quad') {
      this.model.tuning.plate = randomPlate();
      if (owned) owned.tuning.plate = this.model.tuning.plate;
    }
    this.model.updatePlate();
  }
  get isMoto() { return this.spec.body === 'moto'; }
  get isHeli() { return this.spec.body === 'heli'; }
  get isRide() { return this.spec.body === 'moto' || this.spec.body === 'quad' || this.spec.body === 'scooter'; }
  /** стант на X: мотоциклы и самокаты по кузову + промо-машины с флагом stunt */
  get canStunt() { return !!this.spec.stunt || this.spec.body === 'moto' || this.spec.body === 'scooter'; }
  /** промо-машина: никогда не ломается (состояние и бак всегда полные) */
  get unbreakable() { return !!this.spec.unbreakable; }
  get isScooter() { return this.spec.body === 'scooter'; }
  /** на какой кузов вообще ставится гидравлика: легковые и внедорожники — не мото, автобусы, комбайны */
  get hydroCapable() {
    const b = this.spec.body;
    return !this.isHeli && !this.isRide && !this.spec.stunt && b !== 'combine' && b !== 'bus' && b !== 'semi';
  }
  /** гидравлика работает только если комплект куплен и стоит именно на этой машине */
  get canHydro() { return this.hydroCapable && !!this.owned?.hydro; }
  /** текущий подъём кузова, м */
  get hydroOffset() { return this.canHydro ? this.hydro * 0.26 + this.hydroHop : 0; }
  /** шаг подвески: вверх / вниз по трём положениям */
  hydroStep(dir: number) {
    if (!this.canHydro) return false;
    const next = Math.round((this.hydroTarget + dir * 0.5) * 2) / 2;
    this.hydroTarget = Math.max(0, Math.min(1, next));
    return true;
  }
  /** прыжок кузова — пружина подбрасывает и качает */
  hydroJump(power = 1) {
    if (!this.canHydro) return false;
    this.hydroHopV += 3.1 * power;
    return true;
  }
  /** пружины: плавно тянемся к цели, прыжок гасится демпфером */
  updateHydro(dt: number) {
    if (!this.canHydro) { this.hydro = 0; this.hydroTarget = 0; this.hydroV = 0; this.hydroHop = 0; this.hydroHopV = 0; return; }
    const k = 46, damp = 8.5;
    this.hydroV += ((this.hydroTarget - this.hydro) * k - this.hydroV * damp) * dt;
    this.hydro = clamp(this.hydro + this.hydroV * dt, -0.1, 1.08);
    this.hydroHopV += (-this.hydroHop * 120 - this.hydroHopV * 7.5) * dt;
    this.hydroHop += this.hydroHopV * dt;
    if (Math.abs(this.hydroHop) < 0.0005 && Math.abs(this.hydroHopV) < 0.01) { this.hydroHop = 0; this.hydroHopV = 0; }
  }
  get radius() { return Math.max(this.spec.wid, this.spec.len) / 2; }
  /** число простреленных шин */
  get flatTires() { return this.model.flatTires(); }
  /** прострелить шину в точке попадания (локальные координаты кузова) */
  shootTire(lx: number, ly: number, lz: number) { return this.model.deflateTire(lx, ly, lz); }
  addDummyDriver(seed = this.id) {
    if (this.dummy || this.isHeli) return;
    const look = randomLook(false, seed);
    if (this.role === 'police' || this.spec.id === 'police') { look.top='shirt'; look.topColor='#1e3a8a'; look.bottom='trousers'; look.bottomColor='#111827'; }
    const character = new Character(look), s = this.model.driver;
    character.root.name = 'npc-driver';
    character.root.position.set(s.x,s.y,s.z); character.root.scale.setScalar(s.scale);
    character.pose(s.pose === 'ride' ? 'ride' : s.pose === 'scoot' ? 'scoot' : 'drive',0);
    this.model.body.add(character.root); this.dummyCharacter=character; this.dummy=character.root;
  }
  removeDummy() { if (this.dummyCharacter) { this.dummyCharacter.dispose(); this.dummyCharacter=null; } else this.dummy?.parent?.remove(this.dummy); this.dummy=null; }
  place(x: number, z: number, a: number, y = 0) { this.x = x; this.z = z; this.heading = a; this.y = y; this.sync(); }
  sync() {
    if (this.isScooter) this.model.updateScooterDisplay(this.speed, this.fuel);
    const g = this.model.group;
    g.position.set(this.x, this.y, this.z);
    g.rotation.set(0, this.heading, 0);
    const body = this.model.body;
    if (this.canStunt) {
      // наклон в повороте — вокруг пятна контакта; вилли/стоппи — вокруг оси заднего/переднего колеса
      g.rotateZ(this.lean);
      const th = this.wheelie, a = -th; const r = this.model.wheelR;
      const pz = th >= 0 ? this.model.axles.r : this.model.axles.f;
      const ca = Math.cos(a), sa = Math.sin(a);
      body.rotation.set(a, 0, 0);
      body.position.set(0, r - (r * ca - pz * sa), pz - (r * sa + pz * ca));
      return;
    }
    g.rotation.y = this.heading + this.slip; // занос: кузов развёрнут относительно траектории
    body.rotation.set(-this.wheelie * 0.5 + this.pitch, 0, this.lean);
    const lift = this.hydroOffset;
    if (this.model.bodyLift !== lift) { this.model.bodyLift = lift; this.model.applyLift(); }
  }
  forward() { return { x: Math.sin(this.heading), z: Math.cos(this.heading) }; }
  /** попадание в водителя через салон (стекло уже пробито) */
  hitOccupant(dmg: number): 'dead' | 'hit' | null {
    if (!this.hasDriver || !this.dummy) return null;
    this.driverHp -= Math.max(1, dmg);
    this.shock = Math.max(this.shock, 1.2);
    if (this.driverHp > 0) return 'hit';
    this.removeDummy();
    this.hasDriver = false;
    if (this.ai) this.ai.mode = 'idle';
    this.speed *= 0.25;
    return 'dead';
  }
  dispose() { this.removeDummy(); this.model.dispose(); }
}

// Сильно повреждённый двигатель ограничивает скорость независимо от тюнинга.
// Неломаемые промо-машины и вертолёты сохраняют свои особенности.
export function damagedSpeedLimit(v: Pick<Vehicle, 'condition' | 'spec' | 'isHeli'>): number {
  if (v.spec.unbreakable || v.isHeli || v.condition >= 0.45) return Infinity;
  return (v.condition < 0.2 ? 80 : 120) / 3.6;
}

// ---------- физика игрока ----------
export interface DriveResult { impact: number; nx: number; nz: number; flip?: boolean; stunt?: { kind: string; t: number; dist: number } }
export function playerDrive(v: Vehicle, inp: DriveInput, dt: number, col: Collision, manual: boolean, waterAt: (x: number, z: number) => boolean): DriveResult {
  const s = v.spec;
  if (v.isHeli) return heliDrive(v, inp, dt, col);
  const tun = v.model.tuning;
  let maxSp = s.maxSpeed * (1 + tun.turbo * 0.08 + tun.engine * 0.05);
  let acc = s.accel * (1 + tun.turbo * 0.25 + tun.engine * 0.15);
  // A scooter builds speed more gradually than a car; the top speed is
  // unchanged, but pulling away and steering feel less instantaneous.
  if (v.isScooter) acc *= 0.7;
  if (v.condition < 0.2) maxSp *= 0.5;
  else if (v.condition < 0.5) maxSp *= 0.55 + 0.45 * (v.condition / 0.5); // сломанная машина едет, но медленно
  if (v.condition < 0.25) acc *= 0.6; // двигатель «троит»
  if (s.unbreakable) { maxSp = s.maxSpeed * (1 + tun.turbo * 0.08 + tun.engine * 0.05); acc = s.accel * (1 + tun.turbo * 0.25 + tun.engine * 0.15) * (v.isScooter ? 0.7 : 1); v.condition = 1; }
  maxSp = Math.min(maxSp, damagedSpeedLimit(v));
  const mw = v.model.missingWheels(); if (mw > 0) maxSp *= v.isMoto ? 0.1 : 0.3;
  // спущенные шины: машину ведёт в сторону, разгон и максималка падают
  const flats = v.model.flatTires();
  if (flats) {
    maxSp *= flats >= 3 ? 0.55 : flats === 2 ? 0.72 : 0.86;
    acc *= flats >= 2 ? 0.7 : 0.85;
  }
  if (s.unbreakable && !v.isScooter) v.fuel = 100; // промо-машины не расходуют бак
  if (v.fuel <= 0) acc = 0;
  const inWater = waterAt(v.x, v.z);
  if (inWater) maxSp = Math.min(maxSp, 2.5);
  // передачи
  let g = v.gear;
  if (!manual) {
    if (v.autoMode === 'N') g = 0;
    else { // автомат: подбор передачи по скорости
      const ratio = Math.abs(v.speed) / maxSp; g = 1; while (g < 6 && ratio > GEAR_TOP[g] * 0.92) g++;
      v.gear = g;
    }
  }
  const forwardSp = v.speed;
  let a = 0;
  if (inp.throttle > 0 && g > 0) {
    const top = GEAR_TOP[g] * maxSp, low = g > 1 ? GEAR_TOP[g - 1] * maxSp * 0.45 : -1;
    let k = GEAR_ACC[g];
    if (manual && forwardSp < low) k *= 0.35; // «дёргается» на высокой передаче
    if (forwardSp < top) a = acc * k * inp.throttle; else a = -2; // отсечка
    if (forwardSp < -0.5) a = acc * 2; // движемся назад — газ тормозит
  }
  // The compact scooter is front-wheel drive: a lifted front wheel has no
  // road contact, so throttle cannot propel it until it comes down again.
  if (s.sc?.frontDrive && v.wheelie > 0.08 && forwardSp >= 0 && a > 0) a = 0;
  if (inp.brake > 0) {
    if (forwardSp > 0.5) a -= 19 * inp.brake; // тормоза мощнее: короткий уверенный стоп
    else if (g !== 0 || !manual) a = -acc * 0.6 * inp.brake; // задний ход
  }
  // дрифт: на пробел на скорости заднюю ось срывает — машина идёт боком, теряя скорость медленно
  const canDrift = !v.isRide && !v.isHeli && v.spec.body !== 'combine';
  const drifting = canDrift && inp.handbrake && Math.abs(forwardSp) > 7 && (Math.abs(inp.steer) > 0.15 || Math.abs(v.slip) > 0.2);
  if (inp.handbrake && !drifting) a -= Math.sign(forwardSp) * 16;
  if (drifting) { a *= 0.45; a -= Math.sign(forwardSp) * (2.4 + Math.abs(v.slip) * 2.8); }
  // сопротивление
  a -= Math.sign(forwardSp) * (0.6 + Math.abs(forwardSp) * 0.025);
  let ns = forwardSp + a * dt;
  if (Math.sign(ns) !== Math.sign(forwardSp) && forwardSp !== 0 && inp.throttle === 0 && inp.brake === 0) ns = 0;
  if (Math.abs(ns) < 0.05 && inp.throttle === 0 && inp.brake === 0) ns = 0;
  ns = clamp(ns, -maxSp * 0.25, maxSp);
  v.speed = ns;
  // обороты
  if (g === 0) v.rpm += ((800 + inp.throttle * 6000) - v.rpm) * Math.min(1, dt * 6);
  else { const top = GEAR_TOP[g] * maxSp; v.rpm = clamp(900 + (Math.abs(v.speed) / top) * 6100, 850, 7300); }
  v.throttle = inp.throttle;
  if (inp.throttle > 0 && !s.unbreakable && !v.isScooter) v.fuel = Math.max(0, v.fuel - dt * 0.06 * inp.throttle * (s.ev ? 0.7 : 1));
  // руль
  let driftRes: DriveResult['stunt'] | undefined;
  const steerRate = v.isScooter ? (inp.steer === 0 ? 2.8 : 1.7) : (inp.steer === 0 ? 5.5 : 3.9);
  v.steer += (inp.steer - v.steer) * Math.min(1, dt * steerRate);
  // габаритные машины (грузовик, автобус, тягач, лимузин) поворачивают круче — им это нужнее;
  // мотоцикл наоборот чуть «мягче», чтобы не закладывать нереальные дуги
  const bulky = v.spec.len >= 6.5 || v.spec.body === 'truck' || v.spec.body === 'semi' || v.spec.body === 'bus';
  const moto = v.spec.body === 'moto';
  const steerBase = v.isScooter ? 0.48 : moto ? 0.54 : bulky ? 0.86 : v.isRide ? 0.66 : 0.58;
  const speedFall = bulky ? 0.05 : moto ? 0.06 : 0.055;
  const maxSteer = steerBase / (1 + Math.abs(v.speed) * speedFall); // на скорости руль менее острый
  const wb = Math.max(1.2, s.len * (bulky ? 0.5 : 0.6));
  const grip = 1 - Math.min(0.35, Math.max(0, Math.abs(v.speed) - 16) * 0.012 * Math.abs(v.steer)); // снос на скорости
  // спущенное колесо тянет руль в свою сторону — машину «водит»
  if (flats && Math.abs(v.speed) > 2) v.steer = clamp(v.steer + (flats % 2 ? 0.05 : -0.05) * Math.min(1, Math.abs(v.speed) / 12), -1, 1);
  const slipping = Math.abs(v.slip) > 0.12;
  v.heading -= (v.speed / wb) * Math.tan(v.steer * maxSteer) * dt * (drifting ? 1.3 : slipping ? 1.15 : 1) * (drifting ? 1 : grip);
  if (canDrift) {
    const target = drifting ? clamp(-v.steer * 0.85, -0.85, 0.85) * Math.min(1, Math.abs(v.speed) / 14) : 0;
    v.slip += (target - v.slip) * Math.min(1, dt * (drifting ? 2.6 : 2.2));
    if (Math.abs(v.slip) > 0.25 && Math.abs(v.speed) > 6) { v.driftT += dt; v.driftScore += Math.abs(v.slip) * Math.abs(v.speed) * dt; }
    else if (v.driftT > 0 && Math.abs(v.slip) < 0.12) { if (v.driftT > 1) driftRes = { kind: 'Дрифт', t: v.driftT, dist: v.driftScore }; v.driftT = 0; v.driftScore = 0; }
  } else v.slip = 0;
  if (grip < 0.98) v.speed *= 1 - (1 - grip) * dt * 0.8;
  // стант — только мотоциклы
  let stuntRes: DriveResult['stunt'] | undefined = driftRes; let flip = false;
  if (v.canStunt) {
    const th = v.wheelie; const sc = v.isScooter; const now = performance.now() / 1000;
    let target = 0, k = 16, c = 6;
    if (v.spec.body === 'moto') {
      // X поднимает переднее колесо; отпуская и нажимая вновь, игрок удерживает угол.
      const raise = inp.wheelie && v.speed > 3;
      const targetVelocity = (raise ? 0.65 : -0.37) - inp.brake * 0.7;
      v.wheelieV += (targetVelocity - v.wheelieV) * Math.min(1, dt * 7);
      v.wheelie = Math.max(0, th + v.wheelieV * dt);
      if (v.wheelie === 0 && v.wheelieV < 0) v.wheelieV = 0;
      target = v.wheelie; k = 0; c = 0;
    } else if (inp.wheelie && v.speed > (sc ? 1.5 : 3) && th >= -0.02 && !(inp.brake > 0.5 && th < 0.08 && v.speed > 7)) {
      // вилли: Ctrl поднимает, газ — выше (риск), тормоз — ниже; лёгкое раскачивание растёт со временем
      target = (sc ? 0.32 : 0.5) + inp.throttle * (sc ? 0.22 : 0.36) - inp.brake * 0.45 + Math.sin(now * 2.3 + v.id) * 0.05 * (1 + v.stuntT * 0.15);
      k = 9; c = 3.2;
    } else if (inp.wheelie && inp.brake > 0.5 && v.speed > (sc ? 3 : 6) && th <= 0.02) {
      // стоппи: Ctrl + тормоз — заднее колесо в воздухе
      target = (sc ? -0.22 : -0.3) - inp.brake * 0.12 + Math.sin(now * 3.1) * 0.03; k = 10; c = 3.5;
      v.speed = Math.max(0, v.speed - 4 * dt);
    }
    if (v.speed < 2) target = 0;
    v.wheelieV += ((target - th) * k - v.wheelieV * c) * dt;
    if (v.spec.body !== 'moto') v.wheelie = th + v.wheelieV * dt;
    if (Math.abs(v.wheelie) > 0.15) { v.stuntT += dt; v.stuntDist += Math.abs(v.speed) * dt; }
    else if (v.stuntT > 0 && Math.abs(v.wheelie) < 0.06) { if (v.stuntT > 1.2) stuntRes = { kind: sc ? (th >= 0 ? 'Мэньюал' : 'Нос-мэньюал') : th >= 0 ? 'Вилли' : 'Стоппи', t: v.stuntT, dist: v.stuntDist }; v.stuntT = 0; v.stuntDist = 0; }
    // срыв трюка: у промо-машины запас чуть больше — стант даётся легче
    const lim = v.unbreakable ? 1.35 : sc ? 0.75 : 1.08;
    const limLow = v.unbreakable ? -0.85 : sc ? -0.45 : -0.62;
    if (v.wheelie > lim || v.wheelie < limLow) { flip = true; v.wheelie = 0; v.wheelieV = 0; v.stuntT = 0; v.stuntDist = 0; }
    if (Math.abs(v.wheelie) > 0.2) v.steer *= 0.85;
  } else v.wheelie = 0;
  // наклон корпуса: мотоцикл закладывает глубокую дугу, легковая — кренится и «клюёт»
  if (v.isRide) {
    const fall = moto ? 0.62 : 0.34;
    const target = -v.steer * Math.min(1, Math.abs(v.speed) / 9) * fall + (flats ? Math.sin(performance.now() / 120) * 0.03 * flats : 0);
    v.lean += (target - v.lean) * Math.min(1, dt * 6.5);
    v.pitch += (((inp.brake > 0.05 && v.speed > 2 ? 0.05 : 0) - (inp.throttle > 0.4 && v.speed < 14 ? 0.04 : 0)) - v.pitch) * Math.min(1, dt * 5);
  } else {
    // крен в повороте (боковое ускорение) + клевок при торможении и приседание при разгоне
    const lat = (v.speed * v.steer * maxSteer) / wb;
    const tLean = clamp(-lat * 0.055, -0.085, 0.085);
    const tPitch = clamp((inp.brake > 0.05 && Math.abs(v.speed) > 1 ? 0.035 : 0) - (inp.throttle > 0.05 && Math.abs(v.speed) < maxSp * 0.7 ? 0.02 : 0), -0.05, 0.05);
    v.lean += (tLean - v.lean) * Math.min(1, dt * 6);
    v.pitch += (tPitch - v.pitch) * Math.min(1, dt * 6);
  }
  // стоп-сигналы: горят, пока жмём тормоз
  v.model.setBrake(inp.brake > 0.05 && v.speed > 0.4);
  // перемещение
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  const ox = v.x, oz = v.z, attemptedDistance = Math.abs(v.speed * dt);
  v.x += fx * v.speed * dt; v.z += fz * v.speed * dt;
  v.mileage += attemptedDistance;
  // коллизии: цепочка кругов вдоль кузова
  const r = s.wid * 0.55; const n = s.len > 6 ? 3 : 2;
  let impact = 0, hnx = 0, hnz = 0;
  for (let i = 0; i < n; i++) {
    const off = (i / (n - 1) - 0.5) * (s.len - s.wid * 0.9);
    const p = { x: v.x + fx * off, z: v.z + fz * off };
    const h = col.pushCircle(p, r, v.y, 1.6, 0.55);
    if (h) {
      v.x += p.x - (v.x + fx * off); v.z += p.z - (v.z + fz * off);
      const into = -(fx * h.nx + fz * h.nz) * v.speed;
      if (into > impact) { impact = into; hnx = h.nx; hnz = h.nz; }
    }
  }
  if (impact > 2.5) v.speed *= -0.2; else if (impact > 0) v.speed *= 0.96;
  // Неубиваемые машины, включая временную машину прогулки, не теряют стекло.
  if (!v.unbreakable && impact > 7 && Math.random() < Math.min(0.9, impact / 22)) v.model.breakWindow();
  if (!isFinite(v.x) || !isFinite(v.z)) { v.x = ox; v.z = oz; v.speed = 0; }
  // 10 percentage points per kilometre actually travelled. A collision
  // correction cannot charge for a longer distance than the attempted step.
  if (v.isScooter) v.fuel = Math.max(0, v.fuel - Math.min(attemptedDistance, Math.hypot(v.x - ox, v.z - oz)) * 0.01);
  // высота
  const gy = col.groundAt(v.x, v.z, v.y, 0.6, 0.5);
  v.y += (gy - v.y) * Math.min(1, dt * 12);
  if (inWater) v.y = -0.3;
  v.model.animate(v.speed * dt, v.steer);
  return { impact, nx: hnx, nz: hnz, flip, stunt: stuntRes };
}
function heliDrive(v: Vehicle, inp: DriveInput, dt: number, col: Collision): DriveResult {
  const ground = col.groundAt(v.x, v.z, v.y + 0.5, 1.0, 1.5);
  const onGround = v.y - ground < 0.15;
  v.rotorSpeed = Math.min(1, v.rotorSpeed + dt * (v.hasDriver ? 0.5 : -0.3));
  v.rotorSpeed = Math.max(0, v.rotorSpeed);
  const lift = v.rotorSpeed >= 0.95 ? inp.up : -1;
  v.vy += (lift * 6 - v.vy) * Math.min(1, dt * 1.6);
  if (!v.hasDriver) v.vy = -4;
  v.y += v.vy * dt;
  if (v.y < ground) { v.y = ground; v.vy = 0; }
  if (v.y > 320) { v.y = 320; v.vy = 0; }
  const airborne = v.y - ground > 0.5;
  // горизонталь
  const targetSp = airborne ? inp.throttle * v.spec.maxSpeed - inp.brake * v.spec.maxSpeed * 0.4 : 0;
  v.speed += (targetSp - v.speed) * Math.min(1, dt * 0.9);
  if (airborne) v.heading -= inp.steer * 1.4 * dt;
  v.pitch += ((airborne ? (inp.throttle - inp.brake) * 0.18 : 0) - v.pitch) * Math.min(1, dt * 3);
  v.lean += ((airborne ? -inp.steer * 0.22 : 0) - v.lean) * Math.min(1, dt * 3);
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  v.x += fx * v.speed * dt; v.z += fz * v.speed * dt;
  const p = { x: v.x, z: v.z };
  const h = col.pushCircle(p, 2.2, v.y, 3, 0.3);
  let impact = 0;
  if (h) { impact = Math.abs(v.speed) * 0.5; v.x = p.x; v.z = p.z; v.speed *= 0.3; }
  if (v.model.rotor) v.model.rotor.rotation.y += v.rotorSpeed * dt * 30;
  if (v.model.tailRotor) v.model.tailRotor.rotation.x += v.rotorSpeed * dt * 40;
  v.rpm = 800 + v.rotorSpeed * 5000; v.heliPower = Math.max(0, inp.up);
  void onGround;
  return { impact, nx: h?.nx ?? 0, nz: h?.nz ?? 0 };
}
export function heliLanded(v: Vehicle, col: Collision) { return v.y - col.groundAt(v.x, v.z, v.y + 0.5, 1.0, 1.5) < 0.3 && Math.abs(v.speed) < 2; }

// ---------- ИИ-водитель ----------
export interface AICtx {
  L: WorldLayout; vehicles: Vehicle[]; player: { x: number; y?: number; z: number; inVehicle: Vehicle | null };
  lightState: (node: number, axisEW: boolean) => 'green' | 'yellow' | 'red' | 'flash';
  rand: () => number; col?: Collision;
  pedestrians?: readonly {x:number;y?:number;z:number}[];
}
/** Unknown heights remain obstacles. A small margin is conservative on slopes
 * and while positions are interpolated; these are not authoritative snapshots. */
function aiSameLevel(y: number, height: number, otherY: number | undefined, otherHeight: number) {
  if (!Number.isFinite(y) || !Number.isFinite(height) || height <= 0 || !Number.isFinite(otherY) || !Number.isFinite(otherHeight) || otherHeight <= 0) return true;
  return y < otherY! + otherHeight + .5 && otherY! < y + height + .5;
}
export const laneOff = (kind: string) => (kind === 'highway' ? 4 : kind === 'city' || kind === 'avenue' ? 3 : kind === 'village' ? 2.1 : kind === 'industrial' ? 2.5 : 1.6);
const cruiseFor = (kind: string) => (kind === 'highway' ? 22 : kind === 'avenue' ? 15 : kind === 'city' ? 13 : kind === 'village' ? 11 : kind === 'industrial' ? 8 : 8);
const PASSING_HOLD_SECONDS = 4, PASSING_SHIFT_PER_SECOND = 1.8;
const PASSING_START_BUFFER_SECONDS = .5, PASSING_INCOMING_HORIZON_SECONDS = 4.5, PASSING_UNKNOWN_SPEED_RANGE = 300;
const JUNCTION_APPROACH_RADIUS = 45, JUNCTION_PRIORITY_BAND = 1.2;
const JUNCTION_WAIT_LINE = 15, JUNCTION_TURN_CLEAR_RADIUS = 14.5;

export class AIDriver {
  route: number[] = []; k = 0;
  mode: 'wander' | 'route' | 'chase' | 'idle' = 'wander';
  final: { x: number; z: number } | null = null;
  onArrive: (() => void) | null = null;
  obeyLights = true; speedMul = 1;
  /** паника от перестрелки рядом: сколько секунд ещё гнать и с какой скоростью */
  panicT = 0; panicSpeed = 0; panicFrom = { x: 0, z: 0 };
  chaseTarget: (() => { x: number; z: number }) | null = null;
  private replan = 0; arrived = false;
  /** Нарушения включены только для обычного трафика, не для автопилота. */
  trafficViolations = false;
  private speedTimer = 20; private speeding = 0;
  private lightDecisionNode = -1; private ignoreThisLight = false;
  private passingT = 0; private passingOffset = 0;
  /** Локальное намерение: на этом тике выезд занят, поэтому мы ждём до узла. */
  private blockedExitNode = -1;
  setRoute(L: WorldLayout, from: number, to: number, final: { x: number; z: number } | null): boolean {
    const p = astar(L, from, to);
    if (!p) return false;
    this.route = p; this.k = 0; this.mode = 'route'; this.final = final; this.arrived = false;
    this.blockedExitNode = -1;
    return true;
  }
  /** перестрелка рядом: водитель жмёт газ и уходит от опасности, забыв про светофоры */
  panic(x: number, z: number, sec = 7) {
    this.panicT = Math.max(this.panicT, sec);
    this.panicSpeed = 100 / 3.6;            // до 100 км/ч — «уйти от опасности»
    this.panicFrom = { x, z };
  }
  /** Resolve the actual edge, not just an adjacency entry pointing elsewhere. */
  private segmentEdge(L: WorldLayout, a: number, b: number) {
    for(const link of L.adj[a] ?? []) {
      if(link?.n===b && validRoadLink(L,a,link)) return L.edges[link.e];
    }
    return undefined;
  }
  private edgeKind(L: WorldLayout, a: number, b: number) { return this.segmentEdge(L,a,b)?.kind ?? 'city'; }
  private lanePt(L: WorldLayout, a: number, b: number, atB: boolean) {
    const A = L.nodes[a], B = L.nodes[b];
    const dx = B.x - A.x, dz = B.z - A.z, l = Math.hypot(dx, dz) || 1;
    const o = laneOff(this.edgeKind(L, a, b));
    const rx = (-dz / l) * o, rz = (dx / l) * o;
    return atB ? { x: B.x + rx, z: B.z + rz } : { x: A.x + rx, z: A.z + rz };
  }
  /** Distance to solid geometry in a straight corridor, bounded by the target.
   * Does not plan a detour; callers must stop and retry when it clears. */
  private directWallDistance(v: Vehicle, ctx: AICtx, heading: number, distance: number): number {
    if (!ctx.col || !Number.isFinite(v.y) || !Number.isFinite(v.spec.hei) || v.spec.hei <= 0 || !Number.isFinite(distance) || distance <= 0) return Infinity;
    const ux = Math.sin(heading), uz = Math.cos(heading), halfL = distance / 2, halfW = v.spec.wid / 2 + .2;
    const cx = v.x + ux * halfL, cz = v.z + uz * halfL;
    const rx = Math.abs(ux) * halfL + Math.abs(uz) * halfW, rz = Math.abs(uz) * halfL + Math.abs(ux) * halfW;
    let closest = Infinity;
    for (const box of ctx.col.query(cx, cz, Math.max(rx, rz) + .01)) {
      if (box.y1 <= v.y + .5 || box.y0 >= v.y + v.spec.hei) continue;
      const bx = (box.x0 + box.x1) / 2, bz = (box.z0 + box.z1) / 2;
      const hx = (box.x1 - box.x0) / 2, hz = (box.z1 - box.z0) / 2, dx = bx - v.x, dz = bz - v.z;
      const along = dx * ux + dz * uz, side = dx * -uz + dz * ux;
      const front = hx * Math.abs(ux) + hz * Math.abs(uz), lateral = hx * Math.abs(uz) + hz * Math.abs(ux);
      if (along + front <= 0 || along - front >= distance || Math.abs(side) >= halfW + lateral) continue;
      if (Math.abs(bx - cx) >= hx + rx || Math.abs(bz - cz) >= hz + rz) continue;
      closest = Math.min(closest, along - front);
    }
    return closest;
  }
  private directTarget(v: Vehicle, ctx: AICtx, heading: number, distance: number, target: number): number {
    const horizon = Math.min(distance, Math.max(16, Math.abs(v.speed) * 1.6 + 8) + v.spec.len / 2);
    let nearest = this.directWallDistance(v, ctx, heading, horizon);
    // While turning the current heading is still the immediate trajectory.
    if (Math.abs(v.speed) > .2 && Math.abs(angleDiff(v.heading, heading)) > .15)
      nearest = Math.min(nearest, this.directWallDistance(v, ctx, v.heading, horizon));
    if (nearest < Infinity) target = Math.min(target, Math.sqrt(2 * 3.5 * Math.max(0, nearest - v.spec.len / 2 - 2)));
    return target;
  }
  step(v: Vehicle, dt: number, ctx: AICtx, speedLimit = Infinity): { desired: number; target: number } {
    const L = ctx.L;
    this.blockedExitNode = -1;
    // паника затихает: уехали достаточно далеко от места стрельбы — снова обычная езда
    if (this.panicT > 0) {
      this.panicT = Math.max(0, this.panicT - dt);
      if (Math.hypot(v.x - this.panicFrom.x, v.z - this.panicFrom.z) > 160) this.panicT = 0;
    }
    const panic = this.panicT > 0;
    if (this.trafficViolations && this.mode === 'wander') {
      this.speeding = Math.max(0, this.speeding - dt);
      this.speedTimer -= dt;
      if (this.speedTimer <= 0) {
        this.speedTimer = 35 + ctx.rand() * 65;
        if (ctx.rand() < 0.18) this.speeding = 4 + ctx.rand() * 4;
      }
    }
    if (this.mode === 'idle') return this.apply(v, dt, v.heading, 0);
    if (this.mode === 'chase' && this.chaseTarget) {
      const t = this.chaseTarget();
      const d = Math.hypot(t.x - v.x, t.z - v.z);
      this.replan -= dt;
      if (d < 40) {
        const desired = Math.atan2(t.x - v.x, t.z - v.z);
        const target = Math.min(speedLimit, clamp((d - 5) * 0.6, 0, v.spec.maxSpeed * 0.6));
        return this.apply(v, dt, desired, this.directTarget(v, ctx, desired, d, target), ctx);
      }
      if (this.replan <= 0 || this.k >= this.route.length - 1) {
        this.replan = 3;
        const from = nearestNodeFast(L, v.x, v.z), to = nearestNodeFast(L, t.x, t.z);
        const p = astar(L, from, to); if (p && p.length > 1) { this.route = p; this.k = 0; }
      }
    }
    // продлить маршрут при блуждании
    if (this.mode === 'wander') {
      while (this.route.length - this.k < 3) {
        const last = this.route[this.route.length - 1], prev = this.route[this.route.length - 2];
        const neighbours = (L.adj[last] ?? []).filter(x => validRoadLink(L,last,x));
        const opts = neighbours.filter((x) => x.n !== prev && L.edges[x.e].kind !== 'dirt');
        const pick = opts.length ? opts[Math.floor(ctx.rand() * opts.length)] : neighbours[0];
        if (!pick || !L.nodes[pick.n]) {
          // Изолированный или повреждённый узел: не обращаемся к несуществующей
          // дороге и не зависаем в цикле продления маршрута.
          if (this.route.length - this.k >= 2 && L.nodes[this.route[this.k]] && L.nodes[this.route[this.k + 1]]) { this.mode = 'route'; break; }
          this.mode = 'idle';
          return this.apply(v, dt, v.heading, 0);
        }
        this.route.push(pick.n);
      }
      if (this.k > 20) { this.route.splice(0, this.k); this.k = 0; }
    }
    if (this.route.length < 2) { this.mode = 'idle'; return this.apply(v, dt, v.heading, 0); }
    // A corrupt route must stop rather than throw or report successful arrival.
    const stopBadRoute = () => { this.mode='idle'; this.arrived=false; return this.apply(v,dt,v.heading,0); };
    if(!Number.isInteger(this.k) || this.k<0 || this.k>=this.route.length) return stopBadRoute();
    // текущий отрезок
    let a = this.route[this.k], b = this.route[this.k + 1];
    if (b === undefined) return this.finish(v, dt, ctx);
    if(!this.segmentEdge(L,a,b) || (this.k+2<this.route.length && !this.segmentEdge(L,b,this.route[this.k+2]))) return stopBadRoute();
    if (this.mode==='route' && this.final && this.k===this.route.length-2 && Math.hypot(this.final.x-v.x,this.final.z-v.z)<=3) return this.finish(v,dt,ctx);
    let B = this.lanePt(L, a, b, true);
    const A = this.lanePt(L, a, b, false);
    const segL = Math.hypot(B.x - A.x, B.z - A.z) || 1;
    const t = ((v.x - A.x) * (B.x - A.x) + (v.z - A.z) * (B.z - A.z)) / (segL * segL);
    const remain = (1 - t) * segL;
    if (remain < Math.max(3, Math.abs(v.speed) * 0.35)) {
      this.k++;
      if (this.k >= this.route.length - 1) return this.finish(v, dt, ctx);
      a = this.route[this.k]; b = this.route[this.k + 1];
      if(!this.segmentEdge(L,a,b) || (this.k+2<this.route.length && !this.segmentEdge(L,b,this.route[this.k+2]))) return stopBadRoute();
      B = this.lanePt(L, a, b, true);
    }
    // точка преследования
    const look = 4 + Math.abs(v.speed) * 0.45;
    const A2 = this.lanePt(L, a, b, false);
    const sl = Math.hypot(B.x - A2.x, B.z - A2.z) || 1;
    const kind = this.edgeKind(L, a, b);
    let tt = ((v.x - A2.x) * (B.x - A2.x) + (v.z - A2.z) * (B.z - A2.z)) / (sl * sl);
    const segmentRemaining = (1 - tt) * sl;
    tt = clamp(tt + look / sl, 0, 1);
    const finalSegment=this.mode === 'route' && !!this.final && this.k === this.route.length - 2;
    if (finalSegment) {
      const ft=clamp(((this.final!.x-A2.x)*(B.x-A2.x)+(this.final!.z-A2.z)*(B.z-A2.z))/(sl*sl),0,1);
      tt=Math.min(tt,ft);
    }
    let tx = A2.x + (B.x - A2.x) * tt, tz = A2.z + (B.z - A2.z) * tt;
    if (tt >= 1 && this.k + 2 < this.route.length) { const N2 = this.lanePt(L, b, this.route[this.k + 2], false); tx = (tx + N2.x) / 2; tz = (tz + N2.z) / 2; }
    if (finalSegment && Math.hypot(tx-this.final!.x,tz-this.final!.z)<.1) { tx=this.final!.x; tz=this.final!.z; }
    // On a clear straight continuation, a parked obstruction near the next
    // intersection can be passed across the node. Never plan a pass across a
    // turn, a red signal or an occupied junction.
    const ux = (B.x - A2.x) / sl, uz = (B.z - A2.z) / sl;
    const roadWidth = this.segmentEdge(L,a,b)?.w ?? 0;
    const passDistance = kind === 'village' ? 2 * laneOff(kind) : 4.5;
    const roomOnRoad = Math.abs(laneOff(kind) - passDistance) + v.spec.wid/2 + .35 <= roadWidth/2;
    // Отсчитываем поперечную координату от исходной полосы, а не от текущего
    // положения машины: во время манёвра NPC сам оказывается на встречной.
    const laneSide = (x:number,z:number) => (x-A2.x)*-uz + (z-A2.z)*ux;
    const along = (x:number,z:number) => (x-v.x)*ux + (z-v.z)*uz;
    const sameVehicleLevel = (o:Vehicle) => aiSameLevel(v.y,v.spec.hei,o.role === 'npcpuppet' ? undefined : o.y,o.spec.hei);
    const samePersonLevel = (p:{y?:number}) => aiSameLevel(v.y,v.spec.hei,p.y,1.8);
    // Некоторым старым тестовым объектам высоту не передавали; реальные
    // машины используют габарит своей модели.
    const vehicleHeight = Number.isFinite(v.spec.hei) && v.spec.hei > 0 ? v.spec.hei : 1.8;
    const body = (o:Vehicle) => {
      const dot = Math.cos(o.heading)*uz + Math.sin(o.heading)*ux;
      const cross = Math.sin(o.heading)*uz - Math.cos(o.heading)*ux;
      return {side: Math.abs(cross)*o.spec.len/2 + Math.abs(dot)*o.spec.wid/2,
        front: Math.abs(dot)*o.spec.len/2 + Math.abs(cross)*o.spec.wid/2, roadSpeed: o.speed * dot};
    };
    const plannedSpeed = Math.min(v.spec.maxSpeed, speedLimit, Math.max(
      cruiseFor(kind) * this.speedMul * (this.speeding > 0 ? 1.35 : 1), panic ? this.panicSpeed : 0));
    const ownSpeed = Math.max(0, v.speed, Number.isFinite(plannedSpeed) ? plannedSpeed : 0);
    const passMargin = v.spec.len / 2 + 4;
    const forwardReserve = (otherSpeed:number, seconds:number, minimum:number) =>
      Number.isFinite(otherSpeed) && Number.isFinite(ownSpeed) ? Math.max(minimum, (ownSpeed - otherSpeed) * seconds + passMargin) : PASSING_UNKNOWN_SPEED_RANGE;
    this.passingT = Math.max(0, this.passingT - dt);
    const junction=L.nodes[b];
    if (!this.passingT && this.passingOffset > -0.1 && (this.mode === 'wander' || this.mode === 'route') && (kind === 'city' || kind === 'avenue' || kind === 'highway' || kind === 'village') && roomOnRoad && segmentRemaining > 8) {
      const next=this.k+2<this.route.length ? L.nodes[this.route[this.k+2]] : undefined;
      const nextEdge=next ? this.segmentEdge(L,b,next.id) : null;
      const ndx=next ? next.x-junction.x : 0, ndz=next ? next.z-junction.z : 0, nextLen=Math.hypot(ndx,ndz);
      const straight=!!nextEdge && nextLen>15 && Math.abs(Math.atan2(ux*ndz-uz*ndx,ux*ndx+uz*ndz))<.05 &&
        laneOff(nextEdge.kind)===laneOff(kind) && nextEdge.w>=roadWidth-.1;
      const ahead = ctx.vehicles.find(o => {
        if (o === v || !o.model.group.visible || !sameVehicleLevel(o)) return false;
        const f = along(o.x,o.z), side = laneSide(o.x,o.z), size = body(o);
        const parked = Math.abs(o.speed) < 0.5;
        if (!(f > 0 && f - size.front < 24 && Math.abs(side) < v.spec.wid/2 + size.side + .35 && (parked || (o.speed < v.speed - 1 && Math.cos(angleDiff(o.heading, v.heading)) > 0.7)))) return false;
        if (segmentRemaining>38 && f + size.front + 12 < segmentRemaining) return true;
        // Only stationary obstacles qualify near a junction; moving traffic is
        // too uncertain to overtake across it using local snapshots.
        if (!parked || !straight || f+size.front+12>=segmentRemaining+nextLen) return false;
        if (junction.light && ctx.lightState(b,Math.abs(ux)>Math.abs(uz)) !== 'green') return false;
        if (ctx.vehicles.some(other=>other!==v && other!==o && other.model.group.visible && sameVehicleLevel(other) && Math.hypot(other.x-junction.x,other.z-junction.z)<35)) return false;
        if ([...(ctx.pedestrians ?? []), ...(!ctx.player.inVehicle ? [ctx.player] : [])].some(p=>samePersonLevel(p) && Math.hypot(p.x-junction.x,p.z-junction.z)<20)) return false;
        return true;
      });
      // Оставляем место на весь выезд и возвращение, а не только на текущем
      // кадре: быстрая встречная или машина сзади может быть дальше старых
      // фиксированных 65/18 м и всё равно успеть к полосе объезда.
      const passTime = PASSING_HOLD_SECONDS + passDistance / PASSING_SHIFT_PER_SECOND + PASSING_START_BUFFER_SECONDS;
      const clear = !ctx.vehicles.some(o => {
        if (o === v || !o.model.group.visible || !sameVehicleLevel(o)) return false;
        const f = along(o.x,o.z), side = laneSide(o.x,o.z), size=body(o);
        if (Math.abs(side + passDistance) >= size.side + v.spec.wid/2 + .5) return false;
        const otherSpeed = size.roadSpeed;
        // Сетевая копия с неизвестной скоростью не считается свободным путём
        // в доступном локальном диапазоне. Это не авторитетный прогноз сети.
        if (!Number.isFinite(otherSpeed) || !Number.isFinite(ownSpeed)) return f + size.front > -PASSING_UNKNOWN_SPEED_RANGE && f - size.front < PASSING_UNKNOWN_SPEED_RANGE;
        const front = forwardReserve(otherSpeed, passTime, 65);
        // Своя машина может затормозить перед препятствием, поэтому для
        // приближения сзади нельзя рассчитывать на сохранение её скорости.
        const rear = Math.max(18, Math.max(0, otherSpeed) * passTime + passMargin);
        return f + size.front > -rear && f - size.front < front;
      });
      const people = [...(ctx.pedestrians ?? []), ...(!ctx.player.inVehicle ? [ctx.player] : [])];
      const clearPeople = !people.some(p => {
        if (!samePersonLevel(p)) return false;
        const f = along(p.x,p.z), side = laneSide(p.x,p.z);
        const margin = v.spec.wid/2 + 1;
        return f > -8 && f < 45 && side > -passDistance - margin && side < margin;
      });
      // Пространство между полосами тоже должно быть свободно. Дорогую
      // проверку статических коллизий выполняем только для возможного объезда.
      if (ahead && clear && clearPeople) {
        const lanePos = (v.x-A2.x)*ux + (v.z-A2.z)*uz;
        const lateralSteps = Math.max(1, Math.ceil(passDistance / 0.8));
        let clearWall = true;
        if (ctx.col) {
          for (let i = 0; i <= lateralSteps && clearWall; i++) {
            const side = -passDistance * i / lateralSteps;
            // Хвост длинного кузова тоже проходит коридор перестроения.
            for (let d = -v.spec.len / 2; d <= 30; d += 1) {
              const x = A2.x + ux * (lanePos + d) - uz * side;
              const z = A2.z + uz * (lanePos + d) + ux * side;
              if (ctx.col.query(x, z, v.spec.wid/2+.4).some(box => box.y0 < v.y + vehicleHeight && box.y1 > v.y + .5)) { clearWall = false; break; }
            }
          }
        }
        if (clearWall) this.passingT = PASSING_HOLD_SECONDS;
      }
    }
    // Если встречная машина появилась уже во время манёвра, тормозим;
    // смещение сохраняется, пока возвращение не станет безопасным.
    const passing = this.passingT > 0 || this.passingOffset < -0.5;
    const junctionHazard = passing && this.k+2<this.route.length && Math.hypot(junction.x-v.x,junction.z-v.z)<30 && (
      (junction.light && ctx.lightState(b,Math.abs(ux)>Math.abs(uz)) !== 'green' && Math.hypot(junction.x-v.x,junction.z-v.z)>8) ||
      ctx.vehicles.some(o=>o!==v && o.model.group.visible && sameVehicleLevel(o) && Math.abs(o.speed)>=.5 &&
        Math.abs(Math.sin(angleDiff(o.heading,v.heading)))>.45 && Math.hypot(o.x-junction.x,o.z-junction.z)<28) ||
      [...(ctx.pedestrians ?? []),...(!ctx.player.inVehicle?[ctx.player]:[])].some(p=>samePersonLevel(p) && Math.hypot(p.x-junction.x,p.z-junction.z)<15)
    );
    // Геометрия может появиться уже после принятия решения об объезде.
    // Проверяем весь оставшийся переход к встречной полосе, а не только
    // текущую позицию: иначе водитель успевает врезаться во время сдвига.
    let passWallHazard = false;
    if (passing && ctx.col) {
      const current = laneSide(v.x, v.z), shift = -passDistance - current;
      const halfL = 17.5, halfW = v.spec.wid / 2 + .35 + Math.abs(shift) / 2;
      const cx = v.x + ux * halfL - uz * shift / 2, cz = v.z + uz * halfL + ux * shift / 2;
      const rx = Math.abs(ux) * halfL + Math.abs(uz) * halfW, rz = Math.abs(uz) * halfL + Math.abs(ux) * halfW;
      passWallHazard = ctx.col.query(cx, cz, Math.max(rx, rz) + .01).some(box => {
        if (box.y1 <= v.y + .5 || box.y0 >= v.y + vehicleHeight) return false;
        const bx = (box.x0 + box.x1) / 2, bz = (box.z0 + box.z1) / 2;
        const hx = (box.x1 - box.x0) / 2, hz = (box.z1 - box.z0) / 2, dx = bx - cx, dz = bz - cz;
        return Math.abs(dx) < hx + rx && Math.abs(dz) < hz + rz &&
          Math.abs(dx * ux + dz * uz) < halfL + hx * Math.abs(ux) + hz * Math.abs(uz) &&
          Math.abs(dx * -uz + dz * ux) < halfW + hx * Math.abs(uz) + hz * Math.abs(ux);
      });
    }
    const passHazard = passing && (junctionHazard || passWallHazard || ctx.vehicles.some(o => {
      if (o === v || !o.model.group.visible || !sameVehicleLevel(o)) return false;
      const f=along(o.x,o.z), side=laneSide(o.x,o.z), size=body(o);
      if (f + size.front <= 0 || Math.abs(side + passDistance) >= size.side + v.spec.wid/2 + .5) return false;
      const otherSpeed=size.roadSpeed, approaching=!Number.isFinite(otherSpeed) || otherSpeed < -.5;
      // Новую встречную машину замечаем раньше фиксированных 35 м: при
      // высокой скорости этого расстояния не хватало даже для торможения.
      const horizon=approaching ? forwardReserve(otherSpeed, PASSING_INCOMING_HORIZON_SECONDS, 35) : 35;
      return f - size.front < horizon && (approaching || Math.abs(o.speed) < .5 || Math.cos(angleDiff(o.heading, v.heading)) < -.3);
    }) || [...(ctx.pedestrians ?? []), ...(!ctx.player.inVehicle ? [ctx.player] : [])].some(p => {
      if (!samePersonLevel(p)) return false;
      const f=along(p.x,p.z), side=laneSide(p.x,p.z);
      return f > 0 && f < 25 && Math.abs(side + passDistance) < v.spec.wid/2 + 1;
    }));
    // Проверяем весь коридор до своей полосы, включая текущее положение
    // машины: человек или кузов между полосами тоже мешает перестроению.
    const currentSide = laneSide(v.x, v.z);
    const returnCorridor = (side: number, radius: number) =>
      side + radius > Math.min(0, currentSide) && side - radius < Math.max(0, currentSide);
    const returnWallBlocked = () => {
      if (!ctx.col) return false;
      const segments = Math.max(1, Math.ceil(Math.abs(currentSide) / 0.8));
      for (let i = 0; i <= segments; i++) {
        const side = currentSide * (1 - i / segments);
        for (const front of [-v.spec.len / 2, 0, v.spec.len / 2]) {
          const x = v.x + ux * front + (-uz) * (side - currentSide);
          const z = v.z + uz * front + ux * (side - currentSide);
          if (ctx.col.query(x, z, v.spec.wid / 2 + .35).some(box => box.y0 < v.y + vehicleHeight && box.y1 > v.y + .5)) return true;
        }
      }
      return false;
    };
    const returnBlocked = this.passingOffset < -0.5 && (returnWallBlocked() || ctx.vehicles.some(o => {
      if (o === v || !o.model.group.visible || !sameVehicleLevel(o)) return false;
      const f=along(o.x,o.z), side=laneSide(o.x,o.z), size=body(o);
      // Быстрая машина позади может успеть до нас за время перестроения.
      // Берём проекцию обеих скоростей на направление дороги, а не модуль.
      const otherSpeed = o.speed * (Math.sin(o.heading) * ux + Math.cos(o.heading) * uz);
      const ownSpeed = v.speed * (Math.sin(v.heading) * ux + Math.cos(v.heading) * uz);
      const rearMargin = Math.min(35, 4 + Math.max(0, otherSpeed - ownSpeed) * 2.5);
      return f + size.front > -v.spec.len/2-rearMargin && f - size.front < v.spec.len/2+10 && returnCorridor(side, size.side + v.spec.wid/2 + .5);
    }) || [...(ctx.pedestrians ?? []), ...(!ctx.player.inVehicle ? [ctx.player] : [])].some(p => {
      if (!samePersonLevel(p)) return false;
      const f=along(p.x,p.z), side=laneSide(p.x,p.z);
      return f > -v.spec.len/2-4 && f < v.spec.len/2+10 && returnCorridor(side, v.spec.wid/2 + 1);
    }));
    const wantOffset = this.passingT > 0 || returnBlocked ? -passDistance : 0;
    this.passingOffset += clamp(wantOffset - this.passingOffset, -dt * PASSING_SHIFT_PER_SECOND, dt * PASSING_SHIFT_PER_SECOND);
    tx += -uz * this.passingOffset; tz += ux * this.passingOffset;
    const desired = Math.atan2(tx - v.x, tz - v.z);
    // скорость
    let target = passHazard ? 0 : cruiseFor(kind) * this.speedMul * (this.speeding > 0 ? 1.35 : 1);
    if (this.mode === 'chase' && !passHazard) target = v.spec.maxSpeed * 0.7;
    if (panic && !passHazard) target = Math.max(target, Math.min(this.panicSpeed, v.spec.maxSpeed));
    target = Math.min(target, v.spec.maxSpeed, speedLimit);
    // На своём участке тормозим перед твёрдой геометрией, а не только перед
    // автомобилями. За узел заглядываем только при прямом продолжении полосы.
    if (ctx.col && segmentRemaining > 0.5 && Number.isFinite(v.y) && Number.isFinite(v.spec.hei) && v.spec.hei > 0) {
      let corridorEnd = segmentRemaining;
      // На прямом продолжении можно безопасно видеть за узлом: иначе стена
      // сразу после него обнаруживается слишком поздно для торможения.
      const nextId = this.route[this.k + 2], next = L.nodes[nextId], nextEdge = next ? this.segmentEdge(L, b, nextId) : undefined;
      if (next && nextEdge && laneOff(nextEdge.kind) === laneOff(kind)) {
        const dx = next.x - junction.x, dz = next.z - junction.z, len = Math.hypot(dx, dz);
        if (len > 0 && (ux * dx + uz * dz) / len > .999 && Math.abs(ux * dz - uz * dx) / len < .045) corridorEnd = segmentRemaining + len - 5;
      }
      const lookAhead = Math.min(corridorEnd, Math.max(16, Math.abs(v.speed) * 1.6 + 8) + v.spec.len / 2);
      const halfW = v.spec.wid / 2 + .2, cx = v.x + ux * lookAhead / 2, cz = v.z + uz * lookAhead / 2;
      const rx = Math.abs(ux) * lookAhead / 2 + Math.abs(uz) * halfW, rz = Math.abs(uz) * lookAhead / 2 + Math.abs(ux) * halfW;
      let nearest = Infinity;
      for (const box of ctx.col.query(cx, cz, Math.max(rx, rz) + .01)) {
        if (box.y1 <= v.y + .5 || box.y0 >= v.y + v.spec.hei) continue;
        const bx = (box.x0 + box.x1) / 2, bz = (box.z0 + box.z1) / 2, hx = (box.x1 - box.x0) / 2, hz = (box.z1 - box.z0) / 2;
        const dx = bx - v.x, dz = bz - v.z, along = dx * ux + dz * uz, side = dx * -uz + dz * ux;
        const front = hx * Math.abs(ux) + hz * Math.abs(uz), lateral = hx * Math.abs(uz) + hz * Math.abs(ux);
        if (along + front <= 0 || along - front >= lookAhead || Math.abs(side) >= halfW + lateral) continue;
        // Дополнительные оси x/z исключают AABB за углом диагональной полосы.
        if (Math.abs(bx - cx) >= hx + rx || Math.abs(bz - cz) >= hz + rz) continue;
        nearest = Math.min(nearest, along - front);
      }
      if (nearest < Infinity) {
        const gap = nearest - v.spec.len / 2 - 3;
        target = Math.min(target, Math.sqrt(2 * 3.5 * Math.max(0, gap)));
      }
    }
    // Не занимать перекрёсток при повороте, если место на выезде уже занято
    // человеком или почти стоящей очередью. На прямом участке остаётся действующий объезд;
    // уже начавшийся въезд/объезд не останавливаем посреди перекрёстка.
    if (this.k + 2 < this.route.length && !passing && segmentRemaining > Math.max(5, v.spec.len / 2) && segmentRemaining < 55) {
      const nextId = this.route[this.k + 2], next = L.nodes[nextId], dx = next.x - junction.x, dz = next.z - junction.z, len = Math.hypot(dx, dz);
      if (len > 0.01 && Math.abs(ux * dz - uz * dx) / len > 0.45) {
        const ex = dx / len, ez = dz / len, out = this.lanePt(L, b, nextId, false);
        const blockedVehicle = ctx.vehicles.some(o => {
          if (o === v || !o.model.group.visible || !sameVehicleLevel(o) || Math.abs(o.speed) >= 1.5) return false;
          const fx = Math.sin(o.heading), fz = Math.cos(o.heading), dot = Math.abs(fx * ex + fz * ez), cross = Math.abs(fx * ez - fz * ex);
          const front = dot * o.spec.len / 2 + cross * o.spec.wid / 2, side = cross * o.spec.len / 2 + dot * o.spec.wid / 2;
          const along = (o.x - junction.x) * ex + (o.z - junction.z) * ez;
          const lateral = (o.x - out.x) * -ez + (o.z - out.z) * ex;
          return along > 6 && along - front < 12 + v.spec.len / 2 && Math.abs(lateral) < side + v.spec.wid / 2 + 0.35;
        });
        const personBlocks = (p: {x:number;z:number;y?:number}) => {
          if (!samePersonLevel(p)) return false;
          const along = (p.x - junction.x) * ex + (p.z - junction.z) * ez;
          const lateral = (p.x - out.x) * -ez + (p.z - out.z) * ex;
          return along > 6 && along - 0.5 < 12 + v.spec.len / 2 && Math.abs(lateral) < v.spec.wid / 2 + 0.85;
        };
        const blockedPerson = (!ctx.player.inVehicle && personBlocks(ctx.player)) || (ctx.pedestrians ?? []).some(personBlocks);
        // Прямоугольный коридор выходной полосы против AABB стены. Точная
        // проверка по четырём осям не цепляет дома и встречную полосу рядом.
        let blockedWall = false;
        if (!blockedVehicle && !blockedPerson && ctx.col) {
          const halfL = (12 + v.spec.len / 2 - 7) / 2, halfW = v.spec.wid / 2 + .35;
          const cx = out.x + ex * (7 + halfL), cz = out.z + ez * (7 + halfL);
          const rx = Math.abs(ex) * halfL + Math.abs(ez) * halfW, rz = Math.abs(ez) * halfL + Math.abs(ex) * halfW;
          blockedWall = ctx.col.query(cx, cz, Math.max(rx, rz) + .01).some(box => {
            if (box.y1 <= v.y + .5 || box.y0 >= v.y + v.spec.hei) return false;
            const bx = (box.x0 + box.x1) / 2, bz = (box.z0 + box.z1) / 2;
            const hx = (box.x1 - box.x0) / 2, hz = (box.z1 - box.z0) / 2, dx = bx - cx, dz = bz - cz;
            return Math.abs(dx) < hx + rx && Math.abs(dz) < hz + rz &&
              Math.abs(dx * ex + dz * ez) < halfL + hx * Math.abs(ex) + hz * Math.abs(ez) &&
              Math.abs(dx * -ez + dz * ex) < halfW + hx * Math.abs(ez) + hz * Math.abs(ex);
          });
        }
        if (blockedVehicle || blockedPerson || blockedWall) {
          this.blockedExitNode = b;
          // Оставляем место не только для себя, но и для поворота автобуса
          // или тягача из соседнего потока, пока этот выезд занят.
          const stopLine = JUNCTION_WAIT_LINE + Math.max(0, (v.spec.len - 4.4) / 2);
          target = Math.min(target, Math.sqrt(2 * 4 * Math.max(0, segmentRemaining - stopLine)) * 0.9);
        }
      }
    }
    const distB = Math.hypot(B.x - v.x, B.z - v.z);
    if (this.k + 2 < this.route.length) {
      const C = L.nodes[this.route[this.k + 2]], Bn = L.nodes[b], An = L.nodes[a];
      const turn = Math.abs(angleDiff(Math.atan2(Bn.x - An.x, Bn.z - An.z), Math.atan2(C.x - Bn.x, C.z - Bn.z)));
      if (turn > 0.4) target = Math.min(target, Math.sqrt(6 * 6 + 2 * 5 * Math.max(0, distB - 4)) * (panic ? 1.45 : 1));
    } else if (this.mode === 'route') {
      const stopDistance=finalSegment ? Math.hypot(this.final!.x-v.x,this.final!.z-v.z) : distB;
      target = Math.min(target, Math.sqrt(2 * 4 * Math.max(0, stopDistance - 2)) + 1);
    }
    // светофор
    const bn = L.nodes[b];
    if (this.obeyLights && !panic && bn.light) {
      const An = L.nodes[a];
      const ew = Math.abs(bn.x - An.x) > Math.abs(bn.z - An.z);
      const st = ctx.lightState(b, ew);
      if (this.lightDecisionNode !== b) {
        this.lightDecisionNode = b;
        this.ignoreThisLight = this.trafficViolations && this.mode === 'wander' && ctx.rand() < 0.03;
      }
      // Место для размаха поворачивающего грузовика на зелёный. Если
      // водитель уже внутри узла, ему нужно освободить его, а не замереть.
      const lightExtra = Number.isFinite(v.spec.len) ? Math.max(0, (v.spec.len - 4.4) / 2) : 0;
      const lightDistance = Math.hypot(bn.x - v.x, bn.z - v.z);
      const dn = lightDistance - (JUNCTION_WAIT_LINE + .5) - lightExtra;
      if (!this.ignoreThisLight && (st === 'red' || (st === 'yellow' && dn > 4)) && lightDistance > 9 + lightExtra) target = Math.min(target, Math.sqrt(2 * 5 * Math.max(0, dn)) * 0.9);
      if (st === 'flash' && dn < 12) target = Math.min(target, 7);
    }
    return this.apply(v, dt, desired, target, ctx);
  }
  private finish(v: Vehicle, dt: number, ctx: AICtx) {
    if (this.mode === 'chase') { this.replan = 0; return this.apply(v, dt, v.heading, 2, ctx); }
    if (this.mode === 'wander') { return this.apply(v, dt, v.heading, 0, ctx); }
    if (this.mode === 'route' && this.final) {
      const d = Math.hypot(this.final.x - v.x, this.final.z - v.z);
      const desired = Math.atan2(this.final.x - v.x, this.final.z - v.z);
      if (d > 3 && !this.arrived) return this.apply(v, dt, desired, this.directTarget(v, ctx, desired, d, clamp(d * 0.8, 0, 8)), ctx);
      // Радиус прибытия не должен срабатывать через препятствие: услуги и
      // такси завершат вызов только после освобождения прямого пути к точке.
      if (!this.arrived && this.directWallDistance(v, ctx, desired, d) < Infinity) return this.apply(v, dt, v.heading, 0, ctx);
    }
    if (!this.arrived) { this.arrived = true; this.mode = 'idle'; this.onArrive?.(); }
    return this.apply(v, dt, v.heading, 0, ctx);
  }
  private apply(v: Vehicle, dt: number, desired: number, target: number, ctx?: AICtx) {
    if (ctx && target > 0) {
      // Узел остаётся занятым и после раннего перехода водителя на следующий
      // отрезок: иначе поперечный поток видит его свободным посреди манёвра.
      // У длинного транспорта нос и хвост дольше занимают перекрёсток;
      // уступающему также нужно место для размаха при повороте соседа.
      const extraLength = (vehicle: Vehicle) => Number.isFinite(vehicle.spec.len) ? Math.max(0, (vehicle.spec.len - 4.4) / 2) : 0;
      const nodes = [this.route[this.k + 1], this.route[this.k]];
      for (let index = 0; index < nodes.length; index++) {
        const nb = nodes[index], nd = ctx.L.nodes[nb];
        if (!nd || !Number.isFinite(nd.x) || !Number.isFinite(nd.z)) continue;
        const myD = Math.hypot(nd.x - v.x, nd.z - v.z), leaving = index === 1;
        if (myD > (leaving ? 12 + extraLength(v) : JUNCTION_APPROACH_RADIUS + extraLength(v))) continue;
        for (const o of ctx.vehicles) {
          if (o === v || !o.ai || !o.model.group.visible || !aiSameLevel(v.y,v.spec.hei,o.role === 'npcpuppet' ? undefined : o.y,o.spec.hei)) continue;
          const od = Math.hypot(nd.x - o.x, nd.z - o.z);
          const otherLeaving = o.ai.route[o.ai.k] === nb && od < 12 + extraLength(o);
          if (!otherLeaving && o.ai.route[o.ai.k + 1] !== nb) continue;
          if (od > JUNCTION_APPROACH_RADIUS + extraLength(o) || !Number.isFinite(od)) continue;
          // Встречные машины, поворачивающие на перекрёстке, могут пересечься,
          // хотя их направления до начала манёвра противоположны. Сохраняем
          // направление въезда и после раннего переключения отрезка.
          const approach = (ai: AIDriver, departed: boolean) => {
            const i = ai.k + (departed ? -1 : 0), start = ctx.L.nodes[ai.route[i]], end = ctx.L.nodes[ai.route[i + 1]], next = ctx.L.nodes[ai.route[i + 2]];
            if (!start || !end) return null;
            const dx = end.x - start.x, dz = end.z - start.z, len = Math.hypot(dx, dz);
            if (!Number.isFinite(len) || len < 0.01) return null;
            const nx = next ? next.x - end.x : dx, nz = next ? next.z - end.z : dz, nl = Math.hypot(nx, nz);
            return { x: dx / len, z: dz / len, turn: Number.isFinite(nl) && nl > 0.01 && Math.abs(dx * nz - dz * nx) / (len * nl) > 0.45 };
          };
          const myApproach = approach(this, leaving), otherApproach = approach(o.ai, otherLeaving);
          let conflicting = Math.abs(Math.sin(angleDiff(o.heading, v.heading))) > 0.45;
          if (myApproach && otherApproach) {
            const cross = Math.abs(myApproach.x * otherApproach.z - myApproach.z * otherApproach.x);
            const dot = myApproach.x * otherApproach.x + myApproach.z * otherApproach.z;
            conflicting = cross > 0.45 || (dot < -0.7 && (myApproach.turn || otherApproach.turn)) ||
              // Следующий за автобусом не должен срезать его поворот: дождаться,
              // пока ведущий очистит узел, даже при одинаковом направлении въезда.
              (dot > 0.7 && (myApproach.turn || otherApproach.turn));
          }
          if (!conflicting) continue;
          const from = ctx.L.nodes[o.ai.route[o.ai.k]];
          const safeStop = Number.isFinite(o.spec.len) && o.spec.len > 0 ? 7 + o.spec.len / 2 : Infinity;
          const turnRoom = Math.max(safeStop, JUNCTION_TURN_CLEAR_RADIUS + extraLength(o));
          const stopped = !otherLeaving && Math.abs(o.speed) < 0.3;
          // Уступаем потокам, пока собственный выезд занят, но только если
          // действительно стоим достаточно далеко от размаха чужого кузова.
          if (stopped && od > turnRoom && o.ai.blockedExitNode === nb) continue;
          const requiredRoom = myApproach?.turn && extraLength(v) > 0 ? turnRoom : safeStop;
          if (stopped && od > Math.max(12, requiredRoom) && o.ai.mode === 'idle') continue;
          // Стоящий на красный не блокирует зелёный. Машину, уже оказавшуюся
          // слишком близко для нашего поворота, нарушителя и едущую не игнорируем.
          if (stopped && od > requiredRoom && nd.light && from && o.ai.obeyLights && o.ai.panicT <= 0 && !o.ai.ignoreThisLight) {
            const ew = Math.abs(nd.x - from.x) > Math.abs(nd.z - from.z);
            if (ctx.lightState(nb, ew) === 'red') continue;
          }
          // Общий порядок полос расстояния и ID транзитивен: попарный допуск
          // «плюс-минус метр» мог создать круг из трёх уступающих водителей.
          // Для старых объектов без уникального ID используем порядок списка.
          const myHasId = Number.isSafeInteger(v.id), otherHasId = Number.isSafeInteger(o.id);
          const myRank = Math.floor(myD / JUNCTION_PRIORITY_BAND), otherRank = Math.floor(od / JUNCTION_PRIORITY_BAND);
          const tieFirst = myHasId !== otherHasId ? otherHasId :
            myHasId && o.id !== v.id ? o.id < v.id :
            ctx.vehicles.indexOf(v) < 0 || ctx.vehicles.indexOf(o) < ctx.vehicles.indexOf(v);
          const otherFirst = otherLeaving !== leaving ? otherLeaving :
            myRank !== otherRank ? (leaving ? otherRank > myRank : otherRank < myRank) : tieFirst;
          const longPairMargin = extraLength(v) > 0 && extraLength(o) > 0 ? 2 : 0;
          const turnMargin = (extraLength(v) > 0 || extraLength(o) > 0) && (myApproach?.turn || otherApproach?.turn) ? 5 : 0;
          // Проверяем всех соседей, а не первого уступаемого: более дальний
          // автобус может требовать большего запаса, чем легковая рядом.
          if (otherFirst) target = Math.min(target, Math.max(0, (myD - 8 - extraLength(v) - extraLength(o) - longPairMargin - turnMargin) * 0.85));
        }
      }
      // Дистанция зависит от скорости и реальных габаритов соседнего кузова.
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const check = (ox: number, oz: number, longRadius: number, sideRadius: number, alongSpeed = 0) => {
        const dx = ox - v.x, dz = oz - v.z;
        const f = dx * fx + dz * fz, l = dx * fz - dz * fx;
        const look = Math.max(16, Math.abs(v.speed) * 1.6 + 8);
        if (f <= 0 || f > v.spec.len / 2 + longRadius + look || Math.abs(l) > v.spec.wid / 2 + sideRadius + 0.35) return;
        const gap = f - v.spec.len / 2 - longRadius - 2.5;
        // Запас должен покрывать остановку обоих автомобилей, а не только
        // разницу скоростей: впереди идущий может резко затормозить до нуля.
        const leadSpeed = Math.max(0, alongSpeed);
        const safeSpeed = Math.sqrt(leadSpeed * leadSpeed + 2 * 3.5 * Math.max(0, gap - 2));
        target = Math.min(target, gap < 2 ? 0 : safeSpeed);
        if (gap < 1) v.shock = Math.max(v.shock, 0.25);
      };
      for (const o of ctx.vehicles) {
        if (o === v || !o.model.group.visible || !aiSameLevel(v.y,v.spec.hei,o.role === 'npcpuppet' ? undefined : o.y,o.spec.hei)) continue;
        if (Math.abs(o.x - v.x) + Math.abs(o.z - v.z) > 80) continue;
        const ofx = Math.sin(o.heading), ofz = Math.cos(o.heading);
        const longitudinal = Math.abs(ofx * fx + ofz * fz), transverse = Math.abs(ofx * fz - ofz * fx);
        const longRadius = o.spec.len / 2 * longitudinal + o.spec.wid / 2 * transverse;
        const sideRadius = o.spec.len / 2 * transverse + o.spec.wid / 2 * longitudinal;
        check(o.x, o.z, longRadius, sideRadius, o.speed * (ofx * fx + ofz * fz));
      }
      if (!ctx.player.inVehicle && aiSameLevel(v.y,v.spec.hei,ctx.player.y,1.8)) check(ctx.player.x, ctx.player.z, 0.5, 0.5);
      for (const p of ctx.pedestrians ?? []) {
        if (aiSameLevel(v.y,v.spec.hei,p.y,1.8) && Math.abs(p.x-v.x)+Math.abs(p.z-v.z) < 80) check(p.x, p.z, 0.5, 0.5);
      }
    }
    if (v.shock > 0) { v.shock -= dt; target = 0; }
    const diff = angleDiff(v.heading, desired);
    const tr = (1.6 / (1 + Math.abs(v.speed) * 0.04)) * dt * Math.min(1, Math.abs(v.speed) / 2 + 0.2);
    v.heading += clamp(diff, -tr, tr);
    if (Math.abs(diff) > 1.2) target = Math.min(target, 4);
    const accel = v.spec.accel * 0.8, brake = 9;
    if (v.speed < target) v.speed = Math.min(target, v.speed + accel * dt); else v.speed = Math.max(target, v.speed - brake * dt);
    v.steer = clamp(diff * 2, -1, 1);
    v.x += Math.sin(v.heading) * v.speed * dt; v.z += Math.cos(v.heading) * v.speed * dt;
    v.rpm = 900 + (v.speed / v.spec.maxSpeed) * 5000;
    return { desired, target };
  }
}
/** Shortest horizontal vector between two vehicle centre-line segments.
 * The capsule approximation is discrete at the current frame, not swept. */
export function vehicleAxisContact(a: {x:number;z:number;fx:number;fz:number;len:number;wid:number}, b: {x:number;z:number;fx:number;fz:number;len:number;wid:number}) {
  const al=Math.max(0,(a.len-a.wid)/2), bl=Math.max(0,(b.len-b.wid)/2);
  const ax=a.x-a.fx*al, az=a.z-a.fz*al, bx=b.x-b.fx*bl, bz=b.z-b.fz*bl;
  const ux=2*a.fx*al, uz=2*a.fz*al, vx=2*b.fx*bl, vz=2*b.fz*bl;
  const cross=(x:number,z:number,y:number,w:number)=>x*w-z*y;
  const den=cross(ux,uz,vx,vz);
  if(Math.abs(den)>1e-9) {
    const t=cross(bx-ax,bz-az,vx,vz)/den, s=cross(bx-ax,bz-az,ux,uz)/den;
    if(t>=0 && t<=1 && s>=0 && s<=1)return {dx:0,dz:0,distance:0};
  }
  let dx=0,dz=0,best=Infinity;
  const consider=(px:number,pz:number,qx:number,qz:number)=>{
    const x=qx-px,z=qz-pz,d=x*x+z*z;if(d<best){best=d;dx=x;dz=z;}
  };
  const project=(px:number,pz:number,sx:number,sz:number,tx:number,tz:number)=>{
    const sq=tx*tx+tz*tz, t=sq>1e-12?clamp(((px-sx)*tx+(pz-sz)*tz)/sq,0,1):0;
    return {x:sx+tx*t,z:sz+tz*t};
  };
  for(const t of [0,1]) {
    const x=ax+ux*t,z=az+uz*t,q=project(x,z,bx,bz,vx,vz);consider(x,z,q.x,q.z);
    const x2=bx+vx*t,z2=bz+vz*t,p=project(x2,z2,ax,az,ux,uz);consider(p.x,p.z,x2,z2);
  }
  return {dx,dz,distance:Math.sqrt(best)};
}

/** Sample a moving vehicle's path against a stationary snapshot of another.
 * Existing overlaps are left to the regular collision solver, so driving away
 * is not blocked. This is local/discrete, not a server-authoritative sweep. */
export function vehicleSweepContact(a: {x:number;z:number;y:number;heading:number;len:number;wid:number;hei:number},
 end: {x:number;z:number;y:number;heading:number}, b: {x:number;z:number;y:number;heading:number;len:number;wid:number;hei:number}) {
  if(![a.x,a.z,a.y,a.heading,a.len,a.wid,a.hei,end.x,end.z,end.y,end.heading,b.x,b.z,b.y,b.heading,b.len,b.wid,b.hei].every(Number.isFinite))return null;
  const dx=end.x-a.x,dz=end.z-a.z,travel=Math.hypot(dx,dz),delta=end.heading-a.heading;
  if(!Number.isFinite(travel)||!Number.isFinite(delta))return null;
  const turn=Math.atan2(Math.sin(delta),Math.cos(delta));
  const count=Math.max(1,Math.ceil(travel/.2),Math.ceil(Math.abs(turn)/.05));
  // Avoid unbounded work on a teleport or corrupt state; no guarantee for it.
  if(count>96)return null;
  const radius=Math.hypot(a.len,a.wid)/2+Math.hypot(b.len,b.wid)/2;
  const proj=travel>0?clamp(((b.x-a.x)*dx+(b.z-a.z)*dz)/(travel*travel),0,1):0;
  if(Math.hypot(a.x+proj*dx-b.x,a.z+proj*dz-b.z)>radius)return null;
  const bf={x:b.x,z:b.z,fx:Math.sin(b.heading),fz:Math.cos(b.heading),len:b.len,wid:b.wid};
  const overlap=(t:number)=>{
    const y=a.y+(end.y-a.y)*t;if(y>=b.y+b.hei || b.y>=y+a.hei)return false;
    const angle=a.heading+turn*t;
    return vehicleAxisContact({x:a.x+dx*t,z:a.z+dz*t,fx:Math.sin(angle),fz:Math.cos(angle),len:a.len,wid:a.wid},bf).distance<(a.wid+b.wid)*.475;
  };
  if(overlap(0))return null;
  for(let i=1;i<=count;i++)if(overlap(i/count))return i/count;
  return null;
}

/** Проверка свободного места для новой машины, независимо от скорости соседей. */
export function trafficSpawnOverlap(a: {x:number;z:number;heading:number;len:number;wid:number}, b: {x:number;z:number;heading:number;len:number;wid:number}, margin = 1): boolean {
  const af = [Math.sin(a.heading), Math.cos(a.heading)], bf = [Math.sin(b.heading), Math.cos(b.heading)];
  const ar = [af[1], -af[0]], br = [bf[1], -bf[0]], dx = b.x - a.x, dz = b.z - a.z;
  for (const axis of [af, ar, bf, br]) {
    const dot = (v: number[]) => Math.abs(v[0] * axis[0] + v[1] * axis[1]);
    const ra = dot(af) * a.len / 2 + dot(ar) * a.wid / 2;
    const rb = dot(bf) * b.len / 2 + dot(br) * b.wid / 2;
    if (Math.abs(dx * axis[0] + dz * axis[1]) >= ra + rb + margin) return false;
  }
  return true;
}

/** Пересечение кузовов с учётом поворота и относительной скорости. */
export function trafficCrash(a: Pick<Vehicle, 'x' | 'y' | 'z' | 'heading' | 'speed' | 'spec'>, b: Pick<Vehicle, 'x' | 'y' | 'z' | 'heading' | 'speed' | 'spec'>): boolean {
  // Roads may cross on bridges; horizontal overlap alone must not remove traffic.
  if (![a.y,b.y,a.spec.hei,b.spec.hei].every(Number.isFinite) || a.spec.hei <= 0 || b.spec.hei <= 0) return false;
  if (a.y >= b.y + b.spec.hei || b.y >= a.y + a.spec.hei) return false;
  const af = [Math.sin(a.heading), Math.cos(a.heading)], bf = [Math.sin(b.heading), Math.cos(b.heading)];
  const ar = [af[1], -af[0]], br = [bf[1], -bf[0]], dx = b.x - a.x, dz = b.z - a.z;
  const rv = Math.hypot(af[0] * a.speed - bf[0] * b.speed, af[1] * a.speed - bf[1] * b.speed);
  if (rv < 2) return false;
  for (const axis of [af, ar, bf, br]) {
    const dot = (v: number[]) => Math.abs(v[0] * axis[0] + v[1] * axis[1]);
    const ra = dot(af) * a.spec.len * 0.48 + dot(ar) * a.spec.wid * 0.46;
    const rb = dot(bf) * b.spec.len * 0.48 + dot(br) * b.spec.wid * 0.46;
    if (Math.abs(dx * axis[0] + dz * axis[1]) >= ra + rb) return false;
  }
  return true;
}
export function nearestNodeFast(L: WorldLayout, x: number, z: number) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < L.nodes.length; i++) { const n = L.nodes[i]; const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z); if (d < bd) { bd = d; bi = i; } }
  return bi;
}
