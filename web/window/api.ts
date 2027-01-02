import type { SelfUpdate } from "@noah/ui";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Device, Gadget, PageOf, Plan, Program, Sounders, TileOf } from "../choice";
import type { Box, Room, Swipe } from "../tile";
import type { Pcs } from "../phone/api";
import type { Language } from "../words";

export type { Gadget };
export type Power = "screenOff" | "sleep" | "restart" | "shutDown";
export type Action =
  | { type: "keys"; keys: string }
  | { type: "launch"; path: string; args: string }
  | { type: "url"; url: string }
  | { type: "program"; id: string }
  | { type: "power"; what: Power }
  | { type: "lock" };
export type Tile = TileOf<{ action: Action }>;
export type Page = PageOf<{ action: Action }>;
export interface Screen extends Room { id: string; name: string }
export interface UsbDevice { serial: string; name: string; standing: "ready" | "unauthorized" | "offline"; linked: boolean; app: "missing" | "old" | "ready" | null }
/** `notices`: the notifications of this PC are shown on the panel; null while nobody has decided. `quiet`: and then
    they do not come up on this PC as well. */
export interface Options { keepRunning: boolean; autoUpdate: boolean; language: Language; notices: boolean | null; quiet: boolean }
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
  /** Windows lets programs read the notifications. */
  noticeAccess: boolean;
  /** The other PCs whose Deck the panel can show. */
  pcs: Pcs;
  version: string;
}
/** A program that Windows has in its Start menu. */
export interface App { path: string; name: string }
export interface Invitation { url: string; dots: boolean[]; size: number; seconds: number }
export type Problem = "disk" | "button" | "full" | "device" | "install";

export const api = {
  overview: () => invoke<Overview>("overview"),
  /** A new tile goes to the end of the page. */
  saveTile: (page: string, tile: Tile) => invoke<void>("save_tile", { page, tile }),
  /** To the first gap of another page. */
  moveTile: (id: string, page: string) => invoke<void>("move_tile", { id, page }),
  removeTile: (id: string) => invoke<void>("remove_tile", { id }),
  addPage: (id: string) => invoke<void>("add_page", { id }),
  movePage: (id: string, to: number) => invoke<void>("move_page", { id, to }),
  removePage: (id: string) => invoke<void>("remove_page", { id }),
  /** The grid of a page on screens that lie down or stand up, and where its tiles are in it. Without columns each
      device lays the page out again by itself. */
  shapePage: (id: string, wide: boolean, columns: number | null, rows: number | null, tiles: (Box & { id: string })[] | null) => invoke<void>("shape_page", { id, wide, columns, rows, tiles }),
  /** What a tile can show; null where the program that knows does not run. */
  choices: () => invoke<{ usage: Plan[] | null; batteries: Device[] | null; devices: Sounders; programs: Program[] }>("choices"),
  setSwipe: (swipe: Swipe) => invoke<void>("set_swipe", { swipe }),
  tryAction: (action: Action) => invoke<void>("try_action", { action }),
  chooseFile: () => invoke<string | null>("choose_file"),
  apps: () => invoke<App[]>("apps"),
  /** The picture of a program as the address of a picture, or null without one. */
  logo: (path: string) => invoke<string | null>("logo", { path }),
  /** Whether browsers go on drawing behind other windows; null where none can. Setting it has Windows ask the user. */
  browsersGoOn: () => invoke<boolean | null>("browsers_go_on"),
  letBrowsersGoOn: (on: boolean) => invoke<boolean | null>("let_browsers_go_on", { on }),
  openNoticeSettings: () => invoke<void>("open_notice_settings"),
  setUsb: (serial: string, on: boolean) => invoke<void>("set_usb", { serial, on }),
  openOnDevice: (serial: string, browser: boolean) => invoke<void>("open_on_device", { serial, browser }),
  setWifi: (on: boolean) => invoke<void>("set_wifi", { on }),
  invite: () => invoke<Invitation | null>("invite"),
  stopInviting: () => invoke<void>("stop_inviting"),
  forget: (id: string) => invoke<void>("forget", { id }),
  saveOptions: ({ keepRunning, autoUpdate, language, notices, quiet }: Options) => invoke<void>("save_options", { options: { keepRunning, autoUpdate, language, notices, quiet } }),
  setStartWithWindows: (on: boolean) => invoke<void>("set_start_with_windows", { on }),
  fitCard: (height: number, first: boolean) => invoke<void>("card_fit", { height, first }),
  closeCard: () => invoke<void>("card_close"),
  selfUpdate: () => invoke<SelfUpdate>("self_update_state"),
  checkUpdate: () => invoke<void>("self_update_check"),
  installUpdate: () => invoke<void>("self_update_install"),
};
export const onSelfUpdate = (run: (state: SelfUpdate) => void) => listen<SelfUpdate>("noah://self-update", (event) => run(event.payload));
