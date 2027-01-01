/** The days of a month, as a calendar on the wall has them. */
import type { Language } from "./words";

/** The day a week begins with: in Thailand it is Sunday. */
export const firstDay = (language: Language): 0 | 1 => (language === "th" ? 0 : 1);

/** Week by week, with null for the days of other months. */
export function weeksOf(year: number, month: number, first: 0 | 1): (number | null)[][] {
  const before = (new Date(year, month, 1).getDay() - first + 7) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((before + days) / 7) * 7 }, (_, index) => (index < before || index >= before + days ? null : index - before + 1));
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

const place = (language: Language) => (language === "th" ? "th-TH" : "en-GB");
export const monthName = (year: number, month: number, language: Language) => new Date(year, month, 1).toLocaleDateString(place(language), { month: "long", year: "numeric" });
/** Short and whole, from the first day of the week on. */
export function dayNames(language: Language): { short: string; long: string }[] {
  return Array.from({ length: 7 }, (_, index) => {
    // The 7th of January 2024 was a Sunday.
    const day = new Date(2024, 0, 7 + firstDay(language) + index);
    return { short: day.toLocaleDateString(place(language), { weekday: language === "th" ? "narrow" : "short" }).slice(0, 2), long: day.toLocaleDateString(place(language), { weekday: "long" }) };
  });
}
