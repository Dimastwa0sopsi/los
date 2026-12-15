// 50 команд чата: имущество, транспорт, бизнес, деньги и навигация.
// Каждая команда делает что-то настоящее — без «заглушек ради галочки».
import type { Game } from './game';
import { KIOSK_TYPES, KIOSK_HOURLY_INCOME, VEHICLES, ITEMS, SHOP_ITEMS, EMOTES } from './data';
import { carValue, repairCost, type KioskOwn } from './state';

export type CmdCat = 'prop' | 'car' | 'biz' | 'money' | 'world';
export interface Cmd { name: string; aliases?: string[]; args?: string; cat: CmdCat; desc: string; run: (g: Game, arg: string) => void }
export const CAT_NAMES: Record<CmdCat, string> = { prop: '🏠 Недвижимость', car: '🚘 Транспорт', biz: '🏪 Бизнес', money: '💵 Деньги и розыск', world: '🧭 Мир и сервис' };

const $ = (n: number) => '$' + Math.round(n).toLocaleString('ru');
const say = (g: Game, t: string) => g.sysMsg(t);
const near = (g: Game) => g.playerWorldPos();
const num = (arg: string, d = 1) => { const n = parseInt(arg, 10); return Number.isFinite(n) && n > 0 ? n : d; };

/** ближайшая к игроку своя машина (или мировая сущность по uid) */
function myCar(g: Game, arg: string) {
  const cars = g.getState().vehicles;
  if (!cars.length) { say(g, 'У вас нет транспорта'); return null; }
  const n = parseInt(arg, 10);
  if (n >= 1 && n <= cars.length) return cars[n - 1];
  const p = near(g);
  const withDist = cars.map((c) => {
    const v = g.vehicles.find((x) => x.owned?.uid === c.uid);
    return { c, d: v ? Math.hypot(v.x - p.x, v.z - p.z) : 1e9 };
  }).sort((a, b) => a.d - b.d);
  if (withDist[0].d > 60 && cars.length > 1) {
    say(g, `Укажите номер: ${cars.map((c, i) => `${i + 1}) ${VEHICLES[c.type]?.name ?? c.type}`).join(' · ')}`);
    return null;
  }
  return withDist[0].c;
}
function myHome(g: Game, arg: string) {
  const props = g.getState().properties;
  if (!props.length) { say(g, 'У вас нет недвижимости'); return null; }
  const n = parseInt(arg, 10);
  if (n >= 1 && n <= props.length) return props[n - 1];
  const cur = g.homeId();
  if (cur) return cur;
  const p = near(g);
  return props.map((id) => {
    const b = g.L.buildings[+id.split(':')[0]];
    return { id, d: b ? Math.hypot(b.door.x - p.x, b.door.z - p.z) : 1e9 };
  }).sort((a, b) => a.d - b.d)[0].id;
}
function myBiz(g: Game, arg: string) {
  const ks = g.getState().kiosks;
  if (!ks.length) { say(g, 'У вас нет бизнеса'); return null; }
  if (!arg.trim()) return ks[0];
  if (!/^[1-9]\d*$/.test(arg.trim())) { say(g, 'Укажите номер бизнеса из /mybiz'); return null; }
  const n = Number(arg);
  if (!Number.isSafeInteger(n) || n > ks.length) { say(g, 'Бизнес с таким номером не найден. Посмотрите /mybiz'); return null; }
  return ks[n - 1];
}

function saveBizChange(g: Game, k: KioskOwn, previous: { closed: boolean | undefined; last: number; acc: number; incomeVersion: 2 | undefined }): boolean {
  if (g.online) { g.saveGame(); return true; } // Online saves are not authoritative.
  let saved = false;
  try { saved = g.save(); } catch { /* failed to prepare or write local save */ }
  if (saved) return true;
  if (previous.closed === undefined) delete k.closed; else k.closed = previous.closed;
  k.last = previous.last; k.acc = previous.acc;
  if (previous.incomeVersion === undefined) delete k.incomeVersion; else k.incomeVersion = previous.incomeVersion;
  say(g, 'Изменение отменено: не удалось сохранить игру. Проверьте хранилище браузера');
  return false;
}

export const COMMANDS: Cmd[] = [
  { name: 'voice', aliases: ['войс'], args: '[on/off/status]', cat: 'world', desc: 'микрофон: on — включить, off — выключить, status — состояние (только онлайн)', run: (g, arg) => {
    const action = arg.toLowerCase();
    if (!g.online || !g.net?.ready) { say(g, 'Голос доступен только при подключении к онлайн-серверу'); return; }
    if (!g.net.voiceSupported) { say(g, 'Голос недоступен: сервер необходимо обновить'); return; }
    if (!action || action === 'status' || action === 'статус') { say(g, `🎙 Микрофон: ${g.voice.starting ? 'ожидание разрешения' : g.voice.micOn ? 'включён' : 'выключен'}. ${g.settings?.voiceEnabled === false ? 'Голос рядом выключен в настройках.' : 'Голос рядом слышен автоматически.'}`); return; }
    if (action === 'on' || action === 'вкл') {
      if (g.voice.micOn || g.voice.starting) { say(g, 'Микрофон уже включён или запрашивается'); return; }
      if (g.settings?.voiceEnabled === false) { say(g, 'Включите голос рядом в настройках звука'); return; }
      g.toggleVoice(); say(g, 'Запрашиваем доступ к микрофону'); return;
    }
    if (action === 'off' || action === 'выкл') {
      if (!g.voice.micOn && !g.voice.starting) { say(g, 'Микрофон уже выключен'); return; }
      g.voice.stopMicrophone(); say(g, 'Микрофон выключен'); return;
    }
    say(g, 'Использование: /voice on, /voice off, /voice status');
  } },
  // ---------- недвижимость ----------
  { name: 'sellhouse', aliases: ['sellhome'], args: '[номер]', cat: 'prop', desc: 'продать дом/квартиру государству за 60%', run: (g, a) => g.sellHome(a) },
  { name: 'myhouses', aliases: ['homes'], cat: 'prop', desc: 'список вашей недвижимости', run: (g) => {
    const p = g.getState().properties;
    say(g, p.length ? `🏠 Недвижимость (${p.length}): ${p.map((id, i) => `${i + 1}) ${g.propertyName(id)}${g.isLocked(id) ? ' 🔒' : ''}`).join(' · ')}` : 'У вас нет недвижимости');
  } },
  { name: 'housevalue', args: '[номер]', cat: 'prop', desc: 'оценка жилья и цена продажи государству', run: (g, a) => {
    const id = myHome(g, a); if (!id) return;
    const [bi, u] = id.split(':').map(Number); const b = g.L.buildings[bi];
    const price = g.unitPrice(b, u);
    say(g, `${g.propertyName(id)}: рыночная ${$(price)} · государству ${$(Math.round(price * 0.6))}`);
  } },
  { name: 'sethome', args: '[номер]', cat: 'prop', desc: 'сделать жильё точкой появления', run: (g, a) => {
    const id = myHome(g, a); if (!id) return;
    g.getState().spawnHome = id; g.saveGame();
    say(g, `🏠 Точка появления: ${g.propertyName(id)}`);
  } },
  { name: 'lockhome', args: '[номер]', cat: 'prop', desc: 'запереть или открыть жильё', run: (g, a) => {
    const id = myHome(g, a); if (!id) return;
    g.toggleLock(id);
    say(g, `${g.isLocked(id) ? '🔒 Закрыто' : '🔓 Открыто'}: ${g.propertyName(id)}`);
  } },
  { name: 'homeinfo', cat: 'prop', desc: 'где вы живёте и сколько это стоит', run: (g) => {
    const p = g.getState().properties;
    if (!p.length) { say(g, 'Жилья нет. Дома продаются в деревнях, квартиры — в городе'); return; }
    const total = p.reduce((acc, id) => { const [bi, u] = id.split(':').map(Number); return acc + g.unitPrice(g.L.buildings[bi], u); }, 0);
    say(g, `🏠 Объектов: ${p.length} · суммарная стоимость ${$(total)} · точка появления: ${g.getState().spawnHome ? g.propertyName(g.getState().spawnHome!) : 'по умолчанию'}`);
  } },
  { name: 'sellallhouses', cat: 'prop', desc: 'продать всю недвижимость государству', run: (g) => {
    const total = g.getState().properties.length;
    if (!total) { say(g, 'У вас нет недвижимости'); return; }
    const before = g.getState().money;
    for (let i = 0; i < total && g.getState().properties.length; i++) g.sellHome('1');
    say(g, `🏠 Продано объектов: ${total - g.getState().properties.length}. Выручка ${$(g.getState().money - before)}`);
  } },
  { name: 'property', cat: 'prop', desc: 'открыть планшет → «Имущество»', run: (g) => g.openTablet('estate') },
  { name: 'garage', cat: 'prop', desc: 'купить ближайший гараж', run: (g) => {
    const p = near(g);
    const list = g.L.garages.map((gr) => ({ gr, d: Math.hypot(gr.x - p.x, gr.gateZ - p.z) })).sort((a, b) => a.d - b.d);
    const g0 = list[0]?.gr; if (!g0) { say(g, 'Гаражи не найдены'); return; }
    if (g.getState().garages.includes(g0.id)) { say(g, `Гараж №${g0.id + 1} уже ваш`); g.destination = { x: g0.x, z: g0.gateZ }; return; }
    g.buyGarage(g0.id);
  } },
  { name: 'sellgarage', cat: 'prop', desc: 'продать гараж государству (60%)', run: (g) => {
    const own = g.getState().garages; if (!own.length) { say(g, 'У вас нет гаража'); return; }
    g.sellGarage(own[own.length - 1]);
  } },

  // ---------- транспорт ----------
  { name: 'trunk', cat: 'car', desc: 'открыть или закрыть крышку у задней части своего автомобиля', run: (g) => g.testTrunkCommand() },
  { name: 'sellcar', args: '[номер]', cat: 'car', desc: 'сдать машину в трейд-ин (60%)', run: (g, a) => g.sellCarCmd(a) },
  { name: 'mycars', cat: 'car', desc: 'список машин с состоянием', run: (g) => {
    const c = g.getState().vehicles;
    if (!c.length) { say(g, 'У вас нет транспорта. Автосалоны — на шоссе и в городе'); return; }
    say(g, c.map((o, i) => `${i + 1}) ${VEHICLES[o.type]?.name ?? o.type} · ${Math.round(o.condition * 100)}% · ${Math.round(o.fuel)}%⛽ · ${Math.round(o.mileage / 1000)} тыс.км`).join(' | '));
  } },
  { name: 'carvalue', args: '[номер]', cat: 'car', desc: 'оценка машины', run: (g, a) => {
    const o = myCar(g, a); if (!o) return;
    say(g, `${VEHICLES[o.type]?.name}: рынок ${$(carValue(o.type, o.year, o.mileage, o.condition))} · государству ${$(Math.round(carValue(o.type, o.year, o.mileage, o.condition) * 0.6))}`);
  } },
  { name: 'lockcar', aliases: ['lk'], cat: 'car', desc: 'запереть/открыть ближайшую машину', run: (g) => g.toggleCarLock() },
  { name: 'pts', args: '[номер]', cat: 'car', desc: 'игровой ПТС вашей машины', run: (g, a) => {
    const o = myCar(g, a); if (!o) return;
    const doc = g.vehicleDocument(o.uid); if (doc) g.openPanel({ type: 'info', title: '📄 ПТС', text: doc });
  } },
  { name: 'carlock', args: '[номер]', cat: 'car', desc: 'закрыть свою машину поблизости', run: (g, a) => {
    const o = myCar(g, a); if (!o) return; const v = g.ownedVehicleNear(o.uid), p = near(g);
    if (!v || (v !== g.inVeh && Math.hypot(v.x-p.x, v.z-p.z) > 25)) { say(g, 'Подойдите к машине'); return; }
    if (o.locked) { say(g, 'Машина уже закрыта'); return; } o.locked = true; g.saveGame(); say(g, '🔒 Машина закрыта');
  } },
  { name: 'carunlock', args: '[номер]', cat: 'car', desc: 'открыть свою машину поблизости', run: (g, a) => {
    const o = myCar(g, a); if (!o) return; const v = g.ownedVehicleNear(o.uid), p = near(g);
    if (!v || (v !== g.inVeh && Math.hypot(v.x-p.x, v.z-p.z) > 25)) { say(g, 'Подойдите к машине'); return; }
    if (!o.locked) { say(g, 'Машина уже открыта'); return; } o.locked = false; g.saveGame(); say(g, '🔓 Машина открыта');
  } },
  { name: 'carwhere', args: '[номер]', cat: 'car', desc: 'маршрут к своей машине', run: (g, a) => {
    const o = myCar(g, a); if (!o) return; const v = g.ownedVehicleNear(o.uid);
    if (!v) { say(g, 'Машина не вызвана'); return; } g.destination = { x: v.x, z: v.z }; say(g, 'Маршрут к машине проложен');
  } },
  { name: 'carplates', args: '[номер]', cat: 'car', desc: 'номер и состояние табличек', run: (g, a) => {
    const o = myCar(g, a); if (!o) return; say(g, `Номер ${o.tuning.plate || 'отсутствует'} · передний ${o.tuning.plateFront === false ? 'снят' : 'на месте'} · задний ${o.tuning.plateBack === false ? 'снят' : 'на месте'}`);
  } },
  { name: 'carfuel', args: '[номер]', cat: 'car', desc: 'запас топлива', run: (g, a) => { const o = myCar(g, a); if (o) say(g, `Топливо: ${Math.round(o.fuel)}%`); } },
  { name: 'carmileage', args: '[номер]', cat: 'car', desc: 'пробег машины', run: (g, a) => { const o = myCar(g, a); if (o) say(g, `Пробег: ${Math.round(o.mileage / 1000)} км`); } },
  { name: 'carcondition', args: '[номер]', cat: 'car', desc: 'состояние машины', run: (g, a) => { const o = myCar(g, a); if (o) say(g, `Состояние: ${Math.round(o.condition * 100)}%`); } },
  { name: 'repair', args: '[номер]', cat: 'car', desc: 'отремонтировать машину (нужно быть рядом)', run: (g, a) => {
    const o = myCar(g, a); if (!o) return;
    const v = g.vehicles.find((x) => x.owned?.uid === o.uid);
    if (!v) { say(g, 'Машина далеко — ремонт возможен только рядом с ней'); return; }
    const cost = repairCost({ ...o, missing: v.model.missingParts() });
    say(g, `Стоимость ремонта ${$(cost)}`);
    g.repairVehicle(o.uid);
  } },
  { name: 'refuel', args: '[номер]', cat: 'car', desc: 'заправить машину ($3/л, нужна АЗС рядом)', run: (g, a) => {
    const o = myCar(g, a); if (!o) return;
    const v = g.vehicles.find((x) => x.owned?.uid === o.uid);
    if (!v) { say(g, 'Машина далеко'); return; }
    if (v.fuel >= 99) { say(g, 'Бак полон'); return; }
    const p = near(g);
    const gas = g.L.buildings.filter((b) => b.kind === 'gas' || b.kind === 'service').sort((b1, b2) => Math.hypot(b1.door.x - p.x, b1.door.z - p.z) - Math.hypot(b2.door.x - p.x, b2.door.z - p.z))[0];
    if (!gas || Math.hypot(gas.door.x - p.x, gas.door.z - p.z) > 60) { say(g, 'Подъезжайте к АЗС'); return; }
    const need = 100 - v.fuel; const cost = Math.ceil(need * 3);
    if (g.getState().money < cost) { say(g, `Нужно ${$(cost)}`); return; }
    g.getState().money -= cost; v.fuel = 100; o.fuel = 100; g.saveGame();
    say(g, `⛽ Бак полон: ${$(cost)}`);
  } },
  { name: 'deliver', args: '[номер]', cat: 'car', desc: 'доставить машину к вам', run: (g, a) => {
    const o = myCar(g, a); if (!o) return;
    g.deliverCar(o.uid);
  } },
  { name: 'plate', cat: 'car', desc: 'как получить и установить номер', run: (g) => {
    say(g, g.online ? 'Выдача номеров онлайн пока не подключена' : 'Получите случайный номер в полиции; установите его возле своей машины через инвентарь');
  } },
  { name: 'park', args: '[номер]', cat: 'car', desc: 'убрать машину с улицы (сохранится)', run: (g, a) => {
    const o = myCar(g, a); if (!o) return;
    const v = g.vehicles.find((x) => x.owned?.uid === o.uid);
    if (v) { if (g.inVeh === v) g.exitVehicle(true); g.removeVehicle(v); }
    o.pos = null; g.saveGame();
    say(g, `🅿️ ${VEHICLES[o.type]?.name} убрана с улицы — вызовете командой /deliver`);
  } },
  { name: 'sellallcars', cat: 'car', desc: 'продать весь транспорт государству', run: (g) => {
    const total = g.getState().vehicles.length;
    if (!total) { say(g, 'У вас нет транспорта'); return; }
    const before = g.getState().money;
    for (let i = 0; i < total && g.getState().vehicles.length; i++) g.sellCarCmd('1');
    say(g, `🚗 Продано машин: ${total - g.getState().vehicles.length}. Выручка ${$(g.getState().money - before)}`);
  } },
  { name: 'insure', cat: 'car', desc: 'страховка на 7 дней: скидка на ремонт', run: (g) => {
    const s = g.getState();
    if (Date.now() < (s.insuredUntil ?? 0)) { say(g, `Страховка уже действует до ${new Date(s.insuredUntil!).toLocaleDateString('ru')}`); return; }
    const cost = 2500;
    if (s.money < cost) { say(g, `Страховка стоит ${$(cost)}`); return; }
    s.money -= cost; s.insuredUntil = Date.now() + 7 * 24 * 3600 * 1000; g.saveGame();
    say(g, '🛡️ Страховка оформлена: ремонт в сервисе дешевле 7 дней');
  } },
  { name: 'carstats', cat: 'car', desc: 'сводка по автопарку', run: (g) => {
    const c = g.getState().vehicles;
    if (!c.length) { say(g, 'Автопарк пуст'); return; }
    const total = c.reduce((a, o) => a + carValue(o.type, o.year, o.mileage, o.condition), 0);
    const broken = c.filter((o) => o.condition < 0.45).length;
    say(g, `🚘 Машин: ${c.length} · стоимость ${$(total)} · требуют ремонта: ${broken} · пробег ${Math.round(c.reduce((a, o) => a + o.mileage, 0) / 1000)} тыс.км`);
  } },

  // ---------- бизнес ----------
  { name: 'sellbiz', args: '[номер] [игрок] [цена]', cat: 'biz', desc: 'передача игроку пока недоступна', run: (g, a) => g.sellBizCmd(a) },
  { name: 'mybiz', cat: 'biz', desc: 'список бизнеса и доходность', run: (g) => {
    const ks = g.getState().kiosks;
    if (!ks.length) { say(g, 'Бизнеса нет. Ларьки покупаются у парков и на набережной'); return; }
    say(g, ks.map((k, i) => { const kt = KIOSK_TYPES[g.L.kiosks[k.id].type]; return `${i + 1}) ${kt.name} · ${k.closed ? 'закрыт' : 'открыт'} · ${$(k.acc)} в кассе`; }).join(' | '));
  } },
  { name: 'bizcollect', cat: 'biz', desc: 'собрать доход со всего бизнеса', run: (g) => g.collectKiosks() },
  { name: 'bizopen', args: '[номер]', cat: 'biz', desc: 'открыть бизнес (доход капает)', run: (g, a) => {
    const k = myBiz(g, a); if (!k) return;
    const kt = KIOSK_TYPES[g.L.kiosks[k.id]?.type];
    if (!kt) { say(g, 'Данные ларька повреждены'); return; }
    if (!k.closed) { say(g, `🏪 ${kt.name} уже открыт`); return; }
    const previous = { closed: k.closed, last: k.last, acc: k.acc, incomeVersion: k.incomeVersion };
    g.updateKiosks();
    k.closed = false; k.last = Math.max(k.last, Date.now());
    if (!saveBizChange(g, k, previous)) return;
    say(g, `🏪 ${kt.name} открыт`);
  } },
  { name: 'bizclose', args: '[номер]', cat: 'biz', desc: 'закрыть бизнес (доход на паузе)', run: (g, a) => {
    const k = myBiz(g, a); if (!k) return;
    const kt = KIOSK_TYPES[g.L.kiosks[k.id]?.type];
    if (!kt) { say(g, 'Данные ларька повреждены'); return; }
    if (k.closed) { say(g, `🔒 ${kt.name} уже закрыт`); return; }
    g.collectKiosks(k.id);
    const previous = { closed: k.closed, last: k.last, acc: k.acc, incomeVersion: k.incomeVersion };
    k.closed = true;
    if (!saveBizChange(g, k, previous)) return;
    say(g, `🔒 ${kt.name} закрыт — доход остановлен`);
  } },
  { name: 'bizincome', cat: 'biz', desc: 'фиксированный доход в час', run: (g) => {
    const ks = g.getState().kiosks;
    if (!ks.length) { say(g, 'Бизнеса нет'); return; }
    const inc = ks.reduce((a, k) => a + (k.closed ? 0 : KIOSK_HOURLY_INCOME), 0);
    say(g, `💰 Доход: ${$(inc)}/час · открыто ${ks.filter((k) => !k.closed).length} из ${ks.length}`);
  } },
  { name: 'buybiz', args: '[ID]', cat: 'biz', desc: 'купить свободный ларёк в пределах 120 м (только одиночная игра)', run: (g, arg) => {
    if (g.online) { say(g, 'Онлайн-покупка бизнеса пока недоступна: нужна безопасная серверная сделка'); return; }
    const value = arg.trim();
    if (value && (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))) { say(g, 'Использование: /buybiz или /buybiz ID (ID указан в /bizlist)'); return; }
    const p = near(g);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) { say(g, 'Не удалось определить положение игрока'); return; }
    const candidates = g.L.kiosks.filter(k => k && Number.isSafeInteger(k.id) && g.L.kiosks[k.id] === k && KIOSK_TYPES[k.type] && Number.isFinite(k.x) && Number.isFinite(k.z))
      .map(k => ({ k, d: Math.hypot(k.x - p.x, k.z - p.z) }));
    if (value) {
      const target = candidates.find(({ k }) => k.id + 1 === Number(value));
      if (!target) { say(g, 'Ларёк с таким ID не найден. Посмотрите /bizlist'); return; }
      if (target.d > 120) { say(g, 'Ларёк слишком далеко: подойдите на 120 м или ближе'); return; }
      if (g.kioskOwner(target.k.id).kind !== 'state') { say(g, 'Этот ларёк уже принадлежит вам'); return; }
      g.buyKiosk(target.k.id); return;
    }
    const free = candidates.filter(({ k, d }) => d <= 120 && g.kioskOwner(k.id).kind === 'state').sort((a, b) => a.d - b.d || a.k.id - b.k.id)[0];
    if (!free) { say(g, 'В пределах 120 м нет свободных ларьков. Посмотрите /bizlist'); return; }
    g.buyKiosk(free.k.id);
  } },
  { name: 'bizprice', cat: 'biz', desc: 'прайс ларьков', run: (g) => say(g, KIOSK_TYPES.map((k, i) => `${i + 1}) ${k.name} — ${$(k.price)} · ${$(KIOSK_HOURLY_INCOME)}/час`).join(' | ')) },
  { name: 'bizlist', cat: 'biz', desc: 'ближайшие ларьки и их статус', run: (g) => {
    const p = near(g);
    const list = g.L.kiosks.filter(k => k && KIOSK_TYPES[k.type] && Number.isFinite(k.x) && Number.isFinite(k.z)).map((k) => ({ k, d: Math.hypot(k.x - p.x, k.z - p.z) })).sort((a, b) => a.d - b.d || a.k.id - b.k.id).slice(0, 6);
    say(g, list.length ? list.map(({ k, d }) => `ID ${k.id + 1}: ${KIOSK_TYPES[k.type].name} (${Math.round(d)} м) — ${g.kioskOwner(k.id).label} · ${$(KIOSK_TYPES[k.type].price)}`).join(' | ') : 'Ларьки не найдены');
  } },


  // ---------- деньги и розыск ----------
  { name: 'handshake', args: '<ник>', cat: 'world', desc: 'предложить игроку рядом рукопожатие', run: (g, a) => { if (!a) { say(g, 'Использование: /handshake ник'); return; } g.requestHandshake(a); } },
  { name: 'handaccept', cat: 'world', desc: 'принять предложение рукопожатия', run: (g) => g.acceptHandshake() },
  { name: 'handdecline', cat: 'world', desc: 'отклонить предложение рукопожатия', run: (g) => g.declineHandshake() },
  { name: 'pay', args: '<ник> <сумма>', cat: 'money', desc: 'перевести деньги игроку', run: (g, a) => {
    const [nick, sum] = a.trim().split(/\s+/);
    const amt = Math.round(Number(sum) || 0);
    if (!nick || amt <= 0) { say(g, 'Использование: /pay ник 500'); return; }
    g.giveMoney(nick, amt);
  } },
  { name: 'give', args: '<ник> <предмет> <кол-во>', cat: 'money', desc: 'передать предмет игроку', run: (g, a) => {
    const [nick, item, cnt] = a.trim().split(/\s+/);
    if (!nick || !item) { say(g, 'Использование: /give ник water 2 (id предмета — /inv)'); return; }
    g.giveItem(nick, item.toLowerCase(), num(cnt ?? '1'));
  } },
  { name: 'balance', aliases: ['cash'], cat: 'money', desc: 'баланс и розыск', run: (g) => {
    const s = g.getState();
    say(g, `💵 Баланс ${$(s.money)} · розыск ★${s.wanted || 0}`);
  } },
  { name: 'mask', cat: 'world', desc: 'надеть или снять маску', run: (g) => g.toggleMask() },
  { name: 'wanted', aliases: ['search'], cat: 'money', desc: 'уровень розыска и как его сбросить', run: (g) => {
    const s = g.getState();
    say(g, (s.wanted || 0) > 0 ? `В розыске: ${'★'.repeat(s.wanted)} — уходите от погони или /charity` : 'Вы не в розыске 👍');
  } },
  { name: 'police', cat: 'money', desc: 'телефон полиции: розыск', run: (g) => {
    const s = g.getState();
    say(g, `🚓 Полиция Лос-Города · розыск ★${s.wanted || 0} · штрафов камер: ${s.cameraFines?.length ?? 0}. Оплата в полиции`);
  } },
  { name: 'charity', cat: 'money', desc: 'пожертвовать $1000 в приют (минус розыск)', run: (g) => {
    const s = g.getState();
    if (s.money < 1000) { say(g, 'Нужно $1000'); return; }
    s.money -= 1000; s.wanted = Math.max(0, (s.wanted || 0) - 1); g.saveGame();
    say(g, '❤️ Спасибо! Город стал добрее, розыск снижен');
  } },

  // ---------- мир ----------
  { name: 'e', aliases: ['emo', 'emote'], args: 'номер', cat: 'world', desc: 'анимация по номеру из панели F', run: (g, arg) => {
    const n = parseInt(arg, 10);
    if (!Number.isFinite(n) || n < 1 || n > EMOTES.length) {
      say(g, `Номер 1…${EMOTES.length}: ${EMOTES.map((e, i) => `${i + 1}) ${e.icon}${e.name}`).join(' · ')}`); return;
    }
    g.playEmote(EMOTES[n - 1].id);
  } },
  { name: 'd', aliases: ['dance', 'танцы'], args: 'номер', cat: 'world', desc: 'танец по номеру (клавиша / — панель танцев)', run: (g, arg) => {
    const list = EMOTES.filter((e) => e.dance);
    const n = parseInt(arg, 10);
    if (!Number.isFinite(n) || n < 1 || n > list.length) {
      say(g, `Танец 1…${list.length}: ${list.map((e, i) => `${i + 1}) ${e.icon}${e.name}`).join(' · ')} · панель — клавиша /`); return;
    }
    g.playEmote(list[n - 1].id);
  } },
  { name: 'help', cat: 'world', desc: 'список команд по категориям', run: (g) => { for (const c of Object.keys(CAT_NAMES) as CmdCat[]) g.sysMsg(`${CAT_NAMES[c]}: ${COMMANDS.filter((x) => x.cat === c).map((x) => '/' + x.name).join(' ')}`); } },
  { name: 'cmds', args: '[категория]', cat: 'world', desc: 'подробная справка по командам', run: (g, a) => {
    const cat = (Object.keys(CAT_NAMES) as CmdCat[]).find((c) => c === a || CAT_NAMES[c].toLowerCase().includes(a.toLowerCase()));
    const list = cat ? COMMANDS.filter((c) => c.cat === cat) : COMMANDS;
    for (const c of list) g.sysMsg(`/${c.name}${c.args ? ' ' + c.args : ''} — ${c.desc}`);
  } },
  { name: 'where', cat: 'world', desc: 'где вы находитесь', run: (g) => { const p = near(g); say(g, `📍 ${g.locationName()} · X ${Math.round(p.x)} · Z ${Math.round(p.z)}`); } },
  { name: 'online', cat: 'world', desc: 'игроки в сети', run: (g) => say(g, g.net ? [...g.net.players.values()].filter((p) => p.id !== g.net!.id).map((p) => p.nick ?? p.name).join(', ') || 'Кроме вас никого' : 'Вы в одиночной игре') },
  { name: 'time', cat: 'world', desc: 'игровое время', run: (g) => { const s = g.getState(); say(g, `🕒 ${String(Math.floor(s.gameTime / 60)).padStart(2, '0')}:${String(Math.floor(s.gameTime % 60)).padStart(2, '0')} · ${g.isNight() ? 'ночь' : 'день'}`); } },
  { name: 'weather', cat: 'world', desc: 'сводка погоды от «Погоды»', run: (g) => g.weatherSay() },
  { name: 'stats', cat: 'world', desc: 'полная статистика персонажа', run: (g) => {
    const s = g.getState();
    say(g, `👤 ${s.nick ?? 'Вы'} · ${$(s.money)} · ❤${Math.round(s.health)}% 🍗${Math.round(s.food)}% 💧${Math.round(s.water)}% ⚡${Math.round(s.energy)}% · 🏠${s.properties.length} 🚘${s.vehicles.length} 🏪${s.kiosks.length} · в игре ${Math.floor(s.playTime / 60)} мин`);
  } },
  { name: 'quest', cat: 'world', desc: 'текущее задание сюжета', run: (g) => say(g, g.questText() ?? 'Сюжет пройден — все задания выполнены') },
  { name: 'beach', cat: 'world', desc: 'маршрут на пляж', run: (g) => { g.destination = { x: -175, z: 480 }; say(g, '🏖️ Маршрут на пляж проложен: тропы, души, туалеты, волейбол'); } },
  { name: 'fishshop', cat: 'world', desc: 'маршрут к магазину удочек', run: (g) => {
    const p = near(g);
    const b = g.L.buildings.filter((x) => x.kind === 'fishshop').sort((a, c) => Math.hypot(a.door.x - p.x, a.door.z - p.z) - Math.hypot(c.door.x - p.x, c.door.z - p.z))[0];
    if (!b) { say(g, 'Магазин не найден'); return; }
    g.destination = { x: b.door.x, z: b.door.z }; say(g, `🎣 Маршрут к «${b.name}» проложен · снасти: ${SHOP_ITEMS.fishshop.map((i) => ITEMS[i].name).join(', ')}`);
  } },
  { name: 'village', aliases: ['farm'], cat: 'world', desc: 'маршрут к ближайшей деревне с фермой', run: (g) => {
    const p = near(g);
    const spots = [
      { x: 600, z: 1745, t: '🌾 Кленовка: сельмаг, колодец, амбар, курятник, коровник, силосы, техника и поля' },
      { x: 1200, z: 1600, t: '🌾 Ольховка: дома с заборами и огородами, ферма с амбаром, коровником и комбайном' },
      { x: 540, z: -300, t: '🌾 Сосновка: дома с заборами, огородами, колодцем и фермой' },
    ].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    g.destination = { x: spots[0].x, z: spots[0].z };
    say(g, spots[0].t + ' · маршрут проложен');
  } },
];

export const CMD_INDEX = new Map<string, Cmd>();
for (const c of COMMANDS) { CMD_INDEX.set(c.name, c); for (const a of c.aliases ?? []) CMD_INDEX.set(a, c); }

/** выполнить команду: true — команда найдена и обработана */
export function runCommand(g: Game, raw: string): boolean {
  const t = raw.trim();
  if (!t.startsWith('/')) return false;
  const [head, ...rest] = t.split(/\s+/);
  const cmd = CMD_INDEX.get(head.slice(1).toLowerCase());
  if (!cmd) return false;
  try { cmd.run(g, rest.join(' ').trim()); } catch (e) { g.sysMsg('Ошибка команды: ' + (e instanceof Error ? e.message : 'неизвестно')); }
  return true;
}

/** используется в подсказке чата */
export const CMD_COUNT = COMMANDS.length;
export const CMD_NAMES = COMMANDS.map((c) => '/' + c.name);