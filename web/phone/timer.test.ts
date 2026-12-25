import { expect, test } from "vitest";
import { clockText, left, recall, remember, tapped, type Timer } from "./timer";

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
