import type { Language } from "../words";
import type { Limit, Plan } from "./api";

/** The fullest limit of each plan, which is the one that stops work first. */
export const fullest = (plans: readonly Plan[] | null) =>
  (plans ?? []).filter((plan) => plan.limits.length > 0)
    .map((plan) => ({ id: plan.id, name: plan.name.split(" ")[0] ?? plan.name, percent: Math.max(...plan.limits.map((limit) => limit.usedPercent)) }));

const WORDS = {
  th: { quota: "โควตา", hours: "ชั่วโมง", days: "วัน", resets: "รีเซ็ต" },
  en: { quota: "Quota", hours: "hours", days: "days", resets: "Resets" },
} as const;

export function limitName({ scope, minutes }: Limit, language: Language): string {
  const words = WORDS[language];
  const span = minutes === null ? words.quota : minutes % 1440 ? `${Math.round(minutes / 60)} ${words.hours}` : `${minutes / 1440} ${words.days}`;
  return scope ? `${scope} ${span}` : span;
}

export function resetText(at: number | null, now: number, language: Language): string | undefined {
  if (at === null) return undefined;
  const soon = at - now < 864e5;
  const time = new Date(at).toLocaleString(language, soon ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" });
  return `${WORDS[language].resets} ${time}`;
}
