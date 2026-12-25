import { expect, test } from "vitest";
import { arrange, KINDS, rowsOf, SIZES } from "./tile";

const one = { w: 1, h: 1 };
/** The first page of a new Deck: 15 cells. */
const first = [{ w: 2, h: 2 }, { w: 1, h: 2 }, ...Array.from({ length: 9 }, () => one)];

test("small tiles fill the gaps that large ones leave", () => {
  expect(rowsOf([], 3)).toBe(0);
  expect(rowsOf(first, 3)).toBe(5);
  expect(rowsOf([{ w: 2, h: 1 }, { w: 2, h: 1 }, one, one], 3)).toBe(2);
});

test("a phone has three columns upright and as many as fit well when it lies down", () => {
  expect(arrange(first, 380, 760, 10).columns).toBe(3);
  expect(arrange(first, 800, 330, 10).columns).toBe(5);
});

test("cells never get too low to hit, nor very tall", () => {
  const many = Array.from({ length: 30 }, () => one);
  expect(arrange(many, 700, 200, 10).h).toBeGreaterThanOrEqual(64);
  const alone = arrange([one], 380, 760, 10);
  expect(alone.h).toBeLessThan(alone.w * 1.4);
});

test("every kind has a size, and none is wider than a phone", () => {
  for (const kind of KINDS) for (const [w, h] of SIZES[kind]) expect(w <= 3 && h <= 3).toBe(true);
});
