/** What the window knows of each kind of tile: how a new one begins, what it is called, and what it still lacks. */
import { EVERY_BATTERY, shortly, THIS_PC } from "../choice";
import { SIZES, type Kind } from "../tile";
import type { Action, Tile } from "./api";
import type { T } from "./i18n";

export function fresh(kind: Kind, id: string): Tile {
  const [w, h] = SIZES[kind][0] ?? [1, 1];
  const place = { id, w, h };
  switch (kind) {
    case "button": return { ...place, kind, label: "", icon: "star", action: { type: "keys", keys: "" } };
    case "timer": return { ...place, kind, minutes: 5 };
    case "note": return { ...place, kind, text: "" };
    case "system": return { ...place, kind, parts: ["cpu", "gpu", "memory", "net"] };
    case "battery": return { ...place, kind, of: [EVERY_BATTERY] };
    case "usage":
    case "programs": return { ...place, kind, of: [] };
    default: return { ...place, kind };
  }
}

/** What to call a tile in the window. */
export function nameOf(tile: Tile, t: T): string {
  if (tile.kind === "button") return tile.label;
  if (tile.kind === "system") return tile.parts.map((part) => t(`part.${part}`)).join(" ");
  if (tile.kind === "battery" && tile.of.length === 1 && tile.of[0] === THIS_PC) return t("thisPc");
  if ((tile.kind === "mic" || tile.kind === "volume" || tile.kind === "output" || tile.kind === "input") && tile.of) return shortly(tile.of.name);
  if (tile.kind === "timer" && tile.at) return `${t("alarm")} ${tile.at}`;
  return t(`kind.${tile.kind}`);
}

/** Buttons that work as they are, in the order in which they are looked for. `id` names them. */
export const READY = {
  windows: [
    { id: "taskView", icon: "windows", action: { type: "keys", keys: "Super+Tab" } },
    { id: "desktop", icon: "desktop", action: { type: "keys", keys: "Super+KeyD" } },
    { id: "camera", icon: "camera", action: { type: "keys", keys: "Super+PrintScreen" } },
    { id: "snip", icon: "scissors", action: { type: "keys", keys: "Super+Shift+KeyS" } },
    { id: "record", icon: "video", action: { type: "keys", keys: "Super+Alt+KeyR" } },
    { id: "explorer", icon: "folder", action: { type: "keys", keys: "Super+KeyE" } },
    { id: "clipboard", icon: "clipboard", action: { type: "keys", keys: "Super+KeyV" } },
    { id: "emoji", icon: "smile", action: { type: "keys", keys: "Super+Period" } },
    { id: "dictate", icon: "mic", action: { type: "keys", keys: "Super+KeyH" } },
    { id: "centre", icon: "bell", action: { type: "keys", keys: "Super+KeyN" } },
    { id: "project", icon: "screens", action: { type: "keys", keys: "Super+KeyP" } },
    { id: "settings", icon: "settings", action: { type: "keys", keys: "Super+KeyI" } },
    { id: "tasks", icon: "gauge", action: { type: "keys", keys: "Ctrl+Shift+Escape" } },
    { id: "deskNew", icon: "plus", action: { type: "keys", keys: "Ctrl+Super+KeyD" } },
    { id: "deskLeft", icon: "left", action: { type: "keys", keys: "Ctrl+Super+ArrowLeft" } },
    { id: "deskRight", icon: "right", action: { type: "keys", keys: "Ctrl+Super+ArrowRight" } },
    { id: "closeWindow", icon: "close", action: { type: "keys", keys: "Alt+F4" } },
  ],
  edit: [
    { id: "copy", icon: "copy", action: { type: "keys", keys: "Ctrl+KeyC" } },
    { id: "paste", icon: "paste", action: { type: "keys", keys: "Ctrl+KeyV" } },
    { id: "cut", icon: "scissors", action: { type: "keys", keys: "Ctrl+KeyX" } },
    { id: "undo", icon: "undo", action: { type: "keys", keys: "Ctrl+KeyZ" } },
    { id: "redo", icon: "redo", action: { type: "keys", keys: "Ctrl+KeyY" } },
    { id: "saveFile", icon: "save", action: { type: "keys", keys: "Ctrl+KeyS" } },
    { id: "selectAll", icon: "all", action: { type: "keys", keys: "Ctrl+KeyA" } },
    { id: "find", icon: "search", action: { type: "keys", keys: "Ctrl+KeyF" } },
    { id: "print", icon: "printer", action: { type: "keys", keys: "Ctrl+KeyP" } },
  ],
  web: [
    { id: "tabNew", icon: "plus", action: { type: "keys", keys: "Ctrl+KeyT" } },
    { id: "tabClose", icon: "close", action: { type: "keys", keys: "Ctrl+KeyW" } },
    { id: "tabBack", icon: "history", action: { type: "keys", keys: "Ctrl+Shift+KeyT" } },
    { id: "refresh", icon: "refresh", action: { type: "keys", keys: "F5" } },
    { id: "back", icon: "left", action: { type: "keys", keys: "Alt+ArrowLeft" } },
    { id: "forward", icon: "right", action: { type: "keys", keys: "Alt+ArrowRight" } },
  ],
  music: [
    { id: "prev", icon: "prev", action: { type: "keys", keys: "MediaTrackPrevious" } },
    { id: "play", icon: "play", action: { type: "keys", keys: "MediaPlayPause" } },
    { id: "next", icon: "next", action: { type: "keys", keys: "MediaTrackNext" } },
  ],
  open: [
    { id: "calculator", icon: "own", action: { type: "launch", path: "shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App", args: "" } },
    { id: "terminal", icon: "own", action: { type: "launch", path: "shell:AppsFolder\\Microsoft.WindowsTerminal_8wekyb3d8bbwe!App", args: "" } },
    { id: "notepad", icon: "own", action: { type: "launch", path: "shell:AppsFolder\\Microsoft.WindowsNotepad_8wekyb3d8bbwe!App", args: "" } },
    { id: "photos", icon: "own", action: { type: "launch", path: "shell:AppsFolder\\Microsoft.Windows.Photos_8wekyb3d8bbwe!App", args: "" } },
  ],
  power: [
    { id: "lock", icon: "lock", action: { type: "lock" } },
    { id: "screenOff", icon: "desktop", action: { type: "power", what: "screenOff" } },
    { id: "sleep", icon: "moon", action: { type: "power", what: "sleep" } },
    { id: "restart", icon: "refresh", action: { type: "power", what: "restart" } },
    { id: "shutDown", icon: "power", action: { type: "power", what: "shutDown" } },
  ],
} as const satisfies Record<string, readonly { id: string; icon: string; action: Action }[]>;
export type Group = keyof typeof READY;
export const GROUPS = Object.keys(READY) as Group[];

export const ready = ({ id: name, icon, action }: (typeof READY)[Group][number], t: T, id: string): Tile =>
  ({ id, w: 1, h: 1, kind: "button", label: t(`ready.${name}`), icon, action });

/** A timer that rings at a time of the day instead. */
export const alarm = (id: string): Tile => ({ id, w: 1, h: 1, kind: "timer", minutes: 5, at: "07:00" });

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

/** A time of the day as it is kept, from what people type for it: 7, 730, 7.30 or 07:30. */
export function timeOf(text: string): string | null {
  const [, hours = "", minutes = "00"] = /^\s*(\d{1,2})(?:\s*[:.]?\s*(\d{2}))?\s*$/.exec(text) ?? [];
  return hours && Number(hours) < 24 && Number(minutes) < 60 ? `${hours.padStart(2, "0")}:${minutes}` : null;
}

/** Whether something was typed that is not kept yet. */
export const differs = (one: Tile, other: Tile): boolean =>
  one.kind === "button" && other.kind === "button" && JSON.stringify([one.label, one.icon, one.action]) !== JSON.stringify([other.label, other.icon, other.action]);
