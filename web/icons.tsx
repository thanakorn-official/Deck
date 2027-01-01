/** The pictures a button can have, by the name kept in the settings. Anything else is shown as it is: an emoji. */
import {
  AppWindow, ArrowLeft, ArrowRight, Bell, Bot, Calculator, Camera, Cast, ClipboardCheck, ClipboardList, Code, Copy, Folder, Gamepad2, Gauge, Globe, History, House, Keyboard, Layers,
  Lightbulb, Lock, Mail, MessageCircle, Mic, Monitor, MonitorSmartphone, Moon, Music, Notebook, Pause, Play, Plus, Power, Printer, RefreshCw, Rocket, RotateCw, Save, Scan, Scissors,
  Search, Settings, SkipBack, SkipForward, Smile, Star, Terminal, Undo2, Video, X, type Icon as Sign,
} from "@noah/ui/signs";
import { Moai } from "@noah/ui";
import { PROGRAMS } from "./programs";

function Discord({ size = 24 }: { size?: number | string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.370a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.211.375-.445.865-.608 1.250-1.845-.276-3.680-.276-5.487 0-.164-.393-.406-.874-.618-1.250a.077.077 0 0 0-.079-.037 19.736 19.736 0 0 0-4.885 1.515.070.070 0 0 0-.032.028C.533 9.046-.319 13.580.099 18.058a.082.082 0 0 0 .031.056c2.053 1.508 4.041 2.423 5.993 3.029a.078.078 0 0 0 .084-.028c.462-.630.873-1.295 1.226-1.994a.076.076 0 0 0-.042-.106c-.653-.248-1.274-.550-1.872-.892a.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.011c3.928 1.793 8.180 1.793 12.061 0a.074.074 0 0 1 .079.010c.120.099.246.198.373.292a.077.077 0 0 1-.007.128 12.299 12.299 0 0 1-1.873.891.077.077 0 0 0-.041.107c.360.698.772 1.363 1.225 1.993a.076.076 0 0 0 .084.029c1.961-.607 3.950-1.522 6.002-3.029a.077.077 0 0 0 .031-.055c.500-5.177-.838-9.674-3.549-13.660a.061.061 0 0 0-.031-.029zM8.020 15.331c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.211 0 2.176 1.095 2.157 2.419 0 1.333-.956 2.419-2.157 2.419zm7.975 0c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.211 0 2.176 1.095 2.157 2.419 0 1.333-.946 2.419-2.157 2.419z" /></svg>;
}

export const ICONS = {
  prev: SkipBack, play: Play, next: SkipForward, pause: Pause, music: Music, video: Video,
  code: Code, terminal: Terminal, globe: Globe, search: Search, mail: Mail, chat: MessageCircle, discord: Discord,
  folder: Folder, app: AppWindow, save: Save, printer: Printer, calculator: Calculator, gamepad: Gamepad2, bot: Bot,
  camera: Camera, desktop: Monitor, cast: Cast, keyboard: Keyboard, lock: Lock, power: Power, moon: Moon,
  light: Lightbulb, home: House, star: Star, rocket: Rocket,
  windows: Layers, settings: Settings, clipboard: ClipboardList, smile: Smile, scissors: Scissors, screens: MonitorSmartphone, mic: Mic, bell: Bell, gauge: Gauge,
  left: ArrowLeft, right: ArrowRight, close: X, plus: Plus, copy: Copy, paste: ClipboardCheck, undo: Undo2, redo: RotateCw, all: Scan, refresh: RefreshCw, history: History, notebook: Notebook,
} satisfies Record<string, Sign | typeof Discord>;
export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export const isIcon = (name: string): name is IconName => Object.prototype.hasOwnProperty.call(ICONS, name);

/** In place of a name from the list: what the program itself looks like. */
export const OWN = "own";
/** Where that comes from: a picture that the PC took out of the program, or the statue of one of NOAH's. */
export type Own = { logo: string } | { program: string };

export function Picture({ name, own, size = 28 }: { name: string; own?: Own | null | undefined; size?: number }) {
  if (name === OWN && own && "logo" in own) return <img className="logo" src={own.logo} width={size} height={size} alt="" draggable={false} />;
  const program = name === OWN && own && "program" in own ? PROGRAMS[own.program] : undefined;
  if (program) return <Moai of={program.statue} size={size} />;
  const Icon = isIcon(name) ? ICONS[name] : name === OWN ? ICONS.app : undefined;
  if (Icon) return <Icon size={size} aria-hidden="true" />;
  return <span aria-hidden="true" style={{ fontSize: size * 0.86, lineHeight: 1.15 }}>{name}</span>;
}
