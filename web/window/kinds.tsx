/** How each kind of tile is shown in the window: a picture and its name. */
import { BatteryMedium, Clock, Cpu, Gauge, LayoutGrid, Mic, Music, SlidersHorizontal, Speaker, Timer, Volume2, type LucideIcon } from "lucide-react";
import { EVERY_BATTERY, THIS_PC } from "../choice";
import { SIZES, type Kind } from "../tile";
import type { Action, Tile } from "./api";
import type { T } from "./i18n";

export const PICTURE: Record<Kind, LucideIcon> = {
  button: LayoutGrid, mic: Mic, volume: Volume2, output: Speaker, input: SlidersHorizontal, clock: Clock, media: Music, system: Cpu, battery: BatteryMedium, usage: Gauge, timer: Timer,
};

export function fresh(kind: Kind, id: string): Tile {
  const [w, h] = SIZES[kind][0] ?? [1, 1];
  const place = { id, w, h };
  switch (kind) {
    case "button": return { ...place, kind, label: "", icon: "star", action: { type: "keys", keys: "" } };
    case "timer": return { ...place, kind, minutes: 5 };
    case "system": return { ...place, kind, parts: ["cpu", "gpu", "memory", "net"] };
    case "battery": return { ...place, kind, of: [EVERY_BATTERY] };
    case "usage": return { ...place, kind, of: [] };
    default: return { ...place, kind };
  }
}

/** What to call a tile in the window. */
export function nameOf(tile: Tile, t: T): string {
  if (tile.kind === "button") return tile.label;
  if (tile.kind === "system") return tile.parts.map((part) => t(`part.${part}`)).join(" ");
  if (tile.kind === "battery" && tile.of.length === 1 && tile.of[0] === THIS_PC) return t("thisPc");
  return t(`kind.${tile.kind}`);
}

/** Buttons that work as they are. `icon` names them too. */
export const READY = [
  { icon: "prev", action: { type: "keys", keys: "MediaTrackPrevious" } },
  { icon: "play", action: { type: "keys", keys: "MediaPlayPause" } },
  { icon: "next", action: { type: "keys", keys: "MediaTrackNext" } },
  { icon: "camera", action: { type: "keys", keys: "Super+PrintScreen" } },
  { icon: "desktop", action: { type: "keys", keys: "Super+KeyD" } },
  { icon: "lock", action: { type: "lock" } },
] as const satisfies readonly { icon: string; action: Action }[];

export const ready = ({ icon, action }: (typeof READY)[number], t: T, id: string): Tile =>
  ({ id, w: 1, h: 1, kind: "button", label: t(`ready.${icon}`), icon, action });

export type Lack = "keys" | "path" | "url" | "program" | "label";
/** What a button still has to be told before it can be kept, in the order in which it is asked. */
export function lacking(tile: Tile): Lack | null {
  if (tile.kind !== "button") return null;
  const { action, label } = tile;
  if (action.type === "keys" && !action.keys) return "keys";
  if (action.type === "launch" && !action.path.trim()) return "path";
  if (action.type === "url" && !action.url.trim()) return "url";
  if (action.type === "program" && !action.id) return "program";
  return label.trim() ? null : "label";
}

const WHOLE = /^[a-z][a-z\d+.-]*:\/\//i;
/** Something in the house, which seldom has a certificate. */
const LOCAL = /^(localhost|[\d.]+)(:\d+)?(\/|$)/i;
/** A button as it is kept. Nobody types the first part of an address any more. */
export function finished(tile: Tile): Tile {
  if (tile.kind !== "button" || tile.action.type !== "url") return tile;
  const url = tile.action.url.trim();
  return { ...tile, action: { type: "url", url: !url || WHOLE.test(url) ? url : `${LOCAL.test(url) ? "http" : "https"}://${url}` } };
}

/** Whether something was typed that is not kept yet. */
export const differs = (one: Tile, other: Tile): boolean =>
  one.kind === "button" && other.kind === "button" && JSON.stringify([one.label, one.icon, one.action]) !== JSON.stringify([other.label, other.icon, other.action]);
