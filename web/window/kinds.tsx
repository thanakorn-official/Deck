/** How each kind of tile is shown in the window: a picture and its name. */
import { BatteryMedium, Clock, Cpu, Gauge, LayoutGrid, Mic, Music, Timer, Volume2, type LucideIcon } from "lucide-react";
import { EVERY_BATTERY, THIS_PC } from "../choice";
import { SIZES, type Kind } from "../tile";
import type { Tile } from "./api";
import type { T } from "./i18n";

export const PICTURE: Record<Kind, LucideIcon> = {
  button: LayoutGrid, mic: Mic, volume: Volume2, clock: Clock, media: Music, system: Cpu, battery: BatteryMedium, usage: Gauge, timer: Timer,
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
