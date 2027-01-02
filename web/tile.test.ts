import { expect, test } from "vitest";
import { across, arrange, canBe, EDGES, gapFor, joined, KINDS, landing, landingNew, places, pulled, settle, sizeAt, SIZES } from "./tile";

const one = { w: 1, h: 1 };
/** The first page of a new Deck: 15 cells. */
const first = [{ w: 2, h: 2 }, { w: 1, h: 2 }, ...Array.from({ length: 9 }, () => one)];

test("small tiles fill the gaps that large ones leave", () => {
  expect(places([], 3).rows).toBe(0);
  expect(places(first, 3).rows).toBe(5);
  const { at, rows } = places([{ w: 2, h: 1 }, { w: 2, h: 1 }, one, one], 3);
  expect(rows).toBe(2);
  expect(at.map(({ x, y }) => [x, y])).toEqual([[0, 0], [0, 1], [2, 0], [2, 1]]);
});

test("a tile is never wider than the screen", () => {
  expect(places([{ w: 6, h: 1 }, one], 3)).toEqual({ at: [{ x: 0, y: 0, w: 3, h: 1 }, { x: 0, y: 1, w: 1, h: 1 }], rows: 2 });
});

test("a phone has three columns upright and as many as fit well when it lies down", () => {
  expect(arrange(first, { width: 380, height: 760 }).columns).toBe(3);
  expect(arrange(first, { width: 800, height: 330 }).columns).toBe(5);
  expect(arrange(first, { width: 380, height: 760 }, { columns: 4 }).columns).toBe(4);
});

test("cells never get too low to hit, nor very tall", () => {
  const many = Array.from({ length: 30 }, () => one);
  expect(arrange(many, { width: 700, height: 200 }).h).toBeGreaterThanOrEqual(64);
  const alone = arrange([one], { width: 380, height: 760 });
  expect(alone.h).toBeLessThan(alone.w * 1.4);
});

test("the rows reach down to the edge of the screen", () => {
  for (const room of [{ width: 380, height: 760 }, { width: 800, height: 330 }, { width: 1180, height: 760 }, { width: 744, height: 1040 }]) {
    for (const tiles of [[one], first]) {
      const { rows, h, gap } = arrange(tiles, room);
      const left = room.height - (rows * (h + gap) - gap);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left).toBeLessThan(rows);
    }
  }
});

test("the tiles fill a tablet that is held upright", () => {
  for (const room of [{ width: 820, height: 1110 }, { width: 1024, height: 1290 }]) {
    const { columns, h, gap } = arrange(first, room);
    expect((places(first, columns, "tall").rows * (h + gap)) / room.height).toBeGreaterThan(0.9);
  }
});

test("a new tile of every kind has a size that it can have", () => {
  for (const kind of KINDS) for (const [w, h] of SIZES[kind]) expect(w <= 3 && canBe(kind, { w, h })).toBe(true);
});

const field = { columns: 5, rows: 4, w: 100, h: 80, gap: 10 };

test("an edge that is pulled past half a cell makes the tile a cell larger", () => {
  const at = { x: 1, y: 1, ...one };
  expect(pulled("button", at, "se", { x: 50, y: 0 }, field)).toEqual(at);
  expect(pulled("button", at, "se", { x: 60, y: 130 }, field)).toEqual({ x: 1, y: 1, w: 2, h: 2 });
  expect(pulled("button", { ...at, w: 3, h: 2 }, "e", { x: -900, y: 0 }, field)).toEqual({ x: 1, y: 1, w: 1, h: 2 });
  // A side takes nothing from the way across it.
  expect(pulled("button", at, "e", { x: 110, y: 900 }, field)).toEqual({ x: 1, y: 1, w: 2, h: 1 });
  // Too narrow to read; the height still follows.
  const clock = { x: 0, y: 0, w: 2, h: 1 };
  expect(pulled("clock", clock, "e", { x: -110, y: 0 }, field)).toEqual(clock);
  expect(pulled("clock", clock, "se", { x: -110, y: 90 }, field)).toEqual({ ...clock, h: 2 });
});

test("the edges on the left and above are pulled as well, and the others stay where they are", () => {
  const at = { x: 2, y: 2, w: 2, h: 2 };
  expect(pulled("button", at, "w", { x: -110, y: 0 }, field)).toEqual({ x: 1, y: 2, w: 3, h: 2 });
  expect(pulled("button", at, "n", { x: 0, y: 90 }, field)).toEqual({ x: 2, y: 3, w: 2, h: 1 });
  expect(pulled("button", at, "nw", { x: -9000, y: -9000 }, field)).toEqual({ x: 0, y: 0, w: 4, h: 4 });
  expect(pulled("button", at, "ne", { x: 110, y: -90 }, field)).toEqual({ x: 2, y: 1, w: 3, h: 3 });
  for (const edge of EDGES) {
    for (const far of [-9000, -60, 0, 60, 9000]) {
      const { x, y, w, h } = pulled("video", { x: 1, y: 1, w: 3, h: 2 }, edge, { x: far, y: far }, field);
      expect(canBe("video", { w, h })).toBe(true);
      expect(x >= 0 && y >= 0 && x + w <= 12 && y + h <= 16).toBe(true);
      if (!edge.includes("w")) expect(x).toBe(1); else expect(x + w).toBe(4);
      if (!edge.includes("n")) expect(y).toBe(1); else expect(y + h).toBe(3);
    }
  }
});

test("to the right and down the grid grows with what is pulled or carried over its edge", () => {
  const corner = { x: 4, y: 3, ...one };
  const wider = pulled("button", corner, "se", { x: 110, y: 90 }, field);
  expect(wider).toEqual({ x: 4, y: 3, w: 2, h: 2 });
  expect(across(field, wider)).toBe(6);
  expect(across(field, corner)).toBe(5);
  expect(pulled("button", corner, "se", { x: 9000, y: 9000 }, field)).toEqual({ x: 4, y: 3, w: 8, h: 8 });
  // Half of it hangs over the edge, then all of it; it is one more at a time.
  expect(landing({ x: 4.4 * 110, y: 0 }, one, field, true).x).toBe(4);
  expect(landing({ x: 4.6 * 110, y: 3.6 * 90 }, one, field, true)).toEqual({ x: 5, y: 4, ...one });
  expect(landing({ x: 9000, y: 9000 }, { w: 2, h: 2 }, field, true)).toEqual({ x: 4, y: 3, w: 2, h: 2 });
  expect(landing({ x: 9000, y: 9000 }, one, { ...field, columns: 12, rows: 16 }, true)).toEqual({ x: 11, y: 15, ...one });
});

test("a tile stays in the cell it was put in, and the rest fill the gaps", () => {
  const { at, rows } = places([one, { ...one, tall: [2, 4, 1, 1] }, one], 3, "tall");
  expect(at.map(({ x, y }) => [x, y])).toEqual([[0, 0], [2, 4], [1, 0]]);
  expect(rows).toBe(5);
  // Screens that lie down know nothing of it.
  expect(places([one, { ...one, tall: [2, 4, 1, 1] }], 3, "wide").rows).toBe(1);
});

test("a place that is gone or taken twice is not kept", () => {
  const { at } = places([{ ...one, wide: [5, 0, 1, 1] }, { ...one, wide: [1, 0, 1, 1] }, { ...one, wide: [1, 0, 1, 1] }], 3);
  expect(at.map(({ x, y }) => [x, y])).toEqual([[0, 0], [1, 0], [2, 0]]);
});

test("a tile that is moved moves nothing but what lies below it", () => {
  const at = [{ x: 0, y: 0, ...one }, { x: 1, y: 0, ...one }, { x: 0, y: 1, w: 2, h: 1 }];
  // Into a free cell.
  expect(settle(at, 0, { x: 2, y: 3, ...one }, 3)).toEqual([{ x: 2, y: 3, ...one }, at[1], at[2]]);
  // Onto one of its own size: they change places.
  expect(settle(at, 0, { x: 1, y: 0, ...one }, 3)).toEqual([at[1], at[0], at[2]]);
  // Onto one that is too large for the place it leaves.
  const next = settle(at, 0, { x: 0, y: 1, ...one }, 3);
  expect(next[0]).toEqual({ x: 0, y: 1, ...one });
  expect(next[1]).toEqual(at[1]);
  expect(next[2]).toEqual({ x: 1, y: 1, w: 2, h: 1 });
});

test("there are empty cells to put things in as long as the screen has room", () => {
  const phone = { width: 380, height: 760 };
  const grid = arrange([one], phone);
  expect(grid.rows).toBeGreaterThan(3);
  expect(grid.rows * (grid.h + grid.gap) - grid.gap).toBeLessThanOrEqual(phone.height);
  expect(arrange([one], phone, { rows: 9 }).rows).toBe(9);
  expect(arrange(first, phone, { rows: 2 }).rows).toBe(5);
});

test("a tile lands in the nearest cell and never hangs over the edge", () => {
  const grid = { columns: 4, rows: 5, w: 100, h: 80, gap: 10 };
  expect(landing({ x: 160, y: 50 }, one, grid)).toEqual({ x: 1, y: 1, ...one });
  expect(landing({ x: 900, y: 900 }, { w: 2, h: 2 }, grid)).toEqual({ x: 2, y: 3, w: 2, h: 2 });
  expect(landing({ x: -50, y: -50 }, { w: 9, h: 1 }, grid)).toEqual({ x: 0, y: 0, w: 4, h: 1 });
});

test("a new tile takes a size that fits the cell it was asked for", () => {
  const taken = [{ x: 2, y: 0, ...one }];
  expect(sizeAt("mic", { x: 0, y: 0 }, taken, 3)).toEqual({ w: 2, h: 2 });
  expect(sizeAt("mic", { x: 1, y: 0 }, taken, 3)).toEqual(one);
  expect(sizeAt("clock", { x: 1, y: 0 }, taken, 3)).toBeNull();
});

test("a new tile lands around the pointer, and smaller where only that fits", () => {
  const grid = { columns: 4, rows: 4, w: 100, h: 100, gap: 10 };
  // The middle of the four cells in the corner.
  expect(landingNew("mic", { x: 105, y: 105 }, [], grid)).toEqual({ x: 0, y: 0, w: 2, h: 2 });
  // One cell is left between two others.
  const taken = [{ x: 0, y: 0, w: 1, h: 4 }, { x: 2, y: 0, w: 2, h: 4 }];
  expect(landingNew("mic", { x: 160, y: 380 }, taken, grid)).toEqual({ x: 1, y: 3, ...one });
  // Nothing is free there, so it takes its own size and the others make room.
  expect(landingNew("mic", { x: 325, y: 105 }, taken, grid)).toEqual({ x: 2, y: 0, w: 2, h: 2 });
  // Never wider than the page.
  expect(landingNew("clock", { x: 50, y: 50 }, [], { ...grid, columns: 2 })).toEqual({ x: 0, y: 0, w: 2, h: 1 });
});

test("the others make room for a new tile", () => {
  const at = [{ x: 0, y: 0, ...one }, { x: 1, y: 0, ...one }];
  const next = joined(at, { x: 0, y: 0, ...one }, 2);
  expect(next).toHaveLength(3);
  expect(next[2]).toEqual({ x: 0, y: 0, ...one });
  expect(next[1]).toEqual(at[1]);
  expect(next[0]).toEqual({ x: 0, y: 1, ...one });
});

test("the first gap that is large enough is found row by row", () => {
  expect(gapFor(one, [], 3)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  const { at } = places(first, 3);
  expect(gapFor(one, at, 3)).toEqual({ x: 0, y: 5, w: 1, h: 1 });
  // The gap beside the first is too narrow, so it goes below both.
  expect(gapFor({ w: 2, h: 1 }, [{ x: 0, y: 0, w: 2, h: 1 }], 3)).toEqual({ x: 0, y: 1, w: 2, h: 1 });
  expect(gapFor({ w: 6, h: 1 }, [undefined], 3)).toEqual({ x: 0, y: 0, w: 3, h: 1 });
});
