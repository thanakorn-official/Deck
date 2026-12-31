import { translator } from "../words";

/** Never broken over two lines at its hyphen, which a narrow phone would do. */
const WIFI = "Wi-\u2060Fi";

const th = {
  live: "ไมค์เปิดอยู่", muted: "ปิดไมค์แล้ว", none: "คอมไม่มีไมค์", toMute: "แตะเพื่อปิด", toLive: "แตะเพื่อเปิด",
  volume: "เสียง", up: "เพิ่มเสียง", down: "ลดเสียง", silence: "ปิดเสียง", sound: "เปิดเสียง", silent: "ปิดเสียงอยู่",
  output: "ลำโพง", input: "ไมค์", chooseOutput: "ให้เสียงออกที่ไหน", chooseInput: "ใช้ไมค์ตัวไหน", outputNone: "คอมไม่มีลำโพงที่ใช้ได้", inputNone: "คอมไม่มีไมค์ที่ใช้ได้", unchosen: "ยังไม่ได้เลือก", change: "แตะเพื่อเปลี่ยน", outputNow: "ลำโพงที่ใช้อยู่", inputNow: "ไมค์ที่ใช้อยู่",
  nothing: "ไม่มีเพลงเล่นอยู่", previous: "เพลงก่อน", play: "เล่น", pause: "หยุด", next: "เพลงถัดไป",
  cpu: "CPU", gpu: "GPU", memory: "แรม", disk: "ดิสก์", free: "ว่าง {gigabytes} GB", receive: "โหลด", send: "ส่ง", thisPc: "คอม", charging: "ชาร์จอยู่", plugged: "คอมไม่มีแบต", notHere: "ไม่ได้ต่ออยู่", batteryNone: "ยังไม่มีอุปกรณ์ต่ออยู่", batteryAway: "เปิด Battery บนคอม แล้วอุปกรณ์จะขึ้นตรงนี้",
  usage: "การใช้ AI", usageNone: "เปิด NOAH บนคอม แล้วโควตา AI จะขึ้นตรงนี้", usageGone: "ยังไม่มีข้อมูลของ AI ที่เลือกไว้", more: "ดูทั้งหมด",
  timer: "จับเวลา", start: "แตะเพื่อเริ่ม", stop: "แตะเพื่อพัก", goOn: "แตะเพื่อเดินต่อ", over: "หมดเวลา", reset: "เริ่มใหม่",
  close: "ปิด", theme: "สลับธีมสว่างและมืด", awake: "เปิดหน้าจอค้างไว้", full: "เต็มจอ", page: "หน้า {number}",
  awakeOn: "หน้าจอจะเปิดค้างไว้", awakeOff: "หน้าจอจะดับเองตามปกติ", empty: "หน้านี้ยังว่าง เพิ่มวิดเจ็ตได้ในหน้าต่าง Deck บนคอม",
  offline: "ต่อกับคอมไม่ได้", offlineHint: `เช็กสาย USB หรือ ${WIFI} และเปิด Deck บนคอม แล้วหน้านี้จะต่อเอง`,
  unpaired: "เครื่องนี้ยังไม่ได้จับคู่", unpairedHint: `เปิด Deck บนคอม ไปที่หน้าอุปกรณ์ กด "เพิ่มเครื่องผ่าน ${WIFI}" แล้วสแกน QR ที่ขึ้นมา`,
  code: "QR นี้ใช้ไม่ได้แล้ว", codeHint: "แต่ละ QR ใช้ได้ครั้งเดียวภายใน 5 นาที สร้างใหม่บนคอมแล้วสแกนอีกครั้ง",
  gone: "ปุ่มนี้ถูกลบไปแล้ว",
};
const en: Record<keyof typeof th, string> = {
  live: "Microphone on", muted: "Muted", none: "The PC has no microphone", toMute: "Tap to mute", toLive: "Tap to unmute",
  volume: "Sound", up: "Louder", down: "Quieter", silence: "Mute sound", sound: "Unmute sound", silent: "Muted",
  output: "Speaker", input: "Microphone", chooseOutput: "Play sound on", chooseInput: "Use this microphone", outputNone: "The PC has no speaker to use", inputNone: "The PC has no microphone to use", unchosen: "None chosen", change: "Tap to change", outputNow: "Speaker in use", inputNow: "Microphone in use",
  nothing: "Nothing is playing", previous: "Previous track", play: "Play", pause: "Pause", next: "Next track",
  cpu: "CPU", gpu: "GPU", memory: "Memory", disk: "Disk", free: "{gigabytes} GB free", receive: "Down", send: "Up", thisPc: "PC", charging: "Charging", plugged: "The PC has no battery", notHere: "Not connected", batteryNone: "No device is connected", batteryAway: "Open Battery on the PC to see your devices here",
  usage: "AI usage", usageNone: "Open NOAH on the PC to see your AI limits here", usageGone: "Nothing known about the chosen AI", more: "Show all",
  timer: "Timer", start: "Tap to start", stop: "Tap to pause", goOn: "Tap to go on", over: "Time is up", reset: "Start over",
  close: "Close", theme: "Switch between light and dark", awake: "Keep the screen on", full: "Full screen", page: "Page {number}",
  awakeOn: "The screen stays on", awakeOff: "The screen turns off as usual", empty: "This page is empty. Add something in Deck's window on the PC.",
  offline: "Cannot reach the PC", offlineHint: `Check the USB cable or ${WIFI}, and open Deck on the PC. This page reconnects by itself.`,
  unpaired: "This device is not paired", unpairedHint: `Open Deck on the PC, go to Devices, press "Add a device over ${WIFI}" and scan the QR code.`,
  code: "This QR code no longer works", codeHint: "Each code works once, within 5 minutes. Make a new one on the PC and scan again.",
  gone: "This button was removed",
};
export const words = (language: "th" | "en") => translator<keyof typeof th>({ th, en }, language);
export type T = ReturnType<typeof words>;
