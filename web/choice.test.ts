import { expect, test } from "vitest";
import { allFit, called, chooser, batteries, limitKey, limitName, list, used, type Device, type Plan } from "./choice";

const limit = (usedPercent: number, minutes: number | null = 300, scope: string | null = null) => ({ usedPercent, minutes, scope, resetsAt: null });
const claude: Plan = { id: "claude", name: "Claude Code", limits: [limit(20), limit(60, 10080)] };
const codex: Plan = { id: "codex", name: "Codex", limits: [limit(5)] };
const away: Plan = { id: "gemini", name: "Gemini CLI", limits: [] };

test("limits are named by their span", () => {
  expect(limitName(limit(1), "th")).toBe("5 ชั่วโมง");
  expect(limitName(limit(1, 10080, "Opus"), "en")).toBe("Opus 7 days");
  expect(limitName(limit(1, null), "th")).toBe("โควตา");
});

test("a tile shows every plan until it is told which", () => {
  const rows = (of: string[]) => used([claude, codex, away], of, "en").map(({ name, percent }) => [name, percent]);
  expect(rows([])).toEqual([["Claude", 60], ["Codex", 5]]);
  expect(rows(["codex"])).toEqual([["Codex", 5]]);
  expect(rows([limitKey(claude, claude.limits[0]!), "codex"])).toEqual([["5 hours", 20], ["Codex", 5]]);
  expect(rows(["gone"])).toEqual([]);
});

test("batteries are this PC's own and those that Battery knows", () => {
  const device = (id: string, more: Partial<Device> = {}): Device => ({ id, name: id, kind: "mouse", level: 50, charging: false, away: false, ...more });
  const devices = [device("laptop", { kind: "laptop" }), device("m"), device("old", { away: true })];
  const own = { level: 80, charging: true };
  const ids = (of: string[], pc: typeof own | null = own) => batteries(pc, devices, of, "PC").map(({ id }) => id);
  expect(ids(["*"])).toEqual(["pc", "m"]);
  expect(ids(["*"], null)).toEqual(["m"]);
  expect(ids(["old"])).toEqual(["old"]);
  expect(ids(["pc"])).toEqual(["pc"]);
});

test("the volume and the microphone have a place to choose the device where a finger can hit it", () => {
  expect(chooser("mic", 250, 230, false)).toBe("row");
  expect(chooser("mic", 80, 90, false)).toBeNull();
  // High enough: a row of its own. Else beside the key below, so that the slider keeps its length.
  expect(chooser("volume", 180, 440, false)).toBe("row");
  expect(chooser("volume", 87, 214, false)).toBe("corner");
  expect(chooser("volume", 60, 214, false)).toBeNull();
  expect(chooser("volume", 340, 121, true)).toBe("row");
  expect(chooser("volume", 213, 121, true)).toBe("row");
  expect(chooser("volume", 440, 76, true)).toBe("corner");
  expect(chooser("volume", 190, 76, true)).toBeNull();
});

test("rows get narrower before they lose their bars, and only then are some left out", () => {
  expect(list(2, 110, 90)).toEqual({ columns: 1, tracks: true, fits: 2 });
  expect(list(4, 240, 90)).toEqual({ columns: 2, tracks: true, fits: 4 });
  expect(list(3, 110, 90)).toEqual({ columns: 1, tracks: false, fits: 3 });
  expect(list(9, 110, 90)).toEqual({ columns: 1, tracks: false, fits: 3 });
});

test("the name of a speaker is split into what it is and what it belongs to", () => {
  expect(called("Speakers (Realtek(R) Audio)")).toEqual({ title: "Speakers", from: "Realtek(R) Audio" });
  expect(called("Headphones (2- WH-1000XM4)")).toEqual({ title: "Headphones", from: "WH-1000XM4" });
  expect(called("CABLE Output")).toEqual({ title: "CABLE Output", from: "" });
});

test("the devices are listed on the tile only if all of them fit", () => {
  expect(allFit(3, 300, 176)).toBe(true);
  expect(allFit(3, 300, 170)).toBe(false);
  expect(allFit(1, 120, 300)).toBe(false);
  expect(allFit(0, 300, 300)).toBe(false);
});
