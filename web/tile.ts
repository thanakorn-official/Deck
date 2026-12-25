/** What a page is made of, for the phone and the window alike. */
export const KINDS = ["button", "mic", "volume", "clock", "media", "system", "battery", "usage", "timer"] as const;
export type Kind = (typeof KINDS)[number];
export type Swipe = "left" | "right" | "up" | "down";
export interface Size { w: number; h: number }

/** The sizes in which each kind is still easy to read and to hit; the first is what a new one gets. */
export const SIZES: Record<Kind, readonly (readonly [number, number])[]> = {
  button: [[1, 1], [2, 1], [1, 2], [2, 2]],
  mic: [[2, 2], [1, 1], [2, 1], [3, 1], [3, 2]],
  volume: [[1, 2], [1, 3], [2, 1], [3, 1]],
  clock: [[3, 1], [2, 1], [2, 2]],
  media: [[3, 1], [2, 2], [3, 2]],
  system: [[2, 1], [3, 1], [2, 2]],
  battery: [[1, 1], [2, 1]],
  usage: [[2, 2], [3, 2], [3, 1]],
  timer: [[1, 1], [2, 1], [1, 2], [2, 2]],
};

/** How many rows a grid with `grid-auto-flow: dense` makes of these tiles: each goes to the first gap it fits. */
export function rowsOf(tiles: readonly Size[], columns: number): number {
  const taken: boolean[][] = [];
  const free = (x: number, y: number, { w, h }: Size) => {
    for (let row = y; row < y + h; row++) for (let column = x; column < x + w; column++) if (taken[row]?.[column]) return false;
    return true;
  };
  for (const tile of tiles) {
    for (let at = 0; ; at++) {
      const x = at % columns;
      const y = Math.floor(at / columns);
      if (x + tile.w > columns || !free(x, y, tile)) continue;
      for (let row = y; row < y + tile.h; row++) for (let column = x; column < x + tile.w; column++) (taken[row] ??= [])[column] = true;
      break;
    }
  }
  return taken.length;
}

const LOWEST = 64;
/** Higher than this, a cell only looks empty. */
const TALLEST = 1.35;
/** Narrower than this, the name of a button is cut off. */
const NARROW = 104;

/** The number of columns that fills a screen best, and how large a cell is then. A phone held upright always has
    three, as in the window. */
export function arrange(tiles: readonly Size[], width: number, height: number, gap: number) {
  const cells = tiles.reduce((sum, tile) => sum + tile.w * tile.h, 0);
  const fit = (columns: number) => {
    const rows = Math.max(1, rowsOf(tiles, columns));
    const w = (width - gap * (columns - 1)) / columns;
    const room = (height - gap * (rows - 1)) / rows;
    const h = Math.max(LOWEST, Math.min(room, w * TALLEST));
    const odd = Math.abs(Math.log(w / h)) + 3 * (1 - cells / (columns * rows)) + (w < NARROW ? 0.4 : 0) + (room < LOWEST ? 5 : 0);
    return { columns, w, h, odd };
  };
  const choices = width < 600 && height > width ? [3] : [3, 4, 5, 6, 7, 8];
  return choices.map(fit).reduce((best, next) => (next.odd < best.odd ? next : best));
}
