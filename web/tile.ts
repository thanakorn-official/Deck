/** What a page is made of and where it goes, for the phone and the window alike: both must show the same grid. */
export const KINDS = ["button", "mic", "volume", "output", "input", "brightness", "clock", "month", "media", "video", "system", "battery", "usage", "timer", "stopwatch", "note", "notices", "programs", "windows"] as const;
export type Kind = (typeof KINDS)[number];
export type Swipe = "left" | "right" | "up" | "down";
export interface Size { w: number; h: number }
/** What is left of a screen for a page, in its own pixels. */
export interface Room { width: number; height: number }
export interface Grid { columns: number; rows: number; w: number; h: number; gap: number }
export interface Spot { x: number; y: number }
export type Box = Spot & Size;
/** Where the user put a tile: x, y, w and h. */
export type Lying = readonly [number, number, number, number];
/** A tile as far as the grid cares: its size, and where it was put on screens that lie down or stand up. */
export interface Placed extends Size { wide?: Lying; tall?: Lying }
/** What the user chose for a page on such screens; the rest is worked out. */
export interface Shape { columns?: number | undefined; rows?: number | undefined }

/** The smallest sizes in which each kind can be read and hit; the first is what a new one gets. */
export const SIZES: Record<Kind, readonly (readonly [number, number])[]> = {
  button: [[1, 1]],
  mic: [[2, 2], [1, 1]],
  volume: [[1, 2], [2, 1]],
  output: [[2, 1], [1, 1]],
  input: [[2, 1], [1, 1]],
  brightness: [[1, 2], [2, 1]],
  clock: [[3, 1], [2, 1]],
  month: [[3, 3], [2, 2]],
  media: [[3, 1], [2, 2]],
  video: [[3, 2], [2, 1]],
  system: [[2, 1], [1, 1]],
  battery: [[2, 1], [1, 1]],
  usage: [[2, 2], [1, 1]],
  timer: [[1, 1]],
  stopwatch: [[1, 1]],
  note: [[2, 1], [1, 1]],
  notices: [[3, 2], [2, 2], [1, 1]],
  programs: [[3, 2], [2, 1], [1, 1]],
  windows: [[3, 2], [2, 2], [1, 1]],
};
export const HIGHEST = 8;
export const COLUMNS = { fewest: 2, most: 12 } as const;
export const ROWS = { fewest: 1, most: 16 } as const;

export const canBe = (kind: Kind, { w, h }: Size): boolean => SIZES[kind].some(([least, low]) => w >= least && h >= low);

const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const isFree = (box: Box, taken: readonly (Box | undefined)[]) => !taken.some((one) => one && meet(one, box));
const lowest = (at: readonly Box[]) => at.reduce((rows, { y, h }) => Math.max(rows, y + h), 0);

/** The first gap that is large enough, row by row. What is wider than the grid is made as wide. */
export function gapFor({ w, h }: Size, taken: readonly (Box | undefined)[], columns: number): Box {
  for (let cell = 0; ; cell++) {
    const box = { x: cell % columns, y: Math.floor(cell / columns), w: Math.min(w, columns), h };
    if (box.x + box.w <= columns && isFree(box, taken)) return box;
  }
}

/** Where each tile goes: where the user put it, and otherwise to the first gap it fits. */
export function places(tiles: readonly Placed[], columns: number, lying: "wide" | "tall" = "wide"): { at: Box[]; rows: number } {
  const at: (Box | undefined)[] = tiles.map(() => undefined);
  tiles.forEach((tile, index) => {
    const spot = tile[lying];
    if (!spot) return;
    const box = { x: spot[0], y: spot[1], w: spot[2], h: spot[3] };
    if (box.x + box.w <= columns && isFree(box, at)) at[index] = box;
  });
  tiles.forEach((tile, index) => { at[index] ??= gapFor(tile, at, columns); });
  const all = at as Box[];
  return { at: all, rows: lowest(all) };
}

/** Puts one tile into a place, whatever lies there. Every other tile stays where it is, but for those below it:
    they take the place it left, or else the nearest free one. */
export function settle(at: readonly Box[], index: number, to: Box, columns: number): Box[] {
  const left = at[index];
  const next: (Box | undefined)[] = at.map((box, other) => (other === index ? to : meet(box, to) ? undefined : box));
  at.forEach((box, other) => {
    if (next[other]) return;
    const home = left && { ...box, x: left.x, y: left.y };
    if (home && home.x + home.w <= columns && home.y + home.h <= left.y + left.h && home.x + home.w <= left.x + left.w && isFree(home, next)) { next[other] = home; return; }
    let best: Box | undefined;
    let least = Infinity;
    for (let y = 0; y < ROWS.most + HIGHEST; y++) {
      for (let x = 0; x + box.w <= columns; x++) {
        const far = Math.abs(x - box.x) + Math.abs(y - box.y);
        if (far < least && isFree({ ...box, x, y }, next)) { best = { ...box, x, y }; least = far; }
      }
    }
    next[other] = best ?? { ...box, y: lowest(next.filter((one) => one !== undefined)) };
  });
  return next as Box[];
}

const LOWEST = 64;
/** Higher than this, a cell only looks empty. */
const TALLEST = 1.35;
/** Narrower than this, the name of a button is cut off. */
const NARROW = 104;

export const isWide = ({ width, height }: Room): boolean => width > height;
const gapOf = ({ width, height }: Room) => (width >= 700 && height >= 420 ? 14 : height < 340 ? 7 : 10);

/** The grid of a page on a screen: the columns that were chosen for it, or those that fill it best. A phone held
    upright has three unless something else was chosen. Rows that still fit below the last tile belong to it too, so
    that there is somewhere to put things, and all of them together reach down to the edge of the screen. */
export function arrange(tiles: readonly Placed[], room: Room, chosen: Shape = {}): Grid {
  const gap = gapOf(room);
  const lying = isWide(room) ? "wide" : "tall";
  const fit = (columns: number) => {
    const { at, rows: used } = places(tiles, columns, lying);
    const least = Math.max(1, used, chosen.rows ?? 0);
    const cells = at.reduce((sum, tile) => sum + tile.w * tile.h, 0);
    const w = (room.width - gap * (columns - 1)) / columns;
    const space = (room.height - gap * (least - 1)) / least;
    const high = Math.max(LOWEST, Math.min(space, w * TALLEST));
    // One more row than fits makes all of them a little lower, unless it would only just have been too many.
    const rows = chosen.rows ? least : Math.max(least, Math.min(ROWS.most, Math.ceil((room.height + gap) / (high + gap) - 0.15)));
    const h = Math.floor(rows > least ? Math.max(LOWEST, (room.height - gap * (rows - 1)) / rows) : high);
    // Cells that are nearly square, no holes between the tiles, and no screen left over below them.
    const over = Math.max(0, 1 - span(least, h, gap) / room.height);
    const odd = Math.abs(Math.log(w / h)) + 3 * (1 - cells / (columns * least)) + 0.6 * over + (w < NARROW ? 0.4 : 0) + (space < LOWEST ? 5 : 0);
    return { columns, rows, w, h, gap, odd };
  };
  const choices = chosen.columns ? [chosen.columns] : room.width < 600 && !isWide(room) ? [3] : [3, 4, 5, 6, 7, 8];
  const { odd: _, ...best } = choices.map(fit).reduce((best, next) => (next.odd < best.odd ? next : best));
  return best;
}

/** How long that many cells are, with the gaps between them. */
export const span = (count: number, cell: number, gap: number): number => count * cell + (count - 1) * gap;

/** The sides and corners of a tile, as on a map. */
export const EDGES = ["n", "s", "w", "e", "nw", "ne", "sw", "se"] as const;
export type Edge = (typeof EDGES)[number];

/** Where a tile lies when one of its edges is pulled this far, in the pixels of the screen; the other edges stay. To the
    right and down it may leave the grid, which grows with it. `now` is where it lies so far: a side that can go no
    further stays there, and the other one still follows. */
export function pulled(kind: Kind, from: Box, edge: Edge, by: { x: number; y: number }, grid: Grid, now: Box = from): Box {
  const cells = (count: number, cell: number, far: number, most: number) =>
    Math.min(most, Math.max(1, Math.round((span(count, cell, grid.gap) + far + grid.gap) / (cell + grid.gap))));
  const [left, right, up, down] = [edge.includes("w"), edge.includes("e"), edge.includes("n"), edge.includes("s")];
  const w = left ? cells(from.w, grid.w, -by.x, from.x + from.w) : right ? cells(from.w, grid.w, by.x, COLUMNS.most - from.x) : from.w;
  const h = up ? cells(from.h, grid.h, -by.y, Math.min(HIGHEST, from.y + from.h)) : down ? cells(from.h, grid.h, by.y, Math.min(HIGHEST, ROWS.most - from.y)) : from.h;
  const size = [{ w, h }, { w, h: now.h }, { w: now.w, h }].find((size) => canBe(kind, size)) ?? { w: now.w, h: now.h };
  return { x: left ? from.x + from.w - size.w : from.x, y: up ? from.y + from.h - size.h : from.y, ...size };
}

/** How many columns there are once something lies there. */
export const across = (grid: Grid, box: Box): number => Math.max(grid.columns, box.x + box.w);

/** The cell a tile lands in when its corner is dropped here, in the pixels of the screen, all of it inside the grid. One
    that `grows` may hang over the right or the lower edge, and the grid gets one more column or row. */
export function landing(corner: { x: number; y: number }, size: Size, grid: Grid, grows = false): Box {
  const w = Math.min(size.w, grid.columns);
  const cell = (far: number, one: number, most: number) => Math.min(Math.max(0, most), Math.max(0, Math.round(far / (one + grid.gap))));
  const more = grows ? 1 : 0;
  const columns = Math.max(grid.columns, Math.min(COLUMNS.most, grid.columns + more));
  const rows = Math.max(grid.rows, size.h, Math.min(ROWS.most, grid.rows + more));
  return { x: cell(corner.x, grid.w, columns - w), y: cell(corner.y, grid.h, rows - size.h), w, h: size.h };
}

/** The largest size of its kind that is free with its corner in this cell, so that a new one goes where it was asked for. */
export function sizeAt(kind: Kind, { x, y }: Spot, at: readonly Box[], columns: number): Size | null {
  const fits = SIZES[kind].map(([w, h]) => ({ w, h })).filter(({ w, h }) => x + w <= columns && isFree({ x, y, w, h }, at));
  return fits.reduce<Size | null>((best, size) => (best && best.w * best.h >= size.w * size.h ? best : size), null);
}

/** Where a new tile goes when it is let go at this point of the screen: around the point, as large as its kind starts
    out. Over a gap too small for that it takes the size that fits; where nothing is free, the others make room. */
export function landingNew(kind: Kind, point: { x: number; y: number }, at: readonly Box[], grid: Grid): Box {
  const sizes = SIZES[kind].map(([w, h]) => ({ w, h }));
  const size = sizes.find(({ w }) => w <= grid.columns) ?? { w: grid.columns, h: 1 };
  const around = ({ w, h }: Size) => landing({ x: point.x - span(w, grid.w, grid.gap) / 2, y: point.y - span(h, grid.h, grid.gap) / 2 }, { w, h }, grid);
  const box = around(size);
  if (isFree(box, at)) return box;
  const cell = around({ w: 1, h: 1 });
  const fits = sizeAt(kind, cell, at, grid.columns);
  return fits && cell.y + fits.h <= grid.rows ? { x: cell.x, y: cell.y, ...fits } : box;
}

/** The places of all tiles once a new one lies there; its own is the last. */
export const joined = (at: readonly Box[], to: Box, columns: number): Box[] => settle([...at, to], at.length, to, columns);
