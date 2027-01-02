/** The pages, each as a small map of what lies on it. Drag one to put it elsewhere, or a widget onto one to move it there. */
import { IconButton } from "@noah/ui";
import { Plus, Trash2 } from "@noah/ui/signs";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { arrange, isWide, places, span, type Room } from "../tile";
import type { Page } from "./api";
import type { Drag } from "./drag";
import type { T } from "./i18n";

const FAR = 5;
/** With more pages than this, a number has to do as their name. */
const FEW = 4;
const moved = <V,>(all: readonly V[], from: number, to: number): V[] => {
  const next = all.filter((_, index) => index !== from);
  next.splice(to, 0, all[from]!);
  return next;
};

/** The room a map has, and its own edge, in pixels. */
const MAP = { width: 46, height: 38 };
const EDGE = 3;

/** As it lies on the chosen screen. */
function Map({ page, screen }: { page: Page; screen: Room }) {
  const wide = isWide(screen);
  const grid = arrange(page.tiles, screen, wide ? { columns: page.wide, rows: page.wideRows } : { columns: page.tall, rows: page.tallRows });
  const { at } = places(page.tiles, grid.columns, wide ? "wide" : "tall");
  const high = Math.max(screen.height, span(grid.rows, grid.h, grid.gap));
  const scale = Math.min((MAP.width - 2 * EDGE) / screen.width, (MAP.height - 2 * EDGE) / high);
  // A gap of its real size would not be seen.
  const gap = Math.max(1, grid.gap * scale);
  const x = (screen.width * scale + gap) / grid.columns;
  const y = (high * scale + gap) / grid.rows;
  return (
    <svg className="map" width={screen.width * scale + 2 * EDGE} height={high * scale + 2 * EDGE} aria-hidden="true">
      {page.tiles.map(({ id, kind }, index) => {
        const box = at[index]!;
        return <rect key={id} data-kind={kind} x={EDGE + box.x * x} y={EDGE + box.y * y} width={box.w * x - gap} height={box.h * y - gap} rx={1} />;
      })}
    </svg>
  );
}

export function Pages({ pages, page, screen, drag, t, onShow, onAdd, onMove, onRemove }: {
  pages: readonly Page[]; page: Page; screen: Room; drag: Drag; t: T;
  onShow: (page: string) => void; onAdd: () => void; onMove: (page: string, to: number) => Promise<unknown>; onRemove: (page: Page) => void;
}) {
  /** The order while a page is dragged. */
  const [order, setOrder] = useState<{ id: string; to: number } | null>(null);
  /** Where the other pages were when one was pressed: they move about, and are not all as wide. */
  const press = useRef<{ x: number; others: DOMRect[] } | null>(null);
  const eat = useRef(false);
  const from = order ? pages.findIndex((one) => one.id === order.id) : -1;
  const shown = order && from >= 0 ? moved(pages, from, order.to) : pages;
  const over = drag.target?.at === "page" ? drag.target.id : null;

  const hold = (id: string) => ({
    onPointerDown: (event: PointerEvent) => {
      if (event.button || pages.length < 2) return;
      const others = [...(event.currentTarget.closest("nav")?.querySelectorAll<HTMLElement>("[data-page]") ?? [])].filter((one) => one.dataset.page !== id).map((one) => one.getBoundingClientRect());
      press.current = { x: event.clientX, others };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent) => {
      const start = press.current;
      if (!start || (!order && Math.abs(event.clientX - start.x) < FAR)) return;
      const { clientX: x, clientY: y } = event;
      const to = start.others.filter((one) => one.bottom < y || (one.top <= y && one.left + one.width / 2 < x)).length;
      if (order?.to !== to) setOrder({ id, to });
    },
    onPointerUp: () => {
      press.current = null;
      if (!order) return;
      eat.current = true;
      setTimeout(() => { eat.current = false; }, 0);
      if (order.to === from) { setOrder(null); return; }
      void onMove(id, order.to).then(() => setOrder(null));
    },
    onPointerCancel: () => { press.current = null; setOrder(null); },
    onKeyDown: (event: KeyboardEvent) => {
      const by = event.shiftKey ? ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key] : undefined;
      const to = pages.findIndex((one) => one.id === id) + (by ?? 0);
      if (by && to >= 0 && to < pages.length) { event.preventDefault(); void onMove(id, to); }
    },
  });

  return (
    <nav className="pages" aria-label={t("pages")}>
      {shown.map((one) => {
        const number = pages.indexOf(one) + 1;
        const open = one === page;
        return (
          <span key={one.id} className="page-tab" data-open={open ? "" : undefined} data-drop={open ? undefined : "page"} data-page={one.id} data-over={over === one.id ? "" : undefined} data-moving={order?.id === one.id ? "" : undefined}>
            <button type="button" aria-current={open ? "page" : undefined} aria-label={t("page", { number })} title={pages.length > 1 ? t("pageKeys") : undefined} onClick={() => { if (!eat.current && !open) onShow(one.id); }} {...hold(one.id)}>
              <Map page={one} screen={screen} /><span>{pages.length > FEW ? number : t("page", { number })}</span>
            </button>
            {pages.length > 1 && <button type="button" className="bin" aria-label={`${t("removePage")}: ${t("page", { number })}`} title={t("removePage")} onClick={() => onRemove(one)}><Trash2 aria-hidden="true" /></button>}
          </span>
        );
      })}
      <IconButton kind="quiet" name={t("addPage")} icon={Plus} onClick={onAdd} />
    </nav>
  );
}
