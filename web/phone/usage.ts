import type { Language } from "../words";

export function resetText(at: number | null, now: number, language: Language): string | undefined {
  if (at === null) return undefined;
  const soon = at - now < 864e5;
  const time = new Date(at).toLocaleString(language, soon ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" });
  return `${language === "th" ? "รีเซ็ต" : "Resets"} ${time}`;
}
