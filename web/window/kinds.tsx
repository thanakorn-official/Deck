/** How each kind of tile is shown in the window: a picture and its name. */
import { BatteryMedium, Clock, Cpu, Gauge, LayoutGrid, Mic, Music, Timer, Volume2, type LucideIcon } from "lucide-react";
import { SIZES, type Kind } from "../tile";
import type { Tile } from "./api";

export const PICTURE: Record<Kind, LucideIcon> = {
  button: LayoutGrid, mic: Mic, volume: Volume2, clock: Clock, media: Music, system: Cpu, battery: BatteryMedium, usage: Gauge, timer: Timer,
};

export function fresh(kind: Kind, id: string): Tile {
  const [w, h] = SIZES[kind][0] ?? [1, 1];
  const place = { id, w, h };
  if (kind === "button") return { ...place, kind, label: "", icon: "star", action: { type: "keys", keys: "" } };
  if (kind === "timer") return { ...place, kind, minutes: 5 };
  return { ...place, kind };
}
