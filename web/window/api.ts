import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Kind, Room, Swipe } from "../tile";
import type { Language } from "../words";

export type Action =
  | { type: "keys"; keys: string }
  | { type: "launch"; path: string; args: string }
  | { type: "url"; url: string }
  | { type: "program"; id: string }
  | { type: "lock" };
interface Place<K extends Kind> { id: string; w: number; h: number; kind: K }
export type Tile =
  | (Place<"button"> & { label: string; icon: string; action: Action })
  | (Place<"timer"> & { minutes: number })
  | Place<Exclude<Kind, "button" | "timer">>;
export interface Page { id: string; tiles: Tile[]; wide?: number; tall?: number }
export interface Screen extends Room { id: string; name: string }
export interface UsbDevice { serial: string; name: string; standing: "ready" | "unauthorized" | "offline"; linked: boolean; app: "missing" | "old" | "ready" | null }
export interface Options { keepRunning: boolean; autoUpdate: boolean; language: Language }
export interface Overview extends Options {
  pages: Page[];
  /** The devices that have shown the panel, the latest first. */
  screens: Screen[];
  swipe: Swipe;
  startWithWindows: boolean;
  adb: boolean;
  usb: UsbDevice[];
  usbOff: string[];
  portTaken: boolean;
  port: number;
  wifi: boolean;
  address: string | null;
  paired: { id: string; name: string; here: boolean }[];
  pairing: boolean;
  version: string;
}
export interface Invitation { url: string; dots: boolean[]; size: number; seconds: number }
export type Problem = "disk" | "button" | "full" | "device" | "install";
export type SelfUpdate =
  | { step: "idle" | "checking" | "upToDate" }
  | { step: "available" | "ready"; version: string; notes: string }
  | { step: "downloading"; version: string; percent: number }
  | { step: "failed"; reason: "offline" | "signature" | "install" };

export const api = {
  overview: () => invoke<Overview>("overview"),
  /** A new tile goes to the end of the page. */
  saveTile: (page: string, tile: Tile) => invoke<void>("save_tile", { page, tile }),
  moveTile: (id: string, page: string, to: number) => invoke<void>("move_tile", { id, page, to }),
  removeTile: (id: string) => invoke<void>("remove_tile", { id }),
  addPage: (id: string) => invoke<void>("add_page", { id }),
  movePage: (id: string, to: number) => invoke<void>("move_page", { id, to }),
  removePage: (id: string) => invoke<void>("remove_page", { id }),
  /** Fixes the columns of a page on screens that lie down or stand up, or lets each device choose again. */
  shapePage: (id: string, wide: boolean, columns: number | null, tile: { id: string; w: number; h: number } | null) => invoke<void>("shape_page", { id, wide, columns, tile }),
  setSwipe: (swipe: Swipe) => invoke<void>("set_swipe", { swipe }),
  tryAction: (action: Action) => invoke<void>("try_action", { action }),
  chooseFile: () => invoke<string | null>("choose_file"),
  noahPrograms: () => invoke<{ id: string; name: string }[] | null>("noah_programs"),
  setUsb: (serial: string, on: boolean) => invoke<void>("set_usb", { serial, on }),
  openOnDevice: (serial: string, browser: boolean) => invoke<void>("open_on_device", { serial, browser }),
  setWifi: (on: boolean) => invoke<void>("set_wifi", { on }),
  invite: () => invoke<Invitation | null>("invite"),
  stopInviting: () => invoke<void>("stop_inviting"),
  forget: (id: string) => invoke<void>("forget", { id }),
  saveOptions: ({ keepRunning, autoUpdate, language }: Options) => invoke<void>("save_options", { keepRunning, autoUpdate, language }),
  setStartWithWindows: (on: boolean) => invoke<void>("set_start_with_windows", { on }),
  fitCard: (height: number, first: boolean) => invoke<void>("card_fit", { height, first }),
  closeCard: () => invoke<void>("card_close"),
  selfUpdate: () => invoke<SelfUpdate>("self_update_state"),
  checkUpdate: () => invoke<void>("self_update_check"),
  installUpdate: () => invoke<void>("self_update_install"),
};
export const onSelfUpdate = (run: (state: SelfUpdate) => void) => listen<SelfUpdate>("noah://self-update", (event) => run(event.payload));
