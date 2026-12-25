import { expect, test } from "vitest";
import { deviceName } from "./api";
import { limitName, resetText } from "./usage";

const limit = (usedPercent: number, minutes: number | null = 300, scope: string | null = null) => ({ usedPercent, minutes, scope, resetsAt: null });

test("limits are named by their span", () => {
  expect(limitName(limit(1), "th")).toBe("5 ชั่วโมง");
  expect(limitName(limit(1, 10080, "Opus"), "en")).toBe("Opus 7 days");
  expect(limitName(limit(1, null), "th")).toBe("โควตา");
  expect(resetText(null, 0, "th")).toBeUndefined();
  expect(resetText(864e5 * 9, 0, "en")).toMatch(/^Resets .*Jan/);
});

test("devices are told apart as far as browsers let us", () => {
  expect(deviceName("Mozilla/5.0 (Linux; Android 10; K) Mobile Safari", 5)).toBe("Android");
  expect(deviceName("Mozilla/5.0 (Linux; Android 10; K) Safari", 5)).toBe("Android tablet");
  expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 5)).toBe("iPad");
  expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 0)).toBe("Mac");
});
