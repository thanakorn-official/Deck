/** Texts by language, with `{name}` for what goes in. */
export type Language = "th" | "en";
type Values = Record<string, string | number>;

export function translator<K extends string>(texts: Record<Language, Record<K, string>>, language: Language) {
  return (key: K, values: Values = {}) => texts[language][key].replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}

/** Why a press did nothing, on the phone and in the window alike. */
export type Failure = "missing" | "refused" | "noDevice" | "deviceGone" | "notInstalled" | "noScreen" | "windowGone";
export const failures: Record<Language, Record<Failure, string>> = {
  th: {
    missing: "ไม่เจอโปรแกรมนี้ในคอม เลือกไฟล์ใหม่ในหน้าต่าง Deck",
    refused: "Windows ไม่ทำตามปุ่มนี้ ถ้าหน้าต่างข้างหน้าเปิดแบบผู้ดูแลระบบ ให้สลับไปหน้าต่างอื่นก่อน",
    noDevice: "คอมไม่มีไมค์หรือลำโพงให้สั่ง",
    deviceGone: "ใช้ตัวนี้ไม่ได้แล้ว อาจถูกถอดออก ลองเลือกใหม่",
    notInstalled: "คอมนี้ยังไม่ได้ติดตั้งโปรแกรมนี้ ติดตั้งจาก NOAH ก่อน",
    noScreen: "จอนี้ให้โปรแกรมปรับความสว่างไม่ได้",
    windowGone: "หน้าต่างนี้ปิดไปแล้ว หรือ Windows ไม่ให้สลับไป",
  },
  en: {
    missing: "This program is not on the PC. Choose its file again in Deck's window.",
    refused: "Windows did not take it. If the window in front runs as administrator, switch to another one first.",
    noDevice: "The PC has no microphone or speaker for this.",
    deviceGone: "It cannot be used any more. It may be unplugged. Choose again.",
    notInstalled: "This program is not on the PC. Get it from NOAH first.",
    noScreen: "This screen does not let programs set its brightness.",
    windowGone: "This window is closed, or Windows did not let it come to the front.",
  },
};
export const isFailure = (text: unknown): text is Failure => typeof text === "string" && text in failures.en;
