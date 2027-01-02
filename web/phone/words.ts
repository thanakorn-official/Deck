import { translator } from "../words";

/** Never broken over two lines at its hyphen, which a narrow phone would do. */
const WIFI = "Wi-\u2060Fi";

const th = {
  live: "ไมค์เปิดอยู่", muted: "ปิดไมค์แล้ว", none: "คอมไม่มีไมค์", toMute: "แตะเพื่อปิด", toLive: "แตะเพื่อเปิด",
  volume: "เสียง", up: "เพิ่มเสียง", down: "ลดเสียง", silence: "ปิดเสียง", sound: "เปิดเสียง", silent: "ปิดเสียงอยู่",
  output: "ลำโพง", input: "ไมค์", chooseOutput: "ให้เสียงออกที่ไหน", chooseInput: "ใช้ไมค์ตัวไหน", outputNone: "คอมไม่มีลำโพงที่ใช้ได้", inputNone: "คอมไม่มีไมค์ที่ใช้ได้", unchosen: "ยังไม่ได้เลือก", change: "แตะเพื่อเปลี่ยน", outputNow: "ลำโพงที่ใช้อยู่", inputNow: "ไมค์ที่ใช้อยู่",
  on: "เปิดอยู่", off: "ปิดอยู่", unplugged: "ไม่ได้ต่ออยู่", useIt: "แตะเพื่อใช้ตัวนี้", inUse: "ใช้อยู่",
  brightness: "ความสว่างจอ", brighter: "สว่างขึ้น", darker: "มืดลง", brightnessNone: "ปรับได้เฉพาะจอในตัวของโน้ตบุ๊ก",
  calendar: "ปฏิทิน", openMonth: "แตะเพื่อเปิดปฏิทิน", openCalendar: "เปิดบนคอม", monthBefore: "เดือนก่อน", monthAfter: "เดือนถัดไป", monthNow: "กลับมาเดือนนี้",
  alarm: "เตือนเวลา", alarmOn: "ทุกวัน", alarmOff: "ปิดอยู่", alarmStop: "แตะเพื่อหยุด", alarmSilent: "เครื่องนี้ปิดเสียงไว้",
  windows: "หน้าต่าง", windowsNone: "ไม่มีหน้าต่างเปิดอยู่", windowFront: "อยู่หน้าสุด", windowSmall: "ย่ออยู่", noteNone: "โน้ตยังว่าง",
  "sure.sleep": "ให้คอมหลับไหม", "sure.restart": "รีสตาร์ตคอมไหม", "sure.shutDown": "ปิดคอมไหม", sureHint: "บันทึกงานที่ทำค้างไว้ก่อน", "do.sleep": "ให้หลับ", "do.restart": "รีสตาร์ต", "do.shutDown": "ปิดคอม", cancel: "ยกเลิก",
  nothing: "ไม่มีเพลงเล่นอยู่", previous: "เพลงก่อน", play: "เล่น", pause: "หยุด", next: "เพลงถัดไป",
  video: "วิดีโอ", videoLarge: "แตะเพื่อดูเต็มจอ", videoControls: "แสดงปุ่ม", videoHide: "ซ่อนปุ่ม", videoWhole: "ทั้งหน้าต่าง", videoWindow: "เลือกหน้าต่าง", videoAuto: "หน้าต่างที่เล่นอยู่", videoUp: "เปิดขึ้นมาบนคอม",
  "video.waiting": "กำลังเปิดภาพ…", "video.none": "ไม่มีวิดีโอเล่นอยู่", "video.small": "หน้าต่างวิดีโอย่ออยู่", "video.covered": "มีหน้าต่างอื่นบัง ภาพเลยหยุด", "video.still": "ภาพไม่ขยับ",
  "videoHint.none": "เปิดวิดีโอบนคอม หรือกดเลือกหน้าต่างเอง", "videoHint.covered": "ให้เล่นต่อแม้โดนบังได้ เปิดที่วิดเจ็ตวิดีโอในหน้าต่าง Deck บนคอม", "videoHint.still": "บางเว็บห้ามแสดงวิดีโอที่อื่น ภาพจึงเป็นสีดำ",
  cpu: "CPU", gpu: "GPU", memory: "แรม", disk: "ดิสก์", free: "ว่าง {gigabytes} GB", receive: "โหลด", send: "ส่ง", thisPc: "คอม", charging: "ชาร์จอยู่", onBattery: "ใช้แบต", plugged: "คอมไม่มีแบต", notHere: "ไม่ได้ต่ออยู่", batteryNone: "ยังไม่มีอุปกรณ์ต่ออยู่", batteryFrom: "แบตของอุปกรณ์อ่านจาก Battery",
  usage: "การใช้ AI", usageFrom: "โควตาของ AI อ่านจาก NOAH", usageNone: "ยังไม่ได้เชื่อม AI ไว้ใน NOAH", usageReading: "กำลังอ่านโควตา", usageGone: "ยังไม่มีข้อมูลของ AI ที่เลือกไว้", more: "ดูทั้งหมด",
  timer: "จับเวลา", start: "แตะเพื่อเริ่ม", stop: "แตะเพื่อพัก", goOn: "แตะเพื่อเดินต่อ", over: "หมดเวลา", reset: "เริ่มใหม่",
  openIt: "แตะเพื่อเปิด {name}", opening: "กำลังเปิด…", programs: "โปรแกรม NOAH", programsNone: "คอมนี้ยังไม่มีโปรแกรมที่เลือกไว้", isOpen: "เปิดอยู่", isClosed: "ปิดอยู่ แตะเพื่อเปิด",
  notices: "แจ้งเตือน", noticesNone: "ไม่มีแจ้งเตือนค้าง", clear: "ล้างทั้งหมด", dismiss: "เอาออก", noticesOff: "ให้แจ้งเตือนของคอมมาขึ้นที่นี่แทนได้ เปิดในตั้งค่าของ Deck บนคอม", openDeck: "เปิดหน้าต่าง Deck บนคอม",
  close: "ปิด", here: "หน้าจอนี้", theme: "พื้นหลัง", auto: "ตามเครื่อง", light: "สว่าง", dark: "มืด", awake: "เปิดหน้าจอค้างไว้", awakeHint: "ไม่ดับเองระหว่างที่แผงเปิดอยู่", full: "เต็มจอ", page: "หน้า {number}",
  empty: "หน้านี้ยังว่าง เพิ่มวิดเจ็ตได้ในหน้าต่าง Deck บนคอม",
  offline: "ต่อกับคอมไม่ได้", offlineHint: `เช็กสาย USB หรือ ${WIFI} และเปิด Deck บนคอม แล้วหน้านี้จะต่อเอง`,
  unpaired: "เครื่องนี้ยังไม่ได้จับคู่", unpairedHint: `เปิด Deck บนคอม ไปที่หน้าอุปกรณ์ กด "เพิ่มเครื่องผ่าน ${WIFI}" แล้วสแกน QR ที่ขึ้นมา`,
  code: "QR นี้ใช้ไม่ได้แล้ว", codeHint: "แต่ละ QR ใช้ได้ครั้งเดียวภายใน 5 นาที สร้างใหม่บนคอมแล้วสแกนอีกครั้ง",
  gone: "ปุ่มนี้ถูกลบไปแล้ว",
};
const en: Record<keyof typeof th, string> = {
  live: "Microphone on", muted: "Muted", none: "The PC has no microphone", toMute: "Tap to mute", toLive: "Tap to unmute",
  volume: "Sound", up: "Louder", down: "Quieter", silence: "Mute sound", sound: "Unmute sound", silent: "Muted",
  output: "Speaker", input: "Microphone", chooseOutput: "Play sound on", chooseInput: "Use this microphone", outputNone: "The PC has no speaker to use", inputNone: "The PC has no microphone to use", unchosen: "None chosen", change: "Tap to change", outputNow: "Speaker in use", inputNow: "Microphone in use",
  on: "On", off: "Muted", unplugged: "Not connected", useIt: "Tap to use it", inUse: "In use",
  brightness: "Brightness", brighter: "Brighter", darker: "Darker", brightnessNone: "Only a laptop's own screen can be set",
  calendar: "Calendar", openMonth: "Tap for the calendar", openCalendar: "Open on the PC", monthBefore: "Previous month", monthAfter: "Next month", monthNow: "Back to this month",
  alarm: "Alarm", alarmOn: "Every day", alarmOff: "Off", alarmStop: "Tap to stop", alarmSilent: "Silenced here",
  windows: "Windows", windowsNone: "No window is open", windowFront: "In front", windowSmall: "Minimized", noteNone: "This note is empty",
  "sure.sleep": "Put the PC to sleep?", "sure.restart": "Restart the PC?", "sure.shutDown": "Shut down the PC?", sureHint: "Save your work on it first.", "do.sleep": "Sleep", "do.restart": "Restart", "do.shutDown": "Shut down", cancel: "Cancel",
  nothing: "Nothing is playing", previous: "Previous track", play: "Play", pause: "Pause", next: "Next track",
  video: "Video", videoLarge: "Tap for full screen", videoControls: "Show controls", videoHide: "Hide controls", videoWhole: "Whole window", videoWindow: "Choose a window", videoAuto: "The one that plays", videoUp: "Bring it up on the PC",
  "video.waiting": "Getting the picture…", "video.none": "No video is playing", "video.small": "The video's window is minimized", "video.covered": "Stopped behind another window", "video.still": "The picture stands still",
  "videoHint.none": "Play a video on the PC, or choose a window yourself.", "videoHint.covered": "It can go on behind other windows: turn that on at the video widget in Deck's window on the PC.", "videoHint.still": "Some sites do not let a video be shown elsewhere, and it stays black.",
  cpu: "CPU", gpu: "GPU", memory: "Memory", disk: "Disk", free: "{gigabytes} GB free", receive: "Down", send: "Up", thisPc: "PC", charging: "Charging", onBattery: "On battery", plugged: "The PC has no battery", notHere: "Not connected", batteryNone: "No device is connected", batteryFrom: "Battery knows how full your devices are",
  usage: "AI usage", usageFrom: "NOAH knows your AI limits", usageNone: "No AI is connected in NOAH", usageReading: "Reading your limits", usageGone: "Nothing known about the chosen AI", more: "Show all",
  timer: "Timer", start: "Tap to start", stop: "Tap to pause", goOn: "Tap to go on", over: "Time is up", reset: "Start over",
  openIt: "Tap to open {name}", opening: "Opening…", programs: "NOAH's programs", programsNone: "None of the chosen programs is on this PC", isOpen: "open", isClosed: "closed, tap to open",
  notices: "Notifications", noticesNone: "Nothing new", clear: "Clear all", dismiss: "Dismiss", noticesOff: "The PC's notifications can come here instead. Turn it on in Deck's settings on the PC.", openDeck: "Open Deck on the PC",
  close: "Close", here: "This screen", theme: "Background", auto: "As the device", light: "Light", dark: "Dark", awake: "Keep the screen on", awakeHint: "It does not turn off while the board is open", full: "Full screen", page: "Page {number}",
  empty: "This page is empty. Add something in Deck's window on the PC.",
  offline: "Cannot reach the PC", offlineHint: `Check the USB cable or ${WIFI}, and open Deck on the PC. This page reconnects by itself.`,
  unpaired: "This device is not paired", unpairedHint: `Open Deck on the PC, go to Devices, press "Add a device over ${WIFI}" and scan the QR code.`,
  code: "This QR code no longer works", codeHint: "Each code works once, within 5 minutes. Make a new one on the PC and scan again.",
  gone: "This button was removed",
};
export const words = (language: "th" | "en") => translator<keyof typeof th>({ th, en }, language);
export type T = ReturnType<typeof words>;
