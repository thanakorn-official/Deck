import { expect, test } from "vitest";
import { clockText, dayKey, isDue, left, recall, recallAlarm, recallWatch, remember, spent, tapped, tappedWatch, type Timer } from "./timer";

const full = 60_000;

test("a tap starts, stops and goes on where it stopped", () => {
  const running = tapped({ step: "still", left: full }, full, 1000);
  expect(left(running, 11_000)).toBe(50_000);
  const stopped = tapped(running, full, 11_000);
  expect(left(tapped(stopped, full, 99_000), 100_000)).toBe(49_000);
  expect(tapped({ step: "over" }, full, 0)).toEqual({ step: "still", left: full });
});

test("a running timer is found again, one that ended or was changed starts anew", () => {
  const running: Timer = { step: "running", end: 5000 };
  expect(recall(remember(running, full), full, 1000)).toEqual(running);
  const fresh = { step: "still", left: full };
  expect(recall(remember(running, full), full, 6000)).toEqual(fresh);
  expect(recall(remember(running, 1), full, 1000)).toEqual(fresh);
  for (const broken of [null, "{", "3", "[]"]) expect(recall(broken, full, 0)).toEqual(fresh);
});

test("the time is written as on a clock", () => {
  expect([0, 900, 61_000, 3_600_000].map(clockText)).toEqual(["00:00", "00:01", "01:01", "1:00:00"]);
});

test("an alarm rings in its minute, once a day", () => {
  const at = (hours: number, minutes: number) => new Date(2027, 0, 2, hours, minutes, 30);
  expect(isDue("07:05", at(7, 5), null)).toBe(true);
  expect(isDue("07:05", at(7, 5), dayKey(at(1, 0)))).toBe(false);
  expect(isDue("07:05", at(7, 5), "2027-1-1")).toBe(true);
  expect(isDue("07:05", at(7, 6), null)).toBe(false);
  expect(isDue("07:05", at(19, 5), null)).toBe(false);
  for (const broken of [null, "{", "3"]) expect(recallAlarm(broken)).toEqual({ on: true, rung: null });
  expect(recallAlarm(JSON.stringify({ on: false, rung: "2027-1-1" }))).toEqual({ on: false, rung: "2027-1-1" });
});

test("a stopwatch counts on from where it stood, also after the page was closed", () => {
  const runs = tappedWatch({ since: null, spent: 0 }, 1000);
  expect(spent(recallWatch(JSON.stringify(runs)), 4000)).toBe(3000);
  const stands = tappedWatch(runs, 5000);
  expect(spent(tappedWatch(stands, 9000), 10_000)).toBe(5000);
  for (const broken of [null, "{", "3"]) expect(recallWatch(broken)).toEqual({ since: null, spent: 0 });
});
