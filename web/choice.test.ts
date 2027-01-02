import { expect, test } from "vitest";
import { allFit, bands, batteries, called, limitKey, limitName, naming, shortly, shortName, stands, used, type Device, type Plan } from "./choice";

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
  expect(shortName({ id: "copilot", name: "GitHub Copilot CLI", limits: [] })).toBe("Copilot");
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

test("the volume names its speaker, on a key where a finger can hit it", () => {
  expect(naming(115, 220, false)).toBe("key");
  expect(naming(115, 160, false)).toBe("words");
  expect(naming(115, 120, false)).toBeNull();
  // Lying, it is the height that runs out first.
  expect(naming(370, 220, true)).toBe("key");
  expect(naming(240, 90, true)).toBe("words");
  expect(naming(120, 90, true)).toBeNull();
});

test("figures go side by side before they get low, and only then are some left out", () => {
  expect(bands(2, 115, 105)).toEqual({ columns: 1, fits: 2 });
  expect(bands(4, 240, 105)).toEqual({ columns: 2, fits: 4 });
  expect(bands(4, 115, 105)).toEqual({ columns: 1, fits: 4 });
  expect(bands(9, 115, 105)).toEqual({ columns: 1, fits: 4 });
});

test("the statues stand as large as they can be, and all of them if they fit", () => {
  const how = (count: number, width: number, height: number) => { const { columns, rows, fits } = stands(count, width, height); return [columns, rows, fits]; };
  expect(how(8, 370, 220)).toEqual([4, 2, 8]);
  // High enough for four shelves, but then they would be small.
  expect(how(8, 560, 500)).toEqual([4, 2, 8]);
  expect(how(4, 240, 105)).toEqual([3, 1, 3]);
  expect(how(1, 115, 105)).toEqual([1, 1, 1]);
  for (const [count, width, height] of [[9, 370, 220], [3, 700, 300], [10, 115, 400]] as const) {
    const { columns, rows, unit } = stands(count, width, height);
    expect(unit).toBeGreaterThan(8);
    expect(unit * 2.65).toBeLessThanOrEqual(width / columns);
    expect(unit * 3.2).toBeLessThanOrEqual(height / rows - 32);
  }
});

test("the name of a speaker is split into what it is and what it belongs to", () => {
  expect(called("Speakers (Realtek(R) Audio)")).toEqual({ title: "Speakers", from: "Realtek(R) Audio" });
  expect(called("Headphones (2- WH-1000XM4)")).toEqual({ title: "Headphones", from: "WH-1000XM4" });
  expect(called("CABLE Output")).toEqual({ title: "CABLE Output", from: "" });
  expect(called("Speaker (Laptop) (Realtek(R) Audio)")).toEqual({ title: "Speaker (Laptop)", from: "Realtek(R) Audio" });
  expect(called("Left) speaker (")).toEqual({ title: "Left) speaker (", from: "" });
});

test("the devices are listed on the tile only if all of them fit", () => {
  expect(allFit(3, 300, 162)).toBe(true);
  expect(allFit(3, 300, 160)).toBe(false);
  expect(allFit(1, 120, 300)).toBe(false);
  expect(allFit(0, 300, 300)).toBe(false);
});

test("a key for one microphone is named so that it can be told from the others", () => {
  expect(shortly("Microphone (Blue Yeti)")).toBe("Blue Yeti");
  expect(shortly("ไมโครโฟน (2- USB Audio Device)")).toBe("USB Audio Device");
  expect(shortly("Headset Microphone (WH-1000XM4)")).toBe("WH-1000XM4");
  expect(shortly("CABLE Output (VB-Audio Virtual Cable)")).toBe("CABLE Output");
  expect(shortly("Microphone")).toBe("Microphone");
  // Named by its owner in Windows.
  expect(shortly("Speaker (Laptop) (Realtek(R) Audio)")).toBe("Laptop");
  expect(shortly("Microphone (Razer) (2- Razer Seiren Mini)")).toBe("Razer");
  expect(shortly("Kitchen (Realtek(R) Audio)")).toBe("Kitchen");
});
