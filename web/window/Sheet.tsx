/** One page, drawn with the grid it has on a device, so that what is moved and resized here looks the same there. */
import { Button, Hint, IconButton } from "@noah/ui";
import { Minus, Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent } from "react";
import { Picture } from "../icons";
import { arrange, canBe, COLUMNS, HIGHEST, isWide, places, pulled, span, type Grid, type Room } from "../tile";
import { api, type Overview, type Page, type Screen, type Tile } from "./api";
import type { T } from "./i18n";
import { fresh, PICTURE } from "./kinds";

/** What makes an element take a tile that is dropped on it. */
export type Target = (id: string, page: string, index: number) => {
  onDragOver: (event: DragEvent) => void; onDragLeave: () => void; onDrop: (event: DragEvent) => void; "data-over": string | undefined;
};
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

/** An edge being pulled: the grid stays as it was, or the tile would run away from the pointer. */
interface Pull { id: string; w: number; h: number; from: { w: number; h: number; x: number; y: number }; grid: Grid }

export function Sheet({ overview, page, chosen, t, run, choose, held, setHeld, target }: {
  overview: Overview; page: Page; chosen: string | undefined; t: T; run: (work: Promise<unknown>) => Promise<boolean>; choose: (tile: Tile) => void;
  held: string | null; setHeld: (id: string | null) => void; target: Target;
}) {
  const examples: Screen[] = [{ id: "phone", name: t("phone"), width: 372, height: 740 }, { id: "tablet", name: t("tablet"), width: 1156, height: 700 }];
  const screens = [...overview.screens, ...examples];
  const [wanted, setWanted] = useState(() => localStorage.getItem(SAVED));
  // Without a choice, the device that opened the panel or was turned last.
  const screen = screens.find((one) => one.id === wanted) ?? screens[0]!;
  const wide = isWide(screen);
  const fixed = wide ? page.wide : page.tall;

  const [box, area] = useRoom();
  const [pull, setPull] = useState<Pull | null>(null);
  const tiles = pull ? page.tiles.map((tile) => (tile.id === pull.id ? { ...tile, w: pull.w, h: pull.h } : tile)) : page.tiles;
  const grid = pull?.grid ?? arrange(tiles, screen, fixed);
  const { at, rows } = places(tiles, grid.columns);
  const scale = Math.max(0.1, Math.min(area.width / screen.width, area.height / screen.height, 1));
  const high = span(Math.max(rows, 1), grid.h, grid.gap);
  const top = Math.max(0, (screen.height - high) / 2);
  const cell = (x: number, y: number, w: number, h: number): CSSProperties => ({
    left: x * (grid.w + grid.gap) * scale, top: (top + y * (grid.h + grid.gap)) * scale, width: span(w, grid.w, grid.gap) * scale, height: span(h, grid.h, grid.gap) * scale,
  });
  const full = new Set(at.flatMap(({ x, y, w, h }) => Array.from({ length: w * h }, (_, n) => `${x + (n % w)} ${y + Math.floor(n / w)}`)));
  const holes = Array.from({ length: grid.columns * rows }, (_, n) => [n % grid.columns, Math.floor(n / grid.columns)] as const).filter(([x, y]) => !full.has(`${x} ${y}`));

  const shape = (columns: number | null, tile: { id: string; w: number; h: number } | null = null) => run(api.shapePage(page.id, wide, columns, tile));
  const grip = (tile: Tile, size: { w: number; h: number }, edge: Edge) => ({
    onPointerDown: (event: PointerEvent) => {
      if (event.button) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setPull({ id: tile.id, w: size.w, h: size.h, from: { w: size.w, h: size.h, x: event.clientX, y: event.clientY }, grid });
    },
    onPointerMove: (event: PointerEvent) => {
      if (pull?.id !== tile.id || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const by = { x: edge === "s" ? 0 : (event.clientX - pull.from.x) / scale, y: edge === "e" ? 0 : (event.clientY - pull.from.y) / scale };
      const next = pulled(tile.kind, pull.from, by, pull.grid);
      if (next && (next.w !== pull.w || next.h !== pull.h)) setPull({ ...pull, ...next });
    },
    onPointerUp: () => {
      if (pull?.id !== tile.id) return;
      if (pull.w === pull.from.w && pull.h === pull.from.h) { setPull(null); return; }
      // Drawn as it was left until the new size has come back.
      void shape(pull.grid.columns, { id: tile.id, w: pull.w, h: pull.h }).then(() => setPull(null));
    },
    onPointerCancel: () => setPull(null),
  });
  const keys = (tile: Tile, size: { w: number; h: number }) => (event: KeyboardEvent) => {
    const by = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key];
    if (!event.shiftKey || !by) return;
    event.preventDefault();
    const next = { w: size.w + by[0]!, h: size.h + by[1]! };
    if (next.w <= grid.columns && next.h <= HIGHEST && canBe(tile.kind, next)) void shape(grid.columns, { id: tile.id, ...next });
  };
  const columnsTo = (columns: number) => ({ disabled: columns < COLUMNS.fewest || columns > COLUMNS.most, onClick: () => void shape(columns) });

  return (
    <>
      <div className="bar">
        <label>{t("screen")} <select value={screen.id} onChange={(event) => { setWanted(event.target.value); localStorage.setItem(SAVED, event.target.value); }}>
          {screens.map(({ id, name, width, height }) => <option key={id} value={id}>{name} {width}×{height}</option>)}
        </select></label>
        <span role="group" aria-label={t("columns")}>
          {t("columns")}
          <IconButton name={t("fewer")} icon={Minus} {...columnsTo(grid.columns - 1)} /><b>{grid.columns}</b><IconButton name={t("more")} icon={Plus} {...columnsTo(grid.columns + 1)} />
          {fixed && <Button onClick={() => void shape(null)}>{t("auto")}</Button>}
        </span>
        <span><Button icon={Plus} aria-pressed={chosen !== undefined && page.tiles.every((tile) => tile.id !== chosen)} onClick={() => choose(fresh("button", crypto.randomUUID()))}>{t("add")}</Button></span>
      </div>
      {overview.screens.length === 0 && <Hint>{t("noScreen")}</Hint>}
      <div ref={box} className="stage">
        {area.width > 0 && (
          <div className="device" style={{ width: screen.width * scale, height: screen.height * scale, "--soft": `${Math.max(7, 20 * scale)}px` } as CSSProperties}>
            <ul>
              {holes.map(([x, y]) => <li key={`${x} ${y}`} aria-hidden="true" style={cell(x, y, 1, 1)} />)}
              {tiles.map((tile, index) => {
                const { x, y, w, h } = at[index]!;
                const Icon = PICTURE[tile.kind];
                const low = span(h, grid.h, grid.gap) * scale;
                const picture = Math.min(28, low * 0.42, span(w, grid.w, grid.gap) * scale * 0.5);
                return (
                  <li key={tile.id} style={{ ...cell(x, y, w, h), "--text": `${low * 0.24}px` } as CSSProperties} data-held={held === tile.id ? "" : undefined} data-pulled={pull?.id === tile.id ? "" : undefined} {...target(tile.id, page.id, index)}>
                    <button type="button" data-kind={tile.kind} title={t("sizeOf", { w, h })} aria-pressed={tile.id === chosen} onClick={() => choose(tile)} onKeyDown={keys(tile, { w, h })} draggable
                      onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", tile.id); setHeld(tile.id); }} onDragEnd={() => setHeld(null)}>
                      {tile.kind === "button" ? <Picture name={tile.icon} size={picture} /> : <Icon size={picture} strokeWidth={1.7} aria-hidden="true" />}
                      <span>{tile.kind === "button" ? tile.label : t(`kind.${tile.kind}`)}</span>
                    </button>
                    {EDGES.map((edge) => <span key={edge} className="grip" data-edge={edge} {...grip(tile, { w, h }, edge)} />)}
                    {pull?.id === tile.id && <span className="size">{w} × {h}</span>}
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
