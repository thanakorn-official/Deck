import { clock, day } from "@noah/ui";
import type { Language } from "../words";

export function resetText(at: number | null, now: number, language: Language): string | undefined {
  if (at === null) return undefined;
  return `${language === "th" ? "รีเซ็ต" : "Resets"} ${at - now < 864e5 ? clock(at, language) : day(at, language)}`;
}
