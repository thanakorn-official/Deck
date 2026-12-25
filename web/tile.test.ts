import { expect, test } from "vitest";
import { arrange, canBe, KINDS, places, pulled, SIZES } from "./tile";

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
  expect(arrange(first, { width: 380, height: 760 }, 4).columns).toBe(4);
});

test("cells never get too low to hit, nor very tall", () => {
  const many = Array.from({ length: 30 }, () => one);
  expect(arrange(many, { width: 700, height: 200 }).h).toBeGreaterThanOrEqual(64);
  const alone = arrange([one], { width: 380, height: 760 });
  expect(alone.h).toBeLessThan(alone.w * 1.4);
});

test("a new tile of every kind has a size that it can have", () => {
  for (const kind of KINDS) for (const [w, h] of SIZES[kind]) expect(w <= 3 && canBe(kind, { w, h })).toBe(true);
});

test("an edge that is pulled past half a cell makes the tile a cell larger", () => {
  const grid = { columns: 5, w: 100, h: 80, gap: 10 };
  expect(pulled("button", one, { x: 50, y: 0 }, grid)).toEqual({ w: 1, h: 1 });
  expect(pulled("button", one, { x: 60, y: 130 }, grid)).toEqual({ w: 2, h: 2 });
  expect(pulled("button", { w: 3, h: 2 }, { x: -900, y: 0 }, grid)).toEqual({ w: 1, h: 2 });
  expect(pulled("button", one, { x: 9000, y: 9000 }, grid)).toEqual({ w: 5, h: 8 });
  // Too narrow to read.
  expect(pulled("clock", { w: 2, h: 1 }, { x: -110, y: 0 }, grid)).toBeNull();
});
