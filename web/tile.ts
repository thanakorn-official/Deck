/** What a page is made of and where it goes, for the phone and the window alike: both must show the same grid. */
export const KINDS = ["button", "mic", "volume", "clock", "media", "system", "battery", "usage", "timer"] as const;
export type Kind = (typeof KINDS)[number];
export type Swipe = "left" | "right" | "up" | "down";
export interface Size { w: number; h: number }
/** What is left of a screen for a page, in its own pixels. */
export interface Room { width: number; height: number }
export interface Grid { columns: number; w: number; h: number; gap: number }

/** The smallest sizes in which each kind can be read and hit; the first is what a new one gets. */
export const SIZES: Record<Kind, readonly (readonly [number, number])[]> = {
  button: [[1, 1]],
  mic: [[2, 2], [1, 1]],
  volume: [[1, 2], [2, 1]],
  clock: [[3, 1], [2, 1]],
  media: [[3, 1], [2, 2]],
  system: [[2, 1]],
  battery: [[1, 1]],
  usage: [[2, 2], [3, 1]],
  timer: [[1, 1]],
};
export const HIGHEST = 8;
export const COLUMNS = { fewest: 2, most: 12 } as const;

export const canBe = (kind: Kind, { w, h }: Size): boolean => SIZES[kind].some(([least, low]) => w >= least && h >= low);

/** Where each tile goes: to the first gap it fits, row by row. One that is wider than the grid is made as wide. */
export function places(tiles: readonly Size[], columns: number): { at: (Size & { x: number; y: number })[]; rows: number } {
  const taken: boolean[][] = [];
  const free = (x: number, y: number, w: number, h: number) => {
    for (let row = y; row < y + h; row++) for (let column = x; column < x + w; column++) if (taken[row]?.[column]) return false;
    return true;
  };
  const at = tiles.map((tile) => {
    const { h } = tile;
    const w = Math.min(tile.w, columns);
    for (let cell = 0; ; cell++) {
      const x = cell % columns;
      const y = Math.floor(cell / columns);
      if (x + w > columns || !free(x, y, w, h)) continue;
      for (let row = y; row < y + h; row++) for (let column = x; column < x + w; column++) (taken[row] ??= [])[column] = true;
      return { x, y, w, h };
    }
  });
  return { at, rows: taken.length };
}

const LOWEST = 64;
/** Higher than this, a cell only looks empty. */
const TALLEST = 1.35;
/** Narrower than this, the name of a button is cut off. */
const NARROW = 104;

export const isWide = ({ width, height }: Room): boolean => width > height;
const gapOf = ({ width, height }: Room) => (width >= 700 && height >= 420 ? 14 : height < 340 ? 7 : 10);

/** The grid of a page on a screen: the columns that were chosen for it, or those that fill it best. A phone held
    upright has three unless something else was chosen. */
export function arrange(tiles: readonly Size[], room: Room, chosen?: number): Grid {
  const gap = gapOf(room);
  const fit = (columns: number) => {
    const { at, rows: used } = places(tiles, columns);
    const rows = Math.max(1, used);
    const cells = at.reduce((sum, tile) => sum + tile.w * tile.h, 0);
    const w = (room.width - gap * (columns - 1)) / columns;
    const space = (room.height - gap * (rows - 1)) / rows;
    const h = Math.floor(Math.max(LOWEST, Math.min(space, w * TALLEST)));
    const odd = Math.abs(Math.log(w / h)) + 3 * (1 - cells / (columns * rows)) + (w < NARROW ? 0.4 : 0) + (space < LOWEST ? 5 : 0);
    return { columns, w, h, gap, odd };
  };
  const choices = chosen ? [chosen] : room.width < 600 && !isWide(room) ? [3] : [3, 4, 5, 6, 7, 8];
  const { odd: _, ...best } = choices.map(fit).reduce((best, next) => (next.odd < best.odd ? next : best));
  return best;
}

/** How long that many cells are, with the gaps between them. */
export const span = (count: number, cell: number, gap: number): number => count * cell + (count - 1) * gap;

/** The size a tile gets when one of its edges is pulled this far, in the pixels of the screen. */
export function pulled(kind: Kind, from: Size, by: { x: number; y: number }, grid: Grid): Size | null {
  const cells = (count: number, cell: number, far: number, most: number) =>
    Math.min(most, Math.max(1, Math.round((span(count, cell, grid.gap) + far + grid.gap) / (cell + grid.gap))));
  const size = { w: cells(from.w, grid.w, by.x, grid.columns), h: cells(from.h, grid.h, by.y, HIGHEST) };
  return canBe(kind, size) ? size : null;
}
