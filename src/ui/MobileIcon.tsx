import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Backpack, Bike, Bot, CircleHelp, CircleParking,
  Compass, Crosshair, DoorOpen, Ellipsis, Expand, Footprints, Gauge, Hand, IdCard, Joystick,
  Lightbulb, Map, Megaphone, Menu, MessageCircle, Mic, MicOff, Monitor, Music, Radio,
  RotateCw, ScrollText, Settings, Shield, Smartphone, Ticket, TriangleAlert, Video, Wrench, X,
  Grid2x2, Waves, Plus, Minus, BriefcaseBusiness, Wallet, Lock, ChevronsUp, ChevronsDown,
  PersonStanding, CarFront, ZoomIn, ZoomOut, Navigation, MoveUp, MoveDown, ShipWheel,
} from 'lucide-react';

// Small, white line pictograms rather than platform-dependent coloured emoji.
// The accessible action name belongs to the surrounding button.
const icons = {
  left: ArrowLeft, right: ArrowRight, up: ArrowUp, down: ArrowDown,
  phone: Smartphone, chat: MessageCircle, menu: Menu, close: X,
  mic: Mic, micOff: MicOff, inventory: Backpack, map: Map, passport: IdCard,
  quest: ScrollText, promo: Ticket, music: Music, help: CircleHelp, settings: Settings,
  emotes: PersonStanding, dance: Music, camera: Video, moveJoy: Joystick, movePad: Grid2x2,
  fullscreen: Expand, desktop: Monitor, belt: Lock, radio: Radio, drift: CarFront,
  cruise: Gauge, hydro: ChevronsUp, hydroUp: ChevronsUp, hydroDown: ChevronsDown,
  handbrake: CircleParking, lights: Lightbulb, horn: Megaphone, hazard: TriangleAlert,
  gearUp: Plus, gearDown: Minus, wheelie: Bike, autopilot: Bot, exit: DoorOpen,
  walk: Footprints, interact: Hand, work: BriefcaseBusiness, rob: Wallet,
  aim: Crosshair, reload: RotateCw, block: Shield,
  more: Ellipsis, steerL: ArrowLeft, steerR: ArrowRight,
  water: Waves, tools: Wrench, zoomIn: ZoomIn, zoomOut: ZoomOut, compass: Compass,
  locate: Navigation, rise: MoveUp, wheel: ShipWheel,
} as const;
export type MobileIconName = keyof typeof icons | 'jump' | 'run' | 'crouch' | 'weapon' | 'punch' | 'fire' | 'gas' | 'brake';

export function MobileIcon({ name }: { name: MobileIconName }) {
  const Icon = name in icons ? icons[name as keyof typeof icons] : null;
  if (Icon) return <Icon className="mui-icon" size={24} strokeWidth={2.2} aria-hidden="true" />;
  const shape = name === 'jump' || name === 'run'
    ? <><circle cx="15.8" cy="3.3" r="2" /><path d="M13.9 6.2 10 8.7 6.8 8.2M13.9 6.2l2 4.1 3.1 1.4M13.8 6.4l-2.2 6.2-3 2.5-2.5 4.7M11.7 12.6l3.4 2.6 1.3 4.4" />{name === 'jump' && <path d="M3 21h18" />}</>
    : name === 'crouch'
      ? <><circle cx="15.5" cy="4" r="2" /><path d="M14 7 11 10l-3 1M14 7l2 4 3 1M11 10l-1 4 4 2 3 4M10 14l-4 1-1 5M3 21h17" /></>
      : name === 'weapon'
        ? <path d="M3 7h17v4h-7l-1.4 2H10l-1 6H5l1-7H3Z" />
    : name === 'punch'
      ? <path d="M4.5 12V8.3a1.6 1.6 0 0 1 3.2 0v2-4a1.6 1.6 0 0 1 3.2 0v3-4a1.6 1.6 0 0 1 3.2 0v4-2.4a1.6 1.6 0 0 1 3.2 0v5l1.5-1a1.8 1.8 0 0 1 2.5 2.5l-3.5 5A5 5 0 0 1 13.7 21H10a5.5 5.5 0 0 1-5.5-5.5Z" />
      : name === 'fire'
        ? <><path d="M4 16 15 5l4 4-11 11-4 .7Z" /><path d="m13 7 4 4M17 3l1-2M21 7l2-1M21 12l2 1" /></>
        : name === 'gas'
          ? <><rect x="7" y="8" width="10" height="13" rx="2" /><path d="M9 11h6M9 14h6M9 17h6M12 1v5m-2-3 2-2 2 2" /></>
          : <><rect x="6" y="9" width="12" height="11" rx="2" /><path d="M8 12h8M8 15h8M8 18h8M3 4h18M6 2v4m12-4v4" /></>;
  return <svg className="mui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shape}</svg>;
}
