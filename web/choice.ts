/** What a tile can be told to show, for the phone and the window alike. */
import type { Kind, Lying } from "./tile";
import type { Language } from "./words";

export const PARTS = ["cpu", "gpu", "memory", "disk", "net"] as const;
export type Part = (typeof PARTS)[number];

interface Place<K extends Kind> { id: string; w: number; h: number; wide?: Lying; tall?: Lying; kind: K }
/** `B` is what else a button has: the phone never hears what it does. */
export type TileOf<B> =
  | (Place<"button"> & { label: string; icon: string } & B)
  | (Place<"timer"> & { minutes: number })
  | (Place<"system"> & { parts: Part[] })
  | (Place<"battery"> & { of: string[] })
  | (Place<"usage"> & { of: string[] })
  | Place<Exclude<Kind, "button" | "timer" | "system" | "battery" | "usage">>;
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
export const shortName = (plan: Plan): string => plan.name.split(" ")[0] ?? plan.name;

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
/** Windows writes `what it is (what it belongs to)`, with a number in front when it met several of the same. */
export function called(name: string): { title: string; from: string } {
  const [, title, from] = /^(.+?) \((?:\d+- ?)?(.+)\)$/.exec(name) ?? [];
  return title && from ? { title, from } : { title: name, from: "" };
}
const ROW = 50;
const HEADING = 26;
/** Whether every device has room for a row that a finger can hit, so that none has to be looked for. */
export const allFit = (count: number, width: number, height: number): boolean => count > 0 && width >= 170 && HEADING + count * ROW <= height;

/** Where a tile of sound offers the other speakers or microphones: in a row of its own with the name of the one in
    use, as a picture in a corner, or not at all where a finger could not hit it. The slider has to keep its length. */
export function chooser(kind: "mic" | "volume", width: number, height: number, lying: boolean): "row" | "corner" | null {
  if (kind === "mic") return width >= 110 && height >= 130 ? "row" : null;
  if (lying) return height >= 100 && width >= 150 ? "row" : width >= 230 ? "corner" : null;
  if (width < 80 || height < 130) return null;
  return width >= 110 && height >= 300 ? "row" : "corner";
}

export interface List { columns: number; tracks: boolean; fits: number }
const NARROWEST = 104;
const HIGH = 38;
const LOW = 25;
/** How rows of figures go into so many pixels: below each other with a bar if that fits, then side by side, then
    without the bars. What does not fit even so is left out. */
export function list(count: number, width: number, height: number): List {
  const most = Math.max(1, Math.min(3, Math.floor(width / NARROWEST)));
  for (const [high, tracks] of [[HIGH, true], [LOW, false]] as const) {
    for (let columns = 1; columns <= most; columns++) {
      if (Math.ceil(count / columns) * high <= height) return { columns, tracks, fits: count };
    }
  }
  return { columns: most, tracks: false, fits: Math.max(1, Math.floor(height / LOW)) * most };
}
