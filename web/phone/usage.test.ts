import { expect, test } from "vitest";
import { deviceName } from "./api";
import { resetText } from "./usage";

test("a limit says when it starts anew", () => {
  expect(resetText(null, 0, "th")).toBeUndefined();
  expect(resetText(864e5 * 9, 0, "en")).toMatch(/^Resets .*Jan/);
  // 24 hours in both languages.
  expect(resetText(new Date(2026, 0, 5, 21, 5).getTime(), new Date(2026, 0, 5, 20, 0).getTime(), "en")).toBe("Resets 21:05");
});

test("devices are told apart as far as browsers let us", () => {
  expect(deviceName("Mozilla/5.0 (Linux; Android 10; K) Mobile Safari", 5)).toBe("Android");
  expect(deviceName("Mozilla/5.0 (Linux; Android 10; K) Safari", 5)).toBe("Android tablet");
  expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 5)).toBe("iPad");
  expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 0)).toBe("Mac");
});
