/** One page, drawn with the grid it has on a device, so that what is moved and resized here looks the same there. */
import { Button, Hint, IconButton } from "@noah/ui";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { Picture } from "../icons";
import { arrange, canBe, COLUMNS, HIGHEST, isWide, landing, places, pulled, ROWS, settle, span, type Box, type Grid, type Room, type Spot } from "../tile";
import { api, type Overview, type Page, type Screen, type Tile } from "./api";
import type { T } from "./i18n";
import { fresh, nameOf, PICTURE } from "./kinds";

const EDGES = ["e", "s", "se"] as const;
type Edge = (typeof EDGES)[number];
const SAVED = "screen";
/** The padding and border of the drawn device. */
const FRAME = 28;

function useRoom() {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Room>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setRoom({ width: element.clientWidth - FRAME, height: element.clientHeight - FRAME });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return [box, room] as const;
}

/** A page as it lies on the chosen screen: what is changed anywhere starts from here. */
export interface Lie { wide: boolean; grid: Grid; at: Box[] }

/** Keeps every tile where it is seen now. Until something is moved, each device lays a page out by itself, and what is
    taken away or added would push the others around. */
export const pin = (page: Page, { wide, grid }: Lie, at: readonly Box[]) =>
  api.shapePage(page.id, wide, grid.columns, (wide ? page.wideRows : page.tallRows) ?? null, page.tiles.map(({ id }, index) => ({ id, ...at[index]! })));

/** An edge being pulled: the grid stays as it was, or the tile would run away from the pointer. */
interface Pull { index: number; box: Box; from: Box & { px: number; py: number }; grid: Grid }
/** A tile being dragged, held at this point of it, and where it would land. */
export interface Held { id: string; grab: { x: number; y: number } }

export function Sheet({ overview, page, chosen, t, run, choose, add, remove, lies, held, setHeld }: {
  overview: Overview; page: Page; chosen: string | undefined; t: T; run: (work: Promise<unknown>) => Promise<boolean>; choose: (tile: Tile) => void;
  add: (tile: Tile, spot: Spot | null) => void; remove: (tile: Tile) => void; lies: RefObject<Lie | null>; held: Held | null; setHeld: (held: Held | null) => void;
}) {
  const examples: Screen[] = [{ id: "phone", name: t("phone"), width: 372, height: 740 }, { id: "tablet", name: t("tablet"), width: 1156, height: 700 }];
  const screens = [...overview.screens, ...examples];
  const [wanted, setWanted] = useState(() => localStorage.getItem(SAVED));
  // Without a choice, the device that opened the panel or was turned last.
  const screen = screens.find((one) => one.id === wanted) ?? screens[0]!;
  const wide = isWide(screen);
  const fixed = wide ? { columns: page.wide, rows: page.wideRows } : { columns: page.tall, rows: page.tallRows };

  const [box, area] = useRoom();
  const [pull, setPull] = useState<Pull | null>(null);
  const [landed, setLanded] = useState<Box | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const grid = pull?.grid ?? arrange(page.tiles, screen, fixed);
  const at = places(page.tiles, grid.columns, wide ? "wide" : "tall").at;
  const lie: Lie = { wide, grid, at };
  useLayoutEffect(() => { lies.current = lie; });
  const heldAt = held ? page.tiles.findIndex((tile) => tile.id === held.id) : -1;
  // What the page will be if it is let go now.
  const shown = pull && at[pull.index] ? settle(at, pull.index, pull.box, grid.columns) : landed && heldAt >= 0 ? settle(at, heldAt, landed, grid.columns) : at;

  const scale = Math.max(0.1, Math.min(area.width / screen.width, area.height / screen.height, 1));
  const top = Math.max(0, (screen.height - span(grid.rows, grid.h, grid.gap)) / 2);
  const cell = ({ x, y, w, h }: Box): CSSProperties => ({
    left: x * (grid.w + grid.gap) * scale, top: (top + y * (grid.h + grid.gap)) * scale, width: span(w, grid.w, grid.gap) * scale, height: span(h, grid.h, grid.gap) * scale,
  });
  const full = new Set(shown.flatMap(({ x, y, w, h }) => Array.from({ length: w * h }, (_, n) => `${x + (n % w)} ${y + Math.floor(n / w)}`)));
  const holes = Array.from({ length: grid.columns * grid.rows }, (_, n) => ({ x: n % grid.columns, y: Math.floor(n / grid.columns) })).filter(({ x, y }) => !full.has(`${x} ${y}`));

  const put = (index: number, to: Box) => run(pin(page, lie, settle(at, index, to, grid.columns)));
  const reshape = (columns: number, rows: number | undefined) => void run(api.shapePage(page.id, wide, columns, rows ?? null, null));

  const drop = {
    onDragOver: (event: DragEvent) => {
      const ground = list.current;
      const size = at[heldAt];
      if (!held || !ground || !size) return;
      event.preventDefault();
      const edge = ground.getBoundingClientRect();
      const corner = { x: (event.clientX - edge.left) / scale - held.grab.x, y: (event.clientY - edge.top + ground.scrollTop) / scale - held.grab.y - top };
      const next = landing(corner, size, grid);
      if (next.x !== landed?.x || next.y !== landed.y) setLanded(next);
    },
    onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setLanded(null); },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      const from = at[heldAt];
      if (landed && from && (landed.x !== from.x || landed.y !== from.y)) {
        // Drawn as it was left until the new places have come back.
        void put(heldAt, landed).then(() => { setLanded(null); setHeld(null); });
      } else { setLanded(null); setHeld(null); }
    },
  };
  const grip = (tile: Tile, index: number, edge: Edge) => ({
    onPointerDown: (event: PointerEvent) => {
      const from = at[index];
      if (event.button || !from) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setPull({ index, box: from, from: { ...from, px: event.clientX, py: event.clientY }, grid });
    },
    onPointerMove: (event: PointerEvent) => {
      if (pull?.index !== index || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const by = { x: edge === "s" ? 0 : (event.clientX - pull.from.px) / scale, y: edge === "e" ? 0 : (event.clientY - pull.from.py) / scale };
      const next = pulled(tile.kind, pull.from, by, pull.grid);
      if (!next || pull.from.x + next.w > pull.grid.columns) return;
      if (next.w !== pull.box.w || next.h !== pull.box.h) setPull({ ...pull, box: { ...pull.box, ...next } });
    },
    onPointerUp: () => {
      if (pull?.index !== index) return;
      if (pull.box.w === pull.from.w && pull.box.h === pull.from.h) { setPull(null); return; }
      void put(index, pull.box).then(() => setPull(null));
    },
    onPointerCancel: () => setPull(null),
  });
  const keys = (tile: Tile, index: number) => (event: KeyboardEvent) => {
    const now = at[index];
    if (!now) return;
    if (event.key === "Delete") { event.preventDefault(); remove(tile); return; }
    const by = ({ ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] } as Record<string, readonly [number, number]>)[event.key];
    if (!by) return;
    event.preventDefault();
    const next = event.shiftKey ? { ...now, w: now.w + by[0], h: now.h + by[1] } : { ...now, x: now.x + by[0], y: now.y + by[1] };
    const inside = next.x >= 0 && next.y >= 0 && next.x + next.w <= grid.columns && next.y + next.h <= Math.max(grid.rows, now.y + now.h + (event.shiftKey ? 1 : 0)) && next.h <= HIGHEST;
    if (inside && canBe(tile.kind, next)) void put(index, next);
  };
  const columnsTo = (columns: number) => ({ disabled: columns < COLUMNS.fewest || columns > COLUMNS.most, onClick: () => reshape(columns, fixed.rows) });
  const used = at.reduce((rows, { y, h }) => Math.max(rows, y + h), 1);
  const rowsTo = (rows: number) => ({ disabled: rows < Math.max(ROWS.fewest, used) || rows > ROWS.most, onClick: () => reshape(grid.columns, rows) });

  return (
    <>
      <div className="bar">
        <label>{t("screen")} <select value={screen.id} onChange={(event) => { setWanted(event.target.value); localStorage.setItem(SAVED, event.target.value); }}>
          {screens.map(({ id, name, width, height }) => <option key={id} value={id}>{name} {width}×{height}</option>)}
        </select></label>
        <span role="group" aria-label={t("columns")}>
          {t("columns")}
          <IconButton name={t("fewer")} icon={Minus} {...columnsTo(grid.columns - 1)} /><b>{grid.columns}</b><IconButton name={t("more")} icon={Plus} {...columnsTo(grid.columns + 1)} />
        </span>
        <span role="group" aria-label={t("rows")}>
          {t("rows")}
          <IconButton name={t("fewerRows")} icon={Minus} {...rowsTo(grid.rows - 1)} /><b>{grid.rows}</b><IconButton name={t("moreRows")} icon={Plus} {...rowsTo(grid.rows + 1)} />
        </span>
        {fixed.columns && <Button title={t("autoHint")} onClick={() => void run(api.shapePage(page.id, wide, null, null, null))}>{t("auto")}</Button>}
      </div>
      {overview.screens.length === 0 && <Hint>{t("noScreen")}</Hint>}
      <div ref={box} className="stage">
        {area.width > 0 && (
          <div className="device" style={{ width: screen.width * scale, height: screen.height * scale, "--soft": `${Math.max(7, 20 * scale)}px` } as CSSProperties}>
            <ul ref={list} data-moving={held || pull ? "" : undefined} {...drop}>
              {holes.map(({ x, y }) => (
                <li key={`${x} ${y}`} className="hole" style={cell({ x, y, w: 1, h: 1 })}>
                  <button type="button" aria-label={t("addHere", { column: x + 1, row: y + 1 })} title={t("addHereShort")} tabIndex={-1} onClick={() => add(fresh("button", crypto.randomUUID()), { x, y })}><Plus size={18} aria-hidden="true" /></button>
                </li>
              ))}
              {page.tiles.map((tile, index) => {
                const place = shown[index]!;
                const Icon = PICTURE[tile.kind];
                const low = span(place.h, grid.h, grid.gap) * scale;
                const picture = Math.min(28, low * 0.42, span(place.w, grid.w, grid.gap) * scale * 0.5);
                const name = nameOf(tile, t);
                return (
                  <li key={tile.id} style={{ ...cell(place), "--text": `${low * 0.24}px` } as CSSProperties} data-held={held?.id === tile.id ? "" : undefined} data-pulled={pull?.index === index ? "" : undefined} data-chosen={tile.id === chosen ? "" : undefined}>
                    <button type="button" className="tile" data-kind={tile.kind} title={t("sizeOf", { w: place.w, h: place.h })} aria-pressed={tile.id === chosen} onClick={() => choose(tile)} onKeyDown={keys(tile, index)} draggable
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", tile.id);
                        const edge = event.currentTarget.getBoundingClientRect();
                        setHeld({ id: tile.id, grab: { x: (event.clientX - edge.left) / scale, y: (event.clientY - edge.top) / scale } });
                      }} onDragEnd={(event) => { if (event.dataTransfer.dropEffect === "none") { setLanded(null); setHeld(null); } }}>
                      {tile.kind === "button" ? <Picture name={tile.icon} size={picture} /> : <Icon size={picture} strokeWidth={1.7} aria-hidden="true" />}
                      <span>{name}</span>
                    </button>
                    {EDGES.map((edge) => <span key={edge} className="grip" data-edge={edge} {...grip(tile, index, edge)} />)}
                    <button type="button" className="bin" aria-label={t("removeOne", { name })} title={t("remove")} onClick={() => remove(tile)}><Trash2 size={15} aria-hidden="true" /></button>
                    {pull?.index === index && <span className="size">{place.w} × {place.h}</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
