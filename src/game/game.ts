import { COURIER_COMPANIES, COURIER_CAPACITY, COURIER_HOLD_SECONDS, COURIER_SCOOTER_RATE, isCourierCompany, makeCourierOrder, selectedCourierOrder, type CourierCompany, type CourierOrder } from './courier';
import { makeCourierCutscene, COURIER_SCENE_SECONDS } from './courierCutscene';
import { changeBeachOutfit, changeWornLook, soakWornClothes, wetClothingFlags, WET_ENERGY_MULTIPLIER } from './beachClothes';
import { canUseWingJump, equipLimited, slipperSpeedMultiplier } from './limitedLook';
import {stepCustody,validCustodyState} from './policeCustodyLab';
import {planCustodyRoute} from './policeRouteLab';
import {usableOnlineSnapshot} from './onlineSnapshot';
import { NearbyVoice } from './voice';
import { canDrive, purchaseDocument, DOCUMENT_PRICES, type DocumentKind } from './documents';
import { generateSpeedCameras, cameraDetects, cameraFine, type SpeedCamera } from './speedCameras';
import { inPaidBeachParking } from './paidParking';
// Игровой движок «Лос-Город»: цикл, игрок, транспорт, интерьеры, работа, полиция, такси, автопилот
import * as THREE from 'three';
import { CITY_SIZE, CHUNK, SAVE_KEY, clamp, angleDiff, RNG, type Settings, resolveMobile, LANE_OFF, saveSettings, qualityPreset } from './config';
import { generateLayout, nearestRoadPoint, astar, validRoadLink, type WorldLayout, type Building } from './worldgen';
import { NetClient, genderColor, type RemoteState, type NetEvent, type Listing, type ChatMsg, type ServerPlayer, type BankOutcome } from './net';
import { packLook, unpackLook } from './lookWire';
import { BANK_MAX, type BankAction } from './bankJournal';
import { sendTicket } from './support';
import { Combat } from './combat';
import { runCommand, COMMANDS, CAT_NAMES, type CmdCat } from './commands';
import { MapIndex, drawMap, drawIcons, drawPlayerArrow, toScreen, type MapIcon, type MapView } from './mapdraw';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildWorldMeshes, type WorldMeshes } from './worldMesh';
import { Collision } from './collision';
import { availableInMode, auctionBoxes, setAuctionMode } from './auctionMode';
import { EconomyBarrier, type EconomyRequest, type EconomyRecovery } from './economyBarrier';
import { EconomyJournal } from './economyJournal';
import { Character, type Pose } from './character';
import { Vehicle, AIDriver, playerDrive, damagedSpeedLimit, heliLanded, nearestNodeFast, trafficCrash, trafficSpawnOverlap, vehicleAxisContact, vehicleSweepContact, laneOff, type AICtx, type DriveResult } from './vehicles';
import { PedSystem, randomLook, pedestrianObstacle, NPC_OWNERSHIP_RADIUS, NPC_SIMULATION_RADIUS, BEACH_OBSERVER_RADIUS, BEACH_VEHICLE_LOOKAHEAD_SECONDS, BEACH_VEHICLE_LOOKAHEAD_DISTANCE, type Ped, type PedVehicle, type PedVehicleMotion } from './npc';
import { buildInterior, interiorForBuilding, MALL_SHOP_KINDS, type Interior, type InteriorKind, type InteriorSeat } from './interiors';
import { Sound } from './audio';
import { Input } from './input';
import { K } from './keys';
import { Weather } from './weather';
import { ParkRides } from './rides';
import { AdsSystem, AD_TAGS, type AdTag } from './ads';
import { checkText, checkChat } from './moderation';
import { eyeSees, recognitionEye, clearPoliceContact, policePedCanAct, policePatrolCanObserve, policePatrolCanDetain, POLICE_EYE, PED_EYE, type Eye } from './police';
import { Radio } from './radio';
import { hamsterSpot, isHamsterSpot, makeHamster } from './hamster';
import {makeSpawnCat} from './spawnCatModel';
import {spawnCatBench,CAT_TALK_DISTANCE,CAT_SCALE} from './spawnCatGuide';
import { petHamsterSolo, HAMSTER_PET_MS, HAMSTER_RUN_MS } from './hamsterReward';
import {parseHamsterWorld,hamsterWorldPose,type HamsterWorld} from './hamsterOnlineWorld';
import {applyHamsterPetVisual,remoteHamsterPetActive} from './hamsterPetVisual';
import { CASINO_ITEMS, randomRouletteNumber, spinRouletteSolo, type RouletteBet } from './roulette';
import { nextImmersion } from './vehicleSinking';
import { carRadioVolume, radioGain, soundCloudUrl, type RadioPlace } from './radioSpatial';
import { RemoteRadios } from './remoteRadio';
import {speakerById, speakerVolume} from './speakers';
import {hasSubwooferTrunk} from './data';
import { stepTrunkMotion, TRUNK_OPEN_SECONDS, trunkMotionKind, trunkMotionPose, type TrunkMotionKind } from './trunkAnimation';
import { parseParkedInscribed, MAX_PARKED_INSCRIBED, type ParkedInscribedVehicle } from './parkedInscribedVehicles';
import {parseParkedTrunks,remoteTrunkHandReach, MAX_PARKED_TRUNKS, type ParkedTrunkVisual} from './parkedTrunkVisual';
import {parseParkedVehicles,parseParkedPlates,selectParkedVehicles,type ParkedVehicleVisual,type ParkedVehiclePlate} from './parkedVehicleVisual';
import {parseOfflineVehicles} from './offlineVehicles';
import {campOutsideCity,parseCamp,makeCamp,disposeCamp,type CampPosition} from './camping';
import { applyFishingVisual } from './fishingVisual';
import { transferTrunkSolo } from './trunkSolo';
import { trunkCount } from './trunk';
import { validVehicleSideText } from './vehicleSideText';
import {disposeHomeSpeaker, makeHomeSpeaker} from './speakerModel';
import { setSoundCloudMobile } from './soundCloudWidget';
import { allMaterials, disposeTextures, mat, GFX, getTex } from './textures';
import { T, M } from './geom';
import { LIMITED, limitedAvailable, CROPS, EMOTES, SCOOTER_RATE, HYDRO_PRICE, WEAPONS, WEAPON_ORDER, AMMO_NAMES, ITEMS, VEHICLES, TRAFFIC_TYPES, TRAFFIC_WEIGHTS, KIOSK_TYPES, KIOSK_HOURLY_INCOME, SHOP_ITEMS, randomPlate, plateKey, normalizePlate, type ShopKind, type Look, type Tuning, defaultTuning, TUNE_PRICES, TUNE_CATALOG, HAIR_STYLES, TOPS, BOTTOMS, BAR_DRINKS } from './data';
import { type GameState, newState, loadState, readSoloSave, saveState, migrate, validScooterIndoor, type OwnedVehicle, type Location, type PendingDelivery, marketOffers, sellPrice, repairCost, carValue, uid, type MarketOffer } from './state';
import { advanceHourlyKioskIncome, kioskPayout } from './kioskIncome';
import { KIOSK_STOCK_CAPACITY, KIOSK_STOCK_MONEY_LIMIT, KIOSK_SUPPLY_UNIT_COST, readSoloKioskLogistics, type SoloKioskTrip } from './kioskStockSolo';
import { createWalkState, offlineWalkSpawn, removeWalkAnimals, walkVehicleSpec, WALK_CAR } from './offlineWalk';

export interface HudState {
  money: number; health: number; food: number; water: number; energy: number; wanted: number; time: string; night: boolean;
  vehicle: null | { name: string; kmh: number; gear: string; rpm: number; fuel: number; autopilot: boolean; heli: boolean; alt: number; moto: boolean; lights: boolean; canAuto: boolean; manual: boolean; passenger: boolean; cruise: number; canHydro: boolean; hydro: number; hydroMax: boolean; belt: boolean; beltAvailable: boolean; diag: { flat: number; missing: number; glass: number; glassMax: number; parts: number; cond: number } };
  /** погоня: сколько полицейских машин с мигалками рядом и как далеко ближайшая */
  chase: null | { n: number; dist: number };
  prompt: string | null; promptKeys: string[]; promptHold?: boolean; location: string; job: string | null; taxi: string | null; inside: boolean; weapon: string; ammo: number;
  lying: boolean; fps: number; intro: boolean; cutscene?: boolean; carrying: boolean; carryingScooter?: boolean; destination: boolean;
  online: null | { status: string; players: number; id: number | null; nick: string }; chat: { name: string; text: string; color: string }[];
  camera: null | { mode: 'selfie' | 'rear' }; flash: number;
  quest: string | null; rental: null | { min: number; cost: number }; trip: number; emote: string | null; hotbar: { id: string; name: string; key: number }[]; tradeInvite: string | null;
  /** маршрутный компьютер: осталось метров/минут до метки, сколько уже в пути */
  nav: null | { dist: number; eta: number; min: number; done: number };
  /** погода: ясно / облачно / дождь (для индикатора и капель на экране) */
  weather: 'clear' | 'cloud' | 'rain' | 'snow';
  gain: number; crouch: boolean; cover: boolean; editor: boolean; stunt: null | { angle: number; t: number; kind: string };
  gun: null | { mag: number; reserve: number; aiming: boolean; spread: number; reloading: boolean; name: string; ammoName: string; driveBy: boolean }; hitMarker: boolean; hurt: number; blocking: boolean; riding: boolean; drift: number; driftAssist: boolean; firstPerson: boolean;
}
export interface Remote { plate: string; crouch: boolean; listings: Vehicle[]; listKey: string; props: [string, number][]; taxi: boolean; id: number; char: Character; tag: THREE.Sprite; veh: Vehicle | null; vehKey: string; x: number; z: number; y: number; a: number; phase: number; lookKey: string; color: string; name: string; spd: number; flinch: number; inVeh: boolean; rideOwner: number | null; ikey: string; visible: boolean; weapon: number; tagName: string; hp: number; driving: boolean; vehSeat: number; vehIdle: number }
export type Panel =
  | { type: 'context'; choices: { label: string; run: () => void }[] }
  | { type: 'shop'; kind: ShopKind; title: string; items: string[] } | { type: 'kiosk'; id: number } | { type: 'market'; sellUid?: string }
  | { type: 'cityhall' } | { type: 'fines' } | { type: 'notices'; board: string } | { type: 'tuning'; uid: string } | { type: 'trunk'; uid: string } | { type: 'clothes' } | { type: 'barber' } | { type: 'hospital' } | { type: 'police'; title: string }
  | { type: 'property'; b: number; unit: number } | { type: 'garage'; id: number } | { type: 'vadmin'; village: string } | { type: 'factory' } | { type: 'bank' }
  | { type: 'catGuide' } | { type: 'courierhr' } | { type: 'pc'; mode: 'office' | 'home' } | { type: 'officehr' } | { type: 'livestock' } | { type: 'dealer'; scooter?: boolean } | { type: 'trucker' } | { type: 'emotes'; dance?: boolean } | { type: 'passport' } | { type: 'trade' } | { type: 'tradeInvite' } | { type: 'plant'; key: string; basement: boolean } | { type: 'quest' } | { type: 'editor'; fresh: boolean } | { type: 'listing'; uid: string; slot: number } | { type: 'info'; title: string; text: string } | { type: 'map'; mode: 'waypoint' | 'taxi' | 'autopilot' } | { type: 'phone'; tab?: string } | { type: 'onlineJoin' } | { type: 'inventory' } | { type: 'promo' } | { type: 'settings' } | { type: 'help'; tab?: string } | { type: 'farm' } | { type: 'radio'; listenOnly?: boolean } | { type: 'bar'; name?: string; casino?: boolean } | { type: 'casino'; name?: string } | { type: 'roulette'; name?: string } | { type: 'svc'; kind: SvcKind } | { type: 'ads' };
/** городские услуги: мойка, шиномонтаж, доставка, парковка, автомат, ломбард, садок, стоянка, запчасти */
export type SvcKind = 'wash' | 'tire' | 'food' | 'park' | 'slot' | 'pawn' | 'fish' | 'impound' | 'parts' | 'charge';
interface Prompt { text: string; keys: string[]; act: () => void; hold?: boolean; r?: () => void; l?: () => void; directR?: boolean }
interface Debris { obj: THREE.Object3D; vx: number; vy: number; vz: number; wx: number; wz: number; rest: boolean }
type TruckOrder = { name: string; x: number; z: number; cargo: string; pay: number; dist: number; soloSupply?: SoloKioskTrip };
type Job = { type: 'farm'; stage: 'pickup' | 'feed' | 'eggs' | 'crate'; trough: number; fed: boolean[]; cycles: number } | { type: 'truck'; stage: 'toTruck' | 'drive' | 'return'; order: TruckOrder; drop: { x: number; z: number }; truck: Vehicle } | { type: 'factory'; stage: 'pickup' | 'load'; truck: number; trips: number } | { type: 'combine'; earned: number; strips: boolean[] } | { type: 'shift'; b: number; served: number; cust: Ped | null; stage: 'enter' | 'wait' | 'leave'; t: number }
  | { type: 'doctor'; served: number; phase: 'idle' | 'pick' | 'treat'; need: number; timer: number; cust: Ped | null; t: number };

export interface GameCallbacks {
  onProgress: (p: number, label: string) => void; onHud: (h: HudState) => void; onPanel: (p: Panel | null) => void;
  onToast: (t: string) => void; onReady: () => void; onIntroEnd: () => void; onError: (e: string) => void;
  /** сеть: null — сервер недоступен, строка — текст ошибки/бана с сервера */
  onNetError?: (text: string | null) => void;
  onOnlineExit?: () => void;
}

// мини-игра врача: симптомы → препарат
const MEDS = [
  { name: 'Антигриппин', sym: 'температура 39°, кашель и озноб' },
  { name: 'Обезболивающее', sym: 'острая боль в пояснице, не может разогнуться' },
  { name: 'Антисептик и бинт', sym: 'глубокий порез предплечья, кровотечение' },
];
/** радиус «границы леса»: дальше начинается пустой мир, поэтому возвращаем игрока в город */
const WORLD_BOUND_R = 2300;
const POI_ICON: Record<string, string> = { auction: '🔨', shop24: '🛒', supermarket: '🛍️', cafe: '☕', pharmacy: '💊', gunshop: '🔫', service: '🔧', clothes: '👕', barber: '✂️', mall: '🏬', dealer: '🚗', market: '🚙', gas: '⛽', police: '👮', hospital: '🏥', fire: '🚒', cityhall: '🏛️', bank: '🏦', vshop: '🛒', vpharmacy: '💊', vguntruck: '🔫', vadmin: '🏛️', checkpoint: '🏭', farm: '🌾', fishshop: '🎣', bar: '🍸', ozgim: '🛍️', greenhouse: '🌱' };
export { POI_ICON };
const POI_COLOR: Record<string, string> = { auction: '#0f766e', shop24: '#e11d48', supermarket: '#f59e0b', cafe: '#a16207', pharmacy: '#059669', gunshop: '#374151', service: '#2563eb', clothes: '#8b5cf6', barber: '#db2777', mall: '#7c3aed', dealer: '#0ea5e9', market: '#0369a1', gas: '#16a34a', police: '#1d4ed8', hospital: '#dc2626', fire: '#b91c1c', cityhall: '#1e3a8a', bank: '#0f766e', vshop: '#e11d48', vadmin: '#1e3a8a', checkpoint: '#57534e', farm: '#a16207', beach: '#0891b2', fishshop: '#0e7490', bar: '#a21caf', ozgim: '#0ea5e9' };

const r2 = (v: number) => Math.round(v * 100) / 100;
const REMOTE_POSES = new Set(['dance1', 'dance2', 'dance3', 'dance4', 'dance5', 'wave', 'clap', 'sit', 'liedown', 'pushup', 'tread', 'crouch', 'crouchwalk', 'crouchaim', 'idle', 'walk', 'run', 'guard', 'jab', 'cross', 'hook', 'block', 'flinch', 'aim', 'knock', 'lie', 'fall', 'smoke', 'carry', 'swim', 'sitbench', 'sitpc', 'handshake', 'punch', 'cover', 'coverwalk', 'coveraim', 'bow', 'salute', 'point', 'think', 'stretch', 'cheer']);
function seatPose(seat: { pose: string }, idx: number): Pose {
  if (seat.pose === 'ride' || seat.pose === 'scoot' || seat.pose === 'ridepass') return seat.pose as Pose;
  return idx === 0 ? 'drive' : 'passenger';
}
export const QUEST_STEPS = [
  'Поговорите с дядей Васей у мэрии',
  'Купите бутылку воды в магазине 24/7',
  'Найдите транспорт: сядьте в любую машину или на самокат',
  'Заберите посылку в гаражном кооперативе',
  'Отвезите посылку Лёхе на пляж',
  'Отбейтесь от бандитов',
  'Вернитесь к дяде Васе',
  'Купите удочку в магазине «Поплавок»',
  'Поймайте карася на пляже',
  'Вернитесь к дяде Васе за наградой',
  // глава 3 «Секрет мэрии»
  'Заберите конверт в мэрии Лос-Города',
  'Отвезите конверт в администрацию Кленовки',
  'Вернитесь к дяде Васе: он ждёт ответа',
];
const PHOTO_KEY = 'losgorod_photos';
/** пропы-услуги → раздел панели */
const SVC_PROPS: Record<string, SvcKind | undefined> = { washbay: 'wash', tirestack: 'tire', parkmeter: 'park', slot: 'slot', pawnshop: 'pawn', foodbox: 'food', fishkeeper: 'fish', impound: 'impound', partsshop: 'parts', evcharger: 'charge' };
const SVC_TITLES: Record<SvcKind, string> = {
  wash: 'Автомойка', tire: 'Шиномонтаж', food: 'Доставка еды', park: 'Платная парковка', slot: 'Игровой автомат',
  pawn: 'Ломбард', fish: 'Садок: сдать улов', impound: 'Штрафстоянка и эвакуатор', parts: 'Автомагазин запчастей',
  charge: 'Электрозарядка',
};
export function loadPhotos(): { t: number; data: string; place: string }[] { try { return JSON.parse(localStorage.getItem(PHOTO_KEY) ?? '[]'); } catch { return []; } }
export function deletePhoto(t: number) { try { localStorage.setItem(PHOTO_KEY, JSON.stringify(loadPhotos().filter((p) => p.t !== t))); } catch { /* */ } }
export class Game {
  cb: GameCallbacks; settings: Settings; mobile: boolean;
  renderer!: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(65, 1, 0.06, 600);
  sun = new THREE.DirectionalLight(0xffffff, 1.6); hemi = new THREE.HemisphereLight(0xcfe8ff, 0x55634a, 0.9);
  L!: WorldLayout; W!: WorldMeshes; col!: Collision; activeCol!: Collision;
  input!: Input; sound = new Sound(); peds!: PedSystem;
  state!: GameState; player!: Character;
  vehGroup = new THREE.Group(); vehicles: Vehicle[] = [];
  private airJumps = 0;
  px = 0; py = 0; pz = 0; pa = 0; pvy = 0; pvx = 0; pvz = 0; walkPhase = 0;
  /** визуальное погружение в воду: модель уходит под воду, физика остаётся на дне */
  dip = 0;
  /** 0 — плывём у поверхности, 1 — нырнули ко дну (плавно) */
  diveT = 0;
  /** глубина воды под игроком в этом кадре (для камеры и подсказок) */
  waterDepthNow = 0;
  /** камера под водой: включаем «муть» */
  private underWater = false;
  private underWaterShown = false;
  private fogSaved: { color: number; near: number; far: number } | null = null;
  private swimHinted = false;
  inVeh: Vehicle | null = null; passenger = false;
  private custodyCar: Vehicle | null = null; private custodyStuck = 0; private custodyReplan = 0; private custodyLast = {x:0,z:0}; private custodyNotice = 0;
  camYaw = 0; camPitch = 0.25; camDist = 5; lastLook = 0;
  private stableRideCamera: { vehicle: Vehicle; y: number } | null = null;
  /** вид от первого лица */
  firstPerson = false;
  /** угол поворота персонажа в 3D-превью одежды */
  lookOrbit = 0;
  private socialInvite: { from: number; until: number } | null = null;
  private socialSent: { to: number; until: number } | null = null;
  private plateHold: { vehicle: Vehicle; side: 'front' | 'back'; time: number } | null = null;
  private plateHoldDone = false;
  private testTrunks = new Map<Vehicle, { elapsed: number; opening: boolean; kind: TrunkMotionKind }>();
  private trunkHand: { vehicle: Vehicle; started: number; kind: TrunkMotionKind } | null = null;
  seatbelt = false; private beltHold = 0; private beltTriggered = false; private beltInputGeneration = 0;
  speedCameras: SpeedCamera[] = []; private cameraSeen = new Set<string>();
  furnitureSeat: { seat: InteriorSeat; fromX: number; fromZ: number } | null = null;
  interior: Interior | null = null; interiorKind: InteriorKind | null = null;
  panel: Panel | null = null; prompt: Prompt | null = null;
  weapon = 'fists'; smokeT = 0; dizzyT = 0; fallT = 0;
  netPose: { p: string; k: number; pt: number } = { p: 'idle', k: 0, pt: 0 };
  /** админ-заморозка из Colab-панели: персонаж не двигается, камера работает */
  admFreeze = false;
  /** Private camera follows a remote outdoor player without moving this avatar. */
  spectateId: number | null = null;
  private spectateStarting = false;
  private spectateAttempt = 0;
  private spectatePendingNet: NetClient | null = null;
  crouch = false; editorYaw = 0; chatFocus: ((openingKey?: string) => void) | null = null; viewOffsetOn = false;
  rideDist = 0; private pedNetT = 0; private bazaarT = 0;
  private pendingBuy: { slot: number; price: number; seller: number; t: number } | null = null;
  combat!: Combat; rideRemote: { id: number; seat: number } | null = null;
  /** аттракционы парка: динамические модели + поездка игрока */
  rides: ParkRides | null = null;
  /** реклама на щитах: тексты, сроки и картинки на панелях */
  ads: AdsSystem | null = null;
  /** где полиция в последний раз видела игрока (GTA-стиль: погоня идёт по этой точке) */
  lastSeen: { x: number; z: number; t: number } | null = null;
  /** видит ли игрока хоть один полицейский прямо сейчас */
  seenNow = false;
  rideOn: { id: string; name: string; t: number; dur: number } | null = null;
  lying = false; carrying = false; autopilot = false; destination: { x: number; z: number } | null = null;
  private carriedScooter: Vehicle | null = null;
  private scooterSceneKey = '';
  private scooterCharges = new Map<Vehicle, {until:number; location:Location}>();
  private indoorScooterWarningAt = 0;
  private courierHold = { id: '', t: 0 };
  private courierScene: (ReturnType<typeof makeCourierCutscene> & { t: number; orderId: string; world: GameState }) | null = null;
  private pendingCourierPayout: {world:GameState; net:NetClient; revision:number; order:CourierOrder; index:number; completed:number; selected?:string} | null = null;
  job: Job | null = null; taxi: { v: Vehicle; stage: 'coming' | 'waiting' | 'riding' | 'arrived' | 'leaving'; dist: number; t: number } | null = null;
  private kioskSupplyRetryAt = 0;
  service: { v: Vehicle; kind: 'police' | 'ambulance'; t: number; treated?: boolean; done?: boolean } | null = null;
  debris: Debris[] = []; marker!: THREE.Mesh; flash!: THREE.PointLight; headlight!: THREE.SpotLight; neonLight!: THREE.PointLight;
  bustT = 0; noPoliceT = 0; private policeSpawnT = 0; robbedAt = new Map<number, number>();
  intro: { t: number; dur: number } | null = null;
  private raf = 0; private last = 0; private hudT = 0; private chunkT = 0; private lightT = 0; private saveT = 0; private promptT = 0; private slowT = 0; private envT = 0; private aiT = 0;
  /** Avoid retrying a failed local delivery write on every animation frame. */
  private deliveryRetryAt = 0;
  /** рыбалка: -1 — не заброшено, иначе таймер до поклёвки */
  private fishT = -1;
  /** сколько секунд своя машина стоит у паркомата без оплаты */
  private parkT = 0;
  /** раз в 15 секунд отправляем серверу снимок инвентаря (панель Colab его видит) */
  private invT = 0;
  private frameAcc: number[] = []; private fpsWin = 0; private fps = 60; private qualityLevel = 0; private goodWindows = 0;
  private disposed = false; private initializing = false; private readyForDisposeSave = false; private localSaveWarningAt = 0; private rng = new RNG(77);
  // A browser may suspend or close a tab without unmounting React. Flush only
  // the initialized solo world; online exits require a server acknowledgement.
  private saveWhenBackgrounded = () => {
    if (!this.disposed && this.readyForDisposeSave && !this.online) {
      try { this.save(); } catch { /* storage or snapshot error */ }
    }
  };
  private saveWhenHidden = () => { if (document.hidden) this.saveWhenBackgrounded(); };
  mapIdx: MapIndex | null = null; gpsRoute: { x: number; z: number }[] | null = null; private gpsT = 0;
  /** маршрутный компьютер: время и путь по текущей метке */
  nav: { t: number; dist: number } | null = null;
  /** круиз-контроль: целевая скорость (м/с), 0 — выключен */
  cruise = 0;
  /** достижения: проверяются сами, при открытии показываем тост */
  readonly ACH: { id: string; icon: string; name: string; desc: string; ok: () => boolean }[] = [
    { id: 'car', icon: '🚗', name: 'Первое авто', desc: 'Обзавестись любым транспортом', ok: () => this.state.vehicles.length > 0 },
    { id: 'cars3', icon: '🏚', name: 'Автопарк', desc: 'Три машины в гараже', ok: () => this.state.vehicles.length >= 3 },
    { id: 'home', icon: '🏠', name: 'Своё жильё', desc: 'Купить квартиру или дом', ok: () => this.state.properties.length > 0 },
    { id: 'rich', icon: '💰', name: 'Толстосум', desc: 'Накопить $100 000', ok: () => this.state.money >= 100000 },
    { id: 'traveler', icon: '🛣', name: 'Путешественник', desc: 'Проехать 100 км суммарно', ok: () => this.state.vehicles.reduce((a, v) => a + v.mileage, 0) >= 100 },
    { id: 'veteran', icon: '🎖', name: 'Ветеран города', desc: 'От играть 2 часа', ok: () => this.state.playTime >= 7200 },
    { id: 'wanted', icon: '🚨', name: 'В розыске', desc: 'Дойти до трёх звёзд', ok: () => this.state.wanted >= 3 },
    { id: 'promo', icon: '🎁', name: 'Промокодер', desc: 'Активировать промокод', ok: () => (this.state.promos?.length ?? 0) > 0 },
    { id: 'limited', icon: '💎', name: 'Коллекционер', desc: 'Купить вещь из LIMITED', ok: () => (this.state.limited?.length ?? 0) > 0 },
  ];
  /** ежедневные задания */
  readonly DAILY: { id: string; icon: string; name: string; need: number; prize: number; val: (t: { drive: number; earn: number; race: number; crime: number }) => number }[] = [
    { id: 'drive', icon: '🛣', name: 'Проедь 2 км за рулём', need: 2, prize: 900, val: (t) => t.drive },
    { id: 'earn', icon: '💰', name: 'Заработай $1 200', need: 1200, prize: 800, val: (t) => t.earn },
    { id: 'crime', icon: '🚨', name: 'Получи звезду розыска', need: 1, prize: 600, val: (t) => t.crime },
  ];
  private achT = 0;
  private lastMoneySeen = 0;
  private daily() {
    const d = new Date().toISOString().slice(0, 10);
    let t = this.state.today;
    if (!t || t.d !== d) { t = { d, drive: 0, earn: 0, race: 0, crime: 0, claimed: [] }; this.state.today = t; }
    t.claimed ??= [];
    return t;
  }
  /** список заданий для интерфейса */
  dailyList() {
    const t = this.daily();
    return this.DAILY.map((d) => ({ ...d, val: Math.round(d.val(t) * 10) / 10, claimed: t.claimed.includes(d.id), ready: d.val(t) >= d.need && !t.claimed.includes(d.id) }));
  }
  claimDaily(id: string) {
    const t = this.daily();
    const d = this.DAILY.find((x) => x.id === id);
    if (!d || t.claimed.includes(id)) return;
    if (d.val(t) < d.need) { this.toast('Задание ещё не выполнено'); return; }
    t.claimed.push(id);
    this.state.money += d.prize; this.gainAmt += d.prize;
    this.toast(`✅ Задание выполнено: ${d.name} · +$${d.prize.toLocaleString('ru')}`);
    this.sound.coin();
  }
  /** список достижений для интерфейса */
  achList() { return this.ACH.map((a) => ({ id: a.id, icon: a.icon, name: a.name, desc: a.desc, done: (this.state.ach ?? []).includes(a.id) })); }
  private checkAch() {
    const got = (this.state.ach ??= []);
    for (const a of this.ACH) {
      if (got.includes(a.id) || !a.ok()) continue;
      got.push(a.id);
      this.toast(`🏆 Достижение: ${a.icon} ${a.name}`);
      this.sound.coin();
    }
  }
  weather = new Weather();
  /** радио в машине (T) */
  radio = new Radio();
  private radioSource: {kind:'vehicle'; vehicle:Vehicle} | {kind:'computer'; place: Extract<RadioPlace,{kind:'computer'}>; homeId:string|null} | null = null;
  private remoteRadios = new RemoteRadios(() => this.toast('📻 Рядом играет радио. Если звука нет, нажмите ▶ в плеере SoundCloud'));
  private radioNetTimer = 0;
  /** дрифт-ассист для телефона: одна кнопка держит ручник и обостряет руль */
  driftAssist = false;
  /** подсказка про гидравлику показана только один раз за сессию */
  private hydroTipped = false;
  /** диско-свет в баре включён */
  discoOn = false;
  /** остаток «опьянения» в секундах: руль чуть плавает */
  buzzT = 0;
  // Experimental freeze hook; no live auction action invokes it yet.
  private readonly economyLabBarrier = new EconomyBarrier();
  private economyLabPaused = false;
  private onlineExitPending = false;
  private economyLabBase: string | null = null;
  private economyLabInstalledId: string | null = null;
  /** Freeze the legacy simulation/save queue while a bank wallet operation is reconciled. */
  private bankSync = false;
  private bankCashInterrupted = false;
  private bankBaseMoney: number | null = null;
  private bankDeferred: (() => void)[] = [];
  /** Pending optimistic ad charges are tracked separately from remote boards,
   * which may be replaced by a broadcast before the server rejects a buy. */
  private pendingAdBuys = new Map<string, {price:number; text:string; tag:AdTag; who:string}>();
  get bankBusy() { return this.bankSync; }
  voice = new NearbyVoice((id,signal)=>this.net?.sendVoice(id,signal), text=>this.toast(text));
  toggleVoice() {
    if (this.spectateStarting || this.spectateId!=null) { this.toast('Во время наблюдения голос отключён'); return; }
    if (this.voice.micOn || this.voice.starting) { this.voice.stopMicrophone(); return; }
    if (!this.settings.voiceEnabled) { this.toast('Включите голос рядом в настройках звука'); return; }
    if (!this.online || !this.net?.ready) { this.toast('Голос доступен только в онлайне'); return; }
    if (!this.net.voiceSupported) { this.toast('Для голосового чата необходимо обновить сервер'); return; }
    void this.voice.start();
  }
  online = false; onlineRequired = false;
  /** A fresh online character still needs its editor after bank recovery or reconnect. */
  private pendingOnlineEditor: GameState | null = null;
  /** Временная прогулка: отдельный мир в памяти, без записи в сохранения. */
  offlineWalk = false;
  private walkSpawn: { x: number; z: number; a: number; y: number } | null = null;
  private onlineInitialMoney: number | null = null; net: NetClient | null = null; remotes = new Map<number, Remote>(); private remoteSmokeT = new Map<number, number>();
  private netT = 0; private netMoveT = 0; private netN = 0; private lastSpeed = 0;
  sky: THREE.Mesh | null = null; stars: THREE.Points | null = null; clouds: THREE.Group | null = null; private skyMat: THREE.ShaderMaterial | null = null;
  minimap: HTMLCanvasElement | null = null; private miniT = 0;
  emote: { id: string; t0: number } | null = null;
  camMode: { mode: 'selfie' | 'rear' } | null = null; flashT = 0;
  private npcCars = new Map<string, { v: Vehicle; tx: number; tz: number; ta: number; ts: number; t: number }>();
  private parkedInscribed = new Map<number, Map<string, Vehicle>>();
  private offlineParkedOwners = new Set<number>();
  flashlightOn = false;
  private flashlightLight:THREE.SpotLight|null=null;
  private campVisuals = new Map<number,{key:string;group:THREE.Group}>();
  private remoteFlashlights = new Map<number,THREE.SpotLight>();
  private smoke: { s: THREE.Sprite; life: number; vx: number; vz: number }[] = []; private smokeMat = new THREE.SpriteMaterial({ color: 0xd4d4d8, transparent: true, opacity: 0.5, depthWrite: false }); private tireSmokeT = 0;
  private engineSmokeT = 0; private engineSmokeN = 0;
  /** прижим к стене (Q): нормаль стены и блокировка после прыжка */
  /** укрытие у стены спиной (Q) */
  wall: { nx: number; nz: number } | null = null; coverOn = false; private coverLostT = 0; private coverSlide = false; private wallJumpT = 0;
  private exhaustT = 0; private backfireT = 0;
  private backfires: { s: THREE.Sprite; life: number }[] = [];
  rental: { v: Vehicle; t: number; paid: number; rate: number; minutes: number } | null = null;
  drugT = 0; localChat: ChatMsg[] = [];
  trade: { peer: number; name: string; mine: Record<string, number>; myMoney: number; theirs: Record<string, number>; theirMoney: number; myReady: boolean; theirReady: boolean; th?: string; th2?: string; view: 'theirs' | 'mine' } | null = null;
  tradeInvite: { from: number; name: string; t: number } | null = null;
  private questPeds: { vasya: import('./npc').Ped | null; thugs: import('./npc').Ped[] } = { vasya: null, thugs: [] };
  private plantsGroup = new THREE.Group(); private plantT = 0;
  private lampHeads: { x: number; z: number; y?: number }[] = []; private lampLights: THREE.PointLight[] = [];
  private cashFx: { left: number; per: number; src: THREE.Vector3; next: number } | null = null;
  /** ограбление под прицелом: состояние кассира и кассы */
  private rob: { ped: import('./npc').Ped; t: number; phase: 'hold' | 'dump' | 'done'; hold: number; lost: number; cash: number } | null = null;
  private robHold = 0;
  private fearCd = 0;
  private flyBills: { m: THREE.Mesh; t: number; from: THREE.Vector3; amt: number; spin: number }[] = [];
  pickups: { obj: THREE.Group; kind: 'cash' | 'cig'; amt: number; x: number; y: number; z: number; t: number }[] = [];
  private gainAmt = 0; private gainT = 0; private lastMoney = -1;
  private trafficGoal = 20; private resizeObs: (() => void) | null = null;
  private tmpV = new THREE.Vector3();
  private spawnCat: THREE.Group | null = null;
  private hamster: ReturnType<typeof makeHamster> | null = null;
  private hamsterAction: { start:number; x:number; z:number; dx:number; dz:number } | null = null;
  private hamsterWaiting = false;
  private onlineHamsterReady = false;
  private hamsterWorld: {world:HamsterWorld;received:number} | null = null; private hamsterPetRequestAt = -Infinity;
  constructor(private container: HTMLElement, settings: Settings, cb: GameCallbacks) {
    this.cb = cb; this.settings = { ...settings }; this.mobile = resolveMobile(settings); setSoundCloudMobile(this.mobile);
  }
  // ================= ЗАГРУЗКА =================
  /** Isolated so headless checks can exercise the real world without a GPU. */
  protected createRenderer(): THREE.WebGLRenderer {
    return new THREE.WebGLRenderer({ antialias: this.settings.quality !== 'low', powerPreference: 'high-performance' });
  }
  async init(opts: { newGame: boolean; gender: 'm' | 'f'; onlineRequired?: boolean; offlineWalk?: boolean }) {
    if (this.disposed) return;
    this.initializing = true;
    this.offlineWalk = !!opts.offlineWalk;
    this.onlineRequired = !this.offlineWalk && !!opts.onlineRequired;
    let loaded: GameState | null = null;
    if (!opts.newGame && !this.onlineRequired && !this.offlineWalk) {
      const result = readSoloSave();
      if (result.status === 'invalid') throw new Error('Одиночное сохранение не удалось прочитать. Оно не изменено; не сбрасывайте его, если хотите попробовать восстановить.');
      if (result.status === 'unavailable') throw new Error('Хранилище браузера недоступно. Разрешите доступ к данным сайта и повторите запуск.');
      if (result.status === 'ok') loaded = result.state;
    }
    const P = this.cb.onProgress;
    P(0.02, 'Подготовка рендера');
    this.renderer = this.createRenderer();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.touchAction = 'none';
    this.applyRenderSettings();
    const onResize = () => this.resize();
    window.addEventListener('resize', onResize); this.resizeObs = () => window.removeEventListener('resize', onResize);
    this.resize();
    await new Promise((r) => setTimeout(r, 0));
    if (this.disposed) return;
    P(0.06, 'Генерация города 18×18');
    this.L = generateLayout();
    if (this.offlineWalk) removeWalkAnimals(this.L);
    this.speedCameras = generateSpeedCameras(this.L.roadSegments);
    await new Promise((r) => setTimeout(r, 0));
    if (this.disposed) return;
    P(0.1, 'Коллизии');
    const onlineOnly = new Set(auctionBoxes(this.L.buildings, this.L.colliders));
    this.col = new Collision(this.L.colliders.filter(b => !onlineOnly.has(b))); this.activeCol = this.col;
    for (const g of this.L.garages) this.col.dynamic.push({ x0: g.x - g.w / 2 + 0.3, x1: g.x + g.w / 2 - 0.3, z0: g.gateZ, z1: g.gateZ + 0.25, y0: 0, y1: 2.6, tag: 'gate' + g.id });
    GFX.pbr = this.settings.quality !== 'low';
    // слабые телефоны сразу начинают с пониженного разрешения и без лишних эффектов
    if (this.mobile && ((navigator as Navigator & { hardwareConcurrency?: number }).hardwareConcurrency ?? 4) <= 4) this.qualityLevel = 1;
    this.W = await buildWorldMeshes(this.L, P);
    if (this.disposed) { this.disposeGeometries(this.W.root); return; }
    setAuctionMode(this.online, this.W.auctionGroup, this.col, auctionBoxes(this.L.buildings, this.L.colliders));
    this.rides = new ParkRides(this.L.parkRides);
    this.scene.add(this.rides.group);
    this.ads = new AdsSystem(this.L.billboards, this.W.billboards, this.offlineWalk ? 'walk' : this.onlineRequired ? 'online' : 'solo');
    this.ads.onExpire = () => this.toast('⏳ Аренда щита закончилась — место снова свободно');
    this.scene.add(this.W.root);
    if (!this.offlineWalk) {
      const catBench=spawnCatBench(this.L.playerSpawn);
      this.spawnCat=makeSpawnCat();this.spawnCat.position.set(catBench.x,.485,catBench.z);this.spawnCat.rotation.y=catBench.r;this.spawnCat.scale.setScalar(CAT_SCALE);
      this.W.root.add(this.spawnCat);
      const hamsterLocation = hamsterSpot(this.L, this.col);
      this.hamster = makeHamster();
      if (hamsterLocation) this.hamster.group.position.set(hamsterLocation.x, 0, hamsterLocation.z);
      this.hamster.group.visible = !!hamsterLocation;
      this.hamsterWaiting = !hamsterLocation;
      this.hamster.group.rotation.y = Math.random() * Math.PI * 2;
      this.W.root.add(this.hamster.group);
    }
    P(0.95, 'Жители и транспорт');
    this.setupScene();
    // Отсутствующий слот создаётся заново, повреждённый не затирается.
    this.state = this.offlineWalk ? createWalkState(this.L.playerSpawn) : loaded ?? newState(opts.gender, this.L.playerSpawn);
    this.player = new Character(this.state.look);
    this.syncCourierVisual();
    this.scene.add(this.player.root);
    this.combat = new Combat(this);
    this.input = new Input(this.renderer.domElement);
    this.input.wantLock = !this.mobile; this.input.touchMode = this.mobile;
    this.input.onKey = (c, event) => this.globalKey(c, event);
    this.peds = new PedSystem(this.L);
    this.scene.add(this.peds.group);
    if (!this.offlineWalk) {
      this.peds.init(Math.round(4 + this.settings.peds * 26), this.state.pos.x, this.state.pos.z);
      this.peds.initVendors();
    }
    this.scene.add(this.plantsGroup);
    if (!this.offlineWalk) for (const d of this.L.scooterDocks) for (let k = 0; k < 3; k++) { const v = new Vehicle('scooter', 'rental'); v.place(d.x - 0.9 + k * 0.9, d.z, Math.PI / 2 + 0.15); this.addVehicle(v); }
    for (const p of this.L.props) {
      if (p.t === 'lamp') this.lampHeads.push({ x: p.x + Math.sin(p.r ?? 0) * 1.3, z: p.z + Math.cos(p.r ?? 0) * 1.3 });
      else if (p.t === 'walllamp') this.lampHeads.push({ x: p.x, z: p.z, y: 3.1 });   // фонари на фасадах домов
    }
    for (let i = 0; i < 8; i++) { const l = new THREE.PointLight(0xffd29a, 0, 24, 1.5); this.lampLights.push(l); this.scene.add(l); }
    this.state.createdAt ??= Date.now();
    this.state.apps ??= ['camera', 'gallery'];
    this.peds.onDeath = (p, mine) => { if (mine) this.onPedDeath(p); };
    this.scene.add(this.vehGroup);
    this.scene.add(this.weather.group);
    // Погода больше не сыплет подсказками поверх игры: сводка приходит в чат от «Погоды»
    this.weather.onSwitch((m) => {
      this.weatherSay(m);
      if (m === 'rain' || m === 'snow') this.sound.crackle();
    });
    if (!this.offlineWalk) {
      this.spawnStaticVehicles();
      this.spawnOwnedVehicles();
      this.spawnAICombines();
    }
    this.trafficGoal = this.offlineWalk ? 0 : Math.round(this.settings.traffic * (this.mobile ? 28 : 50));
    this.mapIdx = new MapIndex(this.L);
    P(0.98, 'Размещение игрока');
    this.restorePosition();
    this.syncScooterScene(true);
    if (this.offlineWalk) this.startOfflineWalk();
    else this.restoreSoloCustody();
    this.sound.setVolume(this.settings.volume, this.settings.muted); this.voice.setVolume(this.settings.voiceVolume);
    P(1, 'Готово');
    if (!this.offlineWalk) this.setupQuest();
    this.intro = this.offlineWalk ? null : { t: 0, dur: this.state.location ? 0.01 : 9 };
    this.last = performance.now();
    this.loop();
    this.weatherSay();
    // вместо россыпи подсказок в бою — одно сообщение и вся справка в «Как играть?»
    try {
      if (!this.offlineWalk && !localStorage.getItem('los.help.once')) {
        localStorage.setItem('los.help.once', '1');
        this.pushLocal({ name: 'Система', text: 'Справка «Как играть?»: F1 на ПК или меню ☰ → «Как играть?» на телефоне. Там управление, машины, деньги и дом.', color: '#93c5fd', kind: 'cmd' });
      }
    } catch { /* localStorage может быть недоступен */ }
    this.initializing = false;
    this.readyForDisposeSave = true;
    window.addEventListener('pagehide', this.saveWhenBackgrounded);
    document.addEventListener('visibilitychange', this.saveWhenHidden);
    this.cb.onReady();
  }
  private setupScene() {
    this.scene.background = new THREE.Color(0x9ccbf0);
    this.scene.fog = new THREE.Fog(0x9ccbf0, 150, 400);
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.buildSky();
    this.sun.shadow.camera.left = -45; this.sun.shadow.camera.right = 45; this.sun.shadow.camera.top = 45; this.sun.shadow.camera.bottom = -45;
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 220; this.sun.shadow.bias = -0.0006;
    const sm = this.settings.quality === 'ultra' ? 4096 : this.settings.quality === 'high' ? 2048 : 1024;
    this.sun.shadow.mapSize.set(sm, sm);
    const mk = new THREE.Mesh(T.cylB, new THREE.MeshBasicMaterial({ color: 0xffd400, transparent: true, opacity: 0.45, depthWrite: false }));
    mk.scale.set(0.9, 30, 0.9); mk.visible = false; this.marker = mk; this.scene.add(mk);
    this.flash = new THREE.PointLight(0xffcc66, 0, 8); this.scene.add(this.flash);
    this.headlight = new THREE.SpotLight(0xfff4d6, 0, 45, 0.55, 0.5, 1.2); this.scene.add(this.headlight, this.headlight.target);
    this.neonLight = new THREE.PointLight(0x00e5ff, 0, 5); this.scene.add(this.neonLight);
  }
  private buildSky() {
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { top: { value: new THREE.Color(0x3b7bd4) }, horizon: { value: new THREE.Color(0xbfdcf5) }, bottom: { value: new THREE.Color(0x6b7f8f) }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color(0xfff2d0) } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor; varying vec3 vDir;
        void main(){ vec3 d = normalize(vDir); float h = d.y;
          vec3 col = h > 0.0 ? mix(horizon, top, pow(min(1.0, h * 1.6), 0.55)) : mix(horizon, bottom, min(1.0, -h * 5.0));
          float sd = max(dot(d, normalize(sunDir)), 0.0);
          col += sunColor * (pow(sd, 900.0) * 6.0 + pow(sd, 10.0) * 0.28 + pow(sd, 3.0) * 0.08);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.skyMat);
    sky.frustumCulled = false; sky.renderOrder = -10; this.sky = sky; this.scene.add(sky);
    // звёзды
    const n = 700, pos = new Float32Array(n * 3); const r = new RNG(5);
    for (let i = 0; i < n; i++) { const u = r.next() * 2 - 1, th = r.next() * Math.PI * 2, y = Math.abs(u) * 0.95 + 0.05, k = Math.sqrt(1 - y * y); pos.set([Math.cos(th) * k * 90, y * 90, Math.sin(th) * k * 90], i * 3); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.stars.frustumCulled = false; this.stars.renderOrder = -9; this.scene.add(this.stars);
    // облака
    const cg = new THREE.Group(); const cm = new THREE.SpriteMaterial({ map: getTex('cloud'), transparent: true, depthWrite: false, fog: false, opacity: 0.85 });
    for (let i = 0; i < 18; i++) { const sp = new THREE.Sprite(cm); const a = r.next() * Math.PI * 2, d = 0.55 + r.next() * 0.35; sp.position.set(Math.cos(a) * d, 0.22 + r.next() * 0.18, Math.sin(a) * d); const sc = 0.35 + r.next() * 0.3; sp.scale.set(sc, sc * 0.45, 1); cg.add(sp); }
    cg.renderOrder = -8; this.clouds = cg; this.scene.add(cg);
    // окружение для отражений
    if (GFX.pbr) {
      try { const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); } catch { /* без отражений */ }
    }
  }
  applyRenderSettings() {
    if (!this.renderer) return;
    const s = this.settings;
    const scale = clamp(s.renderScale - this.qualityLevel * 0.12, 0.45, 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, s.quality === 'high' || s.quality === 'ultra' ? 2 : 1.5) * scale);
    const sh = s.shadows && this.qualityLevel < 2;
    if (sh !== this.renderer.shadowMap.enabled) { this.renderer.shadowMap.enabled = sh; this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; if (Array.isArray(m)) m.forEach((x) => (x.needsUpdate = true)); else if (m) m.needsUpdate = true; }); }
    this.sun.castShadow = sh;
    this.camera.far = this.drawDist() + 60; this.camera.updateProjectionMatrix();
    if (this.scene.fog instanceof THREE.Fog) { this.scene.fog.far = this.drawDist(); this.scene.fog.near = this.drawDist() * 0.5; }
  }
  drawDist() { return Math.max(160, this.settings.drawDistance * (this.settings.quality === 'ultra' ? 1.15 : 1) * (this.qualityLevel >= 3 ? 0.75 : 1)); }
  /** колбэк для синхронизации настроек с React-состоянием (ставит GameView) */
  settingsCb: ((s: Settings) => void) | null = null;
  /** сменить настройки из планшета: применить, сохранить и обновить UI */
  setSettings(s: Settings) {
    // смена пресета графики подтягивает согласованный набор значений
    const next: Settings = s.quality !== this.settings.quality ? { ...s, ...qualityPreset(s.quality) } : s;
    saveSettings(next);
    this.updateSettings(next);
    this.settingsCb?.(next);
  }
  updateSettings(s: Settings) {
    const shadowsChanged = s.shadows !== this.settings.shadows;
    this.settings = { ...s }; this.mobile = resolveMobile(s); setSoundCloudMobile(this.mobile);
    if (this.input) { this.input.wantLock = !this.mobile; this.input.touchMode = this.mobile; }
    this.applyRenderSettings(); this.sound.setVolume(s.volume, s.muted); this.voice.setVolume(s.voiceVolume);
    if (!s.voiceEnabled && this.voice.active) this.voice.stop();
    this.trafficGoal = this.offlineWalk ? 0 : Math.round(s.traffic * (this.mobile ? 28 : 50));
    void shadowsChanged;
  }
  resize() {
    if (!this.renderer) return;
    const w = this.container.clientWidth || window.innerWidth, h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.courierScene) { this.courierScene.camera.aspect = w / h; this.courierScene.camera.updateProjectionMatrix(); }
  }
  // ================= ТРАНСПОРТ: создание =================
  private startOfflineWalk() {
    const spec = VEHICLES[WALK_CAR];
    const spot = offlineWalkSpawn(this.L, this.col, spec);
    if (!spot) throw new Error('Не удалось найти свободное место для офлайн-прогулки');
    this.walkSpawn = spot;
    const v = new Vehicle(WALK_CAR, 'static', spec.colors[0]);
    // Лимит и неубиваемость относятся только к этому экземпляру, не к каталогу.
    v.spec = walkVehicleSpec(v.spec);
    v.place(spot.x, spot.z, spot.a, spot.y);
    this.addVehicle(v);
    this.px = spot.x; this.pz = spot.z; this.py = spot.y; this.pa = spot.a; this.camYaw = spot.a;
    this.seat(v, false);
    this.camera.position.set(spot.x - Math.sin(spot.a) * 8, spot.y + 4, spot.z - Math.cos(spot.a) * 8);
  }
  /** Остановить машину перед вводом данных или открытием игровой панели. */
  stopOfflineWalkCar() {
    if (!this.offlineWalk) return;
    this.cruise = 0; this.driftAssist = false; this.autopilot = false;
    if (this.inVeh) { this.inVeh.speed = 0; this.inVeh.slip = 0; }
    this.input?.releaseAll();
  }
  /** Если машина застряла или упала в воду, возвращаем её на стартовую дорогу. */
  resetOfflineWalk() {
    const v = this.inVeh, spot = this.walkSpawn;
    if (!this.offlineWalk || !v || !spot) return;
    this.input?.releaseAll();
    this.cruise = 0; this.driftAssist = false; this.autopilot = false;
    v.speed = 0; v.vy = 0; v.immersion = 0; v.slip = 0; v.steer = 0;
    v.condition = 1; v.fuel = 100; v.place(spot.x, spot.z, spot.a, spot.y);
    this.px = spot.x; this.pz = spot.z; this.py = spot.y; this.pa = spot.a; this.camYaw = spot.a;
    this.toast('Машина возвращена на дорогу');
  }
  addVehicle(v: Vehicle) { this.vehicles.push(v); this.vehGroup.add(v.model.group); v.sync(); return v; }
  removeVehicle(v: Vehicle) {
    if (this.carriedScooter === v) { this.carriedScooter = null; this.carrying = false; }
    const i = this.vehicles.indexOf(v); if (i >= 0) this.vehicles.splice(i, 1); v.dispose();
  }
  private sameScooterLocation(a: Location | null | undefined, b: Location | null | undefined) {
    return !!a && !!b && a.b === b.b && a.unit === b.unit && a.sub === b.sub;
  }
  /** Indoor models are scene siblings, never children of the disposable
   * interior geometry. An old save with no indoor field remains outdoors. */
  private syncScooterScene(force = false) {
    const loc = this.interior ? this.state.location : null;
    const key = loc ? `${loc.b}:${loc.unit ?? ''}:${loc.sub ?? ''}` : 'outside';
    if (!force && key === this.scooterSceneKey) return;
    this.scooterSceneKey = key;
    for (const v of this.vehicles) {
      if (!v.isScooter || !v.owned || v === this.carriedScooter) continue;
      const indoor = v.owned.scooterIndoor;
      if (validScooterIndoor(indoor)) {
        if (this.sameScooterLocation(indoor.location, loc)) {
          this.scene.add(v.model.group); v.place(indoor.x, indoor.z, indoor.a, indoor.y); v.model.group.visible = true;
        } else {
          this.vehGroup.add(v.model.group); v.model.group.visible = false;
        }
      } else {
        if (v.model.group.parent !== this.vehGroup) {
          this.vehGroup.add(v.model.group);
          const p = v.owned.pos; if (p) v.place(p.x, p.z, p.a, p.y ?? 0);
        }
        v.model.group.visible = true;
      }
    }
  }
  private alignCarriedScooter(v: Vehicle) {
    v.model.group.position.set(0, .9, .64); v.model.group.rotation.set(0, Math.PI / 2, 0);
  }
  private pickUpScooter(v: Vehicle) {
    if (this.carrying || this.inVeh || this.rideRemote || this.rideOn || this.lying || this.furnitureSeat || this.fallT > 0 || !v.owned || !v.isScooter || !this.vehicles.includes(v)
      || v.hasDriver || Math.abs(v.speed) > .3 || this.state.listings?.some(l => l.uid === v.owned!.uid)
      || !v.model.group.visible || (this.interior ? v.model.group.parent !== this.scene : v.model.group.parent !== this.vehGroup)
      || Math.abs(v.y - this.py) > 1.5 || Math.hypot(v.x - this.px, v.z - this.pz) > 3) return false;
    if (this.scooterCharges?.delete(v)) this.toast('Зарядка самоката прервана');
    this.carriedScooter = v; this.carrying = true; this.emote = null;
    if (this.coverOn) this.exitCover();
    this.player.setItem('none');
    this.player.root.add(v.model.group);
    this.alignCarriedScooter(v);
    this.save(); // Publish removal of the old parked position as soon as possible.
    this.toast('🛴 Самокат в руках · F — поставить');
    return true;
  }
  /** Never put a scooter inside a wall; try several nearby positions. On a
   * forced drop (fainting/arrest), use the player's own floor position as a
   * last resort, rather than teleporting the held vehicle with the player. */
  private putDownScooter(forced = false) {
    const v = this.carriedScooter;
    if (!v?.owned) return false;
    let spot: { x: number; z: number; y: number } | null = null;
    for (const turn of [0, .8, -.8, 1.55, -1.55, Math.PI]) {
      const a = this.pa + turn, x = this.px + Math.sin(a) * 1.05, z = this.pz + Math.cos(a) * 1.05;
      const y = this.activeCol.groundAt(x, z, this.py, .45, .2);
      const p = {x, z};
      if (Math.abs(y - this.py) > .5 || this.activeCol.pushCircle(p, Math.max(.28, v.spec.wid / 2), y, v.spec.hei, .25)) continue;
      if (this.interior && (x < this.interior.bounds.x0 + .3 || x > this.interior.bounds.x1 - .3 || z < this.interior.bounds.z0 + .3 || z > this.interior.bounds.z1 - .3)) continue;
      spot = {x, z, y}; break;
    }
    if (!spot && forced) spot = {x:this.px, z:this.pz, y:this.activeCol.groundAt(this.px, this.pz, this.py, .45, .2)};
    if (!spot) { this.toast('Нет свободного места — отойдите от стены'); return false; }
    this.carriedScooter = null; this.carrying = false;
    if (this.interior && this.state.location) {
      v.owned.scooterIndoor = {location:{...this.state.location}, x:spot.x, z:spot.z, a:this.pa, y:spot.y};
      this.scene.add(v.model.group);
    } else {
      delete v.owned.scooterIndoor;
      v.owned.pos = {x:spot.x, z:spot.z, a:this.pa, y:spot.y};
      this.vehGroup.add(v.model.group);
    }
    v.speed = 0; v.immersion = 0;
    v.place(spot.x, spot.z, this.pa, spot.y); v.model.group.visible = true;
    if (!forced) { this.save(); this.toast('🛴 Самокат поставлен'); }
    return true;
  }
  private ownScooterHome() {
    const loc = this.state.location, b = loc && this.L.buildings[loc.b];
    if (!this.interior || !loc || !b) return false;
    if (b.kind === 'house' || b.kind === 'vhouse') return loc.sub === undefined && this.state.properties.includes(`${b.id}:0`);
    return b.kind === 'apartment' && loc.unit !== undefined && this.state.properties.includes(`${b.id}:${loc.unit}`);
  }
  private chargeScooterAtHome(v: Vehicle) {
    if (!v.owned || !v.isScooter || !this.ownScooterHome() || !v.owned.scooterIndoor ||
        !this.sameScooterLocation(v.owned.scooterIndoor.location, this.state.location) ||
        v === this.carriedScooter || this.inVeh === v || Math.hypot(v.x-this.px,v.z-this.pz)>3) {
      this.toast('Сначала поставьте свой самокат дома'); return false;
    }
    if (v.fuel >= 99.99) { this.toast('Самокат уже заряжен'); return false; }
    const current=this.scooterCharges.get(v);
    if (current) { this.toast(`⚡ Зарядка: осталось ${Math.max(1,Math.ceil((current.until-Date.now())/1000))} сек.`); return true; }
    this.scooterCharges.set(v,{until:Date.now()+180000,location:{...v.owned.scooterIndoor.location}});
    this.toast('⚡ Зарядка началась: 3 минуты. Если взять самокат, она прервётся');
    return true;
  }
  private updateScooterCharges() {
    for (const [v,charge] of this.scooterCharges) {
      const loc=charge.location, b=this.L.buildings[loc.b];
      const home=!!b && (b.kind==='apartment' && loc.unit!==undefined
        ? this.state.properties.includes(`${b.id}:${loc.unit}`)
        : (b.kind==='house'||b.kind==='vhouse') && loc.sub===undefined && this.state.properties.includes(`${b.id}:0`));
      if (!home || !v.owned || !this.vehicles.includes(v) || this.carriedScooter===v || this.inVeh===v ||
          !this.sameScooterLocation(v.owned.scooterIndoor?.location,loc)) { this.scooterCharges.delete(v); continue; }
      if (Date.now()>=charge.until) {
        this.scooterCharges.delete(v);
        if (this.chargeBattery(v,0)) this.toast('⚡ Самокат дома полностью заряжен');
      }
    }
  }
  /** Charge and payment share one snapshot. A rejected local write or online
   * queue rolls both back; a queued online save still awaits server approval. */
  private chargeBattery(v: Vehicle, cost: number): boolean {
    if (this.disposed || this.initializing || this.offlineWalk || this.economyLabPaused || this.bankSync || this.onlineExitPending
      || (this.onlineRequired && !this.online) || (this.online && (!this.net?.sessionReady || !this.net.accountSaved))) {
      this.toast('Дождитесь подключения и сохранения'); return false;
    }
    const money = this.state.money, fuel = v.fuel, ownedFuel = v.owned?.fuel;
    if (cost && !this.pay(cost)) return false;
    v.fuel = 100; if (v.owned) v.owned.fuel = 100;
    if (v.isScooter) v.model.updateScooterDisplay(v.speed, v.fuel);
    let saved = false;
    try { saved = this.persistState(true); } catch { /* storage or queue failure */ }
    if (!saved) {
      this.state.money = money; v.fuel = fuel; if (v.owned && ownedFuel !== undefined) v.owned.fuel = ownedFuel;
      if (v.isScooter) v.model.updateScooterDisplay(v.speed, v.fuel);
      this.toast('Не удалось сохранить зарядку. Изменение отменено'); return false;
    }
    return true;
  }
  private spawnStaticVehicles() {
    for (const s of this.L.staticVehicles) { const v = new Vehicle(s.type, 'deco', s.color); v.place(s.x, s.z, s.a); this.addVehicle(v); }
    for (const s of this.L.parked) { const v = new Vehicle(s.type, 'parked'); v.place(s.x, s.z, s.a); this.addVehicle(v); }
    const F = this.L.farm;
    const c = new Vehicle('combine', 'job'); c.place(F.combineSpawn.x, F.combineSpawn.z, F.combineSpawn.a); this.addVehicle(c);
  }
  private spawnAICombines() {
    for (const f of this.L.farm.aiFields) {
      const c = new Vehicle('combine', 'aicombine'); c.place(f.x0 + 6, f.z0 + 6, 0); c.addDummyDriver(); this.addVehicle(c);
      (c as Vehicle & { lane?: number; field?: typeof f }).lane = 0; (c as Vehicle & { field?: typeof f }).field = f;
    }
  }
  private spawnOwnedVehicles(preserveSnapshot = false) {
    for (const o of this.state.vehicles) {
      // An impounded car remains owned, but must not respawn at its old
      // parking spot after a reload until the player retrieves it.
      if (o.uid === this.impoundUid()) continue;
      const v = new Vehicle(o.type, 'owned', o.color, o);
      const p = o.pos ?? this.freeSpotNear(this.L.dealerLot.x, this.L.dealerLot.z);
      if (!o.pos && !preserveSnapshot) o.pos = { ...p, a: 0 };
      // Legacy accounts lack height. Use the same near-ground step threshold as
      // driving; newer saves preserve the exact level (bridges, ramps, etc.).
      const savedY=o.pos?.y;
      const y=typeof savedY==='number' && Number.isFinite(savedY) && savedY>=-100 && savedY<=1000 ? savedY : this.col.groundAt(p.x,p.z,0,0.6,0.5);
      v.place(p.x, p.z, o.pos?.a ?? 0, y);
      this.addVehicle(v);
    }
  }
  private freeSpotNear(x: number, z: number) {
    for (let i = 0; i < 40; i++) {
      const a = i * 0.8, r = 2 + i * 0.9; const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const blocked = this.col.query(px, pz, 2.5).some((b) => b.y1 > 0.6) || this.vehicles.some((v) => Math.hypot(v.x - px, v.z - pz) < 5);
      if (!blocked) return { x: px, z: pz };
    }
    return { x, z };
  }
  private roadSpotNear(x: number, z: number) {
    const r = nearestRoadPoint(this.L, x, z);
    const e = this.L.edges[r.e]; if (!e) return null;
    const a = this.L.nodes[e.a], b = this.L.nodes[e.b];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    const off = e.w / 2 - 1.4;
    return { x: r.x + (-dz / l) * off, z: r.z + (dx / l) * off, a: Math.atan2(dx, dz) };
  }
  private pickTrafficType() {
    let sum = 0; for (const w of TRAFFIC_WEIGHTS) sum += w;
    let r = this.rng.next() * sum;
    for (let i = 0; i < TRAFFIC_TYPES.length; i++) { r -= TRAFFIC_WEIGHTS[i]; if (r <= 0) return TRAFFIC_TYPES[i]; }
    return 'lada';
  }
  private spawnTraffic(near: boolean): Vehicle | null {
    const L = this.L;
    for (let t = 0; t < 15; t++) {
      const n = L.nodes[Math.floor(this.rng.next() * L.nodes.length)];
      if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.z)) continue;
      const d = Math.hypot(n.x - this.px, n.z - this.pz);
      if (d > 260 || (!near && d < 90) || d < 25 || this.suppressed(n.x, n.z)) continue;
      const opts = (L.adj[n.id] ?? []).filter((x) => {
        if(!validRoadLink(L,n.id,x)) return false;
        const edge = L.edges[x.e], next = L.nodes[x.n];
        return edge.kind !== 'dirt' && Math.hypot(next.x - n.x, next.z - n.z) > 0.01;
      });
      if (!opts.length) continue;
      const nb = opts[Math.floor(this.rng.next() * opts.length)];
      // В деревнях оставляем редкий проезд, городской трафик плотнее.
      if (L.edges[nb.e].kind === 'village' && this.rng.next() > 0.18) continue;
      const B = L.nodes[nb.n]; const dx = B.x - n.x, dz = B.z - n.z, l = Math.hypot(dx, dz);
      const off = L.edges[nb.e].kind === 'highway' ? 4 : L.edges[nb.e].kind === 'city' || L.edges[nb.e].kind === 'avenue' ? LANE_OFF : 2.1;
      const sx = n.x + (dx / l) * 9 + (-dz / l) * off, sz = n.z + (dz / l) * 9 + (dx / l) * off;
      const type = this.pickTrafficType();
      const spec = VEHICLES[type];
      if (!spec) continue;
      const spawn = {x:sx, z:sz, heading:Math.atan2(dx, dz), len:spec.len, wid:spec.wid};
      if (this.vehicles.some(v => v.model.group.visible && trafficSpawnOverlap(spawn, {x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid}))) continue;
      // При создании транспорт находится на высоте нуля; низкий бордюр или
      // высокий потолок не считаем стеной. Точную форму кузова проверяем SAT.
      const reach = Math.hypot(spec.len, spec.wid) / 2 + .2;
      if (this.col.query(sx, sz, reach).some(box => box.y1 > .55 && box.y0 < spec.hei && trafficSpawnOverlap(spawn, {
        x:(box.x0+box.x1)/2, z:(box.z0+box.z1)/2, heading:0, len:box.z1-box.z0, wid:box.x1-box.x0,
      }, .15))) continue;
      const people = [
        {x:this.px, z:this.pz},
        ...this.peds.peds.filter(p => p.active && p.kind !== 'static' && p.state !== 'gone').map(p => ({x:p.x,z:p.z})),
        ...this.nearbyRemotePedestrians(),
      ];
      // Проверяем габариты выбранной модели: длинный грузовик не должен
      // появиться поверх человека, даже если его центр находится далеко.
      if (people.some(p => {
        const x = p.x - sx, z = p.z - sz;
        const along = x * dx / l + z * dz / l, side = x * -dz / l + z * dx / l;
        return Math.abs(along) < spec.len / 2 + 1 && Math.abs(side) < spec.wid / 2 + 1;
      })) continue;
      const v = new Vehicle(type, type === 'police' ? 'police' : 'traffic');
      v.place(sx, sz, Math.atan2(dx, dz));
      v.ai = new AIDriver(); v.ai.trafficViolations = true; v.ai.route = [n.id, nb.n]; v.ai.speedMul = 0.85 + this.rng.next() * 0.3;
      v.speed = 6; v.hasDriver = true; v.addDummyDriver();
      return this.addVehicle(v);
    }
    return null;
  }
  // ================= ПОЗИЦИЯ / ИНТЕРЬЕРЫ =================
  private restorePosition() {
    const s = this.state;
    const loc = s.location;
    if (loc) {
      const b = this.L.buildings[loc.b];
      if (b?.kind === 'auction') { s.location = null; this.placeOutsideAt(b); return; }
      if (b && b.enter && this.canEnterSaved(b, loc.unit)) {
        this.placeOutsideAt(b); // корректная точка выхода
        this.enterBuilding(b, true);
        if (loc.unit !== undefined && b.kind === 'apartment') this.enterApartment(b, loc.unit, true);
        else if (loc.sub !== undefined && (b.kind === 'vhouse' || b.kind === 'house')) this.enterBasement(b, true);
        else if (loc.sub !== undefined && b.kind === 'mall') { const k = MALL_SHOP_KINDS[loc.sub]; if(k)this.enterMallShop(b, k, loc.sub, true); }
        return;
      }
      s.location = null;
    }
    // проверка, что позиция не внутри стены
    let { x, z } = s.pos;
    if (!isFinite(x) || !isFinite(z) || this.col.solidAt(x, 1, z) || x < this.L.bounds.x0 || x > this.L.bounds.x1 || z < this.L.bounds.z0 || z > this.L.bounds.z1) { x = this.L.playerSpawn.x; z = this.L.playerSpawn.z; }
    this.px = x; this.pz = z; this.pa = s.pos.a; this.py = this.col.groundAt(x, z, 5, 10);
    this.camYaw = this.pa;
  }
  private canEnterSaved(b: Building, unit?: number) {
    if (b.kind === 'house' || b.kind === 'vhouse') return this.state.properties.includes(`${b.id}:0`);
    if (b.kind === 'banya' && b.bathOwner !== undefined) return this.state.properties.includes(`${b.bathOwner}:0`);
    if (b.kind === 'apartment' && unit !== undefined) return this.state.properties.includes(`${b.id}:${unit}`);
    return true;
  }
  private placeOutsideAt(b: Building) {
    this.px = b.door.x; this.pz = b.door.z; this.pa = b.door.a; this.py = this.col.groundAt(b.door.x, b.door.z, 2, 3); this.camYaw = b.door.a;
  }
  private setInterior(it: Interior, kind: InteriorKind, spot?: { x: number; z: number; a: number; y?: number }) {
    this.furnitureSeat = null;
    if (this.interior) { this.interior.dispose(); this.peds.clearStatic(); }
    this.interior = it; this.interiorKind = kind;
    this.scene.add(it.group);
    this.activeCol = new Collision(it.colliders, 4);
    if (it.bathDoor && !it.bathDoor.open) this.activeCol.dynamic.push(it.bathDoor.box);
    this.W.root.visible = false; this.vehGroup.visible = false; this.marker.visible = false;
    const p = spot ?? it.spawn;
    this.px = p.x; this.pz = p.z; this.py = p.y ?? 0; this.pa = p.a; this.camYaw = p.a; this.camPitch = 0.3; this.pvy = 0;
    for (const n of it.npcs) {
      const look = randomLook();
      if (n.role === 'police') { look.top = 'shirt'; look.topColor = '#1e3a8a'; look.bottom = 'trousers'; look.bottomColor = '#111827'; }
      if (n.role === 'doctor') { look.top = 'shirt'; look.topColor = '#f8fafc'; }
      if (n.role === 'cashier') { look.top = 'tshirt'; look.topColor = '#16a34a'; }
      if (n.role === 'dancer') { look.gender = 'f'; look.top = 'tshirt'; look.topColor = ['#db2777', '#a855f7', '#22d3ee', '#facc15'][n.x.toFixed(1).length % 4]; look.bottom = 'skirt'; look.bottomColor = '#1f2937'; look.hairColor = ['#f5d76e', '#8b5cf6', '#111827', '#b91c1c'][Math.abs(Math.round(n.z)) % 4]; }
      if (n.role === 'hostess') { look.gender = 'f'; look.top = 'tshirt'; look.topColor = '#dc2626'; look.bottom = 'skirt'; look.bottomColor = '#7f1d1d'; look.hairColor = '#f5d76e'; }
      if (n.role === 'bartender') { look.top = 'shirt'; look.topColor = '#111827'; look.bottom = 'trousers'; look.bottomColor = '#1f2937'; }
      if (n.role === 'security') { look.gender = 'm'; look.build = 0.95; look.top = 'tshirt'; look.topColor = '#111827'; look.bottom = 'trousers'; look.bottomColor = '#111827'; look.beard = 'stubble'; look.acc = 'cap'; }
      if (n.role === 'dealer') { look.top = 'shirt'; look.topColor = '#f8fafc'; look.bottom = 'trousers'; look.bottomColor = '#111827'; }
      if (n.role === 'guest') { /* обычный посетитель — образ случайный */ }
      this.peds.addStatic(look, n.x, n.z, n.a, n.role);
    }
    this.scene.background = new THREE.Color(0x1a1a1f);
    this.sun.visible = false;
    if (this.sky) this.sky.visible = false; if (this.stars) this.stars.visible = false; if (this.clouds) this.clouds.visible = false;
  }
  enterBuilding(b: Building, silent = false) {
    if (!availableInMode(b.kind, this.online)) return;
    const kind = interiorForBuilding(b.kind);
    if (!kind) return;
    if (b.kind === 'casino' && this.state.money < 50000) { this.sound.error(); this.toast('🕴 Охрана разворачивает вас: нужно $50 000'); return; }
    if (b.kind === 'banya' && b.bathOwner !== undefined) {
      const houseKey = `${b.bathOwner}:0`, bathKey = `bath:${b.bathOwner}`;
      if (!this.state.properties.includes(houseKey)) {
        const owner = this.takenBy(houseKey), lock = this.takenBy(bathKey);
        if (!owner || lock?.locked) { if (!silent) this.toast('🔒 Баня заперта'); return; }
      }
    }
    if (b.kind === 'house' || b.kind === 'vhouse') {
      const id = `${b.id}:0`;
      if (!this.state.properties.includes(id)) {
        const other = this.takenBy(id);
        if (other) { if (other.locked) { this.toast(`🔒 Дом игрока ${other.name} заперт`); this.sound.error(); return; } this.toast(`Вы в гостях у ${other.name}`); }
        else { if (b.forSale) this.openPanel({ type: 'property', b: b.id, unit: 0 }); else this.toast('Дом занят жильцами — заперто'); return; }
      }
    }
    let owned: boolean[] | undefined;
    if (b.kind === 'apartment') owned = [0, 1, 2, 3, 4, 5].map((u) => this.state.properties.includes(`${b.id}:${u}`));
    const it = buildInterior(kind, { seed: b.id, owned, name: b.name, layout: this.L, luxuryHall: !!b.comfort || b.cls === 'lux' });
    this.setInterior(it, kind);
    this.state.location = { b: b.id };
    this.syncHomeSpeakerVisual();
    if (this.carriedScooter) this.save();
    if (!silent) this.sound.door();
    this.lastBuilding = b;
  }
  lastBuilding: Building | null = null;
  enterApartment(b: Building, unit: number, silent = false) {
    const id = `${b.id}:${unit}`;
    if (!this.state.properties.includes(id)) {
      const other = this.takenBy(id);
      if (!other) { this.openPanel({ type: 'property', b: b.id, unit }); return; }
      if (other.locked) { this.toast(`🔒 Квартира игрока ${other.name} заперта`); this.sound.error(); return; }
      this.toast(`Вы в гостях у ${other.name}`);
    }
    const kind: InteriorKind = b.cls === 'lux' ? 'apt_lux' : b.cls === 'mid' ? 'apt_mid' : 'apt_eco';
    this.setInterior(buildInterior(kind, { seed: b.id * 10 + unit }), kind);
    this.state.location = { b: b.id, unit };
    this.syncHomeSpeakerVisual();
    if (!silent) this.sound.door();
    if (!silent || this.carriedScooter) this.save();
  }
  enterMallShop(b: Building, kind: InteriorKind, idx: number, silent = false) {
    this.setInterior(buildInterior(kind, { seed: idx }), kind);
    this.state.location = { b: b.id, sub: idx };
    if (this.carriedScooter) this.save();
    if (!silent) this.sound.door();
  }
  exitInterior() {
    if (this.soloDetained()) { this.toast('Сначала отбытие срока'); return; }
    const loc = this.state.location; if (!loc) return;
    const b = this.L.buildings[loc.b];
    this.lying = false; this.furnitureSeat = null;
    if (this.job?.type === 'shift') { this.toast('Смена прервана'); if (this.job.cust) this.peds.removePed(this.job.cust); this.job = null; }
    if (loc.unit !== undefined && b.kind === 'apartment') { // из квартиры — в подъезд этого дома, к её двери
      const owned = [0, 1, 2, 3, 4, 5].map((u) => this.state.properties.includes(`${b.id}:${u}`));
      const it = buildInterior('hall', { seed: b.id, owned, luxuryHall: !!b.comfort || b.cls === 'lux' });
      this.setInterior(it, 'hall', it.doorSpots['apt' + loc.unit]);
      this.state.location = { b: b.id }; if (this.carriedScooter) this.save(); this.sound.door(); return;
    }
    if (loc.sub !== undefined && (b.kind === 'vhouse' || b.kind === 'house')) { // из подвала — в дом, к люку
      const hk: InteriorKind = b.kind === 'house' ? 'house_city' : 'house_village';
      const it = buildInterior(hk, { seed: b.id });
      this.setInterior(it, hk, it.doorSpots['hatch']);
      this.state.location = { b: b.id }; this.syncHomeSpeakerVisual(); if (this.carriedScooter) this.save(); this.sound.door(); return;
    }
    if (loc.sub !== undefined && b.kind === 'mall') { // из магазина — в зал торгового центра
      const it = buildInterior('mall', { seed: b.id });
      this.setInterior(it, 'mall', it.doorSpots['shop' + loc.sub]);
      this.state.location = { b: b.id }; if (this.carriedScooter) this.save(); this.sound.door(); return;
    }
    // на улицу к наружной двери именно этого здания
    if (this.interior) { this.interior.dispose(); this.peds.clearStatic(); }
    this.interior = null; this.interiorKind = null; this.activeCol = this.col;
    this.W.root.visible = true; this.vehGroup.visible = true; this.sun.visible = true;
    this.placeOutsideAt(b);
    this.state.location = null; this.sound.door(); this.save();
  }
  // ================= ГЛОБАЛЬНЫЕ КЛАВИШИ =================
  private globalKey(code: string, event?: KeyboardEvent) {
    if (this.spectateId!=null) { if (code===K.pause) this.stopSpectate(); return; }
    if (this.intro || this.courierScene || this.bankSync || this.onlineExitPending || (this.onlineRequired && (!this.online || !this.net?.sessionReady))) return;
    if (this.offlineWalk) {
      // Модальная форма автовхода отключает ввод вне игрового panel.
      if (this.input && !this.input.enabled && !this.panel) return;
      if (code === K.pause) { if (this.panel) this.closePanel(); else this.openPanel({ type: 'settings' }); }
      else if (code === K.map) this.togglePanel({ type: 'map', mode: 'waypoint' });
      else if (code === K.help) this.togglePanel({ type: 'help' });
      return;
    }
    if (this.soloDetained()) { if (code === K.pause) { if (this.panel) this.closePanel(); else this.openPanel({type:'settings'}); } return; }
    if (code === K.phone) { this.togglePanel({ type: 'phone' }); return; }
    // T — чат (Enter работает только как «отправить» внутри поля ввода)
    if (code === K.chat && !this.panel && !this.camMode) {
      if (this.chatFocus) {
        // The input is focused synchronously inside this keydown. Cancel the
        // browser's default character insertion before changing focus.
        event?.preventDefault(); this.input.releaseAll(); this.input.unlock(); this.chatFocus(code);
      }
      return;
    }
    // / — танцы: быстрый доступ к 12 танцам
    if (code === K.dances && !this.camMode) {
      if (this.panel?.type === 'emotes' && this.panel.dance) { this.closePanel(); return; }
      if (!this.panel && !this.inVeh) { this.openPanel({ type: 'emotes', dance: true }); return; }
      if (!this.panel && this.inVeh) { this.toast('🕺 Танцевать можно пешком — выйдите из машины'); return; }
    }
    // F больше не открывает анимации: эмоции живут в телефоне и по /
    // U — управление радиоприёмником машины; домашний ПК открывается отдельно.
    if (code === K.music && !this.camMode) {
      if (this.panel?.type === 'radio') { this.closePanel(); return; }
      if (!this.panel) { this.openVehicleRadio(); return; }
    }
    if (code === K.online && !this.input.keys.has(K.cover)) { if (!this.panel || this.panel.type === 'phone' || this.panel.type === 'onlineJoin') { if (this.panel?.type === 'onlineJoin') this.closePanel(); else this.toggleOnline(); } return; }
    if (code === K.pause && this.camMode && !this.panel) { this.stopCamera(); return; }
    // F1 — «Как играть?»: вся справка и обучение живут здесь, а не поверх игры
    if (code === K.help) { if (this.panel?.type === 'help') this.closePanel(); else this.openPanel({ type: 'help' }); return; }
    if (code === K.pause) { if (this.panel) this.closePanel(); else this.openPanel({ type: 'settings' }); return; }
    if (this.panel && this.panel.type !== 'map') { if (code === K.inventory && this.panel.type === 'inventory') this.closePanel(); return; }
    if (code === 'KeyO' && this.online && !this.inVeh && !this.rideRemote) { this.toggleVoice(); return; }
    if (code === K.camera) { this.toggleFirstPerson(); return; }
    if (code === K.inventory) this.togglePanel({ type: 'inventory' });
    else if (code === K.map) this.togglePanel({ type: 'map', mode: 'waypoint' });
    else if (code === K.promo) this.togglePanel({ type: 'promo' });
  }
  togglePanel(p: Panel) { if (this.panel && this.panel.type === p.type) this.closePanel(); else this.openPanel(p); }
  openNearbyRadio() { this.openPanel({type:'radio',listenOnly:true}); }
  openVehicleRadio() {
    const v=this.inVeh;
    if (!v) { this.toast('📻 Радио доступно в машине или на домашнем компьютере'); return; }
    if (this.radioSource?.kind !== 'vehicle' || this.radioSource.vehicle !== v) { this.radio.stop(); this.radioSource={kind:'vehicle',vehicle:v}; }
    this.openPanel({type:'radio'});
  }
  private syncRadio() {
    const net=this.net;
    if(!this.online || !net?.ready || !net.radioSupported) return;
    net.requestRadios();
    const source=this.radioSource, station=this.radio.station;
    if(!source || !station || !soundCloudUrl(station.url) || !this.radio.playing){net.sendRadio({stop:true});return;}
    const radio=this.radio;
    radio.getPosition(position=>{
      if(this.net!==net || this.radioSource!==source || this.radio.station!==station || !radio.playing)return;
      const place=source.kind==='vehicle'?{kind:'vehicle',x:source.vehicle.x,z:source.vehicle.z}:source.place;
      const speaker=source.kind==='computer' && source.homeId ? this.state.homeSpeakers?.[source.homeId] : undefined;
      const outside=source.kind==='vehicle'?carRadioVolume(radio.volume,!!source.vehicle.owned?.tuning.subwoofer):speakerVolume(radio.volume,speaker);
      const inside=source.kind==='vehicle'?carRadioVolume(radio.insideVolume,!!source.vehicle.owned?.tuning.subwoofer):speakerVolume(radio.insideVolume,speaker);
      net.sendRadio({...place,url:station.url,position,outside,inside,playing:true});
    });
  }
  selectComputerRadioSource(): boolean {
    const id=this.state.location?.b, building=id===undefined ? undefined : this.L.buildings[id];
    if (!this.interior || !building) { this.toast('📻 Откройте домашний компьютер'); return false; }
    if (this.radioSource?.kind !== 'computer' || this.radioSource.place.buildingId !== id || this.radioSource.homeId !== this.homeId()) {
      this.radio.stop();
      this.radioSource={kind:'computer',homeId:this.homeId(),place:{kind:'computer',x:this.px,z:this.pz,exteriorX:building.door.x,exteriorZ:building.door.z,buildingId:building.id}};
    }
    return true;
  }
  openComputerRadio() { if (this.selectComputerRadioSource()) this.openPanel({type:'radio'}); }
  openPanel(p: Panel) {
    if (this.spectateId!=null) { this.toast('Сначала завершите наблюдение'); return; }
    if (this.courierScene || this.economyLabPaused || this.bankSync || this.onlineExitPending) return;
    if (this.offlineWalk && !['settings', 'map', 'help'].includes(p.type)) { this.toast('Во время прогулки доступны поездка, карта и настройки'); return; }
    if (this.offlineWalk) this.stopOfflineWalkCar();
    if (this.soloDetained() && p.type !== 'settings') { this.toast('Вы задержаны'); return; }
    this.beltHold = 0; this.beltTriggered = false; this.panel = p; this.input?.releaseAll(); if (this.input) this.input.enabled = false; this.input?.unlock(); this.cb.onPanel(p); this.sound.click();
  }
  closePanel() {
    if (this.panel?.type === 'trunk') {
      const uid = this.panel.uid;
      const car = this.vehicles.find(v => v.owned?.uid === uid);
      const anim = car && this.testTrunks.get(car); if (anim) anim.opening = false;
    }
    this.panel = null; this.lookOrbit = 0; if (this.input) { this.input.enabled = !this.courierScene && !this.bankSync && !this.economyLabPaused && !this.onlineExitPending; this.input.releaseAll(); } this.cb.onPanel(null);
  }
  toast(t: string) { this.cb.onToast(t); }
  // ================= ЦИКЛ =================
  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const real = (now - this.last) / 1000; this.last = now;
    this.measure(real);
    const dt = Math.min(real, 0.05);
    try { this.update(dt); } catch (e) { console.error(e); }
    const cut = this.courierScene;
    this.renderer.render(cut?.scene ?? this.scene, cut?.camera ?? this.camera);
    this.input.endFrame();
  };
  private measure(real: number) {
    this.frameAcc.push(real); this.fpsWin += real;
    if (this.fpsWin < 2) return;
    const avg = this.frameAcc.reduce((a, b) => a + b, 0) / this.frameAcc.length;
    this.fps = Math.round(1 / avg); this.frameAcc = []; this.fpsWin = 0;
    if (!this.settings.autoQuality || this.intro) return;
    if (avg > 1 / 32 && this.qualityLevel < 4) { this.qualityLevel++; this.goodWindows = 0; this.applyRenderSettings(); }
    else if (avg < 1 / 55 && this.qualityLevel > 0) { if (++this.goodWindows >= 4) { this.qualityLevel--; this.goodWindows = 0; this.applyRenderSettings(); } }
  }
  private update(dt: number) {
    // Freeze timers, movement, jobs and autosaves while reconciling; rendering continues.
    if (this.initializing || this.economyLabPaused || this.bankSync || this.onlineExitPending) return;
    // This also covers a world that entered online from solo: while the
    // authenticated session is unavailable its simulation must not advance.
    if (!this.intro && ((this.online && !this.net?.sessionReady) || (this.onlineRequired && !this.online))) { this.emitHud(dt); return; }
    this.updateScooterCharges();
    this.clearAcknowledgedCourierPayout();
    if (this.courierScene) {
      this.updateCourierCutscene(dt);
      if (this.online) this.updateNet(dt);
      this.emitHud(dt); return;
    }
    this.maybeOpenOnlineEditor();
    const s = this.state;
    this.ensureOwnedMask();
    if (!this.panel) s.playTime += dt;
    // время суток
    const timeMul = this.lying ? 12 : 1;
    if (this.online) s.gameTime = (Date.now() / 1000) % 1440; // единое время для всех игроков (1 сек = 1 игровая минута)
    else s.gameTime = (s.gameTime + dt * timeMul) % 1440;
    const detained = this.soloDetained();
    if (!detained && !this.offlineWalk) this.survival(dt);
    if (this.intro) { this.updateIntro(dt); this.updateWorldSystems(dt); this.emitHud(dt); return; }
    // Capture local vehicles before both player and NPC movement in this frame.
    const pedVehicleStarts = this.interior ? undefined : this.capturePedVehicleMotion();
    if (!this.panel && !detained && this.spectateId==null) this.handleInput(dt);
    else this.resetCourierHold();
    if (this.courierScene) return;
    if (this.spectateId!=null || (detained && this.state.soloCustody?.phase === 'jailed')) {
      this.player.root.position.set(this.px, this.py, this.pz); this.player.root.rotation.set(0, this.pa, 0); this.player.pose('idle', performance.now()/1000);
    } else this.updatePlayer(dt);
    this.player.setWet(wetClothingFlags(this.state));
    this.syncScooterScene();
    this.syncCourierVisual();
    this.updateSoloCustody(dt);
    this.enforceWorldBounds();
    this.updateWorldSystems(dt, pedVehicleStarts);
    if (!this.interior) this.updateGates(dt);
    this.updateCamera(dt);
    this.updateUnderwater();
    this.emitHud(dt);
    this.saveT += dt; if (this.saveT > 15) { this.saveT = 0; this.save(); }
  }
  private capturePedVehicleMotion(): Map<Vehicle, PedVehicleMotion> {
    const result = new Map<Vehicle, PedVehicleMotion>();
    for (const v of this.vehicles) {
      // Interpolated remote snapshots cannot establish a reliable travelled path.
      if (v.role === 'remote' || v.role === 'npcpuppet' || v === this.carriedScooter || v.owned?.scooterIndoor) continue;
      result.set(v,{x:v.x,y:v.y,z:v.z,heading:v.heading,speed:v.speed});
    }
    return result;
  }
  /** Only use a handover source while its owner is known online and outdoors. */
  private isOutdoorBeachOwner(id: number): boolean {
    const net=this.net, remote=this.remotes.get(id), peer=net?.players.get(id);
    return !!(this.online && net?.sessionReady && remote && !remote.ikey && peer?.st && !peer.st.i && performance.now()-peer.stT<3000);
  }
  /** Points of off-screen beach transitions that an outdoor peer can watch. */
  private observedDistantBeachPoints(): {x:number;z:number}[] {
    if (!this.online || this.interior || !this.peds?.peds.length) return [];
    const observers = [...this.remotes.values()].filter(r=>!r.ikey);
    if (!observers.length) return [];
    const points: {x:number;z:number}[] = [];
    for (const p of this.peds.peds) {
      const route = p.kind === 'beach' ? p.beachRoute : undefined;
      if (!route || !(p.state === 'leave' || (p.state === 'walk' && p.timer === -1) || (p.state === 'gone' && route.arrivalDelay !== undefined))) continue;
      const spots = [{x:p.x,z:p.z},{x:p.homeX,z:p.homeZ},route.exit];
      // An arrival can start far from its saved position, so test every
      // transition point rather than only the visitor's current coordinates.
      if (spots.some(q=>Math.abs(q.x-this.px)+Math.abs(q.z-this.pz) > NPC_SIMULATION_RADIUS) &&
          observers.some(r=>spots.some(q=>Math.abs(r.x-q.x)+Math.abs(r.z-q.z) <= BEACH_OBSERVER_RADIUS))) points.push(...spots);
    }
    return points;
  }
  private pedestrianVehicles(starts?: Map<Vehicle, PedVehicleMotion>): PedVehicle[] {
    if (this.interior) return [];
    // A model hidden by draw distance still exists for a pedestrian owned by
    // this client. Only exclude a driven remote car in another interior;
    // parked network snapshots remain on the street even if their owner left it.
    const indoors = new Set<Vehicle>();
    if (this.online) for (const r of this.remotes.values()) if (r.ikey && r.veh) indoors.add(r.veh);
    const beachPoints = this.observedDistantBeachPoints();
    return this.vehicles.filter(v=>{
      if (indoors.has(v) || v === this.carriedScooter || v.owned?.scooterIndoor) return false;
      // Include a long rotated body at the simulation edge and the bounded
      // distance a moving car can cover in the beach steering lookahead.
      const extent = Math.SQRT2 * ((v.spec.len + v.spec.wid) / 2 + 1);
      const motion = Number.isFinite(v.speed) && Math.abs(v.speed) > .3
        ? Math.SQRT2 * Math.min(BEACH_VEHICLE_LOOKAHEAD_DISTANCE, Math.abs(v.speed) * BEACH_VEHICLE_LOOKAHEAD_SECONDS) : 0;
      if (Math.abs(v.x-this.px)+Math.abs(v.z-this.pz) <= NPC_SIMULATION_RADIUS + extent + motion) return true;
      // Include vehicles near a remotely watched transition even if its owner
      // is elsewhere. The extra margin covers a running pedestrian's forecast.
      return beachPoints.some(q=>Math.abs(v.x-q.x)+Math.abs(v.z-q.z) <= 20 + extent + motion);
    }).map(v=>({
      x:v.x,y:v.role==='npcpuppet' ? undefined : v.y,z:v.z,height:v.spec.hei,speed:v.speed,r:v.spec.len/2,
      heading:v.heading,length:v.spec.len,width:v.spec.wid,mine:v===this.inVeh && !this.passenger,
      canHit:v.role!=='remote' && v.role!=='npcpuppet',previous:starts?.get(v),
    }));
  }
  private updateWorldSystems(dt: number, pedVehicleStarts?: Map<Vehicle, PedVehicleMotion>) {
    const inside = !!this.interior;
    this.updateHamster(Date.now());
    for (const [v, animation] of this.testTrunks) {
      if (!this.vehicles.includes(v)) { this.testTrunks.delete(v); continue; }
      const f=v.forward();
      if (animation.opening && (inside || this.inVeh || this.rideOn || this.rideRemote || !v.model.group.visible || Math.abs(v.speed)>=.3 || Math.hypot(this.px-(v.x-f.x*v.spec.len/2),this.pz-(v.z-f.z*v.spec.len/2))>=3.5)) animation.opening=false;
      animation.elapsed = stepTrunkMotion(animation.kind, animation.elapsed, animation.opening, dt);
      v.model.setExperimentalTrunkElapsed(animation.elapsed);
    }
    if (this.radioSource) {
      const source=this.radioSource;
      if (source.kind === 'vehicle' && !this.vehicles.includes(source.vehicle)) { this.radio.stop(); this.radioSource=null; }
      else {
        const place: RadioPlace=source.kind==='vehicle' ? {kind:'vehicle',x:source.vehicle.x,z:source.vehicle.z,vehicleId:String(source.vehicle.id)} : source.place;
        const listener={x:this.px,z:this.pz,buildingId:this.interior ? this.state.location?.b ?? null : null,vehicleId:this.inVeh ? String(this.inVeh.id) : null};
        const speaker=source.kind==='computer' && source.homeId ? this.state.homeSpeakers?.[source.homeId] : undefined;
        const outside=source.kind==='vehicle'?carRadioVolume(this.radio.volume,!!source.vehicle.owned?.tuning.subwoofer):speakerVolume(this.radio.volume,speaker);
        const insideVolume=source.kind==='vehicle'?carRadioVolume(this.radio.insideVolume,!!source.vehicle.owned?.tuning.subwoofer):speakerVolume(this.radio.insideVolume,speaker);
        this.radio.setOutputVolume(radioGain(place,listener,outside,insideVolume));
      }
    }
    const radioListener={x:this.px,z:this.pz,buildingId:this.interior ? this.state.location?.b ?? null : null,vehicleId:null};
    this.remoteRadios.update(radioListener,this.rideRemote?.id ?? null);
    this.radioNetTimer+=dt;
    if(this.radioNetTimer>=2){this.radioNetTimer=0;this.syncRadio();}
    this.rides?.update(dt);
    this.ads?.update();
    if (this.rideOn) this.updateRide(dt);
    // хмель выветривается, диско-свет переливается, если включён
    if (this.buzzT > 0) this.buzzT = Math.max(0, this.buzzT - dt);
    if (this.discoOn && this.interior && this.interiorKind === 'bar') this.pulseDisco();
    if (this.interiorKind === 'banya' && this.interior) {
      const t = performance.now() / 1000;
      this.interior.group.traverse(o => { if (o.userData.steam) o.position.y = 2.0 + Math.sin(t * 0.55 + o.position.x) * 0.12; });
    }
    // ИИ транспорт
    this.updateTraffic(dt);
    if (!inside) this.updateVehicleSinking(dt);
    if (!this.offlineWalk) { this.updatePolice(dt); this.updateSpeedCameras(); }
    this.updateTaxi(dt);
    this.updateService(dt);
    this.updateServices(dt);
    if (this.online && !this.interior) {
      this.invT += dt;
      if (this.invT > 15) { this.invT = 0; this.reportInventory(); }
    }
    // пешеходы
    // Стоящие машины тоже препятствия; скорость по-прежнему учитывается отдельно для наезда.
    const vehs = this.pedestrianVehicles(pedVehicleStarts);
    this.peds.update(dt, performance.now() / 1000, {
      px: this.px, pz: this.pz, py: this.py, playerVisible: !this.inVeh && !this.rideRemote && this.state.health > 0, otherPlayers: this.nearbyRemotePedestrians(),
      observers: this.online ? [...this.remotes.values()].filter(r => !r.ikey).map(r => ({x:r.x,z:r.z})) : [], inside, viewDist: this.drawDist(),
      ownerId: this.online && this.net?.sessionReady ? this.net.id ?? undefined : undefined,
      isOutdoorOwner: id => this.isOutdoorBeachOwner(id),
      beachYieldOwner: (x,z) => this.beachSuppressionOwner(x,z),
      suppress: (x, z) => this.suppressed(x, z), lightState: (n, ew) => this.lightState(n, ew),
      hitPlayer: (d, fx, fz, heavy) => { this.trafficPanic(fx, fz, 45); return this.combat.takeHit(d, fx, fz, { heavy }); },
      foePos: (id) => { const r = this.remotes.get(id); return r && r.visible && r.hp > 0 && !r.inVeh ? { x: r.x, z: r.z } : null; },
      hitFoe: (id, d, fx, fz, heavy) => this.net?.sendEvent({ e: 'hit', t: id, d: Math.round(d), k: 'fist', hx: r2(fx), hz: r2(fz), heavy }),
      obstacles: (x, z, y) => pedestrianObstacle(this.activeCol,x,z,y), vehicles: vehs,
    });
    this.updateDebris(dt);
    this.combat.updateFx(dt);
    this.updateSmoke(dt);
    this.updateMoneyFx(dt);
    this.updateAimFear(dt);
    this.updateRobbery(dt);
    this.updateJobs(dt);
    this.updateMine(dt);
    if (this.online) this.updateNet(dt);
    this.updateCampingVisuals();
    // погода вокруг камеры (в помещениях дождя нет)
    if (this.interior) this.weather.group.visible = false;
    else this.weather.update(dt, this.camera.position.x, this.camera.position.z, this.settings.effects);
    const mv = this.inVeh;
    // авто-свет: в темноте и в дождь фары включаются сами
    if (mv && !this.passenger && !mv.model.lightsOn && !mv.lightsUserOff && Math.abs(mv.speed) > 1 && this.isNight()) mv.model.setLights(true);
    // Each vehicle has its own headlight material; animate visible parked and
    // remote vehicles too rather than relying on an accidentally shared colour.
    const lightsTime=performance.now()/1000;
    for (const vehicle of this.vehicles) if (vehicle.model.group.visible) {
      if (vehicle.model.tuning.rainbow) vehicle.model.updateRainbow(lightsTime);
      if (vehicle.model.hazards) vehicle.model.updateHazard(lightsTime);
    }
    this.gpsT += dt; if (this.gpsT > 0.7) { this.gpsT = 0; this.updateGps(); }
    this.slowT += dt;
    if (this.slowT > 0.25) {
      this.slowT = 0;
      this.updateLights();
      if (!inside) this.updateChunks();
      this.updateGarages();
      this.updateKiosks();
      this.bazaarT += 0.25; if (this.bazaarT > 5) { this.bazaarT = 0; this.updateBazaar(); }
      this.updateQuest();
      this.plantT += 0.25; if (this.plantT >= 1) { this.plantT = 0; this.updatePlants(); }
    }
    // Временная прогулка не выдаёт задания и достижения обычного персонажа.
    if (!this.offlineWalk) {
      const t = this.daily();
      const s = this.state;
      if (this.inVeh && !this.passenger) t.drive += Math.abs(this.inVeh.speed) * dt / 1000;
      if (this.lastMoneySeen === 0) this.lastMoneySeen = s.money;
      else if (s.money > this.lastMoneySeen && s.money - this.lastMoneySeen < 5000) t.earn += s.money - this.lastMoneySeen;
      this.lastMoneySeen = s.money;
      this.achT += dt;
      if (this.achT > 1.5) { this.achT = 0; this.checkAch(); }
    }
    this.envT += dt; if (this.envT > 0.5) { this.envT = 0; this.updateEnvironment(); }
    this.promptT += dt; if (this.promptT > 0.12) { this.promptT = 0; this.updatePrompt(); }
    if (this.minimap) { this.miniT += dt; if (this.miniT > 0.12) { this.miniT = 0; this.drawMinimap(this.minimap); } }
    // вода: рябь текстурой + лёгкое дыхание поверхности (у воды есть настоящее дно)
    {
      const wmat = this.W.waters[0]?.material as THREE.MeshPhongMaterial | undefined;
      const wmap = wmat?.map;
      if (wmap) { wmap.offset.y -= dt * 0.022; wmap.offset.x = Math.sin(this.state.gameTime * 0.04) * 0.012; }
      const bob = Math.sin(performance.now() / 850) * 0.014;
      for (const w of this.W.waters) w.position.y = bob;
    }
    // прибой: пена накатывает и отходит — сдвиг текстуры и лёгкая пульсация прозрачности
    if (this.W.shore) {
      const mat = this.W.shore.material as THREE.MeshLambertMaterial;
      const map = mat.map;
      if (map) {
        map.offset.y = (map.offset.y + dt * 0.06) % 1;
        map.offset.x = Math.sin(this.state.gameTime * 0.02) * 0.04;
      }
      mat.opacity = 0.62 + Math.sin(this.state.gameTime * 0.45) * 0.22;
    }
  }
  // ================= ВЫЖИВАНИЕ =================
  private survival(dt: number) {
    const s = this.state; if (this.panel?.type === 'settings') return;
    const run = (this.input?.down('ShiftLeft') || this.input?.vDown('run')) ? 1.6 : 1;
    s.food = clamp(s.food - dt * 0.055, 0, 100);
    s.water = clamp(s.water - dt * 0.08 * run, 0, 100);
    const wetCost = wetClothingFlags(s) ? WET_ENERGY_MULTIPLIER : 1;
    s.energy = this.lying ? clamp(s.energy + dt * 4, 0, 100) : clamp(s.energy - dt * 0.035 * run * wetCost, 0, 100);
    if (this.lying && s.health < 100) s.health = Math.min(100, s.health + dt * 0.5);
    if (s.food <= 0 || s.water <= 0 || s.energy <= 0) s.health -= dt * 0.6;
    if (this.smokeT > 0) { this.smokeT -= dt; if (this.smokeT <= 0) this.player.setItem(this.weapon); }
    if (this.drugT > 0) {
      this.drugT -= dt; s.health = Math.max(0, s.health - dt * 0.14); s.water = Math.max(0, s.water - dt * 0.1);
      if (Math.random() < dt * 2.5) this.sound.crackle();
      const cv = this.renderer.domElement;
      if (this.drugT > 0) { const k = Math.min(1, this.drugT / 6); cv.style.filter = `hue-rotate(${Math.round((performance.now() / 8) % 360)}deg) saturate(${1 + 2 * k}) contrast(${1 + 0.15 * k})`; }
      else cv.style.filter = '';
    }
    if (this.dizzyT > 0) this.dizzyT -= dt;
    if (s.health <= 0) this.faint();
  }
  private faint() {
    const s = this.state;
    if (this.rideRemote) this.exitRemoteRide(true);
    if (this.online && this.net && this.combat.lastHitBy >= 0 && performance.now() - this.combat.lastHitT < 15000) {
      const by = this.combat.lastHitBy; this.net.sendEvent({ e: 'dead', by });
      this.net.sys(`💀 ${this.net.displayName(by)} вырубил(а) ${s.nick ?? 'вас'}`);
      this.toast(`Вас вырубил игрок ${this.net.displayName(by)}`);
    }
    this.combat.reset(); this.combat.lastHitBy = -1;
    const fee = Math.min(s.money, 500);
    s.money -= fee; s.health = 60; s.food = Math.max(s.food, 40); s.water = Math.max(s.water, 40); s.energy = Math.max(s.energy, 40); s.wanted = 0;
    if (this.inVeh) this.exitVehicle(true);
    const droppedScooter = !!this.carriedScooter && this.putDownScooter(true);
    if (this.interior) { const loc = s.location; if (loc) { this.interior.dispose(); this.peds.clearStatic(); this.interior = null; this.activeCol = this.col; this.W.root.visible = true; this.vehGroup.visible = true; this.sun.visible = true; s.location = null; } }
    const hosp = this.L.buildings.filter((b) => b.kind === 'hospital').sort((a, b) => Math.hypot(a.x - this.px, a.z - this.pz) - Math.hypot(b.x - this.px, b.z - this.pz))[0];
    this.lying = false; this.carrying = false; this.job = null;
    if (hosp) this.placeOutsideAt(hosp);
    if (droppedScooter) { this.syncScooterScene(true); this.save(); }
    this.toast(`Вы потеряли сознание и очнулись у больницы. Лечение: $${fee}`);
  }
  damagePlayer(d: number, msg?: string) {
    if (this.offlineWalk) return;
    if ((this.spectateStarting || this.spectateId!=null) && d>0) this.stopSpectate();
    this.state.health = Math.max(0, this.state.health - d);
    if (msg && Math.random() < 0.3) this.toast(msg);
  }
  // ================= ВВОД =================
  private handleInput(dt: number) {
    const I = this.input;
    if (this.camMode) {
      if (I.mouseClicked || I.pressed(K.jump) || I.vPressed('shutter')) this.takePhoto();
      if (I.pressed(K.camera)) this.switchCamera();
      const cs = this.settings.sensitivity * (this.mobile ? 0.006 : 0.0028);
      if (I.lookDX || I.lookDY) { this.camYaw -= I.lookDX * cs; this.camPitch = clamp(this.camPitch + I.lookDY * cs, -0.6, 0.9); }
      return;
    }
    if (!this.offlineWalk) this.updatePlateHold(dt);
    this.updateBeltHold(dt);
    const qHeld = I.down(K.cover) || I.vDown('qmod');
    const v = this.inVeh;
    // В прогулке остаются дорожные действия, но не оружие или снятие номеров.
    if (!this.offlineWalk && !qHeld) {
      WEAPON_ORDER.forEach((w, i) => { if (I.pressed('Digit' + (i + 1))) this.setWeapon(w); });
      if (I.vPressed('weapon')) this.cycleWeapon();
    }
    if (v && !this.passenger) {
      // передачи
      if (!v.isHeli && qHeld) {
        const manual = this.settings.transmission === 'manual';
        const map: Record<string, number> = { Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, Digit6: 6, Backquote: 6 };
        for (const k in map) if (I.pressed(k)) {
          if (manual) { v.gear = map[k]; this.sound.gear(); }
          else if (map[k] === 1) { v.autoMode = 'N'; this.sound.gear(); }
          else if (map[k] === 2) { v.autoMode = 'D'; this.sound.gear(); }
        }
        if (manual && I.pressed('Digit0')) v.gear = 0;
      }
      if (!v.isHeli) {
        if (I.vPressed('gearUp')) { if (this.settings.transmission === 'manual') v.gear = Math.min(6, v.gear + 1); else v.autoMode = 'D'; this.sound.gear(); }
        if (I.vPressed('gearDown')) { if (this.settings.transmission === 'manual') v.gear = Math.max(0, v.gear - 1); else v.autoMode = 'N'; this.sound.gear(); }
      }
      if (I.pressed(K.lights) || I.vPressed('lights')) { v.model.setLights(!v.model.lightsOn); v.lightsUserOff = !v.model.lightsOn; }
      if (I.pressed(K.horn) || I.vPressed('horn')) {
        this.sound.horn();
        this.peds.panic(v.x, v.z, 22);
      }
      if (I.pressed(K.hazard) || I.vPressed('hazard')) {
        v.model.setHazard(!v.model.hazards);
        this.toast(v.model.hazards ? 'Аварийка включена' : 'Аварийка выключена');
        this.sound.click();
      }
      if (!this.offlineWalk && (I.pressed(K.autopilot) || I.vPressed('autopilot'))) this.toggleAutopilot();
    }
    if (this.offlineWalk) {
      if (I.pressed(K.enterVehicle) || I.vPressed('enter')) this.toast('В офлайн-прогулке выйти из машины нельзя');
      const sens = this.settings.sensitivity * (this.mobile ? 0.006 : 0.0028);
      if (I.lookDX || I.lookDY) { this.camYaw -= I.lookDX * sens; this.camPitch = clamp(this.camPitch + I.lookDY * sens, -0.35, 1.3); this.lastLook = 0; }
      if (I.zoomDelta) this.camDist = clamp(this.camDist + I.zoomDelta * 0.6, 2, 14);
      this.lastLook += dt;
      return;
    }
    // F — посадка и выход, E — контекстные действия.
    if (I.pressed(K.packCamp) && !this.inVeh && !this.rideRemote) this.packCamp();
    if (I.pressed(K.enterVehicle)) { if (this.carriedScooter) this.putDownScooter(); else if (this.inVeh) this.exitVehicle(); else if (this.rideRemote) this.exitRemoteRide(); else this.tryEnterVehicle(); }
    if ((I.pressed(K.sitFurniture) || (this.furnitureSeat && I.vPressed('jump'))) && !this.inVeh && !this.rideRemote) this.toggleFurnitureSeat();
    if (I.vPressed('enter')) { if (this.carriedScooter) this.putDownScooter(); else if (this.inVeh) this.exitVehicle(); else if (this.rideRemote) this.exitRemoteRide(); else this.tryEnterVehicle(); }
    const eKey = (I.pressed(K.interact) && !(v && v.isHeli)) || I.vPressed('interact');
    if (eKey) {
      if (this.prompt?.keys.includes('E') || (I.vPressed('interact') && this.prompt?.keys.includes('F'))) {
        const p = this.prompt;
        if (p.hold) { /* handled continuously below; a tap cannot deliver */ }
        else if ((p.r || p.l) && !p.directR) {
          const label = (key: string, fallback: string) => p.text.match(new RegExp(`${key}\\s*—\\s*([^·]+)`))?.[1].trim() || fallback;
          const choices = [{ label: label('E', 'Основное действие'), run: p.act }];
          if (p.r) choices.push({ label: label('R', 'Начать смену'), run: p.r });
          if (p.l) choices.push({ label: label('L', 'Дополнительное действие'), run: p.l });
          this.openPanel({ type: 'context', choices });
        } else p.act();
      }
      else if (I.vPressed('interact') && this.inVeh) this.exitVehicle();
      else if (I.vPressed('interact') && this.rideRemote) this.exitRemoteRide();
    }
    this.updateCourierHold(dt);
    if (this.courierScene) return;
    if ((I.pressed(K.work) || I.vPressed('work')) && !this.lying) {
      if (this.prompt?.directR && this.prompt.r) this.prompt.r();
      else if (I.pressed(K.work)) this.cycleWeapon();
    }
    // Most multi-action prompts still use the E context menu; the scooter's
    // explicitly labelled R action also has a direct keyboard/touch shortcut.
    if (I.vPressed('phone')) this.togglePanel({ type: 'phone' });
    if (I.vPressed('inventory')) this.togglePanel({ type: 'inventory' });
    if (I.vPressed('map')) this.togglePanel({ type: 'map', mode: 'waypoint' });
    if (I.vPressed('settings')) this.openPanel({ type: 'settings' });
    // камера
    const sens = this.settings.sensitivity * (this.mobile ? 0.006 : 0.0028);
    if (I.lookDX || I.lookDY) { this.camYaw -= I.lookDX * sens; this.camPitch = clamp(this.camPitch + I.lookDY * sens, -0.35, 1.3); this.lastLook = 0; }
    if (I.zoomDelta) this.camDist = clamp(this.camDist + I.zoomDelta * 0.6, 2, 14);
    this.lastLook += dt;
  }
  ownedWeapons() { return WEAPON_ORDER.filter((w) => w === 'fists' || this.state.inventory[w]); }
  cycleWeapon() { const o = this.ownedWeapons(); const i = o.indexOf(this.weapon); this.setWeapon(o[(i + 1) % o.length]); }
  /** стрельба из машины: прицел ПКМ, огонь ЛКМ; рука и корпус поворачиваются к камере */
  private driveByUpdate(dt: number, v: Vehicle) {
    if (this.offlineWalk) return;
    const I = this.input; const cb = this.combat;
    if (!cb.driveBy) { cb.updateFx(0); return; }
    const panelOpen = !!this.panel;
    if (!panelOpen && I.vPressed('aim')) cb.mobileAim = !cb.mobileAim;
    cb.update(dt, { attack: !panelOpen && (I.mouseClicked || I.vPressed('attack') || I.vDown('fire')), hold: !panelOpen && (I.mouseDown || I.vDown('fire')), alt: !panelOpen && (I.rmb || I.vDown('aim')), reload: !panelOpen && (I.pressed(K.reload) || I.vPressed('reload')), moving: true, moveDir: null });
    if (this.player.item !== this.weapon) this.player.setItem(this.weapon);
    if (cb.aiming || performance.now() - cb.lastShotT < 1200) {
      const rel = clamp(angleDiff(v.heading, this.camYaw), -1.9, 1.9);
      this.player.torso.rotation.y = rel * 0.75; this.player.head.rotation.y = rel * 0.25;
      const pt = -this.camPitch * 0.9 + 0.12;
      this.player.shR.rotation.set(-1.57 - pt, 0, 0); this.player.elR.rotation.set(0, 0, 0);
    }
  }
  setWeapon(w: string) {
    if (this.offlineWalk) return;
    if (w !== 'fists' && !WEAPONS[w]) return;
    if (w !== 'fists' && !this.state.inventory[w]) { this.toast(`Нет оружия «${WEAPONS[w].name}» — купите в оружейном магазине`); return; }
    if (w === this.weapon) return;
    if (this.fishT >= 0) { this.fishT = -1; this.toast('Рыбалка прервана'); }
    this.weapon = w; this.combat.reset();
    this.player.setItem(this.inVeh && !this.passenger && w === 'fists' ? 'none' : w);
    if (w !== 'fists' && WEAPONS[w].melee) this.toast(`🔪 ${WEAPONS[w].name} · холодное оружие`);
    else if (w !== 'fists') { this.toast(`🔫 ${WEAPONS[w].name} · ${this.combat.mag}/${this.combat.reserve}`); if (!this.combat.mag && this.combat.reserve > 0) this.combat.startReload(); }
  }
  // ================= ИГРОК =================
  /** мягкая граница мира: если уйти/уехать слишком далеко в лес — возвращаем в Лос-Город */
  private enforceWorldBounds() {
    if (this.interior || this.intro || this.rideRemote || this.admFreeze || this.camMode || this.lying) return;
    const dx = this.px - 540, dz = this.pz - 540;
    if (dx * dx + dz * dz < WORLD_BOUND_R * WORLD_BOUND_R) return;
    if (this.offlineWalk) { this.resetOfflineWalk(); return; }
    const x = 516, z = 491.5; // городской спавн
    if (this.inVeh) { this.inVeh.speed = 0; this.inVeh.place(x + 3, z, Math.PI); }
    this.px = x; this.pz = z; this.py = this.col.groundAt(x, z, 5, 10); this.pvy = 0; this.fallT = 0;
    this.state.pos = { x, z, a: this.pa };
    this.toast('🌲 Вы забрались слишком далеко — вас вернули в город');
  }
  private updatePlayer(dt: number) {
    const I = this.input;
    if (this.inVeh) { this.updateDriving(dt); return; }
    const ch = this.player;
    if (this.admFreeze) { ch.root.position.set(this.px, this.py, this.pz); ch.root.rotation.set(0, this.pa, 0); ch.pose('idle', performance.now() / 1000); return; }
    if (this.rideRemote) { this.updateRideRemote(); return; }
    if (this.rideOn) { this.placeOnRide(); return; }
    if (this.camMode) {
      if (this.camMode.mode === 'selfie') this.pa = this.camYaw + Math.PI;
      ch.root.position.set(this.px, this.py, this.pz); ch.root.rotation.set(0, this.pa, 0);
      ch.pose('selfie', performance.now() / 1000); if (ch.item !== 'phone') ch.setItem('phone');
      ch.root.visible = this.camMode.mode === 'selfie';
      return;
    }
    if (this.furnitureSeat) {
      const seat = this.furnitureSeat.seat;
      this.px = seat.x; this.pz = seat.z; this.pa = seat.a; this.py = 0; this.pvy = 0; this.lastSpeed = 0;
      const pose: Pose = seat.kind === 'computer' ? 'sitpc' : 'sitbench';
      ch.root.position.set(this.px, this.py, this.pz); ch.root.rotation.set(0, this.pa, 0); ch.pose(pose, performance.now() / 1000);
      this.netPose = { p: pose, k: 0, pt: 0 }; return;
    }
    if (this.lying) {
      const bed = this.interior?.bed;
      if (bed) { ch.root.position.set(bed.x, bed.y, bed.z); ch.root.rotation.y = bed.a; }
      ch.pose('lie', 0);
      return;
    }
    if (this.fallT > 0) {
      this.fallT -= dt;
      this.px += this.pvx * dt; this.pz += this.pvz * dt; this.pvx *= 0.92; this.pvz *= 0.92;
      { const fp = { x: this.px, z: this.pz }; this.activeCol.pushCircle(fp, 0.35, this.py, 1.7, 0.45); this.px = fp.x; this.pz = fp.z; }
      this.py = Math.max(this.activeCol.groundAt(this.px, this.pz, this.py + 0.3, 0.45, 0.25), this.py - 9 * dt);
      ch.root.position.set(this.px, this.py, this.pz); ch.pose('fall', 0);
      return;
    }
    const mv = I.move();
    if (this.wallJumpT > 0) this.wallJumpT = Math.max(0, this.wallJumpT - dt);
    // Q — встать спиной к стене / выйти из укрытия (как в GTA V)
    if (I.pressed(K.cover) || I.vPressed('qmod')) {
      if (this.coverOn) this.exitCover();
      else if (!this.panel && !this.carrying && !this.crouch) this.enterCover();
    }
    if (I.pressed(K.crouch) || I.vPressed('crouch')) { this.crouch = !this.crouch; } // присед — C
    let run = (I.down('ShiftLeft') || I.vDown('run')) && !this.carrying;
    if (run && this.crouch && (I.down('ShiftLeft'))) this.crouch = false;
    if (this.crouch) run = false;
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    const rx = -fz, rz = fx;
    let dx = fx * mv.y + rx * mv.x, dz = fz * mv.y + rz * mv.x;
    const mag = Math.hypot(dx, dz);
    const depth = this.interior ? 0 : this.waterDepthAt(this.px, this.pz);
    this.waterDepthNow = depth;
    const inWater = depth >= 0.55;                 // плывём только там, где реально глубоко
    if (inWater) soakWornClothes(this.state);
    const wading = !inWater && depth > 0.08;       // по колено идём по дну
    const cb = this.combat;
    const fighting = cb.busy || cb.blocking || cb.aiming;
    const shootingBonus = slipperSpeedMultiplier(this.state.look, cb.gunOut, cb.aiming, cb.lastShotT, performance.now());
    const sp = shootingBonus * (this.crouch ? 1.5 : run && !fighting ? 6 : 2.6) * (inWater ? (run ? 0.55 : 0.85) : wading ? 0.82 : 1) * (this.carrying ? 0.8 : 1) * (cb.knockT > 0 ? 0 : cb.atk || cb.stagger > 0 ? 0.25 : cb.blocking ? 0.5 : cb.aiming ? 0.7 : 1);
    // укрытие: спина прижата к стене, A/D — вдоль стены, W — выйти вперёд
    if (this.coverOn && (this.panel || this.carrying || inWater || cb.knockT > 0 || this.crouch)) this.exitCover();
    const cover = this.coverOn ? this.findWall() : null;
    if (this.coverOn) {
      if (cover) this.coverLostT = 0;
      else { this.coverLostT += dt; if (this.coverLostT > 0.4) this.exitCover(); }
    }
    this.wall = cover ? { nx: cover.nx, nz: cover.nz } : null;
    if (cover) {
      const tanx = -cover.nz, tanz = cover.nx;
      const slide = clamp(mv.x, -1, 1) * 2.2 * dt;
      const step = { x: cover.x + cover.nx * 0.42 + tanx * slide, z: cover.z + cover.nz * 0.42 + tanz * slide };
      this.activeCol.pushCircle(step, 0.33, this.py, 1.7, 0.45);
      this.px = step.x; this.pz = step.z;
      // спиной к стене: смотрим от стены наружу
      this.pa += clamp(angleDiff(this.pa, Math.atan2(cover.nx, cover.nz)), -9 * dt, 9 * dt);
      this.walkPhase += Math.abs(slide) * 7;
      this.lastSpeed = Math.abs(slide) > 0.001 ? 2 : 0;
      this.coverSlide = Math.abs(slide) > 0.0005;
      if (mv.y > 0.55) this.exitCover();     // W — отойти от стены
    } else if (mag > 0.05) {
      dx /= Math.max(1, mag); dz /= Math.max(1, mag);
      const p = { x: this.px + dx * sp * dt, z: this.pz + dz * sp * dt };
      this.activeCol.pushCircle(p, 0.33, this.py, 1.7, 0.45);
      // столкновение с машинами
      for (const v of this.vehicles) {
        if (!this.vehGroup.visible) break;
        // A held or indoor scooter has no outdoor physics, even when its last
        // saved street coordinates are close to the player.
        if (v === this.carriedScooter || v.owned?.scooterIndoor) continue;
        const ddx = p.x - v.x, ddz = p.z - v.z; if (Math.abs(ddx) + Math.abs(ddz) > 10) continue;
        const f = Math.sin(v.heading), g = Math.cos(v.heading);
        const lf = ddx * f + ddz * g, ll = ddx * g - ddz * f;
        const hl = v.spec.len / 2 + 0.3, hw = v.spec.wid / 2 + 0.3;
        if (Math.abs(lf) < hl && Math.abs(ll) < hw && this.py < v.y + v.spec.hei) {
          const pl = hl - Math.abs(lf), pw = hw - Math.abs(ll);
          if (pl < pw) { const s = Math.sign(lf); p.x += f * s * pl; p.z += g * s * pl; } else { const s = Math.sign(ll); p.x += g * s * pw; p.z += -f * s * pw; }
        }
      }
      this.px = p.x; this.pz = p.z;
      const want = Math.atan2(dx, dz);
      if (!cb.atk && !cb.aiming && !(cb.gunOut && performance.now() - cb.lastShotT < 900)) this.pa += clamp(angleDiff(this.pa, want), -10 * dt, 10 * dt);
      this.walkPhase += dt * (run ? 11 : 6.5) * Math.min(1, mag);
    }
    // прыжок и гравитация
    const ground = this.activeCol.groundAt(this.px, this.pz, this.py, 0.45, 0.25);
    const onGround = this.py <= ground + 0.05;
    const jumpPressed = I.pressed(K.jump) || I.vPressed('jump');
    if (onGround && jumpPressed) {
      if (this.coverOn) {
        // отскок из укрытия: прыжок с шагом от стены (Пробел)
        const out = this.wall ? { x: this.wall.nx, z: this.wall.nz } : { x: Math.sin(this.pa), z: Math.cos(this.pa) };
        this.exitCover();
        const hop = { x: this.px + out.x * 1.1, z: this.pz + out.z * 1.1 };
        this.activeCol.pushCircle(hop, 0.33, this.py, 1.7, 0.45);
        this.px = hop.x; this.pz = hop.z; this.pa = Math.atan2(out.x, out.z);
        this.pvy = 5.2; this.wallJumpT = 0.45;
      } else if (this.crouch) this.crouch = false;
      else this.pvy = 5.2;
    } else if (jumpPressed && canUseWingJump(this.state.look, onGround, inWater, this.airJumps)) {
      this.airJumps++; this.pvy = 5.2;
    }
    this.pvy -= 15 * dt; this.py += this.pvy * dt;
    if (this.py <= ground) { this.py = ground; this.pvy = 0; this.airJumps = 0; }
    if (inWater) {
      const pool = !this.interior ? this.poolAt(this.px, this.pz) : null;
      // держимся у поверхности; зажатый присед (C / кнопка) уводит ко дну
      const diveKey = I.down(K.crouch) || I.down('ControlLeft') || I.vDown('crouch');
      this.diveT = clamp(this.diveT + (diveKey ? dt * 1.9 : -dt * 1.5), 0, 1);
      const surf = this.waterSurfaceAt(this.px, this.pz) - this.py - 0.16;
      const bottom = surf - Math.max(0, Math.min(depth, 3.6) - 0.5);
      const target = surf + (bottom - surf) * this.diveT + Math.sin(performance.now() / 700) * 0.02;
      this.pvy = 0; this.crouch = false;
      if (mag > 0.05) this.state.energy = Math.max(0, this.state.energy - dt * (pool ? 0.08 : 0.12) * (1 + this.diveT * 1.6) * (wetClothingFlags(this.state) ? WET_ENERGY_MULTIPLIER : 1));
      this.dip += (target - this.dip) * Math.min(1, dt * 5);
      if (!this.swimHinted && !pool && depth > 1.6) {
        this.swimHinted = true;
        this.toast('🏊 Глубоко! Зажмите C (кнопка «присед») — нырнуть ко дну');
      }
    } else if (wading) {
      // бредём по дну: ступни стоят на грунте под водой
      this.dip += (-depth - this.dip) * Math.min(1, dt * 6);
      this.diveT = 0;
    } else {
      this.dip += (0 - this.dip) * Math.min(1, dt * 7);
      if (Math.abs(this.dip) < 0.01) this.dip = 0;
      this.diveT = 0;
    }
    // бой
    const attack = (I.mouseClicked || I.vPressed('attack') || (cb.gunOut && I.vDown('fire'))) && !this.carrying;
    const alt = I.rmb || I.vDown('block');
    const reload = I.pressed(K.reload) || I.vPressed('reload');
    if (I.vPressed('aim')) cb.mobileAim = !cb.mobileAim;
    cb.update(dt, { attack, hold: (I.mouseDown || I.vDown('fire')) && !this.carrying, alt, reload, moving: mag > 0.05, moveDir: mag > 0.05 ? Math.atan2(dx, dz) : null });
    if (cb.aiming || (cb.gunOut && performance.now() - cb.lastShotT < 900)) this.pa += angleDiff(this.pa, this.camYaw) * Math.min(1, dt * 18);
    this.lastSpeed = mag > 0.05 ? sp : 0;
    let pose: Pose = mag > 0.05 ? (run ? 'run' : 'walk') : 'idle';
    if (this.carrying) pose = 'carry';
    if (inWater) pose = mag > 0.05 ? 'swim' : 'tread';
    let phase = this.walkPhase, lean = 0, move = 0;
    if (this.emote?.id === 'handshake' && performance.now() - this.emote.t0 > 2500) this.emote = null;
    if (this.emote && (mag > 0.05 || attack || inWater || this.carrying || cb.knockT > 0 || cb.stagger > 0)) this.emote = null;
    if (this.emote) { pose = this.emote.id as Pose; phase = 0; }
    const cp = this.carrying || inWater || this.emote ? null : cb.pose(mag > 0.05, this.walkPhase);
    if (cp) { pose = cp.pose; phase = cp.phase; lean = cp.lean; move = cp.move; if (move > 0) this.walkPhase += dt * 4; }
    else if (this.smokeT > 0 && mag < 0.05) pose = 'smoke';
    if (this.coverOn && this.wall) { pose = cb.aiming ? 'coveraim' : this.coverSlide ? 'coverwalk' : 'cover'; phase = this.walkPhase; lean = 0; }
    else if (this.crouch && !inWater && !this.carrying && cb.knockT <= 0 && cb.stagger <= 0) {
      if (pose === 'aim') pose = 'crouchaim'; else if (!cb.atk && !cb.blocking) { pose = mag > 0.05 ? 'crouchwalk' : 'crouch'; phase = this.walkPhase; }
    }
    ch.root.position.set(this.px, this.py + this.dip, this.pz); ch.root.rotation.set(0, this.pa, 0); ch.root.scale.setScalar(1);
    ch.pose(pose, performance.now() / 1000, phase, lean, move);
    if (this.carriedScooter) ch.carryBox.visible = false;
    if (this.fishT >= 0 && ch.item === 'rod' && !inWater && !cp && !this.carrying) {
      applyFishingVisual(ch, true);
    }
    if (this.trunkHand) {
      const hand = this.trunkHand, elapsed = (performance.now() - hand.started) / 1000;
      const v = hand.vehicle, f = v.forward();
      if (elapsed >= TRUNK_OPEN_SECONDS[hand.kind] || !this.vehicles.includes(v) || Math.abs(v.speed) >= .3 || Math.hypot(this.px - (v.x - f.x * v.spec.len / 2), this.pz - (v.z - f.z * v.spec.len / 2)) >= 2.5 || mag > .05 || inWater || this.carrying || !!cp) this.trunkHand = null;
      else {
        const reach = trunkMotionPose(hand.kind, elapsed).armReach;
        ch.shR.rotation.x = -1.5 * reach; ch.elR.rotation.x = -.5 * reach;
      }
    }
    if (this.hamsterAction && Date.now() - this.hamsterAction.start < HAMSTER_PET_MS && !inWater) {
      applyHamsterPetVisual(ch,Date.now());
    }
    this.netPose = { p: pose, k: Math.round(phase * 100) / 100, pt: Math.round(lean * 100) / 100 };
  }
  /** встать спиной к ближайшей стене (Q) */
  enterCover(): boolean {
    const w = this.findWall();
    if (!w) { this.toast('Рядом нет стены — подойдите ближе'); return false; }
    this.coverOn = true; this.coverLostT = 0; this.coverSlide = false;
    this.wall = { nx: w.nx, nz: w.nz };
    const p = { x: w.x + w.nx * 0.42, z: w.z + w.nz * 0.42 };
    this.activeCol.pushCircle(p, 0.33, this.py, 1.7, 0.45);
    this.px = p.x; this.pz = p.z;
    this.pa = Math.atan2(w.nx, w.nz);
    this.sound.click();
    return true;
  }
  exitCover() {
    if (!this.coverOn) return;
    this.coverOn = false; this.wall = null; this.coverSlide = false;
    this.sound.click();
  }
  /** ближайшая стена вокруг игрока (для укрытия Q): точка касания и внешняя нормаль */
  private findWall(): { x: number; z: number; nx: number; nz: number } | null {
    const boxes = this.activeCol.query(this.px, this.pz, 1.25);
    let best: { x: number; z: number; nx: number; nz: number } | null = null; let bestD = 1.6;
    for (const b of boxes) {
      if (b.y1 < 0.7 || b.y0 > 1.2) continue;                 // только стенки, а не бордюры и потолки
      const cx = clamp(this.px, b.x0, b.x1), cz = clamp(this.pz, b.z0, b.z1);
      const dx = this.px - cx, dz = this.pz - cz, d = Math.hypot(dx, dz);
      if (d > bestD) continue;
      if (d < 0.02) continue;                                  // стоим внутри — не прижимаемся
      bestD = d; best = { x: cx, z: cz, nx: dx / d, nz: dz / d };
    }
    return best;
  }
  addWanted(n: number, why: string) {
    if (n > 0) this.daily().crime += 1;
    const before = this.state.wanted;
    this.state.wanted = clamp(this.state.wanted + n, 0, 3);
    if (this.state.wanted > before) this.toast(`Розыск: ${'★'.repeat(this.state.wanted)} — ${why}`);
    this.noPoliceT = 0;
  }
  policeNear(r: number) { return this.vehicles.some((v) => v.role === 'police' && Math.hypot(v.x - this.px, v.z - this.pz) < r); }
  // ================= ТРАНСПОРТ: посадка =================
  private tryEnterVehicle() {
    if (this.camMode) this.stopCamera();
    if (this.carrying) { this.toast('Сначала погрузите деталь'); return; }
    let best: Vehicle | null = null, bd = 4.2;
    for (const v of this.vehicles) { if (this.interior && (!v.isScooter || !v.owned || v.model.group.parent !== this.scene || !this.sameScooterLocation(v.owned.scooterIndoor?.location,this.state.location))) continue; if (v.role === 'npcpuppet' || (v.role === 'remote' && !this.remoteOwnerOf(v))) continue; if (!v.model.group.visible) continue; const d = Math.hypot(v.x - this.px, v.z - this.pz) - v.spec.len * 0.3; const maxSp = v.role === 'traffic' || v.role === 'police' ? 9 : 4; if (d < bd && Math.abs(v.speed) < maxSp) { bd = d; best = v; } }
    if (!best) return;
    const v = best;
    if (this.taxi && v === this.taxi.v) {
      if (this.taxi.stage === 'waiting' || this.taxi.stage === 'coming') { this.taxi.stage = 'waiting'; v.ai!.mode = 'idle'; v.speed = 0; this.seat(v, true); this.openPanel({ type: 'map', mode: 'taxi' }); this.toast('Выберите на карте, куда ехать'); }
      return;
    }
    if (this.service?.v === v) { this.toast('Машина службы занята вызовом'); return; }
    if (v.role === 'remote') { const lst = this.remoteListingOf(v); if (lst) { this.toast('Это машина на продажу — нажмите E, чтобы купить'); return; } const r = this.remoteOwnerOf(v); if (r) this.startRide(r); return; }
    if (!canDrive(this.state.documents, v.spec.body)) { this.toast('Нужна водительская лицензия — получите её в мэрии. Без неё можно ездить только на электросамокате'); return; }
    if (v.owned && this.listingOfUid(v.owned.uid)) { this.toast('Машина выставлена на продажу. Снимите объявление (E)'); return; }
    if (v.role === 'rental') {
      const rate=this.state.courier?.wearing ? COURIER_SCOOTER_RATE : SCOOTER_RATE;
      if (this.state.money < rate) { this.toast(`Аренда самоката: $${rate}/мин — недостаточно денег`); return; }
      this.state.money -= rate; this.rental = { v, t: 0, paid: rate, rate, minutes: 1 };
      this.toast(`🛴 Аренда началась: $${rate} в минуту${rate===COURIER_SCOOTER_RATE ? ' (тариф курьера)' : ''}. X — трюк, F — завершить`);
    }
    if (v.role === 'deco') { this.toast(v.spec.body === 'semi' ? 'Фура заперта — используется для погрузки' : 'Машина заперта — это товар продавца'); return; }
    if (v.role === 'aicombine') { this.toast('Комбайн занят работой'); return; }
    if (v.role === 'job' && v.spec.body === 'combine') { this.startCombineJob(); }
    if (v.role === 'traffic' || v.role === 'police') {
      if (v.role === 'police') this.addWanted(2, 'Угон полицейской машины'); else if (this.policeWitness(60)) this.addWanted(1, 'Угон автомобиля');
      v.ai = null; v.role = 'traffic'; v.sirens = false; v.speed = 0;
      if (v.dummy) { // водитель выброшен из машины
        const look=v.dummyCharacter?.look;
        v.removeDummy();
        const ped = this.peds.peds.find((p) => p.kind === 'city' && p.state !== 'gone' && p.state !== 'down' && Math.hypot(p.x - this.px, p.z - this.pz) > 25) ?? this.peds.peds.find((p) => p.kind === 'city');
        if (ped) { if (look) ped.char.setLook(look); const f = v.forward(); ped.x = v.x + f.z * (v.spec.wid / 2 + 0.9); ped.z = v.z - f.x * (v.spec.wid / 2 + 0.9); ped.state = ped.brave ? 'fight' : 'flee'; ped.timer = 8; ped.foe = undefined; ped.attackCd = 1; }
        this.toast('🚗 Вы угнали машину!');
      }
    }
    if (v.role === 'parked') {
      v.role = 'traffic';
      if (Math.random() < 0.35) { this.toast('🚨 Сработала сигнализация!'); this.sound.sirenSound(false); this.peds.panic(v.x, v.z, 20); if (this.policeNear(150)) this.addWanted(1, 'Угон автомобиля'); }
      else this.toast('🚗 Вы вскрыли машину');
    }
    if (this.scooterCharges?.delete(v)) this.toast('Зарядка самоката прервана');
    this.seat(v, false);
  }
  private seat(v: Vehicle, passenger: boolean) {
    this.inVeh = v; this.passenger = passenger; this.lying = false; this.seatbelt = false; this.beltHold = 0; this.beltTriggered = false;
    const s = passenger ? v.model.passenger : v.model.driver;
    v.model.body.add(this.player.root);
    this.player.root.position.set(s.x, s.y, s.z); this.player.root.rotation.set(0, 0, 0); this.player.root.scale.setScalar(s.scale);
    this.player.setItem('none');
    if (!passenger) { v.hasDriver = true; if (v.role === 'deco' || v.role === 'traffic') { /* угнанная */ } }
    // один раз подсказываем про гидравлику
    if (!passenger && v.canHydro && !this.hydroTipped) {
      this.hydroTipped = true;
      this.toast('🛠 Гидравлика: PageUp / PageDown — высота, U — прыжок кузова');
    }
    if (v.isHeli) v.y = Math.max(v.y, this.col.groundAt(v.x, v.z, v.y + 0.5, 1, 1.5));
    this.camDist = Math.max(5, v.spec.len * 1.1 + 2.5);
    this.sound.ensure(); this.sound.door();
    if (v.owned) this.state.lastCar = v.owned.uid;
    if (!passenger) this.questEvent('vehicle');
    this.emote = null;
  }
  // ================= ГИДРАВЛИКА =================
  /** почему гидравлика не работает — говорим по делу, а не «её нет» */
  private hydroDenied(v: Vehicle) {
    if (!v.hydroCapable) this.toast('🛠 На этот кузов гидравлику не ставят — только легковые и внедорожники');
    else if (!v.owned) this.toast('🛠 Гидравлика ставится только на свою машину');
    else this.toast('🛠 Комплекта нет — купить в автомагазине ($' + HYDRO_PRICE.toLocaleString('ru') + ')');
  }
  /** покупка и установка комплекта гидравлики в автомагазине */
  installHydro() {
    const v = this.svcCar();
    if (!v) { this.toast('🔧 Подъедьте к автомагазину на своей машине'); return; }
    if (!v.owned) { this.toast('🔧 Гидравлику ставят только на свою машину'); return; }
    if (!v.hydroCapable) { this.toast('🔧 На этот кузов комплект не встаёт: нужны легковая или внедорожник'); return; }
    if (v.owned.hydro) { this.toast('🔧 Комплект уже стоит на этой машине'); return; }
    if (!this.pay(HYDRO_PRICE)) return;
    v.owned.hydro = true;
    v.hydroTarget = 0; v.hydro = 0;
    this.toast('🛠 Гидравлика установлена: PageUp/PageDown — высота, U — прыжок кузова');
    this.hydroTipped = true;
    this.sound.gear(); this.save();
  }
  private hydroHint() {
    const v = this.inVeh; if (!v) return;
    const pct = Math.round(v.hydroTarget * 100);
    this.toast(v.hydroTarget <= 0 ? '🛠 Подвеска опущена (U — прыжок)' : v.hydroTarget >= 1 ? '🛠 Подвеска поднята до упора' : `🛠 Подвеска поднята на ${pct}%`);
  }
  /** поднять подвеску на шаг (из HUD и с телефона) */
  hydroUp() {
    const v = this.inVeh; if (!v) return;
    if (!v.canHydro) { this.hydroDenied(v); return; }
    v.hydroStep(1); this.hydroHint(); this.sound.click();
  }
  /** опустить подвеску на шаг */
  hydroDown() {
    const v = this.inVeh; if (!v) return;
    if (!v.canHydro) { this.hydroDenied(v); return; }
    v.hydroStep(-1); this.hydroHint(); this.sound.click();
  }
  /** прыжок кузова на пружинах */
  hydroJump() {
    const v = this.inVeh; if (!v) return;
    if (!v.canHydro) { this.hydroDenied(v); return; }
    v.hydroJump(); this.sound.gear();
  }
  /** кнопка «дрифт» на телефоне: ручник держится сам, руль острее */
  toggleDrift() {
    this.driftAssist = !this.driftAssist;
    this.toast(this.driftAssist ? '↯ Дрифт включён — газ + руль' : 'Дрифт выключен');
    this.sound.click();
  }
  exitVehicle(force = false) {
    if (this.offlineWalk) { if (!force) this.toast('В офлайн-прогулке выйти из машины нельзя'); return; }
    if (!force && this.soloDetained()) { this.toast('Вы задержаны'); return; }
    this.cruise = 0;
    this.driftAssist = false;
    // музыка не глохнет при выходе из машины: радио играет и пешком (U)
    const v = this.inVeh; if (!v) return;
    const saveParked = !force && !this.passenger && !!v.owned && this.state.vehicles.includes(v.owned);
    if (!force) {
      if (v.isHeli && !heliLanded(v, this.col)) { this.toast('Сначала посадите вертолёт'); return; }
      if (Math.abs(v.speed) > 3 && !this.passenger) { this.toast('Остановитесь, чтобы выйти'); return; }
      if (this.passenger && this.taxi && this.taxi.v === v && this.taxi.stage === 'riding') { this.toast('Такси ещё в пути. Отмените заказ в телефоне, чтобы выйти'); return; }
    }
    if (this.autopilot) this.setAutopilot(false);
    this.scene.add(this.player.root); this.player.root.scale.setScalar(1);
    const f = v.forward(); const lx = f.z, lz = -f.x; // левая сторона (+x локально)
    const side = this.passenger ? -1 : 1;
    const cands = [[side, 0], [-side, 0], [0, -1], [0, 1]];
    let placed = false;
    for (const [sx, sz] of cands) {
      const ox = v.x + lx * sx * (v.spec.wid / 2 + 0.8) - f.x * sz * -(v.spec.len / 2 + 1) * (sz ? 1 : 0);
      const oz = v.z + lz * sx * (v.spec.wid / 2 + 0.8) - f.z * sz * -(v.spec.len / 2 + 1) * (sz ? 1 : 0);
      if (!this.activeCol.solidAt(ox, v.y + 1, oz)) { this.px = ox; this.pz = oz; placed = true; break; }
    }
    if (!placed) { this.px = v.x; this.pz = v.z; }
    this.py = this.activeCol.groundAt(this.px, this.pz, v.y + 2, 3); this.pa = v.heading;
    if (this.interior && v.isScooter && v.owned && this.state.location) v.owned.scooterIndoor={location:{...this.state.location},x:v.x,z:v.z,a:v.heading,y:v.y};
    if (!this.passenger) { v.hasDriver = false; v.speed = 0; v.wheelie = 0; v.lean = 0; if (v.isHeli) v.vy = 0; }
    if (this.rental && this.rental.v === v) { const m = this.rental.minutes; this.toast(`🛴 Аренда завершена: ${m} мин · $${this.rental.paid}`); this.rental = null; }
    if (this.taxi && this.taxi.v === v && this.passenger) {
      if (this.taxi.stage === 'arrived' || this.taxi.stage === 'waiting') { this.taxi.stage = 'leaving'; this.taxi.t = 0; v.ai = new AIDriver(); this.setWanderRoute(v, v.ai); }
    }
    if (v.role === 'job' && this.job?.type === 'combine') { this.toast(`Смена на комбайне окончена. Заработано: $${this.job.earned}`); this.job = null; }
    this.inVeh = null; this.passenger = false; this.seatbelt = false; this.beltHold = 0; this.beltTriggered = false;
    this.headlight.intensity = 0; this.neonLight.intensity = 0;
    this.sound.engine(false, 0, 0, false); this.sound.heliSound(false, 0);
    this.player.setItem(this.weapon);
    this.sound.door();
    // Queue the parked position promptly, rather than waiting for the periodic
    // save. Online visibility still requires a server acknowledgement.
    if (saveParked) { try { this.save(); } catch { /* normal autosave will retry */ } }
  }
  // ================= ВОЖДЕНИЕ =================
  private updateDriving(dt: number) {
    const v = this.inVeh!; const I = this.input;
    if (this.admFreeze) { v.speed = 0; this.player.root.position.copy(v.model.body.position); return; }
    this.wall = null; this.coverOn = false;
    if (this.passenger) {
      this.px = v.x; this.pz = v.z; this.py = v.y;
      this.player.pose('passenger', 0);
      if (!this.soloDetained()) this.driveByUpdate(dt, v);
      if (v.isHeli) return;
      return;
    }
    const previous = {x:v.x,z:v.z,y:v.y,heading:v.heading};
    const mv = I.move();
    let throttle = Math.max(0, Math.max(mv.y, I.vDown('gas') ? 1 : 0, I.down(K.forward) || I.down('ArrowUp') ? 1 : 0));
    const brake = Math.max(0, Math.max(-mv.y, I.vDown('brake') ? 1 : 0));
    // круиз-контроль: J или кнопка в спидометре — держим скорость сами
    if ((I.pressed(K.cruise) || I.vPressed('cruise')) && !v.isHeli && !v.isScooter) {
      this.cruise = this.cruise > 0 ? 0 : Math.max(4.5, Math.abs(v.speed));
      this.toast(this.cruise > 0 ? `Круиз-контроль: ${Math.round(this.cruise * 3.6)} км/ч` : 'Круиз-контроль выключен');
      this.sound.gear();
    }
    if (this.cruise > 0) {
      if (brake > 0.12) { this.cruise = 0; this.toast('Круиз-контроль снят тормозом'); }
      else if (throttle < 0.05) {
        throttle = clamp((this.cruise - v.speed) * 0.9, 0, 1);
      } else if (v.speed > this.cruise + 1.5) this.cruise = 0;
    }
    const steer = clamp(mv.x + (I.vDown('steerR') ? 1 : 0) - (I.vDown('steerL') ? 1 : 0), -1, 1);
    let up = 0;
    if (v.isHeli) { if (I.down(K.heliUp) || I.vDown('up')) up += 1; if (I.down(K.heliDown) || I.vDown('down')) up -= 1; }
    const wheelie = (I.down(K.wheelie) || I.vDown('wheelie')) && v.canStunt;
    let res: DriveResult = { impact: 0, nx: 0, nz: 0 };
    if (this.autopilot && v.ai) {
      if (brake > 0.5 || Math.abs(steer) > 0.5 || I.down(K.handbrake) || I.vDown('handbrake')) { this.setAutopilot(false); this.toast('Автопилот отключён'); }
      else {
        const speedLimit = damagedSpeedLimit(v);
        v.speed = clamp(v.speed, -speedLimit, speedLimit);
        v.ai.step(v, dt, this.aiCtx(), speedLimit);
        const p = { x: v.x, z: v.z }; const h = this.col.pushCircle(p, v.spec.wid * 0.55, v.y, 1.6, 0.55); if (h) { v.x = p.x; v.z = p.z; v.speed *= 0.5; }
        v.y += (this.col.groundAt(v.x, v.z, v.y, 0.6, 0.5) - v.y) * Math.min(1, dt * 10);
        v.model.animate(v.speed * dt, v.steer * 0.5); v.mileage += Math.abs(v.speed * dt);
        v.gear = v.speed < 0.5 ? 1 : Math.min(6, 1 + Math.floor(v.speed / (v.spec.maxSpeed / 6)));
      }
    }
    // гидравлика: PageUp/PageDown — высота подвески, Y — прыжок кузова (U занят музыкой)
    if (v.canHydro) {
      if (I.pressed(K.hydroJump) || I.vPressed('hydroJump')) { v.hydroJump(); this.sound.gear(); }
      if (I.pressed('PageUp') || I.vPressed('hydroUp')) this.hydroUp();
      if (I.pressed('PageDown') || I.vPressed('hydroDown')) this.hydroDown();
    }
    v.updateHydro(dt);
    const hbKey = I.down(K.handbrake) || I.vDown('handbrake');
    const assistHb = this.driftAssist && Math.abs(v.speed) > 8 && Math.abs(steer) > 0.15;
    const buzzWobble = this.buzzT > 0 ? Math.sin(performance.now() / 260) * 0.05 * Math.min(1, this.buzzT / 20) : 0;
    const steerIn = clamp((this.driftAssist ? steer * 1.25 : steer) + buzzWobble, -1, 1);
    if (!this.autopilot) res = playerDrive(v, { throttle, brake, steer: steerIn, handbrake: hbKey || assistHb, wheelie, up }, dt, this.interior ? this.activeCol : this.col, this.settings.transmission === 'manual', (x, z) => this.isWater(x, z));
    if (v.isHeli) v.hasDriver = true;
    v.sync();
    // столкновения
    if (res.impact > 6) this.crash(v, res.impact);
    if (Math.abs(v.slip) > 0.25 && Math.abs(v.speed) > 6) { this.tireSmokeT -= dt; if (this.tireSmokeT <= 0) { this.tireSmokeT = 0.04; this.spawnSmoke(v); } }
    // сломанная машина дымит из-под капота, но продолжает ехать
    if (!v.unbreakable && v.condition < 0.45) { this.engineSmokeT -= dt; if (this.engineSmokeT <= 0) { this.engineSmokeT = 0.05 + v.condition * 0.3; this.spawnEngineSmoke(v); } }
    if (res.flip && this.inVeh === v) {
      this.sound.crash(10);
      if (!v.unbreakable) { this.spawnDebris(v); v.condition = Math.max(0, v.condition - 0.04); }
      const sp = Math.max(5, Math.abs(v.speed)); v.speed *= 0.3;
      this.exitVehicle(true); this.pvx = Math.sin(v.heading) * sp * 0.5; this.pvz = Math.cos(v.heading) * sp * 0.5; this.fallT = 1.8;
      this.damagePlayer(8);
      this.toast(v.isRide ? '💥 Мотоцикл перевернулся — вы упали!' : '💥 Трюк сорвался — вы вылетели из машины!');
    } else if (res.stunt) {
      // трюки больше не приносят денег — только отметка в HUD
      this.toast(`${res.stunt.kind === 'Дрифт' ? '💨' : '🏍'} ${res.stunt.kind}: ${res.stunt.t.toFixed(1)} с · ${Math.round(res.stunt.dist)} м`);
    }
    if (!this.interior) this.vehicleCollisions(v, dt, previous);
    v.sync();
    this.px = v.x; this.pz = v.z; this.py = v.y; this.pa = v.heading;
    if (this.job?.type === 'combine' && v.role === 'job') this.harvest(v);
    // поза
    this.player.pose(seatPose(v.model.driver, 0), 0, 0, v.isRide ? v.lean : -v.steer);
    if (this.rental && this.rental.v === v) {
      this.rental.t += dt;
      if (this.rental.t >= 60) { const rental=this.rental; rental.t -= 60; if (this.state.money < rental.rate) { this.toast('Недостаточно денег — аренда завершена'); this.exitVehicle(true); return; } this.state.money -= rental.rate; rental.paid += rental.rate; rental.minutes++; }
    }
    this.driveByUpdate(dt, v);
    // фары
    const lights = v.model.lightsOn;
    if (lights) {
      const f = v.forward();
      this.headlight.position.set(v.x + f.x * v.spec.len * 0.5, v.y + 0.9, v.z + f.z * v.spec.len * 0.5);
      this.headlight.target.position.set(v.x + f.x * 20, v.y, v.z + f.z * 20);
      this.headlight.color.set(v.model.headlightColor()); this.headlight.intensity = 30;
    } else this.headlight.intensity = 0;
    if (v.model.tuning.neon) { this.neonLight.color.set(v.model.tuning.neon); this.neonLight.position.set(v.x, v.y + 0.2, v.z); this.neonLight.intensity = this.isNight() ? 3 : 1; } else this.neonLight.intensity = 0;
    // звук
    if (v.isHeli) this.sound.heliSound(true, v.rotorSpeed); else { this.sound.engine(true, v.rpm, v.throttle, !!v.spec.ev); this.updateExhaust(dt, v, throttle); }
    if (this.interior && v.isScooter && v.owned && this.state.location) {
      v.owned.scooterIndoor={location:{...this.state.location},x:v.x,z:v.z,a:v.heading,y:v.y};
      if (Math.abs(v.speed)>.7 && Date.now()>this.indoorScooterWarningAt && this.peds.peds.some(p=>p.kind==='static' && Math.hypot(p.x-v.x,p.z-v.z)<6)) {
        this.indoorScooterWarningAt=Date.now()+15000; this.toast('🗣 «Пожалуйста, не катайтесь здесь на самокате!»');
      }
    }
    if (v.owned) { v.owned.mileage = Math.round(v.mileage); v.owned.fuel = v.fuel; v.owned.condition = v.condition; }
    if (v.fuel <= 0 && Math.random() < 0.005) this.toast('Бак пуст — заправьтесь на АЗС');
  }
  private crash(v: Vehicle, impact: number) {
    this.sound.crash(impact);
    // промо-машина «Лос-X» неубиваемая: состояние всегда 100%, детали не отлетают
    const armored = v.unbreakable;
    if (!armored) v.condition = Math.max(0, v.condition - impact * 0.0042);   // машины крепкие: до капиталки хватает на несколько аварий
    const n = armored ? 0 : impact > 28 ? 3 : impact > 20 ? 2 : impact > 13 ? 1 : 0;   // детали отлетают только от сильного удара
    for (let i = 0; i < n; i++) this.spawnDebris(v);
    if (!armored && impact > 30 && Math.random() < 0.4) this.spawnDebris(v, true);
    if (v.isRide && impact > 9 && v === this.inVeh) { // вылет с мотоцикла
      const sp = Math.max(6, impact);
      this.exitVehicle(true);
      this.pvx = Math.sin(v.heading) * sp * 0.6; this.pvz = Math.cos(v.heading) * sp * 0.6; this.fallT = 1.8;
      this.damagePlayer(impact * 1.5); this.toast('Вы вылетели с мотоцикла!');
    } else if (v === this.inVeh) this.damagePlayer(impact * (this.seatbelt ? 0.15 : 0.3));
    // авария не даёт розыск: виноват может быть NPC/полиция, поэтому wanted здесь не меняем
    if (v.owned) v.owned.missing = v.model.missingParts();
  }
  spawnDebris(v: Vehicle, wheel = false) {
    const d = wheel ? v.model.detachWheel() : v.model.detach();
    if (!d) return;
    const local = d.local.clone();
    const wp = local.applyMatrix4(v.model.group.matrixWorld);
    d.mesh.position.copy(wp); d.mesh.rotation.y = v.heading;
    this.scene.add(d.mesh);
    const f = v.forward();
    this.debris.push({ obj: d.mesh, vx: f.x * v.speed * 0.6 + (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, vz: f.z * v.speed * 0.6 + (Math.random() - 0.5) * 3, wx: (Math.random() - 0.5) * 8, wz: (Math.random() - 0.5) * 8, rest: false });
    while (this.debris.length > 70) { const o = this.debris.shift()!; this.scene.remove(o.obj); o.obj.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh && m.geometry !== T.box) m.geometry.dispose(); }); }
    if (v.owned) v.owned.missing = v.model.missingParts();
  }
  private updateDebris(dt: number) {
    for (const d of this.debris) {
      if (d.rest) continue;
      d.vy -= 15 * dt;
      d.obj.position.x += d.vx * dt; d.obj.position.y += d.vy * dt; d.obj.position.z += d.vz * dt;
      d.obj.rotation.x += d.wx * dt; d.obj.rotation.z += d.wz * dt;
      const g = this.col.groundAt(d.obj.position.x, d.obj.position.z, d.obj.position.y, 0.3, 0.1) + 0.06;
      if (d.obj.position.y < g) {
        d.obj.position.y = g; d.vy = -d.vy * 0.3; d.vx *= 0.6; d.vz *= 0.6; d.wx *= 0.5; d.wz *= 0.5;
        if (Math.abs(d.vy) < 0.6 && Math.hypot(d.vx, d.vz) < 0.4) { d.rest = true; d.obj.rotation.x = Math.round(d.obj.rotation.x / Math.PI) * Math.PI; d.obj.rotation.z = Math.round(d.obj.rotation.z / Math.PI) * Math.PI; }
      }
    }
  }
  private vehicleCollisions(v: Vehicle, dt: number, previous?: {x:number;z:number;y:number;heading:number}) {
    if(previous) {
      const end={x:v.x,z:v.z,y:v.y,heading:v.heading};
      let first=1;
      for(const o of this.vehicles) {
        // Remote/puppet positions are interpolated and not authoritative;
        // do not treat this new local sweep as an online impact protocol.
        if(o===v || o.role==='remote' || o.role==='npcpuppet' || !o.model.group.visible)continue;
        const t=vehicleSweepContact({...previous,len:v.spec.len,wid:v.spec.wid,hei:v.spec.hei},end,
          {x:o.x,z:o.z,y:o.y,heading:o.heading,len:o.spec.len,wid:o.spec.wid,hei:o.spec.hei});
        if(t!==null && t<first)first=t;
      }
      if(first<1) {
        v.x=previous.x+(end.x-previous.x)*first;v.z=previous.z+(end.z-previous.z)*first;v.y=previous.y+(end.y-previous.y)*first;
        const angle=end.heading-previous.heading;
        v.heading=previous.heading+Math.atan2(Math.sin(angle),Math.cos(angle))*first;
      }
    }
    for (const o of this.vehicles) {
      // Network copies, including offline parked snapshots, are visual and
      // interpolated. Never move or damage them as if this client owned them.
      if (o === v || o.role === 'remote' || o.role === 'npcpuppet' || o === this.carriedScooter || o.owned?.scooterIndoor || !o.model.group.visible) continue;
      const dx = o.x - v.x, dz = o.z - v.z;
      const reach=Math.hypot(v.spec.len,v.spec.wid)/2+Math.hypot(o.spec.len,o.spec.wid)/2;
      if (Math.hypot(dx,dz)>reach) continue;
      if (v.y >= o.y+o.spec.hei || o.y >= v.y+v.spec.hei) continue;
      // Exact nearest points of the two horizontal centre-line segments, not
      // just three samples per car (which miss the middle of long bodies).
      const f1 = v.forward(), f2 = o.forward();
      const contact=vehicleAxisContact({x:v.x,z:v.z,fx:f1.x,fz:f1.z,len:v.spec.len,wid:v.spec.wid},
        {x:o.x,z:o.z,fx:f2.x,fz:f2.z,len:o.spec.len,wid:o.spec.wid});
      const best=contact.distance,bx=contact.dx,bz=contact.dz;
      const minD = (v.spec.wid + o.spec.wid) / 2 * 0.95;
      if (best >= minD) continue;
      // Perfectly overlapping samples have no normal. Use the centre offset,
      // then relative motion, then the vehicle's forward axis so the cars
      // separate instead of remaining stuck with a zero push vector.
      let nx: number, nz: number;
      if (best > 1e-6) { nx=bx/best; nz=bz/best; }
      else {
        let fx=dx, fz=dz, length=Math.hypot(fx,fz);
        if (length<1e-6) { fx=f1.x*v.speed-f2.x*o.speed; fz=f1.z*v.speed-f2.z*o.speed; length=Math.hypot(fx,fz); }
        if (length<1e-6) { fx=f1.x; fz=f1.z; length=Math.hypot(fx,fz)||1; }
        nx=fx/length; nz=fz/length;
      }
      const push = minD - best;
      const movable = o.role === 'traffic' || o.role === 'police' || o.role === 'taxi' || o.role === 'service';
      if (movable) { v.x -= nx * push * 0.5; v.z -= nz * push * 0.5; o.x += nx * push * 0.5; o.z += nz * push * 0.5; }
      else { v.x -= nx * push; v.z -= nz * push; o.x += nx * push * 0.15; o.z += nz * push * 0.15; }
      o.sync();
      // A separating overlap still needs positional correction, but must not
      // cause a fresh crash, damage or wanted stars while driving away.
      const rel = Math.max(0, (f1.x * v.speed - f2.x * o.speed) * nx + (f1.z * v.speed - f2.z * o.speed) * nz);
      if (rel > 3) {
        v.speed *= 0.4; o.speed *= 0.3;
        if (o.role === 'traffic' && o.ai && o !== this.inVeh) {
          // После удара игроком водитель пытается выехать, не исчезая.
          o.shock = 0; o.ai.panic(v.x, v.z, 5);
          this.setWanderRoute(o,o.ai);
        } else o.shock = 3;
        if (rel > 8) {
          this.crash(v, rel);
          if (!o.unbreakable) o.condition = Math.max(0, o.condition - rel * 0.0032);
          if (!o.unbreakable && rel > 12) this.spawnDebris(o);
        }
        if (o.role === 'police' || o.spec.service === 'police' || o.spec.service === 'ambulance') this.addWanted(1, 'Столкновение со служебным автомобилем');
      }
    }
    void dt;
  }
  // ================= АВТОПИЛОТ =================
  private toggleAutopilot() {
    const v = this.inVeh; if (!v) return;
    if (!v.spec.autopilot) { this.toast('Автопилот есть только у электромобилей (Электра, Лунь, Тайфун)'); return; }
    if (this.autopilot) { this.setAutopilot(false); this.toast('Автопилот выключен'); return; }
    if (!this.destination) { this.openPanel({ type: 'map', mode: 'autopilot' }); this.toast('Выберите точку назначения на карте'); return; }
    this.startAutopilot();
  }
  private routeFor(v: Vehicle, dest: { x: number; z: number }) {
    const L = this.L;
    const cur = nearestRoadPoint(L, v.x, v.z);
    const ce = L.edges[cur.e];
    if (!ce) return null;
    const A = L.nodes[ce.a], B = L.nodes[ce.b];
    const f = v.forward();
    const toB = (B.x - A.x) * f.x + (B.z - A.z) * f.z;
    const ahead = toB >= 0 ? ce.b : ce.a, behind = toB >= 0 ? ce.a : ce.b;
    const dr = nearestRoadPoint(L, dest.x, dest.z);
    const de = L.edges[dr.e];
    if (!de) return null;
    const ai = new AIDriver();
    // A destination ahead on the same segment does not require driving to the
    // intersection and then doubling back on the opposite lane.
    const towardAhead = toB >= 0 ? dr.t >= cur.t : dr.t <= cur.t;
    if (cur.e === dr.e && towardAhead) {
      const N=L.nodes[behind], M=L.nodes[ahead], dx=M.x-N.x, dz=M.z-N.z, len=Math.hypot(dx,dz);
      const off=laneOff(de.kind);
      ai.route=[behind,ahead]; ai.k=0; ai.mode='route'; ai.arrived=false;
      ai.final={x:dr.x-dz/len*off,z:dr.z+dx/len*off};
      return ai;
    }
    let bestRoute: number[] | null = null; let bestEnd = 0; let bestDistance = Infinity;
    for (const end of [de.a, de.b]) {
      if (!ai.setRoute(L, ahead, end, null)) continue;
      // Fewer road nodes do not necessarily mean a shorter journey: roads
      // vary in length and the destination can be near either end of its edge.
      let distance = Math.hypot(L.nodes[end].x-dr.x,L.nodes[end].z-dr.z);
      for (let i=1;i<ai.route.length;i++) {
        const a=L.nodes[ai.route[i-1]], b=L.nodes[ai.route[i]];
        distance += Math.hypot(b.x-a.x,b.z-a.z);
      }
      if (distance < bestDistance) { bestRoute = [...ai.route]; bestEnd = end; bestDistance = distance; }
    }
    if (!bestRoute) return null;
    const other = bestEnd === de.a ? de.b : de.a;
    const E = L.nodes[bestEnd], O = L.nodes[other];
    const dx = O.x - E.x, dz = O.z - E.z, l = Math.hypot(dx, dz) || 1;
    const off = laneOff(de.kind);
    const final = { x: dr.x + (-dz / l) * off, z: dr.z + (dx / l) * off };
    // Include the destination edge so the driver approaches the point along
    // the lane instead of reaching an endpoint and then turning across it.
    ai.route = [behind, ...bestRoute, other]; ai.k = 0; ai.mode = 'route'; ai.final = final; ai.arrived = false;
    if (ai.route.length >= 2 && ai.route[0] === ai.route[1]) ai.route.shift();
    if (ai.route.length < 2) ai.route = [behind, ahead];
    return ai;
  }
  private startAutopilot() {
    const v = this.inVeh!;
    const ai = this.routeFor(v, this.destination!);
    if (!ai) { this.toast('Маршрут не найден'); return; }
    ai.onArrive = () => { this.setAutopilot(false); v.speed = 0; this.toast('Автопилот: вы прибыли'); this.destination = null; };
    v.ai = ai; this.autopilot = true; this.toast('Автопилот включён: маршрут построен');
  }
  setAutopilot(on: boolean) { this.autopilot = on; if (!on && this.inVeh && (this.inVeh.role === 'owned' || this.inVeh.role === 'traffic')) this.inVeh.ai = null; }
  private nearbyRemotePedestrians() {
    if (!this.online) return [];
    const key = this.interiorKey(), beachPoints = this.observedDistantBeachPoints();
    return [...this.remotes.values()].filter(r => {
      // Visibility is a rendering decision, not evidence that the player is
      // absent from an NPC's simulation. Allow for the person's body and probe
      // just beyond the normal non-city simulation radius, and for people at
      // a remotely watched beach transition outside that radius.
      if (r.ikey !== key || r.inVeh || !(r.hp > 0)) return false;
      if (Math.abs(r.x-this.px)+Math.abs(r.z-this.pz) > NPC_SIMULATION_RADIUS + 2 &&
          !beachPoints.some(q=>Math.abs(r.x-q.x)+Math.abs(r.z-q.z) <= 4)) return false;
      if (r.rideOwner !== null && r.rideOwner !== undefined) {
        const driver = this.remotes.get(r.rideOwner);
        const host = r.rideOwner === this.net?.id && !this.passenger ? this.inVeh : driver?.ikey === key ? driver.veh : null;
        // A culled host cannot seat the rendered character, but its physical
        // car is still the obstacle. If its snapshot is missing or too far
        // from the passenger, retain the passenger as a conservative point.
        if (host && this.vehicles.includes(host) &&
            Math.hypot(host.x-r.x,host.z-r.z) <= Math.hypot(host.spec.len,host.spec.wid) / 2 + 2) return false;
      }
      return true;
    }).map(r => ({x:r.x,y:r.y,z:r.z}));
  }
  private aiCtx(): AICtx { return { L: this.L, vehicles: this.vehicles.filter(v => v !== this.carriedScooter && !v.owned?.scooterIndoor), player: { x: this.px, y: this.py, z: this.pz, inVehicle: this.inVeh }, lightState: (n, ew) => this.lightState(n, ew), rand: () => this.rng.next(), col: this.col, pedestrians: this.interior ? [] : [...this.peds.peds.filter(p => p.kind !== 'static' && p.state !== 'gone' && p.state !== 'down' && p.state !== 'knocked' && p.active && (!this.peds.onlineMode || p.kind === 'puppet' || p.role === 'police')).map(p => ({x:p.x,y:p.kind === 'puppet' ? undefined : p.y,z:p.z})), ...this.nearbyRemotePedestrians()] }; }
  // ================= ТРАФИК =================
  private updateVehicleSinking(dt: number) {
    for (const v of this.vehicles) {
      // Remote vehicles follow their owner's network state, not local physics.
      if (v.isHeli || v.role === 'remote' || v.role === 'npcpuppet' || v.role === 'deco' || v === this.carriedScooter || v.owned?.scooterIndoor) continue;
      const depth = this.waterDepthAt(v.x, v.z);
      v.immersion = nextImmersion(v.immersion, depth, dt);
      if (depth <= 0.55) continue;
      v.y = this.waterSurfaceAt(v.x, v.z) - v.immersion;
      v.speed *= Math.exp(-dt * (v.immersion > 0.5 ? 3 : 0.7));
      if (v.immersion > 1.1) v.speed = 0;
      if (v === this.inVeh) { this.py = v.y; if (this.autopilot) this.setAutopilot(false); }
      v.sync();
    }
  }
  private updateTraffic(dt: number) {
    if (this.offlineWalk) return;
    const ctx = this.aiCtx();
    let count = 0;
    for (const v of [...this.vehicles]) {
      if (!this.vehicles.includes(v)) continue;
      if (v === this.inVeh && !this.passenger) continue;
      if (v.role === 'aicombine') { this.updateAICombine(v, dt); continue; }
      if (!v.ai) {
        if (v.isHeli && v !== this.inVeh) { if (v.rotorSpeed > 0) { v.rotorSpeed = Math.max(0, v.rotorSpeed - dt * 0.3); if (v.model.rotor) v.model.rotor.rotation.y += v.rotorSpeed * dt * 30; } }
        continue;
      }
      const d = Math.abs(v.x - this.px) + Math.abs(v.z - this.pz);
      if (v.role === 'traffic' || (v.role === 'police' && !v.sirens)) {
        count++;
        if (this.online && this.suppressed(v.x, v.z)) { this.removeVehicle(v); continue; }
        if (d > Math.max(380, this.drawDist() + 40)) { this.removeVehicle(v); continue; }
      }
      if (d > 300 && v.role !== 'taxi' && v.role !== 'service' && !v.sirens) continue; // далеко — заморожен
      v.ai.step(v, dt, ctx);
      if (v.role === 'police' && v.sirens) { const p = { x: v.x, z: v.z }; const h = this.col.pushCircle(p, v.spec.wid * 0.55, v.y, v.spec.hei, 0.55); if (h) { v.x = p.x; v.z = p.z; } }
      v.y += (this.col.groundAt(v.x, v.z, v.y, 0.6, 0.4) - v.y) * Math.min(1, dt * 8);
      // Убираем только обычный NPC-трафик; машины с игроками и служебные не исчезают.
      if (v.role === 'traffic' && v !== this.inVeh && v.ai && v.model.group.visible) {
        const other = this.vehicles.find(o => {
          if(o === v || o === this.inVeh || o.role !== 'traffic' || !o.ai || !o.model.group.visible) return false;
          // Circumscribed radii cover diagonal and long vehicles too.
          const reach=Math.hypot(v.spec.len,v.spec.wid)/2+Math.hypot(o.spec.len,o.spec.wid)/2;
          return Math.hypot(o.x-v.x,o.z-v.z) < reach && trafficCrash(v,o);
        });
        if (other) { this.removeVehicle(other); this.removeVehicle(v); continue; }
      }
      if (d < 200) { v.model.animate(v.speed * dt, v.steer * 0.6); v.sync(); if (v.sirens) v.model.sirens(performance.now() / 1000); }
    }
    this.aiT += dt;
    const inVillage = this.L.villages.some(v => Math.hypot(this.px - v.cx, this.pz - v.cz) < 180);
    const localGoal = inVillage ? Math.max(2, Math.round(this.trafficGoal * 0.25)) : this.trafficGoal;
    if (count < localGoal && this.aiT > 0.3 && !this.interior) { this.aiT = 0; this.spawnTraffic(this.vehicles.length < 5); }
  }
  private updateAICombine(v: Vehicle, dt: number) {
    const ext = v as Vehicle & { lane: number; field: { x0: number; x1: number; z0: number; z1: number } };
    const f = ext.field; const laneX = f.x0 + 6 + ext.lane * 8;
    const goingDown = ext.lane % 2 === 0;
    const tz = goingDown ? f.z1 - 6 : f.z0 + 6;
    const dx = laneX - v.x, dz = tz - v.z;
    if (Math.hypot(dx, dz) < 2) { ext.lane = (ext.lane + 1) % Math.floor((f.x1 - f.x0 - 12) / 8); }
    const want = Math.atan2(dx, dz);
    v.heading += clamp(angleDiff(v.heading, want), -0.8 * dt, 0.8 * dt);
    v.speed = 3; v.x += Math.sin(v.heading) * v.speed * dt; v.z += Math.cos(v.heading) * v.speed * dt;
    if (v.model.reel) v.model.reel.rotation.x += dt * 4;
    v.model.animate(v.speed * dt, 0); v.sync();
  }
  // ================= ПОЛИЦИЯ =================
  /** все глаза полиции: патрульные машины и пешие постовые */
  private policeEyes(): Eye[] {
    const out: Eye[] = [];
    for (const v of this.vehicles) {
      if (!policePatrolCanObserve(v)) continue;
      out.push({ x: v.x, z: v.z, y: v.y + 1.55, yaw: v.heading, ...POLICE_EYE });
    }
    for (const p of this.peds.peds) {
      if (!policePedCanAct(p)) continue;
      out.push({ x: p.x, z: p.z, y: p.y + 1.6, yaw: p.a, ...PED_EYE });
    }
    return out;
  }
  /** видит ли полиция точку (по умолчанию — игрока) своим сектором обзора */
  policeSees(tx = this.px, tz = this.pz): boolean {
    if (this.interior) return false;
    for (const e of this.policeEyes()) if (eyeSees(this.col, recognitionEye(e, !!this.state.look.mask && !this.inVeh && !this.rideRemote), tx, tz, this.py + 1.2)) return true;
    return false;
  }
  /** был ли игрок на глазах у полицейского не дальше range — «свидетель преступления» */
  policeWitness(range: number) {
    if (this.interior) return false;
    for (const e of this.policeEyes()) {
      if (Math.hypot(e.x - this.px, e.z - this.pz) > range) continue;
      if (eyeSees(this.col, e, this.px, this.pz, this.py + 1.2)) return true;
    }
    return false;
  }

  private updatePolice(dt: number) {
    if (this.soloDetained()) { this.sound.sirenSound(false); return; }
    const s = this.state;
    const chasers = this.vehicles.filter(policePatrolCanDetain);
    if (!s.wanted) { this.lastSeen = null; this.policeSpawnT = 0; }
    // что полиция видит прямо сейчас: это и есть «поле зрения как в GTA V»
    this.seenNow = s.wanted > 0 ? this.policeSees() : false;
    if (s.wanted > 0 && !this.lastSeen) this.lastSeen = { x: this.px, z: this.pz, t: 0 };
    if (s.wanted > 0 && this.seenNow) this.lastSeen = { x: this.px, z: this.pz, t: 0 };
    if (this.lastSeen) this.lastSeen.t += dt;
    if (s.wanted > 0 && !this.interior) {
      this.policeSpawnT=Math.max(0,(this.policeSpawnT ?? 0)-dt);
      if (chasers.length < s.wanted && this.policeSpawnT<=0) {
        this.policeSpawnT=.75;
        const spawn=this.findDispatchSpawn(this.lastSeen!.x,this.lastSeen!.z,110,220,VEHICLES.police);
        if (spawn) {
          const v = new Vehicle('police', 'police'); v.place(spawn.x,spawn.z,spawn.a); v.hasDriver = true; v.addDummyDriver();
          v.ai = new AIDriver(); v.ai.mode = 'chase'; v.ai.obeyLights = false; v.ai.route = [spawn.from,spawn.to];
          v.ai.chaseTarget = () => {
            if (this.seenNow || !this.lastSeen) return { x: this.inVeh ? this.inVeh.x : this.px, z: this.inVeh ? this.inVeh.z : this.pz };
            return { x: this.lastSeen.x, z: this.lastSeen.z };      // потеряли из виду — идём по следу
          };
          v.sirens = true; this.addVehicle(v);
        }
      }
      // розыск спадает только когда полиция потеряла вас из виду (и не слышит сиреной рядом)
      if (this.seenNow) this.noPoliceT = 0;
      else this.noPoliceT += dt;
      if (this.noPoliceT > 22) {
        s.wanted--; this.noPoliceT = 0;
        if (!s.wanted) this.lastSeen = null;
        this.toast(s.wanted ? `Розыск снижен: ${'★'.repeat(s.wanted)}` : 'Вы ушли от погони — полиция потеряла след');
      }
      // пешие постовые: увидели разыскиваемого — идут на задержание
      if (this.seenNow) {
        for (const p of this.peds.peds) {
          if (!policePedCanAct(p)) continue;
          const d = Math.hypot(p.x - this.px, p.z - this.pz);
          if (d < 24 && p.state !== 'fight') { p.state = 'fight'; p.timer = 90; p.foe = undefined; p.attackCd = 0.8; }
          else if (d > 42 && p.state === 'fight') { p.state = 'walk'; p.timer = 0; }
        }
      }
      // задержание
      const slow = this.inVeh ? Math.abs(this.inVeh.speed) < 1.5 : true;
      const target = {x:this.px, y:this.py + 1.2, z:this.pz};
      const close = chasers.some((v) => Math.abs(v.speed) < 3 && Math.hypot(v.x - this.px, v.z - this.pz) < 7.5 && clearPoliceContact(this.col, {x:v.x, y:v.y + 1.55, z:v.z}, target));
      const copNear = close || this.peds.peds.some((p) => policePedCanAct(p) && Math.hypot(p.x - this.px, p.z - this.pz) < 3.2 && clearPoliceContact(this.col, {x:p.x, y:p.y + 1.6, z:p.z}, target));
      if (slow && copNear && (this.seenNow || close)) this.bustT += dt; else this.bustT = Math.max(0, this.bustT - dt);
      if (this.bustT > 3) this.busted();
    } else this.bustT = 0;
    if (s.wanted === 0 && !this.soloDetained()) for (const v of chasers) {
      v.sirens = false; v.model.sirens(0); v.ai!.obeyLights = true;
      this.setWanderRoute(v, v.ai!); v.model.rebuild();
    }
    this.sound.sirenSound(chasers.some((v) => Math.hypot(v.x - this.px, v.z - this.pz) < 150) && s.wanted > 0);
  }
  private soloDetained() { return !this.online && validCustodyState(this.state?.soloCustody) && this.state.soloCustody.phase !== 'free'; }
  private startSoloCustody(): boolean {
    if (this.rideRemote || this.rideOn) { this.bustT=0; this.toast('Полиция ждёт, пока вы покинете транспорт'); return true; }
    const plan=planCustodyRoute(this.vehicles.filter(v => policePatrolCanDetain(v) && clearPoliceContact(this.col, {x:v.x,y:v.y+1.55,z:v.z}, {x:this.px,y:this.py+1.2,z:this.pz})),this.L.buildings,{x:this.px,z:this.pz},(v,b)=>this.routeFor(v,b));
    if (!plan) { this.bustT=0; this.toast('Полиция ждёт машину с маршрутом к участку'); return true; }
    const id=`custody-${Date.now()}-${Math.floor(Math.random()*1000000000)}`;
    const next=stepCustody({phase:'free'},{type:'arrest',custodyId:id,stationId:plan.station.id,wanted:3,policePresent:true,stopped:true,now:Date.now()});
    if (!next.ok) return false;
    // Если задержали пассажира такси, завершить поездку до пересадки,
    // иначе заказ и его счётчик продолжат работать без игрока.
    if (this.taxi && this.taxi.stage !== 'leaving') this.cancelTaxi();
    if (this.inVeh) this.exitVehicle(true);
    if (this.carriedScooter) this.putDownScooter(true);
    this.closePanel(); this.state.soloCustody=next.state; this.state.wanted=0; this.bustT=0;
    this.custodyCar=plan.patrol; this.custodyCar.hasDriver=true; this.custodyCar.addDummyDriver(); this.custodyCar.ai=plan.route; this.custodyCar.ai.obeyLights=true;
    this.custodyCar.ai.onArrive=()=>this.arriveSoloCustody();
    this.custodyStuck=0; this.custodyReplan=0; this.custodyLast={x:plan.patrol.x,z:plan.patrol.z};
    this.seat(plan.patrol,true); this.save(); this.toast('Вас задержали. Полиция везёт вас в участок'); return true;
  }
  private arriveSoloCustody() {
    const c=this.state.soloCustody; if (this.online || !c || c.phase!=='transport') return;
    const station=this.L.buildings[c.stationId]; if (!station || station.kind!=='police' || !station.enter || station.removed) return;
    const result=stepCustody(c,{type:'arrive',custodyId:c.custodyId,stationId:c.stationId,now:Date.now()}); if(!result.ok)return;
    if (this.inVeh) this.exitVehicle(true);
    if (this.custodyCar) { this.custodyCar.speed=0; this.custodyCar.sirens=false; if(this.custodyCar.ai)this.custodyCar.ai.mode='idle'; this.custodyCar=null; }
    this.enterBuilding(station,true);
    const spot=this.interior?.doorSpots.custody; if (!spot) return;
    this.px=spot.x; this.pz=spot.z; this.py=spot.y; this.pa=spot.a; this.pvy=0; this.camYaw=spot.a;
    this.state.soloCustody=result.state; this.save(); this.custodyNotice=0; this.toast('Вы в камере на 1 минуту');
  }
  private restoreSoloCustody() {
    if (!this.soloDetained()) return;
    const c=this.state.soloCustody!; if(c.phase==='free')return;
    const station=this.L.buildings[c.stationId];
    if (!station || station.kind!=='police' || !station.enter || station.removed) { this.toast('Не удалось восстановить участок задержания'); return; }
    if (c.phase==='jailed') {
      if (!this.interior || this.state.location?.b!==station.id) this.enterBuilding(station,true);
      const spot=this.interior?.doorSpots.custody; if(spot){this.px=spot.x;this.pz=spot.z;this.py=spot.y;this.pa=spot.a;this.pvy=0;}
      return;
    }
    if(this.interior)this.forceOutside();
    const v=new Vehicle('police','police'); v.place(this.px,this.pz,this.pa); v.hasDriver=true; v.addDummyDriver(); v.sirens=true;
    const ai=this.routeFor(v,station.door); if(ai){v.ai=ai;ai.onArrive=()=>this.arriveSoloCustody();}
    this.addVehicle(v); this.custodyCar=v; this.custodyLast={x:v.x,z:v.z}; this.custodyStuck=0; this.custodyReplan=0; this.seat(v,true);
    this.toast('Задержание восстановлено — полиция везёт вас в участок');
  }
  private updateSoloCustody(dt:number) {
    if(!this.soloDetained())return;
    const c=this.state.soloCustody!;
    if(c.phase==='transport') {
      const v=this.custodyCar;
      if(v && Math.hypot(v.x-this.custodyLast.x,v.z-this.custodyLast.z)>3){this.custodyLast={x:v.x,z:v.z};this.custodyStuck=0;} else this.custodyStuck+=dt;
      this.custodyReplan-=dt;
      if(this.custodyStuck>45 && v && this.custodyReplan<=0){this.custodyReplan=15;const station=this.L.buildings[c.stationId];const ai=station && this.routeFor(v,station.door); if(ai){v.ai=ai;ai.onArrive=()=>this.arriveSoloCustody();} }
      if(this.custodyStuck>120){this.toast('Патруль застрял: доставка в участок завершена диспетчером');this.arriveSoloCustody();}
    } else if(c.phase==='jailed') {
      const result=stepCustody(c,{type:'release',custodyId:c.custodyId,now:Date.now()});
      if(result.ok){this.state.soloCustody=result.state;this.exitInterior();this.save();this.toast('Срок отбыт. Вы свободны');return;}
      this.custodyNotice-=dt;if(this.custodyNotice<=0){this.custodyNotice=10;this.toast(`До освобождения: ${Math.max(0,Math.ceil((c.releaseAt-Date.now())/1000))} сек.`);}
    }
  }
  private busted() {
    const s = this.state;
    if (!this.online && s.wanted===3 && this.startSoloCustody()) return;
    if (this.inVeh) this.exitVehicle(true);
    s.wanted = 0; this.bustT = 0;
    const st = this.L.buildings.filter((b) => b.kind === 'police').sort((a, b) => Math.hypot(a.x - this.px, a.z - this.pz) - Math.hypot(b.x - this.px, b.z - this.pz))[0];
    if (st) this.placeOutsideAt(st);
    this.toast('Вас задержали и отпустили с предупреждением');
  }
  // ================= ТАКСИ И СЛУЖБЫ =================
  /** Уехать после заказа можно только по связанной дороге. */
  private setWanderRoute(v: Vehicle, ai: AIDriver) {
    let nearest = -1, next = -1, distance = Infinity;
    for (const n of this.L.nodes) {
      if (!n) continue;
      const link=this.L.adj[n.id]?.find(l=>validRoadLink(this.L,n.id,l));
      if (!link) continue;
      const d = Math.hypot(n.x - v.x, n.z - v.z);
      if (d < distance) { distance = d; nearest = n.id; next=link.n; }
    }
    ai.k = 0;
    if (nearest >= 0) { ai.mode = 'wander'; ai.route = [nearest, next]; }
    else { ai.mode = 'idle'; ai.route = []; }
  }
  /** Search a bounded set of connected roads and reject occupied spawn points.
   * This is local and uses only currently visible/interpolated objects. */
  private findDispatchSpawn(x:number,z:number,minD:number,maxD:number,spec:Vehicle['spec'], accept?: (spot:{x:number;z:number;a:number;from:number;to:number})=>boolean) {
    if (![x,z,minD,maxD].every(Number.isFinite) || minD<0 || maxD<=minD) return null;
    const nodes=this.L.nodes.filter(n=>{
      if(!n || !Number.isInteger(n.id) || this.L.nodes[n.id]!==n || !Number.isFinite(n.x) || !Number.isFinite(n.z))return false;
      const d=Math.hypot(n.x-x,n.z-z);
      return d>minD && d<maxD && (this.L.adj[n.id]?.some(l=>validRoadLink(this.L,n.id,l)) ?? false);
    });
    if(!nodes.length)return null;
    const first=Math.min(nodes.length-1,Math.max(0,Math.floor(this.rng.next()*nodes.length)||0));
    const people=[{x:this.px,z:this.pz},...this.peds.peds.filter(p=>p.active && p.kind!=='static' && p.state!=='gone').map(p=>({x:p.x,z:p.z})),...this.nearbyRemotePedestrians()];
    for(let i=0;i<Math.min(nodes.length,32);i++) {
      const n=nodes[(first+i)%nodes.length];
      for(const link of this.L.adj[n.id] ?? []) {
        if(!validRoadLink(this.L,n.id,link))continue;
        const next=this.L.nodes[link.n],edge=this.L.edges[link.e];
        const dx=next.x-n.x,dz=next.z-n.z,len=Math.hypot(dx,dz),fx=dx/len,fz=dz/len,off=laneOff(edge.kind);
        if(off+spec.wid/2>edge.w/2)continue;
        const along=Math.min(9,len*.5),sx=n.x+fx*along-fz*off,sz=n.z+fz*along+fx*off,a=Math.atan2(dx,dz);
        const spawn={x:sx,z:sz,heading:a,len:spec.len,wid:spec.wid};
        if(this.vehicles.some(v=>v.model.group.visible && trafficSpawnOverlap(spawn,{x:v.x,z:v.z,heading:v.heading,len:v.spec.len,wid:v.spec.wid})))continue;
        const reach=Math.hypot(spec.len,spec.wid)/2+.2;
        if(this.col.query(sx,sz,reach).some(b=>b.y1>.55 && b.y0<spec.hei && trafficSpawnOverlap(spawn,{x:(b.x0+b.x1)/2,z:(b.z0+b.z1)/2,heading:0,len:b.z1-b.z0,wid:b.x1-b.x0},.15)))continue;
        if(people.some(p=>{const px=p.x-sx,pz=p.z-sz;return Math.abs(px*fx+pz*fz)<spec.len/2+1 && Math.abs(px*fz-pz*fx)<spec.wid/2+1;}))continue;
        // Sample the footprint, not just the corners: a narrow strip of water,
        // a drop in support or the edge of the world may cross its middle.
        const ground=this.col.groundAt(sx,sz,0,.6);
        let surfaceOK=Number.isFinite(ground);
        const forwardSteps=Math.ceil(spec.len),sideSteps=Math.ceil(spec.wid);
        for(let f=0;surfaceOK && f<=forwardSteps;f++)for(let s=0;s<=sideSteps;s++) {
          const along=(f/forwardSteps-.5)*spec.len,side=(s/sideSteps-.5)*spec.wid;
          const px=sx+fx*along+fz*side,pz=sz+fz*along-fx*side;
          const support=this.col.groundAt(px,pz,0,.6);
          if((px-540)**2+(pz-540)**2>=WORLD_BOUND_R**2 || this.isWater(px,pz) || !Number.isFinite(support) || Math.abs(support-ground)>.45) {surfaceOK=false;break;}
        }
        if(!surfaceOK)continue;
        const candidate={x:sx,z:sz,a,from:n.id,to:link.n};
        if (!accept || accept(candidate)) return candidate;
      }
    }
    return null;
  }
  /** Try other free locations when the first road cannot reach the destination. */
  private prepareDispatch(type:'taxi'|'police'|'ambulance', role:'taxi'|'service', maxD:number) {
    const spot=this.roadSpotNear(this.px,this.pz);
    if (!spot) return null;
    const v=new Vehicle(type,role);
    const result:{ai:AIDriver|null}={ai:null};
    // Bound costly path searches as well as the number of candidate nodes.
    let remaining=24;
    const accept=(candidate:{x:number;z:number;a:number})=>{
      if (remaining--<=0) return false;
      v.place(candidate.x,candidate.z,candidate.a);
      result.ai=this.routeFor(v,spot);
      return result.ai!==null;
    };
    const spawn=this.findDispatchSpawn(this.px,this.pz,90,maxD,VEHICLES[type],accept)
      ?? (remaining>0 ? this.findDispatchSpawn(this.px,this.pz,40,maxD*2,VEHICLES[type],accept) : null);
    if (!spawn || !result.ai) { v.dispose(); return null; }
    v.hasDriver=true; v.addDummyDriver();
    return {v,ai:result.ai};
  }
  callTaxi() {
    if (this.interior) { this.toast('Выйдите на улицу, чтобы вызвать такси'); return; }
    if (this.taxi && (this.taxi.stage !== 'leaving' || this.inVeh === this.taxi.v)) { this.toast('Такси уже вызвано'); return; }
    const previous=this.taxi;
    const dispatch=this.prepareDispatch('taxi','taxi',200);
    if (!dispatch) { this.toast('Нет свободной машины с маршрутом к вам'); return; }
    // The old departure must not become an untracked permanent taxi when a
    // replacement is ordered. Do this only once the new dispatch succeeded.
    if (previous && this.vehicles.includes(previous.v)) this.removeVehicle(previous.v);
    const {v,ai}=dispatch;
    ai.onArrive = () => { if (this.taxi?.v === v && this.taxi.stage === 'coming' && v.ai === ai) { this.taxi.stage = 'waiting'; v.speed = 0; this.toast('Такси прибыло и ждёт вас (F — сесть)'); } };
    v.ai = ai; ai.obeyLights = true; this.addVehicle(v);
    this.taxi = { v, stage: 'coming', dist: 0, t: 0 };
    this.toast('Такси вызвано — следите за значком 🚕 на карте');
  }
  cancelTaxi() {
    const t = this.taxi; if (!t || t.stage === 'leaving') { this.toast('Нет активного заказа'); return; }
    if (t.stage === 'riding') {
      const fare = Math.round(3 + (t.dist / 1000) * 10);
      const pay=Math.min(this.state.money, fare); this.state.money -= pay; if(t.v.ai) t.v.ai.mode = 'idle'; t.v.speed = 0; t.stage = 'arrived';
      this.destination=null; this.gpsRoute=null;
      this.save(); this.toast(`Поездка прервана. Оплата $${pay}. Можно выйти (E)`); return;
    }
    if (this.passenger && this.inVeh === t.v) { t.stage = 'arrived'; this.exitVehicle(true); }
    t.stage = 'leaving'; t.t = 0; t.v.ai = new AIDriver(); this.setWanderRoute(t.v, t.v.ai);
    this.toast('Заказ такси отменён');
  }
  private taxiGo(dest: { x: number; z: number }) {
    const t = this.taxi;
    if (!t || t.stage !== 'waiting' || this.inVeh !== t.v || !this.passenger) return;
    const ai = this.routeFor(t.v, dest);
    if (!ai) { this.toast('Точка недоступна — выберите другую'); this.openPanel({ type: 'map', mode: 'taxi' }); return; }
    ai.onArrive = () => {
      if (this.taxi !== t || t.stage !== 'riding' || t.v.ai !== ai || this.inVeh !== t.v || !this.passenger) return;
      const fare = Math.round(5 + (t.dist / 1000) * 12);
      const pay = Math.min(this.state.money, fare); this.state.money -= pay;
      t.stage = 'arrived'; t.v.speed = 0; this.destination = null; this.gpsRoute = null; this.save(); this.toast(`Прибыли! Оплата $${pay}. Нажмите F, чтобы выйти`); this.sound.coin();
    };
    t.v.ai = ai; t.stage = 'riding'; t.dist = 0; this.toast('Едем! Такси построило маршрут');
  }
  private updateTaxi(dt: number) {
    const t = this.taxi; if (!t) return;
    t.dist += Math.abs(t.v.speed * dt);
    if (t.stage === 'coming') {
      t.t += dt;
      if (t.t > 120 && this.inVeh !== t.v) {
        this.taxi = null;
        if (this.vehicles.includes(t.v)) this.removeVehicle(t.v);
        this.toast('Такси не смогло доехать. Попробуйте вызвать его ещё раз');
        return;
      }
    }
    if (t.stage === 'leaving') {
      t.t += dt;
      if ((t.t > 25 || Math.hypot(t.v.x - this.px, t.v.z - this.pz) > 250) && this.inVeh !== t.v) {
        this.taxi = null;
        if (this.vehicles.includes(t.v)) this.removeVehicle(t.v);
      }
    }
  }
  callService(kind: 'police' | 'ambulance') {
    if (this.interior) { this.toast('Выйдите на улицу — машина подъедет к вам'); return; }
    if (this.service) { this.toast('Служба уже едет'); return; }
    const type=kind === 'police' ? 'police' : 'ambulance';
    const dispatch=this.prepareDispatch(type,'service',220);
    if (!dispatch) { this.toast('Нет свободной машины службы с маршрутом к вам'); return; }
    const {v,ai}=dispatch;
    ai.obeyLights = false; ai.speedMul = 1.3; v.sirens = true; v.ai = ai; this.addVehicle(v);
    ai.onArrive = () => {
      const s=this.service;
      if (!s || s.v!==v || s.treated || v.ai!==ai) return;
      s.treated=true; s.t=0;
      // The destination is fixed at call time. Do not treat or charge someone
      // who has since gone indoors, moved away or changed floors.
      const near=!this.interior && Number.isFinite(this.py) && Number.isFinite(v.y)
        && Math.abs(this.py-v.y)<3 && Math.hypot(this.px-v.x,this.pz-v.z)<25;
      // Не лечим и не списываем деньги через стену. Нужен свободный луч
      // между машиной и игроком, а не только близость по координатам.
      let reachable = false;
      if (near && this.col) {
        const dx=this.px-v.x, dy=this.py-v.y, dz=this.pz-v.z, distance=Math.hypot(dx,dy,dz);
        reachable = distance < .01 || this.col.ray(v.x,v.y+1,v.z,dx/distance,dy/distance,dz/distance,distance) >= distance - .05;
      }
      if (!near || !reachable) this.toast('Служба не нашла вас рядом или путь перекрыт');
      else if (kind === 'ambulance') { const fee = Math.min(this.state.money, 250); this.state.money -= fee; this.state.health = 100; this.save(); this.toast(`Скорая помощь оказала помощь. Счёт: $${fee}`); }
      else this.toast('Патруль прибыл: всё спокойно');
      v.sirens = false; v.model.rebuild();
    };
    this.service = { v, kind, t: 0 };
    this.toast(kind === 'police' ? 'Полиция выехала к вам' : 'Скорая выехала к вам');
  }
  private updateService(dt: number) {
    const s = this.service; if (!s) return;
    s.t += dt;
    if (!s.done && s.v.ai?.arrived && s.t > 8) { s.v.ai = new AIDriver(); this.setWanderRoute(s.v, s.v.ai); s.t = 0; s.done = true; }
    if ((s.done && s.t > 20) || s.t > 120) {
      const timedOut=!s.done;
      this.service = null; // invalidate callbacks before removing the vehicle
      if (this.inVeh === s.v) { s.v.ai=null; s.v.sirens=false; }
      else if (this.vehicles.includes(s.v)) this.removeVehicle(s.v);
      if (timedOut) this.toast('Служба не смогла доехать. Попробуйте вызвать её ещё раз');
    }
  }
  deliverCar(uidv: string) {
    if (this.interior) { this.toast('Выйдите на улицу'); return; }
    const v = this.vehicles.find((x) => x.owned?.uid === uidv); if (!v) return;
    if (v === this.inVeh) { this.toast('Вы уже в этой машине'); return; }
    if (v === this.carriedScooter) { this.toast('Самокат уже у вас в руках'); return; }
    if (this.state.money < 150) { this.toast('Доставка стоит $150'); return; }
    const spot=this.findCarDeliverySpot(v,v);
    if (!spot) { this.toast('Рядом нет свободного сухого места для доставки'); return; }
    if (v.owned?.scooterIndoor) { delete v.owned.scooterIndoor; this.vehGroup.add(v.model.group); v.model.group.visible = true; }
    if (v.owned) v.owned.pos = {x:spot.x,z:spot.z,a:spot.a,y:spot.y};
    v.place(spot.x, spot.z, spot.a, spot.y); v.speed = 0; v.immersion = 0;
    this.state.money -= 150;
    this.save();
    this.toast(`${v.spec.name} доставлен к вам ($150)`); this.sound.coin();
  }
  /** Local placement check; online positions can be stale, so this is not server authority. */
  private findCarDeliverySpot(v: Pick<Vehicle,'spec'|'isHeli'>, exclude: Vehicle | null = null): {x:number;z:number;a:number;y:number} | null {
    const a=this.pa ?? 0;
    const candidates: {x:number;z:number;a:number}[]=[];
    if (!v.isHeli) { const road=this.roadSpotNear(this.px,this.pz); if (road) candidates.push(road); }
    for (const radius of [8,14,22,30]) for (let i=0;i<8;i++) {
      const angle=a+i*Math.PI/4;
      candidates.push({x:this.px+Math.sin(angle)*radius,z:this.pz+Math.cos(angle)*radius,a});
    }
    const people=[{x:this.px,y:this.py,z:this.pz},
      ...this.peds.peds.filter(p=>p.active && p.kind!=='static' && p.state!=='gone').map(p=>({x:p.x,y:p.kind==='puppet'?undefined:p.y,z:p.z})),
      ...this.nearbyRemotePedestrians()];
    for (const t of candidates) {
      const spawn={x:t.x,z:t.z,heading:t.a,len:v.spec.len,wid:v.spec.wid};
      // Delivery is searched at street level: do not treat the top of a wall
      // or a box as a parking surface just because it is below five metres.
      const y=this.col.groundAt(t.x,t.z,0,.6);
      const fx=Math.sin(t.a),fz=Math.cos(t.a),rx=Math.cos(t.a),rz=-Math.sin(t.a);
      // Sample the entire footprint, not only centre and corners: a narrow
      // strip of water or an unsupported edge can otherwise lie between them.
      const stepsF=Math.max(1,Math.ceil(v.spec.len/.8)),stepsS=Math.max(1,Math.ceil(v.spec.wid/.8));
      let surfaceOK=true;
      for(let i=0;i<=stepsF && surfaceOK;i++) for(let j=0;j<=stepsS;j++) {
        const f=v.spec.len*(i/stepsF-.5),s=v.spec.wid*(j/stepsS-.5);
        const x=t.x+fx*f+rx*s,z=t.z+fz*f+rz*s;
        if ((x-540)**2+(z-540)**2 >= WORLD_BOUND_R**2 || this.isWater(x,z) || Math.abs(this.col.groundAt(x,z,0,.6)-y)>.45) { surfaceOK=false; break; }
      }
      if(!surfaceOK) continue;
      const sameLevel=(otherY:number|undefined,height:number|undefined)=>!Number.isFinite(otherY) || !Number.isFinite(height) || height!<=0 || (y<otherY!+height!+.5 && otherY!<y+v.spec.hei+.5);
      if(this.vehicles.some(o=>o!==exclude && o.model.group.visible && sameLevel(o.role==='npcpuppet'?undefined:o.y,o.spec.hei) && trafficSpawnOverlap(spawn,{x:o.x,z:o.z,heading:o.heading,len:o.spec.len,wid:o.spec.wid}))) continue;
      const reach=Math.hypot(v.spec.len,v.spec.wid)/2+.2;
      if(this.col.query(t.x,t.z,reach).some(b=>b.y1>y+.55 && b.y0<y+v.spec.hei && trafficSpawnOverlap(spawn,{
        x:(b.x0+b.x1)/2,z:(b.z0+b.z1)/2,heading:0,len:b.z1-b.z0,wid:b.x1-b.x0,
      },.15))) continue;
      if(people.some(p=>{if(!sameLevel(p.y,1.8))return false;const dx=p.x-t.x,dz=p.z-t.z;return Math.abs(dx*fx+dz*fz)<v.spec.len/2+1 && Math.abs(dx*rx+dz*rz)<v.spec.wid/2+1;})) continue;
      return {...t,y};
    }
    return null;
  }
  /** выдать авто рядом с игроком: машина НЕ попадает в собственность и в гараж */
  /** 🎁 выдать предмет (панель Colab): сразу в инвентарь, с тостом и уведомлением сервера */
  grantItem(id: string, n = 1): boolean {
    const it = ITEMS[id];
    if (!it) { this.toast(`Предмета «${id}» нет в игре`); return false; }
    const qty = Math.max(1, Math.min(9999, Math.round(n)));
    // Shops put ammunition into ammoBy rather than inventory; doing the same
    // here makes ammo granted by an admin usable by the combat system.
    if (it.ammo) {
      const at = it.ammoType ?? 'p';
      (this.state.ammoBy ??= {})[at] = (this.state.ammoBy[at] ?? 0) + it.ammo * qty;
    } else this.state.inventory[id] = (this.state.inventory[id] ?? 0) + qty;
    this.toast(`🎁 Администратор выдал: ${it.icon} ${it.name} ×${qty}`);
    this.sound.coin();
    return true;
  }
  /** 🗑 забрать предмет (панель Colab): убирает до n штук */
  takeItem(id: string, n = 1): boolean {
    const it = ITEMS[id];
    if (it?.ammo) {
      const at = it.ammoType ?? 'p', have = this.state.ammoBy?.[at] ?? 0;
      if (have <= 0) { this.toast(`⚠️ ${it.name} у вас нет — забирать нечего`); return false; }
      const rounds = Math.min(have, Math.max(1, Math.round(n)) * it.ammo);
      (this.state.ammoBy ??= {})[at] = have - rounds;
      this.toast(`🗑 Администратор забрал: ${it.name} · ${rounds} патронов`);
      return true;
    }
    const inv = this.state.inventory;
    const have = inv[id] ?? 0;
    if (have <= 0) { this.toast(`⚠️ ${ITEMS[id]?.name ?? id} у вас нет — забирать нечего`); return false; }
    const qty = Math.min(have, Math.max(1, Math.round(n)));
    inv[id] = have - qty;
    if (inv[id] <= 0) delete inv[id];
    this.ensureOwnedMask();
    this.toast(`🗑 Администратор забрал: ${ITEMS[id]?.icon ?? ''} ${ITEMS[id]?.name ?? id} ×${qty}`);
    return true;
  }
  /** снимок инвентаря на сервер: панель Colab показывает его игроку и админу */
  reportInventory() {
    if (!this.online || !this.net) return;
    this.net.sendInventory(this.state.inventory);
  }
  grantVehicle(type: string): boolean {
    if (this.interior) { this.toast('Выйдите на улицу — внутри негде ставить машину'); return false; }
    const known = !!VEHICLES[type];
    const model = known ? type : 'lada';
    if (!known && type) this.toast(`Модели «${type}» нет — выдаём ${VEHICLES[model].name}`);
    const spec=VEHICLES[model];
    const spot = this.findCarDeliverySpot({spec,isHeli:spec.body==='heli'});
    if (!spot) { this.toast('Рядом нет свободного сухого места для выдачи транспорта'); return false; }
    const v = new Vehicle(model, 'service');
    v.place(spot.x, spot.z, spot.a, spot.y);
    v.speed = 0; v.fuel = 100; v.condition = 1; v.hasDriver = false; v.lightsUserOff = true;
    this.addVehicle(v);
    const d = Math.round(Math.hypot(v.x - this.px, v.z - this.pz));
    this.toast(`🎁 ${v.spec.name} рядом (${d} м) · F — сесть · в собственность не переходит`);
    this.sound.coin();
    return true;
  }
  // ================= ГОРОДСКИЕ УСЛУГИ =================
  /** результат последнего спина автомата (для панели) */
  slotResult: { syms: string[]; win: number; bet: number } | null = null;
  /** своя машина рядом (или та, в которой сидим) — для мойки и шиномонтажа */
  svcCar(): Vehicle | null {
    if (this.inVeh) return this.inVeh;
    if (this.carriedScooter) return this.carriedScooter;
    let best: Vehicle | null = null, bd = 9;
    for (const v of this.vehicles) {
      if (!v.owned || !v.model.group.visible || (this.interior
        ? v.model.group.parent !== this.scene || !this.sameScooterLocation(v.owned.scooterIndoor?.location, this.state.location)
        : !!v.owned.scooterIndoor || v.model.group.parent !== this.vehGroup)) continue;
      const d = Math.hypot(v.x - this.px, v.z - this.pz);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }
  private r2(n: number) { return Math.round(n * 100) / 100; }
  /** Уход за кузовом: загрязнение транспорта отключено. */
  washCar(tier: 'full' | 'premium') {
    const v = this.svcCar();
    if (!v) { this.toast('Подъезжайте к боксу на своей машине'); return; }
    const price = tier === 'full' ? 400 : 900;
    if (v.condition >= 1) { this.toast('Кузов уже в отличном состоянии'); return; }
    if (!this.pay(price)) return;
    v.condition = Math.min(1, v.condition + (tier === 'full' ? 0.03 : 0.09));
    if (v.owned) v.owned.condition = v.condition;
    this.toast(tier === 'full' ? '✨ Полировка: +3% состояния' : '✨ Детейлинг: +9% состояния');
    this.sound.coin(); this.save();
  }
  /** шиномонтаж */
  tireFix(kind: 'pump' | 'wheel' | 'full') {
    const price = kind === 'pump' ? 40 : kind === 'wheel' ? 220 : 650;
    const v = this.svcCar();
    if (!v) { this.toast('Подъедьте к шиномонтажу на машине'); return; }
    const flats = v.model.flatCount(), missing = v.model.missingWheels();
    if (kind === 'pump' && !flats && !missing) { this.toast('Все колёса на месте и накачаны'); return; }
    if (kind === 'wheel' && !missing) { this.toast('Все колёса на месте — хватит подкачки'); return; }
    if (!this.pay(price)) return;
    if (kind === 'full') {
      v.model.repairAll();
      v.condition = Math.min(1, v.condition + 0.05);
      if (v.owned) v.owned.missing = [];
      this.toast('🔧 Полный шиномонтаж: колёса, диски, балансировка, +5% состояния');
    } else {
      v.model.repairWheels();
      if (v.owned) v.owned.missing = v.model.missingParts();
      this.toast(kind === 'pump' ? '🛞 Колёса подкачаны' : '🛞 Колёса заменены');
    }
    this.sound.coin(); this.save();
  }
  /** The payment and pending order are saved together, in the active world's
   * snapshot. A mode switch or reload cannot deliver into another account. */
  private queueDelivery(order: PendingDelivery, price: number): boolean {
    if (this.disposed || this.initializing || this.offlineWalk || this.economyLabPaused || this.bankSync || this.onlineExitPending
      || (this.onlineRequired && !this.online) || (this.online && (!this.net?.sessionReady || !this.net.accountSaved))) {
      this.toast('Заказ недоступен до завершения сохранения или подключения'); return false;
    }
    const money = this.state.money;
    if (!this.pay(price)) return false;
    const oldSvc = this.state.svc;
    this.state.svc = { ...oldSvc, deliveries: [...(oldSvc?.deliveries ?? []), order] };
    let saved = false;
    try { saved = this.persistState(true); } catch { /* storage or snapshot error */ }
    if (!saved) {
      this.state.money = money;
      if (oldSvc === undefined) delete this.state.svc; else this.state.svc = oldSvc;
      this.toast('Заказ отменён: не удалось сохранить игру. Деньги не списаны'); return false;
    }
    return true;
  }
  /** доставка еды: курьер привозит заказ к вам через минуту */
  orderFood(id: 'pizza' | 'burger' | 'shawarma') {
    const MENU: Record<string, { price: number; wait: number; name: string }> = {
      pizza: { price: 25, wait: 50, name: 'Пицца' },
      burger: { price: 15, wait: 35, name: 'Бургер' },
      shawarma: { price: 12, wait: 30, name: 'Шаурма' },
    };
    const m = MENU[id]; if (!m) return;
    if (this.state.svc?.deliveries?.some(d => d.kind === 'food')) { this.toast('Заказ уже в пути — дождитесь курьера'); return; }
    if (!this.queueDelivery({kind:'food', due:Date.now() + m.wait * 1000, items:[id, id]}, m.price)) return;
    this.toast(`🛵 Заказ: ${m.name} — курьер будет через ~${m.wait} с${this.online ? ' · сохранение отправлено' : ''}`);
  }
  deliveryLeft() {
    const order = this.state.svc?.deliveries?.find(d => d.kind === 'food');
    return order ? Math.max(0, Math.ceil((order.due - Date.now()) / 1000)) : 0;
  }
  /** платная парковка */
  payParking(min: 15 | 60 | 180) {
    const price = min === 15 ? 30 : min === 60 ? 90 : 200;
    if (this.disposed || this.initializing || this.offlineWalk || this.economyLabPaused || this.bankSync || this.onlineExitPending
      || (this.onlineRequired && !this.online) || (this.online && (!this.net?.sessionReady || !this.net.accountSaved))) {
      this.toast('Оплата недоступна до завершения сохранения или подключения'); return;
    }
    const money=this.state.money, oldSvc=this.state.svc;
    if (!this.pay(price)) return;
    // Do not charge for time already paid: a new ticket extends the existing
    // one. Save both fields and the balance together, or roll them all back.
    this.state.svc={...oldSvc,parkUntil:Math.max(Date.now(),oldSvc?.parkUntil ?? 0)+min*60_000,parkFee:price};
    let saved=false;
    try { saved=this.persistState(true); } catch { /* storage or snapshot failure */ }
    if (!saved) {
      this.state.money=money;
      if (oldSvc===undefined) delete this.state.svc; else this.state.svc=oldSvc;
      this.toast('Оплата отменена: не удалось сохранить игру. Деньги не списаны'); return;
    }
    this.parkT = 0;
    this.toast(`🅿️ Парковка оплачена на ${min} мин${this.online ? ' · сохранение отправлено' : ''}`);
  }
  parkingLeft() { return Math.max(0, (this.state.svc?.parkUntil ?? 0) - Date.now()); }
  /** игровой автомат */
  spinSlot(bet: number) {
    if (![50, 200, 1000].includes(bet)) bet = 50;
    if (!this.pay(bet)) return;
    const SYMS = ['🍒', '🍋', '🔔', '💎', '7️⃣'];
    const syms = [0, 1, 2].map(() => SYMS[Math.floor(Math.random() * SYMS.length)]);
    const idx = syms.map((x) => SYMS.indexOf(x));
    let win = 0;
    if (idx[0] === idx[1] && idx[1] === idx[2]) win = bet * (idx[0] >= 3 ? 25 : 9);
    else if (idx[0] === idx[1] || idx[1] === idx[2] || idx[0] === idx[2]) win = bet * 2;
    this.state.money += win;
    this.slotResult = { syms, win, bet };
    const s = (this.state.svc ??= {});
    s.slotSpins = (s.slotSpins ?? 0) + 1;
    if (win > bet) s.slotWin = (s.slotWin ?? 0) + (win - bet);
    if (win > 0) this.sound.coin(); else this.sound.error();
    this.toast(win >= bet * 9 ? `🎰 ДЖЕКПОТ ${syms.join(' ')} — $${win}` : win ? `🎰 ${syms.join(' ')} — выигрыш $${win}` : `🎰 ${syms.join(' ')} — мимо`);
    this.save();
  }
  /** ломбард: заложить предмет за 40% цены */
  pawnItem(item: string, n = 1) {
    const it = ITEMS[item]; if (!it) return;
    if (it.weapon) { this.toast('Оружие в ломбард не принимают'); return; }
    if (it.seed) { this.toast('Семена не принимают — только вещи и снасти'); return; }
    const inv = this.state.inventory;
    n = Math.min(n, inv[item] ?? 0);
    if (n <= 0) { this.toast('Этого предмета нет в инвентаре'); return; }
    const pay = Math.max(1, Math.round(it.price * 0.4) * n), buy = Math.max(2, Math.round(it.price * 0.55) * n);
    inv[item] -= n; if (!inv[item]) delete inv[item];
    this.state.money += pay;
    const s = (this.state.svc ??= {});
    (s.pawn ??= []).push({ id: uid(), item, n, pay, buy, t: Date.now() });
    this.toast(`💰 Заложено: ${it.icon} ${it.name} ×${n} — $${pay}`);
    this.sound.coin(); this.save();
  }
  pawnBuyBack(id: string) {
    const s = this.state.svc;
    const t = s?.pawn?.find((x) => x.id === id);
    if (!s || !t) return;
    if (!this.pay(t.buy)) return;
    this.state.inventory[t.item] = (this.state.inventory[t.item] ?? 0) + t.n;
    s.pawn = (s.pawn ?? []).filter((x) => x.id !== id);
    this.toast(`Выкупили залог: ${ITEMS[t.item]?.name ?? t.item} ×${t.n}`);
    this.save();
  }
  /** садок: улов сдаём партией — с бонусом за крупную партию */
  sellFish() {
    const inv = this.state.inventory;
    const n = inv.fish ?? 0;
    if (!n) { this.toast('Садок пуст — забросьте удочку у воды'); return; }
    const price = n * 9 + (n >= 10 ? 40 : 0);
    delete inv.fish;
    this.state.money += price;
    this.toast(`🎣 Улов сдан: ${n} шт — $${price}${n >= 10 ? ' (бонус за партию)' : ''}`);
    this.sound.coin(); this.save();
  }
  /** забросить удочку у воды */
  castRod() {
    if ((this.state.inventory.rod ?? 0) < 1 && (this.state.inventory.rod_pro ?? 0) < 1) { this.toast('Нужна удочка — продаётся в «Поплавке» на пляже'); return; }
    if (this.fishT >= 0) { this.toast(`Поплавок на воде… ещё ${Math.ceil(this.fishT)} с`); return; }
    if (this.inVeh || this.rideRemote || this.rideOn || this.interior || !this.nearWater()) { this.toast('Для рыбалки встаньте пешком у воды'); return; }
    this.fishT = 2.5 + Math.random() * 5;
    this.player.setItem('rod');
    this.toast('🎣 Заброс — ждите поклёвки');
  }
  /** улов: возвращает текст результата (используется и в подсказке) */
  fishState() { return this.fishT; }
  /** стоимость штрафстоянки */
  impoundFee() { return 1500; }
  impoundUid(): string | null { return this.state.svc?.impound?.uid ?? null; }
  private deliverOwned(uidv: string, price: number) {
    const o = this.state.vehicles.find((x) => x.uid === uidv);
    if (!o || !VEHICLES[o.type]) { this.toast('Машина не найдена'); return false; }
    if (this.state.money < price) { this.toast('Недостаточно денег'); this.sound.error(); return false; }
    const v = this.ownedVehicleNear(uidv), spec=VEHICLES[o.type];
    if (v && v === this.carriedScooter) { this.toast('Самокат уже у вас в руках'); return false; }
    const spot = this.findCarDeliverySpot(v ?? {spec,isHeli:spec.body==='heli'},v);
    if (!spot) { this.toast('Рядом нет свободного сухого места для доставки'); return false; }
    if (!this.pay(price)) return false;
    if (v) {
      if (this.inVeh === v) this.exitVehicle(true);
      if (o.scooterIndoor) { delete o.scooterIndoor; this.vehGroup.add(v.model.group); v.model.group.visible = true; }
      v.place(spot.x, spot.z, spot.a, spot.y);
      v.speed = 0; v.immersion = 0;
    } else {
      // не spawnOwned: автомобиль уже есть в гараже — второй записи в списке быть не должно
      const fresh = new Vehicle(o.type, 'owned', o.color, o);
      fresh.place(spot.x, spot.z, spot.a, spot.y);
      this.addVehicle(fresh);
    }
    o.pos = { x: spot.x, z: spot.z, a: spot.a, y:spot.y };
    return true;
  }
  /** забрать машину со штрафстоянки */
  retrieveImpound() {
    const uidv = this.impoundUid();
    if (!uidv) { this.toast('На штрафстоянке ваших машин нет'); return; }
    if (!this.deliverOwned(uidv,this.impoundFee())) return;
    (this.state.svc ??= {}).impound = null;
    this.toast('🚗 Машина выдана со штрафстоянки — стоит рядом');
    this.sound.coin(); this.save();
  }
  /** эвакуатор: привозит вашу машину к вам (со стоянки или с другого конца карты) */
  callTow() {
    const s = (this.state.svc ??= {});
    const own = this.state.vehicles;
    if (!own.length) { this.toast('У вас нет машин'); return; }
    const uidv = s.impound?.uid ?? own.map((o) => ({ o, d: Math.hypot((this.ownedVehicleNear(o.uid)?.x ?? o.pos?.x ?? 0) - this.px, (this.ownedVehicleNear(o.uid)?.z ?? o.pos?.z ?? 0) - this.pz) })).sort((a, b) => a.d - b.d)[0].o.uid;
    const price = s.impound?.uid === uidv ? 1100 : 800;
    if (!this.deliverOwned(uidv,price)) return;
    s.impound = null;
    this.toast(`🚚 Эвакуатор привёз ${VEHICLES[own.find((o) => o.uid === uidv)!.type].name} — $${price}`);
    this.sound.coin(); this.save();
  }
  /** зарядка электромобиля: бак = батарея */
  chargeCar() {
    const v = this.svcCar();
    if (!v) { this.toast('Подъедьте к станции на электротранспорте'); return; }
    const x = this.inVeh ? v.x : this.px, z = this.inVeh ? v.z : this.pz;
    const vehicleX = v === this.carriedScooter ? this.px : v.x, vehicleZ = v === this.carriedScooter ? this.pz : v.z;
    if (this.interior || Math.abs(v.speed) >= .5 || !this.L.props.some(p => p.t === 'evcharger'
      && Math.hypot(p.x-x,p.z-z) < (this.inVeh ? 5 : 3.3) && Math.hypot(p.x-vehicleX,p.z-vehicleZ) < 5)) {
      this.toast('Остановитесь у электрозарядки вместе с транспортом'); return;
    }
    if (!v.spec.ev) { this.toast('Это не электромобиль — ему нужна АЗС'); return; }
    if (v.fuel >= 99.99) { this.toast('Батарея и так заряжена'); return; }
    const need = Math.round(100 - v.fuel), cost = Math.max(20, Math.ceil(need * 1.2));
    if (!this.chargeBattery(v, cost)) return;
    this.toast(`⚡ Батарея заряжена (${need}% · $${cost})${this.online ? ' · сохранение отправлено' : ''}`);
  }
  /** канистра и запчасти из инвентаря — ставим у своей машины */
  private useCarPart(id: string, it: { fuel?: number; part?: 'wheel' | 'glass' | 'body' }) {
    const v = this.svcCar();
    if (!v) { this.toast('Нужно стоять у своей машины'); return false; }
    if (it.fuel) {
      if (v.spec.ev) { this.toast('Электротранспорту нужна зарядка, а не бензин'); return false; }
      if (v.fuel > 96) { this.toast('Бак и так полный'); return false; }
      v.fuel = Math.min(100, v.fuel + it.fuel);
      if (v.owned) v.owned.fuel = v.fuel;
      this.toast(`⛽ Залито ${it.fuel} л из канистры`);
      return true;
    }
    if (it.part === 'wheel') {
      if (!v.model.flatCount() && !v.model.missingWheels()) { this.toast('Колёса целы — запчасть не нужна'); return false; }
      v.model.repairWheels();
      this.toast('🛞 Колесо заменено своими руками');
      return true;
    }
    if (it.part === 'glass') {
      if (v.model.glassLeft() === 4 || v.model.glassLeft() >= 4) { this.toast('Стёкла целы'); return false; }
      v.model.repairGlass();
      this.toast('🪟 Стёкла вклеены');
      return true;
    }
    const fixed = v.model.repairParts();
    if (!fixed) { this.toast('Все кузовные детали на месте'); return false; }
    this.toast(`🔩 Поставлено деталей: ${fixed}`);
    void id;
    return true;
  }
  private processDeliveries() {
    // Grant and removal are one snapshot write. If localStorage fails, keep
    // the order and inventory intact and retry instead of losing the purchase.
    if (this.disposed || this.initializing || this.offlineWalk || this.economyLabPaused || this.bankSync || this.onlineExitPending
      || (this.onlineRequired && !this.online) || (this.online && (!this.net?.sessionReady || !this.net.accountSaved))) return;
    const svc = this.state.svc, now = Date.now();
    if (now >= (this.deliveryRetryAt || 0) && svc?.deliveries?.length) {
      const view = this.online ? this.net?.currentCourierView?.() : null;
      const arrived = svc.deliveries.filter(order => order.online
        ? !!view?.purchases.some(p=>p.id===order.online!.id && (p.status==='delivered' || p.status==='fallback'))
        : order.due <= now);
      if (arrived.length) {
        const before = this.state.inventory, pending = svc.deliveries;
        const inventory = { ...before };
        for (const order of arrived) for (const id of order.items) inventory[id] = (inventory[id] ?? 0) + 1;
        this.state.inventory = inventory;
        // Online player orders deliberately have no deadline; remove the
        // confirmed order itself, not just orders with an expired timer.
        // Otherwise an arrived order stays in the queue and grants again.
        const arrivedOrders = new Set(arrived);
        svc.deliveries = pending.filter(order => !arrivedOrders.has(order));
        let saved = false;
        try { saved = this.persistState(true); } catch { /* storage or snapshot error */ }
        if (!saved) {
          this.state.inventory = before; svc.deliveries = pending; this.deliveryRetryAt = now + 5000;
        } else {
          this.deliveryRetryAt = 0;
          for (const order of arrived) {
            const suffix = this.online ? ' · сохранение отправлено' : '';
            if (order.kind === 'food') this.toast(`🛵 Курьер привёз: ${ITEMS[order.items[0]]?.name ?? order.items[0]} ×${order.items.length} — в инвентаре${suffix}`);
            else this.toast(`📦 Курьер доставил заказ из «${order.place ?? 'магазина'}»${suffix}`);
          }
          this.sound.coin();
        }
      }
    }
  }
  /** таймеры услуг: доставка, рыбалка, парковка, грязь */
  private updateServices(dt: number) {
    this.processDeliveries();
    // рыбалка: поклёвка
    if (this.fishT >= 0) {
      const hasRod = (this.state.inventory.rod ?? 0) > 0 || (this.state.inventory.rod_pro ?? 0) > 0;
      const interrupted = !hasRod || !!(this.interior || this.inVeh || this.rideRemote || this.rideOn) || this.player.item !== 'rod' || !this.nearWater();
      this.fishT -= dt;
      if (interrupted || this.fishT <= 0) {
        this.fishT = -1;
        if (this.player.item === 'rod') this.player.setItem(this.inVeh ? 'none' : this.weapon);
        if (interrupted) { this.toast('Рыбалка прервана'); }
        else if (Math.random() < 0.78) {
          const inv = this.state.inventory;
          inv.fish = (inv.fish ?? 0) + 1;
          this.toast(`🐟 Поймали рыбу! Улов: ${inv.fish} шт · E у садка — сдать партию`);
          this.sound.coin();
          if (this.state.quest?.step === 8) this.questAdvance(9, '🐟 Карась пойман! Отвезите улов дяде Васе');
        } else this.toast('🐟 Сорвалась… забросьте ещё');
      }
    }
    // Only the actual marked beach parking lot is paid; the old radius around
    // a meter also punished cars on nearby roads and sand.
    if (!this.interior && !this.online && !this.panel) {
      const car = this.vehicles.find((v) => v.owned && v !== this.inVeh && Math.abs(v.speed) < 0.8 && Math.hypot(v.x - this.px, v.z - this.pz) < 70 && inPaidBeachParking(this.L,v.x,v.z));
      // The save format has one impound ticket. Never replace it with a
      // different car: that would orphan the previous one and lose its fee.
      if (car && this.parkingLeft() <= 0 && !this.state.svc?.impound) {
        this.parkT += dt;
        if (this.parkT > 150) {
          const uidv = car.owned!.uid, oldSvc=this.state.svc;
          this.state.svc={...oldSvc,impound:{uid:uidv,t:Date.now()}};
          // Persist before removing the live vehicle, so a storage failure
          // cannot leave an unsaved impound. Retry later rather than each frame.
          let saved=false;
          try { saved=this.save(); } catch { /* local storage failure */ }
          if (!saved) {
            if (oldSvc===undefined) delete this.state.svc; else this.state.svc=oldSvc;
            this.parkT=145;
          } else {
            this.parkT = 0;
            this.removeVehicle(car);
            this.toast('🚨 Машину увезли на штрафстоянку: парковка не оплачена');
          }
        }
      } else this.parkT = Math.max(0, this.parkT - dt * 2);
    }
  }
  /** рядом вода? (для рыбалки) */
  nearWater() {
    for (const [dx, dz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [7, 0], [-7, 0], [0, 7], [0, -7]] as const) {
      if (this.isWater(this.px + dx, this.pz + dz)) return true;
    }
    return false;
  }
  // ================= СВЕТОФОРЫ / ОКРУЖЕНИЕ =================
  isNight() { const h = this.state.gameTime / 60; return h >= 21 || h < 6; }
  lightState(node: number, ew: boolean): 'green' | 'yellow' | 'red' | 'flash' {
    const h = this.state.gameTime / 60;
    if (h >= 1 && h < 5) return 'flash';
    const n = this.L.nodes[node];
    const off = (((n.gi ?? 0) * 7 + (n.gj ?? 0) * 13) % 4) * 3;
    const t = (performance.now() / 1000 + off) % 24;
    if (!ew) return t < 10 ? 'green' : t < 12 ? 'yellow' : 'red';
    return t < 12 ? 'red' : t < 22 ? 'green' : 'yellow';
  }
  private lcol = { r: new THREE.Color(0xff2020), y: new THREE.Color(0xffc400), g: new THREE.Color(0x20ff60), off: new THREE.Color(0x202020) };
  private updateLights() {
    const W = this.W; let changed = false;
    const blink = Math.floor(performance.now() / 500) % 2 === 0;
    W.lights.forEach((lt, li) => {
      const ns = this.lightState(lt.node, false), ew = this.lightState(lt.node, true);
      const code = ns === 'flash' ? (blink ? 90 : 91) : ['green', 'yellow', 'red'].indexOf(ns) * 3 + ['green', 'yellow', 'red'].indexOf(ew);
      if (code === lt.state) return;
      lt.state = code; changed = true;
      for (let d = 0; d < 4; d++) {
        const st = d < 2 ? ew : ns; // направления 0,1 — движение по X
        const base = (li * 4 + d) * 3;
        const on = (c: number) => (st === 'flash' ? c === 1 && blink : (st === 'red' && c === 0) || (st === 'yellow' && c === 1) || (st === 'green' && c === 2));
        W.bulbs.setColorAt(base, on(0) ? this.lcol.r : this.lcol.off);
        W.bulbs.setColorAt(base + 1, on(1) ? this.lcol.y : this.lcol.off);
        W.bulbs.setColorAt(base + 2, on(2) ? this.lcol.g : this.lcol.off);
      }
    });
    if (changed && W.bulbs.instanceColor) W.bulbs.instanceColor.needsUpdate = true;
  }
  private updateChunks() {
    const cx = this.camera.position.x, cz = this.camera.position.z, dd = this.drawDist() + CHUNK * 0.71;
    for (const c of this.W.chunks) {
      const distance = Math.hypot(c.cx - cx, c.cz - cz);
      c.group.visible = distance < dd;

    }
    const vd = this.drawDist() * 0.75;
    for (const v of this.vehicles) {
      if (v === this.carriedScooter) { v.model.group.visible = true; continue; }
      if (v.owned?.scooterIndoor) { v.model.group.visible = false; continue; }
      if (v.role === 'parked' || v.role === 'rental' || v.role === 'deco' || v.role === 'job' || (v.owned && v !== this.inVeh))
        v.model.group.visible = Math.abs(v.x - cx) + Math.abs(v.z - cz) < vd;
    }
  }
  private updateEnvironment() {
    const h = this.state.gameTime / 60;
    const sunH = Math.sin(((h - 6) / 12) * Math.PI); // >0 день
    const day = clamp(sunH * 1.4 + 0.15, 0, 1);
    const nightF = 1 - clamp(day * 1.8, 0, 1);
    const dusk = clamp(1 - Math.abs(sunH) * 3.2, 0, 1); // рассвет/закат
    const inside = !!this.interior;
    const warm = new THREE.Color(0xffa860), white = new THREE.Color(0xfff6e8);
    this.sun.color.copy(white).lerp(warm, dusk * 0.8);
    // ночь мягче: луна даёт заметный холодный свет, амбиент не падает в чёрный
    if (day < 0.3) this.sun.color.lerp(new THREE.Color(0x9fbcff), 1 - day / 0.3);
    this.sun.intensity = 0.42 + day * 2.15;
    this.hemi.intensity = inside ? 0.75 : 0.52 + day * 0.62;
    const top = new THREE.Color(0x16244d).lerp(new THREE.Color(0x2f6fd0), day);
    const hor = new THREE.Color(0x2c3a63).lerp(new THREE.Color(0xc4def4), day).lerp(new THREE.Color(0xff9f6b), dusk * 0.65);
    this.hemi.color.copy(hor).lerp(new THREE.Color(0xffffff), 0.3); this.hemi.groundColor.set(0x4a5a3a).multiplyScalar(0.55 + day * 0.45);
    const ang = ((h - 6) / 12) * Math.PI;
    this.tmpV.set(Math.cos(ang) * 80, Math.sin(ang) * 120, 40);
    if (this.skyMat) {
      this.skyMat.uniforms.top.value.copy(top); this.skyMat.uniforms.horizon.value.copy(hor);
      this.skyMat.uniforms.bottom.value.copy(hor).multiplyScalar(0.72);
      this.skyMat.uniforms.sunDir.value.copy(this.tmpV).normalize();
      this.skyMat.uniforms.sunColor.value.copy(white).lerp(warm, dusk).multiplyScalar(sunH > -0.05 ? 1 : 0);
    }
    if (this.sky) this.sky.visible = !inside;
    if (this.stars) { this.stars.visible = !inside && nightF > 0.05; (this.stars.material as THREE.PointsMaterial).opacity = nightF; }
    if (this.clouds) { this.clouds.visible = !inside; for (const c of this.clouds.children) ((c as THREE.Sprite).material as THREE.SpriteMaterial).color.copy(hor).lerp(new THREE.Color(0xffffff), day * 0.75); }
    if (!inside) { this.scene.background = hor.clone(); (this.scene.fog as THREE.Fog).color.copy(hor); }
    if (this.scene.environment) this.scene.environmentIntensity = 0.46 + day * 0.54;
    const tx = this.inVeh ? this.inVeh.x : this.px, tz = this.inVeh ? this.inVeh.z : this.pz;
    this.sun.position.set(tx + this.tmpV.x, Math.max(20, this.tmpV.y), tz + this.tmpV.z); this.sun.target.position.set(tx, 0, tz);
    allMaterials().forEach((m, k) => {
      if (m.userData?.pool) { (m as THREE.MeshBasicMaterial).opacity = nightF * 0.85; return; }
      if (m.userData?.cone) { (m as THREE.MeshBasicMaterial).opacity = nightF * 0.07; return; }
      const lm = m as THREE.MeshLambertMaterial; if (lm.userData?.night) lm.emissiveIntensity = (k === 'lamp' ? 2.2 : 1.1) * nightF;
    });
    this.peds.setBeachDay(h >= 7 && h < 21);
    // настоящий свет от ближайших фонарей
    const cx = this.camera.position.x, cz = this.camera.position.z;
    const near = nightF > 0.2 && !inside ? this.lampHeads.filter((l) => Math.abs(l.x - cx) < 85 && Math.abs(l.z - cz) < 85).sort((a, b) => (a.x - cx) ** 2 + (a.z - cz) ** 2 - (b.x - cx) ** 2 - (b.z - cz) ** 2) : [];
    this.lampLights.forEach((l, i) => { const p = near[i]; if (p) { l.position.set(p.x, p.y ?? 5.6, p.z); l.intensity = (p.y ? 12 : 26) * nightF; } else l.intensity = 0; });
  }
  /** створки ворот: открываются, когда игрок или машина подъезжает, и закрываются следом */
  private updateGates(dt: number) {
    const mesh = this.W.gates; if (!mesh) return;
    const leaves = this.W.gateLeaves; if (!leaves.length) return;
    const px = this.inVeh ? this.inVeh.x : this.px, pz = this.inVeh ? this.inVeh.z : this.pz;
    const reach = this.inVeh ? 16 : 6.5;
    let changed = false;
    for (let i = 0; i < leaves.length; i++) {
      const g = leaves[i];
      const cx = g.x + Math.cos(g.a) * g.w * 0.5, cz = g.z - Math.sin(g.a) * g.w * 0.5;
      const d = Math.hypot(cx - px, cz - pz);
      if (d > reach + 8 && g.open === 0) continue;            // далёкие створки не трогаем
      const target = d < reach ? 1 : 0;
      const prev = g.open;
      g.open += (target - g.open) * Math.min(1, dt * (target > g.open ? 7 : 2.6));
      if (Math.abs(g.open - target) < 0.004) g.open = target;
      if (g.open !== prev) {
        mesh.setMatrixAt(i, M(g.x, 0, g.z, g.a + g.swing * 1.75 * g.open, g.w, 1, 1));
        changed = true;
      }
    }
    if (changed) mesh.instanceMatrix.needsUpdate = true;
  }
  private updateGarages() {
    this.L.garages.forEach((g, i) => {
      const owned = this.state.garages.includes(g.id);
      const tx = this.inVeh ? this.inVeh.x : this.px, tz = this.inVeh ? this.inVeh.z : this.pz;
      const open = owned && Math.hypot(tx - g.x, tz - g.gateZ) < 14;
      const gate = this.W.garageGates[i];
      gate.position.y = open ? 2.85 : 1.3; gate.scale.y = open ? 0.4 : 2.6;
      const dyn = this.col.dynamic.find((b) => b.tag === 'gate' + g.id);
      if (dyn) dyn.y1 = open ? 0 : 2.6;
    });
  }
  updateKiosks() {
    const now = Date.now();
    for (const k of this.state.kiosks) {
      if (!k) continue;
      const kiosk = Number.isSafeInteger(k.id) && k.id >= 0 ? this.L.kiosks[k.id] : undefined;
      const kt = kiosk && kiosk.id === k.id ? KIOSK_TYPES[kiosk.type] : undefined;
      if (kt) advanceHourlyKioskIncome(k, kt.income, now);
    }
  }
  /** глубина воды в точке (0 — сухо): русло реки по профилю, пруды и бассейны */
  waterDepthAt(x: number, z: number) {
    if (this.interior) return 0;
    const b = this.L.bridges.find((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
    if (b) return 0;                           // на мосту — твёрдый настил
    if (this.poolAt(x, z)) return 1.5;         // бассейн или пруд во дворе (чаша 1.5 м)
    return this.L.river.depth(x, z);
  }
  isWater(x: number, z: number) {
    return this.waterDepthAt(x, z) > 0.12;
  }
  /** уровень поверхности воды: у бассейна — своя отметка, у реки — общая */
  waterSurfaceAt(x: number, z: number) {
    const pool = this.poolAt(x, z);
    if (pool) return (pool.rim ?? 0.34) - 0.14;
    return this.L.waterY;
  }
  /** бассейн/пруд под точкой (внутри чаши, не на бортике) */
  poolAt(x: number, z: number) {
    for (const p of this.L.pools) {
      if (Math.abs(x - p.x) < p.w / 2 - 0.15 && Math.abs(z - p.z) < p.d / 2 - 0.15) return p;
    }
    return null;
  }
  // ================= ВЗАИМОДЕЙСТВИЯ =================
  private toggleFurnitureSeat() {
    if (this.furnitureSeat) { const p = this.furnitureSeat; this.furnitureSeat = null; this.px = p.fromX; this.pz = p.fromZ; return; }
    if (!this.interior || this.lying || this.rideOn || this.fallT > 0) return;
    if (this.carriedScooter) { this.toast('Сначала поставьте самокат'); return; }
    const key = this.interiorKey();
    const seats = this.interior.seats.filter(s => Math.hypot(s.x - this.px, s.z - this.pz) < 1.6 &&
      !Array.from(this.remotes.values()).some(r => r.ikey === key && r.visible && Math.hypot(r.x - s.x, r.z - s.z) < 0.55));
    seats.sort((a, b) => Math.hypot(a.x - this.px, a.z - this.pz) - Math.hypot(b.x - this.px, b.z - this.pz));
    if (!seats.length) { this.toast('Подойдите к свободному месту'); return; }
    this.furnitureSeat = { seat: seats[0], fromX: this.px, fromZ: this.pz }; this.emote = null; this.crouch = false;
  }
  private updateSpeedCameras() {
    const v = this.inVeh;
    if (!v || this.passenger || this.interior || v.isHeli || v.isScooter) { this.cameraSeen.clear(); return; }
    for (const c of this.speedCameras) {
      if (!cameraDetects(c,v.x,v.z)) { this.cameraSeen.delete(c.id); continue; }
      if (Math.abs(v.speed) < 1 || this.cameraSeen.has(c.id)) continue;
      this.cameraSeen.add(c.id);
      const tuning = v.model.tuning;
      const plate = !!tuning.plate?.trim() && (tuning.plateFront !== false || tuning.plateBack !== false);
      const kmh = Math.abs(v.speed) * 3.6;
      const fine = cameraFine(kmh,c.limit,plate,Math.random());
      if (!fine) continue;
      const list = (this.state.cameraFines ??= []);
      list.push({id:uid(),amount:fine.amount,reason:fine.reason,speed:Math.round(kmh),limit:c.limit,time:Date.now()});
      this.toast(`📷 ${fine.reason === 'speed' ? 'Превышение скорости' : 'Распознано лицо: нет номеров'} — штраф $${fine.amount.toLocaleString('ru')}`);
      this.save();
    }
  }
  payCameraFine(id: string) {
    const list = this.state.cameraFines ?? [], index = list.findIndex(f => f.id === id);
    if (index < 0) return;
    const fine = list[index]; if (!this.pay(fine.amount)) return;
    list.splice(index,1); this.save(); this.toast('Штраф оплачен');
  }
  toggleSeatbelt() {
    const v = this.inVeh;
    if (!v || v.isHeli || v.isScooter || v.isRide) { this.toast('Ремень доступен в салоне автомобиля'); return; }
    this.seatbelt = !this.seatbelt;
    this.toast(this.seatbelt ? 'Ремень безопасности пристёгнут' : 'Ремень безопасности снят');
  }
  private updateBeltHold(dt: number) {
    const v = this.inVeh;
    if (!v) { this.beltHold = 0; this.beltTriggered = false; return; }
    if (this.beltInputGeneration !== this.input.releaseGeneration) { this.beltInputGeneration = this.input.releaseGeneration; this.beltHold = 0; this.beltTriggered = false; }
    if (this.input.down(K.seatbelt)) {
      this.beltHold += dt;
      if (this.beltHold >= 1 && !this.beltTriggered) { this.beltTriggered = true; this.toggleSeatbelt(); }
    } else {
      this.beltHold = 0; this.beltTriggered = false;
    }
  }
  /** Снимаем знак только у стоящей локальной машины; сетевые машины другого игрока не меняем без сервера. */
  private nearbyPlate(): { vehicle: Vehicle; side: 'front' | 'back' } | null {
    if (this.inVeh || this.interior || this.rideRemote) return null;
    let result: { vehicle: Vehicle; side: 'front' | 'back' } | null = null, best = 1.8;
    for (const v of this.vehicles) {
      if (!v.model.group.visible || Math.abs(v.speed) > 0.8 || ['remote', 'npcpuppet', 'deco'].includes(v.role) || !v.model.tuning.plate) continue;
      if (['heli', 'moto', 'scooter', 'combine', 'quad'].includes(v.spec.body)) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      for (const side of ['front', 'back'] as const) {
        if (side === 'front' ? v.model.tuning.plateFront === false : v.model.tuning.plateBack === false) continue;
        const sign = side === 'front' ? 1 : -1;
        const d = Math.hypot(this.px - (v.x + sign * fx * v.spec.len / 2), this.pz - (v.z + sign * fz * v.spec.len / 2));
        if (d < best) { best = d; result = { vehicle: v, side }; }
      }
    }
    return result;
  }
  private updatePlateHold(dt: number) {
    if (!this.input.down(K.removePlate)) { this.plateHold = null; this.plateHoldDone = false; return; }
    if (this.plateHoldDone) return;
    const near = this.nearbyPlate();
    if (!near) { this.plateHold = null; return; }
    if (this.plateHold?.vehicle !== near.vehicle || this.plateHold.side !== near.side) this.plateHold = { ...near, time: 0 };
    this.plateHold.time += dt;
    if (this.plateHold.time < 2) return;
    if (this.online && near.vehicle.owned) { this.toast('Снятие своих номеров в онлайне пока не подключено'); this.plateHold = null; this.plateHoldDone = true; return; }
    const v = near.vehicle, t = { ...v.model.tuning, [near.side === 'front' ? 'plateFront' : 'plateBack']: false };
    if (!this.online && v.owned) {
      const number = v.model.tuning.plate ?? '', key = plateKey(number);
      const list = (this.state.plateInventory ??= []);
      if (!key || !Array.isArray(list)) { this.toast('Не удалось сохранить табличку в инвентарь'); this.plateHold = null; this.plateHoldDone = true; return; }
      const matching = list.filter(p => plateKey(p.number) === key);
      if (matching.length > 1 || (matching[0] && matching[0][near.side]) || (!matching.length && list.length >= 100)) { this.toast('Не удалось безопасно сохранить табличку в инвентарь'); this.plateHold = null; this.plateHoldDone = true; return; }
      const item = matching[0] ?? {number,front:false,back:false};
      item[near.side] = true; if (!matching.length) list.push(item);
    }
    v.model.applyTuning(t); v.sync();
    if (v.owned) { v.owned.tuning = { ...v.owned.tuning, [near.side === 'front' ? 'plateFront' : 'plateBack']: false }; this.save(); }
    this.plateHoldDone = true; this.plateHold = null;
    this.toast(`Номер ${near.side === 'front' ? 'спереди' : 'сзади'} снят`);
  }
  private applyOnlineHamsterSpawn(value: unknown) {
    this.onlineHamsterReady = false; this.hamsterWorld=null; this.hamsterAction=null;
    if (!this.hamster) return;
    this.hamster.group.visible = false;
    if (!this.online || !value || typeof value !== 'object') return;
    const spot = value as {version?:unknown;x?:unknown;z?:unknown};
    if (spot.version !== 1 || typeof spot.x !== 'number' || typeof spot.z !== 'number' || !isHamsterSpot(this.L,this.col,spot.x,spot.z)) return;
    this.hamsterAction = null; this.hamsterWaiting = false;
    this.hamster.group.position.set(spot.x,0,spot.z); this.hamster.group.rotation.y=0;
    this.onlineHamsterReady = true;
  }
  private applyOnlineHamsterWorld(value:unknown) {
    if (!this.online || !this.hamster) return;
    const world=parseHamsterWorld(value,(x,z)=>isHamsterSpot(this.L,this.col,x,z)); if(!world)return;
    if(this.hamsterWorld && world.seq<this.hamsterWorld.world.seq)return;
    this.hamsterWorld={world,received:performance.now()}; this.onlineHamsterReady=true;
    const e=world.event;
    if(e && e.petter===this.net?.id && world.serverTime-e.start<HAMSTER_PET_MS) {
      this.hamsterAction={start:Date.now()-(world.serverTime-e.start),x:world.x,z:world.z,dx:e.dx,dz:e.dz};
      this.pa=Math.atan2(world.x-this.px,world.z-this.pz);
      this.toast('🐹 Вы погладили хомяка. Онлайн-награда пока не подключена');
    }
  }
  private updateHamster(now: number) {
    const hamster = this.hamster;
    if (!hamster || !this.state) return;
    const h = hamster.group, action = this.hamsterAction;
    if (this.online) {
      h.visible = this.onlineHamsterReady && !!this.net?.sessionReady;
      if(this.hamsterWorld){
        const pose=hamsterWorldPose(this.hamsterWorld.world,performance.now()-this.hamsterWorld.received);
        const age=this.hamsterWorld.world.event ? this.hamsterWorld.world.serverTime + Math.max(0,performance.now()-this.hamsterWorld.received) - this.hamsterWorld.world.event.start : 0;
        const hop=pose.phase==='running' ? Math.abs(Math.sin((age-HAMSTER_PET_MS)/HAMSTER_RUN_MS*Math.PI*5))*.07 : 0;
        h.visible=h.visible && pose.phase!=='hidden'; h.position.set(pose.x,hop,pose.z);
        if(pose.phase==='running' && this.hamsterWorld.world.event) h.rotation.y=Math.atan2(this.hamsterWorld.world.event.dx,this.hamsterWorld.world.event.dz);
        if(this.hamsterAction && now-this.hamsterAction.start>=HAMSTER_PET_MS+HAMSTER_RUN_MS)this.hamsterAction=null;
        if(h.visible)hamster.animate(now/1000,pose.phase==='running');
      } else if(h.visible) hamster.animate(now/1000);
      return;
    }
    hamster.animate(now / 1000, !!action && now - action.start >= HAMSTER_PET_MS && now - action.start < HAMSTER_PET_MS + HAMSTER_RUN_MS);
    if (action) {
      const elapsed = Math.max(0, now - action.start);
      if (elapsed < HAMSTER_PET_MS) return;
      if (elapsed < HAMSTER_PET_MS + HAMSTER_RUN_MS) {
        const t = (elapsed - HAMSTER_PET_MS) / HAMSTER_RUN_MS;
        h.position.set(action.x + action.dx * t * 2, Math.abs(Math.sin(t * Math.PI * 5)) * .07, action.z + action.dz * t * 2);
        h.rotation.y = Math.atan2(action.dx, action.dz);
        return;
      }
      this.hamsterAction = null;
    }
    const until = this.online ? 0 : this.state.hamsterHiddenUntil ?? 0;
    if (Number.isFinite(until) && now < until) { h.visible = false; this.hamsterWaiting = true; return; }
    if (this.hamsterWaiting) {
      const spot = hamsterSpot(this.L, this.col);
      if (!spot) { h.visible = false; return; }
      h.position.set(spot.x, 0, spot.z);
      this.hamsterWaiting = false;
    }
    h.visible = true;
  }
  private petHamster() {
    const h = this.hamster?.group;
    if (!h || !h.visible || this.hamsterAction || this.interior || this.inVeh || this.rideRemote || Math.hypot(h.position.x-this.px,h.position.z-this.pz)>1.6) return;
    if (this.online) {
      if (!this.net?.sessionReady || !this.net.hamsterWorldSupported || !this.hamsterWorld) { this.toast('🐹 Для поглаживания нужен обновлённый сервер'); return; }
      if(hamsterWorldPose(this.hamsterWorld.world,performance.now()-this.hamsterWorld.received).phase!=='idle') return;
      const now=performance.now(); if(now-this.hamsterPetRequestAt<1000)return;
      this.hamsterPetRequestAt=now;
      // Send the current position first so a recent movement is not rejected
      // because the periodic movement packet has not been sent yet.
      const w=this.playerWorldPos(); this.net.sendMove(w.x,w.z,w.a);
      this.net.petHamster(); return;
    }
    if (!this.canWriteSoloProgress()) return;
    const now = Date.now();
    let result: ReturnType<typeof petHamsterSolo>;
    try { result = petHamsterSolo(this.state, localStorage, now); } catch { result = {ok:false}; }
    if (!result.ok) { this.toast('Не удалось сохранить награду. Проверьте доступ к сохранениям'); return; }
    const dx = h.position.x - this.px, dz = h.position.z - this.pz, len = Math.hypot(dx,dz) || 1;
    this.hamsterAction = {start:now,x:h.position.x,z:h.position.z,dx:len === 1 && dx === 0 && dz === 0 ? 1 : dx/len,dz:dz/len};
    this.pa = Math.atan2(dx,dz);
    this.toast(result.reward ? '🐹 Вы погладили хомяка! +$10 000 (один раз)' : '🐹 Вы снова погладили хомяка. Награда уже получена');
  }
  private updatePrompt() {
    this.prompt = this.offlineWalk ? null : this.findPrompt();
  }
  private findPrompt(): Prompt | null {
    const px = this.px, pz = this.pz;
    if (this.intro) return null;
    if (this.rideRemote) return { text: 'F — выйти из машины', keys: ['F'], act: () => this.exitRemoteRide() };
    if (this.furnitureSeat) {
      if (this.furnitureSeat.seat.kind === 'computer') return { text: 'E — компьютер · . / Ю — встать', keys: ['E'], act: () => this.openPanel({ type: 'pc', mode: 'home' }) };
      return { text: '. / Ю — встать', keys: ['E'], act: () => this.toggleFurnitureSeat() };
    }
    if (this.lying) return { text: 'E — встать · I — еда из холодильника', keys: ['E'], act: () => { this.lying = false; if (this.interior?.bed) { this.px = this.interior.bed.x + 1.2; this.pz = this.interior.bed.z; } } };
    if (this.inVeh) {
      const v = this.inVeh;
      if (this.passenger) {
        if (this.taxi?.v === v && this.taxi.stage === 'waiting') return { text: 'E — выбрать точку на карте', keys: ['E'], act: () => this.openPanel({ type: 'map', mode: 'taxi' }) };
        if (this.taxi?.v === v && this.taxi.stage === 'arrived') return { text: 'F — выйти из такси', keys: ['F'], act: () => this.exitVehicle() };
        return null;
      }
      if (v.owned) {
        const sl = this.L.bazaarSlots.find((q) => Math.hypot(q.x - v.x, q.z - v.z) < 3.2);
        if (sl) return { text: Math.abs(v.speed) < 1 ? `E — выставить на продажу (место ${sl.id + 1})` : 'Остановитесь на месте продажи', keys: ['E'], act: () => { if (Math.abs(v.speed) < 1) this.openPanel({ type: 'listing', uid: v.owned!.uid, slot: sl.id }); } };
        const svc = this.L.buildings.find((b) => b.kind === 'service' && Math.hypot(b.door.x - v.x, b.door.z - v.z) < 15);
        if (svc) return { text: 'E — Автосервис: ремонт и тюнинг', keys: ['E'], act: () => this.openPanel({ type: 'tuning', uid: v.owned!.uid }) };
        const ml = this.L.marketLot.find((m) => Math.hypot(m.x - v.x, m.z - v.z) < 26);
        if (ml) return { text: 'E — Продать машину на авторынке', keys: ['E'], act: () => this.openPanel({ type: 'market', sellUid: v.owned!.uid }) };
      }
      const charger = this.L.props.find(p => p.t === 'evcharger' && Math.hypot(p.x - v.x, p.z - v.z) < 5);
      if (charger && v.spec.ev && Math.abs(v.speed) < .5) return {text:'E — электрозарядка', keys:['E'], act:()=>this.openPanel({type:'svc',kind:'charge'})};
      const pump = this.L.props.find((p) => p.t === 'pump' && Math.abs(p.x - v.x) < 7 && Math.abs(p.z - v.z) < 7);
      if (pump && !v.isHeli && !v.spec.ev) {
        const need = Math.round(100 - v.fuel), cost = Math.ceil(need * 0.9);
        return { text: need > 1 ? `E — Заправить (${need} л, $${cost})` : 'Бак полон', keys: ['E'], act: () => { if (need <= 1) return; if (this.state.money < cost) { this.toast('Не хватает денег'); return; } this.state.money -= cost; v.fuel = 100; if (v.owned) v.owned.fuel = 100; this.toast('Бак заправлен'); this.sound.coin(); } };
      }
      if (v.spec.autopilot && !this.autopilot) return { text: 'Z — автопилот', keys: ['Z'], act: () => this.toggleAutopilot() };
      return null;
    }
    if (this.interior) {
      let best: Prompt | null = null; let bd = Infinity;
      for (const a of this.interior.acts) {
        const d = Math.hypot(a.x - px, a.z - pz);
        if (d > a.r || Math.abs((a.y ?? 0) - this.py) > 1.2 || d > bd) continue;
        bd = d;
        const courier = this.courierActiveOrder();
        const cashier = a.action === 'counter' && courier?.stage === 'pickup' && this.state.location?.b === courier.from
          && this.interior.npcs.some(n => n.role === 'cashier' && Math.hypot(n.x-a.x,n.z-a.z)<2.5);
        best = cashier && courier ? {text:'E — забрать заказ у продавца',keys:['E'],act:()=>this.pickupCourier(courier.id)} : this.actPrompt(a.action, a.label);
      }
      if (this.job?.type === 'shift' && this.job.stage === 'wait') {
        const c = this.interior.acts.find((a) => a.action === 'counter');
        if (c && Math.hypot(c.x - px, c.z - pz) < 2.2) return { text: 'E — обслужить покупателя', keys: ['E'], act: () => this.serveCustomer() };
      }
      const seat = this.interior.seats.find(s => Math.hypot(s.x - px, s.z - pz) < 1.6);
      if (seat && best) best.text += ` · . / Ю — сесть: ${seat.label}`;
      if (best) return best;
      if (this.carriedScooter) {
        const v = this.carriedScooter;
        return this.ownScooterHome()
          ? {text:'E / F — поставить самокат', keys:['E','F'], act:()=>this.putDownScooter()}
          : {text:'E / F — поставить самокат', keys:['E','F'], act:()=>this.putDownScooter()};
      }
      const scooter = this.vehicles.find(v => v.isScooter && v.owned && v.model.group.parent === this.scene && v.model.group.visible && Math.abs(v.y-this.py) < 1.5 && Math.hypot(v.x-px,v.z-pz) < 2.3);
      if (scooter) return this.ownScooterHome()
        ? {text:'E — взять · F — ехать · R — зарядить дома (3 мин)', keys:['E','F','R'], act:()=>this.pickUpScooter(scooter), r:()=>this.chargeScooterAtHome(scooter), directR:true}
        : {text:'E — взять самокат · F — ехать', keys:['E','F'], act:()=>this.pickUpScooter(scooter)};
      if (seat) return { text: `. / Ю — сесть: ${seat.label}`, keys: ['E'], act: () => this.toggleFurnitureSeat() };
      return null;
    }
    if (this.rideOn) return { text: `E — сойти (${this.rideOn.name})`, keys: ['E'], act: () => this.leaveRide() };
    // Door faces negative Z. The prompt is reachable outside the solid booth.
    const cabin = this.L.props.find(p => p.t === 'cabin' && Math.hypot(px - p.x, pz - (p.z - 0.7)) < 1.65 && Math.abs(this.py) < 1.5);
    if (cabin) return { text: this.state.beachOutfit ? 'E — надеть свою одежду в кабинке' : 'E — переодеться в купальные вещи', keys: ['E'], act: () => this.toggleBeachOutfit() };
    const ownCamp=parseCamp(this.state.camp);
    if(ownCamp && Math.hypot(px-ownCamp.x,pz-ownCamp.z)<3 && Math.abs(this.py-ownCamp.y)<2)return {text:'Y / E — собрать мини-лагерь ⛺',keys:['E'],act:()=>this.packCamp()};
    if(this.spawnCat?.visible && Math.abs(this.py)<2 && Math.hypot(px-this.spawnCat.position.x,pz-this.spawnCat.position.z)<CAT_TALK_DISTANCE)
      return {text:'E — поговорить с котиком Мурчиком 🐱',keys:['E'],act:()=>this.openPanel({type:'catGuide'})};
    const trunkCar = this.nearbyTrunkVehicle();
    if (trunkCar) {
      const anim = this.testTrunks.get(trunkCar);
      const opened = anim?.opening && anim.elapsed >= TRUNK_OPEN_SECONDS[anim.kind];
      return { text: this.online ? (anim?.opening ? 'E — закрыть багажник' : 'E — открыть багажник') : opened ? 'E — вещи в багажнике' : 'E — открыть багажник', keys: ['E'], act: () => this.interactTrunk(trunkCar) };
    }
    if (this.hamster?.group.visible && !this.hamsterAction && (this.online ? (!this.hamsterWorld || hamsterWorldPose(this.hamsterWorld.world,performance.now()-this.hamsterWorld.received).phase==='idle') : Date.now() >= (this.state.hamsterHiddenUntil ?? 0)) && Math.hypot(this.hamster.group.position.x-px,this.hamster.group.position.z-pz)<1.5)
      return {text:'E — погладить хомяка 🐹',keys:['E'],act:()=>this.petHamster()};
    // аттракционы парка «Ракета»
    {
      const rd = this.nearestRide(3.6);
      if (rd) return { text: `E — прокатиться: ${rd.name}${rd.price ? ` ($${rd.price})` : ''}`, keys: ['E'], act: () => this.boardRide(rd.id) };
    }
    // рекламный щит: рядом — можно прочитать и арендовать место через СМИ
    {
      const bb = this.billboardNear(7);
      if (bb) {
        const a = this.ads?.ad(bb.id);
        const price = `$${bb.price}/час`;
        return {
          text: a ? `E — щит: «${a.text}» · своё объявление (${price})` : `E — арендовать щит в СМИ (${price})`,
          keys: ['E'],
          act: () => this.openPanel({ type: 'ads' }),
        };
      }
    }
    // сюжет: дядя Вася
    const qv = this.questPeds.vasya;
    if (qv && Math.hypot(qv.x - px, qv.z - pz) < 2.4 && this.state.quest && [0, 6, 9, 12].includes(this.state.quest.step)) return { text: 'E — поговорить с дядей Васей', keys: ['E'], act: () => this.talkVasya() };
    // огород у своего деревенского дома
    for (const b of this.L.buildings) {
      if (!b.beds || Math.abs(b.x - px) > 40 || Math.abs(b.z - pz) > 40 || !this.state.properties.includes(`${b.id}:0`)) continue;
      const i = b.beds.findIndex((bd) => Math.hypot(bd.x - px, bd.z - pz) < 2.2);
      if (i >= 0) return this.plantPrompt(`${b.id}:bed:${i}`, false);
    }
    // работа: ферма «Зорька»
    if (this.job?.type === 'farm') {
      const j = this.job, F = this.L.livestock;
      if (j.stage === 'pickup' && Math.hypot(F.feed.x - px, F.feed.z - pz) < 3) {
        const next = j.fed.findIndex((f) => !f);
        return { text: 'E — взять мешок корма', keys: ['E'], act: () => { if (this.carriedScooter) { this.toast('Сначала поставьте самокат'); return; } j.stage = 'feed'; j.trough = next < 0 ? 0 : next; this.carrying = true; this.toast(`Насыпьте корм в кормушку №${j.trough + 1}`); } };
      }
      if (j.stage === 'feed') {
        // ближайшая пустая кормушка
        let best = -1, bd = 2.9;
        // кормушка — это поилка с коллайдером: считаем расстояние до её центра,
        // а не до точки у стены, иначе подойти «с юга» было невозможно
        F.troughs.forEach((t, i) => { if (j.fed[i]) return; const d = Math.hypot(t.x - px, t.z + 1.4 - pz); if (d < bd) { bd = d; best = i; } });
        if (best >= 0) return { text: `E — насыпать корм (кормушка №${best + 1})`, keys: ['E'], act: () => this.farmStep(best) };
      }
      if (j.stage === 'eggs' && Math.hypot(F.coop.x - px, F.coop.z - pz) < 3.6) return { text: 'E — собрать яйца в курятнике', keys: ['E'], act: () => { if (this.carriedScooter) { this.toast('Сначала поставьте самокат'); return; } j.stage = 'crate'; this.carrying = true; this.toast('Отнесите лоток с яйцами к ящику у конторы'); } };
      if (j.stage === 'crate' && Math.hypot(F.crate.x - px, F.crate.z - pz) < 2.6) return { text: 'E — сдать яйца', keys: ['E'], act: () => this.farmStep() };
    }
    // работа
    if (this.job?.type === 'factory') {
      const j = this.job;
      if (j.stage === 'pickup') { const p = this.L.industrial.pickup; if (Math.hypot(p.x - px, p.z - pz) < 3.5) return { text: 'E — взять деталь со склада', keys: ['E'], act: () => { if (this.carriedScooter) { this.toast('Сначала поставьте самокат'); return; } j.stage = 'load'; this.carrying = true; this.toast(`Отнесите деталь в фуру №${j.truck + 1}`); } }; }
      else { const t = this.L.industrial.trucks[j.truck]; if (Math.hypot(t.x - px, 570.5 - pz) < 3.5) return { text: `E — загрузить в фуру №${j.truck + 1}`, keys: ['E'], act: () => this.loadTruck() }; }
    }
    // машины
    let vp: Prompt | null = null;
    for (const v of this.vehicles) {
      if (!v.model.group.visible || v === this.carriedScooter) continue;
      const d = Math.hypot(v.x - px, v.z - pz) - v.spec.len * 0.3;
      if (d < 3.2 && Math.abs(v.speed) < 4) {
        const lst = v.role === 'remote' ? this.remoteListingOf(v) : null;
        if (lst) { vp = { text: `E — купить ${v.spec.name} у ${lst.r.name} за $${lst.l.price.toLocaleString('ru')}`, keys: ['E'], act: () => this.requestBuyListing(lst.r.id, lst.l) }; break; }
        const myl = v.owned ? this.listingOfUid(v.owned.uid) : null;
        if (myl) { vp = { text: `Ваше объявление: $${myl.price.toLocaleString('ru')} · E — снять с продажи`, keys: ['E'], act: () => this.unlist(myl.uid) }; break; }
        if (v.role === 'npcpuppet' || (v.role === 'remote' && !this.remoteOwnerOf(v))) continue;
        const owner = v.role === 'remote' ? this.remoteOwnerOf(v) : null;
        if (v.isScooter && v.owned && v.model.group.visible && !this.carriedScooter) {
          vp = {text:`F — сесть: ${v.spec.name} · E — взять на руки`, keys:['F','E'], act:()=>this.pickUpScooter(v)};
          break;
        }
        const label = v.role === 'rental' ? `E — арендовать самокат ($${this.state.courier?.wearing ? COURIER_SCOOTER_RATE : SCOOTER_RATE}/мин)` : v.role === 'job' && v.spec.body === 'semi' ? 'E — сесть в фуру (рейс)' : owner ? `E — сесть ${owner.taxi ? 'в такси' : 'пассажиром'} к ${owner.name}` : v.role === 'parked' ? `E — угнать: ${v.spec.name}` : (v.role === 'traffic' && v.dummy) ? `E — выкинуть водителя: ${v.spec.name}` : this.taxi?.v === v ? 'E — сесть в такси' : v.role === 'job' ? 'E — Комбайн: начать уборку поля' : v.owned ? `E — сесть: ${v.spec.name}` : v.role === 'deco' ? `${v.spec.name} — заперто` : `E — сесть: ${v.spec.name}`;
        vp = { text: label.replace(/^E —/, 'F —') + (this.nearbyPlate()?.vehicle === v ? ' · N (держать) — снять номер' : ''), keys: ['F'], act: () => this.tryEnterVehicle() };
        break;
      }
    }
    // двери зданий
    let best: Building | null = null; let bd = 2.4;
    for (const b of this.L.buildings) {
      if (b.removed || !availableInMode(b.kind, this.online) || Math.abs(b.door.x - px) > 3 || Math.abs(b.door.z - pz) > 3) continue;
      const d = Math.hypot(b.door.x - px, b.door.z - pz); if (d < bd) { bd = d; best = b; }
    }
    if (best) {
      const b = best;
      if (b.kind === 'market') return { text: 'E — Авторынок: б/у машины', keys: ['E'], act: () => this.openPanel({ type: 'market' }) };
      if (b.kind === 'casino') {
        const ok = this.state.money >= 50000;
        return { text: ok ? `E — ${b.name}: добро пожаловать 🕴` : `🕴 Фейсконтроль: вход при $${(50000).toLocaleString('ru')} на руках`, keys: ['E'], act: () => { if (!ok) { this.sound.error(); this.toast('🕴 Охранник скрещивает руки: «Дресс-код простой — пятьдесят тысяч в кармане»'); } else this.enterBuilding(b); } };
      }
      if (b.kind === 'livestock') {
        const zorka = b.name.includes('Зорька');
        return zorka
          ? { text: 'E — Ферма «Зорька»: работа на ферме', keys: ['E'], act: () => this.openPanel({ type: 'livestock' }) }
          : { text: `E — ${b.name}: сюда привозят корм`, keys: ['E'], act: () => this.toast('🪧 Это деревенский коровник') };
      }
      if (b.kind === 'farm') return { text: 'E — Агрохолдинг: работа на комбайне', keys: ['E'], act: () => this.openPanel({ type: 'farm' }) };
      if (b.enter) {
        if (b.kind === 'house' || b.kind === 'vhouse') {
          const id = `${b.id}:0`; const own = this.state.properties.includes(id); const tk = this.takenBy(id);
          if (own) { const lk = this.isLocked(id); return { text: `E — войти домой · ID ${b.id} · L — ${lk ? 'открыть 🔓' : 'запереть 🔒'}`, keys: ['E', 'L'], act: () => this.enterBuilding(b), l: () => this.toggleLock(id) }; }
          if (tk) return { text: tk.locked ? `🔒 Дом ID ${b.id} игрока ${tk.name} заперт` : `E — в гости к ${tk.name} · ID ${b.id}`, keys: ['E'], act: () => this.enterBuilding(b) };
          return { text: b.forSale ? `E — Дом ID ${b.id}: $${b.price?.toLocaleString('ru')}` : `Чужой дом ID ${b.id} — заперто`, keys: ['E'], act: () => this.enterBuilding(b) };
        }
        const government = ['police', 'hospital', 'fire', 'cityhall', 'auction', 'vadmin', 'checkpoint'].includes(b.kind);
        // Эти здания пока нельзя покупать; общая серверная собственность ещё не включена.
        const business = ['shop24', 'supermarket', 'cafe', 'pharmacy', 'gunshop', 'clothes', 'barber', 'gas', 'vshop', 'vpharmacy', 'vguntruck', 'fishshop', 'service', 'bar'].includes(b.kind);
        return { text: `E — войти: ${b.name}${government ? '' : ` · ID ${b.id}`}${business ? ' · владелец: государство' : ''}`, keys: ['E'], act: () => this.enterBuilding(b) };
      }
    }
    // бассейн: нырнуть с бортика и вылезти обратно
    for (const pool of this.L.pools) {
      const dx = Math.abs(px - pool.x) - pool.w / 2, dz = Math.abs(pz - pool.z) - pool.d / 2;
      const inIt = dx < 0 && dz < 0;
      if (inIt) {
        return {
          text: 'E — вылезти из воды', keys: ['E'], act: () => {
            this.px = pool.x + pool.w / 2 + 0.9; this.pz = pool.z; this.py = 0.34; this.dip = 0;
            this.toast('💦 Выбрались из бассейна');
          },
        };
      }
      if (Math.max(dx, dz) < 1.6 && Math.hypot(px - pool.x, pz - pool.z) < 9) {
        return {
          text: 'E — нырнуть в бассейн', keys: ['E'], act: () => {
            this.px = pool.x; this.pz = pool.z - pool.d * 0.12; this.dip = 0; this.py = 0; this.diveT = 0;
            this.toast('🏊 Вода прохладная — плывём');
            this.sound.door();
          },
        };
      }
    }
    // колодцы: можно напиться и набрать бутылку
    for (const p of this.L.props) {
      if (p.t !== 'well' || Math.abs(p.x - px) > 4 || Math.abs(p.z - pz) > 4) continue;
      if (Math.hypot(p.x - px, p.z - pz) < 2.6) {
        return {
          text: this.state.water > 92 ? 'Колодец: вода чистая, пить пока не хочется' : 'E — попить из колодца (+25 воды)',
          keys: ['E'], act: () => {
            if (this.state.water > 96) { this.toast('Вода в колодце холодная — но пить уже некуда'); return; }
            this.state.water = Math.min(100, this.state.water + 25);
            this.state.inventory.water = (this.state.inventory.water ?? 0) + 1;
            this.toast('💧 Холодная колодезная вода (+25 воды, бутылка в инвентарь)');
            this.sound.coin();
          },
        };
      }
    }
    // рыбалка: у воды с удочкой
    if (this.fishT >= 0) return { text: `🎣 Поклёвка через ${Math.ceil(this.fishT)} с — стойте у воды`, keys: [], act: () => this.toast('Ждём поклёвки…') };
    if (((this.state.inventory.rod ?? 0) > 0 || (this.state.inventory.rod_pro ?? 0) > 0) && this.nearWater())
      return { text: 'E — забросить удочку', keys: ['E'], act: () => this.castRod() };
    // городские услуги: мойка, шиномонтаж, паркомат, автомат, ломбард, доставка, садок, стоянка, запчасти
    for (const p of this.L.props) {
      const kind = SVC_PROPS[p.t];
      if (!kind) continue;
      if (Math.abs(p.x - px) > 3.4 || Math.abs(p.z - pz) > 3.4) continue;
      if (Math.hypot(p.x - px, p.z - pz) > 3.2) continue;
      return { text: 'E — ' + SVC_TITLES[kind], keys: ['E'], act: () => this.openPanel({ type: 'svc', kind }) };
    }
    // ларьки
    for (const k of this.L.kiosks) if (Math.hypot(k.x + Math.sin(k.a) * 1.8 - px, k.z + Math.cos(k.a) * 1.8 - pz) < 2.2) {
      const owner = this.kioskOwner(k.id);
      return { text: `E — Ларёк «${KIOSK_TYPES[k.type].name}» · владелец: ${owner.label}`, keys: ['E'], act: () => this.openPanel({ type: 'kiosk', id: k.id }) };
    }
    // гаражи
    for (const g of this.L.garages) if (Math.hypot(g.x - px, g.gateZ - 1.5 - pz) < 3.5) {
      const own = this.state.garages.includes(g.id);
      return { text: own ? `Гараж ID ${g.id} (ваш) — ворота открыты` : `E — Гараж ID ${g.id}: купить за $${g.price.toLocaleString('ru')}`, keys: ['E'], act: () => { if (!own) this.openPanel({ type: 'garage', id: g.id }); } };
    }
    // автобазар: места продажи
    const slotP = this.bazaarPrompt(px, pz); if (slotP) return slotP;
    for (const vd of this.L.vendors) if (Math.hypot(vd.x - px, vd.z - pz) < 2.4) return { text: 'E — Продавец: б/у машины', keys: ['E'], act: () => this.openPanel({ type: 'market' }) };
    // продавцы авторынка (у машин)
    for (const m of this.L.marketLot) if (Math.hypot(m.x - px, m.z - pz) < 14) return vp ?? { text: 'E — Авторынок: поговорить с продавцом', keys: ['E'], act: () => this.openPanel({ type: 'market' }) };
    return this.carriedScooter ? {text:'E / F — поставить самокат', keys:['E','F'], act:()=>this.putDownScooter()} : vp;
  }
  private actPrompt(action: string, label: string): Prompt {
    const b = this.L.buildings[this.state.location?.b ?? 0];
    if (action === 'exit') return { text: 'E — ' + label, keys: ['E'], act: () => this.exitInterior() };
    if (action === 'mayor_closed') return { text: 'E — кабинет мэра закрыт', keys: ['E'], act: () => this.toast('Кабинет мэра закрыт') };
    if (action === 'city_laws') return { text: 'E / У — законы города', keys: ['E'], act: () => this.openPanel({ type: 'info', title: 'Законы Лос-Города', text: 'Уважайте других жителей. Для вождения нужен паспорт и водительская лицензия. Соблюдайте ограничения скорости: в городе 100 км/ч, за городом 150 км/ч. Неоплаченные штрафы камер можно оплатить в мэрии или полиции. За преступления полиция объявляет розыск.' }) };
    if (action === 'city_fines') return { text: 'E / У — оплатить штрафы', keys: ['E'], act: () => this.openPanel({ type: 'fines' }) };
    if (action === 'notice_board') return { text: 'E / У — доска объявлений', keys: ['E'], act: () => {
      const loc=this.state.location;
      if (!loc || !Number.isSafeInteger(loc.b) || loc.b < 0) return;
      const board=`b:${loc.b}${loc.sub !== undefined ? `:s:${loc.sub}` : ''}`;
      this.openPanel({type:'notices',board});
    } };
    if (action === 'bathroom_door') return {text: this.interior?.bathDoor?.open ? 'E — закрыть дверь ванной' : 'E — открыть дверь ванной', keys:['E'], act:()=>{
      const door=this.interior?.bathDoor;if(!door)return;
      const b=door.box;
      if (door.open && this.px > b.x0-.4 && this.px < b.x1+.4 && this.pz > b.z0-.4 && this.pz < b.z1+.4) {this.toast('Отойдите от дверного проёма');return;}
      door.open=!door.open; door.pivot.rotation.y=door.open ? Math.PI/2 : 0;
      if (door.open) this.activeCol.dynamic=this.activeCol.dynamic.filter(box=>box!==b);
      else if (!this.activeCol.dynamic.includes(b)) this.activeCol.dynamic.push(b);
      this.sound.door();
    }};
    if (action === 'home_tv') return {text: this.interior?.homeTv?.isOn ? 'E — выключить телевизор' : 'E — включить телевизор', keys:['E'], act:()=>{
      const tv=this.interior?.homeTv;if(!tv)return;
      if(tv.isOn) {tv.stop();this.toast('Телевизор выключен');} else tv.start(text=>this.toast(text));
    }};
    if (action === 'counter') {
      if (this.interiorKind === 'bar') {
        return { text: 'E — меню напитков · R — смена бармена (5 гостей)', keys: ['E', 'R'],
          act: () => this.openPanel({ type: 'bar', name: b.name }), r: () => this.startShift() };
      }
      const kind = (this.interiorKind === 'gas' ? 'gas' : this.interiorKind === 'vguntruck' ? 'gunshop' : this.interiorKind === 'vpharmacy' ? 'pharmacy' : this.interiorKind) as ShopKind;
      const items = SHOP_ITEMS[kind] ?? SHOP_ITEMS.shop24;
      const hint = label.includes('ограбление') ? label : `${label} · прицелься в кассира — ограбление`;
      return { text: hint, keys: ['E', 'R'], act: () => this.openPanel({ type: 'shop', kind, title: b?.name ?? 'Магазин', items }), r: () => this.startShift() };
    }
    if (action === 'lift') return { text: `E — ${label}`, keys: ['E'], act: () => {
      const spot = this.interior?.doorSpots[this.py < 1.5 ? 'lift1' : this.py < 4.5 ? 'lift2' : 'lift0'];
      if (!spot) return;
      this.px = spot.x; this.pz = spot.z; this.py = spot.y; this.pa = spot.a; this.pvy = 0;
      this.sound.door();
    } };
    if (action === 'dj') return { text: this.discoOn ? 'E — выключить диско-свет' : 'E — включить диско-свет и музыку', keys: ['E'], act: () => this.toggleDisco() };
    if (action === 'dance') return { text: this.emote ? 'E — хватит танцевать' : 'E — зажигать на танцполе', keys: ['E'], act: () => this.danceHere() };
    if (action === 'doctorhire') return { text: this.job?.type === 'doctor' ? 'E — завершить смену врача' : 'E — нанять смену врача: приём 5 пациентов', keys: ['E'], act: () => { if (this.job?.type === 'doctor') this.quitJob(); else this.startDoctorShift(); } };
    if (action === 'diagnose') return { text: this.job?.type === 'doctor' ? 'E — осмотреть пациента (диагностика)' : 'Монитор: смена врача не начата', keys: ['E'], act: () => this.diagnosePatient() };
    if (action.startsWith('med:')) { const i = +action.slice(4); const m = MEDS[i]; return { text: `E — взять ${m ? m.name : 'препарат'}`, keys: ['E'], act: () => this.takeMed(i) }; }
    if (action === 'patient') {
      const j = this.job;
      if (!j || j.type !== 'doctor') return { text: label + ' · начните смену у регистратуры', keys: [], act: () => this.toast('Смена врача не начата — подойдите к регистратуре') };
      if (!j.cust) return { text: 'Кушетка свободна — ожидайте пациента', keys: [], act: () => this.toast('Пациент скоро подойдёт') };
      if (j.phase === 'idle') return { text: 'E — осмотреть пациента (диагностика)', keys: ['E'], act: () => this.diagnosePatient() };
      if (j.phase === 'pick') return { text: `Пациенту нужен «${MEDS[j.need].name}» · шкаф у стены · ⏱ ${Math.ceil(j.timer)} с`, keys: [], act: () => this.toast(`Нужен «${MEDS[j.need].name}»`) };
      return { text: `E — ввести препарат · ⏱ ${Math.ceil(j.timer)} с`, keys: ['E'], act: () => this.treatPatient() };
    }
    if (action === 'scooterdealer') return { text: 'E — ' + label, keys: ['E'], act: () => this.openPanel({ type: 'dealer', scooter: true }) };
    if (action === 'courierhr') return { text: 'E — курьерская служба: собеседование', keys: ['E'], act: () => this.openPanel({ type: 'courierhr' }) };
    if (action === 'officehr') return { text: 'E — ' + label, keys: ['E'], act: () => this.openPanel({ type: 'officehr' }) };
    if (action === 'homepc') return { text: 'E — Компьютер: фриланс, LosSt', keys: ['E'], act: () => this.openPanel({ type: 'pc', mode: 'home' }) };
    if (action.startsWith('pc:')) return { text: 'E — Сесть за ' + label, keys: ['E'], act: () => { if (!this.state.officeJob) { this.toast('Сначала устройтесь в отделе кадров «ЛосТех»'); return; } this.openPanel({ type: 'pc', mode: 'office' }); } };
    if (action === 'coffee') return { text: 'E — Кофе ($3, +бодрость)', keys: ['E'], act: () => { if (this.pay(3)) { this.state.energy = Math.min(100, this.state.energy + 25); this.toast('☕ Бодрит!'); } } };
    if (action === 'trucker') return { text: 'E — ' + label, keys: ['E'], act: () => this.openPanel({ type: 'trucker' }) };
    if (action === 'bath_lock' && b.kind === 'banya' && b.bathOwner !== undefined) {
      const owner = `${b.bathOwner}:0`, key = `bath:${b.bathOwner}`;
      if (!this.state.properties.includes(owner)) return { text: 'Замок бани доступен хозяину', keys: [], act: () => {} };
      return { text: `E — ${this.isLocked(key) ? 'открыть' : 'закрыть'} баню`, keys: ['E'], act: () => this.toggleBathLock(b.bathOwner!) };
    }
    if (action === 'basement') return { text: 'E — ' + label, keys: ['E'], act: () => this.enterBasement(b) };
    // ---------- ШАХТА «ЧЁРНАЯ ЖИЛА» ----------
    if (action === 'mine_uniform') return { text: 'E — ' + label, keys: ['E'], act: () => this.mineHire() };
    if (action === 'mine_down') return { text: 'E — Спуститься в забой · L — наверх', keys: ['E', 'L'], act: () => this.mineLift(true), l: () => this.mineLift(false) };
    if (action === 'mine') return { text: 'E — ' + label, keys: ['E'], act: () => this.mineSwing() };
    if (action === 'gamble') return { text: 'E — ' + label, keys: ['E'], act: () => this.openPanel({ type: 'casino', name: b.name }) };
    if (action === 'casino_slot') return {text:'E — игровой автомат',keys:['E'],act:()=>this.openPanel({type:'svc',kind:'slot'})};
    if (action === 'roulette') return {text:'E — рулетка',keys:['E'],act:()=>this.openPanel({type:'roulette',name:b.name})};
    if (action === 'casino_bar') return {text:'E — бар казино',keys:['E'],act:()=>this.openPanel({type:'bar',name:b.name,casino:true})};
    if (action === 'mine_cart') return { text: 'E — ' + label + (this.state.mineCoal ? ` (в забое: ${this.state.mineCoal} т)` : ''), keys: ['E'], act: () => this.mineLoadCart() };
    if (action === 'water') return { text: 'E — умыться и напиться из крана', keys: ['E'], act: () => { this.state.water = Math.min(100, this.state.water + 20); this.toast('💧 Вода из крана (+20)'); } };
    if (action.startsWith('pot:')) return this.plantPrompt(`${b.id}:pot:${action.slice(4)}`, true, this.interiorKind === 'greenhouse');
    if (action === 'bed') return { text: 'E — ' + label, keys: ['E'], act: () => { this.lying = true; this.toast('Вы отдыхаете. Бодрость восстанавливается (I — холодильник)'); } };
    if (action === 'fridge') return { text: 'E — ' + label, keys: ['E'], act: () => this.openPanel({ type: 'inventory' }) };
    if (action.startsWith('apt:')) {
      const u = +action.slice(4); const order=this.courierActiveOrder();
      if (order?.stage==='drop' && order.to===b.id && order.unit===u && this.interiorKind==='hall') {
        const pct=this.courierHold?.id===order.id ? Math.min(100,Math.round(this.courierHold.t/COURIER_HOLD_SECONDS*100)) : 0;
        return {text:`Удерживайте E — вручить заказ · квартира ${u+1}${pct ? ` (${pct}%)` : ''}`,keys:['E'],hold:true,act:()=>{}};
      }
      const id = `${b.id}:${u}`; const own = this.state.properties.includes(id); const tk = this.takenBy(id);
      if (own) { const lk = this.isLocked(id); return { text: `E — войти в квартиру ${u + 1} · L — ${lk ? 'открыть 🔓' : 'запереть 🔒'}`, keys: ['E', 'L'], act: () => this.enterApartment(b, u), l: () => this.toggleLock(id) }; }
      if (tk) return { text: tk.locked ? `🔒 Квартира ${u + 1} игрока ${tk.name} заперта` : `E — в гости к ${tk.name} (кв. ${u + 1})`, keys: ['E'], act: () => this.enterApartment(b, u) };
      return { text: `Квартира ${u + 1} продаётся · E — купить ($${this.unitPrice(b, u).toLocaleString('ru')})`, keys: ['E'], act: () => this.enterApartment(b, u) };
    }
    if (action.startsWith('mallshop:')) { const [, k, i] = action.split(':'); return { text: 'E — ' + label, keys: ['E'], act: () => this.enterMallShop(b, k as InteriorKind, +i) }; }
    const simple: Record<string, () => void> = {
      clothes: () => this.openPanel({ type: 'clothes' }), barber: () => this.openPanel({ type: 'barber' }), hospital: () => this.openPanel({ type: 'hospital' }),
      police: () => this.openPanel({ type: 'police', title: 'Полиция' }), cityhall: () => this.openPanel({ type: 'cityhall' }), bank: () => this.openPanel({ type: 'bank' }),
      dealer: () => this.openPanel({ type: 'dealer' }), factory: () => this.openPanel({ type: 'factory' }), vadmin: () => this.openPanel({ type: 'vadmin', village: b.village ?? '' }),
      'service-info': () => this.openPanel({ type: 'info', title: 'Автосервис', text: 'Подъезжайте на своей машине к воротам автосервиса и нажмите E — откроется меню ремонта и тюнинга.' }),
      'fire-info': () => this.openPanel({ type: 'info', title: 'Пожарная часть', text: 'Случайные пожары в городе отключены. Вызов пожарной службы доступен в телефоне.' }),
    };
    return { text: 'E — ' + label, keys: ['E'], act: simple[action] ?? (() => {}) };
  }
  issueCityDocument(kind: DocumentKind) {
    const loc = this.state.location;
    if (!loc || this.L.buildings[loc.b]?.kind !== 'cityhall') { this.toast('Документы выдают в мэрии'); return; }
    if (this.economyLabPaused) { this.toast('Дождитесь восстановления состояния'); return; }
    const result = purchaseDocument(this.state, kind);
    if (result === 'passport_required') { this.toast('Сначала получите паспорт'); return; }
    if (result === 'already') { this.toast('Документ уже получен'); return; }
    if (result === 'not_enough') { this.toast('Недостаточно денег'); this.sound.error(); return; }
    if (result !== 'issued') { this.toast('Не удалось оформить документ'); return; }
    const names = { passport: 'Паспорт', driver: 'Водительская лицензия', weapon: 'Лицензия на оружие' };
    this.sound.coin(); this.toast(`${names[kind]}: оформлено за $${DOCUMENT_PRICES[kind]}`); this.save();
  }
  unitPrice(b: Building, u: number) { return (b.price ?? 12500) + (b.kind === 'apartment' ? u * 700 : 0); }
  // ================= МАГАЗИНЫ / ПРЕДМЕТЫ =================
  buy(itemId: string, qty = 1) {
    const it = ITEMS[itemId]; if (!it) return;
    if ((itemId==='camp_kit' || itemId==='flashlight') && (qty!==1 || this.state.inventory[itemId]>0 || (itemId==='camp_kit' && !!parseCamp(this.state.camp)))) { this.toast('Этот предмет у вас уже есть'); return; }
    if (it.weapon && WEAPONS[it.weapon] && !WEAPONS[it.weapon].melee && !this.state.documents?.weapon) { this.toast('Для покупки огнестрельного оружия нужна лицензия в мэрии'); return; }
    const cost = it.price * qty;
    if (this.state.money < cost) { this.toast('Недостаточно денег'); this.sound.error(); return; }
    if (it.weapon && this.state.inventory[itemId]) { this.toast('Это оружие у вас уже есть'); return; }
    this.state.money -= cost;
    if (itemId === 'water') this.questEvent('water');
    if (it.ammo) { const at = it.ammoType ?? 'p'; (this.state.ammoBy ??= {})[at] = (this.state.ammoBy[at] ?? 0) + it.ammo * qty; }
    else this.state.inventory[itemId] = (this.state.inventory[itemId] ?? 0) + qty;
    this.sound.coin(); this.toast(`Куплено: ${it.name}${qty > 1 ? ' ×' + qty : ''}`);
    if(itemId==='camp_kit' || itemId==='flashlight')this.save();
  }
  useItem(id: string, fromFridge = false) {
    const src = fromFridge ? this.homeFridge() : this.state.inventory;
    if (!src || !src[id]) return;
    const it = ITEMS[id];
    if(id==='camp_kit' && !fromFridge){this.placeCamp();return;}
    if(id==='flashlight' && !fromFridge){this.flashlightOn=!this.flashlightOn;this.toast(this.flashlightOn?'🔦 Фонарик включён':'🔦 Фонарик выключен');this.closePanel();return;}
    if (id === 'mask' && !fromFridge) { this.toggleMask(); return; }
    if (!fromFridge && speakerById(id)) { this.installHomeSpeaker(id); return; }
    if (it.weapon) { this.setWeapon(it.weapon); this.closePanel(); return; }
    // канистра и запчасти: ставим у своей машины, предмет тратится только при успехе
    if (it.fuel || it.part) {
      if (!this.useCarPart(id, it)) return;
      src[id]--; if (!src[id]) delete src[id];
      this.save(); return;
    }
    src[id]--; if (!src[id]) delete src[id];
    const s = this.state;
    if (it.food) s.food = clamp(s.food + it.food, 0, 100);
    if (it.drink) s.water = clamp(s.water + it.drink, 0, 100);
    if (it.energy) s.energy = clamp(s.energy + it.energy, 0, 100);
    if (it.health) s.health = clamp(s.health + it.health, 0, 100);
    if (it.drug) { this.drugT = 50; this.dizzyT = 55; this.toast('🍁 Вас накрыло… мир плывёт и переливается'); this.sound.crackle(); }
    else if (it.seed) { this.toast('Семена сажают на грядку у деревенского дома (подвал — для «Дурмана»)'); src[id] = (src[id] ?? 0) + 1; return; }
    if (it.smoke) { this.smokeT = 8; this.dizzyT = 22; this.player.setItem('cig'); this.toast('Вы закурили… голова кружится'); }
    else this.toast(`${it.icon} ${it.name}`);
  }
  dropItem(id: string) { const inv = this.state.inventory; if (!inv[id]) return; inv[id]--; if (!inv[id]) delete inv[id]; if(id==='flashlight' && !inv[id])this.flashlightOn=false; if (id === this.weapon) this.setWeapon('fists'); this.ensureOwnedMask(); this.toast(`Выброшено: ${ITEMS[id].name}`); }
  private placeCamp() {
    if(!this.state.inventory.camp_kit)return;
    if(parseCamp(this.state.camp)){this.toast('Сначала соберите установленный лагерь');return;}
    if(this.interior || this.inVeh || this.rideRemote || this.rideOn){this.toast('Лагерь можно поставить только пешком на улице');return;}
    if(!campOutsideCity(this.px,this.pz,this.L.villages)){this.toast('Лагерь можно ставить только за городом или в деревнях');return;}
    const ground=this.col.groundAt(this.px,this.pz,this.py,.5,.2);
    if(Math.abs(this.py-ground)>.7 || this.isWater(this.px,this.pz) || Math.abs(this.px-this.L.river.center(this.pz))<this.L.river.half){this.toast('Найдите сухое место на земле');return;}
    const a=Math.atan2(Math.sin(this.pa),Math.cos(this.pa)),fx=this.px+2.2*Math.cos(a),fz=this.pz-2.2*Math.sin(a);
    const blocked=(x:number,z:number,r:number)=>this.col.query(x,z,r).some(b=>b.y1>ground+.5 && b.y0<ground+1.8);
    if(blocked(this.px,this.pz,1.1) || blocked(fx,fz,.7) || Math.abs(this.col.groundAt(fx,fz,ground,.5,.2)-ground)>.5 || this.isWater(fx,fz) || Math.abs(fx-this.L.river.center(fz))<this.L.river.half){this.toast('Здесь мало места для палатки и костра');return;}
    const camp=parseCamp({x:this.px,y:ground,z:this.pz,a});if(!camp){this.toast('Здесь нельзя поставить лагерь');return;}
    this.state.camp=camp;this.state.inventory.camp_kit--;if(!this.state.inventory.camp_kit)delete this.state.inventory.camp_kit;
    this.save();this.closePanel();this.toast('⛺ Лагерь установлен. Рядом нажмите Y или E, чтобы собрать');
  }
  private packCamp() {
    const camp=parseCamp(this.state.camp);
    if(!camp || this.interior || this.inVeh || this.rideRemote || Math.hypot(this.px-camp.x,this.pz-camp.z)>3 || Math.abs(this.py-camp.y)>2)return;
    this.state.camp=null;this.state.inventory.camp_kit=(this.state.inventory.camp_kit??0)+1;
    this.save();this.toast('⛺ Лагерь собран в инвентарь');
  }
  private updateCampingVisuals() {
    const now=performance.now(),wanted=new Map<number,CampPosition>();
    const own=parseCamp(this.state.camp);if(own)wanted.set(-1,own);
    if(this.online && this.net?.sessionReady)for(const p of this.net.others()){
      if(p.st && now-p.stT<15000){const camp=parseCamp(p.st.camp);if(camp)wanted.set(p.id,camp);}
    }
    for(const [id,visual] of this.campVisuals)if(!wanted.has(id)){disposeCamp(visual.group);this.campVisuals.delete(id);}
    for(const [id,camp] of wanted){
      let visual=this.campVisuals.get(id);const key=JSON.stringify(camp);
      if(!visual){visual={key,group:makeCamp()};this.scene.add(visual.group);this.campVisuals.set(id,visual);}
      if(visual.key!==key)visual.key=key;
      visual.group.position.set(camp.x,camp.y,camp.z);visual.group.rotation.y=camp.a;
      visual.group.visible=!this.interior && Math.hypot(camp.x-this.px,camp.z-this.pz)<this.drawDist();
      const flame=visual.group.getObjectByName('flame');if(flame)flame.scale.y=1+.12*Math.sin(now*.01+id);
    }
    if(!(this.state.inventory.flashlight>0))this.flashlightOn=false;
    const enabled=this.flashlightOn && !this.inVeh && !this.rideRemote && !this.rideOn && !this.camMode;
    if(enabled && this.weapon==='fists' && this.fishT<0 && this.smokeT<=0 && !this.carrying && (this.player.item==='fists'||this.player.item==='none'))this.player.setItem('flashlight');
    if(!enabled && this.player.item==='flashlight')this.player.setItem(this.weapon);
    if(enabled && !this.flashlightLight){this.flashlightLight=this.makeFlashlightLight();}
    if(this.flashlightLight){this.flashlightLight.visible=!!enabled;if(enabled)this.positionFlashlight(this.flashlightLight,this.px,this.py,this.pz,this.pa);}
    const active=new Set<number>();
    if(this.online && this.net?.sessionReady)for(const p of this.net.others()){
      const st=p.st,r=this.remotes.get(p.id);
      if(!st || now-p.stT>=15000 || st.fl!==1 || !r?.visible || r.inVeh)continue;
      active.add(p.id);let light=this.remoteFlashlights.get(p.id);
      if(!light){light=this.makeFlashlightLight();this.remoteFlashlights.set(p.id,light);}
      light.visible=true;this.positionFlashlight(light,r.x,r.y,r.z,r.a);
    }
    for(const [id,light] of this.remoteFlashlights)if(!active.has(id)){light.removeFromParent();light.target.removeFromParent();light.dispose();this.remoteFlashlights.delete(id);}
  }
  private makeFlashlightLight() {
    const light=new THREE.SpotLight(0xfff4d5,35,24,.32,.6,2);this.scene.add(light,light.target);return light;
  }
  private positionFlashlight(light:THREE.SpotLight,x:number,y:number,z:number,a:number) {
    const dx=Math.sin(a),dz=Math.cos(a);light.position.set(x,y+1.25,z);light.target.position.set(x+dx*12,y+.5,z+dz*12);
  }
  homeId(): string | null {
    const loc = this.state.location; if (!loc) return null;
    const b = this.L.buildings[loc.b];
    if (b.kind === 'apartment' && loc.unit !== undefined) return `${b.id}:${loc.unit}`;
    if ((b.kind === 'house' || b.kind === 'vhouse') && this.state.properties.includes(`${b.id}:0`)) return `${b.id}:0`;
    return null;
  }
  homeSpeaker():string|null { const h=this.homeId(); return h && this.state.properties.includes(h) ? this.state.homeSpeakers?.[h] ?? null : null; }
  private syncHomeSpeakerVisual() {
    const interior=this.interior; if(!interior)return;
    const old=interior.group.getObjectByName('installed-home-speaker');
    if(old)disposeHomeSpeaker(old);
    const speaker=speakerById(this.homeSpeaker());
    const desk=interior.acts.find(a=>a.action==='homepc'); if(!speaker||!desk)return;
    interior.group.add(makeHomeSpeaker(speaker,desk));
  }
  installHomeSpeaker(id:string):boolean {
    const speaker=speakerById(id), h=this.homeId(), inv=this.state.inventory;
    if (!this.interior?.acts.some(a=>a.action==='homepc') || !h || !this.state.properties.includes(h)) { this.toast('Колонку можно установить только у компьютера в своём доме или квартире'); return false; }
    if (!speaker || !(inv[id]>0)) { this.toast('Сначала купите колонку'); return false; }
    const installed=this.state.homeSpeakers?.[h];
    if (installed===id) { this.toast('Эта колонка уже установлена'); return false; }
    inv[id]--; if(!inv[id])delete inv[id];
    if (speakerById(installed)) inv[installed!]=(inv[installed!]??0)+1;
    (this.state.homeSpeakers??={})[h]=id;this.syncHomeSpeakerVisual();this.save();this.toast(`🔊 Установлена колонка ${speaker.name}`);return true;
  }
  removeHomeSpeaker():boolean {
    const h=this.homeId(); if(!this.interior?.acts.some(a=>a.action==='homepc') || !h || !this.state.properties.includes(h))return false;
    const id=this.state.homeSpeakers?.[h]; if(!speakerById(id))return false;
    delete this.state.homeSpeakers![h];this.state.inventory[id!]=(this.state.inventory[id!]??0)+1;this.syncHomeSpeakerVisual();this.save();this.toast('🔊 Колонка убрана в инвентарь');return true;
  }
  homeFridge(): Record<string, number> | null { const h = this.homeId(); if (!h) return null; return (this.state.fridges[h] ??= {}); }
  toFridge(id: string) { const f = this.homeFridge(); const inv = this.state.inventory; if (!f || !inv[id]) return; if (!ITEMS[id].fridge) { this.toast('Это нельзя положить в холодильник'); return; } inv[id]--; if (!inv[id]) delete inv[id]; f[id] = (f[id] ?? 0) + 1; }
  fromFridge(id: string) { const f = this.homeFridge(); if (!f || !f[id]) return; f[id]--; if (!f[id]) delete f[id]; this.state.inventory[id] = (this.state.inventory[id] ?? 0) + 1; }
  // ================= РАБОТА =================
  /** диско-свет в баре: меняет цвет и яркость ламп, гости пускаются в пляс */
  toggleDisco() {
    if (this.interiorKind !== 'bar') { this.toast('Диско-свет есть только в барах'); return; }
    this.discoOn = !this.discoOn;
    const lights: THREE.Light[] = this.interior?.lights ?? [];
    const palette = [0xa855f7, 0x22d3ee, 0xf472b6, 0xfacc15];
    lights.forEach((l, i) => {
      const any = l as THREE.PointLight;
      if (!any.color) return;
      any.color.setHex(this.discoOn ? palette[i % palette.length] : 0xfff1d6);
      any.intensity = this.discoOn ? 2.2 : 1.1;
    });
    for (const p of this.peds.peds) {
      if (p.role === 'customer' || p.role === 'shopper' || p.role === 'dancer') {
        p.role = 'dancer';
        p.state = this.discoOn ? 'dance' : 'idle';
      }
    }
    this.toast(this.discoOn ? '🪩 Диско включено — танцпол ожил' : 'Диско выключено');
    this.sound.click();
  }
  /** переливание диско-света каждый кадр: цвет и яркость плавно бегут по лампам */
  private pulseDisco() {
    const lights = this.interior?.lights ?? [];
    if (!lights.length) return;
    const t = performance.now() / 1000;
    const palette = [0xa855f7, 0x22d3ee, 0xf472b6, 0xfacc15];
    lights.forEach((l, i) => {
      const p = l as THREE.PointLight;
      if (!p.color) return;
      const h = palette[(i + Math.floor(t * 1.6)) % palette.length];
      p.color.setHex(h);
      p.intensity = 1.6 + 0.9 * (0.5 + 0.5 * Math.sin(t * 6 + i));
    });
  }
  /** танец: случайная поза из 12, повторное нажатие — остановка */
  danceHere() {
    if (this.emote) { this.emote = null; this.toast('Хватит танцевать'); return; }
    const i = 1 + Math.floor(Math.random() * 12);
    this.emote = { id: ('dance' + i) as Pose, t0: performance.now() };
    this.toast(`💃 Танец №${i} — зажигаем!`);
  }
  /** напиток из бара: цена, эффект, лёгкое опьянение */
  drink(id: string) {
    const d = BAR_DRINKS.find((x) => x.id === id); if (!d) return;
    if (!this.pay(d.price)) return;
    this.state.energy = Math.min(100, this.state.energy + d.energy);
    this.state.health = clamp(this.state.health + d.health, 1, 100);
    this.state.food = Math.min(100, this.state.food + 4);
    this.state.water = Math.min(100, this.state.water + 8);
    if (d.buzz > 0) { this.buzzT = Math.max(this.buzzT, d.buzz); this.toast(`${d.name} — ${d.text}. За руль лучше не садиться`); }
    else this.toast(`${d.name} — ${d.text}`);
    this.sound.click();
  }
  // ================= ГАРДЕРОБ =================
  /** Кабинка хранит снятый комплект отдельно, пока игрок плавает. */
  toggleBeachOutfit() {
    if (!this.state.beachOutfit && this.state.courier?.wearing) this.undressCourier();
    const result = changeBeachOutfit(this.state);
    this.syncCourierVisual();
    this.player.setLook(this.state.look); this.player.setWet(wetClothingFlags(this.state));
    this.netN = 0; this.save(); this.sound.door();
    this.toast(result === 'swim' ? 'Переоделись для пляжа. Одежда осталась в кабинке' : 'Снова надели свою одежду');
  }
  /** купленная одежда; базовые вещи доступны сразу */
  wardrobe(): string[] {
    const w = (this.state.wardrobe ??= []);
    for (const b of ['tshirt', 'tank', 'jeans', 'shorts']) if (!w.includes(b)) w.push(b);
    return w;
  }
  addWardrobe(id?: string) {
    if (!id) return;
    const w = this.wardrobe();
    if (!w.includes(id)) w.push(id);
  }
  /** начать/продолжить смену за стойкой (бар, кафе, магазин) */
  startShift() {
    if (this.job) { this.toast('Сначала завершите текущую работу'); return; }
    const loc = this.state.location; if (!loc) return;
    this.job = { type: 'shift', b: loc.b, served: 0, cust: null, stage: 'enter', t: 1 };
    this.toast('Смена началась: обслужите 5 покупателей (E у кассы)');
  }
  private updateShift(dt: number) {
    const j = this.job; if (!j || j.type !== 'shift' || !this.interior) return;
    const counter = this.interior.acts.find((a) => a.action === 'counter'); if (!counter) return;
    j.t -= dt;
    if (!j.cust && j.t <= 0 && j.stage === 'enter') {
      const sp = this.interior.spawn;
      j.cust = this.peds.addStatic(randomLook(), sp.x, sp.z, Math.PI, 'customer');
    }
    const c = j.cust; if (!c) return;
    const tx = j.stage === 'leave' ? this.interior.spawn.x : counter.x, tz = j.stage === 'leave' ? this.interior.spawn.z + 0.5 : counter.z + 0.2;
    const dx = tx - c.x, dz = tz - c.z, d = Math.hypot(dx, dz);
    if (d > 0.2) {
      // покупатель обходит витрины и прилавки, а не идёт сквозь них
      const base = Math.atan2(dx, dz), st = Math.min(d, 1.6 * dt);
      const blocked = (x: number, z: number) => this.activeCol.query(x, z, 0.32).some((b) => b.y1 > 0.5);
      let moved = false;
      for (const off of [0, 0.55, -0.55, 1.15, -1.15, 1.7, -1.7]) {
        const nx = c.x + Math.sin(base + off) * st, nz = c.z + Math.cos(base + off) * st;
        if (blocked(nx, nz)) continue;
        c.a = base + off * 0.6; c.x = nx; c.z = nz; moved = true; break;
      }
      if (!moved) c.a = base + 1.9;
      if (j.t < -14) { c.x = tx; c.z = tz; }   // совсем застрял — подходим к прилавку
      c.phase += dt * 6; c.char.pose('walk', 0, c.phase); c.char.root.position.set(c.x, 0, c.z); c.char.root.rotation.y = c.a; c.state = 'gone'; c.char.root.visible = true;
    }
    else if (j.stage === 'enter') { j.stage = 'wait'; c.a = Math.PI; }
    else if (j.stage === 'leave') { this.peds.removePed(c); j.cust = null; j.stage = 'enter'; j.t = 2; }
    if (j.stage === 'wait') { c.char.pose('idle', performance.now() / 1000); c.char.root.position.set(c.x, 0, c.z); c.char.root.rotation.y = Math.PI; c.char.root.visible = true; }
  }
  startDoctorShift() {
    if (this.job) { this.toast('Сначала завершите текущую работу'); return; }
    const loc = this.state.location; if (!loc) return;
    this.job = { type: 'doctor', served: 0, phase: 'idle', need: -1, timer: 0, cust: null, t: 1.5 };
    this.toast('Смена врача: осмотрите пациента на кушетке (E), возьмите препарат в шкафу и введите его пациенту');
  }
  private spawnPatient(bed: { x: number; z: number }) {
    const j = this.job; if (!j || j.type !== 'doctor') return;
    const p = this.peds.addStatic(randomLook(), bed.x, bed.z, Math.PI / 2, 'patient');
    p.state = 'lie'; p.y = 0.52; p.char.root.visible = true;
    j.cust = p; j.phase = 'idle'; j.timer = 0;
    this.toast('Пациент на кушетке. E — осмотр');
  }
  /** диагностика: показываем симптомы и запускаем таймер */
  diagnosePatient() {
    const j = this.job;
    if (!j || j.type !== 'doctor') { this.toast('Смена врача не начата — начните её у регистратуры'); return; }
    if (!j.cust) { this.toast('Пациента пока нет — подождите'); return; }
    if (j.phase !== 'idle') { this.toast(j.phase === 'pick' ? `Нужен препарат: ${MEDS[j.need].name}` : 'Препарат выбран — введите его пациенту (E у кушетки)'); return; }
    j.need = Math.floor(this.rng.next() * MEDS.length);
    j.phase = 'pick';
    j.timer = Math.max(26, 44 - j.served * 3);
    this.toast(`Осмотр: ${MEDS[j.need].sym}. Возьмите «${MEDS[j.need].name}» в шкафу`);
  }
  /** взять препарат из шкафа; ошибка отнимает время */
  takeMed(i: number) {
    const j = this.job; const m = MEDS[i]; if (!m) return;
    if (!j || j.type !== 'doctor') { this.toast('Вы не на смене врача'); return; }
    if (!j.cust) { this.toast('Сначала дождитесь пациента'); return; }
    if (j.phase === 'treat') { this.toast('Препарат уже выбран — подойдите к пациенту'); return; }
    if (j.phase !== 'pick') { this.toast('Сначала осмотрите пациента (E у кушетки)'); return; }
    if (i === j.need) { j.phase = 'treat'; this.toast(`Взято: ${m.name}. Введите препарат пациенту (E у кушетки)`); }
    else { j.timer = Math.max(5, j.timer - 10); this.toast(`«${m.name}» не подходит. Пациенту хуже, время идёт (−10 с)`); }
  }
  /** ввести препарат: закрываем приём */
  treatPatient() {
    const j = this.job;
    if (!j || j.type !== 'doctor') { this.toast('Смена врача не начата'); return; }
    if (!j.cust || j.phase !== 'treat') { this.toast('Нужны диагностика и верный препарат'); return; }
    const c = j.cust;
    j.served++; this.state.money += 60; this.sound.coin();
    this.peds.removePed(c); j.cust = null; j.phase = 'idle'; j.timer = 0; j.t = 2.5;
    if (j.served >= 5) { this.state.money += 150; this.toast('Смена врача окончена: $60×5 + бонус $150'); this.job = null; }
    else this.toast(`Пациент вылечен: +$60 (${j.served}/5)`);
  }
  private updateDoctor(dt: number) {
    const j = this.job; if (!j || j.type !== 'doctor' || !this.interior) return;
    const bed = this.interior.acts.find((a) => a.action === 'patient'); if (!bed) return;
    if (j.cust && !this.peds.peds.includes(j.cust)) { j.cust = null; j.phase = 'idle'; j.timer = 0; j.t = 1; }
    if (!j.cust) { j.t -= dt; if (j.t <= 0) this.spawnPatient(bed); return; }
    if (j.phase === 'pick' || j.phase === 'treat') {
      j.timer -= dt;
      if (j.timer <= 0) {
        this.peds.removePed(j.cust); j.cust = null; j.phase = 'idle'; j.t = 3; j.timer = 0;
        this.toast('Пациент ушёл, не дождавшись помощи — без оплаты');
      }
    }
  }
  private serveCustomer() {
    const j = this.job; if (!j || j.type !== 'shift' || j.stage !== 'wait') return;
    j.served++; j.stage = 'leave'; this.state.money += 35; this.sound.coin();
    if (j.served >= 5) { this.state.money += 80; this.toast('Смена завершена! $35×5 + бонус $80'); if (j.cust) { const c = j.cust; setTimeout(() => this.peds.peds.includes(c) && this.peds.removePed(c), 3000); } this.job = null; }
    else this.toast(`Покупатель обслужен: +$35 (${j.served}/5)`);
  }
  /** Перестрелка рядом: НПС за рулём жмёт газ до 100 км/ч, уходит от опасности
   *  и не смотрит на светофоры. Когда уехал далеко или время вышло — снова обычная езда. */
  trafficPanic(x: number, z: number, r = 50) {
    let n = 0;
    for (const v of this.vehicles) {
      if (!v.ai || v === this.inVeh || v.role !== 'traffic') continue;
      if (Math.hypot(v.x - x, v.z - z) > r) continue;
      v.ai.panic(x, z, 6 + Math.random() * 4);
      if (v.dummy) v.model.setHazard(true);
      n++;
    }
    return n;
  }
  /** пед под перекрестием (лучим из камеры) */
  private aimPed(maxD = 40): import('./npc').Ped | null {
    const C = this.camera.position; const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
    const hit = this.peds.shoot(C.x, C.y, C.z, d.x, d.y, d.z, maxD);
    return hit ? hit.ped : null;
  }
  /** навёл ствол на прохожего — он пугается (кассир поднимает руки) */
  private updateAimFear(dt: number) {
    this.fearCd = Math.max(0, this.fearCd - dt);
    if (this.fearCd > 0) return;
    if (!this.combat.gunOut || this.rob) return;
    this.fearCd = 0.25;
    const C = this.camera.position; const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
    const ped = this.peds.scareAt(C.x, C.y, C.z, d.x, d.y, d.z, 42);
    if (ped && Math.hypot(ped.x - this.px, ped.z - this.pz) < 5.5) this.sound.click();
  }
  /**
   * Ограбление без кнопки: держим ствол на кассире — он нервно достаёт кассу.
   * Навёлся и держишь -> руки вверх (0.9 с) -> трясущимися руками выгребает деньги (2.5 с).
   */
  private updateRobbery(dt: number) {
    const r = this.rob;
    if (!r) {
      if (!this.combat.gunOut) return;
      const ped = this.aimPed(9);
      if (!ped || ped.role !== 'cashier' || !ped.active) return;
      if (Math.hypot(ped.x - this.px, ped.z - this.pz) > 7) return;
      // держим прицел — накапливаем «давление»
      this.robHold += dt;
      if (this.robHold > 0.9) {
        this.robHold = 0;
        if (!this.beginRob(ped)) return;
      } else if (this.robHold > 0.15) {
        ped.state = 'hands'; ped.timer = Math.max(ped.timer, 2);
        return;
      }
      return;
    }
    this.robHold = 0;
    r.t += dt;
    const ped = r.ped;
    if (!this.peds.peds.includes(ped) || ped.state === 'down' || ped.state === 'gone') { this.rob = null; return; }
    const near = Math.hypot(ped.x - this.px, ped.z - this.pz) < 9;
    const aimed = this.combat.gunOut && this.aimPed(9) === ped && near;
    if (r.phase === 'hold') {
      ped.state = 'hands'; ped.timer = Math.max(ped.timer, 2);
      if (!aimed) { r.lost += dt; if (r.lost > 1.1) { this.rob = null; ped.state = 'stand'; this.toast('Кассир выдохнул: ты опустил ствол'); } }
      else r.lost = 0;
      if (r.t > 1.0) {
        r.phase = 'dump'; r.t = 0;
        const ct = this.interior?.acts.find((a) => a.action === 'counter');
        const src = new THREE.Vector3(ct ? ct.x : ped.x, 1.15, ct ? ct.z - 0.6 : ped.z);
        this.cashFx = { left: r.cash, per: Math.max(12, Math.ceil(r.cash / 20)), src, next: 0.35 };
        this.addWanted(1, 'Ограбление кассы');
        this.sound.tick();
        this.toast(`💰 Кассир трясущимися руками выгребает $${r.cash} из кассы…`);
      }
      return;
    }
    if (r.phase === 'dump') {
      ped.state = 'hands'; ped.timer = Math.max(ped.timer, 3);
      if (!this.cashFx && !this.flyBills.length && r.t > 1) {
        r.phase = 'done';
        ped.timer = 12;
        this.toast(`🏃 Уходите! Розыск ${'★'.repeat(this.state.wanted)}`);
        this.sound.shot(0.4);
      }
      return;
    }
    // done: кассир понемногу приходит в себя
    if (r.t > 4) { this.rob = null; }
  }
  /** начать ограбление конкретного кассира; false — если касса пуста */
  private beginRob(ped: import('./npc').Ped): boolean {
    const gun = this.ownedWeapons().find((w) => w !== 'fists' && WEAPONS[w] && !WEAPONS[w].melee);
    if (!gun) { this.toast('Нужен огнестрел — с ножом кассир не испугается'); return false; }
    const loc = this.state.location;
    const last = loc ? this.robbedAt.get(loc.b) ?? -1e9 : -1e9;
    if (loc && performance.now() - last < 5 * 60 * 1000) { this.toast('Касса пуста — эту точку недавно грабили (5 минут)'); return false; }
    if (loc) this.robbedAt.set(loc.b, performance.now());
    const cash = 300 + Math.floor(this.rng.next() * 1300);
    ped.state = 'hands'; ped.timer = 12;
    for (const p of this.peds.peds) if (p.kind === 'static' && p.role === 'cashier' && p !== ped) { p.state = 'hands'; p.timer = 9; }
    this.rob = { ped, t: 0, phase: 'hold', hold: 0, lost: 0, cash };
    this.cashFx = null;
    this.sound.click();
    this.toast('😨 Кассир поднял руки — держи ствол на нём');
    return true;
  }
  factoryHire() {
    if (this.job && this.job.type !== 'factory') { this.toast('Сначала завершите текущую работу'); return; }
    if (this.job?.type === 'factory') { this.job = null; this.carrying = !!this.carriedScooter; this.toast('Вы уволились со смены'); return; }
    this.job = { type: 'factory', stage: 'pickup', truck: Math.floor(this.rng.next() * 3), trips: 0 };
    this.toast('Вы приняты на смену! Заберите деталь на складе (жёлтый маркер)');
  }
  private loadTruck() {
    const j = this.job; if (!j || j.type !== 'factory') return;
    j.trips++; this.carrying = false; this.state.money += 120; this.sound.coin();
    if (j.trips >= 6) { this.state.money += 400; this.toast('Смена окончена! 6 рейсов × $120 + бонус $400'); this.job = null; return; }
    j.truck = Math.floor(this.rng.next() * 3); j.stage = 'pickup';
    this.toast(`Рейс ${j.trips}/6: +$120. Следующая деталь — в фуру №${j.truck + 1}`);
  }
  /** The work listing points to the business centre; it never grants an order. */
  startCourier() {
    const p = this.playerWorldPos();
    const office = this.L.buildings.filter(b => b.kind === 'office' && b.enter && !b.removed)
      .sort((a,b) => Math.hypot(a.door.x-p.x,a.door.z-p.z)-Math.hypot(b.door.x-p.x,b.door.z-p.z))[0];
    if (!office) { this.toast('Бизнес-центр не найден'); return; }
    this.destination = {x:office.door.x,z:office.door.z};
    this.toast('📦 Маршрут к курьерской службе в бизнес-центре. Пройдите собеседование у стойки');
  }
  private courierReady(): boolean {
    if (this.disposed || this.initializing || this.offlineWalk || this.economyLabPaused || this.bankSync || this.onlineExitPending
      || (this.onlineRequired && !this.online) || (this.online && (!this.net?.sessionReady || !this.net.accountSaved))) {
      this.toast('Дождитесь подключения и подтверждения сохранения'); return false;
    }
    // Older Colab builds cannot reject a stale account snapshot after an admin
    // cash change. Do not start an online job whose payout could be lost or
    // repeated; existing orders remain untouched until a compatible server.
    if (this.online && !this.net?.courierSaveProtected) {
      this.toast('Курьерская работа недоступна на этой версии сервера: нужна защита сохранений'); return false;
    }
    return true;
  }
  /** Each change, including the payout and removal, is one snapshot. A failed
   * local write is rolled back. Online save() queues a revisioned snapshot; it
   * is never treated as a server acknowledgement. */
  private courierChange(change: () => void): boolean {
    if (!this.courierReady()) return false;
    const s=this.state, courier=s.courier ? JSON.parse(JSON.stringify(s.courier)) as typeof s.courier : undefined;
    const look={...s.look}, wet=s.wetClothes ? JSON.parse(JSON.stringify(s.wetClothes)) as typeof s.wetClothes : undefined, money=s.money;
    change();
    let saved=false;
    try { saved=this.persistState(true); } catch { /* quota or snapshot failure */ }
    if (!saved) {
      if (courier) s.courier=courier; else delete s.courier;
      s.look=look; if (wet) s.wetClothes=wet; else delete s.wetClothes; s.money=money;
      this.player?.setLook(s.look); this.syncCourierVisual();
      this.toast('Не удалось сохранить работу. Изменение отменено'); return false;
    }
    this.player?.setLook(s.look); this.syncCourierVisual(); this.netN=0;
    return true;
  }
  private dressCourier() {
    const p=this.state.courier; if (!p || p.wearing) return;
    const l=this.state.look, company=COURIER_COMPANIES[p.company];
    p.previous={top:l.top,topColor:l.topColor,bottom:l.bottom,bottomColor:l.bottomColor,shoes:l.shoes};
    changeWornLook(this.state,{...l,top:'shirt',topColor:company.color,bottom:'trousers',bottomColor:company.dark,shoes:'#111827'});
    p.wearing=true;
  }
  private undressCourier() {
    const p=this.state.courier; if (!p?.wearing) return;
    if (p.previous) changeWornLook(this.state,{...this.state.look,...p.previous});
    p.wearing=false; delete p.previous;
  }
  /** If clothing was changed elsewhere, do not keep a phantom active uniform. */
  private syncCourierVisual() {
    const p=this.state?.courier;
    if (p?.wearing) {
      const l=this.state.look, c=COURIER_COMPANIES[p.company];
      if (!c || l.top!=='shirt' || l.topColor!==c.color || l.bottom!=='trousers' || l.bottomColor!==c.dark || l.shoes!=='#111827') {
        p.wearing=false; delete p.previous;
      }
    }
    this.player?.setCourierBag?.(p?.wearing ? COURIER_COMPANIES[p.company].color : null);
  }
  hireCourier(company: CourierCompany, answers: number[]): boolean {
    if (!isCourierCompany(company) || this.interiorKind!=='office' || this.panel?.type!=='courierhr') return false;
    if (!Array.isArray(answers) || answers.length!==3 || answers[0]!==1 || answers[1]!==0 || answers[2]!==2) {
      this.toast('Есть ошибка в ответах. Прочитайте вопросы и попробуйте ещё раз'); return false;
    }
    if (this.state.beachOutfit) { this.toast('Сначала верните одежду в пляжной кабинке'); return false; }
    const old=this.state.courier;
    if (old && old.company!==company && old.orders.length) { this.toast('Сначала завершите или отмените заказы прежней компании'); return false; }
    if (this.job) { this.toast('Сначала завершите другую работу'); return false; }
    if (!this.courierChange(() => {
      if (old?.wearing) this.undressCourier();
      this.state.courier={company,wearing:false,orders:old?.company===company ? old.orders : [],selected:old?.company===company ? old.selected : undefined,completed:old?.company===company ? old.completed : 0};
      this.dressCourier();
    })) return false;
    this.toast(`✅ Вы приняты в «${COURIER_COMPANIES[company].name}». Форма и сумка выданы. Скачайте «Курьер Доставка» в LosSt`);
    return true;
  }
  toggleCourierUniform(): boolean {
    const p=this.state.courier; if (!p) { this.toast('Сначала устройтесь в бизнес-центре'); return false; }
    if (this.state.beachOutfit) { this.toast('Сначала верните одежду в пляжной кабинке'); return false; }
    if (this.inVeh || this.rideRemote) { this.toast('Сначала выйдите из транспорта'); return false; }
    const takingOff=p.wearing;
    if (!this.courierChange(() => takingOff ? this.undressCourier() : this.dressCourier())) return false;
    this.toast(takingOff ? 'Форма и сумка сняты. Заказы сохранены' : 'Форма и сумка надеты. Курьерский тариф аренды $3/мин');
    return true;
  }
  quitCourier(): boolean {
    const p=this.state.courier; if (!p) return false;
    if (p.orders.length || (this.online && this.net?.courierSupported && (!this.net.currentCourierView() || this.net.currentCourierView()!.assigned.length))) {
      this.toast('Сначала дождитесь обновления, доставьте или отмените все заказы'); return false;
    }
    if (!this.courierChange(() => { this.undressCourier(); delete this.state.courier; })) return false;
    this.toast('Вы уволились из курьерской службы'); return true;
  }
  courierActiveOrder(): CourierOrder | undefined {
    const p=this.state.courier;
    return p?.wearing && !this.job ? selectedCourierOrder(p) : undefined;
  }
  private courierTarget(): {x:number;z:number} | null {
    const o=this.courierActiveOrder(); if (!o) return null;
    if (o.online && o.stage==='drop') {
      const player=this.net?.findByNick(o.online.buyer);
      return player ? {x:player.x,z:player.y} : null;
    }
    const b=this.L?.buildings[o.stage==='pickup' ? o.from : o.to];
    return b?.enter ? {x:b.door.x,z:b.door.z} : null;
  }
  playerCourierView() { return this.online && this.net?.courierSupported ? this.net.currentCourierView() : null; }
  claimPlayerCourier(id: string): boolean {
    const p=this.state.courier, view=this.playerCourierView();
    if (!p?.wearing || !this.hasApp('courier') || this.job || p.orders.length>=COURIER_CAPACITY || !view?.available.some(o=>o.id===id)) {
      this.toast('Дождитесь списка заказов и проверьте свободное место в сумке'); return false;
    }
    if (!this.net?.courierAction('claim',id)) { this.toast('Нет подтверждённого подключения'); return false; }
    this.toast('📦 Запрос курьерского заказа отправлен'); return true;
  }
  /** Reconcile server assignments only against a fresh list for the currently
   * acknowledged revision. A lost reply or browser restart is then harmless. */
  private syncPlayerCourier() {
    const p=this.state.courier, view=this.playerCourierView();
    if (!p || !view || this.bankSync || this.economyLabPaused || this.onlineExitPending) return;
    const addition=view.assigned.find(o=>!p.orders.some(job=>job.id===o.id));
    if (addition && p.orders.length<COURIER_CAPACITY) {
      const b=this.L.buildings[addition.from];
      if (!b?.enter || !['shop24','supermarket','cafe','pharmacy'].includes(b.kind)) return;
      const job:CourierOrder={id:addition.id,from:addition.from,to:addition.from,unit:0,pay:addition.pay,
        stage:addition.status==='claimed' ? 'pickup' : 'drop',online:{buyer:addition.buyer}};
      if (this.courierChange(()=>{p.orders.push(job);p.selected=job.id;})) this.toast(`📦 Заказ игрока ${addition.buyer}: заберите у продавца`);
      return;
    }
    for (const job of p.orders) {
      if (!job.online) continue;
      const remote=view.assigned.find(o=>o.id===job.id);
      if (!remote) {
        if (this.courierChange(()=>{p.orders=p.orders.filter(o=>o.id!==job.id);if(p.selected===job.id)p.selected=p.orders[0]?.id;})) {
          this.gpsRoute=null; this.toast('Заказ игрока отменён или передан другому курьеру');
        }
        return;
      }
      if (job.stage==='pickup' && (remote.status==='picked' || remote.status==='delivered')) {
        if (this.courierChange(()=>{job.stage='drop';})) { this.gpsRoute=null; this.toast(`📦 Отнесите заказ игроку ${job.online.buyer}`); }
        return;
      }
      if (remote.status==='delivered' && job.stage==='drop') { this.finishCourierPayout(job); return; }
    }
  }
  takeCourierOrder(): boolean {
    const p=this.state.courier;
    if (!this.hasApp('courier')) { this.toast('Скачайте приложение «Курьер Доставка» в LosSt'); return false; }
    if (!p) { this.toast('Сначала пройдите собеседование в бизнес-центре'); return false; }
    if (!p.wearing) { this.toast('Наденьте форму и сумку'); return false; }
    if (this.job) { this.toast('Сначала завершите другую работу'); return false; }
    if (p.orders.length>=COURIER_CAPACITY) { this.toast('Все пять мест сумки заняты заказами'); return false; }
    const pos=this.playerWorldPos();
    const base=`${Date.now().toString(36)}_${uid()}`; let id=base, suffix=0;
    while (p.orders.some(o=>o.id===id)) id=`${base}_${++suffix}`;
    const order=makeCourierOrder(this.L.buildings,pos.x,pos.z,()=>this.rng.next(),id);
    if (!order) { this.toast('Сейчас нет доступных адресов'); return false; }
    if (!this.courierChange(() => { p.orders.push(order); p.selected=order.id; })) return false;
    this.toast(`📍 Новый заказ: заберите у продавца в «${this.L.buildings[order.from].name}» · оплата $${order.pay}`); return true;
  }
  selectCourierOrder(id: string): boolean {
    const p=this.state.courier; if (!p?.orders.some(o=>o.id===id)) return false;
    if (!this.courierChange(() => { p.selected=id; })) return false;
    this.gpsRoute=null; this.toast('Маршрут выбран'); return true;
  }
  cancelCourierOrder(id: string): boolean {
    const p=this.state.courier, order=p?.orders.find(o=>o.id===id); if (!p || !order) return false;
    if (order.online) {
      if (!this.net?.courierAction('cancel',id)) { this.toast('Дождитесь подключения и сохранения'); return false; }
      this.toast('Запрос отмены отправлен'); return true;
    }
    if (!this.courierChange(() => {
      p.orders=p.orders.filter(o=>o.id!==id);
      if (p.selected===id) p.selected=p.orders[0]?.id;
    })) return false;
    this.resetCourierHold(); this.gpsRoute=null;
    this.toast('Заказ отменён, оплаты за него не будет'); return true;
  }
  private canPickupCourier(order: CourierOrder): boolean {
    if (!this.interior || this.state.location?.b!==order.from || order.stage!=='pickup') return false;
    return this.interior.acts.some(a => a.action==='counter' && Math.abs((a.y??0)-this.py)<1.2
      && Math.hypot(a.x-this.px,a.z-this.pz)<=a.r
      && this.interior!.npcs.some(n=>n.role==='cashier' && Math.hypot(n.x-a.x,n.z-a.z)<2.5));
  }
  private pickupCourier(id: string) {
    const o=this.courierActiveOrder();
    if (!o || o.id!==id || !this.canPickupCourier(o)) return;
    if (o.online) {
      if (!this.playerCourierView()?.assigned.some(a=>a.id===id && a.status==='claimed') || !this.net?.courierAction('pickup',id)) {
        this.toast('Дождитесь обновления заказа'); return;
      }
      this.toast('📦 Подтверждаем получение заказа у продавца'); return;
    }
    if (!this.courierChange(() => { o.stage='drop'; })) return;
    this.gpsRoute=null; this.sound.coin();
    this.toast(`📦 Продавец передал заказ. Войдите в подъезд и найдите квартиру ${o.unit+1}`);
  }
  private courierDoorOrder(): CourierOrder | undefined {
    const o=this.courierActiveOrder();
    if (!o || o.online || o.stage!=='drop' || this.interiorKind!=='hall' || this.state.location?.b!==o.to || this.inVeh || this.rideRemote) return;
    const a=this.interior?.acts.find(a=>a.action===`apt:${o.unit}`);
    if (!a || Math.abs((a.y??0)-this.py)>1.2 || Math.hypot(a.x-this.px,a.z-this.pz)>a.r) return;
    return o;
  }
  private resetCourierHold() { this.courierHold={id:'',t:0}; }
  private updateCourierHold(dt: number) {
    const o=this.courierDoorOrder();
    if (!o || !this.prompt?.hold || !(this.input.down(K.interact) || this.input.vDown('interact'))) { this.resetCourierHold(); return; }
    if (this.courierHold.id!==o.id) this.courierHold={id:o.id,t:0};
    this.courierHold.t+=dt;
    if (this.courierHold.t<COURIER_HOLD_SECONDS) return;
    if (!this.courierReady()) { this.resetCourierHold(); this.input.releaseAll(); return; }
    const scene=makeCourierCutscene(this.state.look,COURIER_COMPANIES[this.state.courier!.company].color,this.camera.aspect);
    this.courierScene={...scene,t:0,orderId:o.id,world:this.state};
    this.resetCourierHold(); this.input.releaseAll(); this.input.enabled=false; this.prompt=null;
    this.sound.door();
  }
  private cancelCourierCutscene() {
    const cut=this.courierScene; if (!cut) return;
    this.courierScene=null; cut.dispose();
    if (this.input) { this.input.enabled=!this.panel && !this.bankSync && !this.economyLabPaused && !this.onlineExitPending; this.input.releaseAll(); }
  }
  private updateCourierCutscene(dt: number) {
    const cut=this.courierScene; if (!cut) return;
    if (cut.world!==this.state) { this.cancelCourierCutscene(); return; }
    cut.t+=dt; cut.update(cut.t);
    if (cut.t<COURIER_SCENE_SECONDS) return;
    const orderId=cut.orderId;
    this.cancelCourierCutscene();
    const p=this.state.courier, o=p?.orders.find(o=>o.id===orderId);
    // The order and cash are committed together; another completion cannot
    // find this order after a successful save, including after a reload.
    if (!p || !o || o.stage!=='drop' || !this.courierDoorOrder() || this.courierDoorOrder()?.id!==orderId) return;
    this.finishCourierPayout(o);
  }
  private finishCourierPayout(o: CourierOrder) {
    const p=this.state.courier, orderId=o.id;
    if (!p || !p.orders.includes(o) || (o.online && !this.playerCourierView()?.assigned.some(a=>a.id===orderId && a.status==='delivered'))) return;
    // The online server uses a signed 32-bit balance. Never consume an order
    // when its whole reward cannot fit; the player can spend cash and retry.
    const moneyLimit=this.online ? BANK_MAX : Number.MAX_SAFE_INTEGER;
    if (!Number.isFinite(this.state.money) || this.state.money < 0 || this.state.money > moneyLimit-o.pay) {
      this.toast('Баланс достиг лимита. Освободите место для выплаты и вручите заказ снова'); return;
    }
    const net=this.online ? this.net : null, revision=net?.accountRevision;
    if (net && revision!==null && revision!==undefined) this.pendingCourierPayout={world:this.state,net,revision,order:{...o},index:p.orders.indexOf(o),completed:p.completed,selected:p.selected};
    if (!this.courierChange(() => {
      this.state.money+=o.pay; p.completed=Math.min(Number.MAX_SAFE_INTEGER,p.completed+1); p.orders=p.orders.filter(order=>order.id!==orderId);
      if (p.selected===orderId) p.selected=p.orders[0]?.id;
    })) { this.pendingCourierPayout=null; return; }
    this.gpsRoute=null; this.sound.coin();
    this.toast(this.online ? `📦 Доставлено: +$${o.pay} · сохранение отправлено серверу` : `📦 Доставлено: +$${o.pay}`);
  }
  private clearAcknowledgedCourierPayout() {
    const pending=this.pendingCourierPayout;
    if (pending && pending.net.committedAccountRevision!==null && pending.net.committedAccountRevision>pending.revision) this.pendingCourierPayout=null;
  }
  /** Admin balance overrides an unacknowledged cash snapshot. Restore the
   * order before the admin's fresh snapshot is queued, so it can be retried. */
  private interruptCourierPayout() {
    const pending=this.pendingCourierPayout; if (!pending) return;
    this.clearAcknowledgedCourierPayout();
    if (!this.pendingCourierPayout) return;
    this.pendingCourierPayout=null;
    if (pending.world!==this.state || pending.net!==this.net) return;
    const p=this.state.courier;
    if (!p || p.orders.some(o=>o.id===pending.order.id) || p.orders.length>=COURIER_CAPACITY) return;
    p.orders.splice(Math.min(pending.index,p.orders.length),0,pending.order);
    p.completed=pending.completed; p.selected=pending.selected ?? pending.order.id;
    this.toast('Баланс изменился до подтверждения выплаты. Заказ возвращён — вручите его снова');
  }
  quitJob() {
    if (this.job?.type === 'farm') { this.job = null; this.carrying = !!this.carriedScooter; this.toast('Работа на ферме завершена'); return; }
    if (this.job?.type === 'truck') { const t = this.job.truck; if (this.inVeh === t) this.exitVehicle(true); if (this.vehicles.includes(t)) this.removeVehicle(t); this.job = null; this.toast('Рейс отменён'); return; } if (this.job?.type === 'combine' && this.inVeh) this.exitVehicle(true); if (this.job?.type === 'shift' && this.job.cust) this.peds.removePed(this.job.cust);
    if (this.job?.type === 'doctor' && this.job.cust) this.peds.removePed(this.job.cust); this.job = null; this.carrying = !!this.carriedScooter; this.toast('Работа завершена'); }
  private startCombineJob() {
    if (this.job && this.job.type !== 'combine') { this.toast('Сначала завершите текущую работу'); return; }
    const F = this.L.farm;
    this.job = { type: 'combine', earned: 0, strips: new Array(F.rows / 4).fill(false) };
    if (this.W.wheatCells.every((c) => c.done)) this.regrow();
    this.toast('Работа на комбайне: проезжайте по пшенице. $5 за участок поля, бонус $200 за полосу');
  }
  private regrow() {
    const F = this.L.farm, cw = (F.x1 - F.x0) / F.cols, ch = (F.z1 - F.z0) / F.rows; const m = new THREE.Matrix4();
    this.W.wheatCells.forEach((c, i) => { c.done = false; m.compose(new THREE.Vector3(c.x, 0, c.z), new THREE.Quaternion(), new THREE.Vector3(cw - 0.2, 1.1, ch - 0.2)); this.W.wheat.setMatrixAt(i, m); });
    this.W.wheat.instanceMatrix.needsUpdate = true;
  }
  private harvest(v: Vehicle) {
    const j = this.job; if (!j || j.type !== 'combine' || Math.abs(v.speed) < 0.5) return;
    const F = this.L.farm, cw = (F.x1 - F.x0) / F.cols, ch = (F.z1 - F.z0) / F.rows;
    const f = v.forward(); const hx = v.x + f.x * 3.6, hz = v.z + f.z * 3.6;
    let changed = false; const m = new THREE.Matrix4();
    for (let s = -2; s <= 2; s++) {
      const x = hx + f.z * s, z = hz - f.x * s;
      const c = Math.floor((x - F.x0) / cw), r = Math.floor((z - F.z0) / ch);
      if (c < 0 || r < 0 || c >= F.cols || r >= F.rows) continue;
      const idx = r * F.cols + c; const cell = this.W.wheatCells[idx];
      if (cell.done) continue;
      cell.done = true; changed = true; j.earned += 5; this.state.money += 5;
      m.compose(new THREE.Vector3(cell.x, 0, cell.z), new THREE.Quaternion(), new THREE.Vector3(cw - 0.2, 0.08, ch - 0.2)); this.W.wheat.setMatrixAt(idx, m);
      const strip = Math.floor(r / 4);
      if (!j.strips[strip] && this.W.wheatCells.slice(strip * 4 * F.cols, (strip + 1) * 4 * F.cols).every((x) => x.done)) { j.strips[strip] = true; j.earned += 200; this.state.money += 200; this.toast(`Полоса ${strip + 1} убрана! Бонус $200`); this.sound.coin(); }
    }
    if (changed) this.W.wheat.instanceMatrix.needsUpdate = true;
    if (v.model.reel) v.model.reel.rotation.x += 0.3;
    if (this.W.wheatCells.every((c) => c.done)) { this.state.money += 500; j.earned += 500; this.toast('Поле убрано полностью! Бонус $500'); setTimeout(() => this.regrow(), 60000); }
  }
  private updateJobs(dt: number) {
    this.updateShift(dt); this.updateDoctor(dt);
    // маркер
    let mx: number | null = null, mz = 0;
    if (this.job?.type === 'factory') { if (this.job.stage === 'pickup') { mx = this.L.industrial.pickup.x; mz = this.L.industrial.pickup.z; } else { mx = this.L.industrial.trucks[this.job.truck].x; mz = 570.5; } }
    else if (this.job?.type === 'farm') { const t = this.gpsTarget()!; mx = t.x; mz = t.z; }
    else if (this.job?.type === 'truck') { const t = this.gpsTarget()!; mx = t.x; mz = t.z; this.updateTruckJob(); }
    else { const courier = this.courierTarget(); if (courier) { mx = courier.x; mz = courier.z; } else if (this.destination && !this.taxi) { mx = this.destination.x; mz = this.destination.z; } }
    if (mx !== null && !this.interior) { this.marker.visible = true; this.marker.position.set(mx, 0, mz); (this.marker.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(performance.now() / 300) * 0.1; }
    else this.marker.visible = false;
    if (this.destination && !this.autopilot && !(this.taxi && this.passenger)) { const w = this.playerWorldPos(); if (Math.hypot(this.destination.x - w.x, this.destination.z - w.z) < (this.inVeh || this.rideRemote ? 14 : 7)) {
      const nd = this.nav;
      this.destination = null; this.gpsRoute = null; this.nav = null;
      this.toast(nd && nd.dist > 60 ? `📍 Вы на месте · в пути ${Math.round(nd.dist / 100) / 10} км, ${Math.max(1, Math.round(nd.t / 60))} мин` : '📍 Вы на месте');
      this.sound.coin();
    } }
    // маршрутный компьютер: копим время и пробег, пока едем к метке
    if (this.destination && !this.taxi) {
      if (!this.nav) this.nav = { t: 0, dist: 0 };
      this.nav.t += dt;
      this.nav.dist += Math.abs((this.inVeh?.speed ?? 0) * dt);
    } else if (this.nav) this.nav = null;
  }
  // ================= ЭКОНОМИКА: покупки =================
  private pay(cost: number) {
    if (this.state.money < cost) { this.toast('Недостаточно денег'); this.sound.error(); return false; } this.state.money -= cost; this.sound.coin(); return true; }
  buyProperty(b: number, unit: number) {
    const bd = this.L.buildings[b]; const id = `${b}:${unit}`;
    if (this.state.properties.includes(id)) return;
    const tk = this.takenBy(id); if (tk) { this.toast(`Уже куплено игроком ${tk.name}`); return; }
    if (!this.pay(this.unitPrice(bd, unit))) return;
    if (!this.state.spawnHome) this.state.spawnHome = id;
    this.state.properties.push(id); this.save();
    this.toast(`Поздравляем с покупкой! ${bd.kind === 'apartment' ? 'Квартира ' + (unit + 1) : 'Дом'} теперь ваш`);
    this.closePanel();
    if (bd.kind === 'apartment') this.enterApartment(bd, unit);
    else this.enterBuilding(bd);
  }
  buyGarage(id: number) { if (this.state.garages.includes(id)) return; const g = this.L.garages[id]; if (!this.pay(g.price)) return; this.state.garages.push(id); this.toast(`Гараж №${id + 1} куплен. Ворота открываются автоматически`); this.closePanel(); this.save(); }
  /** продать гараж государству за 60% */
  sellGarage(id: number) {
    const own = this.state.garages; if (!own.includes(id)) return;
    const gr = this.L.garages[id]; if (!gr) return;
    const price = Math.round(gr.price * 0.6);
    this.state.garages = own.filter((x) => x !== id);
    this.state.money += price; this.sound.coin(); this.save();
    this.toast(`🏚️ Гараж №${id + 1} продан за $${price.toLocaleString('ru')}`);
  }
  kioskOwner(id: number): { kind: 'state' | 'player' | 'conflict' | 'unknown'; label: string } {
    if (!this.online) return this.state.kiosks.some(k => k.id === id) ? {kind:'player', label:this.state.nick || 'Вы'} : {kind:'state', label:'государство'};
    if (!this.net?.ready) return {kind:'unknown',label:'неизвестен'};
    this.net.requestKioskOwners();
    const snapshot = this.net.kioskOwners;
    if (!snapshot || Date.now() - snapshot.receivedAt >= 15000) return {kind:'unknown',label:'неизвестен'};
    if (snapshot.owners.has(id)) {
      const name = snapshot.owners.get(id);
      return name ? {kind:'player', label:name} : {kind:'conflict', label:'спорное владение'};
    }
    return snapshot.complete ? {kind:'state',label:'государство'} : {kind:'unknown',label:'неизвестен'};
  }
  buyKiosk(id: number) {
    if (this.online) { this.toast('Онлайн-покупка временно недоступна: нужна безопасная серверная сделка'); return; }
    const kiosk = Number.isSafeInteger(id) && id >= 0 ? this.L.kiosks[id] : undefined;
    const kt = kiosk && kiosk.id === id ? KIOSK_TYPES[kiosk.type] : undefined;
    if (!kt) { this.toast('Ларёк не найден'); return; }
    if (this.state.kiosks.some((k) => k.id === id)) { this.toast('Этот ларёк уже ваш'); return; }
    if (!Number.isSafeInteger(this.state.money) || this.state.money < 0) { this.toast('Не удалось купить ларёк: повреждён баланс'); return; }
    if (this.state.money < kt.price) { this.toast('Недостаточно денег'); this.sound.error(); return; }
    const oldMoney = this.state.money;
    const entry = { id, last: Date.now(), acc: 0, incomeVersion: 2 as const };
    this.state.money -= kt.price;
    this.state.kiosks.push(entry);
    let saved = false;
    try { saved = this.save(); } catch { /* подготовка или запись сохранения */ }
    if (!saved) {
      this.state.money = oldMoney;
      const index = this.state.kiosks.indexOf(entry); if (index >= 0) this.state.kiosks.splice(index, 1);
      this.toast('Покупка отменена: не удалось сохранить игру. Проверьте хранилище браузера'); return;
    }
    this.sound.coin(); this.toast(`Ларёк ID ${id + 1} «${kt.name}» ваш! Доход $${KIOSK_HOURLY_INCOME} в час`);
  }
  /** The solo warehouse cannot be applied to an online snapshot. Reject
   * duplicate/unknown owners rather than updating an arbitrary kiosk. */
  private soloKiosk(id: number) {
    if (!Number.isSafeInteger(id) || id < 0 || this.L.kiosks[id]?.id !== id || !KIOSK_TYPES[this.L.kiosks[id].type]) return null;
    const owned = this.state.kiosks.filter(k => k && k.id === id);
    return owned.length === 1 ? owned[0] : null;
  }
  orderSoloKioskSupply(id: number, qty: number): boolean {
    if (!this.canWriteSoloProgress()) { this.toast('Склад пока доступен только в одиночной игре'); return false; }
    const kiosk = this.soloKiosk(id), data = kiosk && readSoloKioskLogistics(kiosk.soloLogistics);
    if (!kiosk || !data) { this.toast('Не удалось открыть склад: данные ларька повреждены или он вам не принадлежит'); return false; }
    if (data.pending) { this.toast('Сначала доставьте или отмените текущую поставку'); return false; }
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > KIOSK_STOCK_CAPACITY - data.stock) { this.toast('Укажите количество в пределах свободного места на складе'); return false; }
    const cost = qty * KIOSK_SUPPLY_UNIT_COST, money = this.state.money;
    if (!Number.isSafeInteger(money) || money < 0 || money > KIOSK_STOCK_MONEY_LIMIT || data.serial >= Number.MAX_SAFE_INTEGER) { this.toast('Не удалось оформить поставку: неверные данные'); return false; }
    if (money < cost) { this.toast('Недостаточно денег для закупки'); return false; }
    const previous = kiosk.soloLogistics;
    kiosk.soloLogistics = {...data,serial:data.serial + 1,pending:{serial:data.serial + 1,qty}};
    this.state.money = money - cost;
    let saved = false; try { saved = this.save(); } catch { /* snapshot preparation failed */ }
    if (!saved) {
      this.state.money = money;
      if (previous === undefined) delete kiosk.soloLogistics; else kiosk.soloLogistics = previous;
      this.toast('Поставка отменена: не удалось сохранить игру, деньги не списаны'); return false;
    }
    this.sound.coin();
    this.toast(`📦 Закуплено ${qty} товаров за $${cost}. Заберите заказ у диспетчера дальнобойщиков`);
    return true;
  }
  cancelSoloKioskSupply(id: number): boolean {
    if (!this.canWriteSoloProgress()) { this.toast('Склад пока доступен только в одиночной игре'); return false; }
    const kiosk = this.soloKiosk(id), data = kiosk && readSoloKioskLogistics(kiosk.soloLogistics);
    if (!kiosk || !data?.pending) { this.toast('Нет ожидающей поставки'); return false; }
    const pending = data.pending;
    if (this.job?.type === 'truck' && this.job.order.soloSupply?.kiosk === id && this.job.order.soloSupply.serial === pending.serial && this.job.stage !== 'return') {
      this.toast('Сначала отмените рейс дальнобойщика'); return false;
    }
    const refund = pending.qty * KIOSK_SUPPLY_UNIT_COST, money = this.state.money;
    if (!Number.isSafeInteger(money) || money < 0 || money > KIOSK_STOCK_MONEY_LIMIT - refund) { this.toast('Возврат не помещается в баланс'); return false; }
    const previous = kiosk.soloLogistics;
    kiosk.soloLogistics = {version:1,stock:data.stock,serial:data.serial};
    this.state.money = money + refund;
    let saved = false; try { saved = this.save(); } catch { /* snapshot preparation failed */ }
    if (!saved) {
      this.state.money = money; kiosk.soloLogistics = previous;
      this.toast('Возврат отменён: не удалось сохранить игру'); return false;
    }
    this.sound.coin(); this.toast(`Закупка отменена: возвращено $${refund}`); return true;
  }
  /** The stock arrival and driver reward live in one localStorage snapshot.
   * An interrupted or stale trip cannot deliver an order with a newer serial. */
  private finishSoloKioskSupply(trip: SoloKioskTrip, reward: number): 'ok' | 'stale' | 'limit' | 'storage' {
    if (!this.canWriteSoloProgress()) return 'stale';
    const kiosk = this.soloKiosk(trip.kiosk), data = kiosk && readSoloKioskLogistics(kiosk.soloLogistics);
    if (!kiosk || !data?.pending || data.pending.serial !== trip.serial || data.pending.qty !== trip.qty) return 'stale';
    const money = this.state.money;
    if (!Number.isSafeInteger(reward) || reward < 0 || !Number.isSafeInteger(money) || money < 0 || money > KIOSK_STOCK_MONEY_LIMIT - reward) return 'limit';
    const previous = kiosk.soloLogistics;
    kiosk.soloLogistics = {version:1,stock:data.stock + data.pending.qty,serial:data.serial};
    this.state.money = money + reward;
    let saved = false; try { saved = this.save(); } catch { /* snapshot preparation failed */ }
    if (!saved) { this.state.money = money; kiosk.soloLogistics = previous; return 'storage'; }
    return 'ok';
  }
  /** Buying from one's solo kiosk moves the retail payment to its register and
   * consumes one stocked unit. Online retail remains on the legacy path and
   * does not pretend to credit another player's business. */
  buyKioskItem(id: number, itemId: string): boolean | void {
    const spot = Number.isSafeInteger(id) && id >= 0 ? this.L.kiosks[id] : undefined;
    const def = spot?.id === id ? KIOSK_TYPES[spot.type] : undefined;
    const item = Object.prototype.hasOwnProperty.call(ITEMS,itemId) ? ITEMS[itemId] : undefined;
    if (!def || !item || !def.items.includes(itemId)) { this.toast('Товар в этом ларьке не найден'); return false; }
    if (this.online || !this.state.kiosks.some(k => k && k.id === id)) { this.buy(itemId); return; }
    if (!this.canWriteSoloProgress()) { this.toast('Покупка сейчас недоступна'); return false; }
    const kiosk = this.soloKiosk(id), data = kiosk && readSoloKioskLogistics(kiosk.soloLogistics);
    if (!kiosk || !data || item.ammo || item.weapon) { this.toast('Не удалось купить товар: данные ларька повреждены'); return false; }
    if (kiosk.closed) { this.toast('Ларёк закрыт'); return false; }
    if (!data.stock) { this.toast('Склад пуст. Закажите товары и доставьте их фурой'); return false; }
    // The existing item price is the margin above the fixed purchase price.
    const price = KIOSK_SUPPLY_UNIT_COST + item.price, money = this.state.money;
    const inv = this.state.inventory, count = inv?.[itemId] ?? 0, revenue = kiosk.acc;
    if (!Number.isSafeInteger(price) || price < 1 || !Number.isSafeInteger(money) || money < 0 || money > KIOSK_STOCK_MONEY_LIMIT
        || !Number.isSafeInteger(revenue) || revenue < 0 || revenue > KIOSK_STOCK_MONEY_LIMIT - price
        || !Number.isSafeInteger(count) || count < 0 || count >= KIOSK_STOCK_MONEY_LIMIT) {
      this.toast('Не удалось купить товар: превышен предел кассы или инвентаря'); return false;
    }
    if (money < price) { this.toast('Недостаточно денег'); return false; }
    const previous = kiosk.soloLogistics;
    kiosk.soloLogistics = {...data,stock:data.stock - 1};
    kiosk.acc = revenue + price; this.state.money = money - price;
    this.state.inventory = {...inv,[itemId]:count + 1};
    let saved = false; try { saved = this.save(); } catch { /* snapshot preparation failed */ }
    if (!saved) {
      if (previous === undefined) delete kiosk.soloLogistics; else kiosk.soloLogistics = previous;
      kiosk.acc = revenue; this.state.money = money; this.state.inventory = inv;
      this.toast('Покупка отменена: не удалось сохранить игру'); return false;
    }
    if (itemId === 'water') this.questEvent('water');
    this.sound.coin(); this.toast(`Куплено: ${item.name} · $${price} зачислено в кассу ларька`); return true;
  }
  /** Balances in online mode come only from the bank ledger, never a snapshot. */
  bankBalance(): number | null {
    if (this.online) return this.net?.bankView?.balance ?? null;
    const value=this.state.localBank ?? 0;
    return Number.isSafeInteger(value) && value >= 0 && value <= BANK_MAX ? value : null;
  }
  private deferBankCallback(fn: () => void): boolean {
    if (!this.bankSync) return false;
    if (this.bankDeferred.length >= 256) {
      // Never drop events and then resume as if reconciliation was complete.
      this.cb.onNetError?.('Слишком много событий во время восстановления банка. Переподключитесь.');
      this.net?.close(); return true;
    }
    this.bankDeferred.push(fn); return true;
  }
  private finishBankSync() {
    if (!this.bankSync) return;
    this.bankSync=false; this.bankCashInterrupted=false; this.bankBaseMoney=null;
    // A pending operation can settle after the world was disposed. Do not
    // replay its callbacks or save its abandoned in-memory snapshot.
    if (this.disposed) { this.bankDeferred.length=0; return; }
    if (this.input) { this.input.enabled=!this.panel && !this.economyLabPaused && !this.onlineExitPending; this.input.releaseAll(); }
    const deferred=this.bankDeferred.splice(0);
    for (const fn of deferred) { try { fn(); } catch (e) { console.error('[bank] deferred event',e); } }
    this.save();
  }
  async bankOperation(action: BankAction, amount: number, recipient?: string): Promise<BankOutcome> {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > BANK_MAX || !['deposit','withdraw','transfer'].includes(action)) return {ok:false,error:'invalid'};
    if (this.bankSync || this.economyLabPaused || this.offlineWalk) return {ok:false,error:'not_ready'};
    if (!this.online) {
      if (this.onlineRequired || action==='transfer') return {ok:false,error:'online_required'};
      const balance=this.bankBalance(), cash=this.state.money;
      if (balance===null || !Number.isSafeInteger(cash) || cash < 0 || cash > BANK_MAX) return {ok:false,error:'invalid_wallet'};
      if (action==='deposit' && cash < amount) return {ok:false,error:'cash_insufficient'};
      if (action==='withdraw' && balance < amount) return {ok:false,error:'bank_insufficient'};
      if (action==='deposit' && balance > BANK_MAX-amount) return {ok:false,error:'bank_limit'};
      if (action==='withdraw' && cash > BANK_MAX-amount) return {ok:false,error:'cash_limit'};
      const previous=this.state.localBank;
      this.state.localBank=balance+(action==='deposit' ? amount : -amount);
      this.state.money=cash+(action==='deposit' ? -amount : amount);
      if (!this.save()) { this.state.localBank=previous; this.state.money=cash; return {ok:false,error:'storage'}; }
      return {ok:true,outcome:'committed'};
    }
    const net=this.net;
    if (!net?.sessionReady || !net.canUseBank) return {ok:false,error:'not_ready'};
    if (!this.save()) return {ok:false,error:'storage'};
    this.bankSync=true; this.bankCashInterrupted=false; this.bankBaseMoney=this.state.money;
    if (this.input) { this.input.enabled=false; this.input.releaseAll(); }
    try {
      const until=Date.now()+7000;
      while (!net.accountSaved && !this.bankCashInterrupted && !net.saveConflict && this.net===net && Date.now()<until) await new Promise(resolve=>setTimeout(resolve,80));
      if (this.bankCashInterrupted) return {ok:false,error:'wallet_changed'};
      if (net.saveConflict) return {ok:false,error:'conflict'};
      if (this.net!==net || !net.accountSaved || !net.sessionReady) return {ok:false,error:'save_timeout'};
      if (this.state.money!==this.bankBaseMoney) return {ok:false,error:'local_changed'};
      return await net.startBank(action,amount,recipient);
    } catch { return {ok:false,error:'unavailable'}; }
    finally { if (this.bankSync && !net.bankRecovering && !net.saveConflict) this.finishBankSync(); }
  }
  collectKiosks(id?: number) {
    if (this.bankSync) { this.toast('Дождитесь ответа банка'); return; }
    this.updateKiosks();
    const result = kioskPayout(this.state.kiosks, this.state.money, id);
    if (!result.ok) {
      this.toast(result.reason === 'limit' ? 'Доход останется в кассе: превышен предел баланса' : 'Не удалось собрать доход: данные баланса или кассы повреждены');
      return;
    }
    if (result.entries.some(k => {
      const spot = this.L.kiosks[k.id];
      return !spot || spot.id !== k.id || !KIOSK_TYPES[spot.type] || !Number.isSafeInteger(k.last) || k.last < 0;
    })) { this.toast('Не удалось собрать доход: данные ларька повреждены'); return; }
    if (!result.amount) { this.toast('Пока нечего собирать'); return; }
    const oldMoney = this.state.money;
    const oldAmounts = result.entries.map(k => k.acc);
    for (const k of result.entries) k.acc = 0;
    this.state.money += result.amount;
    if (this.online) {
      // The live online snapshot is not authoritative; no local rollback after sending it.
      this.save();
    } else {
      let saved = false;
      try { saved = this.save(); } catch { /* подготовка или запись сохранения */ }
      if (!saved) {
        this.state.money = oldMoney;
        result.entries.forEach((k, i) => { k.acc = oldAmounts[i]; });
        this.toast('Доход не собран: не удалось сохранить игру. Деньги остались в кассе'); return;
      }
    }
    this.sound.coin(); this.toast(`Доход с бизнеса: +$${result.amount}`);
  }
  newOwned(type: string, color: string, extra?: Partial<OwnedVehicle>): OwnedVehicle {
    const spec = VEHICLES[type];
    const t = defaultTuning();
    if (spec && !['moto', 'scooter', 'heli', 'combine', 'quad'].includes(spec.body)) t.plate = randomPlate();
    return { uid: uid(), type, color, tuning: t, condition: 1, mileage: 0, year: 2026, fuel: 100, pos: null, missing: [], paid: VEHICLES[type].price, ...extra };
  }
  spawnOwned(o: OwnedVehicle, x: number, z: number, a: number) {
    o.pos = { x, z, a };
    const v = new Vehicle(o.type, 'owned', o.color, o); v.place(x, z, a, this.col.groundAt(x, z, 2, 3)); this.addVehicle(v);
    this.state.vehicles.push(o); this.save(); return v;
  }
  buyVehicle(type: string, color: string) {
    const sp = VEHICLES[type]; if (!this.pay(sp.price)) return;
    const o = this.newOwned(type, color);
    const lb = this.lastBuilding;
    const dl = sp.body === 'scooter' && lb ? { ...this.freeSpotNear(lb.door.x, lb.door.z), a: lb.door.a } : lb && lb.kind === 'dealer' && lb.w < 30 ? this.roadSpotNear(lb.door.x, lb.door.z) : null;
    const spot = sp.body === 'heli' ? this.freeSpotNear(this.L.helipad.x, this.L.helipad.z) : dl ?? this.freeSpotNear(this.L.dealerLot.x, this.L.dealerLot.z);
    this.spawnOwned(o, spot.x, spot.z, dl ? dl.a : this.L.dealerLot.a);
    this.toast(`${sp.name} куплен! Ждёт вас ${sp.body === 'heli' ? 'на вертолётной площадке' : 'на парковке у автосалона'}`);
    this.destination = { x: spot.x, z: spot.z };
    this.closePanel();
  }
  marketPeriod() { return Math.floor(Date.now() / (10 * 60 * 1000)); }
  getOffers(): MarketOffer[] { const sold = new Set(JSON.parse(sessionStorage.getItem('lg_sold') ?? '[]') as string[]); return marketOffers(this.marketPeriod()).filter((o) => !sold.has(o.id)); }
  /** покупка с авторынка; finalPrice — итог торга с продавцом (не может быть выше цены и ниже разумного дна) */
  buyMarket(offerId: string, finalPrice?: number) {
    const o = this.getOffers().find((x) => x.id === offerId); if (!o) return;
    const floor = Math.round(carValue(o.type, o.year, o.mileage, o.condition) * 0.7);
    const price = finalPrice && finalPrice > 0 && finalPrice <= o.price && finalPrice >= floor ? Math.round(finalPrice) : o.price;
    if (!this.pay(price)) return;
    const sold = JSON.parse(sessionStorage.getItem('lg_sold') ?? '[]') as string[]; sold.push(o.id); sessionStorage.setItem('lg_sold', JSON.stringify(sold));
    const ml = this.L.marketLot.sort((a, b) => Math.hypot(a.x - this.px, a.z - this.pz) - Math.hypot(b.x - this.px, b.z - this.pz))[0];
    const spot = this.freeSpotNear(ml.x, ml.z);
    const ov = this.newOwned(o.type, o.color, { condition: o.condition, mileage: o.mileage, year: o.year, paid: price, fuel: 40 });
    this.spawnOwned(ov, spot.x, spot.z, 0);
    this.toast(price < o.price ? `🤝 Выторговано! ${VEHICLES[o.type].name} за ${price.toLocaleString('ru')} вместо ${o.price.toLocaleString('ru')}` : `Куплен ${VEHICLES[o.type].name} ${o.year} г. Стоит на площадке рынка`);
  }
  sellVehicle(uidv: string) {
    const v = this.vehicles.find((x) => x.owned?.uid === uidv); const o = this.state.vehicles.find((x) => x.uid === uidv); if (!o) return;
    if (this.trunkHasContents(uidv)) { this.toast('Сначала заберите вещи из багажника'); return; }
    if (v && !this.L.marketLot.some((m) => Math.hypot(m.x - v.x, m.z - v.z) < 40)) { this.toast('Пригоните машину на площадку авторынка'); return; }
    const price = sellPrice(o, this.marketPeriod());
    if (v && this.inVeh === v) this.exitVehicle(true);
    if (v) this.removeVehicle(v);
    this.state.vehicles = this.state.vehicles.filter((x) => x.uid !== uidv);
    this.state.money += price; this.sound.coin();
    const profit = price - o.paid;
    this.toast(`Продано за $${price.toLocaleString('ru')} (${profit >= 0 ? 'прибыль' : 'убыток'} $${Math.abs(profit).toLocaleString('ru')})`);
    this.closePanel(); this.save();
  }
  repairVehicle(uidv: string) {
    const v = this.vehicles.find((x) => x.owned?.uid === uidv); const o = this.state.vehicles.find((x) => x.uid === uidv); if (!o || !v) return;
    const base = repairCost({ ...o, missing: v.model.missingParts() }) + v.model.missingWheels() * 150;
    const insured = Date.now() < (this.state.insuredUntil ?? 0);
    const cost = Math.round(insured ? base * 0.5 : base);
    if (cost <= 0) { this.toast('Машина в идеальном состоянии'); return; }
    if (!this.pay(cost)) return;
    v.model.repairAll(); v.condition = 1; o.condition = 1; o.missing = [];
    this.save();
    this.toast(`Ремонт и реставрация выполнены: $${cost}${insured ? ' (страховка −50%)' : ''}`);
  }
  applyTuning(uidv: string, t: Tuning): boolean {
    const v = this.vehicles.find((x) => x.owned?.uid === uidv);
    const o = this.state.vehicles.find((x) => x.uid === uidv);
    if (!o || !v) { this.toast('Машина недоступна — сначала вызовите её'); return false; }
    if (t.subwoofer && !o.tuning.subwoofer && !hasSubwooferTrunk(v.spec.body, v.spec.variant)) { this.toast('Сабвуфер ставится в багажник машины'); return false; }
    const next = { ...t, plate: o.tuning.plate, turbo: Math.max(o.tuning.turbo, t.turbo), engine: Math.max(o.tuning.engine, t.engine) };
    const cost = this.tuningCost(o.tuning, next);
    if (cost > 0 && !this.pay(cost)) return false;
    o.tuning = next; v.model.applyTuning(o.tuning); this.syncTunedVehicle(v); this.toast(`Тюнинг установлен: $${cost}`); this.save(); return true;
  }
  private syncTunedVehicle(v: Vehicle) { v.sync(); if (v === this.carriedScooter) this.alignCarriedScooter(v); }
  previewTuning(uidv: string, t: Tuning) { const v = this.vehicles.find((x) => x.owned?.uid === uidv); if (v) { v.model.applyTuning(t); this.syncTunedVehicle(v); } }
  revertTuning(uidv: string) { const v = this.vehicles.find((x) => x.owned?.uid === uidv); const o = this.state.vehicles.find((x) => x.uid === uidv); if (v && o) { v.model.applyTuning(o.tuning); this.syncTunedVehicle(v); } }
  previewLook(l: Look) { this.player.setLook(l); }
  /** 3D-предпросмотр одежды: поворот персонажа (0 — вернуть как было) */
  orbitLook(angle: number) {
    if (angle === 0) { this.lookOrbit = 0; return; }
    this.lookOrbit = (this.lookOrbit + angle + Math.PI * 2) % (Math.PI * 2);
  }
  revertLook() { this.player.setLook(this.state.look); }
  buyLook(l: Look) {
    const old = this.state.look; let cost = 0;
    if (l.hair !== old.hair) cost += HAIR_STYLES.find((h) => h.id === l.hair)?.price ?? 0;
    if (l.hairColor !== old.hairColor) cost += 30;
    if (l.top !== old.top || l.topColor !== old.topColor) cost += TOPS.find((x) => x.id === l.top)?.price ?? 0;
    if (l.bottom !== old.bottom || l.bottomColor !== old.bottomColor) cost += BOTTOMS.find((x) => x.id === l.bottom)?.price ?? 0;
    if (l.shoes !== old.shoes) cost += 40;
    const changed = Object.keys(l).some(k => l[k as keyof Look] !== old[k as keyof Look]);
    if (!changed) { this.toast('Без изменений'); return true; }
    if (cost && !this.pay(cost)) return false;
    changeWornLook(this.state, l); this.player.setLook(this.state.look); this.netN = 0; this.addWardrobe(l.top); this.addWardrobe(l.bottom); this.toast(cost ? `Готово! Списано $${cost}` : 'Изменения сохранены'); this.save();
    return true;
  }
  heal() { if (this.state.health >= 100) { this.toast('Вы здоровы'); return; } if (!this.pay(200)) return; this.state.health = 100; this.toast('Лечение завершено'); }
  changeGender() {
    if (!this.pay(50000)) return;
    const l = this.state.look; const g = l.gender === 'm' ? 'f' : 'm';
    this.state.look = { ...l, gender: g, hair: g === 'f' ? 'long' : 'short' }; this.player.setLook(this.state.look); this.toast('Операция прошла успешно'); this.save();
  }
  redeemPromo(code: string): string {
    const c = code.trim().toLowerCase();
    this.state.promos ??= [];
    if (this.state.promos.includes(c)) return 'Этот промокод уже активирован';
    const spawnCar = (type: string, color: string) => {
      const o = this.newOwned(type, color, { paid: 0 });
      const spot = (this.interior ? null : this.roadSpotNear(this.px, this.pz)) ?? this.freeSpotNear(this.L.dealerLot.x, this.L.dealerLot.z);
      this.spawnOwned(o, spot.x, spot.z, (spot as { a?: number }).a ?? 0);
      return o;
    };
    if (c === '3433') {
      // Паспорт включён: он нужен для обеих лицензий и их проверки в мэрии.
      this.state.documents = { ...this.state.documents, passport: true, driver: true, weapon: true };
      this.state.promos.push(c); this.save(); this.sound.coin();
      return '🪪 Получены паспорт, водительская и оружейная лицензии';
    }
    if (c === '7262') {
      this.state.promos.push(c); this.state.money += 40000;
      const limited = (this.state.limited ??= []); if (!limited.includes('los_gorod_cap')) limited.push('los_gorod_cap');
      this.sound.coin(); this.save();
      return '🧢 +$40 000 и кепка LOS GOROD в гардеробе!';
    }
    if (c === '5634') {
      const v = this.inVeh;
      if (!v) return 'Сядьте в автомобиль, который хотите починить';
      v.model.repairAll(); v.condition = 1;
      if (v.owned) { v.owned.condition = 1; v.owned.missing = []; }
      this.state.promos.push(c); this.save(); this.sound.coin();
      return '🔧 Транспорт полностью отремонтирован';
    }
    if (c === '8585') {
      this.state.promos.push(c); this.state.promoUsed = true; this.state.money += 100_000_000;
      spawnCar('ferrato', '#d50000');
      this.sound.coin(); this.save();
      return 'Активировано: +$100 000 000 и Скорпион V12 (стоит рядом)';
    }
    if (c === '3737') {
      this.state.promos.push(c);
      spawnCar('turtle', '#16a34a');
      this.sound.coin(); this.save();
      return '🐢 Черепахамобиль выдан! 300 км/ч, купить его нельзя — только промокод';
    }
    // «Лос-X»: самая быстрая машина парка, не ломается и умеет вилли/стоппи на X
    if (c === 'x' || c === 'x2026' || c === 'лос-x') {
      if (this.state.vehicles.some((o) => o.type === 'losx')) return 'Лос-X уже стоит в вашем гараже — промокод одноразовый';
      this.state.promos.push(c);
      spawnCar('losx', '#0b0b0f');
      this.sound.coin(); this.save();
      return '🏁 Лос-X выдан! 378 км/ч, не ломается вообще. Стант на X: газ — вилли, тормоз — стоппи';
    }
    return 'Неверный промокод';
  }
  /** Временная выдача только в одиночном сохранении; не резервирует номер в сети. */
  issueLocalPlate() {
    if (this.online) { this.toast('Серверная выдача номеров ещё не подключена'); return; }
    if (this.interiorKind !== 'police') { this.toast('Получить номер можно в полиции'); return; }
    const list = this.state.plateInventory ?? [];
    if (!Array.isArray(list) || list.length >= 100) { this.toast('Инвентарь номеров заполнен'); return; }
    if (this.state.money < 5000) { this.toast('Недостаточно денег: нужно $5 000'); return; }
    const used = new Set<string>();
    for (const o of this.state.vehicles) { const k = plateKey(o.tuning?.plate ?? ''); if (k) used.add(k); }
    for (const p of list) { const k = plateKey(p.number); if (k) used.add(k); }
    for (const v of this.vehicles) { const k = plateKey(v.model.tuning.plate ?? ''); if (k) used.add(k); }
    let number = '';
    for (let i = 0; i < 100; i++) { const candidate = randomPlate(), key = plateKey(candidate); if (key && !used.has(key)) { number = candidate; break; } }
    if (!number) { this.toast('Не удалось подобрать номер, попробуйте ещё раз'); return; }
    if (!this.pay(5000)) return;
    (this.state.plateInventory ??= []).push({number,front:true,back:true});
    this.save(); this.toast(`Номер ${number} в инвентаре. Установите его возле машины`);
  }
  /** Использовать предмет на ближайшей своей машине, не меняя другие автомобили. */
  useLocalPlate(number: string) {
    if (this.online) { this.toast('Установка номера в онлайне пока не подключена'); return; }
    if (this.interior || this.inVeh || this.rideRemote) { this.toast('Выйдите и подойдите к своей стоящей машине'); return; }
    const nearby = this.vehicles.filter(v => v.owned && v.model.group.visible &&
      this.state.vehicles.some(o => o.uid === v.owned?.uid) &&
      !['moto','scooter','heli','combine','quad'].includes(v.spec.body))
      .map(v => ({v, d:Math.hypot(v.x-this.px,v.z-this.pz)}))
      .filter(x => x.d <= 8).sort((a,b) => a.d-b.d)[0];
    if (!nearby?.v.owned) { this.toast('Подойдите к своей стоящей машине'); return; }
    this.installLocalPlate(number, nearby.v.owned.uid);
  }
  /** Установка табличек из локального инвентаря только на свою стоящую машину. */
  installLocalPlate(number: string, uidv: string) {
    if (this.online) { this.toast('Установка из инвентаря пока доступна только в одиночной игре'); return; }
    const list = this.state.plateInventory;
    if (!Array.isArray(list)) return;
    const index = list.findIndex(p => p.number === number), p = list[index];
    const o = this.state.vehicles.find(x => x.uid === uidv);
    if (!p || !o || !o.tuning || !plateKey(p.number) || typeof p.front !== 'boolean' || typeof p.back !== 'boolean' || (!p.front && !p.back)) { this.toast('Номер или машина не найдены'); return; }
    const spec = VEHICLES[o.type];
    if (!spec || ['moto','scooter','heli','combine','quad'].includes(spec.body)) { this.toast('Для этого транспорта номера недоступны'); return; }
    const v = this.ownedVehicleNear(uidv);
    if (!v || this.interior || this.inVeh || this.rideRemote || !v.model.group.visible || Math.abs(v.speed) > 0.5 || Math.hypot(v.x-this.px,v.z-this.pz) > 8) { this.toast('Выйдите и подойдите к своей стоящей машине'); return; }
    const key = plateKey(p.number);
    if (this.state.vehicles.some(x => x.uid !== uidv && plateKey(x.tuning?.plate ?? '') === key)) { this.toast('Этот номер уже указан у другой вашей машины'); return; }
    const old = o.tuning.plate ?? '', oldKey = plateKey(old);
    const oldFront = !!old && o.tuning.plateFront !== false, oldBack = !!old && o.tuning.plateBack !== false;
    if ((oldFront || oldBack) && (!oldKey || list.some((x,i) => i !== index && plateKey(x.number) === oldKey))) { this.toast('Старый номер не удалось безопасно вернуть в инвентарь'); return; }
    if (oldKey === key && ((oldFront && p.front) || (oldBack && p.back))) { this.toast('Дублирующиеся таблички: установка отменена'); return; }
    list.splice(index,1);
    if (oldKey !== key && (oldFront || oldBack)) list.push({number:old,front:oldFront,back:oldBack});
    o.tuning = { ...o.tuning, plate:p.number, plateFront:p.front || (oldKey === key && oldFront), plateBack:p.back || (oldKey === key && oldBack) };
    v.model.applyTuning(o.tuning); v.sync(); this.save(); this.toast(`Номер ${p.number} установлен`);
  }
  vehicleDocument(uidv: string): string | null {
    const o = this.state.vehicles.find(v => v.uid === uidv); if (!o) return null;
    const spec = VEHICLES[o.type];
    const plate = o.tuning.plate || 'не зарегистрирован';
    const plates = `передний: ${o.tuning.plateFront === false ? 'снят' : 'установлен'}, задний: ${o.tuning.plateBack === false ? 'снят' : 'установлен'}`;
    return `Игровой ПТС · ${spec?.name ?? o.type} · ID: ${o.uid} · владелец: ${this.state.nick || 'Игрок'} · год: ${o.year} · цвет: ${o.tuning.paint ?? o.color} · госномер: ${plate} (${plates}) · пробег: ${Math.round(o.mileage / 1000)} км · состояние: ${Math.round(o.condition * 100)}%`;
  }
  toggleFirstPerson() {
    if (this.inVeh || this.rideRemote || this.rideOn) { this.toast('В транспорте доступна камера от третьего лица'); return; }
    this.firstPerson = !this.firstPerson;
    this.toast(this.firstPerson ? '🎥 Вид от первого лица' : '🎥 Вид от третьего лица');
  }
  // ================= КАРТА =================
  mapClick(x: number, z: number, mode: 'waypoint' | 'taxi' | 'autopilot') {
    if (mode === 'taxi' && (!this.taxi || this.taxi.stage !== 'waiting' || this.inVeh !== this.taxi.v || !this.passenger)) {
      this.toast('Выберите маршрут, находясь в ожидающем такси'); return;
    }
    const L = this.L;
    if (!Number.isFinite(x) || !Number.isFinite(z) || x < L.bounds.x0 || x > L.bounds.x1 || z < L.bounds.z0 || z > L.bounds.z1) { this.toast('Точка вне карты'); return; }
    const r = nearestRoadPoint(L, x, z);
    if (r.d > 250) { this.toast('Рядом нет дорог — выберите другую точку'); return; }
    this.destination = { x: r.x, z: r.z };
    this.closePanel();
    if (mode === 'taxi' && this.taxi && this.passenger) this.taxiGo(this.destination);
    else if (mode === 'autopilot' || (this.inVeh?.spec.autopilot && this.autopilot)) { if (this.inVeh?.spec.autopilot) this.startAutopilot(); }
    else this.toast('Метка установлена' + (this.inVeh?.spec.autopilot ? ' — нажмите Z для автопилота' : ''));
  }
  /** маркеры для карт */
  private poiCache: MapIcon[] | null = null; private poiT = 0;
  markers(): MapIcon[] {
    const out: MapIcon[] = [];
    for (const c of this.speedCameras) out.push({ x:c.x, z:c.z, icon:'📷', color:'#f97316', size:0.8, label:`Камера ${c.limit}`, small:true });
    for (const b of this.L.buildings) {
      if (!availableInMode(b.kind, this.online)) continue;
      const ic = POI_ICON[b.kind];
      if (ic) out.push({ x: b.x, z: b.z, icon: ic, color: POI_COLOR[b.kind] ?? '#334155' });
      else if ((b.kind === 'vhouse' || b.kind === 'house') && b.forSale) {
        const id = `${b.id}:0`; const mine = this.state.properties.includes(id); const tk = mine ? null : this.takenBy(id);
        out.push({ x: b.x, z: b.z, icon: '⌂', color: mine || tk ? '#dc2626' : '#16a34a', size: mine ? 0.95 : 0.62, label: mine ? 'Ваш дом' : tk ? tk.name : undefined, small: !mine });
      }
    }
    for (const id of this.state.properties) { const b = this.L.buildings[+id.split(':')[0]]; if (b && b.kind === 'apartment') out.push({ x: b.x, z: b.z, icon: '⌂', color: '#dc2626', size: 0.95, label: 'Ваша квартира' }); }
    for (const sl of this.L.bazaarSlots) if (sl.id % 4 === 0) out.push({ x: sl.x + 12, z: sl.z - 12, icon: '🏷', color: '#0f766e', size: 0.85 });
    for (const k of this.L.kiosks) { const own = this.state.kiosks.some((o) => o.id === k.id); out.push({ x: k.x, z: k.z, icon: own ? '💰' : '🏪', color: own ? '#ca8a04' : '#0d9488', size: 0.75 }); }
    for (const g of this.L.garages) if (g.id % 3 === 0 || this.state.garages.includes(g.id)) out.push({ x: g.x, z: g.z, icon: this.state.garages.includes(g.id) ? '🅿️' : '🏚️', color: '#475569', size: 0.75 });
    out.push({ x: this.L.beach.x0 + 40, z: (this.L.beach.z0 + this.L.beach.z1) / 2, icon: '🏖️', color: POI_COLOR.beach, size: 0.85 });
    out.push({ x: this.L.helipad.x, z: this.L.helipad.z, icon: '🚁', color: '#334155', size: 0.75 });
    for (const d of this.L.scooterDocks) out.push({ x: d.x, z: d.z, icon: '🛴', color: '#16a34a', size: 0.7, small: true, label: 'Аренда' });
    for (const p of this.L.props) if (p.t === 'evcharger') out.push({x:p.x,z:p.z,icon:'⚡',color:'#16a34a',size:.8,small:true,label:'Электрозарядка'});
    for (const b of this.L.buildings) if (b.kind === 'office' || b.kind === 'scootershop') out.push({ x: b.x, z: b.z, icon: b.kind === 'office' ? '💻' : '🛴', color: b.kind === 'office' ? '#0ea5e9' : '#16a34a', size: 0.9 });
    out.push({ x: this.L.depot.office.x, z: this.L.depot.office.z, icon: '🚚', color: '#b45309', label: 'Терминал', small: true });
    for (const lot of this.L.lots) out.push({ x: (lot.x0 + lot.x1) / 2, z: (lot.z0 + lot.z1) / 2, icon: 'P', color: '#1d4ed8', size: 0.85 });
    return out;
  }
  dynMarkers(): MapIcon[] {
    const out: MapIcon[] = [];
    for (const v of this.vehicles) {
      if (v.owned && v !== this.inVeh && v !== this.carriedScooter) {
        const inside = v.owned.scooterIndoor && this.L.buildings[v.owned.scooterIndoor.location.b];
        out.push({ x: inside?.door.x ?? v.x, z: inside?.door.z ?? v.z, icon: v.isScooter ? '🛴' : '🚘', color: '#2563eb', size: 0.8, clamp: false });
      }
      if (v.role === 'police' && v.sirens) out.push({ x: v.x, z: v.z, icon: '🚓', color: Math.floor(performance.now() / 250) % 2 ? '#dc2626' : '#2563eb', size: 0.8 });
    }
    if (this.taxi) out.push({ x: this.taxi.v.x, z: this.taxi.v.z, icon: '🚕', color: '#eab308', clamp: true, pulse: true });
    if (this.service) out.push({ x: this.service.v.x, z: this.service.v.z, icon: this.service.kind === 'ambulance' ? '🚑' : '🚓', color: '#dc2626', clamp: true });
    const t = this.gpsTarget();
    if (t) out.push({ x: t.x, z: t.z, icon: t.job ? '⭐' : '📍', color: t.job ? '#f59e0b' : '#b54dff', clamp: true, pulse: true, size: 1.05 });
    if (this.net) for (const p of this.net.others()) { const r = this.remotes.get(p.id); if (r) { const q = r.ikey ? { x: p.x, z: p.y } : r; out.push({ x: q.x, z: q.z, icon: r.inVeh ? '🚗' : '●', color: r.color, label: r.name, size: 0.75, clamp: true }); } }
    return out;
  }
  playerWorldPos() {
    if (this.interior && this.state.location) { const b = this.L.buildings[this.state.location.b]; return { x: b.door.x, z: b.door.z, a: b.door.a }; }
    if (this.inVeh) return { x: this.inVeh.x, z: this.inVeh.z, a: this.inVeh.heading };
    const rv = this.rideVeh(); if (rv) return { x: rv.x, z: rv.z, a: rv.heading };
    return { x: this.px, z: this.pz, a: this.pa };
  }
  /** цель маршрута GPS */
  gpsTarget(): { x: number; z: number; job: boolean } | null {
    const qt = !this.job && !this.destination && !this.courierTarget() ? this.questTarget() : null; if (qt) return { ...qt, job: true };
    if (this.job?.type === 'farm') {
      const j = this.job, F = this.L.livestock;
      const next = j.fed.findIndex((f) => !f);
      const p = j.stage === 'pickup' ? F.feed : j.stage === 'feed' ? F.troughs[next < 0 ? 0 : next] : j.stage === 'eggs' ? F.coop : F.crate;
      return { ...p, job: true };
    }
    if (this.job?.type === 'truck') { const j = this.job; const p = j.stage === 'toTruck' ? { x: j.truck.x, z: j.truck.z } : j.stage === 'drive' ? j.drop : { x: 1220, z: 488 }; return { ...p, job: true }; }
    if (this.job?.type === 'factory') { const p = this.job.stage === 'pickup' ? this.L.industrial.pickup : { x: this.L.industrial.trucks[this.job.truck].x, z: 570.5 }; return { ...p, job: true }; }
    const courier = this.courierTarget(); if (courier) return { ...courier, job: true };
    if (this.taxi && this.taxi.stage === 'coming') return { x: this.taxi.v.x, z: this.taxi.v.z, job: false };
    if (this.destination) return { ...this.destination, job: false };
    return null;
  }
  private gpsKey = '';
  private updateGps() {
    const t = this.gpsTarget();
    if (!t) { this.gpsRoute = null; this.gpsKey = ''; return; }
    const p = this.playerWorldPos();
    // автопилот/такси — показываем их реальный маршрут
    const ai = this.inVeh?.ai && (this.autopilot || this.passenger) ? this.inVeh.ai : null;
    if (ai && ai.mode === 'route' && ai.route.length > 1) {
      const remaining=ai.route.slice(ai.k);
      const valid=Number.isInteger(ai.k) && ai.k>=0 && ai.k<ai.route.length && remaining.every((n,i)=>{
        const node=this.L.nodes[n];
        return !!node && Number.isFinite(node.x) && Number.isFinite(node.z) && (i===0 || (this.L.adj[remaining[i-1]] ?? []).some(link=>link?.n===n && validRoadLink(this.L,remaining[i-1],link)));
      });
      if (valid) {
        // A final point may lie mid-edge; the opposite endpoint exists only
        // to steer on that edge and must not appear beyond the destination.
        const nodeIds=ai.final ? remaining.slice(1,-1) : remaining.slice(1);
        const pts = [{ x: p.x, z: p.z }, ...nodeIds.map((n) => ({ x: this.L.nodes[n].x, z: this.L.nodes[n].z }))];
        if (ai.final) pts.push(ai.final);
        this.gpsRoute = pts; return;
      }
      this.gpsRoute=null; this.gpsKey=''; return;
    }
    const from = nearestNodeFast(this.L, p.x, p.z);
    const r = nearestRoadPoint(this.L, t.x, t.z); const e = this.L.edges[r.e];
    if (!e) { this.gpsRoute = null; this.gpsKey = ''; return; }
    const to = Math.hypot(this.L.nodes[e.a].x - r.x, this.L.nodes[e.a].z - r.z) < Math.hypot(this.L.nodes[e.b].x - r.x, this.L.nodes[e.b].z - r.z) ? e.a : e.b;
    const key = from + ':' + to + ':' + Math.round(t.x) + ':' + Math.round(t.z);
    if (key === this.gpsKey && this.gpsRoute) { this.gpsRoute[0] = { x: p.x, z: p.z }; return; }
    this.gpsKey = key;
    const path = astar(this.L, from, to);
    this.gpsRoute = path ? [{ x: p.x, z: p.z }, ...path.map((n) => ({ x: this.L.nodes[n].x, z: this.L.nodes[n].z })), { x: r.x, z: r.z }, { x: t.x, z: t.z }] : null;
  }
  drawMinimap(cv: HTMLCanvasElement) {
    const g = cv.getContext('2d'); if (!g || !this.mapIdx) return;
    const W = cv.width, H = cv.height, dpr = W / (cv.clientWidth || W);
    const p = this.playerWorldPos();
    const fast = this.inVeh ? Math.min(1, Math.abs(this.inVeh.speed) / 30) : 0;
    const scale = this.settings.minimapZoom * 1.15 * dpr * (1 - fast * 0.4); // пикселей на метр
    const rotate = this.settings.minimapRotate;
    const rot = rotate ? Math.PI + this.camYaw : 0;
    const v: MapView = { cx: p.x, cz: p.z, scale, rot, ox: W / 2, oy: rotate ? H * 0.6 : H / 2 };
    g.save();
    const rr = 14 * dpr;
    g.beginPath(); g.roundRect(0, 0, W, H, rr); g.clip();
    drawMap(g, this.mapIdx, v, W, H, { route: this.gpsRoute, buildings: true, online: this.online });
    this.poiT--; if (!this.poiCache || this.poiT <= 0) { this.poiCache = this.markers(); this.poiT = 30; }
    g.save(); g.scale(dpr, dpr);
    const vS = { ...v, scale: v.scale / dpr, ox: v.ox / dpr, oy: v.oy / dpr };
    drawIcons(g, vS, W / dpr, H / dpr, this.poiCache.map((m) => ({ ...m, size: (m.size ?? 1) * 0.8 })), null);
    drawIcons(g, vS, W / dpr, H / dpr, this.dynMarkers().map((m) => ({ ...m, label: undefined })), 0, true);
    drawPlayerArrow(g, vS.ox, vS.oy, rot + Math.PI - p.a, 0.9);
    // компас: север
    const n = toScreen(vS, p.x, p.z - 1e4); const dx = n.x - vS.ox, dy = n.y - vS.oy;
    const k = Math.max(Math.abs(dx) / (W / dpr / 2 - 12), Math.abs(dy) / (H / dpr / 2 - 12)) || 1;
    const nx = W / dpr / 2 + dx / k * 0.98, ny = H / dpr / 2 + dy / k * 0.98;
    g.fillStyle = '#0f172a'; g.beginPath(); g.arc(nx, ny, 9, 0, 7); g.fill(); g.fillStyle = '#f87171'; g.font = 'bold 11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('С', nx, ny + 0.5);
    g.restore();
    // рамка
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2.5 * dpr; g.beginPath(); g.roundRect(1.25 * dpr, 1.25 * dpr, W - 2.5 * dpr, H - 2.5 * dpr, rr); g.stroke();
  }
  drawBigMap(cv: HTMLCanvasElement, view: { cx: number; cz: number; scale: number }, dpr = 1) {
    const g = cv.getContext('2d'); if (!g || !this.mapIdx) return;
    const W = cv.width, H = cv.height;
    const v: MapView = { cx: view.cx, cz: view.cz, scale: view.scale * dpr, rot: 0, ox: W / 2, oy: H / 2 };
    drawMap(g, this.mapIdx, v, W, H, { route: this.gpsRoute, labels: true, buildings: view.scale > 0.25, online: this.online });
    g.save(); g.scale(dpr, dpr);
    const vS = { ...v, scale: view.scale, ox: W / dpr / 2, oy: H / dpr / 2 };
    const sz = Math.max(0.75, Math.min(1.3, view.scale * 1.4));
    drawIcons(g, vS, W / dpr, H / dpr, this.markers().map((m) => ({ ...m, size: (m.size ?? 1) * sz })), null);
    drawIcons(g, vS, W / dpr, H / dpr, this.dynMarkers(), null);
    const p = this.playerWorldPos(); const q = toScreen(vS, p.x, p.z);
    drawPlayerArrow(g, q.x, q.y, Math.PI - p.a, 1.1);
    g.restore();
  }
  // ================= ДАЛЬНОБОЙЩИК =================
  truckOrders(): TruckOrder[] {
    const per = Math.floor(Date.now() / (5 * 60 * 1000)); const r = new RNG(per * 13 + 5);
    const cargos = ['Стройматериалы', 'Продукты', 'Электроника', 'Мебель', 'Запчасти', 'Удобрения', 'Металлопрокат', 'Бытовая химия', 'Напитки'];
    const D = this.L.depot; const dests = this.L.truckDests.filter((d) => d.x < D.x0 || d.x > D.x1 || d.z < D.z0 || d.z > D.z1);
    const out: TruckOrder[] = [];
    if (this.canWriteSoloProgress()) {
      for (const k of this.state.kiosks) {
        const own = k && this.soloKiosk(k.id), pending = own && readSoloKioskLogistics(own.soloLogistics)?.pending;
        const spot = own && this.L.kiosks[own.id];
        if (!own || !pending || !spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.z)) continue;
        const dist = Math.round(Math.hypot(spot.x - 1220, spot.z - 480) * 1.3);
        out.push({name:`Ларёк №${own.id + 1} «${KIOSK_TYPES[spot.type].name}»`,x:spot.x,z:spot.z,
          cargo:`Товары для бизнеса · ${pending.qty} шт.`,dist,pay:Math.round((260 + dist * 0.85) / 10) * 10,
          soloSupply:{kiosk:own.id,serial:pending.serial,qty:pending.qty}});
      }
    }
    for (let i = 0; i < 5 && dests.length; i++) {
      const d = dests[Math.floor(r.next() * dests.length)];
      const dist = Math.round(Math.hypot(d.x - 1220, d.z - 480) * 1.3);
      out.push({ name: d.name, x: d.x, z: d.z, cargo: r.pick(cargos), dist, pay: Math.round((260 + dist * 0.85) / 10) * 10 });
    }
    return out;
  }
  hireTrucker() { if (this.state.trucker) return; if (!this.pay(200)) return; this.state.trucker = true; this.toast('🚚 Вы приняты дальнобойщиком в «Восток-Транс»! Выберите первый заказ'); this.save(); }
  takeTruckOrder(o: TruckOrder) {
    if (!this.state.trucker) { this.toast('Сначала устройтесь на работу в офисе «Восток-Транс»'); return; }
    if (this.job) { this.toast('Сначала завершите текущую работу'); return; }
    if (o.soloSupply) {
      const trip = o.soloSupply;
      const fresh = this.truckOrders().find(candidate => candidate.soloSupply?.kiosk === trip.kiosk
        && candidate.soloSupply.serial === trip.serial && candidate.soloSupply.qty === trip.qty);
      if (!fresh) { this.toast('Поставка уже изменилась. Обновите список заказов'); return; }
      o = fresh;
    }
    const drop = this.roadSpotNear(o.x, o.z);
    if (!drop) { this.toast('Маршрут недоступен — попробуйте позже'); return; }
    const bay = this.L.depot.bays.find((b) => !this.vehicles.some((v) => Math.hypot(v.x - b.x, v.z - b.z) < 6)) ?? this.L.depot.bays[0];
    const truck = new Vehicle(['semi', 'magistral2', 'dalnoboy', 'severyanin', 'titanxl', 'refr'][Math.floor(Math.random() * 6)], 'job', ['#9f1239', '#1e40af', '#f8fafc', '#15803d'][Math.floor(Math.random() * 4)]);
    truck.place(bay.x, bay.z, bay.a); truck.fuel = 100; this.addVehicle(truck);
    this.kioskSupplyRetryAt = 0;
    this.job = { type: 'truck', stage: 'toTruck', order: o, drop: { x: drop.x, z: drop.z }, truck };
    this.closePanel(); this.toast(`🚚 Заказ принят: «${o.cargo}» → ${o.name}. Фура ждёт на площадке`);
  }
  private updateTruckJob() {
    const j = this.job; if (!j || j.type !== 'truck') return;
    const t = j.truck; const inTruck = this.inVeh === t && !this.passenger;
    if (!this.vehicles.includes(t)) { this.job = null; this.toast('Фура потеряна — рейс отменён'); return; }
    if (j.stage === 'toTruck' && inTruck) { j.stage = 'drive'; this.toast(`Везите груз: ${j.order.name} (${(j.order.dist / 1000).toFixed(1)} км). Повреждения снижают оплату`); }
    if (j.stage === 'drive' && inTruck && Math.hypot(t.x - j.drop.x, t.z - j.drop.z) < 18 && Math.abs(t.speed) < 1.5) {
      const pay = Math.round(j.order.pay * (0.5 + 0.5 * t.condition));
      if (j.order.soloSupply) {
        if (Date.now() < this.kioskSupplyRetryAt) return;
        const result = this.finishSoloKioskSupply(j.order.soloSupply, pay);
        if (result !== 'ok') {
          this.kioskSupplyRetryAt = Date.now() + 5000;
          this.toast(result === 'storage' ? 'Не удалось сохранить поставку. Попробуем ещё раз; груз остаётся в заказе'
            : result === 'limit' ? 'Оплата рейса не помещается в баланс; освободите место и вернитесь'
            : 'Заказ изменился: завершите рейс и проверьте склад');
          return;
        }
      } else this.state.money += pay;
      // Change the stage immediately after the committed snapshot, before any
      // cosmetic callbacks, so this trip cannot be paid/delivered twice.
      j.stage = 'return'; this.sound.coin();
      this.toast(`📦 Груз доставлен${j.order.soloSupply ? `: склад пополнен на ${j.order.soloSupply.qty} шт.` : ''} · +$${pay}${t.condition < 0.95 ? ` (повреждения −$${j.order.pay - pay})` : ''}. Верните фуру на терминал за бонус или завершите работу`);
    }
    if (j.stage === 'return' && inTruck && Math.hypot(t.x - 1220, t.z - 485) < 30 && Math.abs(t.speed) < 1.5) {
      this.state.money += 120; this.sound.coin();
      this.exitVehicle(true); this.removeVehicle(t); this.job = null;
      this.toast('🚚 Фура возвращена: +$120. Новый заказ — у диспетчера');
    }
    if (!inTruck && j.stage !== 'toTruck' && Math.hypot(t.x - this.px, t.z - this.pz) > 220) { if (this.vehicles.includes(t)) this.removeVehicle(t); this.job = null; this.toast('Вы бросили фуру — рейс отменён'); }
  }
  // ================= СЮЖЕТ =================
  setupQuest() {
    this.removeQuestPeds();
    if (this.online || this.offlineWalk) return;
    const q = (this.state.quest ??= { step: 0 });
    if (q.done) return;
    const look = { ...randomLook(false, 4242), gender: 'm' as const, hair: 'bald', top: 'suit', topColor: '#374151', bottom: 'trousers', bottomColor: '#1f2937' };
    this.questPeds.vasya = this.peds.addQuest(look, this.L.playerSpawn.x - 4, this.L.playerSpawn.z - 1.2, 0.6, 'quest');
    if (q.step === 5) q.step = 4; // бандиты не сохраняются — повтор встречи
  }
  removeQuestPeds() {
    if (this.questPeds.vasya) this.peds.removePed(this.questPeds.vasya);
    for (const t of this.questPeds.thugs) if (this.peds.peds.includes(t)) this.peds.removePed(t);
    this.questPeds = { vasya: null, thugs: [] };
  }
  private questAdvance(to: number, msg: string) { const q = this.state.quest; if (!q) return; q.step = to; this.toast(msg); this.sound.coin(); this.save(); }
  questEvent(kind: 'water' | 'vehicle') {
    const q = this.state.quest; if (!q || q.done || this.online || this.offlineWalk) return;
    if (kind === 'water' && q.step === 1) this.questAdvance(2, '✅ Вода куплена. Теперь найдите транспорт — подойдёт любая машина или самокат');
    if (kind === 'vehicle' && q.step === 2) this.questAdvance(3, '✅ Транспорт есть! Езжайте в гаражный кооператив за посылкой (метка на карте)');
  }
  talkVasya() {
    const q = this.state.quest; if (!q) return;
    if (q.step === 0) {
      this.openPanel({ type: 'info', title: '🧔 Дядя Вася', text: 'О, новенький! Добро пожаловать в Лос-Город. Город суровый: сначала попей водички — купи в магазине 24/7. Потом раздобудь колёса, забери мою посылку в гаражах и отвези Лёхе на пляж. Справишься — не обижу.' });
      this.questAdvance(1, '📜 Задание: купите воду в магазине 24/7');
    } else if (q.step === 6) {
      this.state.money += 3000; this.state.inventory.pistol = 1; (this.state.ammoBy ??= {}).p = (this.state.ammoBy.p ?? 0) + 30;
      q.step = 7; this.save();
      this.openPanel({ type: 'info', title: '🧔 Дядя Вася', text: 'Бандиты? Ну ты даёшь! Держи $3000 и мой старый пистолет «Оса-9» с патронами. Но расслабляться рано: на пляже открылся «Поплавок» — купи удочку, поймай карася, и я расскажу, зачем мне рыба. Городская легенда, сам понимаешь.' });
      this.toast('🎣 Глава 2: купите удочку в магазине «Поплавок»'); this.sound.coin();
    } else if (q.step === 9) {
      this.state.money += 2500;
      (this.state.inventory.bait = (this.state.inventory.bait ?? 0) + 20);
      q.step = 10; this.save();
      this.openPanel({ type: 'info', title: '🧔 Дядя Вася', text: 'Карась! Настоящий! Держи $2500 и наживку. Но есть дело важнее рыбы: в мэрии Лос-Города лежит конверт для Кленовки. Забери его в мэрии — она в центре города — и отвези в деревенскую администрацию. Только никому не говори, что от меня.' });
      this.toast('📜 Глава 3: заберите конверт в мэрии Лос-Города'); this.sound.coin();
    } else if (q.step === 12) {
      this.state.money += 5000;
      (this.state.inventory.energy_drink = (this.state.inventory.energy_drink ?? 0) + 2);
      q.done = true; this.save();
      this.openPanel({ type: 'info', title: '🧔 Дядя Вася', text: 'Значит, договорились. Держи $5000 — это за молчание и за скорость. Мэрия теперь у нас в руках, а ты — свой человек в городе. Заходи, у меня всегда найдётся работа.' });
      this.toast('🏆 Сюжет пройден: +$5000'); this.sound.coin();
      const world = this.state;
      setTimeout(() => { if (!this.disposed && this.state === world) this.removeQuestPeds(); }, 8000);
    }
  }
  questTarget(): { x: number; z: number } | null {
    const q = this.state.quest; if (!q || q.done || this.online) return null;
    const p = this.playerWorldPos();
    switch (q.step) {
      case 0: case 6: case 9: case 12: return this.questPeds.vasya ? { x: this.questPeds.vasya.x, z: this.questPeds.vasya.z } : null;
      case 10: { const b = this.L.buildings.filter((x) => x.kind === 'cityhall')[0]; return b ? { x: b.door.x, z: b.door.z } : { x: 510, z: 510 }; }
      case 11: { const b = this.L.buildings.filter((x) => x.kind === 'vadmin' && (x.village ?? '').includes('Кленовка'))[0]; return b ? { x: b.door.x, z: b.door.z } : { x: 600, z: 1670 }; }
      case 7: { const b = this.L.buildings.filter((x) => x.kind === 'fishshop').sort((a, c) => Math.hypot(a.door.x - p.x, a.door.z - p.z) - Math.hypot(c.door.x - p.x, c.door.z - p.z))[0]; return b ? { x: b.door.x, z: b.door.z } : null; }
      case 8: return { x: -205, z: 500 };
      case 1: { const b = this.L.buildings.filter((x) => x.kind === 'shop24').sort((a, c) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(c.x - p.x, c.z - p.z))[0]; return b ? { x: b.door.x, z: b.door.z } : null; }
      case 3: return { x: 1 * 60 + 30, z: 5 * 60 + 8 };
      case 4: return { x: -158, z: 480 };
      default: return null;
    }
  }
  questText(): string | null {
    const q = this.state.quest; if (!q || q.done || this.online) return null;
    const t = QUEST_STEPS[q.step] ?? '';
    if (q.step === 5) return `${t} (${q.kills ?? 0}/2)`;
    if (q.step === 8) return `${t}${(this.state.inventory.rod ?? 0) > 0 ? ' — забросьте у воды' : ''}`;
    return t;
  }
  private updateQuest() {
    const q = this.state.quest; if (!q || q.done || this.online || this.offlineWalk) return;
    const w = this.playerWorldPos();
    if (q.step === 3 && Math.hypot(w.x - 90, w.z - 308) < 14) this.questAdvance(4, '📦 Посылка у вас! Отвезите её Лёхе на пляж');
    if (q.step === 4 && Math.hypot(w.x + 158, w.z - 480) < 14 && !this.interior) {
      q.kills = 0; q.step = 5;
      const tl = (seed: number) => ({ ...randomLook(false, seed), gender: 'm' as const, top: 'hoodie', topColor: '#111827', hair: 'buzz' });
      for (let k = 0; k < 2; k++) this.questPeds.thugs.push(this.peds.addQuest(tl(900 + k), w.x + 6 + k * 2, w.z + 4 - k * 6, 0, 'thug', true));
      this.toast('⚠️ Это подстава! Лёхи нет — на вас напали бандиты. Отбейтесь!'); this.sound.hurt();
    }
    if (q.step === 5 && (q.kills ?? 0) >= 2) { for (const t of this.questPeds.thugs) setTimeout(() => this.peds.peds.includes(t) && this.peds.removePed(t), 6000); this.questPeds.thugs = []; this.questAdvance(6, '✅ Бандиты повержены! Вернитесь к дяде Васе'); }
    // глава 2: снасти и рыбалка
    if (q.step === 7 && (this.state.inventory.rod ?? 0) > 0) this.questAdvance(8, '🎣 Удочка есть! Идите на пляж и забросьте снасть у воды');
    if (q.step === 8 && (this.state.inventory.rod ?? 0) > 0 && Math.hypot(w.x + 205, w.z - 500) < 45 && !this.interior) {
      this.state.inventory.fish = (this.state.inventory.fish ?? 0) + 1;
      this.sound.coin(); this.questAdvance(9, '🐟 Карась пойман! Отвезите улов дяде Васе');
    }
    // глава 3: конверт мэрия Лос-Города → администрация Кленовки
    if (q.step === 10 && !this.interior) {
      const b = this.questTarget();
      if (b && Math.hypot(w.x - b.x, w.z - b.z) < 16) { this.state.inventory.envelope = 1; this.questAdvance(11, '✉️ Конверт у вас! Отвезите его в администрацию Кленовки'); }
    }
    if (q.step === 11 && !this.interior) {
      const b = this.questTarget();
      if (b && Math.hypot(w.x - b.x, w.z - b.z) < 16) { this.state.inventory.envelope = 0; this.questAdvance(12, '✅ Конверт доставлен! Возвращайтесь к дяде Васе'); }
    }
  }
  skipQuest() { const q = this.state.quest; if (!q) return; q.done = true; this.removeQuestPeds(); this.toast('Сюжет пропущен'); this.save(); }
  // ================= ОГОРОД И ПОДВАЛ =================
  enterBasement(b: Building, silent = false) {
    if (!this.state.properties.includes(`${b.id}:0`)) { this.toast('Подвал заперт — это не ваш дом'); return; }
    this.setInterior(buildInterior('basement', { seed: b.id }), 'basement');
    this.state.location = { b: b.id, sub: 1 };
    if (this.carriedScooter) this.save();
    if (!silent) this.sound.door();
  }
  plantProgress(key: string) { const p = this.state.plants?.[key]; if (!p) return -1; const c = CROPS[p.crop]; return c ? Math.min(1, (Date.now() - p.t) / (c.time * 1000)) : -1; }
  private plantPrompt(key: string, basement: boolean, green = false): Prompt {
    const p = this.state.plants?.[key]; const pr = this.plantProgress(key);
    if (!p) return { text: `E — посадить семена (${green ? 'грядка в оранжерее — растёт всё и быстрее' : basement ? 'горшок в подвале' : 'грядка'})`, keys: ['E'], act: () => this.openPanel({ type: 'plant', key, basement: basement && !green }) };
    const c = CROPS[p.crop];
    if (pr >= 1) return { text: `E — собрать урожай: ${c.name}`, keys: ['E'], act: () => this.harvestPlant(key) };
    const left = Math.ceil((1 - pr) * c.time);
    return { text: `${c.name}: растёт ${Math.round(pr * 100)}% · ещё ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, keys: [], act: () => {} };
  }
  plant(key: string, seedId: string) {
    const it = ITEMS[seedId]; const c = it?.seed ? CROPS[it.seed] : null; if (!c || !this.state.inventory[seedId]) return;
    const basement = key.includes(':pot:');
    const green = basement && this.interiorKind === 'greenhouse';   // оранжерея: подходит любая культура
    if (!green) {
      if (basement && !c.basement) { this.toast('В подвале под лампами растёт только «Дурман»'); return; }
      if (!basement && !c.yard) { this.toast('Это растение нужно выращивать в подвале под лампами'); return; }
    }
    this.state.inventory[seedId]--; if (!this.state.inventory[seedId]) delete this.state.inventory[seedId];
    // в оранжерее урожай созревает заметно быстрее (треть времени уже «прошла»)
    (this.state.plants ??= {})[key] = { crop: c.id, t: Date.now() - (green ? c.time * 1000 * 0.35 : 0) };
    this.closePanel(); this.toast(`🌱 Посажено: ${c.name}. Созреет через ${Math.round(c.time / 60)} мин`); this.save(); this.updatePlants();
  }
  harvestPlant(key: string) {
    const p = this.state.plants?.[key]; if (!p || this.plantProgress(key) < 1) return;
    const c = CROPS[p.crop]; const n = c.yield[0] + Math.floor(Math.random() * (c.yield[1] - c.yield[0] + 1));
    this.state.inventory[c.product] = (this.state.inventory[c.product] ?? 0) + n;
    delete this.state.plants![key]; this.sound.coin(); this.toast(`🧺 Собрано: ${ITEMS[c.product].icon} ${ITEMS[c.product].name} ×${n}`); this.save(); this.updatePlants();
  }
  sellProduce(kind: 'veg' | 'drug') {
    const inv = this.state.inventory; let sum = 0, cnt = 0;
    for (const id of Object.keys(inv)) { const it = ITEMS[id]; if (!it?.sell || (kind === 'drug') !== !!it.drug) continue; sum += it.sell * inv[id]; cnt += inv[id]; delete inv[id]; }
    if (!cnt) { this.toast(kind === 'drug' ? 'Нечего сбывать' : 'Нет урожая на продажу'); return; }
    this.state.money += sum; this.sound.coin();
    this.toast(`${kind === 'drug' ? '🍁 Сбыто' : '🧺 Продано'}: ${cnt} шт. за $${sum}`);
    if (kind === 'drug' && Math.random() < 0.3) this.addWanted(1, 'Сбыт запрещённых веществ');
  }
  private plantMesh(g: THREE.Group, x: number, y: number, z: number, crop: string, pr: number) {
    const c = CROPS[crop]; if (!c) return;
    const k = 0.25 + pr * 0.75, tall = crop === 'sunflower' ? 1.6 : crop === 'durman' ? 1.1 : 0.7;
    const stem = new THREE.Mesh(T.cylB, mat('c:#3f6212')); stem.scale.set(0.03, tall * k, 0.03); stem.position.set(x, y, z); g.add(stem);
    const leaf = new THREE.Mesh(T.ico, mat('c:' + c.leaf)); leaf.scale.set(0.28 * k, 0.22 * k, 0.28 * k); leaf.position.set(x, y + tall * k * 0.6, z); g.add(leaf);
    if (crop === 'durman') { for (let i = 0; i < 3; i++) { const l2 = new THREE.Mesh(T.cone, mat('c:#65a30d')); l2.scale.set(0.18 * k, 0.4 * k, 0.05); l2.position.set(x, y + tall * k * (0.4 + i * 0.2), z); l2.rotation.y = i * 2.1; l2.rotation.z = 0.6; g.add(l2); } }
    if (pr >= 1) {
      if (crop === 'sunflower') { const f = new THREE.Mesh(T.cylB, mat('c:' + c.fruit)); f.scale.set(0.22, 0.05, 0.22); f.rotation.x = 1.2; f.position.set(x, y + tall, z + 0.05); g.add(f); }
      else for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(T.sphere, mat('c:' + c.fruit)); f.scale.setScalar(crop === 'cucumber' ? 0.05 : 0.065); f.position.set(x + Math.cos(i * 1.6) * 0.17, y + tall * 0.45 + (i % 2) * 0.12, z + Math.sin(i * 1.6) * 0.17); g.add(f); }
    }
  }
  updatePlants() {
    const g = this.plantsGroup; g.clear();
    const pl = this.state.plants ?? {}; const keys = Object.keys(pl);
    if (!keys.length) return;
    if (this.interior?.pots && this.state.location?.sub === 1) {
      const b = this.state.location.b; const ig = new THREE.Group();
      this.interior.pots.forEach((pt, i) => { const key = `${b}:pot:${i}`; if (pl[key]) this.plantMesh(ig, pt.x, 0.52, pt.z, pl[key].crop, this.plantProgress(key)); });
      g.add(ig); return;
    }
    if (this.interior) return;
    for (const key of keys) {
      const [bs, kind, is] = key.split(':'); if (kind !== 'bed') continue;
      const b = this.L.buildings[+bs]; const bed = b?.beds?.[+is]; if (!bed || Math.abs(bed.x - this.px) > 120 || Math.abs(bed.z - this.pz) > 120) continue;
      const alongZ = b.w > b.d; const pr = this.plantProgress(key);
      for (const o of [-2.3, 0, 2.3]) this.plantMesh(g, bed.x + (alongZ ? 0 : o), 0.37, bed.z + (alongZ ? o : 0), pl[key].crop, pr);
    }
  }
  setVehicleSideText(uid: string, raw: string): boolean {
    if (!this.online && !this.canWriteSoloProgress()) return false;
    if(this.online && (!this.net?.ready || this.economyLabPaused)){this.toast('Подключитесь к серверу и дождитесь сохранения');return false;}
    const owned=this.state.vehicles.find(o=>o.uid===uid);
    const v=this.vehicles.find(car=>car.owned===owned && car.owned?.uid===uid);
    const atService=!!v && this.L.buildings.some(b=>b.kind==='service' && Math.hypot(b.door.x-v.x,b.door.z-v.z)<15);
    if(this.interior || this.panel?.type!=='tuning' || this.panel.uid!==uid || !v || !owned || !v.model.group.visible || Math.abs(v.speed)>=0.3 || !atService || !['bus','truck','semi'].includes(v.spec.body)) {
      this.toast('Надпись доступна для своего неподвижного автобуса или грузовика у автосервиса');return false;
    }
    const text=raw.replace(/\s+/g,' ').trim();const problem=checkChat(text);
    if(text.length>48 || problem){this.toast(problem || 'Максимум 48 символов');return false;}
    const old=owned.sideText;owned.sideText=text;
    if(this.online){this.save();}
    else {try {localStorage.setItem(SAVE_KEY,JSON.stringify(this.state));}catch{owned.sideText=old;this.toast('Не удалось сохранить надпись');return false;}}
    v.model.setSideText(text);this.toast(this.online ? 'Надпись изменена; сохранение отправлено на сервер' : text?'Надпись установлена':'Надпись удалена');return true;
  }
  private nearbyTrunkVehicle(): Vehicle | undefined {
    if (this.inVeh || this.interior || this.rideRemote || this.rideOn) return undefined;
    return this.vehicles.filter(car => car.owned && this.state.vehicles.includes(car.owned) && this.state.vehicles.filter(o => o.uid === car.owned?.uid).length === 1 && !this.listingOfUid(car.owned.uid) && car.model.group.visible && Math.abs(car.speed) < 0.3 && trunkMotionKind(car.spec.body, car.spec.variant) !== null)
      .map(car => { const f = car.forward(); return { car, distance: Math.hypot(this.px - (car.x - f.x * car.spec.len / 2), this.pz - (car.z - f.z * car.spec.len / 2)) }; })
      .filter(x => x.distance < 2.5).sort((a,b) => a.distance - b.distance)[0]?.car;
  }
  private interactTrunk(v: Vehicle) {
    if (this.nearbyTrunkVehicle() !== v) { this.toast('Подойдите сзади к своей неподвижной машине'); return; }
    if (this.online) { this.testTrunkCommand(); return; }
    if (this.listingOfUid(v.owned!.uid)) { this.toast('Сначала снимите машину с продажи'); return; }
    const anim = this.testTrunks.get(v);
    if (!anim || !anim.opening) { this.testTrunkCommand(); return; }
    if (anim.elapsed < TRUNK_OPEN_SECONDS[anim.kind]) { this.toast('Подождите, пока багажник откроется'); return; }
    this.openPanel({type:'trunk',uid:v.owned!.uid});
  }
  transferSoloTrunk(uid: string, id: string, amount: number, direction: 'put' | 'take'): boolean {
    const car = this.nearbyTrunkVehicle();
    const anim = car && this.testTrunks.get(car);
    if (!this.canWriteSoloProgress() || this.panel?.type !== 'trunk' || this.panel.uid !== uid || !car || car.owned?.uid !== uid || this.listingOfUid(uid) || !anim?.opening || anim.elapsed < TRUNK_OPEN_SECONDS[anim.kind] || !car.model.body.getObjectByName('experimental-trunk-pivot')) {
      this.toast('Багажник недоступен'); return false;
    }
    // Оружие, маска и патроны пока исключены: у них есть состояние экипировки.
    const allowed = new Set(Object.keys(ITEMS).filter(k => !ITEMS[k].weapon && !ITEMS[k].ammo && k !== 'mask'));
    if (direction === 'take') for (const key of Object.keys(car.owned.trunk ?? {})) allowed.add(key);
    let result: ReturnType<typeof transferTrunkSolo>;
    try { result = transferTrunkSolo(this.state,uid,id,amount,direction,allowed,localStorage); }
    catch { this.toast('Не удалось сохранить — вещи не перемещены'); return false; }
    if (!result.ok) {
      const errors: Record<string,string> = {storage:'Не удалось сохранить — вещи не перемещены',full:'Багажник заполнен',not_enough:'Недостаточно предметов',invalid:'Предмет недоступен',overflow:'Слишком много предметов',vehicle:'Машина недоступна'};
      this.toast(errors[result.error] ?? 'Не удалось переместить предмет'); return false;
    }
    this.toast(direction === 'put' ? 'Вещи положены в багажник' : 'Вещи забраны'); return true;
  }
  private trunkHasContents(uid: string): boolean {
    const trunk = this.state.vehicles.find(v => v.uid === uid)?.trunk;
    return trunk !== undefined && trunkCount(trunk) !== 0;
  }
  /** Cosmetic online animation; inventory transfer is not yet available online. */
  testTrunkCommand() {
    const v = this.nearbyTrunkVehicle();
    if (!v) { this.toast('Подойдите сзади к своей неподвижной машине'); return; }
    const kind = trunkMotionKind(v.spec.body, v.spec.variant);
    if (!kind || !v.model.setExperimentalTrunkAnimation(true)) { this.toast('На этом транспорте багажник недоступен'); return; }
    if (!v.model.body.getObjectByName('experimental-trunk-pivot')) { this.toast('Крышка отсутствует — сначала отремонтируйте машину'); return; }
    const previous = this.testTrunks.get(v);
    const animation = previous ?? { elapsed: 0, opening: false, kind };
    animation.opening = !animation.opening;
    animation.elapsed = Math.min(animation.elapsed, TRUNK_OPEN_SECONDS[kind]);
    this.testTrunks.set(v, animation);
    if (animation.opening && animation.elapsed === 0) {
      this.pa = Math.atan2(v.x - this.px, v.z - this.pz);
      this.trunkHand = { vehicle: v, started: performance.now(), kind };
    } else this.trunkHand = null;
    this.toast(animation.opening ? (this.online ? 'Багажник открывается. Онлайн-хранение ещё не работает' : 'Багажник открывается. После открытия нажмите E ещё раз') : 'Багажник закрывается');
  }
  // ================= ЧАТ И КОМАНДЫ =================
  chatLog(): ChatMsg[] { return this.net?.chat ?? this.localChat; }
  private pushLocal(m: Omit<ChatMsg, 't'>) { const arr = this.net?.chat ?? this.localChat; arr.push({ ...m, t: Date.now() }); if (arr.length > 80) arr.shift(); }
  chatSubmit(raw: string) {
    // Chat commands can spend money or modify inventory even with a panel open.
    if (this.bankSync) { this.toast('Дождитесь подтверждения банка'); return; }
    const text = raw.trim(); if (!text) return;
    // секретные промокоды можно вводить прямо в чат (например, 7487485747818)
    if (/^\d{4,}$/.test(text)) {
      const r = this.redeemPromo(text);
      if (r && !/^Неверный/.test(r)) { this.toast(r); this.pushLocal({ name: 'Система', text: `${text} — ${r}`, color: '#fca5a5', kind: 'cmd' }); return; }
    }
    if (!text.startsWith('/')) { const problem = checkChat(text); if (problem) { this.toast(problem); return; } if (this.net) this.net.sendChat(text); else this.pushLocal({ name: this.state.nick ?? 'Вы', text, color: '#e5e7eb', me: true }); return; }
    const [cmd0, ...rest] = text.split(/\s+/); const cmd = cmd0.toLowerCase(); const arg = rest.join(' ').trim();
    const sys = (t: string) => this.pushLocal({ name: 'Система', text: t, color: '#93c5fd', kind: 'cmd' });
    switch (cmd) {
      case '/me': if (!arg) { sys('Использование: /me действие'); return; } { const problem = checkChat(arg); if (problem) { sys(problem); return; } } if (this.net) this.net.sendMe(arg); else this.pushLocal({ name: this.state.nick ?? 'Вы', text: arg, color: '#c084fc', kind: 'me', me: true }); return;
      case '/smi': case '/news': case '/сми': {
        if (arg.length < 3) { sys('Использование: /smi текст объявления ($300) или /reklama — щит на час'); return; }
        const chk = checkText(arg, 'news');
        if (!chk.ok) { sys('СМИ не приняли текст: ' + chk.error); return; }
        if (this.state.money < 300) { sys('Объявление в СМИ стоит $300 — недостаточно денег'); return; }
        this.state.money -= 300; this.sound.coin();
        if (this.net) this.net.sendNews(chk.clean); else this.pushLocal({ name: this.state.nick ?? 'Вы', text: chk.clean, color: '#facc15', kind: 'news', me: true });
        this.toast('📰 Объявление опубликовано в СМИ'); return;
      }
      case '/reklama': case '/ads': case '/реклама': this.openPanel({ type: 'ads' }); return;
      case '/mm': this.openPanel({ type: 'passport' }); return;
      case '/lk': this.toggleCarLock(); return;
      case '/home': this.openPanel({ type: 'phone', tab: 'homes' }); return;
      case '/biz': this.openPanel({ type: 'phone', tab: 'biz' }); return;
      case '/e': case '/anim': { const n = parseInt(arg, 10); if (n >= 1 && n <= EMOTES.length) this.playEmote(EMOTES[n - 1].id); else this.openPanel({ type: 'emotes' }); return; }
      case '/obm': case '/trade': {
        if (!this.net) { sys('Обмен доступен только в онлайне'); return; }
        if (!arg) { sys('Использование: /obm ник'); return; }
        if (['да', 'yes', 'принять'].includes(arg.toLowerCase())) { this.tradeAccept(); return; }
        this.tradeRequest(arg); return;
      }
      case '/sellhome': this.sellHome(arg); return;
      case '/cam': case '/selfie': this.startCamera(cmd === '/selfie' ? 'selfie' : 'rear'); return;
      case '/help': case '/помощь': {
        sys(`Всего команд: ${COMMANDS.length}. /cmds — полная справка, /cmds авто — по категории`);
        for (const c of Object.keys(CAT_NAMES) as CmdCat[]) sys(`${CAT_NAMES[c]}: ${COMMANDS.filter((x) => x.cat === c).map((x) => '/' + x.name).join(' ')}`);
        return;
      }
      default:
        if (runCommand(this, text)) return;
        sys(`Неизвестная команда ${cmd}. Введите /help`);
    }
  }
  /** сообщение системы в чат (используют команды и подсказки) */
  sysMsg(text: string) { this.pushLocal({ name: 'Система', text, color: '#93c5fd', kind: 'cmd' }); }
  /** «🌤 Погода»: сводка в чат (погода — это картинка, на управление не влияет) */
  weatherSay(mode?: 'clear' | 'cloud' | 'rain' | 'snow') {
    const m = mode ?? this.weather.mode;
    const hour = Math.floor(this.state.gameTime / 60) % 24;
    const base = 15 + Math.round(6 * Math.sin(((hour - 9) / 24) * Math.PI * 2));
    const temp = base + (m === 'rain' ? -4 : m === 'snow' ? -16 : m === 'cloud' ? -2 : 2);
    const what = m === 'rain' ? 'дождь' : m === 'snow' ? 'снег' : m === 'cloud' ? 'облачно, без осадков' : 'ясно';
    const tail = m === 'rain' ? 'Дорога мокрая — тормозите заранее.' : m === 'snow' ? 'Снег: видимость хуже, дистанцию держите больше.' : m === 'cloud' ? 'Ветер слабый, на дороге сухо.' : 'Отличная погода для прогулки.';
    this.pushLocal({ name: '🌤 Погода', text: `${what} · ${temp > 0 ? '+' : ''}${temp} °C · Лос-Город. ${tail}`, color: '#7dd3fc', kind: 'weather' });
  }
  /** сохранить прогресс (публичная обёртка) */
  saveGame() { this.save(); }
  /** открыть планшет на нужном экране */
  openTablet(screen?: string) { this.openPanel({ type: 'phone', tab: screen }); }
  /** перевод денег игроку в онлайне */
  giveMoney(nick: string, amt: number) {
    if (this.bankSync) { this.toast('Дождитесь подтверждения банка'); return; }
    if (!this.net) { this.sysMsg('Переводы работают в онлайне — подключитесь к серверу'); return; }
    // The observation mask suppresses some messages to its target. Refuse
    // locally before touching the wallet, both during authorization and while
    // watching, and never reveal the reason to another player.
    if (this.spectateStarting || this.spectateId != null) { this.sysMsg('Сначала завершите наблюдение, затем повторите передачу'); return; }
    const p = this.net.findByNick(nick);
    if (!p) { this.sysMsg(`Игрок «${nick}» не в сети`); return; }
    if (amt <= 0) return;
    if (this.state.money < amt) { this.sysMsg(`Недостаточно денег: нужно $${amt.toLocaleString('ru')}`); return; }
    this.state.money -= amt;
    this.net.sendGift('money', amt, 0, p.nick ?? nick);
    this.sound.coin(); this.save();
    this.sysMsg(`💵 Переведено ${p.nick ?? nick}: $${amt.toLocaleString('ru')}`);
  }
  /** передача предмета игроку в онлайне */
  giveItem(nick: string, item: string, count: number) {
    if (this.bankSync) { this.toast('Дождитесь подтверждения банка'); return; }
    if (!this.net) { this.sysMsg('Передача предметов работает в онлайне'); return; }
    if (this.spectateStarting || this.spectateId != null) { this.sysMsg('Сначала завершите наблюдение, затем повторите передачу'); return; }
    const p = this.net.findByNick(nick);
    if (!p) { this.sysMsg(`Игрок «${nick}» не в сети`); return; }
    const have = this.state.inventory[item] ?? 0;
    if (!ITEMS[item]) { this.sysMsg(`Нет такого предмета: ${item}. Список — в инвентаре`); return; }
    if (have < count || count <= 0) { this.sysMsg(`У вас ${have} шт. «${ITEMS[item].name}»`); return; }
    this.state.inventory[item] = have - count;
    if (this.state.inventory[item] <= 0) delete this.state.inventory[item];
    if (item === this.weapon && !this.state.inventory[item]) this.setWeapon('fists');
    this.ensureOwnedMask();
    this.net.sendGift('item', item, count, p.nick ?? nick);
    this.save();
    this.sysMsg(`📦 Передано ${p.nick ?? nick}: ${ITEMS[item].name} ×${count}`);
  }
  private ensureOwnedMask() {
    if (this.state.look.mask && !(this.state.inventory.mask > 0)) {
      this.state.look = { ...this.state.look, mask: false }; this.player.setLook(this.state.look); this.netN = 0; this.save();
    }
  }
  toggleMask() {
    if (!this.state.look.mask && !(this.state.inventory.mask > 0)) { this.toast('Купите маску в супермаркете, магазине 24/7 или сельмаге'); return; }
    this.state.look = { ...this.state.look, mask: !this.state.look.mask };
    this.player.setLook(this.state.look); this.netN = 0; this.save();
    this.toast(this.state.look.mask ? 'Маска надета: пешком вас труднее узнать издалека' : 'Маска снята');
  }
  // ================= ЗАМОК АВТО =================
  toggleCarLock() {
    const w = this.playerWorldPos();
    const v = this.inVeh?.owned ? this.inVeh : this.vehicles.filter((x) => x.owned).sort((a, b) => Math.hypot(a.x - w.x, a.z - w.z) - Math.hypot(b.x - w.x, b.z - w.z))[0];
    if (!v?.owned || (v !== this.inVeh && Math.hypot(v.x - w.x, v.z - w.z) > 25)) { this.toast('Рядом нет вашей машины'); return; }
    v.owned.locked = !v.owned.locked; this.sound.beep(); this.netN = 0;
    if (!this.inVeh) { v.model.setLights(true); setTimeout(() => v.model.setLights(false), 350); }
    this.toast(v.owned.locked ? `🔒 ${v.spec.name}: закрыто — пассажиры не сядут` : `🔓 ${v.spec.name}: открыто`); this.save();
  }
  // ================= АНИМАЦИИ =================
  playEmote(id: string) {
    if (this.inVeh || this.rideRemote) { this.toast('Выйдите из транспорта'); return; }
    if (this.isWater(this.px, this.pz) && !this.interior) return;
    this.emote = { id, t0: performance.now() }; this.lying = false; this.crouch = false; this.closePanel();
  }
  private socialNear(id: number): boolean {
    const r = this.remotes.get(id);
    return !!r && r.visible && r.ikey === this.interiorKey() && !this.inVeh && !this.rideRemote && !r.inVeh && Math.hypot(r.x - this.px, r.z - this.pz) <= 3;
  }
  requestHandshake(nick: string) {
    if (!this.net?.legacyServer) { this.sysMsg('Рукопожатие доступно онлайн на сервере с поддержкой событий'); return; }
    const p = this.net.findByNick(nick);
    if (!p || p.id === this.net.id || !this.socialNear(p.id)) { this.sysMsg('Игрок должен быть рядом, пешком и в той же локации'); return; }
    this.socialSent = { to: p.id, until: Date.now() + 15000 };
    this.net.sendEvent({ e: 'social', t: p.id, op: 'request', action: 'handshake' });
    this.sysMsg(`Предложено рукопожатие игроку ${p.nick ?? p.name}`);
  }
  acceptHandshake() {
    const inv = this.socialInvite; this.socialInvite = null;
    if (!this.net?.legacyServer || !inv || inv.until < Date.now() || !this.socialNear(inv.from)) { this.sysMsg('Нет действующего приглашения рядом'); return; }
    this.net.sendEvent({ e: 'social', t: inv.from, op: 'accept', action: 'handshake' });
    this.playEmote('handshake'); this.sysMsg('Рукопожатие принято');
  }
  declineHandshake() {
    const inv = this.socialInvite; this.socialInvite = null;
    if (!inv || inv.until < Date.now() || !this.net?.legacyServer) { this.sysMsg('Нет действующего приглашения'); return; }
    this.net.sendEvent({ e: 'social', t: inv.from, op: 'decline', action: 'handshake' }); this.sysMsg('Приглашение отклонено');
  }
  // ================= ОБМЕН =================
  private th(o: Record<string, number>, m: number) { return JSON.stringify(Object.entries(o).filter(([, n]) => n > 0).sort()) + '|' + m; }
  private tsend(op: 'req' | 'acc' | 'dec' | 'cancel' | 'offer' | 'ready' | 'unready', extra: Record<string, unknown> = {}) { if (this.net && (this.trade || this.tradeInvite || op === 'req')) this.net.sendEvent({ e: 'trade', t: (extra.t as number) ?? this.trade?.peer ?? this.tradeInvite?.from ?? -1, op, ...extra } as NetEvent); }
  tradeRequest(nick: string) {
    const p = this.net?.findByNick(nick); if (!p) { this.toast(`Игрок «${nick}» не найден`); return; }
    if (this.trade) { this.toast('Сначала завершите текущий обмен'); return; }
    this.net!.sendEvent({ e: 'trade', t: p.id, op: 'req' }); this.pendingTradeTo = { id: p.id, t: Date.now() };
    this.toast(`🔁 Запрос обмена отправлен игроку ${p.nick ?? p.name}`);
  }
  private pendingTradeTo: { id: number; t: number } | null = null;
  private openTrade(peer: number) {
    this.trade = { peer, name: this.net?.displayName(peer) ?? '?', mine: {}, myMoney: 0, theirs: {}, theirMoney: 0, myReady: false, theirReady: false, view: 'theirs' };
    this.openPanel({ type: 'trade' });
  }
  tradeAccept() { const inv = this.tradeInvite; if (!inv) { this.toast('Нет входящих запросов'); return; } this.tradeInvite = null; this.net?.sendEvent({ e: 'trade', t: inv.from, op: 'acc' }); this.openTrade(inv.from); }
  tradeDecline() { const inv = this.tradeInvite; if (inv) this.net?.sendEvent({ e: 'trade', t: inv.from, op: 'dec' }); this.tradeInvite = null; this.closePanel(); }
  tradeCancel() { if (this.trade) this.tsend('cancel'); this.trade = null; this.closePanel(); this.toast('Обмен отменён'); }
  private tradeChanged() { const t = this.trade; if (!t) return; t.myReady = false; t.theirReady = false; this.tsend('offer', { items: Object.entries(t.mine).filter(([, n]) => n > 0), money: t.myMoney }); }
  tradeAdd(id: string) { const t = this.trade; if (!t) return; const have = this.state.inventory[id] ?? 0; const cur = t.mine[id] ?? 0; if (cur >= have) return; t.mine[id] = cur + 1; this.tradeChanged(); }
  tradeRemove(id: string) { const t = this.trade; if (!t || !t.mine[id]) return; t.mine[id]--; if (!t.mine[id]) delete t.mine[id]; this.tradeChanged(); }
  tradeMoney(m: number) { const t = this.trade; if (!t) return; t.myMoney = clamp(Math.floor(m) || 0, 0, Math.floor(this.state.money)); this.tradeChanged(); }
  tradeReady() {
    const t = this.trade; if (!t) return;
    for (const [id, n] of Object.entries(t.mine)) if ((this.state.inventory[id] ?? 0) < n) { this.toast('У вас больше нет этих предметов'); return; }
    if (this.state.money < t.myMoney) { this.toast('Недостаточно денег'); return; }
    t.myReady = true; this.tsend('ready', { h: this.th(t.mine, t.myMoney), h2: this.th(t.theirs, t.theirMoney) }); this.tryCompleteTrade();
  }
  private tryCompleteTrade() {
    const t = this.trade; if (!t || !t.myReady || !t.theirReady) return;
    if (t.th !== this.th(t.theirs, t.theirMoney) || t.th2 !== this.th(t.mine, t.myMoney)) return;
    const inv = this.state.inventory;
    for (const [id, n] of Object.entries(t.mine)) { inv[id] = (inv[id] ?? 0) - n; if (inv[id] <= 0) delete inv[id]; if (id === this.weapon && !inv[id]) this.setWeapon('fists'); }
    for (const [id, n] of Object.entries(t.theirs)) if (ITEMS[id]) inv[id] = (inv[id] ?? 0) + n;
    this.ensureOwnedMask();
    this.state.money += t.theirMoney - t.myMoney;
    this.toast(`✅ Обмен с ${t.name} завершён`); this.sound.coin();
    this.trade = null; this.closePanel(); this.save();
  }
  private onTradeEvent(from: number, ev: Extract<NetEvent, { e: 'trade' }>) {
    const name = this.net?.displayName(from) ?? '?';
    if (ev.op === 'req') {
      if (this.trade) { this.net?.sendEvent({ e: 'trade', t: from, op: 'dec' }); return; }
      this.tradeInvite = { from, name, t: Date.now() };
      this.toast(`🔁 ${name} предлагает обмен — /obm да или окно запроса`);
      if (!this.panel) this.openPanel({ type: 'tradeInvite' });
      return;
    }
    if (ev.op === 'acc') { if (this.pendingTradeTo?.id === from && !this.trade) { this.pendingTradeTo = null; this.openTrade(from); } return; }
    if (ev.op === 'dec') { if (this.pendingTradeTo?.id === from) { this.pendingTradeTo = null; this.toast(`${name} отклонил обмен`); } return; }
    const t = this.trade; if (!t || t.peer !== from) return;
    if (ev.op === 'cancel') { this.trade = null; this.closePanel(); this.toast(`${name} отменил обмен`); return; }
    if (ev.op === 'offer') {
      const items: Record<string, number> = {}; for (const [id, n] of ev.items ?? []) if (ITEMS[id] && n > 0) items[id] = Math.min(999, Math.floor(n));
      t.theirs = items; t.theirMoney = Math.max(0, Math.floor(ev.money ?? 0)); t.myReady = false; t.theirReady = false; return;
    }
    if (ev.op === 'ready') { t.theirReady = true; t.th = ev.h; t.th2 = ev.h2; this.tryCompleteTrade(); return; }
  }
  // ================= ОБЩИЙ МИР: кто ведёт NPC =================
  /** NPC и трафик в зоне игрока с меньшим id ведёт он — у остальных они скрыты и показываются его копиями */
  suppressed(x: number, z: number) {
    if (!this.online || !this.net || this.net.id === null) return false;
    for (const r of this.remotes.values()) if (r.id < this.net.id && !r.ikey && Math.abs(r.x - x) + Math.abs(r.z - z) <= NPC_OWNERSHIP_RADIUS) return true;
    return false;
  }
  /** Same coverage as suppressed(), but identify the lowest-ID recipient. */
  private beachSuppressionOwner(x: number, z: number): number | undefined {
    if (!this.online || !this.net || this.net.id === null) return undefined;
    let lowest: number | undefined;
    for (const r of this.remotes.values()) if (r.id<this.net.id && !r.ikey &&
        Math.abs(r.x-x)+Math.abs(r.z-z)<=NPC_OWNERSHIP_RADIUS && (lowest===undefined || r.id<lowest)) lowest=r.id;
    return lowest;
  }
  private applyCarSnapshot(owner: number, list: (string | number)[][]) {
    const now = performance.now(); const seen = new Set<string>();
    for (const r of list) {
      if (!Array.isArray(r) || r.length < 7) continue;
      const [id, type, color, x, z, a, sp, sir] = r as [number, string, string, number, number, number, number, number];
      if (!VEHICLES[type] || !Number.isSafeInteger(id) || id < 1 || ![x, z, a].every(Number.isFinite)) continue;
      const key = owner + ':' + id; seen.add(key);
      let e = this.npcCars.get(key);
      if (!e) { const v = new Vehicle(type, 'npcpuppet', typeof color === 'string' ? color : undefined); v.place(x, z, a, 0); v.hasDriver = true; v.addDummyDriver(id); this.addVehicle(v); e = { v, tx: x, tz: z, ta: a, ts: sp, t: now }; this.npcCars.set(key, e); }
      e.tx = x; e.tz = z; e.ta = a; e.ts = sp; e.t = now; e.v.sirens = !!sir;
    }
    for (const [key, e] of this.npcCars) if (key.startsWith(owner + ':') && !seen.has(key)) { this.removeVehicle(e.v); this.npcCars.delete(key); }
  }
  private updateCarPuppets(dt: number) {
    const now = performance.now();
    for (const [key, e] of this.npcCars) {
      if (now - e.t > 4000) { this.removeVehicle(e.v); this.npcCars.delete(key); continue; }
      const v = e.v; const k = Math.min(1, dt * 6);
      // экстраполяция по скорости + мягкая подтяжка к присланной точке
      v.x += Math.sin(v.heading) * e.ts * dt; v.z += Math.cos(v.heading) * e.ts * dt;
      if (Math.hypot(e.tx - v.x, e.tz - v.z) > 20) { v.x = e.tx; v.z = e.tz; } else { v.x += (e.tx - v.x) * k; v.z += (e.tz - v.z) * k; }
      e.tx += Math.sin(e.ta) * e.ts * dt; e.tz += Math.cos(e.ta) * e.ts * dt;
      v.heading += angleDiff(v.heading, e.ta) * k; v.speed = e.ts;
      v.model.animate(e.ts * dt, 0); if (v.sirens) v.model.sirens(now / 1000); v.sync();
      v.model.group.visible = !this.interior && Math.abs(v.x - this.px) + Math.abs(v.z - this.pz) < this.drawDist();
    }
  }
  removeCarPuppets(owner?: number) { for (const [key, e] of this.npcCars) if (owner === undefined || key.startsWith(owner + ':')) { this.removeVehicle(e.v); this.npcCars.delete(key); } }
  // ================= ДЫМ ОТ ШИН =================
  private spawnSmoke(v: Vehicle) {
    const f = v.forward(); const sx = f.z, sz = -f.x;
    for (const side of [1, -1]) {
      if (this.smoke.length > 60) { const o = this.smoke.shift()!; this.scene.remove(o.s); }
      const s = new THREE.Sprite(this.smokeMat.clone()); const bx = v.x - f.x * v.spec.len * 0.38 + sx * side * v.spec.wid * 0.45, bz = v.z - f.z * v.spec.len * 0.38 + sz * side * v.spec.wid * 0.45;
      s.position.set(bx, v.y + 0.35, bz); s.scale.setScalar(0.6); this.scene.add(s);
      this.smoke.push({ s, life: 1.2, vx: (Math.random() - 0.5) * 0.8, vz: (Math.random() - 0.5) * 0.8 });
    }
  }
  /** тёмный дым из-под капота у повреждённой машины */
  private spawnEngineSmoke(v: Vehicle) {
    const f = v.forward();
    const hx = v.x + f.x * v.spec.len * 0.34, hz = v.z + f.z * v.spec.len * 0.34;
    if (this.smoke.length > 70) { const o = this.smoke.shift()!; this.scene.remove(o.s); }
    const m = this.smokeMat.clone();
    m.color = new THREE.Color(v.condition < 0.2 ? 0x1c1c1f : 0x6b6b72);
    m.opacity = 0.55;
    const s = new THREE.Sprite(m);
    s.position.set(hx, v.y + v.spec.hei * 0.72, hz);
    s.scale.setScalar(0.35 + (this.engineSmokeN++ % 3) * 0.1);
    this.scene.add(s);
    this.smoke.push({ s, life: 1.8, vx: (Math.random() - 0.5) * 0.5 + f.x * 0.4, vz: (Math.random() - 0.5) * 0.5 + f.z * 0.4 });
  }
  /** выхлоп из трубы при газе и «отстрел» (хлопки пламени) на высоких оборотах */
  private updateExhaust(dt: number, v: Vehicle, throttle: number) {
    const sp = Math.abs(v.speed);
    const hard = throttle > 0.55 || sp > 4;
    if (hard) {
      this.exhaustT -= dt;
      if (this.exhaustT <= 0) {
        this.exhaustT = 0.08 + (1 - Math.min(1, sp / Math.max(1, v.spec.maxSpeed))) * 0.09;
        this.spawnExhaust(v, throttle);
      }
    }
    if (!v.spec.ev && v.rpm > 5600 && throttle > 0.9 && !v.isHeli) {
      this.backfireT -= dt;
      if (this.backfireT <= 0) { this.backfireT = 0.9 + Math.random() * 2.2; this.spawnBackfire(v); }
    }
  }
  private exhaustPoint(v: Vehicle, side = 1) {
    const f = v.forward();
    const back = v.spec.len * 0.46, off = v.spec.wid * 0.3 * side;
    return { x: v.x - f.x * back + f.z * off, z: v.z - f.z * back - f.x * off, f };
  }
  private spawnExhaust(v: Vehicle, throttle: number) {
    const p = this.exhaustPoint(v, 1);
    if (this.smoke.length > 90) { const o = this.smoke.shift()!; this.scene.remove(o.s); }
    const m = this.smokeMat.clone();
    m.color = new THREE.Color(throttle > 0.5 ? 0xb9c2cc : 0xd8dde3); m.opacity = 0.32;
    const s = new THREE.Sprite(m);
    s.position.set(p.x, v.y + 0.28, p.z); s.scale.setScalar(0.16 + Math.random() * 0.1);
    this.scene.add(s);
    this.smoke.push({ s, life: 0.7, vx: -p.f.x * 1.2 + (Math.random() - 0.5) * 0.3, vz: -p.f.z * 1.2 + (Math.random() - 0.5) * 0.3 });
  }
  private spawnBackfire(v: Vehicle) {
    const p = this.exhaustPoint(v, 1);
    const m = new THREE.SpriteMaterial({ color: Math.random() < 0.4 ? 0xffe08a : 0xff8a3d, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(m);
    s.position.set(p.x, v.y + 0.32, p.z); s.scale.setScalar(0.3);
    this.scene.add(s);
    this.backfires.push({ s, life: 0.13 });
    if (this.backfires.length > 24) { const o = this.backfires.shift()!; this.scene.remove(o.s); o.s.material.dispose(); }
    this.sound.backfire();
  }
  private updateSmoke(dt: number) {
    for (let i = this.backfires.length - 1; i >= 0; i--) {
      const b = this.backfires[i]; b.life -= dt;
      b.s.scale.multiplyScalar(1 + dt * 7); (b.s.material as THREE.SpriteMaterial).opacity = Math.max(0, b.life / 0.13) * 0.9;
      if (b.life <= 0) { this.scene.remove(b.s); b.s.material.dispose(); this.backfires.splice(i, 1); }
    }
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const p = this.smoke[i]; p.life -= dt;
      p.s.position.x += p.vx * dt; p.s.position.z += p.vz * dt; p.s.position.y += dt * 0.6; p.s.scale.multiplyScalar(1 + dt * 1.6);
      (p.s.material as THREE.SpriteMaterial).opacity = Math.max(0, p.life / 1.2) * 0.45;
      if (p.life <= 0) { this.scene.remove(p.s); (p.s.material as THREE.Material).dispose(); this.smoke.splice(i, 1); }
    }
  }
  // ================= КАМЕРА И ГАЛЕРЕЯ =================
  startCamera(mode: 'selfie' | 'rear') {
    if (this.inVeh || this.rideRemote) { this.toast('Выйдите из транспорта, чтобы фотографировать'); return; }
    this.closePanel(); this.emote = null; this.crouch = false;
    this.camMode = { mode }; this.camPitch = mode === 'selfie' ? 0.1 : 0; if (mode === 'selfie') this.camYaw = this.pa + Math.PI;
  }
  switchCamera() { if (!this.camMode) return; const m = this.camMode.mode === 'selfie' ? 'rear' : 'selfie'; this.camYaw = m === 'selfie' ? this.pa + Math.PI : this.pa; this.camMode = { mode: m }; }
  stopCamera() { this.camMode = null; this.player.root.visible = true; this.player.setItem(this.weapon); }
  takePhoto(): string | null {
    try {
      this.renderer.render(this.scene, this.camera);
      const src = this.renderer.domElement; const w = 720, h = Math.round((src.height / src.width) * w) || 405;
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
      g.drawImage(src, 0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, h - 28, w, 28); g.fillStyle = '#fff'; g.font = 'bold 15px system-ui, sans-serif';
      g.fillText(`📍 ${this.locationName()}  ·  ${new Date().toLocaleString('ru')}`, 10, h - 9);
      g.textAlign = 'right'; g.fillText('LosSt Camera', w - 10, h - 9);
      const data = c.toDataURL('image/jpeg', 0.72);
      const list = loadPhotos(); list.unshift({ t: Date.now(), data, place: this.locationName() });
      while (list.length) { try { localStorage.setItem(PHOTO_KEY, JSON.stringify(list.slice(0, 30))); break; } catch { list.pop(); if (!list.length) break; } }
      this.flashT = 1; setTimeout(() => (this.flashT = 0), 180); this.sound.click();
      return data;
    } catch { this.toast('Не удалось сохранить фото'); return null; }
  }
  // ================= ПРОДАЖА ИМУЩЕСТВА =================
  private pickIndex<T>(list: T[], arg: string, near: (t: T) => number, label: (t: T, i: number) => string, what: string): T | null {
    const n = parseInt(arg, 10);
    if (n >= 1 && n <= list.length) return list[n - 1];
    const close = list.map((t) => ({ t, d: near(t) })).filter((x) => x.d < 25).sort((a, b) => a.d - b.d)[0];
    if (close) return close.t;
    if (list.length === 1) return list[0];
    this.pushLocal({ name: 'Система', text: `Укажите номер: ${list.map((t, i) => label(t, i)).join(' · ')} (пример: ${what} 1)`, color: '#93c5fd', kind: 'cmd' });
    return null;
  }
  sellHome(arg: string) {
    const props = this.state.properties; if (!props.length) { this.toast('У вас нет недвижимости'); return; }
    const w = this.playerWorldPos(); const cur = this.homeId();
    const id = cur && props.includes(cur) && !arg ? cur : this.pickIndex(props, arg, (p) => { const b = this.L.buildings[+p.split(':')[0]]; return b ? Math.hypot(b.door.x - w.x, b.door.z - w.z) : 1e9; }, (p, i) => `${i + 1}) ${this.propertyName(p)}`, '/sellhome');
    if (!id) return;
    const [bi, u] = id.split(':').map(Number); const b = this.L.buildings[bi];
    const price = Math.round(this.unitPrice(b, u) * 0.6);
    if (this.interior && this.state.location?.b === bi) { this.forceOutside(); this.state.location = null; }
    this.state.properties = props.filter((p) => p !== id);
    const installedSpeaker=this.state.homeSpeakers?.[id];
    if (speakerById(installedSpeaker)) this.state.inventory[installedSpeaker!]=(this.state.inventory[installedSpeaker!]??0)+1;
    if (this.state.homeSpeakers) delete this.state.homeSpeakers[id];
    if (this.state.locks) delete this.state.locks[id];
    if (this.state.spawnHome === id) this.state.spawnHome = undefined;
    for (const k of Object.keys(this.state.plants ?? {})) if (k.startsWith(bi + ':')) delete this.state.plants![k];
    delete this.state.fridges[id];
    this.state.money += price; this.sound.coin(); this.netN = 0; this.save();
    this.toast(`🏠 ${this.propertyName(id)} продан(а) государству за $${price.toLocaleString('ru')}`);
  }
  sellCarCmd(arg: string) {
    const cars = this.state.vehicles; if (!cars.length) { this.toast('У вас нет транспорта'); return; }
    const w = this.playerWorldPos();
    const o = this.inVeh?.owned && !arg ? this.inVeh.owned : this.pickIndex(cars, arg, (c) => { const v = this.vehicles.find((x) => x.owned?.uid === c.uid); return v ? Math.hypot(v.x - w.x, v.z - w.z) : 1e9; }, (c, i) => `${i + 1}) ${VEHICLES[c.type].name}`, '/sellcar');
    if (!o) return;
    if (this.trunkHasContents(o.uid)) { this.toast('Сначала заберите вещи из багажника'); return; }
    const v = this.vehicles.find((x) => x.owned?.uid === o.uid);
    const price = Math.round(carValue(o.type, o.year, o.mileage, o.condition) * 0.6);
    if (v) { if (this.inVeh === v) this.exitVehicle(true); this.removeVehicle(v); }
    this.state.vehicles = cars.filter((x) => x.uid !== o.uid);
    this.state.listings = (this.state.listings ?? []).filter((l) => l.uid !== o.uid);
    this.state.money += price; this.sound.coin(); this.save();
    this.toast(`🚗 ${VEHICLES[o.type].name} сдан в трейд-ин за $${price.toLocaleString('ru')}`);
  }
  sellBizCmd(_arg: string) {
    this.toast('Продажа государству убрана. Передача другому игроку пока не готова.');
  }
  // ================= РАБОТА: ОФИС И ФЕРМА =================
  hireOffice() { if (this.state.officeJob) return; if (this.job) { this.toast('Сначала завершите текущую работу'); return; } this.state.officeJob = true; this.state.officeDone = 0; this.save(); this.toast('💻 Вы приняты в «ЛосТех»! Садитесь за любой свободный ПК'); }
  quitOffice() { this.state.officeJob = false; this.save(); this.toast('Вы уволились из «ЛосТех»'); }
  // ================= РАБОТА: ШАХТА «ЧЁРНАЯ ЖИЛА» =================
  private mineSwingT = 0; private cartAnim: { phase: 'idle' | 'away' | 'wait' | 'back'; t: number } | null = null;
  static MINE_CART_CAP = 6; static MINE_CART_PAY = 540;
  mineHire() {
    if (this.state.mineJob) { this.toast('🦺 Форма уже получена — спускайтесь в забой и рубите уголь!'); return; }
    this.state.mineJob = true; this.state.inventory.pickaxe = (this.state.inventory.pickaxe ?? 0) + 1;
    this.state.inventory.hardhat = (this.state.inventory.hardhat ?? 0) + 1; this.state.mineCoal = 0;
    this.save(); this.sound.coin(); this.toast('🦺 Вы приняты на шахту! Кирка и каска выданы. E у клети — спуск.');
  }
  mineLift(down: boolean) {
    if (!this.state.mineJob) { this.toast('Сначала получите форму на стойке слева от входа'); return; }
    const it = this.interior; if (!it || this.interiorKind !== 'mine') return;
    const bnd = it.bounds; const cx = (bnd.x0 + bnd.x1) / 2;
    if (down === !!this.state.mineDepth) { this.toast(down ? 'Вы уже внизу' : 'Вы уже наверху'); return; }
    const world = this.state;
    this.sound.door(); this.toast(down ? '🛗 Клеть пошла вниз…' : '🛗 Подъём на поверхность…');
    setTimeout(() => {
      if (this.disposed || this.state !== world || this.interior !== it || this.interiorKind !== 'mine'
        || this.bankSync || this.economyLabPaused || this.onlineExitPending || (this.online && !this.net?.sessionReady)) return;
      this.px = cx; this.pz = down ? bnd.z0 + 9.5 : bnd.z1 - 2.6; this.pa = down ? Math.PI : 0; this.camYaw = this.pa;
      this.state.mineDepth = down; this.save();
      this.toast(down ? 'Горизонт −120 м. Рубите уголь у жил с голубыми искрами ⛏️' : 'Вы на поверхности. Свежий воздух!');
    }, 900);
  }
  mineSwing() {
    if (!this.state.mineJob) { this.toast('Нужна форма — стойка слева от входа'); return; }
    if (!this.state.mineDepth) { this.toast('Сначала спуститесь в забой (E у клети)'); return; }
    const now = performance.now(); if (now - this.mineSwingT < 350) return; this.mineSwingT = now;
    if (this.state.energy < 4) { this.toast('Нет сил — поешьте или отдохните'); this.sound.error(); return; }
    this.state.energy = Math.max(0, this.state.energy - 1.3);
    this.sound.click();
    const n = 1 + (Math.random() < 0.25 ? 1 : 0);
    this.state.mineCoal = (this.state.mineCoal ?? 0) + n;
    const c = this.state.mineCoal ?? 0;
    if (Math.random() < 0.06) { const g = 25 + Math.floor(Math.random() * 40); this.state.money += g; this.sound.coin(); this.toast(`✨ Самородок! +$${g}`); }
    else if (c % Game.MINE_CART_CAP === 0) this.toast(`⛏️ Угля хватит на вагонетку (${c} т) — к точке отгрузки!`);
    else this.toast(`⛏️ +${n} т угля (всего ${c})`);
  }
  mineLoadCart() {
    if (!this.state.mineJob) { this.toast('Нужна форма — стойка слева от входа'); return; }
    const its = this.interior; if (!its?.carts || its.carts.length < 2 || !this.cartAnim) { this.toast('Вагонетка ещё не подана'); return; }
    if (this.cartAnim.phase !== 'idle') { this.toast('Вагонетка занята — дождитесь её возвращения'); return; }
    const have = this.state.mineCoal ?? 0;
    if (have < Game.MINE_CART_CAP) { this.toast(`Мало угля: нужно ${Game.MINE_CART_CAP} т, есть ${have}. Рубите у жил ⛏️`); this.sound.error(); return; }
    this.state.mineCoal = have - Game.MINE_CART_CAP;
    this.state.money += Game.MINE_CART_PAY;
    this.sound.coin(); this.toast(`🚃 Вагонетка ушла в ствол! +$${Game.MINE_CART_PAY}`);
    const fullC = its.carts[0]; const coal = fullC.getObjectByName('coal'); if (coal) coal.visible = true;
    this.cartAnim.phase = 'away'; this.cartAnim.t = 0;
  }
  /** анимация вагонеток шахты: гружёная уезжает в тёмный штрек, пустая приезжает на её место */
  private updateMine(dt: number) {
    if (this.interiorKind !== 'mine') { this.cartAnim = null; return; }
    const its = this.interior; if (!its?.carts || its.carts.length < 2) return;
    const [fullC, emptyC] = its.carts;
    const bnd = its.bounds; const dockZ = bnd.z0 + 6, deepZ = bnd.z0 + 0.4, cx = (bnd.x0 + bnd.x1) / 2;
    if (!this.cartAnim) {
      fullC.position.set(cx, 0, dockZ); emptyC.position.set(cx, 0, deepZ - 2); emptyC.visible = false;
      this.cartAnim = { phase: 'idle', t: 0 };
    }
    const a = this.cartAnim; const v = 2.4;
    if (a.phase === 'away') {
      fullC.position.z -= v * dt; a.t += dt;
      if (fullC.position.z <= deepZ) { fullC.visible = false; a.phase = 'wait'; a.t = 0; }
    } else if (a.phase === 'wait') {
      a.t += dt;
      if (a.t > 1.1) { emptyC.visible = true; emptyC.position.set(cx, 0, deepZ - 2); a.phase = 'back'; }
    } else if (a.phase === 'back') {
      emptyC.position.z += v * dt;
      if (emptyC.position.z >= dockZ) {
        emptyC.position.z = dockZ; a.phase = 'idle';
        // пустая стала дежурной, старая прячется за стволом
        const tmp = its.carts[0]; its.carts[0] = its.carts[1]; its.carts[1] = tmp;
        tmp.visible = false; tmp.position.z = deepZ - 2;
        const coal = tmp.getObjectByName('coal'); if (coal) coal.visible = false;
      }
    }
  }
  // ================= КАЗИНО «ЖАР-ПТИЦА»: примитивы ставок =================
  static CASINO_MIN = 30000; static CASINO_MAX = 1000000;
  /** крупные получения денег: не изымаем, но шлём уведомление в поддержку (Telegram) */
  static BIG_MONEY = 5_000_000;
  private reportBigMoney(from: string, amt: number) {
    sendTicket({ category: '💸 Крупное получение', text: `Игрок «${from}» перевёл $${amt.toLocaleString('ru')}. Баланс получателя: $${this.state.money.toLocaleString('ru')}. Изъятий нет — информация к сведению.`, nick: this.state.nick ?? '?', online: true, place: this.interiorKind ? ('помещение: ' + this.interiorKind) : 'город', money: this.state.money }).catch(() => { /* поддержка оффлайн — молча */ });
  }
  casinoRoulette(bet: number, choice: RouletteBet) {
    if(this.interiorKind!=='casino') return {ok:false as const,error:'location'};
    if(!this.canWriteSoloProgress()) return {ok:false as const,error:'online'};
    try {return spinRouletteSolo(this.state,bet,choice,localStorage,()=>randomRouletteNumber(crypto));}
    catch {return {ok:false as const,error:'storage'};}
  }
  casinoBuyItem(id: keyof typeof CASINO_ITEMS): boolean {
    if (this.interiorKind!=='casino' || !this.canWriteSoloProgress() || !Object.prototype.hasOwnProperty.call(CASINO_ITEMS,id)) {this.toast('Покупка пока доступна только в одиночном казино');return false;}
    const price=CASINO_ITEMS[id], count=this.state.inventory[id]??0;
    if(!Number.isSafeInteger(this.state.money)||this.state.money<price||!Number.isSafeInteger(count)||count<0||count>=2147483647){this.toast('Недостаточно денег или инвентарь заполнен');return false;}
    const inventory={...this.state.inventory,[id]:count+1},money=this.state.money-price;
    try {localStorage.setItem(SAVE_KEY,JSON.stringify({...this.state,inventory,money}));} catch {this.toast('Не удалось сохранить покупку');return false;}
    this.state.inventory=inventory;this.state.money=money;this.sound.coin();this.toast(`Куплено: ${ITEMS[id].name}`);return true;
  }
  casinoStart(bet: number): boolean {
    if (bet < Game.CASINO_MIN || bet > Game.CASINO_MAX) { this.toast(`Ставка от $${(Game.CASINO_MIN).toLocaleString('ru')} до $${(Game.CASINO_MAX).toLocaleString('ru')}`); return false; }
    if (this.state.money < bet) { this.sound.error(); this.routeToBank(`💳 Для ставки не хватает $${(bet - this.state.money).toLocaleString('ru')}.`); return false; }
    this.state.money -= bet; this.save(); this.sound.click();
    return true;
  }
  casinoPayout(amount: number, label: string) {
    if (amount > 0) { this.state.money += amount; this.sound.coin(); this.toast(label + ` · выигрыш +$${amount.toLocaleString('ru')}`); }
    else { this.sound.hurt(); this.toast(label); }
    this.save();
  }
  pcReward(mode: 'office' | 'home', ok: boolean) {
    if (!ok) { this.sound.error(); return 0; }
    let pay = mode === 'office' ? 45 : 18;
    if (mode === 'office') {
      this.state.officeDone = (this.state.officeDone ?? 0) + 1;
      if (this.state.officeDone % 8 === 0) { pay += 250; this.toast('💰 Зарплата за смену: +$250 сверху!'); }
    }
    this.state.money += pay; this.state.energy = Math.max(0, this.state.energy - 0.8); this.sound.coin();
    return pay;
  }
  startFarmJob() { this.toast('Ферма «Зорька» закрыта'); }
  private farmStep(trough = -1) {
    const j = this.job; if (!j || j.type !== 'farm') return;
    this.carrying = false;
    if (j.stage === 'feed') {
      // кормить можно любую ещё пустую кормушку: раньше игра требовала строго «следующую»
      // по счёту, и если игрок путал порядок — подсказка просто исчезала
      const free = trough >= 0 && !j.fed[trough] ? trough : j.fed.findIndex((f) => !f);
      if (free < 0) { j.stage = 'eggs'; return; }
      j.fed[free] = true;
      this.state.money += 40; this.sound.coin(); this.save();
      const left = j.fed.filter((f) => !f).length;
      if (left > 0) { j.stage = 'pickup'; j.trough = j.fed.findIndex((f) => !f); this.toast(`+$40. Осталось кормушек: ${left}. Возьмите следующий мешок у стогов`); }
      else { j.stage = 'eggs'; j.trough = 0; this.toast('+$40. Коровы накормлены! Теперь соберите яйца в курятнике'); }
    } else if (j.stage === 'crate') {
      j.cycles++; this.state.money += 70 + 150; this.sound.coin(); this.save();
      j.trough = 0; j.fed = [false, false, false]; j.stage = 'pickup';
      this.toast(`🥚 Яйца сданы: +$70 и бонус за цикл $150 (циклов: ${j.cycles}). Продолжайте или завершите работу в планшете`);
    }
  }
  // ================= LosSt: приложения, доставка, лимитка =================
  hasApp(id: string) { return (this.state.apps ?? []).includes(id); }
  installApp(id: string) { const a = (this.state.apps ??= []); if (!a.includes(id)) a.push(id); this.save(); }
  removeApp(id: string) { this.state.apps = (this.state.apps ?? []).filter((x) => x !== id); this.save(); }
  orderDelivery(place: string, items: string[]): boolean {
    if (!items.length || items.some(id => !Object.prototype.hasOwnProperty.call(ITEMS, id))) return false;
    const cost = items.reduce((a, id) => a + ITEMS[id].price, 0) + 5;
    if (!this.queueDelivery({kind:'store', due:Date.now() + 20_000, items:[...items], place}, cost)) return false;
    this.toast(`🛵 Заказ из «${place}» ($${cost}). Курьер будет через 20 секунд${this.online ? ' · сохранение отправлено' : ''}`);
    return true;
  }
  /** Optional player delivery; legacy paid timed orders remain untouched. */
  orderDeliveryPlayer(place: string, items: string[]): boolean {
    if (!this.online || !this.net?.sessionReady || !this.net.courierSupported) { this.toast('Для заказа игроку нужен обновлённый онлайн-сервер'); return false; }
    if (!items.length || items.length>20 || typeof place!=='string' || place.length>80
      || items.some(id=>!Object.prototype.hasOwnProperty.call(ITEMS,id))) { this.toast('В заказе может быть от 1 до 20 товаров'); return false; }
    if ((this.state.svc?.deliveries ?? []).filter(d=>d.online).length>=5) { this.toast('Можно ждать не больше пяти заказов игроков'); return false; }
    const w=this.playerWorldPos();
    const from=this.L.buildings.filter(b=>b.enter && !b.removed && ['shop24','supermarket','cafe','pharmacy'].includes(b.kind))
      .sort((a,b)=>Math.hypot(a.door.x-w.x,a.door.z-w.z)-Math.hypot(b.door.x-w.x,b.door.z-w.z))[0];
    if (!from) { this.toast('Магазин сейчас недоступен'); return false; }
    let id:string; try { id=crypto.randomUUID(); } catch { this.toast('Браузер не поддерживает безопасный номер заказа'); return false; }
    const cost=items.reduce((a,item)=>a+ITEMS[item].price,0)+5;
    if (!this.queueDelivery({kind:'store',due:Number.MAX_SAFE_INTEGER,items:[...items],place,online:{id,from:from.id}},cost)) return false;
    this.net.requestCourierOrders();
    this.toast('📦 Заказ отправлен на сохранение. После подтверждения его увидят курьеры; если никто не возьмёт, привезёт NPC.');
    return true;
  }
  buyLimited(id: string) {
    const i = LIMITED.findIndex((x) => x.id === id); const d = LIMITED[i]; if (!d) return;
    if ((this.state.limited ?? []).includes(id)) { this.applyLimited(id); return; }
    if (id === 'los_gorod_cap' || !limitedAvailable(i)) { this.toast('Этот дроп сейчас недоступен — загляните позже'); return; }
    if (!this.pay(d.price)) return;
    (this.state.limited ??= []).push(id); this.applyLimited(id);
    this.toast(`💎 Лимитка ваша: ${d.name}`);
  }
  applyLimited(id: string) {
    const d = LIMITED.find((x) => x.id === id); if (!d) return;
    if (!(this.state.limited ?? []).includes(id)) return;
    const L = equipLimited(this.state.look, d);
    changeWornLook(this.state, L); this.player.setLook(this.state.look); this.netN = 0; this.save();
  }
  // ================= ТЕЛЕГРАМ =================
  private npcReply(id: string, text: string) {
    const R: Record<string, string[]> = {
      vasya: ['Здорово! Как жизнь в городе?', 'Работу ищешь? На поля «Нивы» загляни.', 'Если что — я у мэрии.', 'Не связывайся с бандитами у пляжа!'],
    };
    const opts = R[id]; if (!opts) return;
    const world = this.state;
    setTimeout(() => {
      if (!this.disposed && this.state === world && !this.bankSync && !this.economyLabPaused && !this.onlineExitPending && (!this.online || this.net?.sessionReady)) {
        this.receiveDm(id, opts[Math.floor(Math.random() * opts.length)]);
      }
    }, 1500 + Math.random() * 2000);
    void text;
  }
  /** покупка номера телефона: +09XXXXXXXX (девять случайных цифр после префикса) */
  buyPhone() {
    const PRICE = 99;
    if (this.state.phoneNum) { this.toast(`Ваш номер уже активен: ${this.formatPhone(this.state.phoneNum)}`); return; }
    if (this.state.money < PRICE) { this.sound.error(); this.routeToBank(`💳 SIM-карта стоит $${PRICE}, а у вас недостаточно средств.`); return; }
    let d = '9'; for (let i = 0; i < 8; i++) d += Math.floor(Math.random() * 10);
    this.state.money -= PRICE; this.state.phoneNum = '+0' + d;
    this.save(); this.sound.coin();
    this.toast(`📱 Новый номер куплен: ${this.formatPhone(this.state.phoneNum)} · SIM закреплена за вами`);
  }
  formatPhone(n: string) { return /^\+0\d{9}$/.test(n) ? `${n.slice(0, 3)} ${n.slice(3, 6)}-${n.slice(6, 8)}-${n.slice(8)}` : n; }
  /** сохранить имя контакта по номеру/нику */
  addContact(key: string, name: string) { (this.state.contacts ??= {})[key] = name; this.save(); }
  /** маршрут до ближайшего банка — для подсказки «пополните счёт» */
  private routeToBank(msg: string) {
    const banks = this.L.buildings.filter((b) => b.kind === 'bank').sort((a, c) => Math.hypot(a.x - this.px, a.z - this.pz) - Math.hypot(c.x - this.px, c.z - this.pz));
    const b = banks[0];
    if (b) { this.destination = { x: b.door.x, z: b.door.z }; this.toast(`${msg} Маршрут до банка проложен 🏦`); }
    else this.toast(msg);
  }
  sendDm(to: string, text: string) {
    const t = text.trim().slice(0, 300); if (!t) return;
    const FEE = 5;
    if (this.state.money < FEE) { this.sound.error(); this.routeToBank(`💳 Недостаточно средств: СМС стоит $${FEE}.`); return; }
    this.state.money -= FEE;
    (this.state.dms ??= {})[to] = [...(this.state.dms[to] ?? []), { me: true, text: t, t: Date.now() }].slice(-60);
    const p = this.net?.findByNick(to);
    if (p && this.net) this.net.sendEvent({ e: 'dm', t: p.id, text: t, n: this.state.nick ?? '' });
    else this.npcReply(to, t);
    this.save();
  }
  receiveDm(from: string, text: string) {
    (this.state.dms ??= {})[from] = [...(this.state.dms[from] ?? []), { me: false, text, t: Date.now() }].slice(-60);
    (this.state.unread ??= {})[from] = (this.state.unread[from] ?? 0) + 1;
    const names: Record<string, string> = { vasya: 'Дядя Вася' };
    this.toast(`✉️ ${names[from] ?? from}: ${text.slice(0, 60)}`); this.sound.tick();
  }
  // ================= ДЕНЬГИ: анимации и подбор =================
  private handPos() { this.player.root.updateMatrixWorld(true); return this.player.hand.getWorldPosition(new THREE.Vector3()); }
  private updateMoneyFx(dt: number) {
    const c = this.cashFx;
    if (c) {
      c.next -= dt;
      if (c.next <= 0 && c.left > 0) {
        c.next = 0.085; const amt = Math.min(c.per, c.left); c.left -= amt;
        const m = new THREE.Mesh(T.box, mat('c:#3f9a4a')); m.scale.set(0.17, 0.012, 0.08);
        const from = c.src.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, Math.random() * 0.1, (Math.random() - 0.5) * 0.2));
        m.position.copy(from); this.scene.add(m);
        this.flyBills.push({ m, t: 0, from, amt, spin: (Math.random() - 0.5) * 20 });
      }
      if (c.left <= 0 && !this.flyBills.length) this.cashFx = null;
    }
    if (this.flyBills.length) {
      const hp = this.handPos();
      for (let i = this.flyBills.length - 1; i >= 0; i--) {
        const b = this.flyBills[i]; b.t += dt / 0.55;
        const k = Math.min(1, b.t);
        b.m.position.lerpVectors(b.from, hp, k); b.m.position.y += Math.sin(k * Math.PI) * 0.7;
        b.m.rotation.y += b.spin * dt; b.m.rotation.z = Math.sin(b.t * 9) * 0.6;
        if (b.t >= 1) { this.state.money += b.amt; this.sound.tick(); this.scene.remove(b.m); this.flyBills.splice(i, 1); }
      }
      if (this.player.item !== 'cash' && this.weapon === 'fists') this.player.setItem('cash');
    } else if (this.player.item === 'cash') this.player.setItem(this.weapon);
    // подбираемые предметы
    const now = performance.now() / 1000;
    const w = this.playerWorldPos(); const rad = this.inVeh ? 2.8 : 1.4;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.obj.rotation.y += dt * 2.2; p.obj.position.y = p.y + 0.25 + Math.sin(now * 3 + p.x) * 0.08;
      const near = Math.hypot(p.x - w.x, p.z - w.z) < rad && Math.abs(p.y - (this.inVeh ? this.inVeh.y : this.py)) < 2.5 && !this.passenger;
      if (near) {
        if (p.kind === 'cash') { this.state.money += p.amt; this.sound.coin(); this.toast(`💵 Подобрано $${p.amt}`); }
        else { this.state.inventory.cigarettes = (this.state.inventory.cigarettes ?? 0) + p.amt; this.sound.click(); this.toast(`🚬 Подобрана пачка сигарет`); }
      }
      if (near || now - p.t > 120) { this.scene.remove(p.obj); this.pickups.splice(i, 1); }
    }
  }
  spawnPickup(x: number, z: number, kind: 'cash' | 'cig', amt: number, y?: number) {
    const g = new THREE.Group();
    if (kind === 'cash') {
      for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(T.box, mat('c:#3f9a4a')); b.scale.set(0.24, 0.035, 0.12); b.position.set((i - 1) * 0.03, i * 0.036, (i % 2) * 0.02); b.rotation.y = i * 0.25; g.add(b); }
      const band = new THREE.Mesh(T.box, mat('c:#f5f5dc')); band.scale.set(0.05, 0.12, 0.13); band.position.y = 0.035; g.add(band);
    } else {
      const b = new THREE.Mesh(T.box, mat('c:#f8fafc')); b.scale.set(0.09, 0.13, 0.05); g.add(b);
      const t = new THREE.Mesh(T.box, mat('c:#dc2626')); t.scale.set(0.092, 0.045, 0.052); t.position.y = 0.045; g.add(t);
    }
    const gy = y ?? this.activeCol.groundAt(x, z, 2, 3);
    g.position.set(x, gy + 0.25, z); this.scene.add(g);
    this.pickups.push({ obj: g, kind, amt, x, y: gy, z, t: performance.now() / 1000 });
    while (this.pickups.length > 40) { const o = this.pickups.shift()!; this.scene.remove(o.obj); }
  }
  /** NPC погиб от игрока — выпадают деньги и иногда сигареты */
  private onPedDeath(p: import('./npc').Ped) {
    if (p.role === 'thug' && this.state.quest?.step === 5) { this.state.quest.kills = (this.state.quest.kills ?? 0) + 1; this.toast(`Бандит повержен (${this.state.quest.kills}/2)`); }
    const rich = p.char.look.top === 'suit' ? 2.5 : p.role === 'cashier' || p.role === 'vendor' ? 2 : 1;
    const amt = Math.round((12 + Math.random() * 110) * rich);
    const a = Math.random() * 6.28;
    this.spawnPickup(p.x + Math.cos(a) * 0.5, p.z + Math.sin(a) * 0.5, 'cash', amt, p.y);
    if (Math.random() < 0.25) this.spawnPickup(p.x - Math.cos(a) * 0.6, p.z - Math.sin(a) * 0.6, 'cig', 1, p.y);
  }
  // ================= НЕДВИЖИМОСТЬ: замки и занятость =================
  isLocked(id: string) { return !!this.state.locks?.[id]; }
  toggleBathLock(owner: number) {
    if (!this.state.properties.includes(`${owner}:0`)) return;
    const id = `bath:${owner}`;
    (this.state.locks ??= {})[id] = !this.state.locks[id];
    this.toast(this.state.locks[id] ? '🔒 Баня заперта' : '🔓 Баня открыта');
    this.sound.door(); this.save(); this.netN = 0;
  }
  toggleLock(id: string) {
    if (!this.state.properties.includes(id)) return;
    (this.state.locks ??= {})[id] = !this.state.locks[id];
    this.toast(this.state.locks[id] ? '🔒 Заперто — гости не смогут войти' : '🔓 Открыто — игроки могут зайти в гости');
    this.sound.door(); this.save(); this.netN = 0;
  }
  setSpawnHome(id: string) { if (this.state.properties.includes(id)) { this.state.spawnHome = id; this.toast('🏠 Здесь вы будете появляться при входе в онлайн'); this.save(); } }
  /** кем занята недвижимость (другой игрок онлайн) */
  takenBy(id: string): { name: string; locked: boolean; pid: number } | null {
    if (!this.online || !this.net) return null;
    for (const r of this.remotes.values()) { const e = r.props.find((x) => x[0] === id); if (e) return { name: r.name, locked: !!e[1], pid: r.id }; }
    return null;
  }
  propertyName(id: string) { const [b, u] = id.split(':').map(Number); const bd = this.L.buildings[b]; if (!bd) return id; return bd.kind === 'apartment' ? `${bd.name}, кв. ${u + 1}` : bd.village ? `Дом · ${bd.village}` : 'Частный дом'; }
  gotoProperty(id: string) { const bd = this.L.buildings[+id.split(':')[0]]; if (bd) { this.destination = { x: bd.door.x, z: bd.door.z }; this.toast('Маршрут проложен'); } }
  // ================= АВТОБАЗАР =================
  listingOfUid(uid: string) { return this.state.listings?.find((l) => l.uid === uid) ?? null; }
  remoteOwnerOf(v: Vehicle) { for (const r of this.remotes.values()) if (r.veh === v) return r; return null; }
  remoteListingOf(v: Vehicle): { r: Remote; l: Listing } | null {
    for (const r of this.remotes.values()) { const i = r.listings.indexOf(v); if (i >= 0) { const pst = this.net?.players.get(r.id)?.st; const l = pst?.ls?.[i]; if (l) return { r, l }; } }
    return null;
  }
  slotBusy(slot: number) {
    if (this.state.listings?.some((l) => l.slot === slot)) return 'Вы';
    for (const r of this.remotes.values()) if (this.net?.players.get(r.id)?.st?.ls?.some((l) => l.slot === slot)) return r.name;
    return null;
  }
  private bazaarPrompt(px: number, pz: number): Prompt | null {
    for (const sl of this.L.bazaarSlots) {
      if (Math.hypot(sl.x - px, sl.z - pz) > 3.5) continue;
      const busy = this.slotBusy(sl.id);
      return { text: busy ? `Место ${sl.id + 1}: машина продаётся (${busy})` : `Место продажи ${sl.id + 1}: заезжайте сюда на своей машине`, keys: [], act: () => {} };
    }
    return null;
  }
  listCar(uid: string, slot: number, price: number) {
    if (this.trunkHasContents(uid)) { this.toast('Сначала заберите вещи из багажника'); return; }
    const v = this.vehicles.find((x) => x.owned?.uid === uid); const sl = this.L.bazaarSlots[slot];
    if (!v || !sl) return;
    const busy = this.slotBusy(slot); if (busy && busy !== 'Вы') { this.toast(`Место занято (${busy})`); return; }
    if (!(price >= 100 && price <= 10_000_000)) { this.toast('Укажите цену от $100'); return; }
    if (this.inVeh === v) this.exitVehicle(true);
    v.place(sl.x, sl.z, sl.a, v.y); v.speed = 0;
    this.state.listings = (this.state.listings ?? []).filter((l) => l.uid !== uid && l.slot !== slot);
    this.state.listings.push({ slot, uid, price: Math.round(price), t: Date.now() });
    this.closePanel(); this.save(); this.netN = 0;
    this.toast(`🏷 ${v.spec.name} выставлен за $${Math.round(price).toLocaleString('ru')}. ${this.online ? 'Игроки и NPC-покупатели' : 'NPC-покупатели'} увидят объявление`);
  }
  unlist(uid: string) { this.state.listings = (this.state.listings ?? []).filter((l) => l.uid !== uid); this.toast('Объявление снято'); this.save(); this.netN = 0; }
  private sellListed(uid: string, price: number, buyer: string) {
    const o = this.state.vehicles.find((x) => x.uid === uid); const v = this.vehicles.find((x) => x.owned?.uid === uid);
    if (!o) return null;
    if (this.trunkHasContents(uid)) { this.toast('Продажа отменена: заберите вещи из багажника'); return null; }
    if (v) { if (this.inVeh === v) this.exitVehicle(true); this.removeVehicle(v); }
    this.state.vehicles = this.state.vehicles.filter((x) => x.uid !== uid);
    this.state.listings = (this.state.listings ?? []).filter((l) => l.uid !== uid);
    this.state.money += price; this.sound.coin();
    this.toast(`💰 ${buyer} купил ваш ${VEHICLES[o.type].name} за $${price.toLocaleString('ru')}`);
    this.save(); this.netN = 0;
    return o;
  }
  /** NPC-покупатели на автобазаре */
  private updateBazaar() {
    for (const l of [...(this.state.listings ?? [])]) {
      const o = this.state.vehicles.find((x) => x.uid === l.uid);
      if (!o) { this.state.listings = this.state.listings!.filter((x) => x !== l); continue; }
      if (Date.now() - l.t < 45000) continue;
      const fair = sellPrice(o, this.marketPeriod()) / 0.9;
      const ratio = l.price / Math.max(300, fair);
      const p = clamp(1.35 - ratio, 0.02, 0.85) * 0.18;
      if (Math.random() < p) this.sellListed(l.uid, l.price, 'NPC-покупатель');
    }
  }
  requestBuyListing(seller: number, l: Listing) {
    if (!this.net) return;
    if (this.pendingBuy) { this.toast('Ждём ответа продавца…'); return; }
    if (this.state.money < l.price) { this.toast('Недостаточно денег'); this.sound.error(); return; }
    this.state.money -= l.price; // задаток до подтверждения
    this.pendingBuy = { slot: l.slot, price: l.price, seller, t: performance.now() };
    this.net.sendEvent({ e: 'buyreq', t: seller, slot: l.slot, price: l.price });
    this.toast('Запрос продавцу отправлен…');
  }
  private carData(o: OwnedVehicle) { return { type: o.type, color: o.color, year: o.year, mil: Math.round(o.mileage), cond: Math.round(o.condition * 100) / 100, tun: JSON.stringify(o.tuning) }; }
  // ================= ОБЩИЕ NPC =================
  /** урон NPC: свои — напрямую, чужие (марионетки) — владельцу по сети */
  hitPed(ped: Ped, dmg: number, fx: number, fz: number, o: { heavy?: boolean; gun?: boolean } = {}) {
    if (ped.kind === 'puppet' && ped.owner !== undefined && this.net) {
      ped.hitByMe = performance.now();
      this.net.sendEvent({ e: 'pedhit', o: ped.owner, i: ped.uid, d: Math.round(dmg), heavy: o.heavy, gun: o.gun, fx: r2(fx), fz: r2(fz) });
      ped.char.pose('flinch', 0, 0.5);
      return ped.netPose === 6 ? 'down' : 'hit';
    }
    return this.peds.damage(ped, dmg, fx, fz, { ...o, obstacles: (x, z) => this.activeCol.query(x, z, 0.3).some((b) => b.y1 > 0.5) });
  }
  // ================= ПОДДЕРЖКА =================
  async sendSupport(category: string, text: string, contact: string) {
    return sendTicket({ category, text, contact, nick: this.state.nick ?? '', online: this.online, place: this.locationName(), money: this.state.money });
  }
  // ================= РЕДАКТОР ВНЕШНОСТИ =================
  openEditor(fresh: boolean) { if (this.inVeh) this.exitVehicle(true); this.editorYaw = 0; this.openPanel({ type: 'editor', fresh }); }
  private maybeOpenOnlineEditor() {
    const pending = this.pendingOnlineEditor;
    if (!pending) return;
    if (this.disposed || !this.online || this.state !== pending || pending.customized) { this.pendingOnlineEditor = null; return; }
    if (this.intro || this.panel || this.bankSync || this.economyLabPaused || this.onlineExitPending || !this.net?.sessionReady) return;
    this.pendingOnlineEditor = null;
    this.openEditor(true);
  }
  finishEditor(l: Look) {
    changeWornLook(this.state, l); this.state.customized = true; this.player.setLook(this.state.look); this.save(); this.closePanel(); this.netN = 0;
    this.toast('Персонаж сохранён');
  }
  // ================= ОНЛАЙН =================
  toggleOnline() {
    if (this.online) void this.leaveOnline().catch(() => this.toast('Не удалось завершить онлайн-сохранение. Попробуйте ещё раз.'));
    else this.openPanel({ type: 'onlineJoin' });
  }
  interiorKey() { const l = this.state.location; return this.interior && l ? `${l.b}:${l.unit ?? ''}:${l.sub ?? ''}` : ''; }
  onlineInfo() {
    let nick = '';
    try { nick = localStorage.getItem('losgorod_nick') || ''; } catch { /* */ }
    const st = loadState(true, nick || this.state.nick);
    nick = nick || st?.nick || '';
    return { exists: !!st, nick, gender: st?.look.gender ?? this.state.look.gender, money: st?.money ?? 0, place: st ? (st.location ? 'в помещении' : 'на улице') : '' };
  }
  /** данные игрока с сервера: {type:'login_success', player:{money, x, z, ...}} */
  private applyServerPlayer(p: ServerPlayer, first: boolean) {
    if (!this.state) return;
    // деньги онлайна берём только с сервера: локальный соло-кошелёк в онлайн не переносится,
    // а новый ник получает чистый стартовый капитал
    if (first && typeof p.money === 'number' && isFinite(p.money)) {
      const delta = this.onlineInitialMoney === null ? 0 : this.state.money - this.onlineInitialMoney;
      const m = Math.max(0, Math.min(2147483647, Math.round(p.money + delta)));
      this.onlineInitialMoney = null;
      if (m !== this.state.money) this.lastMoney = -1; // HUD покажет баланс с сервера без «+$»
      this.state.money = m;
      this.state.serverMoney = m;
      this.net!.money = m;
      this.save();
    }
    const g = p.gender === 'f' ? 'f' : p.gender === 'm' ? 'm' : null;
    if (g && this.state.look.gender !== g) { this.state.look = { ...this.state.look, gender: g }; this.player?.setLook(this.state.look); }
    if (!first) return;
    const x = Number(p.x), z = Number(p.z ?? p.y), a = Number(p.rot ?? p.a);
    if (isFinite(x) && isFinite(z) && !this.interior && !this.inVeh && !this.rideRemote
      && x > this.L.bounds.x0 && x < this.L.bounds.x1 && z > this.L.bounds.z0 && z < this.L.bounds.z1) {
      this.px = x; this.pz = z;
      this.py = this.col.groundAt(x, z, 5, 12);
      if (isFinite(a)) { this.pa = a; this.camYaw = a; }
    }
    this.save();
  }

  private forceOutside() {
    if (!this.interior) return;
    const b = this.state.location ? this.L.buildings[this.state.location.b] : null;
    this.interior.dispose(); this.peds.clearStatic(); this.interior = null; this.interiorKind = null; this.activeCol = this.col;
    this.W.root.visible = true; this.vehGroup.visible = true; this.sun.visible = true; this.lying = false; this.furnitureSeat = null;
    if (b) this.placeOutsideAt(b);
  }
  /** смена активного прогресса (соло ↔ онлайн): сохраняет текущий, выгружает его мир и загружает новый */
  private swapState(next: GameState, nextOnline: boolean, preserveSnapshot = false) {
    this.closePanel();
    this.save();
    if (this.inVeh) this.exitVehicle(true);
    if (this.rideRemote) this.exitRemoteRide(true);
    this.forceOutside();
    if (this.job?.type === 'shift' && this.job.cust) this.peds.removePed(this.job.cust);
    if (this.job?.type === 'truck' && this.vehicles.includes(this.job.truck)) this.removeVehicle(this.job.truck);
    this.cancelCourierCutscene(); this.resetCourierHold(); this.pendingCourierPayout=null;
    this.job = null; this.carrying = false; this.autopilot = false; this.destination = null; this.lying = false; this.fallT = 0;
    if (this.taxi) { this.removeVehicle(this.taxi.v); this.taxi = null; }
    if (this.service) { this.removeVehicle(this.service.v); this.service = null; }
    this.rental = null; this.emote = null; this.drugT = 0; this.custodyCar = null; this.renderer.domElement.style.filter = '';
    for (const v of [...this.vehicles]) if (v.owned || (v.role === 'police' && v.sirens)) this.removeVehicle(v);
    if (this.online !== nextOnline) {
      this.hamsterAction = null;
      this.onlineHamsterReady = false;
      this.hamsterWaiting = !nextOnline;
      if (this.hamster) this.hamster.group.visible = false;
    }
    this.online = nextOnline;
    this.ads?.setMode(nextOnline ? 'online' : 'solo');
    setAuctionMode(this.online, this.W.auctionGroup, this.col, auctionBoxes(this.L.buildings, this.L.colliders));
    this.cameraSeen.clear();
    this.pendingOnlineEditor = null;
    this.state = next;
    this.deliveryRetryAt = 0;
    this.flashlightOn=false;
    this.weapon = 'fists'; this.player.setItem('none'); this.combat.reset(); this.combat.clearFx();
    this.player.setLook(next.look); this.syncCourierVisual();
    this.spawnOwnedVehicles(preserveSnapshot);
    this.poiCache = null; this.gpsRoute = null; this.bustT = 0;
    this.restorePosition();
    this.syncScooterScene(true);
    this.restoreSoloCustody();
    this.camera.position.set(this.px - Math.sin(this.camYaw) * 5, this.py + 3, this.pz - Math.cos(this.camYaw) * 5);
  }
  enterOnline(nick: string, gender: 'm' | 'f', _fresh = false, allowIntro = false, credentials?: { mode: 'login' | 'register'; password: string; backup?: string }) {
    // Прогулка не входит в сеть с временным состоянием: нужен новый онлайн-мир.
    if (this.offlineWalk || (this.intro && !allowIntro) || this.online) return;
    const clean = nick.replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16);
    if (clean.length < 2) { this.toast('Ник должен быть от 2 до 16 символов'); return; }
    if (!credentials) { this.openPanel({ type: 'onlineJoin' }); return; }
    if (this.net) { this.toast('Подключение уже выполняется'); return; }
    this.pendingAdBuys = new Map();
    try { localStorage.setItem('losgorod_nick', clean); } catch { /* */ }
    this.net = new NetClient(clean, gender, undefined, credentials);
    let recoveredAtLogin=false;
    this.net.onBankRecovery = (_request, result, source) => {
      if (!this.bankSync || !this.online || this.state.money !== this.bankBaseMoney) return false;
      this.state.money=result.playerMoney; this.state.serverMoney=result.playerMoney; this.lastMoney=-1;
      this.bankBaseMoney=result.playerMoney;
      if (source==='journal') recoveredAtLogin=true;
      return true;
    };
    this.net.onBankIdle = () => {
      this.finishBankSync();
      if (recoveredAtLogin) { recoveredAtLogin=false; this.toast('🏦 Незавершённая банковая операция восстановлена'); }
    };
    this.net.onEvent = (from, ev) => { if (!this.deferBankCallback(() => this.handleNetEvent(from,ev))) this.handleNetEvent(from,ev); };
    this.net.onVoice = (from, signal) => { if (!this.spectateStarting && this.spectateId==null && this.net?.id !== null && this.net?.id !== undefined) void this.voice.receive(this.net.id,from,signal); };
    this.net.onVoiceDisconnect = () => { this.voice.stop(); this.stopSpectate(false); };
    this.net.onRadios = radios => this.remoteRadios.apply(radios,this.net?.id ?? null);
    this.net.onHamsterSpawn = value => this.applyOnlineHamsterSpawn(value);
    this.net.onHamsterWorld = value => this.applyOnlineHamsterWorld(value);
    this.net.onHamsterPetError = error => this.toast(error==='busy'?'🐹 Хомяк уже убегает':error==='too_far'?'🐹 Подойдите ближе к хомяку':'🐹 Не удалось погладить хомяка');
    // Only the server may choose the online display name; it is independent
    // of the original login and its bank/recovery journal.
    this.net.onNickname = name => { if (this.online && this.net?.sessionReady) this.state.nick=name; };
    this.net.onChange = null;
    this.net.onNews = (nm, txt) => this.toast(`📰 СМИ · ${nm}: ${txt}`);
    // объявления на щитах общие: сервер держит их и рассылает всем
    this.net.onAds = (ads) => { if (this.online) this.ads?.applyRemote(ads); };
    this.net.onAdResult = (r) => {
      if (this.deferBankCallback(() => this.net?.onAdResult?.(r))) return;
      if (r.drop) {
        if (!r.ok) { this.toast('📰 СМИ: ' + (r.error ?? 'не удалось снять объявление')); this.net?.requestAds(); }
        return;
      }
      const pending=this.pendingAdBuys.get(r.id);
      if (!pending) return; // no local charge to refund (or a duplicate reply)
      this.pendingAdBuys.delete(r.id);
      if (r.ok) return;
      // A broadcast may already have replaced our optimistic ad with someone
      // else's. Refund the actual charge, not whatever is currently on the board.
      const ad=this.ads?.ad(r.id);
      if (ad && ad.who===pending.who && ad.text===pending.text && ad.tag===pending.tag) this.ads?.clear(r.id);
      const refund=Math.min(pending.price,Math.max(0,BANK_MAX-this.state.money));
      if (refund>0) { this.state.money+=refund; this.save(); }
      this.net?.requestAds();
      this.toast('📰 СМИ: ' + (r.error ?? 'объявление не принято') + (refund > 0 ? ` ($${refund} возвращены)` : ''));
    };
    this.net.onGift = (from, d) => {
      if (this.deferBankCallback(() => this.net?.onGift?.(from,d))) return;
      const who = this.net?.displayName(from) ?? 'Игрок';
      if (d.k === 'money' && Number(d.v) > 0) {
        // никаких изъятий: получил — твоё, сколько бы ни было (лишь бы влезло в int)
        const amt = Math.min(2147483647 - this.state.money, Math.max(0, Math.round(Number(d.v))));
        this.state.money += amt; this.sound.coin(); this.save();
        this.sysMsg(`💵 ${who} перевёл вам $${amt.toLocaleString('ru')}`);
        if (amt >= Game.BIG_MONEY) this.reportBigMoney(who, amt);   // тихо сигналит в поддержку Telegram
      } else if (d.k === 'item' && typeof d.v === 'string' && ITEMS[d.v]) {
        const n = Math.max(1, Math.min(999, Math.round(Number(d.n) || 1)));
        this.state.inventory[d.v] = (this.state.inventory[d.v] ?? 0) + n; this.save();
        this.sysMsg(`📦 ${who} передал вам ${ITEMS[d.v].name} ×${n}`);
      }
    };
    // {type:'login_success', player:{...}} — деньги и координаты приходят с сервера
    this.net.onLogin = (p, first, remoteState) => {
      if (this.disposed || !first) return;
      let st: GameState | null = null;
      if (remoteState !== null && remoteState !== undefined) {
        try { if (usableOnlineSnapshot(remoteState)) st = migrate(remoteState as Partial<GameState>); } catch { /* damaged save: never overwrite it */ }
        if (!st) { this.cb.onNetError?.('Серверное сохранение повреждено или несовместимо с этой версией игры; оно не перезаписано'); this.net?.close(); return; }
      } else st = newState(p.gender === 'f' ? 'f' : 'm', this.L.playerSpawn);
      st.nick = p.name || clean;
      if (typeof p.money === 'number' && Number.isFinite(p.money)) { st.money = p.money; st.serverMoney = p.money; }
      // The solo world can still change while login is in flight. Persist it
      // immediately before switching, including when bank recovery will freeze
      // subsequent saves. If storage fails, stay in the current solo world.
      if (!this.onlineRequired) {
        let saved = false;
        try { saved = this.save(); } catch { /* storage or snapshot error */ }
        if (!saved) {
          this.net?.close(); this.net = null;
          this.toast('Не удалось сохранить одиночный прогресс. Вход онлайн отменён; проверьте хранилище браузера.');
          return;
        }
      }
      if (this.net?.bankRecovering) {
        this.bankSync=true; this.bankBaseMoney=st.money;
        if (this.input) { this.input.enabled=false; this.input.releaseAll(); }
      }
      this.peds.onlineMode = false; this.removeQuestPeds();
      this.swapState(st, true);
      this.net!.money = st.money;
      // Онлайн и одиночные слоты независимы; вход никогда не удаляет их.
      this.save();
      // A bank journal can keep the world frozen longer than any timeout.
      // The game loop opens the editor once this exact online world is ready.
      this.pendingOnlineEditor = st.customized ? null : st;
      this.toast(`🌐 Онлайн: ${st.nick}. Прогресс сохраняется на сервере`);
    };
    this.net.onSaveError = text => { this.sound.error(); this.cb.onNetError?.(text); };
    this.net.onCashSaveRejected = () => {
      if (this.bankSync) this.bankCashInterrupted=true;
      else this.cb.onNetError?.('Баланс изменился. Войдите снова, чтобы загрузить состояние сервера.');
    };
    // команды из админ-панели Colab: мгновенный телепорт
    // админ-панель (100 кнопок в Colab): команды приходят как {type:'adm', act}
    this.net.onAdmin = (act, m) => {
      // Stop the pre-operation save barrier; the notification will be applied
      // in order with gifts when the bank freeze ends.
      if (act === 'money' && m.reason === 'admin' && this.bankSync) this.bankCashInterrupted=true;
      if (this.deferBankCallback(() => this.net?.onAdmin?.(act,m))) return;
      if (act === 'admin_car') {
        // This packet can only be sent by the server to the provisioned admin.
        if (!this.net?.gameAdmin || !this.online || typeof m.uid!=='string') return;
        if (this.deliverOwned(m.uid,0)) {
          if (this.state.svc?.impound?.uid===m.uid) this.state.svc.impound=null;
          this.save(); this.toast('🚗 Ваша машина доставлена к вам');
        }
        return;
      }
      if (act === 'tp') {
        const x = Number(m.x), z = Number(m.z);
        if (!isFinite(x) || !isFinite(z)) return;
        if (this.inVeh) this.exitVehicle(true);
        if (this.rideRemote) this.exitRemoteRide(true);
        if (this.rideOn) this.leaveRide(true);
        if (this.interior) this.forceOutside();
        this.state.location = null;
        this.px = x; this.pz = z; this.py = this.col.groundAt(x, z, 5, 10); this.pvy = 0;
        this.state.pos = { x, z, a: this.pa };
        this.save();
        this.toast('🚀 Администратор переместил вас');
        return;
      }
      if (act === 'money') {
        if (m.reason === 'admin') this.interruptCourierPayout();
        const v = Number(m.money);
        if (m.reason === 'admin' && isFinite(v)) { this.state.money = Math.max(0, Math.round(v)); this.lastMoney = -1; this.save(); this.toast(`💵 Администратор изменил баланс: $${this.state.money.toLocaleString('ru-RU')}`); this.sound.coin(); }
        return;
      }
      if (act === 'heal') { this.state.health = 100; this.state.energy = Math.max(this.state.energy, 60); this.toast('❤️ Администратор вылечил вас'); this.save(); return; }
      if (act === 'feed') {
        this.state.health = 100; this.state.food = 100; this.state.water = 100; this.state.energy = 100;
        this.toast('🍗 Администратор накормил и напоил вас'); this.sound.eat(); this.save(); return;
      }
      if (act === 'starve') {
        this.state.food = Math.min(this.state.food, 4); this.state.water = Math.min(this.state.water, 4);
        this.state.energy = Math.min(this.state.energy, 8);
        this.toast('🥵 Администратор истощил вас: голод и жажда на нуле'); this.save(); return;
      }
      if (act === 'repair') {
        const v = this.inVeh;
        if (!v) { this.toast('🔧 Админ: чинить нечего — вы не в машине'); return; }
        v.model.repairAll();
        v.condition = 1; v.fuel = 100;
        if (v.owned) { v.owned.condition = 1; v.owned.fuel = 100; v.owned.missing = []; }
        this.toast('🔧 Администратор починил вашу машину: кузов, колёса, стёкла и бак');
        this.sound.gear(); this.save(); return;
      }
      if (act === 'kill') { this.damagePlayer(this.state.health + 1, 'Администратор обнулил здоровье'); return; }
      if (act === 'freeze') { this.admFreeze = true; this.toast('🧊 Вас заморозил администратор'); return; }
      if (act === 'unfreeze') { this.admFreeze = false; this.toast('🔥 Заморозка снята'); return; }
      if (act === 'respawn') {
        if (this.inVeh) this.exitVehicle(true);
        if (this.rideRemote) this.exitRemoteRide(true);
        if (this.rideOn) this.leaveRide(true);
        if (this.interior) this.forceOutside();
        this.state.location = null;
        this.state.health = 100; this.lying = false; this.fallT = 0;
        this.px = 516; this.pz = 491.5; this.py = this.col.groundAt(this.px, this.pz, 5, 10); this.pvy = 0;
        this.state.pos = { x: this.px, z: this.pz, a: this.pa };
        this.save();
        this.toast('♻️ Администратор возродил вас на спавне');
        return;
      }
      if (act === 'carspawn') { const id = String(m.carId || ''); if (id) this.grantVehicle(id); return; }
      // 🎁 предметы из панели Colab: выдать / забрать / очистить инвентарь
      if (act === 'item') {
        const mode = String(m.mode || 'give');
        if (mode === 'clear') { this.state.inventory = {}; this.ensureOwnedMask(); this.reportInventory(); this.save(); this.toast('🎒 Инвентарь очищен администратором'); return; }
        const id = String(m.item || '');
        const n = Math.max(1, Math.min(9999, Math.round(Number(m.qty) || 1)));
        if (!id) return;
        if (mode === 'give') this.grantItem(id, n);
        else this.takeItem(id, n);
        this.reportInventory();
        this.save();
        return;
      }
      if (act === 'inv_report') { this.reportInventory(); return; }
      if (act === 'toast') { const t = String(m.text || ''); if (t) this.toast(t); }
    };
    // {type:'error', text:'...'} — бан: показываем текст и больше не подключаемся
    this.net.onError = (text) => { this.sound.error(); this.cb.onNetError?.(text); };
    // сервер недоступен — модалка «Сервер отключен разработчиком»
    this.net.onServerDown = () => this.cb.onNetError?.(null);
    this.net.onPeds = (from, list, vehs, hints) => { if (this.remotes.get(from)?.ikey === '' || !this.remotes.has(from)) { this.peds.applySnapshot(from, list, hints, this.net?.id); this.applyCarSnapshot(from, vehs); } };
    this.net.connect();
    setTimeout(() => this.reportInventory(), 2500);
    this.toast('🌐 Подключение к серверу…');
    this.sound.coin();
  }
  async leaveOnline() {
    if (this.disposed) return;
    if (this.economyLabPaused || this.bankSync) { this.toast('Дождитесь восстановления состояния'); return; }
    if (!this.online || this.onlineExitPending) return;
    const net = this.net;
    if (!net?.sessionReady) { this.toast('Нет подтверждённого соединения. Дождитесь переподключения'); return; }
    // Freeze the simulation before taking the final snapshot: otherwise the
    // player or their car can move while the acknowledgement is in flight.
    this.onlineExitPending=true;
    if (this.panel) this.closePanel();
    this.input?.releaseAll(); if(this.input)this.input.enabled=false;
    try {
      this.save();
      if (!net.accountSaved) {
        this.toast('Сохраняем прогресс на сервере…');
        const until = Date.now() + 5000;
        while (!net.accountSaved && this.net === net && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 100));
        if (this.disposed) return;
        if (!net.accountSaved) { this.toast('Нет подтверждения сохранения. Проверьте соединение и попробуйте снова'); return; }
      }
      if (this.disposed || !this.online || this.net !== net || !net.sessionReady) return;
      if (this.onlineRequired) { this.cb.onOnlineExit?.(); return; }
    } finally {
      this.onlineExitPending=false;
      if(!this.disposed && this.input){this.input.enabled=!this.panel;this.input.releaseAll();}
    }
    // A missing slot can be intentional (the player may have reset it), but
    // never replace an unreadable or inaccessible one with a fresh world.
    const local = readSoloSave();
    if (local.status === 'invalid' || local.status === 'unavailable') {
      this.toast('Не удалось загрузить одиночное сохранение. Оно не изменено; проверьте хранилище браузера.');
      return;
    }
    const solo = local.status === 'ok' ? local.state : newState(this.state.look.gender, this.L.playerSpawn);
    this.admFreeze = false; this.stopSpectate(false);
    if (this.rideRemote) this.exitRemoteRide(true);
    this.voice.stop(); this.remoteRadios.clear(); this.net?.close(); this.net = null; this.onlineInitialMoney = null; this.pendingBuy = null; this.socialInvite = null; this.socialSent = null;
    for (const r of this.remotes.values()) this.disposeRemote(r);
    // Offline owners have no Remote object, so their cosmetic parked models
    // need their own cleanup before switching back to the solo save.
    for (const owner of [...this.parkedInscribed.keys()]) this.updateParkedInscribed(owner, []);
    this.offlineParkedOwners.clear();
    this.remotes.clear(); this.peds.clearPuppets(); this.removeCarPuppets(); this.peds.onlineMode = false; this.trade = null; this.tradeInvite = null;
    this.swapState(solo, false);
    this.setupQuest();
    this.toast('Вы вернулись в одиночную игру. Онлайн-прогресс сохранён');
  }
  /** Отменить неподтверждённый вход, чтобы можно было исправить ник/пароль. */
  cancelPendingOnline() {
    if (this.online) return false;
    this.net?.close(); this.net = null;
    if (this.input) { this.input.enabled = true; this.input.releaseAll(); }
    return true;
  }
  /** сервер отвалился: продолжаем играть офлайн, ничего не теряя */
  fallbackOffline() {
    if (this.economyLabPaused || this.bankSync) { this.toast('Дождитесь восстановления состояния'); return; }
    if (this.online) {
      void this.leaveOnline().catch(() => this.toast('Не удалось завершить онлайн-сохранение. Попробуйте ещё раз.'));
      return;
    }
    this.net?.close(); this.net = null;
    this.input.enabled = true; this.input.releaseAll();
    this.toast('🎮 Сервер недоступен — продолжаем в одиночной игре');
  }
  sendChat(text: string) { this.net?.sendChat(text); }
  /** игроки, доступные для атаки (в том же пространстве) */
  remoteTargets(includeVeh = false): Remote[] {
    if (!this.net) return [];
    const key = this.interiorKey();
    return [...this.remotes.values()].filter((r) => r.visible && r.ikey === key && r.hp > 0 && (includeVeh || !r.inVeh));
  }
  private handleNetEvent(from: number, ev: NetEvent) {
    const net = this.net; if (!net) return;
    if (ev.e === 'social') {
      if (ev.t !== net.id || ev.action !== 'handshake') return;
      if (ev.op === 'request') {
        if (!this.socialNear(from)) return; this.socialInvite = { from, until: Date.now() + 15000 };
        this.sysMsg(`${net.displayName(from)} предлагает рукопожатие: /handaccept или /handdecline`);
      } else if (this.socialSent?.to === from && this.socialSent.until >= Date.now()) {
        this.socialSent = null;
        if (ev.op === 'accept' && this.socialNear(from)) { this.playEmote('handshake'); this.sysMsg('Рукопожатие принято'); }
        else if (ev.op === 'decline') this.sysMsg('Приглашение отклонено');
      }
      return;
    }
    if (ev.e === 'shot') { if (ev.i === this.interiorKey() && Math.hypot(ev.o[0] - this.px, ev.o[2] - this.pz) < 250) this.combat.remoteShot(ev.o, ev.p); return; }
    if (ev.e === 'hit') {
      if (ev.t !== net.id) { const r = this.remotes.get(ev.t); if (r) r.flinch = 0.3; return; }
      const att = this.remotes.get(from);
      if (att && att.ikey !== this.interiorKey()) return;
      const d = clamp(Number(ev.d) || 0, 0, 100);
      const landed = this.combat.takeHit(d, Number(ev.hx) || this.px, Number(ev.hz) || this.pz, { heavy: !!ev.heavy, gun: ev.k === 'gun', from });
      if (landed && ev.k === 'gun') this.combat.blood(this.px, this.py + 1.3, this.pz, 5);
      if (landed && Math.random() < 0.4) this.toast(`${net.displayName(from)} ${ev.k === 'gun' ? 'стреляет в вас!' : 'бьёт вас!'}`);
      return;
    }
    if (ev.e === 'pedhit') {
      if (ev.o !== net.id) return;
      const ped = this.peds.byUid(Number(ev.i)); if (!ped) return;
      const res = this.peds.damage(ped, clamp(Number(ev.d) || 0, 0, 120), Number(ev.fx), Number(ev.fz), { heavy: !!ev.heavy, gun: !!ev.gun, foe: from, obstacles: (x, z) => this.col.query(x, z, 0.3).some((b) => b.y1 > 0.5) });
      if (ev.gun) this.combat.blood(ped.x, ped.y + 1.3, ped.z, 4);
      void res; return;
    }
    if (ev.e === 'dm') { if (ev.t === net.id) this.receiveDm(net.displayName(from).slice(0, 16), String(ev.text).slice(0, 300)); return; }
    if (ev.e === 'trade') { if (ev.t === net.id) this.onTradeEvent(from, ev); return; }
    if (ev.e === 'pay') {
      if (ev.t !== net.id) return;
      const amt = clamp(Math.round(Number(ev.amt) || 0), 0, 1_000_000); if (!amt) return;
      this.state.money += amt; this.sound.coin(); this.toast(`💵 ${net.displayName(from)} заплатил вам $${amt}: ${String(ev.why).slice(0, 40)}`); return;
    }
    if (ev.e === 'buyreq') {
      if (ev.t !== net.id) return;
      const l = this.state.listings?.find((x) => x.slot === ev.slot);
      if (!l || l.price !== ev.price) { net.sendEvent({ e: 'sold', t: from, slot: ev.slot, ok: false }); return; }
      const o = this.sellListed(l.uid, l.price, net.displayName(from));
      net.sendEvent({ e: 'sold', t: from, slot: ev.slot, ok: !!o, car: o ? this.carData(o) : undefined });
      return;
    }
    if (ev.e === 'sold') {
      if (ev.t !== net.id || !this.pendingBuy || this.pendingBuy.seller !== from) return;
      const pb = this.pendingBuy; this.pendingBuy = null;
      if (!ev.ok || !ev.car || !VEHICLES[ev.car.type]) { this.state.money += pb.price; this.toast('Сделка не состоялась — деньги возвращены'); return; }
      let tun = defaultTuning(); try { if (ev.car.tun) tun = { ...tun, ...JSON.parse(ev.car.tun) }; } catch { /* */ }
      const sl = this.L.bazaarSlots[pb.slot] ?? this.L.bazaarSlots[0];
      const o = this.newOwned(ev.car.type, ev.car.color, { year: ev.car.year, mileage: ev.car.mil, condition: clamp(ev.car.cond, 0.05, 1), paid: pb.price, tuning: tun });
      const spot = this.freeSpotNear(sl.x, sl.z - 6);
      this.spawnOwned(o, spot.x, spot.z, sl.a);
      this.toast(`🚗 Вы купили ${VEHICLES[o.type].name} у ${net.displayName(from)} за $${pb.price.toLocaleString('ru')}`); this.sound.coin();
      return;
    }
    if (ev.e === 'dead') {
      const victim = net.displayName(from), killer = ev.by === net.id ? (this.state.nick ?? 'Вы') : net.displayName(ev.by);
      net.sys(`💀 ${killer} вырубил(а) ${victim}`);
      if (ev.by === net.id) this.toast(`Вы вырубили игрока ${victim}`);
    }
  }
  private updateNet(dt: number) {
    const net = this.net; if (!net) return;
    if (!this.spectateStarting && this.spectateId==null && this.settings.voiceEnabled && this.online && net.ready && net.voiceSupported && net.id !== null && !this.voice.active) this.voice.startListening();
    this.netT += dt; this.netMoveT += dt;
    net.setMoney(this.state.money);
    // Баланс сохраняется вместе с полным снимком аккаунта.
    const v = this.inVeh;
    const rr = this.rideRemote ? this.remotes.get(this.rideRemote.id) : null;
    const host = v ?? rr?.veh ?? null;
    const x = host ? host.x : this.px, z = host ? host.z : this.pz;
    if (this.netT > 0.12) {
      this.netT = 0; this.netN++;
      const L = this.state.look;
      const st: RemoteState = {
        x: r2(x), z: r2(z), y: r2(host ? host.y : this.py),
        a: Math.round((host ? host.heading : this.pa) * 1000) / 1000, s: Math.round((host ? host.speed : this.lastSpeed) * 10) / 10,
        v: v ? v.spec.id : '', c: v ? (v.model.tuning.paint ?? v.model.color) : '', seat: v ? (this.passenger ? 1 : 0) : this.rideRemote?.seat ?? 0,
        i: this.interiorKey(), hp: Math.round(this.state.health),
      };
      st.wet = wetClothingFlags(this.state);
      if (this.state.courier?.wearing) st.cb=this.state.courier.company;
      st.camp=parseCamp(this.state.camp);
      if(this.flashlightOn && (this.state.inventory.flashlight ?? 0)>0 && !host)st.fl=1;
      if (this.rideRemote) st.r = this.rideRemote.id;
      if(v?.owned && !this.passenger && ['bus','truck','semi'].includes(v.spec.body)) st.vt=validVehicleSideText(v.owned.sideText) ? v.owned.sideText : '';
      const parked: ParkedInscribedVehicle[] = [];
      for (const car of this.vehicles) {
        if (parked.length >= MAX_PARKED_INSCRIBED) break;
        const o = car.owned;
        if (!o || car === v || !this.state.vehicles.includes(o) || !['bus','truck','semi'].includes(car.spec.body) || !validVehicleSideText(o.sideText) || !o.sideText) continue;
        const color = '#' + new THREE.Color(car.model.tuning.paint ?? car.model.color).getHexString();
        parked.push([o.uid,car.spec.id,color,r2(car.x),r2(car.y),r2(car.z),r2(car.heading),o.sideText]);
      }
      st.vp = parseParkedInscribed(parked);
      const candidates: { vehicle: ParkedVehicleVisual; plate: ParkedVehiclePlate }[] = [];
      const ownedVehicles = new Set(this.state.vehicles);
      const listedVehicles = new Set((this.state.listings ?? []).map(l => l.uid));
      for(const car of this.vehicles){
        const o=car.owned;
        if(!o || car===v || car===this.carriedScooter || o.scooterIndoor || !ownedVehicles.has(o) || listedVehicles.has(o.uid))continue;
        const color='#'+new THREE.Color(car.model.tuning.paint ?? car.model.color).getHexString();
        const text=['bus','truck','semi'].includes(car.spec.body)&&validVehicleSideText(o.sideText) ? (o.sideText ?? '') : '';
        const vehicle:ParkedVehicleVisual=[o.uid,car.spec.id,color,r2(car.x),r2(car.y),r2(car.z),r2(car.heading),text];
        const plate:ParkedVehiclePlate=[o.uid,normalizePlate(car.model.tuning.plate ?? '') ?? '',car.model.tuning.plateFront===false?0:1,car.model.tuning.plateBack===false?0:1];
        candidates.push({vehicle,plate});
      }
      const selected=selectParkedVehicles(candidates,{x,z},this.state.lastCar);
      st.pv=selected.vehicles; st.pp=selected.plates;
      const trunks:ParkedTrunkVisual[]=[];
      for(const [car,animation] of this.testTrunks){
        if(trunks.length>=MAX_PARKED_TRUNKS)break;
        const o=car.owned;
        if(!o || car===v || !this.vehicles.includes(car) || !this.state.vehicles.includes(o) || (!animation.opening && animation.elapsed<=0) || !car.model.body.getObjectByName('experimental-trunk-pivot'))continue;
        const color='#'+new THREE.Color(car.model.tuning.paint ?? car.model.color).getHexString();
        const text=['bus','truck','semi'].includes(car.spec.body)&&validVehicleSideText(o.sideText) ? (o.sideText ?? '') : '';
        trunks.push([o.uid,car.spec.id,color,r2(car.x),r2(car.y),r2(car.z),r2(car.heading),Math.min(TRUNK_OPEN_SECONDS[animation.kind],Math.max(0,animation.elapsed)),text]);
      }
      st.tr=parseParkedTrunks(trunks);
      const handId=this.trunkHand?.vehicle.owned?.uid;
      if(!host && handId && st.tr.some(t=>t[0]===handId))st.th=handId;
      if (v) { st.lean = r2(v.lean); st.wh = r2(v.wheelie); st.steer = r2(v.steer); st.slip = r2(v.slip); st.lt = v.model.lightsOn ? 1 : 0; st.pn = v.model.tuning.plate ?? ''; st.pf = v.model.tuning.plateFront === false ? 0 : 1; st.pb = v.model.tuning.plateBack === false ? 0 : 1; }
      if (!host) { st.p = this.lying ? 'lie' : this.fallT > 0 ? 'fall' : this.netPose.p; st.k = this.netPose.k; st.pt = this.netPose.pt; st.w = Math.max(0, WEAPON_ORDER.indexOf(this.weapon)); if (this.fishT >= 0 && this.player.item === 'rod') st.fish = 1; }
      if (this.crouch && !host) st.cr = 1;
      if (v?.owned?.locked && !this.passenger) st.lk = 1;
      if (v && v.spec.service === 'taxi' && !this.passenger) st.tx = 1;
      if (this.netN % 8 === 1) {
        st.l = packLook(L);
        st.n = this.state.nick ?? '';
        st.pr = this.state.properties.flatMap((id) => {
          const entry: [string, number] = [id, this.isLocked(id) ? 1 : 0];
          const house = this.L.buildings[Number(id.split(':')[0])];
          return house?.kind === 'vhouse' ? [entry, [`bath:${house.id}`, this.isLocked(`bath:${house.id}`) ? 1 : 0] as [string, number]] : [entry];
        });
        st.ls = (this.state.listings ?? []).map((l) => { const o = this.state.vehicles.find((x) => x.uid === l.uid); return o ? { slot: l.slot, type: o.type, color: o.tuning.paint ?? o.color, year: o.year, mil: Math.round(o.mileage), cond: Math.round(o.condition * 100) / 100, price: l.price } : null; }).filter(Boolean) as Listing[];
      }
      net.sendState(st);
    }
    if (this.netMoveT > 1 / 15) { this.netMoveT = 0; const w = this.playerWorldPos(); net.sendMove(w.x, w.z, w.a); }
    this.pedNetT += dt;
    if (this.pedNetT > 0.25 && !this.interior) {
      this.pedNetT = 0;
      const cars: (string | number)[][] = [];
      for (const cv of this.vehicles) if ((cv.role === 'traffic' || cv.role === 'police') && cv.ai && cv !== this.inVeh && Math.abs(cv.x - x) + Math.abs(cv.z - z) < 220 && cars.length < 18) cars.push([cv.id, cv.spec.id, cv.model.color, r2(cv.x), r2(cv.z), Math.round(cv.heading * 100) / 100, Math.round(cv.speed * 10) / 10, cv.sirens ? 1 : 0]);
      // Match the ownership radius: otherwise peers suppress their local peds
      // in an outer ring that the owner never includes in its snapshot. Hints
      // are optional metadata; old clients continue to read only p and v.
      net.sendPeds(this.peds.snapshot(x, z, NPC_OWNERSHIP_RADIUS), cars, this.peds.snapshotBeachYields(x, z, NPC_OWNERSHIP_RADIUS));
    }
    this.updateCarPuppets(dt);
    if (this.pendingBuy && performance.now() - this.pendingBuy.t > 10000) { this.state.money += this.pendingBuy.price; this.pendingBuy = null; this.toast('Продавец не ответил — деньги возвращены'); }
    net.requestOfflineVehicles();
    this.updateRemotes(dt);
    this.updateOfflineParked();
    if (!this.spectateStarting && this.spectateId==null)
      this.voice.tick(dt, net.id, [...this.remotes.values()].map(r => { const distance=Math.hypot(r.x-this.px,r.z-this.pz); return {id:r.id,near:r.ikey===this.interiorKey() && distance<40,distance}; }));
  }
  private updateOfflineParked() {
    const net=this.net;if(!net)return;
    const groups=parseOfflineVehicles(net.offlineVehicles,(x,z)=>this.col.groundAt(x,z,0,0.6,0.5));
    const current=new Set<number>();
    for(const group of groups){
      if(group.owner===net.id || net.players.has(group.owner))continue;
      current.add(group.owner);
      this.updateParkedInscribed(group.owner,[],[],group.vehicles,group.plates);
    }
    for(const owner of this.offlineParkedOwners)if(!current.has(owner) && !net.players.has(owner))this.updateParkedInscribed(owner,[]);
    this.offlineParkedOwners=current;
  }
  private updateParkedInscribed(owner: number, raw: unknown, rawTrunks?:unknown, rawVehicles?:unknown, rawPlates?:unknown) {
    const snapshots = new Map<string,ParkedTrunkVisual>();
    for(const [id,type,color,x,y,z,a,text] of parseParkedInscribed(raw))snapshots.set(id,[id,type,color,x,y,z,a,0,text]);
    for(const [id,type,color,x,y,z,a,text] of parseParkedVehicles(rawVehicles))snapshots.set(id,[id,type,color,x,y,z,a,0,text]);
    const plates=new Map(parseParkedPlates(rawPlates).map(p=>[p[0],p]));
    const trunks=parseParkedTrunks(rawTrunks), trunkIds=new Set(trunks.map(t=>t[0]));
    // Merge by owner and vehicle id: an inscribed truck with an open trunk must
    // stay one object rather than overlapping cosmetic duplicates.
    for(const trunk of trunks)snapshots.set(trunk[0],trunk);
    let cars = this.parkedInscribed.get(owner);
    if (!cars) { cars = new Map(); this.parkedInscribed.set(owner, cars); }
    const seen = new Set<string>();
    for (const [id,type,color,x,y,z,a,elapsed,text] of snapshots.values()) {
      seen.add(id);
      let car = cars.get(id);
      if (car && (car.spec.id !== type || car.model.color !== color)) { this.removeVehicle(car); cars.delete(id); car = undefined; }
      if (!car) { car = new Vehicle(type, 'remote', color); this.addVehicle(car); cars.set(id,car); }
      car.place(x,z,a,y); car.model.setSideText(text);
      const plate=plates.get(id), number=plate?.[1] ?? '', front=plate?.[2]===1, back=plate?.[3]===1;
      if(car.model.tuning.plate!==number || car.model.tuning.plateFront!==front || car.model.tuning.plateBack!==back){
        car.model.tuning.plate=number;car.model.tuning.plateFront=front;car.model.tuning.plateBack=back;car.model.updatePlate();
      }
      if(trunkIds.has(id)){car.model.setExperimentalTrunkAnimation(true);car.model.setExperimentalTrunkElapsed(elapsed);}
      else car.model.setExperimentalTrunkElapsed(0);
      car.model.group.visible = !this.interior && Math.abs(x-this.px)+Math.abs(z-this.pz)<this.drawDist();
    }
    for (const [id,car] of cars) if (!seen.has(id)) { this.removeVehicle(car); cars.delete(id); }
    if (!cars.size) this.parkedInscribed.delete(owner);
  }
  private disposeRemote(r: Remote) {
    this.updateParkedInscribed(r.id, []);
    for (const lv of r.listings) this.removeVehicle(lv); r.listings = [];
    this.peds.removeOwner(r.id); this.removeCarPuppets(r.id);
    if (this.player.root.parent && r.veh && this.player.root.parent === r.veh.model.body) { this.scene.add(this.player.root); this.player.root.scale.setScalar(1); }
    r.char.dispose(); this.scene.remove(r.tag); (r.tag.material as THREE.SpriteMaterial).map?.dispose(); (r.tag.material as THREE.SpriteMaterial).dispose();
    if (r.veh) this.removeRemoteVeh(r);
  }
  private removeRemoteVeh(r: Remote) {
    const v = r.veh; if (!v) return;
    // вынести всех сидящих из модели перед удалением
    if (this.player.root.parent === v.model.body) { this.scene.add(this.player.root); this.player.root.scale.setScalar(1); }
    for (const q of this.remotes.values()) if (q.char.root.parent === v.model.body) { this.scene.add(q.char.root); q.char.root.scale.setScalar(1); }
    this.removeVehicle(v); r.veh = null;
  }
  private makeTag(name: string, color: string) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(15,23,42,0.75)'; g.beginPath(); g.roundRect(4, 8, 248, 48, 16); g.fill();
    g.fillStyle = color; g.beginPath(); g.arc(30, 32, 10, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 28px system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText(name.slice(0, 14), 50, 33);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true })); s.scale.set(2.4, 0.6, 1); s.renderOrder = 5;
    return s;
  }
  private seatChar(ch: Character, v: Vehicle, seatIdx: number) {
    const seats = v.model.seats; const seat = seats[Math.min(seatIdx, seats.length - 1)] ?? v.model.passenger;
    if (ch.root.parent !== v.model.body) v.model.body.add(ch.root);
    ch.root.position.set(seat.x, seat.y, seat.z); ch.root.rotation.set(0, 0, 0); ch.root.scale.setScalar(seat.scale);
    ch.setItem('none');
    return seat;
  }
  private updateRemotes(dt: number) {
    const net = this.net!; const now = performance.now();
    const myKey = this.interiorKey();
    const watched=this.net?.gameAdmin && this.spectateId!=null ? net.players.get(this.spectateId) : null;
    const viewX=watched?.st?.x ?? watched?.x ?? this.px, viewZ=watched?.st?.z ?? watched?.y ?? this.pz;
    const viewKey=watched ? (watched.st?.i ?? '') : myKey;
    const alive = new Set<number>();
    for (const p of net.others()) {
      alive.add(p.id);
      let r = this.remotes.get(p.id);
      const st = p.st && now - p.stT < 15000 ? p.st : null;
      const tx = st ? st.x : p.x, tz = st ? st.z : p.y;
      if (!isFinite(tx) || !isFinite(tz)) continue;
      this.updateParkedInscribed(p.id, st?.vp ?? [], st?.tr ?? [], st?.pv ?? [], st?.pp ?? []);
      const display = p.nick ?? p.name;
      if (!r) {
        const char = new Character(randomLook()); this.scene.add(char.root);
        const color = p.color && p.color.startsWith('hsl') ? '#' + new THREE.Color().setStyle(p.color).getHexString() : p.color || '#60a5fa';
        const tag = this.makeTag(display, color); this.scene.add(tag);
        r = { plate: '', id: p.id, char, tag, veh: null, vehKey: '', x: tx, z: tz, y: st?.y ?? 0, a: st?.a ?? 0, phase: 0, lookKey: '', color, name: display, spd: 0, flinch: 0, inVeh: false, rideOwner: null, ikey: '', visible: false, weapon: 0, tagName: display, hp: 100, crouch: false, listings: [], listKey: '', props: [], taxi: false, driving: false, vehSeat: 0, vehIdle: 0 };
        this.remotes.set(p.id, r);
      }
      const R = r;
      if (R.tagName !== display) { this.scene.remove(R.tag); (R.tag.material as THREE.SpriteMaterial).map?.dispose(); R.tag = this.makeTag(display, R.color); this.scene.add(R.tag); R.tagName = display; R.name = display; }
      R.ikey = st?.i ?? ''; R.hp = st?.hp ?? 100; R.crouch = !!st?.cr; R.taxi = !!st?.tx;
      R.rideOwner = typeof st?.r === 'number' ? st.r : null;
      if (st?.pr) R.props = st.pr;
      // объявления автобазара другого игрока — показываем его машины на местах продажи
      const lsk = JSON.stringify(st?.ls ?? []);
      if (lsk !== R.listKey) {
        R.listKey = lsk; for (const lv of R.listings) this.removeVehicle(lv); R.listings = [];
        for (const l of st?.ls ?? []) { const sl = this.L.bazaarSlots[l.slot]; if (!sl || !VEHICLES[l.type]) { R.listings.push(new Vehicle('lada', 'remote')); continue; } const lv = new Vehicle(l.type, 'remote', l.color); lv.place(sl.x, sl.z, sl.a, 0.15); this.addVehicle(lv); R.listings.push(lv); }
      }
      if (Array.isArray(st?.l)) { const k = st.l.join('|'); if (k !== R.lookKey) {
        R.lookKey = k; R.char.setLook(unpackLook(st.l)); R.weapon = -1;
      } }
      R.char.setWet(typeof st?.wet === 'number' ? st.wet : 0);
      R.char.setCourierBag(isCourierCompany(st?.cb) ? COURIER_COMPANIES[st.cb].color : null);
      // интерполяция
      const k = Math.min(1, dt * 9);
      const jump = Math.hypot(tx - R.x, tz - R.z) > 40;
      R.x = jump ? tx : R.x + (tx - R.x) * k; R.z = jump ? tz : R.z + (tz - R.z) * k;
      const ty = st ? st.y : this.col.groundAt(R.x, R.z, 3, 4);
      R.y = jump ? ty : R.y + (ty - R.y) * k;
      const ta = st ? st.a : p.rot;
      if (isFinite(ta)) R.a += angleDiff(R.a, ta) * k;
      R.spd = st ? st.s : 0;
      R.flinch = Math.max(0, R.flinch - dt);
      R.visible = R.ikey === viewKey && Math.abs(R.x - viewX) + Math.abs(R.z - viewZ) < this.drawDist();
      // Машина чужого игрока. Раньше здесь был запасной вариант `p.vehicle` — это поле из базы
      // (car_id), оно висит всегда, поэтому рядом с пешеходом появлялась «машина-призрак».
      // Теперь машину показываем только по живому состоянию: st.v = игрок сейчас за рулём.
      if (st) {
        const vName = st.v || '';
        const vPaint = st.c || genderColor(p.gender);
        const vk = vName && VEHICLES[vName] ? vName + '|' + vPaint : '';
        if (vk !== R.vehKey) {
          if (R.veh) this.removeRemoteVeh(R);
          R.vehKey = vk;
          if (vk) { const nv = new Vehicle(vName, 'remote', vPaint); nv.hasDriver = true; this.addVehicle(nv); R.veh = nv; }
          // номерной знак из серверного поля car_number
          if (R.veh && p.number && R.plate !== p.number) { R.plate = p.number; R.veh.model.tuning.plate = p.number; R.veh.model.updatePlate(); }
        }
        R.driving = !!vk; if (vk) R.vehIdle = 0;
      }
      const ridingSeat = st?.seat ?? 0;
      if (R.veh) {
        const nv = R.veh; const ox = nv.x, oz = nv.z;
        if(R.driving && ['bus','truck','semi'].includes(nv.spec.body)) nv.model.setSideText(validVehicleSideText(st?.vt) ? st.vt : '');
        // водитель за рулём → машина у игрока; вышел → машина остаётся стоять там, где её оставили
        if (R.driving) { nv.x = R.x; nv.z = R.z; nv.y = R.y; nv.heading = R.a; }
        nv.lean = st?.lean ?? 0; nv.wheelie = st?.wh ?? 0; nv.speed = R.driving ? R.spd : 0;
        const steer = typeof st?.steer === 'number' && Number.isFinite(st.steer) ? clamp(st.steer, -1, 1) : 0;
        const slip = typeof st?.slip === 'number' && Number.isFinite(st.slip) ? clamp(st.slip, -2, 2) : 0;
        if (R.driving) nv.model.animate(Math.hypot(nv.x - ox, nv.z - oz) * Math.sign(R.spd || 1), (nv.isScooter ? steer : steer * 0.5));
        else if (nv.isScooter) nv.model.animate(0, 0);
        const smokeAt = (this.remoteSmokeT.get(R.id) ?? 0) - dt;
        if (R.driving && R.visible && Math.abs(slip) > 0.25 && Math.abs(nv.speed) > 6 && smokeAt <= 0) {
          this.spawnSmoke(nv); this.remoteSmokeT.set(R.id, 0.08);
        } else this.remoteSmokeT.set(R.id, Math.max(0, smokeAt));
        if (nv.isHeli) { nv.rotorSpeed = R.driving ? 1 : 0; if (nv.model.rotor) nv.model.rotor.rotation.y += dt * (R.driving ? 30 : 0); if (nv.model.tailRotor) nv.model.tailRotor.rotation.x += dt * (R.driving ? 40 : 0); }
        if (R.driving && typeof st?.pn === 'string') {
          const pn = st.pn.slice(0, 16), pf = st.pf !== 0, pb = st.pb !== 0;
          if (nv.model.tuning.plate !== pn || (nv.model.tuning.plateFront !== false) !== pf || (nv.model.tuning.plateBack !== false) !== pb) {
            nv.model.tuning.plate = pn; nv.model.tuning.plateFront = pf; nv.model.tuning.plateBack = pb; nv.model.updatePlate();
          }
        }
        if (!!st?.lt !== nv.model.lightsOn) nv.model.setLights(!!st?.lt);
        nv.sync();
        R.vehSeat = ridingSeat;
        // игрок вышел: машина ещё пару секунд стоит, потом убираем — никаких «призраков» без водителя
        if (!R.driving) {
          R.vehIdle += dt;
          if (R.vehIdle > 6) { this.removeRemoteVeh(R); R.veh = null; R.vehKey = ''; }
        }
        if (R.veh) R.veh.model.group.visible = R.visible;
      }
    }
    // посадка персонажей (после обновления всех машин)
    for (const p of net.others()) {
      const R = this.remotes.get(p.id); if (!R) continue;
      const st = p.st && now - p.stT < 15000 ? p.st : null;
      let host: Vehicle | null = null; let seatIdx = 0;
      // пассажир в чужой машине — раньше приоритет был у собственной машины игрока,
      // поэтому персонаж «сидел» в своей, а рядом рисовалась вторая
      if (st?.r !== undefined && st.r !== null) {
        if (st.r === net.id) host = this.inVeh && !this.passenger ? this.inVeh : null;
        else host = this.remotes.get(st.r)?.veh ?? null;
        seatIdx = Math.max(1, st.seat ?? 1);
        if (host && !host.model.group.visible) host = null;
      } else if (R.driving && R.veh) { host = R.veh; seatIdx = st?.seat ?? 0; }
      R.inVeh = !!host;
      if (host) {
        const seat = this.seatChar(R.char, host, seatIdx);
        R.char.pose(seatPose(seat, seatIdx), 0, 0, host.isRide ? host.lean : 0);
        R.char.root.visible = R.visible || host === this.inVeh;
        R.tag.position.set(host.x, host.y + host.spec.hei + 1.0 + (seatIdx ? 0.35 : 0), host.z);
        R.tag.visible = R.char.root.visible;
        continue;
      }
      if (R.char.root.parent !== this.scene) this.scene.add(R.char.root);
      // Reparenting during vehicle removal may already have moved it to the
      // scene while leaving the smaller seat scale behind.
      R.char.root.scale.setScalar(1);
      const w = st?.w ?? 0;
      const item = st?.fish === 1 ? 'rod' : st?.fl===1 && w===0 ? 'flashlight' : WEAPON_ORDER[w] ?? 'none';
      if (w !== R.weapon || R.char.item !== item) { R.weapon = w; R.char.setItem(item); }
      R.char.root.position.set(R.x, R.y, R.z); R.char.root.rotation.set(0, R.a, 0);
      const sp = Math.abs(R.spd);
      R.phase += dt * (sp > 4 ? 11 : 6.5) * Math.min(1, sp / 2);
      let pose = (st?.p && REMOTE_POSES.has(st.p) ? st.p : sp > 4 ? 'run' : sp > 0.3 ? 'walk' : 'idle') as Pose;
      const legPose = pose === 'walk' || pose === 'run' || pose === 'guard' || pose === 'aim' || pose === 'block' || pose === 'crouchwalk' || pose === 'crouchaim';
      let ph = legPose ? R.phase : st?.k ?? 0;
      if (R.flinch > 0 && pose !== 'knock' && pose !== 'fall') { pose = 'flinch'; ph = 1 - R.flinch / 0.35; }
      R.char.pose(pose, now / 1000, ph, st?.pt ?? 0, sp > 0.3 ? 1 : 0);
      applyFishingVisual(R.char, st?.fish === 1 && pose !== 'swim' && pose !== 'tread');
      const reach=st ? remoteTrunkHandReach(st.tr,st.th,now-p.stT,R.x,R.z,R.ikey,pose) : null;
      if(reach!==null){R.char.shR.rotation.x=-1.5*reach;R.char.elR.rotation.x=-.5*reach;}
      const hw=this.hamsterWorld;
      if(this.net?.sessionReady && hw && remoteHamsterPetActive(hw.world,now-hw.received,R.id,R.ikey,pose)) applyHamsterPetVisual(R.char,Date.now());
      if (pose === 'tread' || pose === 'swim') R.char.blob.visible = false;
      R.char.root.visible = R.visible;
      R.tag.position.set(R.x, R.y + 2.35, R.z); R.tag.visible = R.visible;
    }
    for (const [id, r] of this.remotes) if (!alive.has(id)) { if (this.rideRemote?.id === id) this.exitRemoteRide(true); this.disposeRemote(r); this.remotes.delete(id); this.remoteSmokeT.delete(id); }
  }
  // ---------- поездка пассажиром у другого игрока ----------
  private startRide(r: Remote) {
    const v = r.veh; const net = this.net; if (!v || !net) return;
    const seats = v.model.seats;
    const used = new Set<number>([0]);
    for (const q of net.others()) if (q.st?.r === r.id) used.add(Math.max(1, q.st.seat ?? 1));
    const pst = net.players.get(r.id)?.st; if (pst && pst.seat) used.add(pst.seat);
    if (pst?.lk) { this.toast(`🔒 Машина игрока ${r.name} заперта`); this.sound.error(); return; }
    let free = -1; for (let i = 1; i < seats.length; i++) if (!used.has(i)) { free = i; break; }
    if (free < 0) { this.toast('В машине нет свободных мест'); return; }
    this.rideRemote = { id: r.id, seat: free }; this.rideDist = 0;
    if (r.taxi) this.toast(`🚕 Такси игрока ${r.name}: $5 посадка + $14 за км, оплата при выходе`);
    this.combat.reset(); this.lying = false;
    this.seatChar(this.player, v, free);
    this.camDist = Math.max(5, v.spec.len * 1.1 + 2.5);
    this.sound.door();
    this.toast(`Вы сели в машину к ${r.name}. F — выйти`);
  }
  // ================= аттракционы парка «Ракета» =================
  private nearestRide(r: number) {
    if (!this.rideOn && (this.inVeh || this.interior)) return null;
    let best: WorldLayout['parkRides'][number] | null = null, bd = r;
    for (const rd of this.L.parkRides) {
      const d = Math.hypot(rd.board.x - this.px, rd.board.z - this.pz);
      if (d < bd) { bd = d; best = rd; }
    }
    return best;
  }
  /* ───────── реклама на щитах ───────── */
  /** все щиты с состоянием: где стоит, сколько стоит час, что уже висит */
  adsList() {
    const ads = this.ads;
    if (!ads) return [];
    return ads.defs.map((d) => {
      const a = ads.ad(d.id);
      return {
        ...d,
        busy: !!a,
        mine: !!a && a.who === (this.state.nick ?? 'Вы'),
        text: a?.text ?? '',
        tag: a?.tag ?? 'biz',
        who: a?.who ?? '',
        leftMin: a ? Math.max(0, Math.ceil((a.until - Date.now()) / 60000)) : 0,
      };
    });
  }
  /** обновить список объявлений с сервера (в одиночной игре просто перерисовка) */
  refreshAds() { this.net?.requestAds(); }
  /** аренда щита на час: деньги списываются только если текст прошёл модерацию */
  buyAd(id: string, text: string, tag: AdTag): { ok: boolean; error?: string } {
    if (this.bankSync) return {ok:false,error:'Дождитесь подтверждения банка'};
    if (this.net && !this.net.sessionReady) return {ok:false,error:'Нет подтверждённого соединения'};
    if (this.pendingAdBuys.has(id)) return {ok:false,error:'Дождитесь ответа по этому щиту'};
    const ads = this.ads;
    if (!ads) return { ok: false, error: 'Реклама недоступна' };
    const def = ads.def(id);
    if (!def) return { ok: false, error: 'Такого щита нет' };
    if (ads.isBusy(id)) return { ok: false, error: 'Этот щит уже занят — выберите свободный' };
    const chk = checkText(text, 'ad');
    if (!chk.ok) return { ok: false, error: chk.error };
    if (this.state.money < def.price) return { ok: false, error: `Аренда стоит $${def.price} — не хватает денег` };
    this.state.money -= def.price;
    const who=this.state.nick ?? 'Вы';
    ads.place(id, chk.clean, tag, who);
    this.sound.coin();
    this.toast(`📰 Реклама «${chk.clean}» на щите ${def.kind === 'city' ? 'в городе' : 'за городом'} на 1 час`);
    if (this.net) {
      // Keep the charge even if an unrelated server broadcast replaces the ad.
      this.pendingAdBuys.set(id,{price:def.price,text:chk.clean,tag,who});
      this.net.sendAd(id, chk.clean, tag);
    }
    return { ok: true };
  }
  /** снять свою рекламу досрочно (деньги не возвращаются) */
  dropAd(id: string) {
    if (this.bankSync) { this.toast('Дождитесь подтверждения банка'); return; }
    if (this.pendingAdBuys.has(id)) { this.toast('Дождитесь ответа по этому щиту'); return; }
    const a = this.ads?.ad(id);
    if (!a) return;
    if (a.who !== (this.state.nick ?? 'Вы')) { this.toast('Это чужой щит — снять его нельзя'); return; }
    this.ads?.clear(id);
    this.net?.sendAdDrop(id);
    this.toast('Щит освобождён');
  }
  /** ближайший щит к игроку (для подсказки «E» и наведения) */
  billboardNear(r = 9) {
    if (!this.L.billboards) return null;
    let best: typeof this.L.billboards[number] | null = null, bd = r;
    for (const b of this.L.billboards) {
      const d = Math.hypot(b.x - this.px, b.z - this.pz);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }
  boardRide(id: string) {
    const rd = this.L.parkRides.find((q) => q.id === id);
    if (!rd || this.rideOn) return;
    if (rd.price > 0) {
      if (this.state.money < rd.price) { this.toast('Не хватает денег на билет'); return; }
      this.state.money -= rd.price;
    }
    const dur = this.rides?.start(id) || 14;
    this.rideOn = { id, name: rd.name, t: 0, dur };
    this.inVeh = null; this.crouch = false; this.exitCover();
    this.sound.coin();
    this.toast(`Поехали! ${rd.name}`);
    this.placeOnRide();
  }
  leaveRide(silent = false) {
    if (!this.rideOn) return;
    const rd = this.L.parkRides.find((q) => q.id === this.rideOn!.id);
    this.rides?.stop(this.rideOn.id);
    this.rideOn = null;
    if (rd) { this.px = rd.board.x; this.pz = rd.board.z; this.py = 0; }
    this.pvy = 0;
    if (!silent) this.toast('Прокатились!');
  }
  private placeOnRide() {
    if (!this.rideOn) return;
    const seat = this.rides?.seat(this.rideOn.id);
    if (!seat) return;
    this.px = seat.x; this.py = Math.max(0, seat.y); this.pz = seat.z;
    this.pa = seat.yaw;
    const ch = this.player;
    ch.root.position.set(seat.x, seat.y, seat.z);
    ch.root.rotation.set(0, seat.yaw, 0);
    ch.pose('ride', performance.now() / 1000);
  }
  private updateRide(dt: number) {
    const r = this.rideOn;
    if (!r) return;
    r.t += dt;
    // поездка заканчивается у платформы посадки — не выкидываем в воздухе
    if (r.t >= r.dur) this.leaveRide();
  }

  private updateRideRemote() {
    const rr = this.rideRemote!; const r = this.remotes.get(rr.id);
    if (!r || !r.veh) { this.exitRemoteRide(true); this.toast('Водитель вышел из машины'); return; }
    const v = r.veh;
    const seat = this.seatChar(this.player, v, rr.seat);
    this.player.pose(seatPose(seat, rr.seat), 0, 0, v.isRide ? v.lean : 0);
    this.driveByUpdate(1 / 60, v);
    this.rideDist += Math.hypot(v.x - this.px, v.z - this.pz);
    this.px = v.x; this.pz = v.z; this.py = v.y; this.pa = v.heading;
  }
  rideFare() { return Math.round(5 + (this.rideDist / 1000) * 14); }
  exitRemoteRide(force = false) {
    const rr = this.rideRemote; if (!rr) return;
    const v = this.remotes.get(rr.id)?.veh ?? null;
    if (!force && v && Math.abs(v.speed) > 4) { this.toast('Машина едет слишком быстро'); return; }
    this.scene.add(this.player.root); this.player.root.scale.setScalar(1);
    if (v) {
      const f = v.forward(); const lx = f.z, lz = -f.x; const side = rr.seat % 2 === 1 ? -1 : 1;
      let placed = false;
      for (const sx of [side, -side]) { const ox = v.x + lx * sx * (v.spec.wid / 2 + 0.8), oz = v.z + lz * sx * (v.spec.wid / 2 + 0.8); if (!this.col.solidAt(ox, 1, oz)) { this.px = ox; this.pz = oz; placed = true; break; } }
      if (!placed) { this.px = v.x - f.x * (v.spec.len / 2 + 1); this.pz = v.z - f.z * (v.spec.len / 2 + 1); }
      this.pa = v.heading;
    }
    this.py = this.col.groundAt(this.px, this.pz, this.py + 3, 4);
    const rem = this.remotes.get(rr.id);
    if (rem?.taxi && this.net && this.rideDist > 30) {
      const fare = Math.min(this.state.money, this.rideFare());
      if (fare > 0) { this.state.money -= fare; this.net.sendEvent({ e: 'pay', t: rr.id, amt: fare, why: `поездка на такси ${(this.rideDist / 1000).toFixed(1)} км` }); this.toast(`🚕 Оплата такси игроку ${rem.name}: $${fare}`); }
    }
    this.rideRemote = null; this.rideDist = 0;
    this.player.setItem(this.weapon);
    this.sound.door();
  }
  // ================= КАМЕРА / ЗАСТАВКА =================
  rideVeh(): Vehicle | null { return this.rideRemote ? this.remotes.get(this.rideRemote.id)?.veh ?? null : null; }
  private camTarget() {
    const rv = this.rideVeh();
    if (rv) return new THREE.Vector3(rv.x, rv.y + Math.min(3, rv.spec.hei * 0.8 + 0.6), rv.z);
    if (this.combat?.gunOut && !this.lying) {
      const f = 0.6 + 0.4 * this.combat.aimF; const rx = -Math.cos(this.camYaw), rz = Math.sin(this.camYaw);
      return new THREE.Vector3(this.px + rx * 0.62 * f, this.py + (this.crouch ? 1.05 : 1.58), this.pz + rz * 0.62 * f);
    }
    if (this.inVeh) { const v = this.inVeh; return this.tmpV.set(v.x, v.y + Math.min(3, v.spec.hei * 0.8 + 0.6), v.z).clone(); }
    if (this.lying && this.interior?.bed) return new THREE.Vector3(this.interior.bed.x, this.interior.bed.y + 0.8, this.interior.bed.z);
    return new THREE.Vector3(this.px, this.py + (this.crouch ? 1.05 : 1.6) + this.dip, this.pz);
  }
  private desiredCam(target: THREE.Vector3, dt = 1/60) {
    const v = this.inVeh ?? this.rideVeh();
    let dist = v ? Math.max(this.camDist, v.spec.len * 1.1 + 3) : this.camDist;
    if (!v && this.combat?.gunOut) dist = 3.3 + (1.7 - 3.3) * this.combat.aimF;
    if (this.interior) dist = Math.min(dist, 3.4);
    if (v && this.lastLook > 1.4 && Math.abs(v.speed) > 2) {
      const d=angleDiff(this.camYaw, v.heading + (v.speed < 0 ? Math.PI : 0));
      // Two-wheel vehicles keep their lean and stunt animation, but the camera
      // does not chase tiny steering fluctuations or inherit their roll.
      if (v.isRide) this.camYaw += Math.sign(d) * Math.max(0,Math.abs(d)-.08) * (1-Math.exp(-dt*1.8));
      else this.camYaw += d * 0.05;
    }
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    const dir = new THREE.Vector3(-Math.sin(this.camYaw) * cp, sp, -Math.cos(this.camYaw) * cp);
    const c = this.interior ? this.activeCol : this.col;
    const hit = c.ray(target.x, target.y, target.z, dir.x, dir.y, dir.z, dist);
    const d = Math.max(0.6, Math.min(dist, hit - 0.3));
    const pos = target.clone().addScaledVector(dir, d);
    if (this.interior) pos.y = Math.min(pos.y, this.py + (this.interior.bounds.h - 0.3));
    const camFloor = this.interior ? this.py + 0.3
      : this.waterDepthNow > 0.55 ? this.L.waterY - this.waterDepthNow + 0.45     // под водой — до дна
      : 0.3;
    pos.y = Math.max(pos.y, camFloor);
    return pos;
  }
  async startSpectate(id:number):Promise<boolean> {
    const net=this.net, remote=this.remotes.get(id), peer=net?.players.get(id);
    if (!this.online || !net?.sessionReady || !net.gameAdmin || id===net.id || !remote || !peer || this.spectateStarting || this.spectateId!=null ||
        this.interior || this.inVeh || this.rideRemote || this.rideOn || this.state.health<=0 || remote.ikey || !peer.st || performance.now()-peer.stT>5000) {
      this.toast('Наблюдение доступно пешком за игроком онлайн на улице'); return false;
    }
    // A pre-existing WebRTC connection is peer-to-peer and cannot be muted by
    // the relay. Keep automatic listening disabled during authorization too.
    this.spectateStarting=true; this.spectatePendingNet=net;
    const attempt=++this.spectateAttempt;
    this.voice.stop();
    let ok=false;
    try { ok=await net.beginGameAdminWatch(id); } catch { /* fail closed */ }
    // stopSpectate has already released this attempt. Do not cancel a newer
    // request which might have started on the same network client meanwhile.
    if (attempt!==this.spectateAttempt) return false;
    this.spectateStarting=false; this.spectatePendingNet=null;
    const current=this.remotes.get(id), latest=net.players.get(id);
    if (!ok || this.disposed || this.net!==net || !this.online || !net.sessionReady || this.interior || this.inVeh || this.rideRemote || this.rideOn ||
        this.state.health<=0 || !current || current.ikey || !latest?.st || performance.now()-latest.stT>5000) {
      net.endGameAdminWatch();
      if (!this.disposed) this.toast('Не удалось начать наблюдение: проверьте соединение и положение игроков');
      return false;
    }
    this.spectateId=id; this.input.releaseAll(); this.closePanel();
    this.toast(`👁 Наблюдение за ${net.displayName(id)} · ваш персонаж остаётся на месте`);
    return true;
  }
  stopSpectate(notify=true) {
    const active=this.spectateId!=null, pending=this.spectatePendingNet;
    if (!active && !this.spectateStarting) return;
    this.spectateAttempt++; this.spectateStarting=false; this.spectatePendingNet=null; this.spectateId=null;
    if (pending) pending.endGameAdminWatch();
    if (active && this.net!==pending) this.net?.endGameAdminWatch();
    this.input?.releaseAll();
    if (active) {
      this.player.root.visible=true;
      this.camera.position.set(this.px-Math.sin(this.camYaw)*5,this.py+3,this.pz-Math.cos(this.camYaw)*5);
    }
    if (notify) this.toast('Наблюдение завершено');
  }
  private updateCamera(dt: number) {
    if (this.spectateId!=null) {
      const r=this.remotes.get(this.spectateId), peer=this.net?.players.get(this.spectateId);
      if (!this.net?.gameAdmin || !this.net.renewGameAdminWatch(this.spectateId) || !r || !peer || r.ikey || !peer.st || performance.now()-peer.stT>5000 || this.state.health<=0) {
        this.stopSpectate();
      } else {
        this.player.root.visible=false;
        const target=new THREE.Vector3(r.x,r.y+1.25,r.z), d=6;
        this.camera.position.set(r.x-Math.sin(r.a)*d,r.y+3.3,r.z-Math.cos(r.a)*d);
        this.camera.lookAt(target); this.followSky(dt); return;
      }
    }
    if (this.viewOffsetOn && this.panel?.type !== 'editor') { this.camera.clearViewOffset(); this.viewOffsetOn = false; }
    if (this.firstPerson && this.fishT < 0 && !this.inVeh && !this.rideRemote && !this.rideOn && !this.camMode && this.panel?.type !== 'editor') {
      const px = this.px, py = this.py, pz = this.pz, yaw = this.camYaw;
      const eyeY = (this.crouch ? 1.06 : 1.62) + this.dip;
      const pitch = clamp(this.camPitch * 0.9, -0.8, 0.9);
      const cp = Math.cos(pitch);
      const dx = Math.sin(yaw) * cp, dz = Math.cos(yaw) * cp;
      this.camera.position.set(px + dx * 0.12, py + eyeY, pz + dz * 0.12);
      this.camera.lookAt(px + dx * 12, py + eyeY - Math.sin(pitch) * 12, pz + dz * 12);
      this.player.root.visible = false;
      if (Math.abs(this.camera.fov - 66) > 0.05) { this.camera.fov = 66; this.camera.updateProjectionMatrix(); }
      this.followSky(dt);
      return;
    }
    if (!this.firstPerson || this.fishT >= 0 || this.inVeh || this.rideRemote || this.rideOn) this.player.root.visible = true;
    if (this.camMode && !this.inVeh) {
      const head = new THREE.Vector3(this.px, this.py + 1.62, this.pz);
      if (this.camMode.mode === 'selfie') {
        const a = this.pa; const pitch = clamp(this.camPitch, -0.3, 0.6);
        this.camera.position.set(this.px + Math.sin(a) * 0.95 - Math.cos(a) * 0.2, this.py + 1.68 + pitch * 0.6, this.pz + Math.cos(a) * 0.95 + Math.sin(a) * 0.2);
        this.camera.lookAt(head.x, head.y - 0.05, head.z);
      } else {
        const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
        this.camera.position.set(head.x + Math.sin(this.camYaw) * 0.25, head.y, head.z + Math.cos(this.camYaw) * 0.25);
        this.camera.lookAt(head.x + Math.sin(this.camYaw) * cp * 10, head.y - sp * 10, head.z + Math.cos(this.camYaw) * cp * 10);
      }
      if (Math.abs(this.camera.fov - 60) > 0.05) { this.camera.fov = 60; this.camera.updateProjectionMatrix(); }
      this.followSky(dt); return;
    }
    if (this.panel?.type === 'clothes' || this.panel?.type === 'barber') {
      this.player.root.rotation.set(0, this.pa + this.lookOrbit, 0);
      const a = this.pa + this.lookOrbit + Math.PI;
      const d = 2.4;
      this.camera.position.set(this.px + Math.sin(a) * d, this.py + 1.3, this.pz + Math.cos(a) * d);
      this.camera.lookAt(this.px, this.py + 1.1, this.pz);
      if (Math.abs(this.camera.fov - 45) > 0.05) { this.camera.fov = 45; this.camera.updateProjectionMatrix(); }
      this.followSky(dt);
      return;
    }
    if (this.panel?.type === 'editor') {
      const a = this.pa + this.editorYaw;
      const wide = window.innerWidth > window.innerHeight;
      const t = new THREE.Vector3(this.px, this.py + (wide ? 1.0 : 0.95), this.pz);
      this.camera.position.set(this.px + Math.sin(a) * 2.7, this.py + 1.2, this.pz + Math.cos(a) * 2.7);
      this.camera.lookAt(t);
      // панель редактора занимает правую полосу (или низ экрана на телефоне) —
      // сдвигаем кадр так, чтобы персонаж оставался в свободной части экрана
      const size = this.renderer.getSize(new THREE.Vector2());
      const W = size.x || window.innerWidth, H = size.y || window.innerHeight;
      if (wide) {
        const panelW = Math.min(400, W * 0.46) + 16;
        this.camera.setViewOffset(W, H, panelW * 0.5, 0, W, H);
      } else {
        const panelH = H * 0.56;
        this.camera.setViewOffset(W, H, W * 0.06, panelH * 0.62, W, H);
      }
      this.viewOffsetOn = true;
      this.followSky(dt);
      this.player.root.position.set(this.px, this.py, this.pz); this.player.root.rotation.set(0, this.pa, 0); this.player.pose('idle', performance.now() / 1000);
      return;
    }
    const target = this.camTarget();
    const ride=this.inVeh ?? this.rideVeh();
    if (ride?.isRide) {
      if (!this.stableRideCamera || this.stableRideCamera.vehicle!==ride) this.stableRideCamera={vehicle:ride,y:target.y};
      const diff=target.y-this.stableRideCamera.y;
      this.stableRideCamera.y+=Math.sign(diff)*Math.max(0,Math.abs(diff)-.035)*(1-Math.exp(-dt*3));
      target.y=this.stableRideCamera.y;
    } else this.stableRideCamera=null;
    const pos = this.desiredCam(target,dt);
    const k = this.interior ? 1 : Math.min(1, dt * 12);
    this.camera.position.lerp(pos, k);
    this.camera.lookAt(target);
    const fov = 65 - (WEAPONS[this.weapon]?.zoom ?? 18) * (this.combat?.aimF ?? 0);
    if (Math.abs(this.camera.fov - fov) > 0.05) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    const sh = this.combat?.shake ?? 0;
    if (sh > 0 && !ride?.isRide) { this.camera.rotation.x += (Math.random() - 0.5) * sh * 0.08; this.camera.rotation.y += (Math.random() - 0.5) * sh * 0.08; }
    this.followSky(dt);
    if (this.dizzyT > 0 && !ride?.isRide) { const a = Math.min(1, this.dizzyT / 5) * (this.drugT > 0 ? 0.2 : 0.06); this.camera.rotation.z += Math.sin(performance.now() / 600) * a; this.camera.rotateY(Math.sin(performance.now() / 900) * a * 0.5); }
  }
  /** камера под водой: сине-зелёная муть и короткая видимость (видно дно, рыбу, сваи) */
  private updateUnderwater() {
    const L = this.L; if (!L) return;
    const c = this.camera.position;
    const d = this.waterDepthAt(c.x, c.z);
    const under = d > 0.3 && c.y < L.waterY - 0.02;
    const fog = this.scene.fog as THREE.Fog | null;
    if (under && fog) {
      if (!this.fogSaved) this.fogSaved = { color: fog.color.getHex(), near: fog.near, far: fog.far };
      // держим муть каждый кадр: смена суток тоже перекрашивает туман
      fog.color.setHex(0x0d4a55); fog.near = 2; fog.far = Math.min(this.fogSaved.far, 55);
    } else if (this.fogSaved) {
      if (fog) { fog.color.setHex(this.fogSaved.color); fog.near = this.fogSaved.near; fog.far = this.fogSaved.far; }
      this.fogSaved = null;
    }
    this.underWater = under;
    if (under !== this.underWaterShown) {
      this.underWaterShown = under;
      if (under) this.toast('🌊 Вы под водой — видно дно и водоросли');
    }
  }
  private followSky(dt: number) {
    const c = this.camera.position, far = this.camera.far;
    if (this.sky) this.sky.position.copy(c);
    if (this.stars) { this.stars.position.copy(c); this.stars.scale.setScalar((far * 0.92) / 90); }
    if (this.clouds) { this.clouds.position.copy(c); this.clouds.scale.setScalar(far * 0.9); this.clouds.rotation.y += dt * 0.004; }
  }
  private updateIntro(dt: number) {
    const it = this.intro!; it.t += dt;
    const u = Math.min(1, it.t / it.dur);
    const target = this.camTarget(); const end = this.desiredCam(target);
    const e = u * u * (3 - 2 * u);
    const ang = 0.8 + e * 2.2;
    const start = new THREE.Vector3(CITY_SIZE / 2 + Math.cos(ang) * 520 * (1 - e), 260 * (1 - e) + 4, CITY_SIZE / 2 + Math.sin(ang) * 520 * (1 - e));
    const mid = new THREE.Vector3(target.x + 40, 60, target.z + 40);
    const p = u < 0.7 ? start.lerp(mid, Math.pow(u / 0.7, 2)) : mid.lerp(end, (u - 0.7) / 0.3);
    this.camera.position.copy(p);
    const look = new THREE.Vector3(CITY_SIZE / 2, 0, CITY_SIZE / 2).lerp(target, Math.min(1, e * 1.4));
    this.camera.lookAt(look);
    this.followSky(dt);
    this.player.root.position.set(this.px, this.py, this.pz); this.player.root.rotation.y = this.pa; this.player.pose('idle', it.t);
    if (!this.interior) this.updateChunks();
    if (u >= 1) this.endIntro();
  }
  skipIntro() { if (this.intro) this.endIntro(); }
  private endIntro() {
    this.intro = null; this.camYaw = this.pa; this.cb.onIntroEnd(); this.sound.ensure();
    const world = this.state;
    if (!this.onlineRequired && !world.customized && !world.location) setTimeout(() => {
      if (!this.disposed && !this.online && this.state === world && !this.panel) this.openEditor(true);
    }, 200);
  }
  // ================= HUD =================
  private emitHud(dt: number) {
    this.hudT += dt; if (this.hudT < 0.12) return;
    const sm = this.state.money;
    if (this.lastMoney >= 0 && sm > this.lastMoney + 0.5) { this.gainAmt += sm - this.lastMoney; this.gainT = 2.6; }
    this.lastMoney = sm; this.gainT -= this.hudT; if (this.gainT <= 0) this.gainAmt = 0;
    this.hudT = 0;
    const s = this.state; const h = Math.floor(s.gameTime / 60), m = Math.floor(s.gameTime % 60);
    const v = this.inVeh;
    const manual = this.settings.transmission === 'manual';
    const gear = !v ? '' : v.isHeli ? '' : v.speed < -0.3 ? 'R' : manual ? (v.gear === 0 ? 'N' : String(v.gear)) : v.autoMode === 'N' ? 'N' : 'D' + v.gear;
    this.cb.onHud({
      money: s.money, health: s.health, food: s.food, water: s.water, energy: s.energy, wanted: s.wanted,
      time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, night: this.isNight(),
      vehicle: v ? {
        name: v.spec.name, kmh: Math.round(Math.abs(v.speed) * 3.6), gear, rpm: v.rpm, fuel: v.fuel, autopilot: this.autopilot, heli: v.isHeli, alt: Math.round(v.y),
        moto: v.canStunt, lights: v.model.lightsOn, canAuto: !!v.spec.autopilot, manual, passenger: this.passenger,
        belt: this.seatbelt, beltAvailable: !v.isHeli && !v.isScooter && !v.isRide, canHydro: v.canHydro, hydro: Math.round(v.hydroTarget * 100), hydroMax: v.hydroTarget >= 1,
        cruise: this.cruise, diag: {
          flat: v.model.flatTires(), missing: v.model.missingWheels(), glass: v.model.glassLeft(), glassMax: v.model.glassPanes.length,
          parts: v.model.parts.filter((p) => !p.attached).length, cond: Math.round(v.condition * 100),
        },
      } : null,
      chase: (() => {
        const cops = this.vehicles.filter((cv) => cv.role === 'police' && cv.sirens && !this.interior);
        if (!cops.length) return null;
        let best = Infinity;
        for (const cv of cops) best = Math.min(best, Math.hypot(cv.x - this.px, cv.z - this.pz));
        return best < 120 ? { n: cops.length, dist: Math.round(best) } : null;
      })(),
      prompt: this.prompt ? ((this.prompt.r || this.prompt.l) && !this.prompt.directR ? 'E — выбрать действие' : this.prompt.text) : null, promptKeys: this.prompt ? ((this.prompt.r || this.prompt.l) && !this.prompt.directR ? ['E'] : this.prompt.keys) : [], promptHold: !!this.prompt?.hold, location: this.locationName(), job: this.jobText(), taxi: this.taxiText(), inside: !!this.interior,
      weapon: this.weapon, ammo: this.combat.reserve, lying: this.lying, fps: this.fps, intro: !!this.intro, cutscene: !!this.courierScene, carrying: this.carrying, carryingScooter: !!this.carriedScooter, destination: !!this.destination,
      online: this.online && this.net ? { status: this.net.status === 'online' && !this.net.sessionReady ? 'reconnecting' : this.net.status, players: this.net.players.size, id: this.net.id, nick: s.nick ?? '' } : null,
      gun: this.combat.armed ? { mag: this.combat.mag, reserve: this.combat.reserve, aiming: this.combat.aiming, spread: this.combat.spread, reloading: this.combat.reloadT > 0, name: WEAPONS[this.weapon]?.name ?? '', ammoName: AMMO_NAMES[WEAPONS[this.weapon]?.ammo ?? 'p'], driveBy: this.combat.driveBy } : null,
      camera: this.camMode ? { ...this.camMode } : null, flash: this.flashT,
      quest: this.questText(), rental: this.rental ? { min: this.rental.minutes, cost: this.rental.paid } : null, trip: this.drugT > 0 ? Math.min(1, this.drugT / 6) : 0,
      emote: this.emote ? EMOTES.find((e) => e.id === this.emote!.id)?.name ?? null : null,
      hotbar: this.ownedWeapons().map((id) => ({ id, name: id === 'fists' ? 'Кулаки' : WEAPONS[id].name, key: WEAPON_ORDER.indexOf(id) + 1 })), tradeInvite: this.tradeInvite ? this.tradeInvite.name : null,
      gain: Math.round(this.gainAmt), cover: this.coverOn && !this.inVeh, stunt: this.inVeh?.canStunt && Math.abs(this.inVeh.wheelie) > 0.08 ? { angle: this.inVeh.wheelie, t: this.inVeh.stuntT, kind: this.inVeh.wheelie > 0 ? 'Вилли' : 'Стоппи' } : null, crouch: this.crouch && !this.inVeh, editor: this.panel?.type === 'editor',
      hitMarker: this.combat.hitMarker > 0, hurt: this.combat.hurt, blocking: this.combat.blocking, riding: !!this.rideRemote,
      weather: this.weather.mode,
      nav: (() => {
        if (!this.destination) return null;
        const w = this.playerWorldPos();
        const dist = Math.hypot(this.destination.x - w.x, this.destination.z - w.z);
        const spd = Math.max(6, Math.abs(this.inVeh?.speed ?? 0) * 3.6);
        return { dist: Math.round(dist), eta: Math.max(1, Math.round((dist / (spd / 3.6)) / 6) / 10), min: Math.round((this.nav?.t ?? 0) / 60), done: Math.round(this.nav?.dist ?? 0) };
      })(),
      drift: this.inVeh ? Math.round(this.inVeh.driftScore) : 0, driftAssist: this.driftAssist, firstPerson: this.firstPerson && !this.inVeh && !this.rideRemote && !this.rideOn,
      chat: this.online && this.net ? this.net.chat.filter((c) => Date.now() - c.t < 15000).slice(-5).map((c) => ({ name: c.name, text: c.text, color: c.color })) : [],
    });
  }
  private jobText() {
    const j = this.job;
    if (!j) { const o = this.courierActiveOrder(); if (!o) return null; const b = this.L.buildings[o.stage === 'pickup' ? o.from : o.to]; return `Курьер: ${o.stage === 'pickup' ? 'заберите заказ у продавца' : `подъезд, квартира ${o.unit + 1}`} · ${b?.name ?? 'адрес'} ($${o.pay})`; }
    if (j.type === 'factory') return `Завод: рейс ${j.trips + 1}/6 — ${j.stage === 'pickup' ? 'возьмите деталь на складе' : 'загрузите фуру №' + (j.truck + 1)}`;
    if (j.type === 'combine') return `Комбайн: заработано $${j.earned}`;
    if (j.type === 'farm') return `Ферма «Зорька»: ${j.stage === 'pickup' ? 'возьмите корм у стогов' : j.stage === 'feed' ? `насыпьте корм в кормушку №${j.trough + 1}` : j.stage === 'eggs' ? 'соберите яйца в курятнике' : 'сдайте яйца в ящик'} · циклов ${j.cycles}`;
    if (j.type === 'doctor') {
      const st = !j.cust ? 'ожидание пациента' : j.phase === 'idle' ? 'осмотрите пациента (E)' : j.phase === 'pick' ? `нужен «${MEDS[j.need].name}» (${Math.ceil(j.timer)} с)` : 'введите препарат (E у кушетки)';
      return `Врач: ${j.served}/5 · ${st}`;
    }
    if (j.type === 'truck') return j.stage === 'toTruck' ? 'Дальнобойщик: сядьте в фуру на площадке терминала' : j.stage === 'drive' ? `Дальнобойщик: «${j.order.cargo}» → ${j.order.name} ($${j.order.pay})` : 'Дальнобойщик: верните фуру на терминал (+$120)';
    return `Смена в магазине: ${j.served}/5`;
  }
  private taxiText() { const t = this.taxi; if (!t) return null; return t.stage === 'coming' ? 'Такси едет к вам' : t.stage === 'waiting' ? 'Такси ждёт' : t.stage === 'riding' ? `В пути · ${(t.dist / 1000).toFixed(1)} км` : t.stage === 'arrived' ? 'Такси прибыло' : null; }
  locationName() {
    if (this.online) return '🌐 Онлайн · ' + this.locationNameOffline();
    return this.locationNameOffline();
  }
  locationNameOffline() {
    if (this.interior && this.state.location) { const b = this.L.buildings[this.state.location.b]; return b.kind === 'apartment' ? (this.state.location.unit !== undefined ? `Квартира ${this.state.location.unit + 1}` : 'Подъезд') + ' · ' + b.name : b.name; }
    const p = this.playerWorldPos();
    for (const v of this.L.villages) if (Math.hypot(v.cx - p.x, v.cz - p.z) < 170) return 'Деревня ' + v.name;
    const I = this.L.industrial; if (p.x > I.x0 - 20 && p.x < I.x1 && p.z > I.z0 && p.z < I.z1) return 'Промзона';
    const B = this.L.beach; if (p.x > B.x0 - 40 && p.x < B.x1 + 10 && p.z > B.z0 && p.z < B.z1) return 'Городской пляж';
    const F = this.L.farm; if (p.x > F.x0 - 20 && p.x < 1720 && p.z > F.z0 - 20 && p.z < 1320) return 'Поля «Нива»';
    if (p.x > 0 && p.x < CITY_SIZE && p.z > 0 && p.z < CITY_SIZE) { const c = CITY_SIZE / 2; const d = Math.max(Math.abs(p.x - c), Math.abs(p.z - c)); return d < 200 ? 'Лос-Город · Деловой центр' : (p.z < c ? 'Лос-Город · Северный район' : 'Лос-Город · Южный район'); }
    return 'Пригород';
  }
  // ================= СОХРАНЕНИЕ =================
  /** Helpers with their own atomic localStorage writes must obey the same
   * isolation as save(), including the world waiting for online login. */
  private canWriteSoloProgress(): boolean {
    return !this.disposed && !this.initializing && !this.online && !this.onlineRequired && !this.offlineWalk && !this.economyLabPaused && !this.bankSync;
  }
  save(): boolean {
    return !this.disposed && this.persistState();
  }
  /** requireAccountQueue is only for a transaction which must be queued in
   * online mode; the normal return value remains the local-storage result. */
  private persistState(requireAccountQueue = false): boolean {
    if (this.initializing || this.offlineWalk || this.economyLabPaused || this.bankSync || !this.state || (this.onlineRequired && !this.online)) return false;
    const s = this.state;
    this.syncCourierVisual();
    if (!this.interior) { const p = this.playerWorldPos(); s.pos = { x: p.x, z: p.z, a: p.a }; }
    for (const v of this.vehicles) if (v.owned) {
      if (v === this.carriedScooter) {
        // If the game closes while carrying, restore it on the floor in the
        // same room (or at the player's outdoor position), never in two places.
        if (this.interior && s.location) v.owned.scooterIndoor = {location:{...s.location}, x:this.px, z:this.pz, a:this.pa, y:this.py};
        else { delete v.owned.scooterIndoor; v.owned.pos = {x:this.px,z:this.pz,a:this.pa,y:this.py}; }
      } else if (!validScooterIndoor(v.owned.scooterIndoor)) {
        v.owned.pos = { x: v.x, z: v.z, a: v.heading, ...(Number.isFinite(v.y) && v.y>=-100 && v.y<=1000 ? {y:v.y} : {}) };
      }
      v.owned.condition = v.condition; v.owned.fuel = v.fuel; v.owned.mileage = Math.round(v.mileage); v.owned.missing = v.model.missingParts();
    }
    // A courier transaction is rolled back if it cannot be queued. Queue it
    // before writing the online mirror, so a failure cannot leave that mirror
    // advertising a payout or order change which was never sent. Once queued,
    // the mirror is only best effort; server acknowledgement still comes later.
    const queueFirst = this.online && requireAccountQueue;
    if (queueFirst && this.net?.saveAccount(s) !== true) return false;
    const saved = saveState(s, this.online, s.nick);
    if (this.online && !queueFirst) this.net?.saveAccount(s);
    if (!this.online && !saved && Date.now() - (this.localSaveWarningAt || 0) >= 30_000) {
      this.localSaveWarningAt = Date.now();
      this.toast('Не удалось сохранить одиночную игру. Проверьте доступ и место в хранилище браузера.');
    }
    // Ordinary save() continues to report the local write result.
    return queueFirst ? true : saved;
  }
  private economyJournalLab(): EconomyJournal | null {
    try { return this.net ? new EconomyJournal(localStorage,this.net.url,this.net.nick) : null; } catch { return null; }
  }
  /** Used on the same authenticated account to resume, never as proof of success. */
  pendingEconomyRecoveryLab() { return this.economyJournalLab()?.read() ?? {ok:false as const,error:'storage_error'}; }
  /** LAB ONLY: flush the current world to the normal save queue, then freeze.
   * This does not send any economy request or enable a server capability.
   * All asynchronous sources still need auditing before live use. */
  prepareEconomySyncLab(): boolean {
    if (this.economyLabPaused || !this.online || !this.net?.ready || !this.state || this.inVeh || this.rideRemote || this.rideOn || this.job || this.taxi || this.service || this.carrying) return false;
    const journal = this.economyJournalLab();
    const pending = journal?.read();
    if (!pending?.ok || pending.request) return false;
    this.closePanel();
    this.save();
    try { this.economyLabBase = JSON.stringify(this.state); } catch { this.economyLabBase = null; return false; }
    this.economyLabPaused = true;
    this.input?.releaseAll(); if (this.input) this.input.enabled = false;
    return true;
  }
  /** Only after the save was acknowledged, with no local mutation meanwhile. */
  beginEconomySyncLab(requestId: string, action: string, payload: unknown): EconomyRequest | null {
    if (!this.economyLabPaused || this.economyLabBarrier.blocked || !this.net?.ready || !this.net.accountSaved || this.net.accountRevision === null) return null;
    try { if (JSON.stringify(this.state) !== this.economyLabBase) return null; } catch { return null; }
    const request={requestId,action,payload,revision:this.net.accountRevision};
    // Write before the caller can send. If storage fails, do not start.
    const journal=this.economyJournalLab();
    if (!journal?.write(request)) return null;
    return this.economyLabBarrier.begin(request,true,this.state) ? this.economyLabBarrier.retry() : null;
  }
  /** LAB ONLY: resume a journalled request after authentication and a fresh
   * server snapshot. The journal is not a receipt; caller must ask the server
   * to recover the exact request. Do not send a new normal save first. */
  resumeEconomyRecoveryLab(): EconomyRequest | null {
    if (this.economyLabPaused || !this.online || !this.net?.ready || !this.net.accountSaved || this.net.accountRevision===null || !this.state || this.inVeh || this.rideRemote || this.rideOn || this.job || this.taxi || this.service || this.carrying) return null;
    const journal=this.economyJournalLab()?.read();
    if (!journal?.ok || !journal.request || this.net.accountRevision<journal.request.revision) return null;
    try {
      const base=JSON.stringify(this.state);
      this.closePanel();
      if (!this.economyLabBarrier.begin(journal.request,true,this.state)) return null;
      this.economyLabBase=base; this.economyLabPaused=true;
      if (this.input) { this.input.enabled=false; this.input.releaseAll(); }
      return this.economyLabBarrier.retry();
    } catch { return null; }
  }
  /** Lab only: apply an authoritative recovery result. Fail closed on any
   * unexpected mutation; never use a stale operation receipt as a snapshot. */
  installEconomyRecoveryLab(receipt: EconomyRecovery): {ok:boolean;error?:string} {
    if (!this.economyLabPaused || this.economyLabInstalledId || !this.net?.ready) return {ok:false,error:'not_ready'};
    const request=this.economyLabBarrier.retry(), journal=this.economyJournalLab()?.read();
    const baseRevision=this.net.accountRevision;
    if (!request || !journal?.ok || !journal.request || JSON.stringify(journal.request)!==JSON.stringify(request) || baseRevision===null || baseRevision<request.revision) return {ok:false,error:'not_ready'};
    const accepted=this.economyLabBarrier.acceptRecovery(receipt,this.state);
    if (!accepted.ok) return accepted;
    if (accepted.revision<baseRevision) return {ok:false,error:'newer_snapshot_required'};
    // Refuse states that require migration (which could silently alter assets).
    const candidate=accepted.state as GameState;
    try {
      const canonical=(v: unknown): string => {
        if (Array.isArray(v)) return '['+v.map(canonical).join(',')+']';
        if (v && typeof v==='object') return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical((v as Record<string,unknown>)[k])).join(',')+'}';
        return JSON.stringify(v);
      };
      if (!candidate || !Array.isArray(candidate.vehicles) || !Array.isArray(candidate.kiosks) || !Array.isArray(candidate.properties) || !candidate.inventory || !candidate.pos || !candidate.look || !Number.isSafeInteger(candidate.money) || candidate.money<0 || candidate.money>2147483647) return {ok:false,error:'invalid_state'};
      const migrated=migrate(JSON.parse(JSON.stringify(candidate)) as Partial<GameState>);
      if (!migrated || canonical(candidate)!==canonical(migrated)) return {ok:false,error:'state_requires_migration'};
      const expected=JSON.stringify(candidate);
      this.swapState(candidate,true,true);
      if (JSON.stringify(this.state)!==expected) return {ok:false,error:'world_changed_snapshot'};
      if (!this.net.adoptEconomyRevisionLab(baseRevision,accepted.revision)) return {ok:false,error:'revision_changed'};
      this.net.setMoney(candidate.money);
      if (!this.economyLabBarrier.installed(request.requestId,this.state,accepted.revision)) return {ok:false,error:'install_conflict'};
      this.economyLabInstalledId=request.requestId;
      return this.finishEconomyRecoveryLab() ? {ok:true} : {ok:false,error:'storage_error'};
    } catch { return {ok:false,error:'install_failed'}; }
    finally { if (this.economyLabPaused && this.input) { this.input.enabled=false; this.input.releaseAll(); } }
  }
  /** Retry only journal cleanup if its first removal failed; no repeat operation. */
  finishEconomyRecoveryLab(): boolean {
    if (!this.economyLabPaused || !this.economyLabInstalledId) return false;
    if (!this.economyJournalLab()?.clear(this.economyLabInstalledId)) return false;
    this.economyLabInstalledId=null; this.economyLabPaused=false; this.economyLabBase=null;
    if (this.input) { this.input.enabled=true; this.input.releaseAll(); }
    return true;
  }
  notifyEconomyRevisionLab(revision: number): boolean { return this.economyLabBarrier.notifyRevision(revision); }
  /** Safe only before a request has been started. Once started, recovery must
   * determine the server outcome; this hook intentionally cannot unfreeze it. */
  cancelEconomySyncPreparationLab(): boolean {
    if (!this.economyLabPaused || this.economyLabBarrier.blocked) return false;
    const journal=this.economyJournalLab()?.read();
    if (!journal?.ok || journal.request) return false;
    this.economyLabPaused = false; this.economyLabBase = null;
    if (this.input) { this.input.enabled = true; this.input.releaseAll(); }
    return true;
  }
  getState() { return this.state; }
  ownedVehicleNear(uidv: string) { return this.vehicles.find((v) => v.owned?.uid === uidv) ?? null; }
  carValueOf(o: OwnedVehicle) { return carValue(o.type, o.year, o.mileage, o.condition); }
  tuningCost(a: Tuning, b: Tuning) {
    let c = 0;
    if ((a.paint ?? '') !== (b.paint ?? '')) c += TUNE_PRICES.paint;
    if (a.tint !== b.tint) c += TUNE_PRICES.tint;
    if (b.turbo > a.turbo) c += TUNE_PRICES.turbo * (b.turbo - a.turbo);
    if (b.engine > a.engine) c += TUNE_PRICES.engine * (b.engine - a.engine);
    if (a.rims !== b.rims) c += TUNE_PRICES.rims;
    if (a.spoiler !== b.spoiler) c += TUNE_PRICES.spoiler;
    if (a.clearance !== b.clearance) c += TUNE_PRICES.clearance;
    if (a.chrome !== b.chrome) c += TUNE_PRICES.chrome;
    if (a.neon !== b.neon && b.neon) c += TUNE_PRICES.neon;
    if (a.lights !== b.lights) c += TUNE_PRICES.lights;
    if (!a.rainbow && b.rainbow) c += 12000;
    if (!a.subwoofer && b.subwoofer) c += TUNE_PRICES.subwoofer;
    if (a.kit !== b.kit && b.kit) c += TUNE_CATALOG.find(item => item.patch.kit === b.kit)?.price ?? 0;
    return c;
  }
  private disposeGeometries(root: THREE.Object3D) {
    // Instanced rooftop labels can share one geometry across several chunks.
    const disposedGeometry = new Set<THREE.BufferGeometry>();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry && !Object.values(T).includes(m.geometry as never) && !disposedGeometry.has(m.geometry)) {
        disposedGeometry.add(m.geometry); m.geometry.dispose();
      }
    });
  }
  dispose() {
    this.cancelCourierCutscene();
    if (this.disposed) return;
    this.disposed = true;
    this.pendingOnlineEditor = null;
    window.removeEventListener('pagehide', this.saveWhenBackgrounded);
    document.removeEventListener('visibilitychange', this.saveWhenHidden);
    this.voice.stop();
    cancelAnimationFrame(this.raf);
    this.net?.close(); this.net = null;
    for(const visual of this.campVisuals.values())disposeCamp(visual.group);this.campVisuals.clear();
    for(const light of this.remoteFlashlights.values()){light.removeFromParent();light.target.removeFromParent();light.dispose();}this.remoteFlashlights.clear();
    if(this.flashlightLight){this.flashlightLight.removeFromParent();this.flashlightLight.target.removeFromParent();this.flashlightLight.dispose();this.flashlightLight=null;}
    // Failed/aborted initialization never writes. Online state is saved only
    // through the live queue, not as an unacknowledged final local snapshot.
    if (this.readyForDisposeSave && !this.online) try { this.persistState(); } catch { /* */ }
    this.input?.dispose(); this.sound.dispose(); this.radio.dispose(); this.remoteRadios.clear(); setSoundCloudMobile(false); this.resizeObs?.();
    this.interior?.dispose();
    this.disposeGeometries(this.scene);
    disposeTextures();
    this.renderer?.dispose(); this.renderer?.forceContextLoss?.();
    this.renderer?.domElement.remove();
  }
}
