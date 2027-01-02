/** What a tile can be told to show, for the phone and the window alike. */
import type { Kind, Lying } from "./tile";
import type { Language } from "./words";

export const PARTS = ["cpu", "gpu", "memory", "disk", "net"] as const;
export type Part = (typeof PARTS)[number];

/** A speaker or microphone that a tile belongs to. The name is for while it is unplugged. */
export interface Gadget { id: string; name: string }
interface Place<K extends Kind> { id: string; w: number; h: number; wide?: Lying; tall?: Lying; kind: K }
/** `B` is what else a button has: the phone never hears what it does. */
export type TileOf<B> =
  | (Place<"button"> & { label: string; icon: string } & B)
  /** With `at`, `HH:MM`, it rings every day at that time and counts nothing. */
  | (Place<"timer"> & { minutes: number; at?: string | undefined })
  | (Place<"note"> & { text: string })
  /** Without `of` it is about the one in use. */
  | (Place<"mic"> & { of?: Gadget | undefined })
  | (Place<"volume"> & { of?: Gadget | undefined })
  | (Place<"output"> & { of?: Gadget | undefined })
  | (Place<"input"> & { of?: Gadget | undefined })
  | (Place<"system"> & { parts: Part[] })
  | (Place<"battery"> & { of: string[] })
  | (Place<"usage"> & { of: string[] })
  | (Place<"programs"> & { of: string[] })
  | Place<Exclude<Kind, "button" | "timer" | "note" | "mic" | "volume" | "output" | "input" | "system" | "battery" | "usage" | "programs">>;
/** The columns and rows are those the user chose for screens that lie down and that stand up. */
export interface PageOf<B> { id: string; tiles: TileOf<B>[]; wide?: number; tall?: number; wideRows?: number; tallRows?: number }

export interface Limit { scope: string | null; minutes: number | null; usedPercent: number; resetsAt: number | null }
export interface Plan { id: string; name: string; limits: Limit[] }
const WORDS = { th: { quota: "โควตา", hours: "ชั่วโมง", days: "วัน" }, en: { quota: "Quota", hours: "hours", days: "days" } } as const;

export function limitName({ scope, minutes }: Limit, language: Language): string {
  const words = WORDS[language];
  const span = minutes === null ? words.quota : minutes % 1440 ? `${Math.round(minutes / 60)} ${words.hours}` : `${minutes / 1440} ${words.days}`;
  return scope ? `${scope} ${span}` : span;
}

/** How settings.rs keeps a limit; a plan alone is its id, and stands for its fullest limit. */
export const limitKey = (plan: Plan, limit: Limit): string => `${plan.id}/${limit.scope ?? ""}:${limit.minutes ?? ""}`;
/** Claude Code is Claude, GitHub Copilot CLI is Copilot. */
export const shortName = (plan: Plan): string => plan.name.replace(/^GitHub /, "").split(" ")[0] ?? plan.name;

export interface Used { key: string; plan: Plan; name: string; percent: number }
/** The rows of a tile, in the order NOAH lists the plans. Nothing chosen is every plan. */
export function used(plans: readonly Plan[], of: readonly string[], language: Language): Used[] {
  return plans.filter((plan) => plan.limits.length > 0).flatMap((plan) => {
    const rows: Used[] = [];
    // The fullest limit stops work first.
    if (of.length === 0 || of.includes(plan.id)) rows.push({ key: plan.id, plan, name: shortName(plan), percent: Math.max(...plan.limits.map((limit) => limit.usedPercent)) });
    for (const limit of plan.limits) if (of.includes(limitKey(plan, limit))) rows.push({ key: limitKey(plan, limit), plan, name: limitName(limit, language), percent: limit.usedPercent });
    return rows;
  });
}

export const THIS_PC = "pc";
export const EVERY_BATTERY = "*";
/** As the Battery program writes them down. */
export interface Device { id: string; name: string; kind: "laptop" | "phone" | "mouse" | "keyboard" | "headset" | "gamepad" | "other"; level: number; charging: boolean; away: boolean }

/** The batteries of a tile: this PC's own is known without the Battery program. */
export function batteries(own: { level: number; charging: boolean } | null, devices: readonly Device[], of: readonly string[], name: string): Device[] {
  const all = devices.filter((device) => device.kind !== "laptop");
  if (own) all.unshift({ id: THIS_PC, name, kind: "laptop", away: false, ...own });
  return of.includes(EVERY_BATTERY) ? all.filter((device) => !device.away) : all.filter((device) => of.includes(device.id));
}

/** A speaker or microphone of the PC. */
export interface Sounder { id: string; name: string; shape: "speaker" | "headphones" | "screen" | "mic"; current: boolean }
export interface Sounders { output: Sounder[]; input: Sounder[] }
export type Way = keyof Sounders;
/** Windows writes `what it is (what it belongs to)`, with a number in front when it met several of the same. Both may
    have brackets of their own: `Speaker (Desk) (Realtek(R) Audio)` is one that its owner called `Speaker (Desk)`. */
export function called(name: string): { title: string; from: string } {
  let open = name.endsWith(")") ? name.length - 1 : -1;
  for (let depth = 1; open > 0 && depth > 0;) {
    open--;
    if (name[open] === ")") depth++;
    if (name[open] === "(") depth--;
  }
  const title = name.slice(0, Math.max(0, open)).trim();
  const from = name.slice(open + 1, -1).replace(/^\d+- ?/, "").trim();
  return title && from && name[open - 1] === " " ? { title, from } : { title: name, from: "" };
}
/** Names that say what it is, which half of all devices share. */
const GENERIC = /^((internal |built-in )?(microphone|mic)( array)?|headset( microphone| earphone)?|head(phone|set)s?|earphones?|speakers?|line( in| out)?|digital (output|audio).*|(ชุด)?หูฟัง|ลำโพง|(ชุด)?ไมโครโฟน.*)$/i;
/** As short as it can be and still tell one from the others. */
export function shortly(name: string): string {
  const { title, from } = called(name);
  if (from && GENERIC.test(title)) return from;
  // What its owner wrote beside it says it best.
  const own = called(title);
  return own.from && GENERIC.test(own.title) ? own.from : title;
}
const ROW = 54;
/** Whether every device has room for a key that a finger can hit, so that none has to be looked for. */
export const allFit = (count: number, width: number, height: number): boolean => count > 0 && width >= 190 && count * ROW <= height;

/** How the volume says the name of its speaker: as a key that brings up the others, as words alone where a finger could
    not hit it, or not at all where there is no room. What the tile is for keeps the most of it. */
export function naming(width: number, height: number, lying: boolean): "key" | "words" | null {
  if (width < (lying ? 160 : 64)) return null;
  if (lying) return height >= 100 ? "key" : height >= 84 ? "words" : null;
  return height >= 190 ? "key" : height >= 150 ? "words" : null;
}

export interface Bands { columns: number; fits: number }
const NARROWEST = 104;
const HIGH = 33;
const LOW = 24;
/** How rows of figures share so many pixels: below each other, side by side, and only then lower than is pleasant.
    What does not fit even so is left out. */
export function bands(count: number, width: number, height: number): Bands {
  const most = Math.max(1, Math.min(3, Math.floor(width / NARROWEST)));
  for (const high of [HIGH, LOW]) {
    for (let columns = 1; columns <= most; columns++) {
      if (Math.ceil(count / columns) * high <= height) return { columns, fits: count };
    }
  }
  return { columns: most, fits: Math.max(1, Math.floor(height / LOW)) * most };
}

/** `unit` is how many pixels one measure of a statue gets. */
export interface Stands { columns: number; rows: number; unit: number; fits: number }
/** What the front of a ledge takes of a shelf, where the names are, with some air above the statues. */
const LEDGE = 42;
/** The widest and the highest statue there is. */
const WIDEST = 2.65;
const HIGHEST_ONE = 3.2;
/** How statues stand on shelves: as many of them as have room for their names, and then as large as they can be. */
export function stands(count: number, width: number, height: number): Stands {
  const highest = Math.max(1, Math.floor(height / 92));
  const most = Math.max(1, Math.floor(width / 76));
  let best: Stands = { columns: 1, rows: 1, unit: 0, fits: 0 };
  for (let columns = 1; columns <= Math.min(most, count); columns++) {
    const rows = Math.min(highest, Math.ceil(count / columns));
    const fits = Math.min(count, columns * rows);
    const unit = Math.min((width / columns - 8) / WIDEST, (height / rows - LEDGE) / HIGHEST_ONE, 48);
    if (fits > best.fits || (fits === best.fits && unit > best.unit)) best = { columns, rows, unit, fits };
  }
  return best;
}

/** A program of NOAH on this PC. */
export interface Program { id: string; running: boolean }
/** A notification of the PC. `logo` is the name of a picture the PC has. */
export interface Notice { id: number; app: string; logo: string | null; title: string; text: string; at: number }
/** A window on the PC. `logo` is the name of a picture the PC has. */
export interface Open { id: string; title: string; front: boolean; small: boolean; logo: string | null }
