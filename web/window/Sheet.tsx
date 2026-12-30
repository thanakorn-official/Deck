/** One page, drawn with the grid it has on a device, so that what is moved and resized here looks the same there. */
import { Button, Hint, IconButton } from "@noah/ui";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import type { State } from "../phone/api";
import { Place } from "../phone/Tiles";
import { words as phoneWords } from "../phone/words";
import { arrange, canBe, COLUMNS, HIGHEST, isWide, joined, landing, landingNew, places, pulled, ROWS, settle, SIZES, span, type Box, type Grid, type Room, type Spot } from "../tile";
import type { Language } from "../words";
import { api, type Page, type Screen, type Tile } from "./api";
import type { Board, Drag } from "./drag";
import type { T } from "./i18n";
import { nameOf } from "./kinds";

const EDGES = ["e", "s", "se"] as const;
type Edge = (typeof EDGES)[number];
/** The padding and border of the drawn device, and the ground that is left around it. */
const FRAME = 36 + 24;
/** A smaller widget has no button of its own to remove it: that would lie where the widget is pressed. */
const SMALL = 60;
/** So near an end of a long page it rolls on. */
const NEAR = 36;
const nothing = () => {};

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

/** A number that goes up and down by one. */
function Steps({ name, value, least, most, fewer, more, onChange }: { name: string; value: number; least: number; most: number; fewer: string; more: string; onChange: (value: number) => void }) {
  return (
    <span className="steps" role="group" aria-label={name}>
      <span>{name}</span>
      <IconButton small kind="quiet" name={fewer} icon={Minus} disabled={value <= least} onClick={() => onChange(value - 1)} />
      <b role="status">{value}</b>
      <IconButton small kind="quiet" name={more} icon={Plus} disabled={value >= most} onClick={() => onChange(value + 1)} />
    </span>
  );
}

export function Sheet({ page, screen, note, editing, added, state, language, t, run, choose, spot, aim, remove, lies, drag, board }: {
  page: Page; screen: Screen; note: string; state: State; language: Language; t: T; run: (work: Promise<unknown>) => Promise<boolean>; choose: (tile: Tile) => void;
  /** What is being changed beside the page, as it is there; with a box it is new, and will go there. */
  editing: { tile: Tile; box: Box | null } | null;
  /** The tile that has just come. */
  added: string | null;
  /** The empty cell that waits for something from the shelf. */
  spot: Spot | null; aim: (spot: Spot) => void; remove: (tile: Tile) => void; lies: RefObject<Lie | null>; drag: Drag; board: RefObject<Board | null>;
}) {
  const wide = isWide(screen);
  const fixed = wide ? { columns: page.wide, rows: page.wideRows } : { columns: page.tall, rows: page.tallRows };
  const [box, area] = useRoom();
  const [pull, setPull] = useState<Pull | null>(null);
  const { held, target } = drag;
  const list = useRef<HTMLUListElement>(null);
  const grid = pull?.grid ?? arrange(page.tiles, screen, fixed);
  const at = places(page.tiles, grid.columns, wide ? "wide" : "tall").at;
  const lie: Lie = { wide, grid, at };
  useLayoutEffect(() => { lies.current = lie; });
  const heldAt = held ? page.tiles.findIndex((tile) => tile.id === held.tile.id) : -1;
  const landed = target?.at === "board" ? target.box : null;
  const isNew = editing !== null && page.tiles.every((tile) => tile.id !== editing.tile.id);
  const coming = held && heldAt < 0 ? landed && { tile: held.tile, box: landed } : isNew && editing.box ? { tile: editing.tile, box: editing.box } : null;
  // What the page will be if it is let go now.
  const shown = pull && at[pull.index] ? settle(at, pull.index, pull.box, grid.columns)
    : landed && heldAt >= 0 ? settle(at, heldAt, landed, grid.columns) : coming ? joined(at, coming.box, grid.columns) : at;

  const scale = Math.max(0.1, Math.min(area.width / screen.width, area.height / screen.height, 1));
  const top = Math.max(0, (screen.height - span(grid.rows, grid.h, grid.gap)) / 2);
  const cell = ({ x, y, w, h }: Box) => ({
    left: x * (grid.w + grid.gap) * scale, top: (top + y * (grid.h + grid.gap)) * scale, width: span(w, grid.w, grid.gap) * scale, height: span(h, grid.h, grid.gap) * scale,
  });
  const full = new Set(shown.flatMap(({ x, y, w, h }) => Array.from({ length: w * h }, (_, n) => `${x + (n % w)} ${y + Math.floor(n / w)}`)));
  const holes = Array.from({ length: grid.columns * grid.rows }, (_, n) => ({ x: n % grid.columns, y: Math.floor(n / grid.columns) })).filter(({ x, y }) => !full.has(`${x} ${y}`));

  const put = (index: number, to: Box) => run(pin(page, lie, settle(at, index, to, grid.columns)));
  const reshape = (columns: number, rows: number | undefined) => void run(api.shapePage(page.id, wide, columns, rows ?? null, null));

  // A page can be longer than its screen, and what is new may lie below.
  useEffect(() => { if (added) list.current?.querySelector(`[data-tile="${CSS.escape(added)}"]`)?.scrollIntoView({ block: "nearest" }); }, [added]);

  useLayoutEffect(() => {
    board.current = {
      land: (x, y, { tile, grab }) => {
        const ground = list.current;
        const edge = ground?.parentElement?.getBoundingClientRect();
        if (!ground || !edge || x < edge.left || x > edge.right || y < edge.top || y > edge.bottom) return null;
        const inner = ground.getBoundingClientRect();
        const point = { x: (x - inner.left) / scale, y: (y - inner.top + ground.scrollTop) / scale - top };
        const size = at[page.tiles.findIndex((one) => one.id === tile.id)];
        return grab && size ? landing({ x: point.x - grab.x, y: point.y - grab.y }, size, grid) : landingNew(tile.kind, point, at, grid);
      },
      roll: (y) => {
        const ground = list.current;
        if (!ground) return false;
        const { top: high, bottom: low } = ground.getBoundingClientRect();
        const before = ground.scrollTop;
        if (y < high + NEAR && y > high - NEAR) ground.scrollTop -= 6; else if (y > low - NEAR && y < low + NEAR) ground.scrollTop += 6;
        return ground.scrollTop !== before;
      },
    };
  });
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
  const used = at.reduce((rows, { y, h }) => Math.max(rows, y + h), 1);

  const phoneT = useMemo(() => phoneWords(language), [language]);
  /** A tile drawn by the phone's own hand, in the pixels of the phone, and then made smaller. */
  const look = (tile: Tile, box: Box) => (
    <div className="look" inert style={{ width: span(box.w, grid.w, grid.gap), height: span(box.h, grid.h, grid.gap), transform: `scale(${scale})` }}>
      <Place tile={tile.kind === "button" && !tile.label ? { ...tile, label: t("ownButton") } : tile} state={state} paged={false} at={box} grid={grid} t={phoneT} language={language} run={nothing} fail={nothing} />
    </div>
  );
  /** What the pointer carries: as it lay, or as a new one will be. */
  const carried = (): Box => {
    const home = at[heldAt];
    if (home) return home;
    const [w, h] = held ? SIZES[held.tile.kind][0]! : [1, 1];
    return landed ?? { x: 0, y: 0, w: Math.min(w, grid.columns), h };
  };
  const ghost = held && !drag.dropped ? carried() : null;
  const cut = ghost && { w: span(ghost.w, grid.w, grid.gap) * scale, h: span(ghost.h, grid.h, grid.gap) * scale };
  const grab = held?.grab ? { x: held.grab.x * scale, y: held.grab.y * scale } : { x: (cut?.w ?? 0) / 2, y: (cut?.h ?? 0) / 2 };
  const roomy = screen.width >= 700 && screen.height >= 420;
  const corners = { "--corner": roomy ? "24px" : "18px", "--soft": `${(roomy ? 24 : 18) * scale}px`, "--shape": screen.height / screen.width } as CSSProperties;

  return (
    <>
      <div ref={box} className="stage" data-of="deck" style={corners}>
        {area.width > 0 && (
          <div className="device" data-moving={held || pull ? "" : undefined} style={{ width: screen.width * scale, height: screen.height * scale }}>
            <ul ref={list}>
              {holes.map(({ x, y }) => (
                <li key={`${x} ${y}`} className="hole" style={cell({ x, y, w: 1, h: 1 })}>
                  <button type="button" aria-label={t("addHere", { column: x + 1, row: y + 1 })} title={t("addHereShort")} aria-pressed={spot?.x === x && spot.y === y} tabIndex={-1} onClick={() => aim({ x, y })}><Plus size={18} aria-hidden="true" /></button>
                </li>
              ))}
              {page.tiles.map((tile, index) => {
                const place = shown[index]!;
                const name = nameOf(tile, t);
                const chosen = tile.id === editing?.tile.id;
                const seen = cell(place);
                return (
                  <li key={tile.id} data-tile={tile.id} style={seen} data-held={index === heldAt ? "" : undefined} data-pulled={pull?.index === index ? "" : undefined} data-chosen={chosen ? "" : undefined} data-added={tile.id === added ? "" : undefined}>
                    {look(chosen ? editing.tile : tile, place)}
                    <button type="button" className="tile" aria-label={name} title={t("sizeOf", { w: place.w, h: place.h })} aria-pressed={chosen} onClick={() => choose(tile)} onKeyDown={keys(tile, index)}
                      onPointerDown={(event) => {
                        const edge = event.currentTarget.getBoundingClientRect();
                        drag.lift(event, { tile, grab: { x: (event.clientX - edge.left) / scale, y: (event.clientY - edge.top) / scale } });
                      }} />
                    {EDGES.map((edge) => <span key={edge} className="grip" data-edge={edge} {...grip(tile, index, edge)} />)}
                    {Math.min(seen.width, seen.height) >= SMALL && <button type="button" className="bin" aria-label={t("removeOne", { name })} title={t("remove")} onClick={() => remove(tile)}><Trash2 size={15} aria-hidden="true" /></button>}
                    {pull?.index === index && <span className="size">{place.w} × {place.h}</span>}
                  </li>
                );
              })}
              {coming && <li style={cell(coming.box)} data-held="" data-draft={held ? undefined : ""}>{look(coming.tile, coming.box)}</li>}
            </ul>
            {page.tiles.length === 0 && !coming && <p className="blank">{t("blank")}</p>}
          </div>
        )}
      </div>
      <footer className="bench-foot">
        <div className="tools">
          <Steps name={t("columns")} value={grid.columns} least={COLUMNS.fewest} most={COLUMNS.most} fewer={t("fewer")} more={t("more")} onChange={(columns) => reshape(columns, fixed.rows)} />
          <Steps name={t("rows")} value={grid.rows} least={Math.max(ROWS.fewest, used)} most={ROWS.most} fewer={t("fewerRows")} more={t("moreRows")} onChange={(rows) => reshape(grid.columns, rows)} />
          {fixed.columns && <Button small kind="quiet" title={t("autoHint")} onClick={() => void run(api.shapePage(page.id, wide, null, null, null))}>{t("auto")}</Button>}
        </div>
        <Hint>{note}</Hint>
      </footer>
      {held && ghost && cut && (
        <div ref={drag.ghost} className="ghost" data-leaves={target?.at === "bin" ? "" : undefined}>
          <div style={{ width: cut.w, height: cut.h, left: -grab.x, top: -grab.y, ...corners }}>{look(held.tile, ghost)}</div>
        </div>
      )}
    </>
  );
}
