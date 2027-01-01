import { expect, test } from "vitest";
import { dayNames, monthName, weeksOf } from "./month";

test("the weeks of a month begin with the day the language begins with", () => {
  // The 1st of January 2027 is a Friday.
  const thai = weeksOf(2027, 0, 0);
  expect(thai[0]).toEqual([null, null, null, null, null, 1, 2]);
  expect(thai.at(-1)).toEqual([31, null, null, null, null, null, null]);
  expect(weeksOf(2027, 0, 1)[0]).toEqual([null, null, null, null, 1, 2, 3]);
  // Four whole weeks.
  expect(weeksOf(2027, 1, 1)).toHaveLength(4);
  expect(weeksOf(2028, 1, 0).flat().filter(Boolean)).toHaveLength(29);
});

test("months and days are named in the language, in Thai by the Buddhist year", () => {
  expect(monthName(2027, 0, "th")).toContain("2570");
  expect(monthName(2027, 0, "en")).toBe("January 2027");
  expect(dayNames("en").map(({ short }) => short)).toEqual(["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]);
  expect(dayNames("th")[0]?.long).toBe("วันอาทิตย์");
});
