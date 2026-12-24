import { translator } from "../words";
import type { Problem } from "./api";

const th = {
  buttons: "ปุ่มบนแผง", buttonsHint: "ไมค์และเสียงอยู่บนแผงเสมอ เลือกปุ่มเพื่อแก้", add: "เพิ่มปุ่ม",
  devices: "อุปกรณ์", settings: "ตั้งค่า",
  usb: "ผ่านสาย USB", usbNone: "เสียบมือถือหรือแท็บเล็ต Android ที่เปิด USB debugging ไว้ แล้วจะขึ้นตรงนี้",
  adbNone: "ไม่เจอ adb ในคอมนี้ จึงใช้ผ่านสายไม่ได้ โหลด SDK Platform-Tools ของ Google แล้วแตกไว้ที่ C:\\platform-tools และเปิด Deck ใหม่",
  linked: "ต่ออยู่", linking: "กำลังต่อ", unauthorized: "กดอนุญาต USB debugging บนหน้าจอเครื่องนั้น",
  away: "ไม่ตอบสนอง ลองถอดสายแล้วเสียบใหม่", off: "ไม่ใช้เป็นแผงปุ่ม", openPage: "เปิดแผงบนเครื่องนี้",
  wifi: "ผ่าน Wi-Fi", wifiHint: "ใช้กับเครือข่ายที่ไว้ใจเท่านั้น เช่นที่บ้าน ถ้า Windows ถามเรื่องไฟร์วอลล์ ให้อนุญาตเครือข่ายส่วนตัว",
  invite: "เพิ่มเครื่องผ่าน Wi-Fi", scan: "สแกนด้วยกล้องของมือถือที่ต่อ Wi-Fi วงเดียวกัน ใช้ได้ครั้งเดียวภายใน {minutes} นาที", noNetwork: "คอมไม่ได้ต่อเครือข่าย ต่อ Wi-Fi หรือสาย LAN ก่อน",
  cancel: "ยกเลิก", here: "ต่ออยู่", notHere: "ไม่ได้เปิดอยู่", forget: "เลิกจับคู่ {name}",
  portTaken: "พอร์ต {port} ถูกใช้อยู่ แผงจึงยังเปิดไม่ได้ ถ้า Phone Deck รุ่นเดิมเปิดอยู่ให้ปิดก่อน แล้ว Deck จะต่อเอง",
  keepRunning: "ปิดหน้าต่างแล้วแผงยังใช้ได้", startWithWindows: "เปิดพร้อม Windows", autoUpdate: "อัปเดตอัตโนมัติ", language: "ภาษา",
  edit: "แก้ปุ่ม", create: "ปุ่มใหม่", label: "ชื่อ", icon: "ไอคอน", emoji: "หรือใช้อีโมจิ",
  does: "เมื่อกด", keys: "กดคีย์", launch: "เปิดโปรแกรม", url: "เปิดเว็บ", program: "เปิดโปรแกรมของ NOAH", lock: "ล็อกคอม",
  record: "กดคีย์ที่ต้องการ", recordStart: "เลือกคีย์", noKey: "ยังไม่ได้เลือกคีย์", media: "คีย์ที่กดเองไม่ได้",
  MediaTrackPrevious: "เพลงก่อน", MediaPlayPause: "เล่น/หยุด", MediaTrackNext: "เพลงถัดไป", PrintScreen: "Print Screen",
  path: "ไฟล์โปรแกรม", choose: "เลือกไฟล์", args: "คำสั่งต่อท้าย (ไม่บังคับ)", address: "ที่อยู่เว็บ", addressHint: "ขึ้นต้นด้วย https:// หรือ http://",
  whichProgram: "โปรแกรม", noahAway: "เปิด NOAH ก่อน แล้วโปรแกรมที่ติดตั้งไว้จะขึ้นให้เลือก", noahNone: "ยังไม่ได้ติดตั้งโปรแกรมจาก NOAH",
  lockHint: "ล็อกหน้าจอ Windows ต้องใส่รหัสเพื่อเข้าใหม่",
  save: "บันทึก", try: "ลองกด", tried: "กดแล้ว", remove: "ลบปุ่ม", earlier: "ย้ายไปก่อนหน้า", later: "ย้ายไปถัดไป", close: "ปิด",
  version: "เวอร์ชัน {version}", check: "ตรวจอัปเดต", update: "อัปเดตเป็น {version}",
  "self.idle": "", "self.checking": "กำลังตรวจ", "self.upToDate": "ล่าสุดแล้ว", "self.downloading": "กำลังโหลด {percent}%",
  "self.offline": "ตรวจไม่ได้ เช็กอินเทอร์เน็ต", "self.signature": "ไม่ได้ติดตั้ง ลายเซ็นของไฟล์ไม่ถูกต้อง", "self.install": "เปิดตัวติดตั้งไม่ได้ ลองใหม่",
};
export type Key = keyof typeof th;
const en: Record<Key, string> = {
  buttons: "Buttons on the panel", buttonsHint: "The microphone and the sound are always there. Choose a button to change it.", add: "Add a button",
  devices: "Devices", settings: "Settings",
  usb: "Over USB", usbNone: "Plug in an Android phone or tablet with USB debugging on, and it shows up here.",
  adbNone: "There is no adb on this PC, so USB does not work. Get Google's SDK Platform-Tools, unpack them to C:\\platform-tools and open Deck again.",
  linked: "Connected", linking: "Connecting", unauthorized: "Allow USB debugging on its screen",
  away: "No answer. Unplug it and plug it in again.", off: "Not used as a panel", openPage: "Open the panel on it",
  wifi: "Over Wi-Fi", wifiHint: "Only for networks you trust, such as at home. If Windows asks about the firewall, allow private networks.",
  invite: "Add a device over Wi-Fi", scan: "Scan it with the camera of a phone on the same Wi-Fi. It works once, within {minutes} minutes.", noNetwork: "This PC is not in a network. Connect it first.",
  cancel: "Cancel", here: "Connected", notHere: "Not open now", forget: "Unpair {name}",
  portTaken: "Port {port} is in use, so the panel cannot open yet. If the old Phone Deck is running, close it; Deck then connects by itself.",
  keepRunning: "Keep the panel working when the window closes", startWithWindows: "Start with Windows", autoUpdate: "Update automatically", language: "Language",
  edit: "Change button", create: "New button", label: "Name", icon: "Icon", emoji: "Or an emoji",
  does: "When pressed", keys: "Press keys", launch: "Open a program", url: "Open a web page", program: "Open a NOAH program", lock: "Lock the PC",
  record: "Press the keys you want", recordStart: "Choose keys", noKey: "No key chosen yet", media: "Keys you may not have",
  MediaTrackPrevious: "Previous track", MediaPlayPause: "Play/pause", MediaTrackNext: "Next track", PrintScreen: "Print Screen",
  path: "Program file", choose: "Choose a file", args: "Arguments (optional)", address: "Web address", addressHint: "Begins with https:// or http://",
  whichProgram: "Program", noahAway: "Open NOAH first, and the programs you installed can be chosen here.", noahNone: "No program from NOAH is installed yet",
  lockHint: "Locks Windows. You need your password to come back.",
  save: "Save", try: "Try it", tried: "Pressed", remove: "Remove button", earlier: "Move earlier", later: "Move later", close: "Close",
  version: "Version {version}", check: "Check for updates", update: "Update to {version}",
  "self.idle": "", "self.checking": "Checking", "self.upToDate": "Up to date", "self.downloading": "Downloading {percent}%",
  "self.offline": "Could not check. Check your internet.", "self.signature": "Not installed: the file is not signed by NOAH.", "self.install": "The installer did not start. Try again.",
};
export const words = (language: "th" | "en") => translator<Key>({ th, en }, language);
export type T = ReturnType<typeof words>;

export const problems: Record<"th" | "en", Record<Problem, string>> = {
  th: { disk: "บันทึกไม่ได้ เช็กพื้นที่ว่างในเครื่อง", button: "ปุ่มยังไม่ครบ ใส่ชื่อและสิ่งที่ให้ทำ", full: "แผงเต็มแล้ว ลบปุ่มที่ไม่ใช้ก่อน", device: "เปิดแผงบนเครื่องนั้นไม่ได้ ปลดล็อกหน้าจอแล้วลองใหม่" },
  en: { disk: "Could not save. Check your free disk space.", button: "The button is not complete. Give it a name and something to do.", full: "The panel is full. Remove a button first.", device: "The panel did not open there. Unlock its screen and try again." },
};
