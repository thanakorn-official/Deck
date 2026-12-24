import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Language } from "../words";

export type Action =
  | { type: "keys"; keys: string }
  | { type: "launch"; path: string; args: string }
  | { type: "url"; url: string }
  | { type: "program"; id: string }
  | { type: "lock" };
export interface DeckButton { id: string; label: string; icon: string; action: Action }
export interface UsbDevice { serial: string; name: string; standing: "ready" | "unauthorized" | "offline"; linked: boolean }
export interface Options { keepRunning: boolean; autoUpdate: boolean; language: Language }
export interface Overview extends Options {
  buttons: DeckButton[];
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
export type Problem = "disk" | "button" | "full" | "device";
export type SelfUpdate =
  | { step: "idle" | "checking" | "upToDate" }
  | { step: "available" | "ready"; version: string; notes: string }
  | { step: "downloading"; version: string; percent: number }
  | { step: "failed"; reason: "offline" | "signature" | "install" };

export const api = {
  overview: () => invoke<Overview>("overview"),
  saveButton: (button: DeckButton) => invoke<void>("save_button", { button }),
  moveButton: (id: string, to: number) => invoke<void>("move_button", { id, to }),
  removeButton: (id: string) => invoke<void>("remove_button", { id }),
  tryButton: (button: DeckButton) => invoke<void>("try_button", { button }),
  chooseFile: () => invoke<string | null>("choose_file"),
  noahPrograms: () => invoke<{ id: string; name: string }[] | null>("noah_programs"),
  setUsb: (serial: string, on: boolean) => invoke<void>("set_usb", { serial, on }),
  openOnDevice: (serial: string) => invoke<void>("open_on_device", { serial }),
  setWifi: (on: boolean) => invoke<void>("set_wifi", { on }),
  invite: () => invoke<Invitation | null>("invite"),
  stopInviting: () => invoke<void>("stop_inviting"),
  forget: (id: string) => invoke<void>("forget", { id }),
  saveOptions: ({ keepRunning, autoUpdate, language }: Options) => invoke<void>("save_options", { keepRunning, autoUpdate, language }),
  setStartWithWindows: (on: boolean) => invoke<void>("set_start_with_windows", { on }),
  selfUpdate: () => invoke<SelfUpdate>("self_update_state"),
  checkUpdate: () => invoke<void>("self_update_check"),
  installUpdate: () => invoke<void>("self_update_install"),
};
export const onSelfUpdate = (run: (state: SelfUpdate) => void) => listen<SelfUpdate>("noah://self-update", (event) => run(event.payload));
